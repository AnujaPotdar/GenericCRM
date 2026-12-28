import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney, roundUnitCost } from '../modules/inventoryCosting.js';
import { calculateStockCountLine, summarizeStockCount } from '../modules/inventoryCount.js';
import { normalizeCustomFieldValues } from '../modules/customFields.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const customerCollection = (tenantId) => getFirestore().collection('tenants').doc(tenantId).collection('customers');
const supplierCollection = (tenantId) => getFirestore().collection('tenants').doc(tenantId).collection('suppliers');
const productCollection = (tenantId) => getFirestore().collection('tenants').doc(tenantId).collection('products');

function pageDocs(snapshot) {
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

router.get('/tenants/:tenantId/customers', guarded, requirePermission('customers.view'), asyncHandler(async (req, res) => {
  const snapshot = await customerCollection(req.tenantId).limit(100).get();
  res.json({ customers: pageDocs(snapshot) });
}));

router.post('/tenants/:tenantId/customers', guarded, requirePermission('customers.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'customers', body.customFields, {}, { applyDefaults: true });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 120) {
    return res.status(400).json({ error: { code: 'INVALID_CUSTOMER', message: 'Customer name must contain 2-120 characters.' } });
  }
  const customer = {
    name,
    email: typeof body.email === 'string' ? body.email.trim().slice(0, 160) : '',
    phone: typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '',
    status: body.status === 'inactive' ? 'inactive' : 'active',
    customFields,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid
  };
  const ref = await customerCollection(req.tenantId).add(customer);
  res.status(201).json({ customer: { id: ref.id, ...customer } });
}));

router.patch('/tenants/:tenantId/customers/:customerId', guarded, requirePermission('customers.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const changes = {};
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: { code: 'INVALID_CUSTOMER', message: 'Customer name must contain 2-120 characters.' } });
    }
    changes.name = name;
  }
  if (body.email !== undefined) {
    if (typeof body.email !== 'string' || body.email.length > 160) {
      return res.status(400).json({ error: { code: 'INVALID_CUSTOMER_EMAIL', message: 'Customer email must be text no longer than 160 characters.' } });
    }
    changes.email = body.email.trim();
  }
  if (body.phone !== undefined) {
    if (typeof body.phone !== 'string' || body.phone.length > 40) {
      return res.status(400).json({ error: { code: 'INVALID_CUSTOMER_PHONE', message: 'Customer phone must be text no longer than 40 characters.' } });
    }
    changes.phone = body.phone.trim();
  }
  if (body.status !== undefined) {
    if (!['active', 'inactive'].includes(body.status)) {
      return res.status(400).json({ error: { code: 'INVALID_CUSTOMER_STATUS', message: 'Customer status must be active or inactive.' } });
    }
    changes.status = body.status;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: { code: 'EMPTY_CUSTOMER_UPDATE', message: 'Provide at least one valid customer field to update.' } });
  }

  const db = getFirestore();
  const customerRef = customerCollection(req.tenantId).doc(req.params.customerId);
  let updatedCustomer;
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(customerRef);
    if (!snapshot.exists) {
      const error = new Error('Customer was not found.');
      error.status = 404;
      error.code = 'CUSTOMER_NOT_FOUND';
      throw error;
    }
    updatedCustomer = {
      ...snapshot.data(),
      ...changes,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    };
    transaction.set(customerRef, updatedCustomer, { merge: true });
  });
  res.json({ customer: { id: customerRef.id, ...updatedCustomer } });
}));

router.get('/tenants/:tenantId/customers/:customerId/activities', guarded, requirePermission('customers.view'), asyncHandler(async (req, res) => {
  const customerRef = customerCollection(req.tenantId).doc(req.params.customerId);
  const customerSnapshot = await customerRef.get();
  if (!customerSnapshot.exists) {
    return res.status(404).json({ error: { code: 'CUSTOMER_NOT_FOUND', message: 'Customer was not found.' } });
  }
  const snapshot = await customerRef.collection('activities')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ activities: pageDocs(snapshot) });
}));

router.post('/tenants/:tenantId/customers/:customerId/activities', guarded, requirePermission('customers.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const type = body.type;
  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  if (!['note', 'call', 'email', 'meeting'].includes(type) ||
      summary.length < 2 || summary.length > 160 ||
      (body.details !== undefined && typeof body.details !== 'string') ||
      (typeof body.details === 'string' && body.details.length > 2000)) {
    return res.status(400).json({
      error: { code: 'INVALID_CUSTOMER_ACTIVITY', message: 'Choose an activity type and provide a 2-160 character summary.' }
    });
  }

  const db = getFirestore();
  const customerRef = customerCollection(req.tenantId).doc(req.params.customerId);
  const activityRef = customerRef.collection('activities').doc();
  let createdActivity;
  await db.runTransaction(async (transaction) => {
    const customerSnapshot = await transaction.get(customerRef);
    if (!customerSnapshot.exists) {
      const error = new Error('Customer was not found.');
      error.status = 404;
      error.code = 'CUSTOMER_NOT_FOUND';
      throw error;
    }
    createdActivity = {
      type,
      summary,
      details: typeof body.details === 'string' ? body.details.trim() : '',
      customerId: customerRef.id,
      createdBy: req.auth.uid,
      createdAt: serverTimestamp()
    };
    transaction.set(activityRef, createdActivity);
    transaction.set(customerRef, {
      lastActivityAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });
  res.status(201).json({ activity: { id: activityRef.id, ...createdActivity } });
}));

router.get('/tenants/:tenantId/suppliers', guarded, requirePermission('suppliers.view'), asyncHandler(async (req, res) => {
  const snapshot = await supplierCollection(req.tenantId).limit(100).get();
  res.json({ suppliers: pageDocs(snapshot) });
}));

router.post('/tenants/:tenantId/suppliers', guarded, requirePermission('suppliers.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'suppliers', body.customFields, {}, { applyDefaults: true });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 120) {
    return res.status(400).json({ error: { code: 'INVALID_SUPPLIER', message: 'Supplier name must contain 2-120 characters.' } });
  }
  const supplier = {
    name,
    email: typeof body.email === 'string' ? body.email.trim().slice(0, 160) : '',
    phone: typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '',
    address: typeof body.address === 'string' ? body.address.trim().slice(0, 300) : '',
    status: body.status === 'inactive' ? 'inactive' : 'active',
    customFields,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid
  };
  const ref = await supplierCollection(req.tenantId).add(supplier);
  res.status(201).json({ supplier: { id: ref.id, ...supplier } });
}));

router.get('/tenants/:tenantId/products', guarded, requirePermission('inventory.view'), asyncHandler(async (req, res) => {
  const snapshot = await productCollection(req.tenantId).limit(100).get();
  res.json({ products: pageDocs(snapshot) });
}));

router.post('/tenants/:tenantId/products', guarded, requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'inventory', body.customFields, {}, { applyDefaults: true });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const price = Number(body.price);
  const costBasisSet = body.averageCost !== undefined && body.averageCost !== null && body.averageCost !== '';
  const averageCost = costBasisSet ? Number(body.averageCost) : 0;
  const quantity = Number(body.quantity || 0);
  const reorderLevel = Number(body.reorderLevel || 0);
  if (name.length < 2 || name.length > 160 || !Number.isFinite(price) || price < 0 ||
      (costBasisSet && (!Number.isFinite(averageCost) || averageCost < 0)) ||
      (!costBasisSet && quantity > 0) ||
      !Number.isFinite(quantity) || quantity < 0 ||
      !Number.isFinite(reorderLevel) || reorderLevel < 0) {
    return res.status(400).json({ error: { code: 'INVALID_PRODUCT', message: 'Product name, price and reorder level must be valid; opening stock requires an average cost.' } });
  }
  const product = {
    name,
    sku: typeof body.sku === 'string' ? body.sku.trim().slice(0, 80) : '',
    price,
    averageCost: roundUnitCost(averageCost),
    costBasisSet,
    category: typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '',
    customFields,
    reorderLevel,
    status: body.status === 'inactive' ? 'inactive' : 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid
  };
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const ref = productCollection(req.tenantId).doc();
  const stockRef = tenantRef.collection('stockLevels').doc(ref.id);
  const openingValue = costBasisSet ? roundMoney(quantity * product.averageCost) : 0;
  let journalEntryId = null;
  await db.runTransaction(async (transaction) => {
    if (openingValue > 0) {
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Opening inventory for ${name}`,
        lines: [
          { accountId: systemLedgerAccounts.inventory.id, debit: openingValue, credit: 0, description: 'Opening inventory value' },
          { accountId: systemLedgerAccounts.openingEquity.id, debit: 0, credit: openingValue, description: 'Opening inventory equity' }
        ],
        sourceType: 'opening_inventory',
        sourceId: ref.id,
        userId: req.auth.uid
      });
    }
    transaction.set(ref, { ...product, openingJournalEntryId: journalEntryId });
    transaction.set(stockRef, {
      productId: ref.id,
      quantity,
      reorderLevel,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    });
  });
  res.status(201).json({ product: { id: ref.id, ...product, openingJournalEntryId: journalEntryId } });
}));

router.put('/tenants/:tenantId/products/:productId/cost', guarded, requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const averageCost = Number(req.body?.averageCost);
  if (!Number.isFinite(averageCost) || averageCost < 0) {
    return res.status(400).json({ error: { code: 'INVALID_AVERAGE_COST', message: 'Average cost must be a non-negative number.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const productRef = tenantRef.collection('products').doc(req.params.productId);
  const stockRef = tenantRef.collection('stockLevels').doc(req.params.productId);
  const nextAverageCost = roundUnitCost(averageCost);
  let journalEntryId = null;

  await db.runTransaction(async (transaction) => {
    const [productSnapshot, stockSnapshot] = await Promise.all([
      transaction.get(productRef),
      transaction.get(stockRef)
    ]);
    if (!productSnapshot.exists) {
      const error = new Error('Product was not found.');
      error.status = 404;
      error.code = 'PRODUCT_NOT_FOUND';
      throw error;
    }

    const product = productSnapshot.data();
    if (product.costBasisSet) {
      const error = new Error('The average cost is already set for this product.');
      error.status = 409;
      error.code = 'PRODUCT_COST_BASIS_ALREADY_SET';
      throw error;
    }
    const quantity = Number(stockSnapshot.data()?.quantity || 0);
    const valueChange = roundMoney(quantity * nextAverageCost);
    if (valueChange !== 0) {
      const increase = valueChange > 0;
      const amount = Math.abs(valueChange);
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Inventory cost basis update for ${product.name || req.params.productId}`,
        lines: [
          { accountId: systemLedgerAccounts.inventory.id, debit: increase ? amount : 0, credit: increase ? 0 : amount, description: 'Inventory valuation adjustment' },
          { accountId: systemLedgerAccounts.openingEquity.id, debit: increase ? 0 : amount, credit: increase ? amount : 0, description: 'Opening balance adjustment' }
        ],
        sourceType: 'inventory_cost_adjustment',
        sourceId: productRef.id,
        userId: req.auth.uid
      });
    }
    transaction.set(productRef, {
      averageCost: nextAverageCost,
      costBasisSet: true,
      costBasisUpdatedAt: serverTimestamp(),
      costBasisUpdatedBy: req.auth.uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
  });

  res.json({ productId: req.params.productId, averageCost: nextAverageCost, journalEntryId });
}));

router.get('/tenants/:tenantId/inventory', guarded, requirePermission('inventory.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('stockLevels').limit(100).get();
  res.json({ stockLevels: pageDocs(snapshot) });
}));

router.put('/tenants/:tenantId/inventory/:productId', guarded, requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const quantity = Number(req.body?.quantity);
  const reorderLevel = req.body?.reorderLevel === undefined ? undefined : Number(req.body.reorderLevel);
  if (!Number.isFinite(quantity) || quantity < 0 || (reorderLevel !== undefined && (!Number.isFinite(reorderLevel) || reorderLevel < 0))) {
    return res.status(400).json({ error: { code: 'INVALID_STOCK_QUANTITY', message: 'Quantity must be numeric.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const stockRef = tenantRef.collection('stockLevels').doc(req.params.productId);
  const productRef = tenantRef.collection('products').doc(req.params.productId);
  const movementRef = tenantRef.collection('inventoryMovements').doc();
  let journalEntryId = null;
  await db.runTransaction(async (transaction) => {
    const [existing, productSnapshot] = await Promise.all([
      transaction.get(stockRef),
      transaction.get(productRef)
    ]);
    if (!productSnapshot.exists) {
      const error = new Error('Product was not found.');
      error.status = 404;
      error.code = 'PRODUCT_NOT_FOUND';
      throw error;
    }
    const current = existing.exists ? Number(existing.data()?.quantity || 0) : 0;
    const delta = quantity - current;
    const product = productSnapshot.data();
    if (delta !== 0 && current > 0 && !product.costBasisSet) {
      const error = new Error('Set the product average cost before adjusting stock with an existing quantity.');
      error.status = 409;
      error.code = 'PRODUCT_COST_BASIS_REQUIRED';
      throw error;
    }
    const averageCost = Number(product.averageCost || 0);
    const adjustmentValue = roundMoney(Math.abs(delta) * averageCost);
    if (adjustmentValue > 0) {
      const increase = delta > 0;
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Stock adjustment for ${product.name || req.params.productId}`,
        lines: [
          { accountId: systemLedgerAccounts.inventory.id, debit: increase ? adjustmentValue : 0, credit: increase ? 0 : adjustmentValue, description: 'Inventory quantity adjustment' },
          {
            accountId: systemLedgerAccounts[increase ? 'inventoryGains' : 'inventoryShrinkage'].id,
            debit: increase ? 0 : adjustmentValue,
            credit: increase ? adjustmentValue : 0,
            description: 'Inventory adjustment offset'
          }
        ],
        sourceType: 'inventory_adjustment',
        sourceId: movementRef.id,
        userId: req.auth.uid
      });
    }
    transaction.set(stockRef, {
      productId: req.params.productId,
      quantity,
      reorderLevel: reorderLevel === undefined ? existing.exists ? Number(existing.data()?.reorderLevel || 0) : 0 : reorderLevel,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(movementRef, {
      productId: req.params.productId,
      type: 'adjustment',
      quantityDelta: delta,
      journalEntryId,
      reason: typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 300) : '',
      createdAt: serverTimestamp(),
      createdBy: req.auth.uid
    });
  });
  res.json({ productId: req.params.productId, quantity });
}));

router.get('/tenants/:tenantId/stock-counts', guarded, requirePermission('inventory.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('stockCounts').orderBy('createdAt', 'desc').limit(50).get();
  res.json({ stockCounts: pageDocs(snapshot) });
}));

router.post('/tenants/:tenantId/stock-counts', guarded, requirePermission('inventory.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const items = Array.isArray(body.items) ? body.items : [];
  const validItems = items.length > 0 && items.length <= 100 && items.every((item) =>
    item && typeof item.productId === 'string' && item.productId.length > 0 &&
    (typeof item.countedQuantity === 'number' ||
      (typeof item.countedQuantity === 'string' && item.countedQuantity.trim() !== '')) &&
    Number.isFinite(Number(item.countedQuantity)) && Number(item.countedQuantity) >= 0
  );
  const productIds = items.map((item) => item?.productId);
  if (reason.length < 2 || reason.length > 250 || !validItems ||
      new Set(productIds).size !== productIds.length) {
    return res.status(400).json({
      error: { code: 'INVALID_STOCK_COUNT', message: 'Provide a reason and unique products with non-negative counted quantities.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const countRef = tenantRef.collection('stockCounts').doc();
  const productRefs = new Map(productIds.map((id) => [id, tenantRef.collection('products').doc(id)]));
  const stockRefs = new Map(productIds.map((id) => [id, tenantRef.collection('stockLevels').doc(id)]));
  const movementRefs = new Map(productIds.map((id) => [id, tenantRef.collection('inventoryMovements').doc()]));
  let stockCount;

  await db.runTransaction(async (transaction) => {
    const [productSnapshots, stockSnapshots] = await Promise.all([
      Promise.all(productIds.map((id) => transaction.get(productRefs.get(id)))),
      Promise.all(productIds.map((id) => transaction.get(stockRefs.get(id))))
    ]);
    const productsById = new Map(productSnapshots.map((snapshot) => [snapshot.id, snapshot]));
    const stocksById = new Map(stockSnapshots.map((snapshot) => [snapshot.id, snapshot]));
    for (const snapshot of productSnapshots) {
      if (!snapshot.exists) {
        const error = new Error('One or more stock-count products were not found.');
        error.status = 400;
        error.code = 'PRODUCT_NOT_FOUND';
        throw error;
      }
    }

    const lines = items.map((item) => {
      const product = productsById.get(item.productId).data();
      const stockSnapshot = stocksById.get(item.productId);
      const stock = stockSnapshot.exists ? stockSnapshot.data() : {};
      const line = calculateStockCountLine({
        productId: item.productId,
        product,
        stock,
        countedQuantity: Number(item.countedQuantity)
      });
      if (line.delta !== 0 && line.expectedQuantity > 0 && !product.costBasisSet) {
        const error = new Error(`Set the average cost for ${product.name || item.productId} before posting its count variance.`);
        error.status = 409;
        error.code = 'PRODUCT_COST_BASIS_REQUIRED';
        throw error;
      }
      return {
        ...line,
        reorderLevel: Number(stock.reorderLevel ?? product.reorderLevel ?? 0)
      };
    });
    const totals = summarizeStockCount(lines);
    const journalLines = [];
    if (totals.increaseValue > 0) {
      journalLines.push(
        { accountId: systemLedgerAccounts.inventory.id, debit: totals.increaseValue, credit: 0, description: 'Inventory increase from stock count' },
        { accountId: systemLedgerAccounts.inventoryGains.id, debit: 0, credit: totals.increaseValue, description: 'Stock count surplus' }
      );
    }
    if (totals.decreaseValue > 0) {
      journalLines.push(
        { accountId: systemLedgerAccounts.inventoryShrinkage.id, debit: totals.decreaseValue, credit: 0, description: 'Stock count shortage' },
        { accountId: systemLedgerAccounts.inventory.id, debit: 0, credit: totals.decreaseValue, description: 'Inventory decrease from stock count' }
      );
    }
    let journalEntryId = null;
    if (journalLines.length > 0) {
      journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
        description: `Stock count ${countRef.id}`,
        lines: journalLines,
        sourceType: 'stock_count',
        sourceId: countRef.id,
        userId: req.auth.uid
      });
    }

    stockCount = {
      reason,
      status: 'posted',
      lines,
      totals,
      journalEntryId,
      createdAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(countRef, stockCount);
    lines.forEach((line) => {
      if (line.delta === 0) return;
      transaction.set(stockRefs.get(line.productId), {
        productId: line.productId,
        quantity: line.countedQuantity,
        reorderLevel: line.reorderLevel,
        updatedAt: serverTimestamp(),
        updatedBy: req.auth.uid
      }, { merge: true });
      transaction.set(movementRefs.get(line.productId), {
        productId: line.productId,
        type: 'count_adjustment',
        quantityDelta: line.delta,
        referenceId: countRef.id,
        journalEntryId,
        reason,
        createdAt: serverTimestamp(),
        createdBy: req.auth.uid
      });
    });
  });

  res.status(201).json({ stockCount: { id: countRef.id, ...stockCount } });
}));

export default router;
