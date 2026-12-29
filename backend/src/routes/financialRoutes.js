import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { normalBalanceDelta, normalizeAccountBalance, systemLedgerAccounts } from '../modules/ledgerPosting.js';
import { roundMoney } from '../modules/inventoryCosting.js';
import { buildActivityReport, buildActivityReportByPeriod, buildBalanceSheet, buildPayablesAging, buildReceivablesAging, buildTrialBalance } from '../modules/financialStatements.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

function toDocument(doc) {
  return { id: doc.id, ...doc.data() };
}

function validLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return false;
  if (lines.some((line) =>
    typeof line.accountId !== 'string' ||
    !Number.isFinite(Number(line.debit)) ||
    !Number.isFinite(Number(line.credit)) ||
    Number(line.debit) < 0 ||
    Number(line.credit) < 0 ||
    (Number(line.debit) > 0 && Number(line.credit) > 0)
  )) return false;
  const debits = lines.reduce((sum, line) => sum + Number(line.debit || 0), 0);
  const credits = lines.reduce((sum, line) => sum + Number(line.credit || 0), 0);
  return debits > 0 && debits === credits;
}

function dateParam(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

router.get('/tenants/:tenantId/accounts', guarded, requirePermission('accounts.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('accounts').limit(200).get();
  res.json({
    accounts: snapshot.docs.map((doc) => ({
      ...toDocument(doc),
      balance: normalizeAccountBalance(doc.data()),
      balanceConventionVersion: 2
    }))
  });
}));

router.get('/tenants/:tenantId/tax-settings', guarded, requirePermission('billing.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('config').doc('taxSettings').get();
  const settings = snapshot.exists
    ? snapshot.data()
    : { mode: 'exclusive', rates: [], defaultRateId: '' };
  res.json({
    taxSettings: {
      mode: settings.mode === 'inclusive' ? 'inclusive' : 'exclusive',
      rates: settings.rates || [],
      defaultRateId: settings.defaultRateId || ''
    },
    canManage: req.permissions.includes('accounts.post')
  });
}));

router.put('/tenants/:tenantId/tax-settings', guarded, requirePermission('accounts.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const ratesInput = Array.isArray(body.rates) ? body.rates : null;
  if (!['exclusive', 'inclusive'].includes(body.mode) || !ratesInput || ratesInput.length > 20) {
    return res.status(400).json({
      error: { code: 'INVALID_TAX_SETTINGS', message: 'Choose a tax mode and provide no more than 20 tax rates.' }
    });
  }
  if (ratesInput.some((rate) => !rate || typeof rate !== 'object' || Array.isArray(rate))) {
    return res.status(400).json({
      error: { code: 'INVALID_TAX_RATE', message: 'Each tax rate must be an object.' }
    });
  }

  const rates = ratesInput.map((rate) => ({
    id: typeof rate.id === 'string' ? rate.id.trim() : '',
    name: typeof rate.name === 'string' ? rate.name.trim() : '',
    rate: rate.rate === null || rate.rate === undefined || rate.rate === ''
      ? NaN
      : Number(rate.rate),
    active: rate.active === undefined ? true : rate.active
  }));
  const rateIds = rates.map((rate) => rate.id);
  if (rates.some((rate) => !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(rate.id) ||
      rate.name.length < 2 || rate.name.length > 80 ||
      !Number.isFinite(rate.rate) || rate.rate < 0 || rate.rate > 100 ||
      typeof rate.active !== 'boolean') ||
      new Set(rateIds).size !== rateIds.length) {
    return res.status(400).json({
      error: { code: 'INVALID_TAX_RATE', message: 'Tax rates require unique IDs, names and percentages from 0 to 100.' }
    });
  }

  if (body.defaultRateId !== undefined && typeof body.defaultRateId !== 'string') {
    return res.status(400).json({
      error: { code: 'INVALID_DEFAULT_TAX_RATE', message: 'defaultRateId must be a string.' }
    });
  }
  const defaultRateId = typeof body.defaultRateId === 'string' ? body.defaultRateId : '';
  if (defaultRateId && !rates.some((rate) => rate.id === defaultRateId && rate.active)) {
    return res.status(400).json({
      error: { code: 'INVALID_DEFAULT_TAX_RATE', message: 'The default tax rate must be active.' }
    });
  }

  const taxSettings = { mode: body.mode, rates, defaultRateId };
  await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('config').doc('taxSettings').set({
      ...taxSettings,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    });
  res.json({ taxSettings });
}));

router.post('/tenants/:tenantId/accounts', guarded, requirePermission('accounts.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 120 || !['asset', 'liability', 'equity', 'revenue', 'expense'].includes(body.type)) {
    return res.status(400).json({ error: { code: 'INVALID_ACCOUNT', message: 'Account name and a valid account type are required.' } });
  }
  const account = {
    name,
    code: typeof body.code === 'string' ? body.code.trim().slice(0, 30) : '',
    type: body.type,
    balance: 0,
    balanceConventionVersion: 2,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid
  };
  const ref = await getFirestore().collection('tenants').doc(req.tenantId).collection('accounts').add(account);
  res.status(201).json({ account: { id: ref.id, ...account } });
}));

router.get('/tenants/:tenantId/journal-entries', guarded, requirePermission('accounts.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('journalEntries')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ entries: snapshot.docs.map(toDocument) });
}));

router.post('/tenants/:tenantId/journal-entries', guarded, requirePermission('accounts.post'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const lines = Array.isArray(body.lines) ? body.lines.map((line) => ({
    accountId: line.accountId,
    debit: Number(line.debit || 0),
    credit: Number(line.credit || 0),
    description: typeof line.description === 'string' ? line.description.slice(0, 300) : ''
  })) : [];

  if (!validLines(lines) || (typeof body.description !== 'string' && body.description !== undefined)) {
    return res.status(400).json({
      error: { code: 'INVALID_JOURNAL_ENTRY', message: 'Journal lines must balance and contain valid account amounts.' }
    });
  }

  const db = getFirestore();
  const entriesRef = db.collection('tenants').doc(req.tenantId).collection('journalEntries');
  const accountsRef = db.collection('tenants').doc(req.tenantId).collection('accounts');
  const entryRef = entriesRef.doc();

  await db.runTransaction(async (transaction) => {
    const accountIds = [...new Set(lines.map((line) => line.accountId))];
    const accountSnapshots = await Promise.all(accountIds.map((accountId) => transaction.get(accountsRef.doc(accountId))));
    const accountsById = new Map(accountSnapshots.map((snapshot, index) => [accountIds[index], snapshot]));
    for (const snapshot of accountSnapshots) {
      if (!snapshot.exists) {
        const error = new Error('One or more journal accounts do not exist.');
        error.status = 400;
        error.code = 'UNKNOWN_ACCOUNT';
        throw error;
      }
      if (snapshot.data().status === 'inactive') {
        const error = new Error(`Journal account ${snapshot.data().name || snapshot.id} is inactive.`);
        error.status = 409;
        error.code = 'INACTIVE_ACCOUNT';
        throw error;
      }
    }

    const normalizedDescription = typeof body.description === 'string' ? body.description.slice(0, 500) : '';
    transaction.set(entryRef, {
      description: normalizedDescription,
      lines,
      status: 'posted',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    });

    accountIds.forEach((accountId) => {
      const account = accountsById.get(accountId).data();
      const totals = lines.reduce((amounts, line) => {
        if (line.accountId !== accountId) return amounts;
        amounts.debit += Number(line.debit || 0);
        amounts.credit += Number(line.credit || 0);
        return amounts;
      }, { debit: 0, credit: 0 });
      transaction.set(accountsRef.doc(accountId), {
        balance: normalizeAccountBalance(account) + normalBalanceDelta(account.type, totals.debit, totals.credit),
        balanceConventionVersion: 2,
        updatedAt: serverTimestamp()
      }, { merge: true });
    });
  });

  res.status(201).json({ entry: { id: entryRef.id, description: body.description || '', lines, status: 'posted' } });
}));

router.post('/tenants/:tenantId/journal-entries/:entryId/reverse', guarded, requirePermission('accounts.post'), asyncHandler(async (req, res) => {
  const db = getFirestore();
  const entriesRef = db.collection('tenants').doc(req.tenantId).collection('journalEntries');
  const sourceRef = entriesRef.doc(req.params.entryId);
  const reversalRef = entriesRef.doc();

  await db.runTransaction(async (transaction) => {
    const source = await transaction.get(sourceRef);
    if (!source.exists) {
      const error = new Error('Journal entry was not found.');
      error.status = 404;
      error.code = 'ENTRY_NOT_FOUND';
      throw error;
    }
    const sourceData = source.data();
    if (sourceData.status === 'reversed') {
      const error = new Error('Journal entry is already reversed.');
      error.status = 409;
      error.code = 'ENTRY_ALREADY_REVERSED';
      throw error;
    }

    const reversedLines = (sourceData.lines || []).map((line) => ({
      ...line,
      debit: Number(line.credit || 0),
      credit: Number(line.debit || 0)
    }));
    const accountIds = [...new Set(reversedLines.map((line) => line.accountId))];
    const accountsRef = db.collection('tenants').doc(req.tenantId).collection('accounts');
    const accountSnapshots = await Promise.all(accountIds.map((accountId) =>
      transaction.get(accountsRef.doc(accountId))
    ));
    const accountsById = new Map(accountSnapshots.map((snapshot, index) => [accountIds[index], snapshot]));
    for (const snapshot of accountSnapshots) {
      if (!snapshot.exists) {
        const error = new Error('One or more journal accounts no longer exist.');
        error.status = 409;
        error.code = 'UNKNOWN_ACCOUNT';
        throw error;
      }
    }

    transaction.set(reversalRef, {
      description: `Reversal of ${req.params.entryId}`,
      lines: reversedLines,
      status: 'posted',
      reversalOf: req.params.entryId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    });

    accountIds.forEach((accountId) => {
      const account = accountsById.get(accountId).data();
      const totals = reversedLines.reduce((amounts, line) => {
        if (line.accountId !== accountId) return amounts;
        amounts.debit += Number(line.debit || 0);
        amounts.credit += Number(line.credit || 0);
        return amounts;
      }, { debit: 0, credit: 0 });
      transaction.set(
        accountsRef.doc(accountId),
        {
          balance: normalizeAccountBalance(account) + normalBalanceDelta(account.type, totals.debit, totals.credit),
          balanceConventionVersion: 2,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    });

    transaction.set(sourceRef, {
      status: 'reversed',
      reversedByEntryId: reversalRef.id,
      updatedAt: serverTimestamp()
    }, { merge: true });
  });

  res.status(201).json({ reversalId: reversalRef.id });
}));

router.get('/tenants/:tenantId/reports/activity', guarded, requirePermission('reports.view'), asyncHandler(async (req, res) => {
  const from = dateParam(req.query.from);
  const to = dateParam(req.query.to);
  const groupBy = req.query.groupBy;
  if (!from || !to || from > to) {
    return res.status(400).json({
      error: { code: 'INVALID_REPORT_DATE_RANGE', message: 'Provide valid from and to dates with from on or before to.' }
    });
  }
  if (groupBy !== undefined && !['day', 'month', 'year'].includes(groupBy)) {
    return res.status(400).json({
      error: { code: 'INVALID_REPORT_GROUPING', message: 'Choose day, month, or year for report grouping.' }
    });
  }
  const endExclusive = new Date(to);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const [invoiceSnapshot, returnSnapshot, expenseSnapshot] = await Promise.all([
    tenantRef.collection('invoices')
      .where('postedAt', '>=', from)
      .where('postedAt', '<', endExclusive)
      .get(),
    tenantRef.collection('salesReturns')
      .where('createdAt', '>=', from)
      .where('createdAt', '<', endExclusive)
      .get(),
    tenantRef.collection('expenses')
      .where('createdAt', '>=', from)
      .where('createdAt', '<', endExclusive)
      .get()
  ]);
  const report = buildActivityReport(
    invoiceSnapshot.docs.map((doc) => doc.data()),
    returnSnapshot.docs.map((doc) => doc.data()),
    expenseSnapshot.docs.map((doc) => doc.data())
  );

  res.json({
    range: { from: req.query.from, to: req.query.to },
    ...(groupBy ? { groupBy, periodBreakdown: buildActivityReportByPeriod(
      invoiceSnapshot.docs.map((doc) => doc.data()),
      returnSnapshot.docs.map((doc) => doc.data()),
      expenseSnapshot.docs.map((doc) => doc.data()),
      groupBy
    ) } : {}),
    ...report
  });
}));

router.get('/tenants/:tenantId/reports/receivables-aging', guarded, requirePermission('reports.view'), asyncHandler(async (req, res) => {
  const asOf = typeof req.query.asOf === 'string'
    ? req.query.asOf
    : new Date().toISOString().slice(0, 10);
  if (!dateParam(asOf)) {
    return res.status(400).json({
      error: { code: 'INVALID_REPORT_DATE', message: 'Provide a valid as-of date in YYYY-MM-DD format.' }
    });
  }
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('invoices')
    .where('status', '==', 'posted').get();
  const report = buildReceivablesAging(
    snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    asOf
  );
  res.json(report);
}));

router.get('/tenants/:tenantId/reports/payables-aging', guarded, requirePermission('reports.view'), asyncHandler(async (req, res) => {
  const asOf = typeof req.query.asOf === 'string'
    ? req.query.asOf
    : new Date().toISOString().slice(0, 10);
  if (!dateParam(asOf)) {
    return res.status(400).json({
      error: { code: 'INVALID_REPORT_DATE', message: 'Provide a valid as-of date in YYYY-MM-DD format.' }
    });
  }
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('purchases')
    .where('status', '==', 'posted').get();
  const report = buildPayablesAging(
    snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    asOf
  );
  res.json(report);
}));

router.get('/tenants/:tenantId/reports/summary', guarded, requirePermission('reports.view'), asyncHandler(async (req, res) => {
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const [customers, products, accounts, entries, stock, invoices] = await Promise.all([
    tenantRef.collection('customers').get(),
    tenantRef.collection('products').get(),
    tenantRef.collection('accounts').get(),
    tenantRef.collection('journalEntries').where('status', '==', 'posted').get(),
    tenantRef.collection('stockLevels').get(),
    tenantRef.collection('invoices').where('status', '==', 'posted').get()
  ]);

  const accountBalances = accounts.docs.reduce((totals, doc) => {
    const account = doc.data();
    totals[account.type] = (totals[account.type] || 0) + normalizeAccountBalance(account);
    return totals;
  }, {});
  const balancesById = new Map(accounts.docs.map((doc) => [
    doc.id,
    normalizeAccountBalance(doc.data())
  ]));
  const salesRevenue = Number(balancesById.get(systemLedgerAccounts.salesRevenue.id) || 0);
  const salesReturns = Number(balancesById.get(systemLedgerAccounts.salesReturns.id) || 0);
  const costOfGoodsSold = Number(balancesById.get(systemLedgerAccounts.costOfGoodsSold.id) || 0);
  const otherExpenses = Number(accountBalances.expense || 0) - salesReturns - costOfGoodsSold;
  const netIncome = roundMoney(Number(accountBalances.revenue || 0) - Number(accountBalances.expense || 0));
  const balanceSheet = buildBalanceSheet(accountBalances, netIncome);
  const trialBalance = buildTrialBalance(accounts.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
    balance: normalizeAccountBalance(doc.data())
  })));
  const productsById = new Map(products.docs.map((doc) => [doc.id, doc.data()]));
  const inventory = stock.docs.reduce((totals, doc) => {
    const level = doc.data();
    const quantity = Number(level.quantity || 0);
    if (quantity <= 0) return totals;
    const product = productsById.get(level.productId || doc.id);
    if (!product || !product.costBasisSet) {
      totals.unvaluedProducts += 1;
      totals.unvaluedQuantity += quantity;
      return totals;
    }
    totals.value += roundMoney(quantity * Number(product.averageCost || 0));
    return totals;
  }, { value: 0, unvaluedProducts: 0, unvaluedQuantity: 0 });
  const uncostedSalesCount = invoices.docs.filter((doc) =>
    doc.data().costOfGoodsSold === undefined).length;

  res.json({
    counts: {
      customers: customers.size,
      products: products.size,
      accounts: accounts.size,
      postedJournalEntries: entries.size
    },
    accountBalances,
    incomeStatement: {
      salesRevenue: roundMoney(salesRevenue),
      salesReturns: roundMoney(salesReturns),
      netSales: roundMoney(salesRevenue - salesReturns),
      costOfGoodsSold: roundMoney(costOfGoodsSold),
      grossProfit: roundMoney(salesRevenue - salesReturns - costOfGoodsSold),
      otherExpenses: roundMoney(otherExpenses),
      netIncome,
      uncostedSalesCount
    },
    balanceSheet,
    trialBalance,
    inventory: {
      value: roundMoney(inventory.value),
      unvaluedProducts: inventory.unvaluedProducts,
      unvaluedQuantity: inventory.unvaluedQuantity
    }
  });
}));

export default router;
