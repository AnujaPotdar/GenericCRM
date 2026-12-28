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

router.get('/tenants/:tenantId/expenses', guarded, requirePermission('accounts.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('expenses')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ expenses: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/expenses', guarded, requirePermission('accounts.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'expenses', body.customFields, {}, { applyDefaults: true });
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const amount = Math.round((Number(body.amount) + Number.EPSILON) * 100) / 100;
  const paymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod : 'cash';
  if (description.length < 2 || description.length > 300 || category.length < 2 ||
      category.length > 80 || !Number.isFinite(amount) || amount <= 0 ||
      !['cash', 'bank'].includes(paymentMethod)) {
    return res.status(400).json({
      error: { code: 'INVALID_EXPENSE', message: 'Description, category, positive amount and supported payment method are required.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const expenseRef = tenantRef.collection('expenses').doc();
  let journalEntryId;
  await db.runTransaction(async (transaction) => {
    journalEntryId = await postJournalEntryInTransaction(transaction, tenantRef, {
      description: `Expense: ${description}`,
      lines: [
        {
          accountId: systemLedgerAccounts.operatingExpenses.id,
          debit: amount,
          credit: 0,
          description: category
        },
        {
          accountId: systemLedgerAccounts[paymentMethod].id,
          debit: 0,
          credit: amount,
          description: `Paid by ${paymentMethod}`
        }
      ],
      sourceType: 'expense',
      sourceId: expenseRef.id,
      userId: req.auth.uid
    });

    transaction.set(expenseRef, {
      description,
      category,
      amount,
      paymentMethod,
      status: 'posted',
      reference: typeof body.reference === 'string' ? body.reference.slice(0, 80) : '',
      customFields,
      journalEntryId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    });
  });
  res.status(201).json({
    expense: { id: expenseRef.id, description, category, amount, paymentMethod, status: 'posted', journalEntryId }
  });
}));

export default router;
