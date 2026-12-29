import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import ModuleReport from './ModuleReport';

function localDateString(date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function initialRange() {
  const to = localDateString(new Date());
  return { from: `${to.slice(0, 7)}-01`, to, groupBy: 'month' };
}

function escapeCsv(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function periodLabel(value, groupBy) {
  if (groupBy === 'year') return value;
  const date = new Date(`${value}${groupBy === 'month' ? '-01' : ''}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
      ...(groupBy === 'month' ? { month: 'long', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }),
      timeZone: 'UTC'
    });
}

function FinancialOverview({ tenantId }) {
  const [dateRange, setDateRange] = useState(initialRange);
  const [report, setReport] = useState(null);
  const [agingReport, setAgingReport] = useState(null);
  const [payablesReport, setPayablesReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load(range = dateRange) {
    setLoading(true);
    try {
      const [activityResponse, agingResponse, payablesResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/reports/activity`, {
          params: { from: range.from, to: range.to, groupBy: range.groupBy }
        }),
        api.get(`/tenants/${tenantId}/reports/receivables-aging`, { params: { asOf: range.to } }),
        api.get(`/tenants/${tenantId}/reports/payables-aging`, { params: { asOf: range.to } })
      ]);
      setReport(activityResponse.data);
      setAgingReport(agingResponse.data);
      setPayablesReport(payablesResponse.data);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (tenantId) load(dateRange);
  }, [tenantId]);

  async function submit(event) {
    event.preventDefault();
    await load(dateRange);
  }

  function exportCsv() {
    if (!report) return;
    const rows = [
      ['Income statement', `${report.range.from} to ${report.range.to}`],
      ['Sales', report.incomeStatement.sales],
      ['Sales returns', report.incomeStatement.salesReturns],
      ['Net sales', report.incomeStatement.netSales],
      ['Net sales tax collected', report.incomeStatement.taxCollected],
      ['Cost of goods sold', report.incomeStatement.costOfGoodsSold],
      ['Gross profit', report.incomeStatement.grossProfit],
      ['Expenses', report.incomeStatement.expenses],
      ['Net income', report.incomeStatement.netIncome],
      ['Uncosted posted invoices', report.incomeStatement.uncostedSalesCount],
      [],
      [`Activity by ${report.groupBy || dateRange.groupBy}`, 'Sales', 'Returns', 'COGS', 'Expenses', 'Net income'],
      ...(report.periodBreakdown || []).map(({ period, incomeStatement }) => [
        periodLabel(period, report.groupBy || dateRange.groupBy),
        incomeStatement.sales,
        incomeStatement.salesReturns,
        incomeStatement.costOfGoodsSold,
        incomeStatement.expenses,
        incomeStatement.netIncome
      ]),
      [],
      ['Accounts receivable aging', `As of ${agingReport?.asOf || report.range.to}`],
      ['Aging bucket', 'Open balance', 'Invoices'],
      ...(agingReport?.buckets || []).map((bucket) => [bucket.label, bucket.amount, bucket.invoiceCount]),
      [],
      ['Invoice', 'Customer', 'Due date', 'Days overdue', 'Aging bucket', 'Open balance'],
      ...(agingReport?.invoices || []).map((invoice) => [
        invoice.reference,
        invoice.customerName || invoice.customerId,
        invoice.dueDate || 'No due date',
        invoice.daysPastDue ?? '',
        agingReport.buckets.find((bucket) => bucket.key === invoice.bucket)?.label || invoice.bucket,
        invoice.balance
      ]),
      [],
      ['Accounts payable aging', `As of ${payablesReport?.asOf || report.range.to}`],
      ['Aging bucket', 'Open balance', 'Bills'],
      ...(payablesReport?.buckets || []).map((bucket) => [bucket.label, bucket.amount, bucket.invoiceCount]),
      [],
      ['Purchase', 'Supplier', 'Due date', 'Days overdue', 'Aging bucket', 'Open balance'],
      ...(payablesReport?.bills || []).map((bill) => [
        bill.reference,
        bill.supplierName || bill.supplierId,
        bill.dueDate || 'No due date',
        bill.daysPastDue ?? '',
        payablesReport.buckets.find((bucket) => bucket.key === bill.bucket)?.label || bill.bucket,
        bill.balance
      ]),
      [],
      ['Expense category', 'Amount'],
      ...report.expenseBreakdown.map((item) => [item.category, item.amount])
    ];
    const content = rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `genericcrm-report-${report.range.from}-to-${report.range.to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function printReport() {
    document.body.classList.add('printing-report');
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-report'), { once: true });
    window.print();
  }

  const statementRows = [
    ['Sales', report?.incomeStatement.sales],
    ['Sales returns', report?.incomeStatement.salesReturns],
    ['Net sales', report?.incomeStatement.netSales],
    ['Net sales tax collected', report?.incomeStatement.taxCollected],
    ['Cost of goods sold', report?.incomeStatement.costOfGoodsSold],
    ['Gross profit', report?.incomeStatement.grossProfit],
    ['Expenses', report?.incomeStatement.expenses],
    ['Net income', report?.incomeStatement.netIncome]
  ];

  return (
    <main className="module-page reports-page">
      <p className="eyebrow">Business intelligence</p>
      <h1>Reports</h1>
      <p className="crm-intro">Review sales, returns, cost of goods sold and expenses for a selected period.</p>

      <form className="report-filter print-hide" onSubmit={submit}>
        <label>From<input required type="date" value={dateRange.from} onChange={(event) => setDateRange({ ...dateRange, from: event.target.value })} /></label>
        <label>To<input required type="date" value={dateRange.to} onChange={(event) => setDateRange({ ...dateRange, to: event.target.value })} /></label>
        <label>Group by
          <Select value={dateRange.groupBy} onChange={(event) => setDateRange({ ...dateRange, groupBy: event.target.value })}>
            <option value="day">Day</option>
            <option value="month">Month</option>
            <option value="year">Year</option>
          </Select>
        </label>
        <button disabled={loading}>{loading ? 'Loading…' : 'Run report'}</button>
        <button type="button" className="secondary-button" disabled={!report || loading} onClick={exportCsv}>Export CSV</button>
        <button type="button" className="secondary-button" disabled={!report || loading} onClick={printReport}>Print / Save PDF</button>
      </form>

      {error && <p className="setup-error">{error}</p>}
      {report && (
        <>
          <p className="report-range">Report period: {report.range.from} – {report.range.to}</p>
          {report.incomeStatement.uncostedSalesCount > 0 && (
            <p className="financial-warning">
              Profit figures exclude inventory cost for {report.incomeStatement.uncostedSalesCount} invoice(s) without stored cost data.
            </p>
          )}
          <section className="report-statement">
            {statementRows.map(([label, amount]) => (
              <div className={label === 'Net income' ? 'report-total' : ''} key={label}>
                <span>{label}</span>
                <strong>{Number(amount || 0).toFixed(2)}</strong>
              </div>
            ))}
          </section>
          <section className="module-report-table report-period-breakdown">
            <h2>Income statement by {report.groupBy || dateRange.groupBy}</h2>
            {(report.periodBreakdown || []).length === 0 ? (
              <p className="empty-state">No posted activity in this date range.</p>
            ) : (
              <div className="module-report-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{(report.groupBy || dateRange.groupBy).charAt(0).toUpperCase() + (report.groupBy || dateRange.groupBy).slice(1)}</th>
                      <th>Sales</th>
                      <th>Returns</th>
                      <th>Cost of goods sold</th>
                      <th>Expenses</th>
                      <th>Net income</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.periodBreakdown.map(({ period, incomeStatement }) => (
                      <tr key={period}>
                        <td>{periodLabel(period, report.groupBy || dateRange.groupBy)}</td>
                        <td>{Number(incomeStatement.sales).toFixed(2)}</td>
                        <td>{Number(incomeStatement.salesReturns).toFixed(2)}</td>
                        <td>{Number(incomeStatement.costOfGoodsSold).toFixed(2)}</td>
                        <td>{Number(incomeStatement.expenses).toFixed(2)}</td>
                        <td>{Number(incomeStatement.netIncome).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="report-expenses receivables-report">
            <h2>Accounts receivable aging</h2>
            <p className="report-range">Outstanding invoice balances as of {agingReport?.asOf || report.range.to}.</p>
            <div className="receivables-buckets">
              {agingReport?.buckets.map((bucket) => (
                <div className="receivables-bucket" key={bucket.key}>
                  <span>{bucket.label}</span>
                  <strong>{Number(bucket.amount).toFixed(2)}</strong>
                  <small>{bucket.invoiceCount} invoice{bucket.invoiceCount === 1 ? '' : 's'}</small>
                </div>
              ))}
            </div>
            <div className="receivables-list">
              <div className="receivables-row receivables-head"><span>Invoice</span><span>Customer</span><span>Due date</span><span>Days overdue</span><span>Open balance</span></div>
              {agingReport?.invoices.map((invoice) => (
                <div className="receivables-row" key={invoice.id}>
                  <strong>{invoice.reference}</strong>
                  <span>{invoice.customerName || invoice.customerId || '—'}</span>
                  <span>{invoice.dueDate || '—'}</span>
                  <span>{invoice.daysPastDue === null ? 'Undated' : invoice.daysPastDue || 'Current'}</span>
                  <strong>{Number(invoice.balance).toFixed(2)}</strong>
                </div>
              ))}
              {agingReport?.invoices.length === 0 && <p className="empty-state">No outstanding posted invoices.</p>}
            </div>
          </section>
          <section className="report-expenses receivables-report">
            <h2>Accounts payable aging</h2>
            <p className="report-range">Outstanding supplier balances as of {payablesReport?.asOf || report.range.to}.</p>
            <div className="receivables-buckets">
              {payablesReport?.buckets.map((bucket) => (
                <div className="receivables-bucket" key={bucket.key}>
                  <span>{bucket.label}</span>
                  <strong>{Number(bucket.amount).toFixed(2)}</strong>
                  <small>{bucket.invoiceCount} bill{bucket.invoiceCount === 1 ? '' : 's'}</small>
                </div>
              ))}
            </div>
            <div className="receivables-list">
              <div className="receivables-row receivables-head"><span>Purchase</span><span>Supplier</span><span>Due date</span><span>Days overdue</span><span>Open balance</span></div>
              {payablesReport?.bills.map((bill) => (
                <div className="receivables-row" key={bill.id}>
                  <strong>{bill.reference}</strong>
                  <span>{bill.supplierName || bill.supplierId || '—'}</span>
                  <span>{bill.dueDate || '—'}</span>
                  <span>{bill.daysPastDue === null ? 'Undated' : bill.daysPastDue || 'Current'}</span>
                  <strong>{Number(bill.balance).toFixed(2)}</strong>
                </div>
              ))}
              {payablesReport?.bills.length === 0 && <p className="empty-state">No outstanding posted purchases.</p>}
            </div>
          </section>
          <section className="report-expenses">
            <h2>Expenses by category</h2>
            <div className="report-expense-head"><span>Category</span><span>Amount</span></div>
            {report.expenseBreakdown.map((item) => (
              <div className="report-expense-row" key={item.category}>
                <span>{item.category}</span><strong>{Number(item.amount).toFixed(2)}</strong>
              </div>
            ))}
            {report.expenseBreakdown.length === 0 && <p className="empty-state">No posted expenses in this date range.</p>}
          </section>
        </>
      )}
    </main>
  );
}

export default function Reports() {
  const { tenantId } = useParams();
  const [searchParams] = useSearchParams();
  const { enabledModules = [] } = useOutletContext();
  const reportType = searchParams.get('view') || 'overview';
  return reportType === 'overview'
    ? <FinancialOverview tenantId={tenantId} />
    : <ModuleReport tenantId={tenantId} reportType={reportType} enabledModules={enabledModules} />;
}
