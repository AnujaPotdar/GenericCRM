import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { industryCatalog } from '../modules/industries.js';
import { calculateInvoiceItems } from '../modules/taxCalculation.js';
import { roundMoney } from '../modules/inventoryCosting.js';
import { calculatePrice } from '../modules/pricingEngine.js';
import { canTransitionRestaurantOrder } from '../modules/restaurantOrders.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

async function requireRestaurantTenant(req, res) {
  const tenantSnapshot = await getFirestore().collection('platformTenants').doc(req.tenantId).get();
  if (tenantSnapshot.data()?.categoryId !== 'restaurant') {
    res.status(409).json({
      error: { code: 'RESTAURANT_WORKFLOW_UNAVAILABLE', message: 'Restaurant workflows are only available to restaurant and cafe workspaces.' }
    });
    return false;
  }
  return true;
}

router.get('/industries', authenticate, (req, res) => {
  res.json({ industries: Object.values(industryCatalog) });
});

router.get('/tenants/:tenantId/industry', guarded, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const [tenantSnap, configSnap] = await Promise.all([
    db.collection('platformTenants').doc(req.tenantId).get(),
    db.collection('tenants').doc(req.tenantId).collection('config').doc('industry').get()
  ]);
  const industryId = tenantSnap.data()?.categoryId;
  res.json({
    categoryId: industryId || null,
    industry: industryCatalog[industryId] || null,
    configuration: configSnap.exists ? configSnap.data() : {}
  });
}));

router.put('/tenants/:tenantId/industry/configuration', guarded, asyncHandler(async (req, res) => {
  const tenantSnap = await getFirestore().collection('platformTenants').doc(req.tenantId).get();
  const industryId = tenantSnap.data()?.categoryId;
  const industry = industryCatalog[industryId];
  if (!industry) {
    return res.status(409).json({ error: { code: 'INDUSTRY_NOT_CONFIGURED', message: 'Select a supported business category first.' } });
  }

  const configuration = req.body?.configuration;
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
    return res.status(400).json({ error: { code: 'INVALID_INDUSTRY_CONFIGURATION', message: 'Configuration must be an object.' } });
  }

  const allowedKeys = new Set(industry.fields.map((field) => field.key));
  const invalidKeys = Object.keys(configuration).filter((key) => !allowedKeys.has(key));
  if (invalidKeys.length) {
    return res.status(400).json({
      error: { code: 'UNKNOWN_INDUSTRY_FIELDS', message: 'Configuration contains unsupported fields.', details: invalidKeys }
    });
  }

  const normalized = Object.fromEntries(Object.entries(configuration).slice(0, 50));
  await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('config').doc('industry')
    .set({
      industryId,
      values: normalized,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });

  res.json({ industryId, configuration: normalized });
}));

router.get('/tenants/:tenantId/restaurant/orders', guarded, requirePermission('restaurant.view'), asyncHandler(async (req, res) => {
  if (!await requireRestaurantTenant(req, res)) return;
  const snapshot = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('restaurantOrders').orderBy('createdAt', 'desc').limit(100).get();
  res.json({ orders: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/restaurant/orders', guarded, requirePermission('restaurant.manage'), asyncHandler(async (req, res) => {
  if (!await requireRestaurantTenant(req, res)) return;
  const body = req.body || {};
  const orderType = body.orderType;
  const tableNumber = typeof body.tableNumber === 'string' ? body.tableNumber.trim() : '';
  const customerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const discountPercent = body.discountPercent === undefined || body.discountPercent === '' ? 0 : Number(body.discountPercent);
  const items = Array.isArray(body.items) ? body.items : [];
  const validItems = items.length > 0 && items.length <= 30 && items.every((item) =>
    item && typeof item.productId === 'string' && item.productId.length > 0 &&
    Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 && Number(item.quantity) <= 1000 &&
    (item.notes === undefined || typeof item.notes === 'string') &&
    (typeof item.notes !== 'string' || item.notes.length <= 300)
  );
  if (!['dine-in', 'takeaway', 'delivery'].includes(orderType) ||
      (orderType === 'dine-in' && (tableNumber.length < 1 || tableNumber.length > 30)) ||
      tableNumber.length > 30 || notes.length > 500 || !validItems ||
      !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100 ||
      (body.customerId !== undefined && typeof body.customerId !== 'string')) {
    return res.status(400).json({
      error: { code: 'INVALID_RESTAURANT_ORDER', message: 'Choose an order type and provide valid menu items; dine-in orders require a table number.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const orderRef = tenantRef.collection('restaurantOrders').doc();
  const productIds = [...new Set(items.map((item) => item.productId))];
  const productsRef = tenantRef.collection('products');
  const pricingRef = tenantRef.collection('config').doc('pricing');
  let createdOrder;
  await db.runTransaction(async (transaction) => {
    const [productSnapshots, pricingSnapshot] = await Promise.all([
      Promise.all(productIds.map((id) => transaction.get(productsRef.doc(id)))),
      transaction.get(pricingRef)
    ]);
    const productsById = new Map(productSnapshots.map((snapshot) => [snapshot.id, snapshot]));
    for (const snapshot of productSnapshots) {
      if (!snapshot.exists || snapshot.data().status === 'inactive') {
        const error = new Error('One or more selected menu items are unavailable.');
        error.status = 400;
        error.code = 'MENU_ITEM_UNAVAILABLE';
        throw error;
      }
    }

    if (customerId) {
      const customerSnapshot = await transaction.get(tenantRef.collection('customers').doc(customerId));
      if (!customerSnapshot.exists || customerSnapshot.data().status === 'inactive') {
        const error = new Error('Selected customer was not found or is inactive.');
        error.status = 400;
        error.code = 'CUSTOMER_NOT_FOUND';
        throw error;
      }
    }

    const configuration = pricingSnapshot.exists && pricingSnapshot.data()?.categoryId === 'restaurant'
      ? pricingSnapshot.data()?.configuration || {}
      : {};
    const orderItems = items.map((item) => {
      const product = productsById.get(item.productId).data();
      const quantity = Number(item.quantity);
      const price = calculatePrice('restaurant', {
        quantity,
        unitPrice: Number(product.price || 0),
        variant: item.variant,
        discountPercent
      }, { configuration });
      const unitPrice = price.unitPrice;
      return {
        productId: item.productId,
        name: product.name,
        quantity,
        unitPrice,
        discountAmount: price.discountAmount,
        lineTotal: roundMoney(quantity * unitPrice - price.discountAmount),
        pricingSnapshot: price.pricingSnapshot,
        variant: price.pricingSnapshot.variant || null,
        notes: typeof item.notes === 'string' ? item.notes.trim() : ''
      };
    });
    createdOrder = {
      orderType,
      tableNumber: orderType === 'dine-in' ? tableNumber : '',
      customerId,
      items: orderItems,
      total: roundMoney(orderItems.reduce((sum, item) => sum + item.lineTotal, 0)),
      pricingStrategy: 'menu',
      notes,
      status: 'queued',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(orderRef, createdOrder);
  });
  res.status(201).json({ order: { id: orderRef.id, ...createdOrder } });
}));

router.patch('/tenants/:tenantId/restaurant/orders/:orderId/status', guarded, requirePermission('restaurant.manage'), asyncHandler(async (req, res) => {
  if (!await requireRestaurantTenant(req, res)) return;
  const nextStatus = req.body?.status;
  if (typeof nextStatus !== 'string') {
    return res.status(400).json({ error: { code: 'INVALID_ORDER_STATUS', message: 'A valid next order status is required.' } });
  }
  if (req.body?.cancellationReason !== undefined &&
      (typeof req.body.cancellationReason !== 'string' || req.body.cancellationReason.trim().length > 250)) {
    return res.status(400).json({ error: { code: 'INVALID_CANCELLATION_REASON', message: 'Cancellation reason must be text no longer than 250 characters.' } });
  }

  const db = getFirestore();
  const orderRef = db.collection('tenants').doc(req.tenantId)
    .collection('restaurantOrders').doc(req.params.orderId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    if (!snapshot.exists) {
      const error = new Error('Restaurant order was not found.');
      error.status = 404;
      error.code = 'RESTAURANT_ORDER_NOT_FOUND';
      throw error;
    }
    const order = snapshot.data();
    if (!canTransitionRestaurantOrder(order.status, nextStatus)) {
      const error = new Error(`Restaurant order cannot move from ${order.status} to ${nextStatus}.`);
      error.status = 409;
      error.code = 'INVALID_ORDER_TRANSITION';
      throw error;
    }
    transaction.set(orderRef, {
      status: nextStatus,
      cancellationReason: nextStatus === 'cancelled'
        ? (req.body.cancellationReason || '').trim()
        : '',
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });
  res.json({ orderId: req.params.orderId, status: nextStatus });
}));

router.post('/tenants/:tenantId/restaurant/orders/:orderId/invoice', guarded, requirePermission('restaurant.manage'), asyncHandler(async (req, res) => {
  if (!await requireRestaurantTenant(req, res)) return;
  const requestedCustomerId = typeof req.body?.customerId === 'string' ? req.body.customerId.trim() : '';
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const orderRef = tenantRef.collection('restaurantOrders').doc(req.params.orderId);
  const invoiceRef = tenantRef.collection('invoices').doc();
  let invoice;

  await db.runTransaction(async (transaction) => {
    const [orderSnapshot, taxSettingsSnapshot] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(tenantRef.collection('config').doc('taxSettings'))
    ]);
    if (!orderSnapshot.exists) {
      const error = new Error('Restaurant order was not found.');
      error.status = 404;
      error.code = 'RESTAURANT_ORDER_NOT_FOUND';
      throw error;
    }
    const order = orderSnapshot.data();
    if (order.status !== 'served') {
      const error = new Error('Only served restaurant orders can be billed.');
      error.status = 409;
      error.code = 'ORDER_NOT_SERVED';
      throw error;
    }
    if (order.invoiceId) {
      const error = new Error('This restaurant order already has an invoice.');
      error.status = 409;
      error.code = 'ORDER_ALREADY_BILLED';
      throw error;
    }
    const customerId = requestedCustomerId || order.customerId;
    if (!customerId) {
      const error = new Error('Select a customer before creating the invoice draft.');
      error.status = 400;
      error.code = 'CUSTOMER_REQUIRED';
      throw error;
    }
    const customerSnapshot = await transaction.get(tenantRef.collection('customers').doc(customerId));
    if (!customerSnapshot.exists || customerSnapshot.data().status === 'inactive') {
      const error = new Error('Selected customer was not found or is inactive.');
      error.status = 400;
      error.code = 'CUSTOMER_NOT_FOUND';
      throw error;
    }

    const taxSettings = taxSettingsSnapshot.exists
      ? taxSettingsSnapshot.data()
      : { mode: 'exclusive', rates: [], defaultRateId: '' };
    const items = calculateInvoiceItems(order.items.map((item) => ({
      itemType: 'product',
      productId: item.productId,
      description: item.name,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      discountAmount: Number(item.discountAmount || 0),
      pricingSnapshot: item.pricingSnapshot,
      ...(item.variant ? { variant: item.variant } : {})
    })), taxSettings);
    const subtotal = roundMoney(items.reduce((sum, item) => sum + item.subtotal, 0));
    const taxTotal = roundMoney(items.reduce((sum, item) => sum + item.taxAmount, 0));
    const total = roundMoney(items.reduce((sum, item) => sum + item.total, 0));
    const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    invoice = {
      customerId,
      customerName: customerSnapshot.data().name || '',
      restaurantOrderId: orderRef.id,
      items,
      pricingStrategy: 'menu',
      subtotal,
      taxTotal,
      taxMode: taxSettings.mode === 'inclusive' ? 'inclusive' : 'exclusive',
      total,
      status: 'draft',
      reference: `Cafe-${orderRef.id.slice(0, 8)}`,
      balance: total,
      dueDate,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(invoiceRef, invoice);
    transaction.set(orderRef, {
      customerId,
      invoiceId: invoiceRef.id,
      invoiceStatus: 'draft',
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });

  res.status(201).json({
    invoice: {
      id: invoiceRef.id,
      reference: invoice.reference,
      total: invoice.total,
      dueDate: invoice.dueDate,
      status: invoice.status
    }
  });
}));

export default router;
