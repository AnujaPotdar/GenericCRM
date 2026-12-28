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

router.get('/tenants/:tenantId/payments', guarded, requirePermission('billing.view'), asyncHandler(async (req, res) => {
  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const snapshot = await tenantRef.collection('payments')
    .orderBy('createdAt', 'desc').limit(100).get();
  const paymentData = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const invoiceIds = [...new Set(paymentData.map((payment) => payment.invoiceId).filter(Boolean))];
  const invoiceSnapshots = await Promise.all(invoiceIds.map((invoiceId) =>
    tenantRef.collection('invoices').doc(invoiceId).get()
  ));
  const invoicesById = new Map(invoiceIds.map((invoiceId, index) => [invoiceId, invoiceSnapshots[index]]));
  const customerIds = [...new Set(invoiceSnapshots
    .filter((invoiceSnapshot) => invoiceSnapshot.exists)
    .map((invoiceSnapshot) => invoiceSnapshot.data().customerId)
    .filter(Boolean))];
  const customerSnapshots = await Promise.all(customerIds.map((customerId) =>
    tenantRef.collection('customers').doc(customerId).get()
  ));
  const customersById = new Map(customerIds.map((customerId, index) => [customerId, customerSnapshots[index]]));

  res.json({
    payments: paymentData.map((payment) => {
      const invoiceSnapshot = invoicesById.get(payment.invoiceId);
      const invoice = invoiceSnapshot?.exists ? invoiceSnapshot.data() : {};
      const customer = customersById.get(invoice.customerId);
      return {
        ...payment,
        invoiceReference: payment.invoiceReference || invoice.reference || '',
        customerName: payment.customerName || invoice.customerName || customer?.data()?.name || ''
      };
    })
  });
}));

router.post('/tenants/:tenantId/payments', guarded, requirePermission('billing.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'payments', body.customFields, {}, { applyDefaults: true });
  const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId : '';
  const amount = Math.round((Number(body.amount) + Number.EPSILON) * 100) / 100;
  const method = typeof body.method === 'string' ? body.method : 'other';
  if (!invoiceId || !Number.isFinite(amount) || amount <= 0 ||
      !['cash', 'card', 'bank', 'upi', 'other'].includes(method)) {
    return res.status(400).json({ error: { code: 'INVALID_PAYMENT', message: 'Invoice and a positive payment amount are required.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const invoiceRef = tenantRef.collection('invoices').doc(invoiceId);
  const paymentRef = tenantRef.collection('payments').doc();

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
      const error = new Error('Payments can only be applied to posted invoices.');
      error.status = 409;
      error.code = 'INVOICE_NOT_POSTED';
      throw error;
    }
    const balance = roundMoney(Number(invoice.balance ?? invoice.total ?? 0));
    if (amount > balance) {
      const error = new Error('Payment amount exceeds the invoice balance.');
      error.status = 409;
      error.code = 'PAYMENT_EXCEEDS_BALANCE';
      throw error;
    }
    const customerSnapshot = !invoice.customerName && invoice.customerId
      ? await transaction.get(tenantRef.collection('customers').doc(invoice.customerId))
      : null;
    const customerName = invoice.customerName || customerSnapshot?.data()?.name || '';

    const journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Payment for invoice ${invoice.reference || invoiceId}`,
      lines: [
        {
          accountId: systemLedgerAccounts[method === 'cash' ? 'cash' : 'bank'].id,
          debit: amount,
          credit: 0,
          description: `Payment received via ${method}`
        },
        { accountId: systemLedgerAccounts.accountsReceivable.id, debit: 0, credit: amount, description: 'Customer payment' }
      ],
      sourceType: 'customer_payment',
      sourceId: paymentRef.id,
      userId: req.auth.uid
    });
    const nextBalance = roundMoney(balance - amount);
    transaction.set(invoiceRef, {
      balance: nextBalance,
      paymentStatus: nextBalance <= 0 ? 'paid' : 'partial',
      paidAmount: roundMoney(Number(invoice.paidAmount || 0) + amount),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(paymentRef, {
      invoiceId,
      invoiceReference: invoice.reference || '',
      customerName,
      amount,
      method,
      reference: typeof body.reference === 'string' ? body.reference.slice(0, 80) : '',
      customFields,
      journalEntryId,
      status: 'posted',
      createdAt: serverTimestamp(),
      createdBy: req.auth.uid
    });
  });

  res.status(201).json({ paymentId: paymentRef.id, invoiceId, amount, status: 'posted' });
}));

export default router;
