import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

export default function Payments() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'payments');
  const [payments, setPayments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [form, setForm] = useState({ invoiceId: '', amount: '', method: 'cash', reference: '' });
  const [customValues, setCustomValues] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [paymentResponse, invoiceResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/payments`),
        api.get(`/tenants/${tenantId}/invoices`)
      ]);
      setPayments(paymentResponse.data.payments);
      setInvoices(invoiceResponse.data.invoices.filter((invoice) => invoice.status === 'posted'));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  function getInvoiceCustomerName(invoice) {
    return invoice?.customerName || 'Customer unavailable';
  }

  function getPaymentCustomerName(payment) {
    return payment.customerName
      || getInvoiceCustomerName(invoices.find((invoice) => invoice.id === payment.invoiceId));
  }

  async function createPayment(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/payments`, {
        ...form,
        amount: Number(form.amount),
        customFields: customValues
      });
      setForm({ invoiceId: '', amount: '', method: 'cash', reference: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  return (
    <main className="module-page payment-page">
      <p className="eyebrow">Finance module</p>
      <h1>Payments</h1>
      <form className="payment-form" onSubmit={createPayment}>
        <Select loading={loading} required value={form.invoiceId} onChange={(event) => setForm({ ...form, invoiceId: event.target.value })}>
          <option value="">Posted invoice</option>
          {invoices.map((invoice) => (
            <option value={invoice.id} key={invoice.id}>
              {getInvoiceCustomerName(invoice)}{invoice.reference ? ` · ${invoice.reference}` : ''} · balance {Number(invoice.balance ?? invoice.total ?? 0).toFixed(2)}
            </option>
          ))}
        </Select>
        <input required type="number" min="0.01" step="0.01" placeholder="Amount" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
        <Select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="bank">Bank</option>
          <option value="upi">UPI</option>
          <option value="other">Other</option>
        </Select>
        <input placeholder="Reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button>Record payment</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading payments…</p>}
      <div className="purchase-table">
        <div className="payment-head"><span>Customer</span><span>Amount</span><span>Method</span><span>Reference</span><span>Status</span></div>
        {payments.map((payment) => (
          <div className="payment-row" key={payment.id}>
            <strong>{getPaymentCustomerName(payment)}</strong>
            <strong>{Number(payment.amount || 0).toFixed(2)}</strong>
            <span>{payment.method}</span>
            <span>{payment.reference || '—'}</span>
            <span className="stage">{payment.status}</span>
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="payments"
              record={payment}
              fields={customFields}
              onSaved={(values) => setPayments((current) => current.map((item) => item.id === payment.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && payments.length === 0 && <div className="customer-empty">No payments found.</div>}
      </div>
    </main>
  );
}
