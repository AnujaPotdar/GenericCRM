import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { normalizeCustomFieldValues } from '../modules/customFields.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney, weightedAverageCost } from '../modules/inventoryCosting.js';
import { calculatePurchaseReceipt } from '../modules/purchaseOrders.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

function validDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function defaultDueDate() {
  return new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
}

async function postPurchaseInTransaction(transaction, tenantRef, {
  purchaseRef,
  supplierId,
  items,
  reference,
  dueDate,
  customFields = {},
  sourcePurchaseOrderId = '',
  userId
}) {
  const supplierRef = tenantRef.collection('suppliers').doc(supplierId);
  const productIds = [...new Set(items.map((item) => item.productId))];
  const supplierSnapshot = await transaction.get(supplierRef);
  if (!supplierSnapshot.exists) {
    const error = new Error('Supplier was not found.');
    error.status = 400;
    error.code = 'SUPPLIER_NOT_FOUND';
    throw error;
  }
  const productSnapshots = await Promise.all(productIds.map((productId) =>
    transaction.get(tenantRef.collection('products').doc(productId))
  ));
  for (const snapshot of productSnapshots) {
    if (!snapshot.exists) {
      const error = new Error('One or more purchase products were not found.');
      error.status = 400;
      error.code = 'PRODUCT_NOT_FOUND';
      throw error;
    }
  }
  const stockSnapshots = await Promise.all(productIds.map((productId) =>
    transaction.get(tenantRef.collection('stockLevels').doc(productId))
  ));
  const incomingByProduct = new Map();
  items.forEach((item) => {
    const incoming = incomingByProduct.get(item.productId) || { quantity: 0, value: 0 };
    incoming.quantity += item.quantity;
    incoming.value = roundMoney(incoming.value + roundMoney(item.quantity * item.unitCost));
    incomingByProduct.set(item.productId, incoming);
  });
  const costUpdates = productIds.map((productId, index) => {
    const product = productSnapshots[index].data();
    const currentQuantity = Number(stockSnapshots[index].data()?.quantity || 0);
    if (currentQuantity > 0 && !product.costBasisSet) {
      const error = new Error(`Set the average cost for product ${product.name || productId} before purchasing more stock.`);
      error.status = 409;
      error.code = 'PRODUCT_COST_BASIS_REQUIRED';
      throw error;
    }
    const incoming = incomingByProduct.get(productId);
    return {
      productId,
      quantity: incoming.quantity,
      averageCost: weightedAverageCost(
        currentQuantity,
        Number(product.averageCost || 0),
        incoming.quantity,
        incoming.value
      )
    };
  });
  const total = roundMoney(items.reduce((sum, item) =>
    sum + roundMoney(item.quantity * item.unitCost), 0));
  let journalEntryId = null;
  if (total > 0) {
    journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Purchase ${reference || purchaseRef.id}`,
      lines: [
        { accountId: systemLedgerAccounts.inventory.id, debit: total, credit: 0, description: 'Inventory purchased' },
        { accountId: systemLedgerAccounts.accountsPayable.id, debit: 0, credit: total, description: 'Supplier payable' }
      ],
      sourceType: sourcePurchaseOrderId ? 'purchase_order_receipt' : 'purchase',
      sourceId: purchaseRef.id,
      userId
    });
  }
  const supplier = supplierSnapshot.data();
  const purchase = {
    supplierId,
    supplierName: supplier.name || '',
    items,
    subtotal: total,
    total,
    balance: total,
    paidAmount: 0,
    creditApplied: 0,
    paymentStatus: 'unpaid',
    journalEntryId,
    status: 'posted',
    reference,
    dueDate,
    customFields,
    ...(sourcePurchaseOrderId ? { sourcePurchaseOrderId } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: userId
  };
  transaction.set(purchaseRef, purchase);

  costUpdates.forEach((update, index) => {
    const productRef = tenantRef.collection('products').doc(update.productId);
    const stockRef = tenantRef.collection('stockLevels').doc(update.productId);
    const stock = stockSnapshots[index].data() || {};
    transaction.set(productRef, {
      averageCost: update.averageCost,
      costBasisSet: true,
      updatedAt: serverTimestamp(),
      updatedBy: userId
    }, { merge: true });
    transaction.set(stockRef, {
      productId: update.productId,
      quantity: Number(stock.quantity || 0) + update.quantity,
      reorderLevel: Number(stock.reorderLevel || 0),
      updatedAt: serverTimestamp(),
      updatedBy: userId
    }, { merge: true });

    transaction.set(tenantRef.collection('inventoryMovements').doc(), {
      productId: update.productId,
      type: 'purchase',
      quantityDelta: update.quantity,
      referenceId: purchaseRef.id,
      reason: sourcePurchaseOrderId ? 'Purchase order receipt' : 'Purchase posting',
      createdAt: serverTimestamp(),
      createdBy: userId
    });
  });
  return { purchase, total, journalEntryId };
}

router.get('/tenants/:tenantId/purchases', guarded, requirePermission('purchases.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('purchases')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ purchases: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.get('/tenants/:tenantId/purchase-orders', guarded, requirePermission('purchases.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('purchaseOrders')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ purchaseOrders: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/purchase-orders', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'purchases', body.customFields, {}, { applyDefaults: true });
  const supplierId = typeof body.supplierId === 'string' ? body.supplierId : '';
  const items = Array.isArray(body.items) ? body.items : [];
  const normalizedItems = items.map((item) => ({
    productId: typeof item?.productId === 'string' ? item.productId : '',
    description: typeof item?.description === 'string' ? item.description.slice(0, 300) : '',
    orderedQuantity: Number(item?.quantity),
    unitCost: Number(item?.unitCost)
  }));
  if (!supplierId || normalizedItems.length === 0 || normalizedItems.length > 100 ||
      normalizedItems.some((item) =>
        !item.productId || !Number.isFinite(item.orderedQuantity) || item.orderedQuantity <= 0 ||
        !Number.isFinite(item.unitCost) || item.unitCost < 0
      ) ||
      new Set(normalizedItems.map((item) => item.productId)).size !== normalizedItems.length) {
    return res.status(400).json({
      error: { code: 'INVALID_PURCHASE_ORDER', message: 'A supplier and unique products with positive quantities and valid costs are required.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const purchaseOrderRef = tenantRef.collection('purchaseOrders').doc();
  const supplierRef = tenantRef.collection('suppliers').doc(supplierId);
  let purchaseOrder;
  await db.runTransaction(async (transaction) => {
    const [supplierSnapshot, productSnapshots] = await Promise.all([
      transaction.get(supplierRef),
      Promise.all(normalizedItems.map((item) => transaction.get(tenantRef.collection('products').doc(item.productId))))
    ]);
    if (!supplierSnapshot.exists) {
      const error = new Error('Supplier was not found.');
      error.status = 400;
      error.code = 'SUPPLIER_NOT_FOUND';
      throw error;
    }
    if (productSnapshots.some((snapshot) => !snapshot.exists)) {
      const error = new Error('One or more purchase-order products were not found.');
      error.status = 400;
      error.code = 'PRODUCT_NOT_FOUND';
      throw error;
    }
    const orderItems = normalizedItems.map((item, index) => ({
      ...item,
      description: item.description || productSnapshots[index].data().name || item.productId,
      receivedQuantity: 0
    }));
    purchaseOrder = {
      supplierId,
      supplierName: supplierSnapshot.data().name || '',
      items: orderItems,
      total: roundMoney(orderItems.reduce((sum, item) =>
        sum + roundMoney(item.orderedQuantity * item.unitCost), 0)),
      reference: typeof body.reference === 'string' ? body.reference.slice(0, 80) : '',
      customFields,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(purchaseOrderRef, purchaseOrder);
  });
  res.status(201).json({ purchaseOrder: { id: purchaseOrderRef.id, ...purchaseOrder } });
}));

router.post('/tenants/:tenantId/purchase-orders/:purchaseOrderId/receive', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const dueDate = body.dueDate === undefined ? defaultDueDate() : body.dueDate;
  if (!validDateOnly(dueDate)) {
    return res.status(400).json({ error: { code: 'INVALID_PURCHASE_DUE_DATE', message: 'Due date must be a valid YYYY-MM-DD date.' } });
  }
  if (body.items !== undefined && (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100)) {
    return res.status(400).json({
      error: { code: 'INVALID_PURCHASE_RECEIPT', message: 'Receipt items must be a non-empty list.' }
    });
  }
  const requestedItems = Array.isArray(body.items) ? body.items : null;
  if (requestedItems && (
    requestedItems.some((item) =>
      !item || typeof item.productId !== 'string' ||
      !(typeof item.quantity === 'number' || (typeof item.quantity === 'string' && item.quantity.trim() !== '')) ||
      !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0
    ) ||
    new Set(requestedItems.map((item) => item.productId)).size !== requestedItems.length
  )) {
    return res.status(400).json({
      error: { code: 'INVALID_PURCHASE_RECEIPT_ITEM', message: 'Receipt quantities must be positive and each order item may be received once.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const purchaseOrderRef = tenantRef.collection('purchaseOrders').doc(req.params.purchaseOrderId);
  const purchaseRef = tenantRef.collection('purchases').doc();
  const receiptRef = purchaseOrderRef.collection('receipts').doc();
  let receipt;
  await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(purchaseOrderRef);
    if (!orderSnapshot.exists) {
      const error = new Error('Purchase order was not found.');
      error.status = 404;
      error.code = 'PURCHASE_ORDER_NOT_FOUND';
      throw error;
    }
    const order = orderSnapshot.data();
    if (!['open', 'partially_received'].includes(order.status)) {
      const error = new Error('Only open purchase orders can receive stock.');
      error.status = 409;
      error.code = 'PURCHASE_ORDER_NOT_OPEN';
      throw error;
    }
    const { receivedItems, updatedItems, status } = calculatePurchaseReceipt(order.items || [], requestedItems);

    const reference = typeof body.reference === 'string' && body.reference.trim()
      ? body.reference.trim().slice(0, 80)
      : `${order.reference || purchaseOrderRef.id}-R${receiptRef.id.slice(0, 6)}`;
    const posted = await postPurchaseInTransaction(transaction, tenantRef, {
      purchaseRef,
      supplierId: order.supplierId,
      items: receivedItems,
      reference,
      dueDate,
      customFields: order.customFields || {},
      sourcePurchaseOrderId: purchaseOrderRef.id,
      userId: req.auth.uid
    });
    transaction.set(purchaseOrderRef, {
      items: updatedItems,
      status,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    receipt = {
      purchaseId: purchaseRef.id,
      reference,
      items: receivedItems,
      total: posted.total,
      journalEntryId: posted.journalEntryId,
      createdAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(receiptRef, receipt);
  });
  res.status(201).json({
    receipt: { id: receiptRef.id, ...receipt },
    purchaseId: purchaseRef.id
  });
}));

router.post('/tenants/:tenantId/purchase-orders/:purchaseOrderId/cancel', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const orderRef = getFirestore().collection('tenants').doc(req.tenantId)
    .collection('purchaseOrders').doc(req.params.purchaseOrderId);
  let status;
  await getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    if (!snapshot.exists) {
      const error = new Error('Purchase order was not found.');
      error.status = 404;
      error.code = 'PURCHASE_ORDER_NOT_FOUND';
      throw error;
    }
    const order = snapshot.data();
    if (!['open', 'partially_received'].includes(order.status)) {
      const error = new Error('Only open or partially received purchase orders can be cancelled.');
      error.status = 409;
      error.code = 'PURCHASE_ORDER_CANNOT_CANCEL';
      throw error;
    }
    status = 'cancelled';
    transaction.set(orderRef, {
      status,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });
  res.json({ purchaseOrderId: req.params.purchaseOrderId, status });
}));

router.post('/tenants/:tenantId/purchases', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'purchases', body.customFields, {}, { applyDefaults: true });
  const dueDate = body.dueDate === undefined ? defaultDueDate() : body.dueDate;
  if (!validDateOnly(dueDate)) {
    return res.status(400).json({ error: { code: 'INVALID_PURCHASE_DUE_DATE', message: 'Due date must be a valid YYYY-MM-DD date.' } });
  }
  const supplierId = typeof body.supplierId === 'string' ? body.supplierId : '';
  const items = Array.isArray(body.items) ? body.items : [];
  if (!supplierId || items.length === 0) {
    return res.status(400).json({ error: { code: 'INVALID_PURCHASE', message: 'Supplier and at least one item are required.' } });
  }

  const normalizedItems = items.map((item) => ({
    productId: typeof item.productId === 'string' ? item.productId : '',
    description: typeof item.description === 'string' ? item.description.slice(0, 300) : '',
    quantity: Number(item.quantity),
    unitCost: Number(item.unitCost)
  }));

  if (normalizedItems.some((item) =>
    !item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0 ||
    !Number.isFinite(item.unitCost) || item.unitCost < 0
  )) {
    return res.status(400).json({ error: { code: 'INVALID_PURCHASE_ITEM', message: 'Purchase items require a product, positive quantity and non-negative cost.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const purchaseRef = tenantRef.collection('purchases').doc();
  const reference = typeof body.reference === 'string' ? body.reference.slice(0, 80) : '';
  let result;
  await db.runTransaction(async (transaction) => {
    result = await postPurchaseInTransaction(transaction, tenantRef, {
      purchaseRef,
      supplierId,
      items: normalizedItems,
      reference,
      dueDate,
      customFields,
      userId: req.auth.uid
    });
  });

  res.status(201).json({
    purchase: {
      id: purchaseRef.id,
      supplierId,
      items: normalizedItems,
      total: result.total,
      balance: result.total,
      dueDate,
      journalEntryId: result.journalEntryId,
      status: 'posted'
    }
  });
}));

export default router;
