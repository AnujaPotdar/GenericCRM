import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney } from '../modules/inventoryCosting.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

router.get('/tenants/:tenantId/supplier-returns', guarded, requirePermission('purchases.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('supplierReturns')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ returns: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/supplier-returns', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const purchaseId = typeof body.purchaseId === 'string' ? body.purchaseId : '';
  const items = Array.isArray(body.items) ? body.items : [];
  const normalizedItems = items.map((item) => ({
    itemIndex: Number(item.itemIndex),
    quantity: Number(item.quantity)
  }));
  if (!purchaseId || normalizedItems.length === 0 ||
      normalizedItems.some((item) => !Number.isInteger(item.itemIndex) || item.itemIndex < 0 ||
        !Number.isFinite(item.quantity) || item.quantity <= 0) ||
      new Set(normalizedItems.map((item) => item.itemIndex)).size !== normalizedItems.length) {
    return res.status(400).json({
      error: { code: 'INVALID_SUPPLIER_RETURN', message: 'A posted purchase and unique purchase items with positive return quantities are required.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const purchaseRef = tenantRef.collection('purchases').doc(purchaseId);
  const supplierReturnRef = tenantRef.collection('supplierReturns').doc();
  let createdReturn;

  await db.runTransaction(async (transaction) => {
    const purchaseSnapshot = await transaction.get(purchaseRef);
    if (!purchaseSnapshot.exists) {
      const error = new Error('Purchase was not found.');
      error.status = 404;
      error.code = 'PURCHASE_NOT_FOUND';
      throw error;
    }

    const purchase = purchaseSnapshot.data();
    if (purchase.status !== 'posted') {
      const error = new Error('Only posted purchases can be returned to a supplier.');
      error.status = 409;
      error.code = 'PURCHASE_NOT_POSTED';
      throw error;
    }
    if (normalizedItems.some(({ itemIndex }) => itemIndex >= (purchase.items || []).length)) {
      const error = new Error('One or more purchase items were not found.');
      error.status = 400;
      error.code = 'INVALID_RETURN_ITEM';
      throw error;
    }

    const supplierRef = tenantRef.collection('suppliers').doc(purchase.supplierId);
    const supplierSnapshot = await transaction.get(supplierRef);
    if (!supplierSnapshot.exists) {
      const error = new Error('Supplier was not found.');
      error.status = 400;
      error.code = 'SUPPLIER_NOT_FOUND';
      throw error;
    }

    const returnedQuantities = { ...(purchase.returnedQuantities || {}) };
    const itemsToReturn = normalizedItems.map(({ itemIndex, quantity }) => {
      const purchasedItem = purchase.items[itemIndex];
      const alreadyReturned = Number(returnedQuantities[String(itemIndex)] || 0);
      if (alreadyReturned + quantity > Number(purchasedItem.quantity)) {
        const error = new Error(`Return quantity exceeds the remaining quantity for ${purchasedItem.description || 'a purchase item'}.`);
        error.status = 409;
        error.code = 'RETURN_EXCEEDS_PURCHASE_QUANTITY';
        throw error;
      }
      return {
        itemIndex,
        productId: purchasedItem.productId,
        description: purchasedItem.description || '',
        quantity,
        unitCost: Number(purchasedItem.unitCost),
        amount: roundMoney(quantity * Number(purchasedItem.unitCost))
      };
    });

    const productIds = [...new Set(itemsToReturn.map((item) => item.productId))];
    const productSnapshots = await Promise.all(productIds.map((productId) =>
      transaction.get(tenantRef.collection('products').doc(productId))
    ));
    const stockSnapshots = await Promise.all(productIds.map((productId) =>
      transaction.get(tenantRef.collection('stockLevels').doc(productId))
    ));
    productSnapshots.forEach((snapshot) => {
      if (!snapshot.exists) {
        const error = new Error('One or more return products were not found.');
        error.status = 400;
        error.code = 'PRODUCT_NOT_FOUND';
        throw error;
      }
    });
    const productsById = new Map(productIds.map((productId, index) => [productId, productSnapshots[index].data()]));
    const stockById = new Map(productIds.map((productId, index) => [productId, stockSnapshots[index].data() || {}]));
    const productReturns = productIds.map((productId) => {
      const product = productsById.get(productId);
      const stock = stockById.get(productId);
      const available = Number(stock.quantity || 0);
      const returnedItems = itemsToReturn.filter((item) => item.productId === productId);
      const quantityReturned = returnedItems.reduce((sum, item) => sum + item.quantity, 0);
      if (available > 0 && !product.costBasisSet) {
        const error = new Error(`Set the average cost for product ${product.name || productId} before returning stock.`);
        error.status = 409;
        error.code = 'PRODUCT_COST_BASIS_REQUIRED';
        throw error;
      }
      if (available < quantityReturned) {
        const error = new Error(`Insufficient stock to return product ${productId} to the supplier.`);
        error.status = 409;
        error.code = 'INSUFFICIENT_STOCK_FOR_RETURN';
        throw error;
      }
      const unitCost = Number(product.averageCost || 0);
      return {
        productId,
        quantityReturned,
        inventoryValue: roundMoney(quantityReturned * unitCost)
      };
    });
    itemsToReturn.forEach((item) => {
      returnedQuantities[String(item.itemIndex)] =
        Number(returnedQuantities[String(item.itemIndex)] || 0) + item.quantity;
    });

    const returnTotal = roundMoney(itemsToReturn.reduce((sum, item) => sum + item.amount, 0));
    const currentSupplierCredit = roundMoney(Number(supplierSnapshot.data().creditBalance || 0));
    const nextReturnsTotal = roundMoney(Number(purchase.returnsTotal || 0) + returnTotal);
    const currentBalance = Math.max(0, roundMoney(Number(purchase.balance ??
      Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) -
      Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0))));
    const balanceReduction = roundMoney(Math.min(currentBalance, returnTotal));
    const supplierCredit = roundMoney(returnTotal - balanceReduction);
    const nextBalance = roundMoney(currentBalance - balanceReduction);
    const nextSupplierCredit = roundMoney(currentSupplierCredit + supplierCredit);
    const inventoryValue = roundMoney(productReturns.reduce((sum, item) => sum + item.inventoryValue, 0));
    const priceVariance = roundMoney(inventoryValue - returnTotal);
    const paidAmount = Number(purchase.paidAmount || 0);
    const creditApplied = Number(purchase.creditApplied || 0);
    let journalEntryId = null;
    if (returnTotal > 0 || inventoryValue > 0) {
      const journalLines = [
        { accountId: systemLedgerAccounts.accountsPayable.id, debit: balanceReduction, credit: 0, description: 'Supplier payable reduced' },
        { accountId: systemLedgerAccounts.supplierCredits.id, debit: supplierCredit, credit: 0, description: 'Supplier credit receivable' },
        { accountId: systemLedgerAccounts.inventory.id, debit: 0, credit: inventoryValue, description: 'Returned inventory at weighted-average cost' }
      ];
      if (priceVariance > 0) {
        journalLines.push({
          accountId: systemLedgerAccounts.purchasePriceVariance.id,
          debit: priceVariance,
          credit: 0,
          description: 'Purchase return cost variance'
        });
      } else if (priceVariance < 0) {
        journalLines.push({
          accountId: systemLedgerAccounts.purchasePriceVariance.id,
          debit: 0,
          credit: Math.abs(priceVariance),
          description: 'Purchase return cost variance'
        });
      }
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Supplier return ${purchase.reference || purchaseId}`,
        lines: journalLines,
        sourceType: 'supplier_return',
        sourceId: supplierReturnRef.id,
        userId: req.auth.uid
      });
    }

    productReturns.forEach((item) => {
      const productId = item.productId;
      const quantityReturned = item.quantityReturned;
      const stock = stockById.get(productId);
      const available = Number(stock.quantity || 0);
      transaction.set(tenantRef.collection('stockLevels').doc(productId), {
        productId,
        quantity: available - quantityReturned,
        reorderLevel: Number(stock.reorderLevel || 0),
        updatedAt: serverTimestamp(),
        updatedBy: req.auth.uid
      }, { merge: true });
      transaction.set(tenantRef.collection('inventoryMovements').doc(), {
        productId,
        type: 'purchase_return',
        quantityDelta: -quantityReturned,
        referenceId: supplierReturnRef.id,
        reason: 'Supplier return',
        createdAt: serverTimestamp(),
        createdBy: req.auth.uid
      });
    });

    transaction.set(purchaseRef, {
      returnedQuantities,
      returnsTotal: nextReturnsTotal,
      supplierCredit: roundMoney(Number(purchase.supplierCredit || 0) + supplierCredit),
      balance: nextBalance,
      paymentStatus: nextBalance > 0
        ? (paidAmount + creditApplied > 0 ? 'partial' : 'unpaid')
        : 'paid',
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(supplierRef, {
      creditBalance: nextSupplierCredit,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    createdReturn = {
      purchaseId,
      supplierId: purchase.supplierId,
      supplierName: supplierSnapshot.data().name || '',
      items: itemsToReturn,
      total: returnTotal,
      inventoryValue,
      purchasePriceVariance: priceVariance,
      balanceReduction,
      supplierCredit,
      journalEntryId,
      status: 'posted',
      createdBy: req.auth.uid
    };
    transaction.set(supplierReturnRef, { ...createdReturn, createdAt: serverTimestamp() });
  });

  res.status(201).json({ supplierReturn: { id: supplierReturnRef.id, ...createdReturn } });
}));

export default router;
