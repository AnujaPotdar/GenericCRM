import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { postJournalEntryInTransaction, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { normalizeCustomFieldValues } from '../modules/customFields.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const paymentMethods = new Set(['cash', 'card', 'bank', 'upi', 'other']);

router.get('/tenants/:tenantId/supplier-payments', guarded, requirePermission('purchases.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('supplierPayments')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ payments: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.get('/tenants/:tenantId/supplier-credit-applications', guarded, requirePermission('purchases.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('supplierCreditApplications')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ applications: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/supplier-payments', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'supplier-payments', body.customFields, {}, { applyDefaults: true });
  const purchaseId = typeof body.purchaseId === 'string' ? body.purchaseId : '';
  const amount = roundMoney(body.amount);
  const method = typeof body.method === 'string' ? body.method : '';
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  if (!purchaseId || !Number.isFinite(amount) || amount <= 0 ||
      !paymentMethods.has(method) || reference.length > 80) {
    return res.status(400).json({
      error: { code: 'INVALID_SUPPLIER_PAYMENT', message: 'A purchase, positive payment amount and supported payment method are required.' }
    });
  }

  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const purchaseRef = tenantRef.collection('purchases').doc(purchaseId);
  const paymentRef = tenantRef.collection('supplierPayments').doc();
  let createdPayment;

  await getFirestore().runTransaction(async (transaction) => {
    const purchaseSnapshot = await transaction.get(purchaseRef);
    if (!purchaseSnapshot.exists) {
      const error = new Error('Purchase was not found.');
      error.status = 404;
      error.code = 'PURCHASE_NOT_FOUND';
      throw error;
    }

    const purchase = purchaseSnapshot.data();
    if (purchase.status !== 'posted') {
      const error = new Error('Payments can only be applied to posted purchases.');
      error.status = 409;
      error.code = 'PURCHASE_NOT_POSTED';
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

    const balance = roundMoney(Number(purchase.balance ??
      Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) -
      Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0)));
    if (amount > balance) {
      const error = new Error('Payment amount exceeds the purchase balance.');
      error.status = 409;
      error.code = 'PAYMENT_EXCEEDS_PURCHASE_BALANCE';
      throw error;
    }
    const journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Supplier payment for ${purchase.reference || purchaseId}`,
      lines: [
        { accountId: systemLedgerAccounts.accountsPayable.id, debit: amount, credit: 0, description: 'Supplier payable settled' },
        {
          accountId: systemLedgerAccounts[method === 'cash' ? 'cash' : 'bank'].id,
          debit: 0,
          credit: amount,
          description: `Paid by ${method}`
        }
      ],
      sourceType: 'supplier_payment',
      sourceId: paymentRef.id,
      userId: req.auth.uid
    });
    const nextBalance = roundMoney(balance - amount);
    const paidAmount = roundMoney(Number(purchase.paidAmount || 0) + amount);
    transaction.set(purchaseRef, {
      balance: nextBalance,
      paidAmount,
      paymentStatus: nextBalance <= 0 ? 'paid' : 'partial',
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    createdPayment = {
      purchaseId,
      supplierId: purchase.supplierId,
      supplierName: supplierSnapshot.data().name || '',
      amount,
      method,
      reference,
      customFields,
      journalEntryId,
      status: 'posted',
      createdBy: req.auth.uid
    };
    transaction.set(paymentRef, { ...createdPayment, createdAt: serverTimestamp() });
  });

  res.status(201).json({ payment: { id: paymentRef.id, ...createdPayment } });
}));

router.post('/tenants/:tenantId/supplier-credit-applications', guarded, requirePermission('purchases.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const supplierId = typeof body.supplierId === 'string' ? body.supplierId : '';
  const purchaseId = typeof body.purchaseId === 'string' ? body.purchaseId : '';
  const amount = roundMoney(body.amount);
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  if (!supplierId || !purchaseId || !Number.isFinite(amount) || amount <= 0 || reference.length > 80) {
    return res.status(400).json({
      error: { code: 'INVALID_CREDIT_APPLICATION', message: 'Supplier, purchase and a positive credit amount are required.' }
    });
  }

  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const supplierRef = tenantRef.collection('suppliers').doc(supplierId);
  const purchaseRef = tenantRef.collection('purchases').doc(purchaseId);
  const applicationRef = tenantRef.collection('supplierCreditApplications').doc();
  let createdApplication;

  await getFirestore().runTransaction(async (transaction) => {
    const [supplierSnapshot, purchaseSnapshot] = await Promise.all([
      transaction.get(supplierRef),
      transaction.get(purchaseRef)
    ]);
    if (!supplierSnapshot.exists) {
      const error = new Error('Supplier was not found.');
      error.status = 404;
      error.code = 'SUPPLIER_NOT_FOUND';
      throw error;
    }
    if (!purchaseSnapshot.exists) {
      const error = new Error('Purchase was not found.');
      error.status = 404;
      error.code = 'PURCHASE_NOT_FOUND';
      throw error;
    }

    const supplier = supplierSnapshot.data();
    const purchase = purchaseSnapshot.data();
    if (purchase.status !== 'posted' || purchase.supplierId !== supplierId) {
      const error = new Error('Credit can only be applied to a posted purchase for the selected supplier.');
      error.status = 409;
      error.code = 'SUPPLIER_PURCHASE_MISMATCH';
      throw error;
    }
    const supplierCredit = roundMoney(Number(supplier.creditBalance || 0));
    const balance = roundMoney(Number(purchase.balance ??
      Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) -
      Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0)));
    if (amount > supplierCredit || amount > balance) {
      const error = new Error('Credit application exceeds the available supplier credit or purchase balance.');
      error.status = 409;
      error.code = 'CREDIT_APPLICATION_EXCEEDS_BALANCE';
      throw error;
    }

    const journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Supplier credit applied to ${purchase.reference || purchaseId}`,
      lines: [
        { accountId: systemLedgerAccounts.accountsPayable.id, debit: amount, credit: 0, description: 'Supplier payable reduced' },
        { accountId: systemLedgerAccounts.supplierCredits.id, debit: 0, credit: amount, description: 'Supplier credit applied' }
      ],
      sourceType: 'supplier_credit_application',
      sourceId: applicationRef.id,
      userId: req.auth.uid
    });
    const nextSupplierCredit = roundMoney(supplierCredit - amount);
    const nextBalance = roundMoney(balance - amount);
    const creditApplied = roundMoney(Number(purchase.creditApplied || 0) + amount);
    transaction.set(supplierRef, {
      creditBalance: nextSupplierCredit,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(purchaseRef, {
      balance: nextBalance,
      creditApplied,
      paymentStatus: nextBalance <= 0 ? 'paid' : 'partial',
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    createdApplication = {
      supplierId,
      supplierName: supplier.name || '',
      purchaseId,
      amount,
      reference,
      journalEntryId,
      status: 'posted',
      createdBy: req.auth.uid
    };
    transaction.set(applicationRef, { ...createdApplication, createdAt: serverTimestamp() });
  });

  res.status(201).json({ application: { id: applicationRef.id, ...createdApplication } });
}));

export default router;
