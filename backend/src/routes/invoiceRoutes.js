import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney, roundUnitCost } from '../modules/inventoryCosting.js';
import { calculateInvoiceItems } from '../modules/taxCalculation.js';
import { normalizeCustomFieldValues } from '../modules/customFields.js';
import { calculatePrice, pricingStrategyForCategory } from '../modules/pricingEngine.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

router.get('/tenants/:tenantId/invoices', guarded, requirePermission('billing.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('invoices')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ invoices: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/invoices', guarded, requirePermission('billing.create'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const db = getFirestore();
  const [tenantSnapshot, pricingSnapshot] = await Promise.all([
    db.collection('platformTenants').doc(req.tenantId).get(),
    db.collection('tenants').doc(req.tenantId).collection('config').doc('pricing').get()
  ]);
  if (!tenantSnapshot.exists) {
    return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Business workspace was not found.' } });
  }
  const categoryId = tenantSnapshot.data()?.categoryId || 'general';
  const strategy = pricingStrategyForCategory(categoryId);
  if (strategy === 'booking-duration') {
    return res.status(409).json({
      error: { code: 'HOTEL_BOOKING_REQUIRED', message: 'Hotel sales must be created from a room booking.' }
    });
  }
  const configuration = pricingSnapshot.exists && pricingSnapshot.data()?.categoryId === categoryId
    ? pricingSnapshot.data()?.configuration || {}
    : {};
  const customFields = await normalizeCustomFieldValues(db, req.tenantId, 'invoices', body.customFields, {}, { applyDefaults: true });
  const customerId = typeof body.customerId === 'string' ? body.customerId : '';
  const items = Array.isArray(body.items) ? body.items : [];
  const suppliedDueDate = body.dueDate;
  const parsedDueDate = typeof suppliedDueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(suppliedDueDate)
    ? new Date(`${suppliedDueDate}T00:00:00.000Z`)
    : null;
  if (suppliedDueDate !== undefined && (!parsedDueDate ||
      !Number.isFinite(parsedDueDate.getTime()) ||
      parsedDueDate.toISOString().slice(0, 10) !== suppliedDueDate)) {
    return res.status(400).json({ error: { code: 'INVALID_INVOICE_DUE_DATE', message: 'Invoice due date must be a valid YYYY-MM-DD date.' } });
  }
  if (!customerId || items.length === 0) {
    return res.status(400).json({ error: { code: 'INVALID_INVOICE', message: 'Customer and at least one item are required.' } });
  }
  const dueDate = suppliedDueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const normalizedItems = items.map((item) => ({
    itemType: item.itemType === 'service' ? 'service' : 'product',
    productId: typeof item.productId === 'string' ? item.productId : '',
    description: typeof item.description === 'string' ? item.description.slice(0, 300) : '',
    quantity: Number(item.quantity),
    unitPrice: Number(item.unitPrice || 0),
    ...(item.discountPercent !== undefined ? { discountPercent: Number(item.discountPercent) } : {}),
    ...(item.discountAmount !== undefined ? { discountAmount: Number(item.discountAmount) } : {}),
    variant: item.variant && typeof item.variant === 'object' && !Array.isArray(item.variant) ? item.variant : null,
    ...(item.metalType !== undefined ? { metalType: item.metalType } : {}),
    ...(item.purity !== undefined ? { purity: item.purity } : {}),
    ...(item.grossWeight !== undefined ? { grossWeight: item.grossWeight } : {}),
    ...(item.netWeight !== undefined ? { netWeight: item.netWeight } : {}),
    ...(item.makingCharge !== undefined ? { makingCharge: item.makingCharge } : {}),
    ...(item.wastagePercent !== undefined ? { wastagePercent: item.wastagePercent } : {}),
    ...(item.stoneCharge !== undefined ? { stoneCharge: item.stoneCharge } : {}),
    ...(item.taxRateId === undefined
      ? {}
      : { taxRateId: typeof item.taxRateId === 'string' ? item.taxRateId.trim() : item.taxRateId })
  }));

  if (normalizedItems.some((item) =>
    (item.itemType === 'product' && !item.productId) ||
    (item.itemType === 'service' && !item.description) ||
    !Number.isFinite(item.quantity) || item.quantity <= 0 ||
    (item.taxRateId !== undefined && typeof item.taxRateId !== 'string')
  )) {
    return res.status(400).json({ error: { code: 'INVALID_INVOICE_ITEM', message: 'Invoice items require a product or service description and a positive quantity.' } });
  }

  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const invoiceRef = tenantRef.collection('invoices').doc();
  const productIds = [...new Set(normalizedItems.filter((item) => item.itemType === 'product').map((item) => item.productId))];
  const [customerSnapshot, productSnapshots] = await Promise.all([
    tenantRef.collection('customers').doc(customerId).get(),
    Promise.all(productIds.map((productId) =>
      tenantRef.collection('products').doc(productId).get()
    ))
  ]);
  if (!customerSnapshot.exists) {
    return res.status(400).json({ error: { code: 'CUSTOMER_NOT_FOUND', message: 'Customer was not found.' } });
  }
  const productsById = new Map(productIds.map((productId, index) => [productId, productSnapshots[index]]));
  if (productSnapshots.some((snapshot) => !snapshot.exists)) {
    return res.status(400).json({ error: { code: 'PRODUCT_NOT_FOUND', message: 'One or more invoice products were not found.' } });
  }
  const invoiceItems = normalizedItems.map((item) => ({
    ...item,
    description: item.description || productsById.get(item.productId)?.data()?.name || 'Product'
  }));
  const customerName = customerSnapshot.data()?.name || '';
  const taxSettingsSnapshot = await tenantRef.collection('config').doc('taxSettings').get();
  const taxSettings = taxSettingsSnapshot.exists
    ? taxSettingsSnapshot.data()
    : { mode: 'exclusive', rates: [], defaultRateId: '' };
  const pricedItems = invoiceItems.map((item) => {
    const pricingInput = strategy === 'weight-rate'
      ? item
      : item.itemType === 'product'
        ? { ...item, unitPrice: Number(productsById.get(item.productId).data()?.price || 0) }
        : item;
    const price = calculatePrice(categoryId, pricingInput, { configuration });
    const itemForInvoice = { ...item };
    delete itemForInvoice.discountPercent;
    return {
      ...itemForInvoice,
      quantity: price.quantity || item.quantity,
      unitPrice: price.unitPrice,
      discountAmount: price.discountAmount,
      pricingSnapshot: price.pricingSnapshot
    };
  });
  const taxedItems = calculateInvoiceItems(pricedItems, taxSettings);
  const subtotal = roundMoney(taxedItems.reduce((sum, item) => sum + item.subtotal, 0));
  const taxTotal = roundMoney(taxedItems.reduce((sum, item) => sum + item.taxAmount, 0));
  const total = roundMoney(taxedItems.reduce((sum, item) => sum + item.total, 0));
  await invoiceRef.set({
    customerId,
    customerName,
    items: taxedItems,
    pricingStrategy: strategy,
    subtotal,
    taxTotal,
    taxMode: taxSettings.mode === 'inclusive' ? 'inclusive' : 'exclusive',
    total,
    dueDate,
    status: 'draft',
    reference: typeof body.reference === 'string' ? body.reference.slice(0, 80) : '',
    customFields,
    balance: total,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid
  });
  res.status(201).json({
    invoice: {
      id: invoiceRef.id,
      customerId,
      customerName,
      items: taxedItems,
      subtotal,
      taxTotal,
      total,
      dueDate,
      status: 'draft'
    }
  });
}));

router.post('/tenants/:tenantId/invoices/:invoiceId/post', guarded, requirePermission('billing.post'), asyncHandler(async (req, res) => {
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const invoiceRef = tenantRef.collection('invoices').doc(req.params.invoiceId);

  await db.runTransaction(async (transaction) => {
    const invoiceSnapshot = await transaction.get(invoiceRef);
    if (!invoiceSnapshot.exists) {
      const error = new Error('Invoice was not found.');
      error.status = 404;
      error.code = 'INVOICE_NOT_FOUND';
      throw error;
    }
    const invoice = invoiceSnapshot.data();
    if (invoice.status !== 'draft') {
      const error = new Error('Only draft invoices can be posted.');
      error.status = 409;
      error.code = 'INVOICE_NOT_DRAFT';
      throw error;
    }

    const customerSnapshot = await transaction.get(tenantRef.collection('customers').doc(invoice.customerId));
    if (!customerSnapshot.exists) {
      const error = new Error('Customer was not found.');
      error.status = 400;
      error.code = 'CUSTOMER_NOT_FOUND';
      throw error;
    }

    const items = invoice.items || [];
    const productItems = items.filter((item) => item.itemType !== 'service' && item.itemType !== 'booking');
    const productIds = [...new Set(productItems.map((item) => item.productId))];
    const productSnapshots = await Promise.all(productIds.map((productId) =>
      transaction.get(tenantRef.collection('products').doc(productId))
    ));
    const stockSnapshots = await Promise.all(productIds.map((productId) =>
      transaction.get(tenantRef.collection('stockLevels').doc(productId))
    ));

    const productsById = new Map(productIds.map((productId, index) => [productId, productSnapshots[index]]));
    const stocksById = new Map(productIds.map((productId, index) => [productId, stockSnapshots[index]]));
    const quantitiesByProduct = new Map();
    productItems.forEach((item) => {
      quantitiesByProduct.set(item.productId, (quantitiesByProduct.get(item.productId) || 0) + item.quantity);
    });
    productIds.forEach((productId) => {
      const productSnapshot = productsById.get(productId);
      if (!productSnapshot.exists) {
        const error = new Error('One or more invoice products were not found.');
        error.status = 400;
        error.code = 'PRODUCT_NOT_FOUND';
        throw error;
      }
      const product = productSnapshot.data();
      const available = Number(stocksById.get(productId).data()?.quantity || 0);
      if (available > 0 && !product.costBasisSet) {
        const productName = typeof product.name === 'string' && product.name.trim() ? product.name.trim() : 'the selected product';
        const error = new Error(`Set the average cost for ${productName} before selling it.`);
        error.status = 409;
        error.code = 'PRODUCT_COST_BASIS_REQUIRED';
        throw error;
      }
      const requestedQuantity = quantitiesByProduct.get(productId);
      if (available < requestedQuantity) {
        const productName = typeof product.name === 'string' && product.name.trim() ? product.name.trim() : 'the selected product';
        const error = new Error(`Insufficient stock for ${productName}: ${available} available, ${requestedQuantity} requested.`);
        error.status = 409;
        error.code = 'INSUFFICIENT_STOCK';
        throw error;
      }
    });

    const costedItems = items.map((item) => item.itemType === 'service' || item.itemType === 'booking'
      ? item
      : {
        ...item,
        unitCost: roundUnitCost(Number(productsById.get(item.productId).data().averageCost || 0))
      });
    const costOfGoodsSold = roundMoney(productItems.reduce((sum, item) =>
      sum + roundMoney(item.quantity * roundUnitCost(Number(productsById.get(item.productId).data().averageCost || 0))), 0));
    const invoiceSubtotal = Number(invoice.subtotal ?? invoice.total ?? 0);
    const invoiceTax = Number(invoice.taxTotal || 0);
    const invoiceTotal = Number(invoice.total ?? invoiceSubtotal + invoiceTax);
    let journalEntryId = null;
    if (invoiceTotal > 0 || costOfGoodsSold > 0) {
      const journalLines = [
        { accountId: systemLedgerAccounts.accountsReceivable.id, debit: invoiceTotal, credit: 0, description: 'Customer receivable' },
        { accountId: systemLedgerAccounts.salesRevenue.id, debit: 0, credit: invoiceSubtotal, description: 'Sales revenue before tax' }
      ];
      if (invoiceTax > 0) {
        journalLines.push({
          accountId: systemLedgerAccounts.salesTaxPayable.id,
          debit: 0,
          credit: invoiceTax,
          description: 'Sales tax collected'
        });
      }
      if (costOfGoodsSold > 0) {
        journalLines.push(
          { accountId: systemLedgerAccounts.costOfGoodsSold.id, debit: costOfGoodsSold, credit: 0, description: 'Cost of goods sold' },
          { accountId: systemLedgerAccounts.inventory.id, debit: 0, credit: costOfGoodsSold, description: 'Inventory cost relieved' }
        );
      }
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Sale ${invoice.reference || invoiceRef.id}`,
        lines: journalLines,
        sourceType: 'invoice',
        sourceId: invoiceRef.id,
        userId: req.auth.uid
      });
    }

    productIds.forEach((productId) => {
      const stockRef = tenantRef.collection('stockLevels').doc(productId);
      const available = Number(stocksById.get(productId).data()?.quantity || 0);
      transaction.set(stockRef, {
        productId,
        quantity: available - quantitiesByProduct.get(productId),
        reorderLevel: Number(stocksById.get(productId).data()?.reorderLevel || 0),
        updatedAt: serverTimestamp(),
        updatedBy: req.auth.uid
      }, { merge: true });

      transaction.set(tenantRef.collection('inventoryMovements').doc(), {
        productId,
        type: 'sale',
        quantityDelta: -quantitiesByProduct.get(productId),
        referenceId: invoiceRef.id,
        reason: 'Invoice posting',
        createdAt: serverTimestamp(),
        createdBy: req.auth.uid
      });
    });

    transaction.set(invoiceRef, {
      customerName: customerSnapshot.data()?.name || '',
      items: costedItems,
      costOfGoodsSold,
      status: 'posted',
      postedAt: serverTimestamp(),
      journalEntryId,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });

  res.json({ invoiceId: req.params.invoiceId, status: 'posted' });
}));

export default router;
