import { useEffect, useState } from 'react';
import { api } from '../services/api';

const money = (value) => Number(value || 0).toFixed(2);
const displayDate = (value) => {
  if (!value) return '—';
  const seconds = value._seconds ?? value.seconds;
  const date = seconds !== undefined
    ? new Date(seconds * 1000)
    : value.toDate
      ? value.toDate()
      : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

function makeTable(title, columns, rows) {
  return { title, columns, rows };
}

const reportLoaders = {
  sales: async (tenantId) => {
    const [invoiceResponse, returnResponse] = await Promise.all([
      api.get(`/tenants/${tenantId}/invoices`),
      api.get(`/tenants/${tenantId}/sales-returns`)
    ]);
    const invoices = invoiceResponse.data.invoices || [];
    const returns = returnResponse.data.returns || [];
    return {
      title: 'Sales report',
      summary: `${invoices.length} invoices · ${returns.length} sales returns`,
      tables: [
        makeTable('Invoices', [
          ['Invoice', (row) => row.reference || row.id],
          ['Customer', (row) => row.customerName || row.customerId],
          ['Date', (row) => displayDate(row.createdAt)],
          ['Due date', (row) => row.dueDate],
          ['Status', (row) => row.status],
          ['Total', (row) => money(row.total)],
          ['Paid', (row) => money(row.paidAmount)],
          ['Balance', (row) => money(row.balance)]
        ], invoices),
        makeTable('Sales returns', [
          ['Return', (row) => row.reference || row.id],
          ['Invoice', (row) => row.invoiceId],
          ['Date', (row) => displayDate(row.createdAt)],
          ['Amount', (row) => money(row.amount ?? row.total)],
          ['Status', (row) => row.status]
        ], returns)
      ]
    };
  },
  inventory: async (tenantId) => {
    const [productResponse, inventoryResponse, countsResponse] = await Promise.all([
      api.get(`/tenants/${tenantId}/products`),
      api.get(`/tenants/${tenantId}/inventory`),
      api.get(`/tenants/${tenantId}/stock-counts`)
    ]);
    const levels = new Map((inventoryResponse.data.stockLevels || []).map((level) => [level.productId, level]));
    const products = productResponse.data.products || [];
    const counts = countsResponse.data.stockCounts || [];
    return {
      title: 'Inventory report',
      summary: `${products.length} products · ${counts.length} stock counts`,
      tables: [
        makeTable('Product stock', [
          ['Product', (row) => row.name],
          ['SKU', (row) => row.sku],
          ['Category', (row) => row.category],
          ['Unit cost', (row) => money(row.averageCost)],
          ['Quantity', (row) => Number(levels.get(row.id)?.quantity || 0)],
          ['Reorder level', (row) => Number(levels.get(row.id)?.reorderLevel ?? row.reorderLevel ?? 0)],
          ['Status', (row) => row.status]
        ], products),
        makeTable('Stock counts', [
          ['Date', (row) => displayDate(row.createdAt)],
          ['Reason', (row) => row.reason],
          ['Products', (row) => row.lines?.length || 0],
          ['Surplus', (row) => money(row.totals?.increaseValue)],
          ['Shortage', (row) => money(row.totals?.decreaseValue)]
        ], counts)
      ]
    };
  },
  payments: async (tenantId, enabledModules) => {
    const requests = [];
    if (enabledModules.includes('billing')) {
      requests.push(api.get(`/tenants/${tenantId}/payments`).then(({ data }) => (
        makeTable('Customer payments', [
          ['Date', (row) => displayDate(row.createdAt)],
          ['Invoice', (row) => row.invoiceId],
          ['Amount', (row) => money(row.amount)],
          ['Method', (row) => row.method],
          ['Reference', (row) => row.reference],
          ['Status', (row) => row.status]
        ], data.payments || [])
      )));
    }
    if (enabledModules.includes('purchases')) {
      requests.push(api.get(`/tenants/${tenantId}/supplier-payments`).then(({ data }) => (
        makeTable('Supplier payments', [
          ['Date', (row) => displayDate(row.createdAt)],
          ['Purchase', (row) => row.purchaseId],
          ['Supplier', (row) => row.supplierName || row.supplierId],
          ['Amount', (row) => money(row.amount)],
          ['Method', (row) => row.method],
          ['Reference', (row) => row.reference],
          ['Status', (row) => row.status]
        ], data.payments || [])
      )));
    }
    const tables = await Promise.all(requests);
    const totalPayments = tables.reduce((count, table) => count + table.rows.length, 0);
    return {
      title: 'Payments report',
      summary: `${totalPayments} payments`,
      tables
    };
  },
  purchases: async (tenantId) => {
    const [purchaseResponse, orderResponse] = await Promise.all([
      api.get(`/tenants/${tenantId}/purchases`),
      api.get(`/tenants/${tenantId}/purchase-orders`)
    ]);
    const purchases = purchaseResponse.data.purchases || [];
    const orders = orderResponse.data.purchaseOrders || [];
    return {
      title: 'Purchases report',
      summary: `${purchases.length} purchases · ${orders.length} purchase orders`,
      tables: [
        makeTable('Purchases', [
          ['Purchase', (row) => row.reference || row.id],
          ['Supplier', (row) => row.supplierName || row.supplierId],
          ['Date', (row) => displayDate(row.createdAt)],
          ['Due date', (row) => row.dueDate],
          ['Total', (row) => money(row.total)],
          ['Balance', (row) => money(row.balance)],
          ['Status', (row) => row.status]
        ], purchases),
        makeTable('Purchase orders', [
          ['Order', (row) => row.reference || row.id],
          ['Supplier', (row) => row.supplierName || row.supplierId],
          ['Date', (row) => displayDate(row.createdAt)],
          ['Items', (row) => row.items?.length || 0],
          ['Status', (row) => row.status]
        ], orders)
      ]
    };
  },
  expenses: async (tenantId) => {
    const response = await api.get(`/tenants/${tenantId}/expenses`);
    const expenses = response.data.expenses || [];
    return {
      title: 'Expenses report',
      summary: `${expenses.length} expenses · Total ${money(expenses.reduce((total, row) => total + Number(row.amount || 0), 0))}`,
      tables: [makeTable('Expenses', [
        ['Date', (row) => displayDate(row.createdAt)],
        ['Description', (row) => row.description],
        ['Category', (row) => row.category],
        ['Amount', (row) => money(row.amount)],
        ['Method', (row) => row.paymentMethod],
        ['Reference', (row) => row.reference],
        ['Status', (row) => row.status]
      ], expenses)]
    };
  }
};

function ReportTable({ table }) {
  return (
    <section className="module-report-table">
      <h2>{table.title}</h2>
      {table.rows.length === 0
        ? <p className="empty-state">No records found.</p>
        : (
          <div className="module-report-table-scroll">
            <table>
              <thead>
                <tr>{table.columns.map(([label]) => <th key={label}>{label}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((row, index) => (
                  <tr key={row.id || `${table.title}-${index}`}>
                    {table.columns.map(([label, value]) => (
                      <td key={label}>{String(value(row) ?? '—') || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

export default function ModuleReport({ tenantId, reportType, enabledModules }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function printReport() {
    document.body.classList.add('printing-report');
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-report'), { once: true });
    window.print();
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setReport(null);
    const loadReport = reportLoaders[reportType];
    if (!loadReport) {
      setError('This report type is not available.');
      setLoading(false);
      return undefined;
    }
    loadReport(tenantId, enabledModules)
      .then((data) => { if (active) setReport(data); })
      .catch((cause) => {
        if (active) setError(cause.response?.data?.error?.message || cause.message || 'Could not load this report.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tenantId, reportType, enabledModules]);

  return (
    <main className="module-page reports-page">
      <p className="eyebrow">Business intelligence</p>
      <div className="report-title-row">
        <div>
          <h1>{report?.title || 'Module report'} · {tenantId}</h1>
          {report?.summary && <p className="crm-intro">{report.summary}</p>}
        </div>
        <button type="button" className="report-print-button print-hide" disabled={!report || loading} onClick={printReport}>
          Print / Save PDF
        </button>
      </div>
      <p className="report-range">Showing the latest records available for this report.</p>
      {loading && <p className="customer-loading">Loading report…</p>}
      {error && <p className="setup-error" role="alert">{error}</p>}
      {report?.tables.map((table) => <ReportTable key={table.title} table={table} />)}
    </main>
  );
}
