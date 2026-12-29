import { roundMoney } from './inventoryCosting.js';

export function buildBalanceSheet(accountBalances, netIncome) {
  const totalAssets = roundMoney(Number(accountBalances.asset || 0));
  const totalLiabilities = roundMoney(Number(accountBalances.liability || 0));
  const contributedEquity = roundMoney(Number(accountBalances.equity || 0));
  const currentEarnings = roundMoney(Number(netIncome || 0));
  const totalEquity = roundMoney(contributedEquity + currentEarnings);
  const liabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity);
  const difference = roundMoney(totalAssets - liabilitiesAndEquity);

  return {
    totalAssets,
    totalLiabilities,
    contributedEquity,
    currentEarnings,
    totalEquity,
    liabilitiesAndEquity,
    difference,
    balanced: Math.abs(difference) <= 0.01
  };
}

export function buildTrialBalance(accounts) {
  const rows = accounts.map((account) => {
    const balance = roundMoney(Number(account.balance || 0));
    const creditNormal = ['liability', 'equity', 'revenue'].includes(account.type);
    const debitBalance = creditNormal ? Math.max(0, -balance) : Math.max(0, balance);
    const creditBalance = creditNormal ? Math.max(0, balance) : Math.max(0, -balance);

    return {
      id: account.id,
      code: account.code || '',
      name: account.name || account.id,
      type: account.type,
      debit: roundMoney(debitBalance),
      credit: roundMoney(creditBalance)
    };
  });
  const totalDebits = roundMoney(rows.reduce((total, row) => total + row.debit, 0));
  const totalCredits = roundMoney(rows.reduce((total, row) => total + row.credit, 0));
  const difference = roundMoney(totalDebits - totalCredits);

  return {
    rows,
    totalDebits,
    totalCredits,
    difference,
    balanced: Math.abs(difference) <= 0.01
  };
}

export function buildActivityReport(invoices, returns, expenses) {
  const postedInvoices = invoices.filter((invoice) => invoice.status === 'posted');
  const postedReturns = returns.filter((salesReturn) => salesReturn.status === 'posted');
  const postedExpenses = expenses.filter((expense) => expense.status === 'posted');
  const sales = roundMoney(postedInvoices.reduce((total, invoice) =>
    total + Number(invoice.subtotal ?? invoice.total ?? 0), 0));
  const salesReturns = roundMoney(postedReturns.reduce((total, salesReturn) =>
    total + Number(salesReturn.netAmount ?? salesReturn.total ?? 0), 0));
  const taxCollected = roundMoney(
    postedInvoices.reduce((total, invoice) => total + Number(invoice.taxTotal || 0), 0) -
    postedReturns.reduce((total, salesReturn) => total + Number(salesReturn.taxAmount || 0), 0)
  );
  const costOfGoodsSold = roundMoney(postedInvoices.reduce((total, invoice) =>
    total + Number(invoice.costOfGoodsSold || 0), 0));
  const returnedCost = roundMoney(postedReturns.reduce((total, salesReturn) =>
    total + Number(salesReturn.costOfGoodsReturned || 0), 0));
  const netSales = roundMoney(sales - salesReturns);
  const netCostOfGoodsSold = roundMoney(costOfGoodsSold - returnedCost);
  const grossProfit = roundMoney(netSales - netCostOfGoodsSold);
  const expenseTotal = roundMoney(postedExpenses.reduce((total, expense) =>
    total + Number(expense.amount || 0), 0));
  const expenseBreakdown = Object.values(postedExpenses.reduce((groups, expense) => {
    const category = typeof expense.category === 'string' && expense.category.trim()
      ? expense.category.trim()
      : 'Uncategorized';
    groups[category] = groups[category] || { category, amount: 0 };
    groups[category].amount = roundMoney(groups[category].amount + Number(expense.amount || 0));
    return groups;
  }, {})).sort((left, right) => left.category.localeCompare(right.category));
  const uncostedSalesCount = postedInvoices.filter((invoice) =>
    invoice.costOfGoodsSold === undefined).length;

  return {
    incomeStatement: {
      sales,
      salesReturns,
      netSales,
      taxCollected,
      costOfGoodsSold: netCostOfGoodsSold,
      grossProfit,
      expenses: expenseTotal,
      netIncome: roundMoney(grossProfit - expenseTotal),
      uncostedSalesCount
    },
    expenseBreakdown
  };
}

function dateForActivityPeriod(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = value && typeof value.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : value && typeof value.seconds === 'number'
        ? new Date(value.seconds * 1000)
        : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function activityPeriodKey(value, groupBy) {
  const date = dateForActivityPeriod(value);
  if (!date) return null;
  const day = date.toISOString().slice(0, 10);
  if (groupBy === 'day') return day;
  if (groupBy === 'month') return day.slice(0, 7);
  return day.slice(0, 4);
}

export function buildActivityReportByPeriod(invoices, returns, expenses, groupBy) {
  const periods = new Map();
  const addRecords = (records, field, target) => {
    for (const record of records) {
      const period = activityPeriodKey(record[field], groupBy);
      if (!period) continue;
      if (!periods.has(period)) periods.set(period, { invoices: [], returns: [], expenses: [] });
      periods.get(period)[target].push(record);
    }
  };

  addRecords(invoices, 'postedAt', 'invoices');
  addRecords(returns, 'createdAt', 'returns');
  addRecords(expenses, 'createdAt', 'expenses');

  return [...periods.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([period, records]) => ({
      period,
      ...buildActivityReport(records.invoices, records.returns, records.expenses)
    }));
}

export function buildReceivablesAging(invoices, asOf) {
  const bucketDefinitions = [
    { key: 'current', label: 'Current' },
    { key: 'days1To30', label: '1–30 days' },
    { key: 'days31To60', label: '31–60 days' },
    { key: 'days61To90', label: '61–90 days' },
    { key: 'over90Days', label: 'Over 90 days' },
    { key: 'undated', label: 'No due date' }
  ];
  const asOfTime = new Date(`${asOf}T00:00:00.000Z`).getTime();
  const bucketTotals = Object.fromEntries(bucketDefinitions.map(({ key, label }) => [
    key,
    { key, label, amount: 0, invoiceCount: 0 }
  ]));

  const rows = invoices
    .filter((invoice) => invoice.status === 'posted' && Number(invoice.balance ?? invoice.total ?? 0) > 0)
    .map((invoice) => {
      const parsedDueDate = typeof invoice.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(invoice.dueDate)
        ? new Date(`${invoice.dueDate}T00:00:00.000Z`)
        : null;
      const dueDate = parsedDueDate && Number.isFinite(parsedDueDate.getTime()) &&
        parsedDueDate.toISOString().slice(0, 10) === invoice.dueDate ? invoice.dueDate : '';
      const daysPastDue = dueDate
        ? Math.max(0, Math.floor((asOfTime - new Date(`${dueDate}T00:00:00.000Z`).getTime()) / 86400000))
        : null;
      const bucketKey = daysPastDue === null
        ? 'undated'
        : daysPastDue === 0
          ? 'current'
          : daysPastDue <= 30
            ? 'days1To30'
            : daysPastDue <= 60
              ? 'days31To60'
              : daysPastDue <= 90
                ? 'days61To90'
                : 'over90Days';
      const balance = roundMoney(Number(invoice.balance ?? invoice.total ?? 0));
      const bucket = bucketTotals[bucketKey];
      bucket.amount = roundMoney(bucket.amount + balance);
      bucket.invoiceCount += 1;
      return {
        id: invoice.id || '',
        reference: invoice.reference || invoice.id || '',
        customerId: invoice.customerId || '',
        customerName: invoice.customerName || '',
        dueDate,
        daysPastDue,
        balance,
        bucket: bucketKey
      };
    })
    .sort((left, right) => {
      if (left.daysPastDue === null) return right.daysPastDue === null ? 0 : -1;
      if (right.daysPastDue === null) return 1;
      return right.daysPastDue - left.daysPastDue;
    });

  return {
    asOf,
    totalOpen: roundMoney(rows.reduce((total, row) => total + row.balance, 0)),
    buckets: bucketDefinitions.map(({ key }) => bucketTotals[key]),
    invoices: rows
  };
}

export function buildPayablesAging(purchases, asOf) {
  const report = buildReceivablesAging(purchases.map((purchase) => ({
    ...purchase,
    customerId: purchase.supplierId || '',
    customerName: purchase.supplierName || ''
  })), asOf);
  const { invoices, ...summary } = report;
  return {
    ...summary,
    bills: invoices.map(({ customerId, customerName, ...bill }) => ({
      ...bill,
      supplierId: customerId,
      supplierName: customerName
    }))
  };
}
