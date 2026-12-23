import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';

function defaultDueDate() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function Invoices() {
  const { tenantId } = useParams();
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [taxSettings, setTaxSettings] = useState({ mode: 'exclusive', rates: [], defaultRateId: '' });
  const [businessProfile, setBusinessProfile] = useState({});
  const [branding, setBranding] = useState({});
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [form, setForm] = useState({ customerId: '', productId: '', quantity: '1', unitPrice: '', taxRateId: '', reference: '', dueDate: defaultDueDate() });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [invoiceResponse, customerResponse, productResponse, taxResponse, onboardingResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/invoices`),
        api.get(`/tenants/${tenantId}/customers`),
        api.get(`/tenants/${tenantId}/products`),
        api.get(`/tenants/${tenantId}/tax-settings`),
        api.get(`/tenants/${tenantId}/onboarding`)
      ]);
      setInvoices(invoiceResponse.data.invoices);
      setCustomers(customerResponse.data.customers);
      setProducts(productResponse.data.products);
      setTaxSettings(taxResponse.data.taxSettings);
      setBusinessProfile(onboardingResponse.data.profile || {});
      setBranding(onboardingResponse.data.branding || {});
      setForm((current) => ({
        ...current,
        taxRateId: current.taxRateId || taxResponse.data.taxSettings.defaultRateId || ''
      }));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createDraft(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/invoices`, {
        customerId: form.customerId,
        reference: form.reference,
        dueDate: form.dueDate,
        items: [{
          productId: form.productId,
          quantity: Number(form.quantity),
          unitPrice: Number(form.unitPrice),
          taxRateId: form.taxRateId
        }]
      });
      setForm({
        customerId: '',
        productId: '',
        quantity: '1',
        unitPrice: '',
        taxRateId: taxSettings.defaultRateId || '',
        reference: '',
        dueDate: defaultDueDate()
      });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function postInvoice(invoiceId) {
    try {
      await api.post(`/tenants/${tenantId}/invoices/${invoiceId}/post`);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function displayDate(value) {
    const date = value?._seconds
      ? new Date(value._seconds * 1000)
      : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T00:00:00`)
        : new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
  }

  function lineValues(item) {
    const fallbackSubtotal = Math.round((Number(item.quantity || 0) * Number(item.unitPrice || 0) + Number.EPSILON) * 100) / 100;
    const subtotal = Number(item.subtotal ?? fallbackSubtotal);
    const taxAmount = Number(item.taxAmount || 0);
    return {
      subtotal,
      taxAmount,
      total: Number(item.total ?? subtotal + taxAmount)
    };
  }

  function getCustomerName(invoice) {
    return invoice.customerName
      || customers.find((customer) => customer.id === invoice.customerId)?.name
      || 'Customer unavailable';
  }

  function getProductName(item) {
    return item.description
      || products.find((product) => product.id === item.productId)?.name
      || 'Product unavailable';
  }

  return (
    <main className="module-page invoice-page">
      <p className="eyebrow">Sales module</p>
      <h1>Sales & Invoices · {tenantId}</h1>
      <Link className="tax-settings-link" to={`/tenants/${tenantId}/taxes`}>Configure tax rates</Link>
      <form className="invoice-form" onSubmit={createDraft}>
        <select required value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })}>
          <option value="">Customer</option>
          {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
        </select>
        <select required value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}>
          <option value="">Product</option>
          {products.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
        </select>
        <input required type="number" min="0.01" step="0.01" placeholder="Quantity" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
        <input required type="number" min="0" step="0.01" placeholder="Unit price" value={form.unitPrice} onChange={(event) => setForm({ ...form, unitPrice: event.target.value })} />
        <select value={form.taxRateId} onChange={(event) => setForm({ ...form, taxRateId: event.target.value })}>
          <option value="">No tax</option>
          {taxSettings.rates.filter((rate) => rate.active).map((rate) => (
            <option value={rate.id} key={rate.id}>{rate.name} · {Number(rate.rate).toFixed(2)}%</option>
          ))}
        </select>
        <input placeholder="Reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
        <input required type="date" aria-label="Due date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
        <button>Create draft</button>
      </form>
      <p className="tax-mode-note">
        Prices are {taxSettings.mode === 'inclusive' ? 'tax-inclusive' : 'tax-exclusive'}.
        {taxSettings.defaultRateId ? ' The default rate is preselected.' : ' No tax is applied by default.'}
      </p>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading invoices…</p>}
      <div className="purchase-table">
        <div className="invoice-head"><span>Reference</span><span>Customer</span><span>Due date</span><span>Items</span><span>Tax</span><span>Total</span><span>Status</span><span>Action</span></div>
        {invoices.map((invoice) => (
          <div className="invoice-row" key={invoice.id}>
            <strong>{invoice.reference || '—'}</strong>
            <span>{getCustomerName(invoice)}</span>
            <span>{invoice.dueDate || '—'}</span>
            <span>{invoice.items?.length || 0}</span>
            <span>{Number(invoice.taxTotal || 0).toFixed(2)}</span>
            <strong>{Math.max(0, Number(invoice.total || 0) - Number(invoice.returnsTotal || 0)).toFixed(2)}</strong>
            <span className="stage">{invoice.status}</span>
            <span className="invoice-actions">
              {invoice.status === 'draft' && <button className="invoice-post-button" onClick={() => postInvoice(invoice.id)}>Post</button>}
              <button className="invoice-post-button" onClick={() => setSelectedInvoice(invoice)}>Preview / Print</button>
            </span>
          </div>
        ))}
        {!loading && invoices.length === 0 && <div className="customer-empty">No invoices found.</div>}
      </div>
      {selectedInvoice && (
        <div className="invoice-preview-backdrop" role="presentation">
          <section className="invoice-document" aria-label="Invoice preview">
            <div className="invoice-document-actions">
              <button onClick={() => window.print()}>Print / Save PDF</button>
              <button className="secondary-button" onClick={() => setSelectedInvoice(null)}>Close</button>
            </div>
            <header className="invoice-document-header">
              {branding.logoUrl && <img src={branding.logoUrl} alt="" />}
              <div>
                <h2>{businessProfile.name || tenantId}</h2>
                <p>{businessProfile.address || ''}</p>
                <p>{[businessProfile.email, businessProfile.phone].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="invoice-document-title">
                <strong>INVOICE</strong>
                <span>{selectedInvoice.reference || '—'}</span>
                <span>{displayDate(selectedInvoice.createdAt)}</span>
                <span>Due {displayDate(selectedInvoice.dueDate)}</span>
                <span className="stage">{selectedInvoice.status}</span>
              </div>
            </header>
            <section className="invoice-document-customer">
              <small>Bill to</small>
              <strong>{getCustomerName(selectedInvoice)}</strong>
            </section>
            <div className="invoice-document-table">
              <div className="invoice-document-line invoice-document-head">
                <span>Item</span><span>Qty</span><span>Unit price</span><span>Tax</span><span>Amount</span>
              </div>
              {selectedInvoice.items?.map((item, index) => {
                const values = lineValues(item);
                return (
                  <div className="invoice-document-line" key={`${item.productId}-${index}`}>
                    <span>{getProductName(item)}</span>
                    <span>{Number(item.quantity)}</span>
                    <span>{Number(item.unitPrice || 0).toFixed(2)}</span>
                    <span>{values.taxAmount.toFixed(2)}{item.taxName ? ` · ${item.taxName}` : ''}</span>
                    <strong>{values.total.toFixed(2)}</strong>
                  </div>
                );
              })}
            </div>
            <div className="invoice-document-totals">
              <div><span>Subtotal</span><strong>{Number(selectedInvoice.subtotal ?? selectedInvoice.total ?? 0).toFixed(2)}</strong></div>
              <div><span>Tax</span><strong>{Number(selectedInvoice.taxTotal || 0).toFixed(2)}</strong></div>
              <div><span>Invoice total</span><strong>{Number(selectedInvoice.total || 0).toFixed(2)}</strong></div>
              {Number(selectedInvoice.returnsTotal || 0) > 0 && <div><span>Returns</span><strong>-{Number(selectedInvoice.returnsTotal).toFixed(2)}</strong></div>}
              <div><span>Balance due</span><strong>{Number(selectedInvoice.balance ?? selectedInvoice.total ?? 0).toFixed(2)}</strong></div>
            </div>
            <footer className="invoice-document-footer">
              {businessProfile.name ? `Thank you for your business with ${businessProfile.name}.` : 'Thank you for your business.'}
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
