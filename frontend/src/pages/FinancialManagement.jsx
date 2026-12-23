import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function FinancialManagement() {
  const { tenantId } = useParams();
  const [accounts, setAccounts] = useState([]);
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const [accountsResponse, entriesResponse, summaryResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/accounts`),
        api.get(`/tenants/${tenantId}/journal-entries`),
        api.get(`/tenants/${tenantId}/reports/summary`)
      ]);
      setAccounts(accountsResponse.data.accounts);
      setEntries(entriesResponse.data.entries);
      setSummary(summaryResponse.data);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  useEffect(() => { load(); }, [tenantId]);

  return (
    <main className="module-page financial-page">
      <p className="eyebrow">Financial foundation</p>
      <h1>Accounts & Reports</h1>
      <p>Review chart-of-accounts balances, posted journal entries and tenant summaries.</p>
      {error && <p className="setup-error">{error}</p>}

      {summary && (
        <section className="financial-summary">
          {Object.entries(summary.counts).map(([label, value]) => (
            <div key={label}><small>{label}</small><strong>{value}</strong></div>
          ))}
        </section>
      )}
      {summary?.incomeStatement && (
        <>
          <h2>Income statement</h2>
          <section className="financial-summary">
            {Object.entries(summary.incomeStatement)
              .filter(([label]) => label !== 'uncostedSalesCount')
              .map(([label, value]) => (
                <div key={label}><small>{label.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}</small><strong>{Number(value).toFixed(2)}</strong></div>
              ))}
          </section>
          {summary.incomeStatement.uncostedSalesCount > 0 && (
            <p className="financial-warning">
              Profit reporting is incomplete: {summary.incomeStatement.uncostedSalesCount} posted invoice(s) predate inventory costing.
            </p>
          )}
        </>
      )}
      {summary?.inventory && (
        <>
          <h2>Inventory valuation</h2>
          <section className="financial-summary">
            <div><small>Valued inventory</small><strong>{Number(summary.inventory.value).toFixed(2)}</strong></div>
            <div><small>Uncosted stock units</small><strong>{Number(summary.inventory.unvaluedQuantity).toFixed(2)}</strong></div>
            <div><small>Products needing cost basis</small><strong>{summary.inventory.unvaluedProducts}</strong></div>
          </section>
        </>
      )}
      {summary?.balanceSheet && (
        <>
          <h2>Balance sheet</h2>
          <p className={summary.balanceSheet.balanced ? 'financial-status balanced' : 'financial-status unbalanced'}>
            {summary.balanceSheet.balanced
              ? 'Assets balance with liabilities and equity.'
              : `Out of balance by ${Number(summary.balanceSheet.difference).toFixed(2)}.`}
          </p>
          <section className="financial-summary">
            {[
              ['Total assets', summary.balanceSheet.totalAssets],
              ['Total liabilities', summary.balanceSheet.totalLiabilities],
              ['Contributed equity', summary.balanceSheet.contributedEquity],
              ['Current earnings', summary.balanceSheet.currentEarnings],
              ['Total equity', summary.balanceSheet.totalEquity],
              ['Liabilities + equity', summary.balanceSheet.liabilitiesAndEquity]
            ].map(([label, value]) => (
              <div key={label}><small>{label}</small><strong>{Number(value).toFixed(2)}</strong></div>
            ))}
          </section>
        </>
      )}
      {summary?.trialBalance && (
        <>
          <h2>Trial balance</h2>
          <p className={summary.trialBalance.balanced ? 'financial-status balanced' : 'financial-status unbalanced'}>
            {summary.trialBalance.balanced
              ? `Debits and credits balance at ${Number(summary.trialBalance.totalDebits).toFixed(2)}.`
              : `Trial balance difference: ${Number(summary.trialBalance.difference).toFixed(2)}.`}
          </p>
          <div className="trial-balance-table">
            <div className="trial-balance-row trial-balance-head"><strong>Account</strong><strong>Type</strong><strong>Debit</strong><strong>Credit</strong></div>
            {summary.trialBalance.rows.map((row) => (
              <div className="trial-balance-row" key={row.id}>
                <strong>{row.code ? `${row.code} · ` : ''}{row.name}</strong>
                <span>{row.type}</span>
                <span>{Number(row.debit).toFixed(2)}</span>
                <span>{Number(row.credit).toFixed(2)}</span>
              </div>
            ))}
            <div className="trial-balance-row trial-balance-total">
              <strong>Total</strong><span></span>
              <strong>{Number(summary.trialBalance.totalDebits).toFixed(2)}</strong>
              <strong>{Number(summary.trialBalance.totalCredits).toFixed(2)}</strong>
            </div>
          </div>
        </>
      )}

      <div className="financial-grid">
        <section className="financial-panel">
          <h2>Chart of accounts</h2>
          {accounts.map((account) => (
            <div className="financial-row" key={account.id}>
              <strong>{account.code ? `${account.code} · ` : ''}{account.name}</strong>
              <span>{account.type}</span>
              <strong>{Number(account.balance || 0).toFixed(2)}</strong>
            </div>
          ))}
          {accounts.length === 0 && <p className="empty-state">No accounts have been created.</p>}
        </section>

        <section className="financial-panel">
          <h2>Journal entries</h2>
          {entries.map((entry) => (
            <div className="journal-row" key={entry.id}>
              <strong>{entry.description || entry.id}</strong>
              <span>{entry.status}</span>
              <span>{entry.lines?.length || 0} lines</span>
            </div>
          ))}
          {entries.length === 0 && <p className="empty-state">No journal entries have been posted.</p>}
        </section>
      </div>
    </main>
  );
}
