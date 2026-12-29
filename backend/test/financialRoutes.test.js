import assert from 'node:assert/strict';
import test from 'node:test';
import { normalBalanceDelta, normalizeAccountBalance } from '../src/modules/ledgerPosting.js';
import { buildActivityReport, buildActivityReportByPeriod, buildBalanceSheet, buildPayablesAging, buildReceivablesAging, buildTrialBalance } from '../src/modules/financialStatements.js';

test('balanced journal invariants are expressed by equal debit and credit totals', () => {
  const lines = [
    { debit: 125, credit: 0 },
    { debit: 0, credit: 125 }
  ];
  const debits = lines.reduce((sum, line) => sum + line.debit, 0);
  const credits = lines.reduce((sum, line) => sum + line.credit, 0);
  assert.equal(debits, credits);
});

test('journal balances increase on the account type natural side', () => {
  assert.equal(normalBalanceDelta('asset', 25, 0), 25);
  assert.equal(normalBalanceDelta('liability', 0, 25), 25);
  assert.equal(normalBalanceDelta('revenue', 0, 25), 25);
  assert.equal(normalBalanceDelta('expense', 25, 0), 25);
  assert.equal(normalBalanceDelta('asset', 0, 25), -25);
  assert.equal(normalBalanceDelta('liability', 25, 0), -25);
});

test('legacy credit-normal account balances are normalized once', () => {
  assert.equal(normalizeAccountBalance({ type: 'revenue', balance: -80 }), 80);
  assert.equal(normalizeAccountBalance({ type: 'liability', balance: -45 }), 45);
  assert.equal(normalizeAccountBalance({ type: 'asset', balance: 30 }), 30);
  assert.equal(normalizeAccountBalance({ type: 'revenue', balance: 80, balanceConventionVersion: 2 }), 80);
});

test('balance sheet includes current earnings and balances to assets', () => {
  const statement = buildBalanceSheet({
    asset: 100,
    liability: 40,
    equity: 20
  }, 40);

  assert.equal(statement.totalEquity, 60);
  assert.equal(statement.liabilitiesAndEquity, 100);
  assert.equal(statement.difference, 0);
  assert.equal(statement.balanced, true);
});

test('balance sheet reports an imbalance rather than hiding it', () => {
  const statement = buildBalanceSheet({
    asset: 100,
    liability: 20,
    equity: 10
  }, 5);

  assert.equal(statement.difference, 65);
  assert.equal(statement.balanced, false);
});

test('trial balance places natural balances on the correct side', () => {
  const trialBalance = buildTrialBalance([
    { id: 'cash', name: 'Cash', type: 'asset', balance: 105 },
    { id: 'payable', name: 'Payable', type: 'liability', balance: 40 },
    { id: 'revenue', name: 'Revenue', type: 'revenue', balance: 60 },
    { id: 'overdrawn', name: 'Overdrawn cash', type: 'asset', balance: -5 }
  ]);

  assert.deepEqual(trialBalance.rows.map(({ debit, credit }) => [debit, credit]), [
    [105, 0],
    [0, 40],
    [0, 60],
    [0, 5]
  ]);
  assert.equal(trialBalance.totalDebits, 105);
  assert.equal(trialBalance.totalCredits, 105);
  assert.equal(trialBalance.balanced, true);
});

test('activity report nets sales returns and excludes unposted transactions', () => {
  const report = buildActivityReport(
    [
      { status: 'posted', total: 110, subtotal: 100, taxTotal: 10, costOfGoodsSold: 60 },
      { status: 'posted', total: 55, subtotal: 50, taxTotal: 5 },
      { status: 'draft', total: 900, costOfGoodsSold: 400 }
    ],
    [
      { status: 'posted', total: 22, netAmount: 20, taxAmount: 2, costOfGoodsReturned: 10 },
      { status: 'draft', total: 5, costOfGoodsReturned: 2 }
    ],
    [
      { status: 'posted', category: 'Travel', amount: 25 },
      { status: 'posted', category: 'Travel', amount: 5 },
      { status: 'draft', category: 'Office', amount: 100 }
    ]
  );

  assert.deepEqual(report.incomeStatement, {
    sales: 150,
    salesReturns: 20,
    netSales: 130,
    taxCollected: 13,
    costOfGoodsSold: 50,
    grossProfit: 80,
    expenses: 30,
    netIncome: 50,
    uncostedSalesCount: 1
  });
  assert.deepEqual(report.expenseBreakdown, [{ category: 'Travel', amount: 30 }]);
});

test('activity reports group transactions by day, month, or year', () => {
  const invoices = [
    { status: 'posted', postedAt: '2026-01-03T10:00:00.000Z', subtotal: 100, costOfGoodsSold: 40 },
    { status: 'posted', postedAt: '2026-02-04T10:00:00.000Z', subtotal: 200, costOfGoodsSold: 80 },
    { status: 'posted', postedAt: null, subtotal: 900, costOfGoodsSold: 300 }
  ];
  const returns = [
    { status: 'posted', createdAt: '2026-01-03T12:00:00.000Z', netAmount: 10 }
  ];
  const expenses = [
    { status: 'posted', createdAt: '2026-02-04T14:00:00.000Z', amount: 25 }
  ];

  assert.deepEqual(
    buildActivityReportByPeriod(invoices, returns, expenses, 'day')
      .map(({ period, incomeStatement }) => [period, incomeStatement.netIncome]),
    [['2026-01-03', 50], ['2026-02-04', 95]]
  );
  assert.deepEqual(
    buildActivityReportByPeriod(invoices, returns, expenses, 'month')
      .map(({ period, incomeStatement }) => [period, incomeStatement.sales]),
    [['2026-01', 100], ['2026-02', 200]]
  );
  assert.deepEqual(
    buildActivityReportByPeriod(invoices, returns, expenses, 'year')
      .map(({ period, incomeStatement }) => [period, incomeStatement.sales]),
    [['2026', 300]]
  );
});

test('receivables aging uses remaining balances, excludes drafts and assigns overdue buckets', () => {
  const report = buildReceivablesAging([
    { id: 'current', status: 'posted', dueDate: '2026-03-31', total: 110, balance: 80 },
    { id: 'recent', status: 'posted', dueDate: '2026-03-01', total: 50, balance: 35 },
    { id: 'older', status: 'posted', dueDate: '2026-01-15', total: 40, balance: 40 },
    { id: 'oldest', status: 'posted', dueDate: '2025-12-30', total: 30, balance: 30 },
    { id: 'legacy', status: 'posted', total: 20, balance: 20 },
    { id: 'paid', status: 'posted', dueDate: '2026-01-01', total: 60, balance: 0 },
    { id: 'draft', status: 'draft', dueDate: '2026-01-01', total: 90, balance: 90 },
    { id: 'bad-date', status: 'posted', dueDate: '2026-99-99', total: 10, balance: 10 }
  ], '2026-03-31');

  assert.equal(report.totalOpen, 215);
  assert.deepEqual(report.buckets.map(({ key, amount, invoiceCount }) => [key, amount, invoiceCount]), [
    ['current', 80, 1],
    ['days1To30', 35, 1],
    ['days31To60', 0, 0],
    ['days61To90', 40, 1],
    ['over90Days', 30, 1],
    ['undated', 30, 2]
  ]);
  assert.equal(report.invoices.find((invoice) => invoice.id === 'recent').daysPastDue, 30);
  assert.equal(report.invoices.find((invoice) => invoice.id === 'bad-date').bucket, 'undated');
});

test('payables aging uses outstanding purchase balances and supplier details', () => {
  const report = buildPayablesAging([
    { id: 'purchase-1', status: 'posted', reference: 'PO-1', supplierId: 'supplier-1', supplierName: 'Acme', dueDate: '2026-03-01', total: 100, balance: 65 },
    { id: 'purchase-2', status: 'posted', supplierId: 'supplier-2', supplierName: 'Legacy Vendor', total: 20, balance: 20 },
    { id: 'purchase-3', status: 'draft', supplierId: 'supplier-3', total: 40, balance: 40 }
  ], '2026-03-31');

  assert.equal(report.totalOpen, 85);
  const acmeBill = report.bills.find((bill) => bill.id === 'purchase-1');
  const legacyBill = report.bills.find((bill) => bill.id === 'purchase-2');
  assert.equal(acmeBill.supplierName, 'Acme');
  assert.equal(acmeBill.bucket, 'days1To30');
  assert.equal(legacyBill.bucket, 'undated');
  assert.equal(report.bills.length, 2);
});
