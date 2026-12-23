import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney, roundUnitCost, weightedAverageCost } from '../modules/inventoryCosting.js';
import { calculateLineAmounts } from '../modules/taxCalculation.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

router.get('/tenants/:tenantId/sales-returns', guarded, requirePermission('billing.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('salesReturns')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ returns: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/sales-returns', guarded, requirePermission('billing.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId : '';
  const items = Array.isArray(body.items) ? body.items : [];
  const normalizedItems = items.map((item) => ({
    itemIndex: Number(item.itemIndex),
    quantity: Number(item.quantity)
  }));
  if (!invoiceId || normalizedItems.length === 0 ||
      normalizedItems.some((item) => !Number.isInteger(item.itemIndex) || item.itemIndex < 0 ||
        !Number.isFinite(item.quantity) || item.quantity <= 0) ||
      new Set(normalizedItems.map((item) => item.itemIndex)).size !== normalizedItems.length) {
    return res.status(400).json({
      error: { code: 'INVALID_SALES_RETURN', message: 'A posted invoice and unique invoice items with positive return quantities are required.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const invoiceRef = tenantRef.collection('invoices').doc(invoiceId);
  const returnRef = tenantRef.collection('salesReturns').doc();
  let createdReturn;

  await db.runTransaction(async (transaction) => {
    const invoiceSnapshot = await transaction.get(invoiceRef);
    if (!invoiceSnapshot.exists) {
      const error = new Error('Invoice was not found.');
      error.status = 404;
      error.code = 'INVOICE_NOT_FOUND';
      throw error;
    }

    const invoice = invoiceSnapshot.data();
    if (invoice.status !== 'posted') {
      const error = new Error('Only posted invoices can be returned.');
      error.status = 409;
      error.code = 'INVOICE_NOT_POSTED';
      throw error;
    }
    if (normalizedItems.some(({ itemIndex }) => itemIndex >= (invoice.items || []).length)) {
      const error = new Error('One or more invoice items were not found.');
      error.status = 400;
      error.code = 'INVALID_RETURN_ITEM';
      throw error;
    }

    const invoiceItems = invoice.items || [];
    const returnedQuantities = { ...(invoice.returnedQuantities || {}) };
    const itemsToReturn = normalizedItems.map(({ itemIndex, quantity }) => {
      const soldItem = invoiceItems[itemIndex];
      const alreadyReturned = Number(returnedQuantities[String(itemIndex)] || 0);
      if (alreadyReturned + quantity > Number(soldItem.quantity)) {
        const error = new Error(`Return quantity exceeds the remaining quantity for ${soldItem.description || 'an invoice item'}.`);
        error.status = 409;
        error.code = 'RETURN_EXCEEDS_SOLD_QUANTITY';
        throw error;
      }
      if (soldItem.unitCost === undefined || soldItem.unitCost === null ||
          !Number.isFinite(Number(soldItem.unitCost))) {
        const error = new Error('This invoice predates inventory costing; reconcile its item cost before processing a return.');
        error.status = 409;
        error.code = 'RETURN_COST_BASIS_UNAVAILABLE';
        throw error;
      }
      const amounts = calculateLineAmounts(
        quantity,
        Number(soldItem.unitPrice),
        Number(soldItem.taxRate || 0),
        soldItem.taxMode || invoice.taxMode || 'exclusive'
      );
      return {
        itemIndex,
        productId: soldItem.productId,
        description: soldItem.description || '',
        quantity,
        unitPrice: Number(soldItem.unitPrice),
        amount: amounts.total,
        netAmount: amounts.subtotal,
        taxAmount: amounts.taxAmount,
        taxRate: Number(soldItem.taxRate || 0),
        taxMode: soldItem.taxMode || invoice.taxMode || 'exclusive',
        unitCost: roundUnitCost(Number(soldItem.unitCost || 0)),
        costAmount: roundMoney(quantity * Number(soldItem.unitCost || 0))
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
    const stocksById = new Map(productIds.map((productId, index) => [productId, stockSnapshots[index].data() || {}]));
    const costUpdates = productIds.map((productId) => {
      const currentStock = stocksById.get(productId);
      const product = productsById.get(productId);
      const currentQuantity = Number(currentStock.quantity || 0);
      if (currentQuantity > 0 && !product.costBasisSet) {
        const error = new Error(`Set the average cost for product ${product.name || productId} before restocking it.`);
        error.status = 409;
        error.code = 'PRODUCT_COST_BASIS_REQUIRED';
        throw error;
      }
      const returnedItems = itemsToReturn.filter((item) => item.productId === productId);
      const incomingQuantity = returnedItems.reduce((sum, item) => sum + item.quantity, 0);
      const incomingValue = roundMoney(returnedItems.reduce((sum, item) => sum + item.costAmount, 0));
      return {
        productId,
        incomingQuantity,
        averageCost: weightedAverageCost(
          currentQuantity,
          Number(product.averageCost || 0),
          incomingQuantity,
          incomingValue
        )
      };
    });

    itemsToReturn.forEach((item) => {
      returnedQuantities[String(item.itemIndex)] =
        Number(returnedQuantities[String(item.itemIndex)] || 0) + item.quantity;
    });
    const returnTotal = roundMoney(itemsToReturn.reduce((sum, item) => sum + item.amount, 0));
    const returnNetTotal = roundMoney(itemsToReturn.reduce((sum, item) => sum + item.netAmount, 0));
    const returnTaxTotal = roundMoney(itemsToReturn.reduce((sum, item) => sum + item.taxAmount, 0));
    const currentBalance = Math.max(0, Number(invoice.balance ?? invoice.total ?? 0));
    const balanceReduction = roundMoney(Math.min(currentBalance, returnTotal));
    const nextBalance = roundMoney(currentBalance - balanceReduction);
    const customerCredit = roundMoney(returnTotal - balanceReduction);
    const nextReturnsTotal = roundMoney(Number(invoice.returnsTotal || 0) + returnTotal);
    const nextReturnsNetTotal = roundMoney(Number(invoice.returnsNetTotal || 0) + returnNetTotal);
    const nextReturnsTaxTotal = roundMoney(Number(invoice.returnsTaxTotal || 0) + returnTaxTotal);
    const netTotal = Math.max(0, Number(invoice.total || 0) - nextReturnsTotal);
    const nextCustomerCredit = roundMoney(Number(invoice.customerCredit || 0) + customerCredit);
    const costOfGoodsReturned = roundMoney(itemsToReturn.reduce((sum, item) => sum + item.costAmount, 0));
    let journalEntryId = null;
    if (returnTotal > 0 || costOfGoodsReturned > 0) {
      const journalLines = [
        { accountId: systemLedgerAccounts.salesReturns.id, debit: returnNetTotal, credit: 0, description: 'Returned goods before tax' },
        { accountId: systemLedgerAccounts.accountsReceivable.id, debit: 0, credit: balanceReduction, description: 'Invoice balance reduced' },
        { accountId: systemLedgerAccounts.customerCredits.id, debit: 0, credit: customerCredit, description: 'Customer credit issued' }
      ];
      if (returnTaxTotal > 0) {
        journalLines.push({
          accountId: systemLedgerAccounts.salesTaxPayable.id,
          debit: returnTaxTotal,
          credit: 0,
          description: 'Sales tax reversed on returned goods'
        });
      }
      if (costOfGoodsReturned > 0) {
        journalLines.push(
          { accountId: systemLedgerAccounts.inventory.id, debit: costOfGoodsReturned, credit: 0, description: 'Returned inventory at original cost' },
          { accountId: systemLedgerAccounts.costOfGoodsSold.id, debit: 0, credit: costOfGoodsReturned, description: 'Cost of goods sold reversed' }
        );
      }
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Sales return ${invoice.reference || invoiceId}`,
        lines: journalLines,
        sourceType: 'sales_return',
        sourceId: returnRef.id,
        userId: req.auth.uid
      });
    }

    costUpdates.forEach((update) => {
      const productId = update.productId;
      const stock = stocksById.get(productId);
      transaction.set(tenantRef.collection('stockLevels').doc(productId), {
        productId,
        quantity: Number(stock.quantity || 0) + update.incomingQuantity,
        reorderLevel: Number(stock.reorderLevel || 0),
        updatedAt: serverTimestamp(),
        updatedBy: req.auth.uid
      }, { merge: true });

      transaction.set(tenantRef.collection('inventoryMovements').doc(), {
        productId,
        type: 'sales_return',
        quantityDelta: update.incomingQuantity,
        referenceId: returnRef.id,
        reason: 'Sales return',
        createdAt: serverTimestamp(),
        createdBy: req.auth.uid
      });
      transaction.set(tenantRef.collection('products').doc(productId), {
        averageCost: update.averageCost,
        costBasisSet: true,
        updatedAt: serverTimestamp(),
        updatedBy: req.auth.uid
      }, { merge: true });
    });

    transaction.set(invoiceRef, {
      returnedQuantities,
      returnsTotal: nextReturnsTotal,
      returnsNetTotal: nextReturnsNetTotal,
      returnsTaxTotal: nextReturnsTaxTotal,
      balance: nextBalance,
      customerCredit: nextCustomerCredit,
      paymentStatus: nextBalance > 0
        ? (nextBalance < netTotal ? 'partial' : 'unpaid')
        : (nextCustomerCredit > 0 ? 'credit_due' : 'paid'),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    createdReturn = {
      invoiceId,
      customerId: invoice.customerId,
      items: itemsToReturn,
      total: returnTotal,
      netAmount: returnNetTotal,
      taxAmount: returnTaxTotal,
      costOfGoodsReturned,
      balanceReduction,
      customerCredit,
      journalEntryId,
      refundedAmount: 0,
      refundStatus: 'none',
      status: 'posted',
      createdBy: req.auth.uid
    };
    transaction.set(returnRef, { ...createdReturn, createdAt: serverTimestamp() });
  });

  res.status(201).json({ salesReturn: { id: returnRef.id, ...createdReturn } });
}));

router.post('/tenants/:tenantId/sales-returns/:salesReturnId/refund', guarded, requirePermission('billing.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const amount = roundMoney(body.amount);
  const method = typeof body.method === 'string' ? body.method : '';
  const allowedMethods = new Set(['cash', 'card', 'bank', 'upi', 'other']);
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  if (!Number.isFinite(amount) || amount <= 0 || !allowedMethods.has(method) || reference.length > 80) {
    return res.status(400).json({
      error: { code: 'INVALID_REFUND', message: 'A positive refund amount and supported payment method are required.' }
    });
  }

  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const salesReturnRef = tenantRef.collection('salesReturns').doc(req.params.salesReturnId);
  const refundRef = tenantRef.collection('refunds').doc();
  let createdRefund;

  await getFirestore().runTransaction(async (transaction) => {
    const salesReturnSnapshot = await transaction.get(salesReturnRef);
    if (!salesReturnSnapshot.exists) {
      const error = new Error('Sales return was not found.');
      error.status = 404;
      error.code = 'SALES_RETURN_NOT_FOUND';
      throw error;
    }

    const salesReturn = salesReturnSnapshot.data();
    const invoiceRef = tenantRef.collection('invoices').doc(salesReturn.invoiceId);
    const invoiceSnapshot = await transaction.get(invoiceRef);
    if (!invoiceSnapshot.exists) {
      const error = new Error('Invoice was not found.');
      error.status = 404;
      error.code = 'INVOICE_NOT_FOUND';
      throw error;
    }

    const invoice = invoiceSnapshot.data();
    const returnCreditRemaining = roundMoney(
      Number(salesReturn.customerCredit || 0) - Number(salesReturn.refundedAmount || 0)
    );
    const invoiceCredit = roundMoney(Number(invoice.customerCredit || 0));
    if (salesReturn.status !== 'posted' || amount > returnCreditRemaining || amount > invoiceCredit) {
      const error = new Error('Refund amount exceeds the available customer credit for this return.');
      error.status = 409;
      error.code = 'REFUND_EXCEEDS_CUSTOMER_CREDIT';
      throw error;
    }

    const refundedAmount = roundMoney(Number(salesReturn.refundedAmount || 0) + amount);
    const nextInvoiceCredit = roundMoney(invoiceCredit - amount);
    const balance = Math.max(0, Number(invoice.balance ?? invoice.total ?? 0));
    const netTotal = Math.max(0, Number(invoice.total || 0) - Number(invoice.returnsTotal || 0));
    const journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Refund for sales return ${salesReturnRef.id}`,
      lines: [
        { accountId: systemLedgerAccounts.customerCredits.id, debit: amount, credit: 0, description: 'Customer credit refunded' },
        {
          accountId: systemLedgerAccounts[method === 'cash' ? 'cash' : 'bank'].id,
          debit: 0,
          credit: amount,
          description: `Refund paid via ${method}`
        }
      ],
      sourceType: 'customer_refund',
      sourceId: refundRef.id,
      userId: req.auth.uid
    });
    transaction.set(salesReturnRef, {
      refundedAmount,
      refundStatus: refundedAmount >= Number(salesReturn.customerCredit || 0) ? 'refunded' : 'partial',
      lastRefundMethod: method,
      lastRefundReference: reference,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(invoiceRef, {
      customerCredit: nextInvoiceCredit,
      paymentStatus: balance > 0
        ? (balance < netTotal ? 'partial' : 'unpaid')
        : (nextInvoiceCredit > 0 ? 'credit_due' : 'paid'),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    createdRefund = {
      salesReturnId: salesReturnRef.id,
      invoiceId: salesReturn.invoiceId,
      customerId: salesReturn.customerId || invoice.customerId || '',
      amount,
      method,
      reference,
      journalEntryId,
      status: 'posted',
      createdBy: req.auth.uid
    };
    transaction.set(refundRef, { ...createdRefund, createdAt: serverTimestamp() });
  });

  res.status(201).json({ refund: { id: refundRef.id, ...createdRefund } });
}));

export default router;
