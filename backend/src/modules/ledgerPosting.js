import { serverTimestamp } from '../config/firebase.js';

const systemAccounts = Object.freeze({
  cash: { id: 'system-cash', name: 'Cash', code: '1000', type: 'asset' },
  bank: { id: 'system-bank', name: 'Bank', code: '1010', type: 'asset' },
  accountsReceivable: { id: 'system-accounts-receivable', name: 'Accounts Receivable', code: '1100', type: 'asset' },
  inventory: { id: 'system-inventory', name: 'Inventory', code: '1200', type: 'asset' },
  openingEquity: { id: 'system-opening-equity', name: 'Opening Equity', code: '3000', type: 'equity' },
  accountsPayable: { id: 'system-accounts-payable', name: 'Accounts Payable', code: '2000', type: 'liability' },
  customerCredits: { id: 'system-customer-credits', name: 'Customer Credits', code: '2100', type: 'liability' },
  salesTaxPayable: { id: 'system-sales-tax-payable', name: 'Sales Tax Payable', code: '2200', type: 'liability' },
  salesRevenue: { id: 'system-sales-revenue', name: 'Sales Revenue', code: '4000', type: 'revenue' },
  costOfGoodsSold: { id: 'system-cost-of-goods-sold', name: 'Cost of Goods Sold', code: '5100', type: 'expense' },
  supplierCredits: { id: 'system-supplier-credits', name: 'Supplier Credits', code: '1300', type: 'asset' },
  salesReturns: { id: 'system-sales-returns', name: 'Sales Returns', code: '4100', type: 'expense' },
  purchasePriceVariance: { id: 'system-purchase-price-variance', name: 'Purchase Price Variance', code: '5200', type: 'expense' },
  inventoryGains: { id: 'system-inventory-gains', name: 'Inventory Adjustments Gain', code: '4200', type: 'revenue' },
  inventoryShrinkage: { id: 'system-inventory-shrinkage', name: 'Inventory Shrinkage', code: '5300', type: 'expense' },
  operatingExpenses: { id: 'system-operating-expenses', name: 'Operating Expenses', code: '5000', type: 'expense' }
});

export function normalBalanceDelta(type, debit, credit) {
  const debitMinusCredit = debit - credit;
  return ['liability', 'equity', 'revenue'].includes(type) ? -debitMinusCredit : debitMinusCredit;
}

export function normalizeAccountBalance(account) {
  const balance = Number(account.balance || 0);
  if (Number(account.balanceConventionVersion || 0) >= 2) return balance;
  return ['liability', 'equity', 'revenue'].includes(account.type) ? -balance : balance;
}

function validatePostingLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2 || lines.some((line) =>
    typeof line.accountId !== 'string' ||
    !Number.isFinite(Number(line.debit)) ||
    !Number.isFinite(Number(line.credit)) ||
    Number(line.debit) < 0 ||
    Number(line.credit) < 0 ||
    (Number(line.debit) > 0 && Number(line.credit) > 0)
  )) return false;
  const debits = lines.reduce((total, line) => total + Number(line.debit || 0), 0);
  const credits = lines.reduce((total, line) => total + Number(line.credit || 0), 0);
  return debits > 0 && Math.round((debits - credits) * 100) === 0;
}

export async function postJournalEntryInTransaction(transaction, tenantRef, {
  description,
  lines,
  sourceType,
  sourceId,
  userId
}) {
  if (!validatePostingLines(lines)) {
    const error = new Error('Ledger posting lines must contain equal positive debits and credits.');
    error.status = 500;
    error.code = 'UNBALANCED_LEDGER_POSTING';
    throw error;
  }
  const accountRefs = [...new Set(lines.map((line) => line.accountId))]
    .map((accountId) => tenantRef.collection('accounts').doc(accountId));
  const accountSnapshots = await Promise.all(accountRefs.map((ref) => transaction.get(ref)));
  const accountsById = new Map(accountSnapshots.map((snapshot, index) => [
    accountRefs[index].id,
    snapshot.exists ? snapshot.data() : null
  ]));
  const definitionsById = new Map(Object.values(systemAccounts).map((account) => [account.id, account]));

  for (const accountRef of accountRefs) {
    const account = accountsById.get(accountRef.id);
    const definition = definitionsById.get(accountRef.id);
    if (!account && !definition) {
      const error = new Error('One or more journal accounts do not exist.');
      error.status = 400;
      error.code = 'UNKNOWN_ACCOUNT';
      throw error;
    }
    if (account && account.status === 'inactive') {
      const error = new Error(`Journal account ${account.name || accountRef.id} is inactive.`);
      error.status = 409;
      error.code = 'INACTIVE_ACCOUNT';
      throw error;
    }
    if (account && definition && account.type !== definition.type) {
      const error = new Error(`System journal account ${accountRef.id} has an invalid type.`);
      error.status = 409;
      error.code = 'INVALID_SYSTEM_ACCOUNT';
      throw error;
    }
  }

  const entryRef = tenantRef.collection('journalEntries').doc();
  const normalizedLines = lines.map((line) => ({
    accountId: line.accountId,
    debit: Number(line.debit || 0),
    credit: Number(line.credit || 0),
    description: line.description || ''
  }));
  transaction.set(entryRef, {
    description,
    lines: normalizedLines,
    status: 'posted',
    sourceType,
    sourceId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: userId
  });

  for (const accountRef of accountRefs) {
    const existing = accountsById.get(accountRef.id);
    const definition = definitionsById.get(accountRef.id);
    const account = existing || definition;
    const { debit, credit } = normalizedLines.reduce((totals, line) => {
      if (line.accountId !== accountRef.id) return totals;
      totals.debit += line.debit;
      totals.credit += line.credit;
      return totals;
    }, { debit: 0, credit: 0 });
    transaction.set(accountRef, {
      ...(existing ? {} : {
        name: definition.name,
        code: definition.code,
        type: definition.type,
        status: 'active',
        balanceConventionVersion: 2,
        createdAt: serverTimestamp(),
        createdBy: userId
      }),
      balance: normalizeAccountBalance(existing || { type: definition.type }) + normalBalanceDelta(account.type, debit, credit),
      balanceConventionVersion: 2,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }

  return entryRef.id;
}

export const systemLedgerAccounts = systemAccounts;
