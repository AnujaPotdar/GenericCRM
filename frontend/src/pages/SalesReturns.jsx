import { useEffect, useMemo, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

const emptyForm = { invoiceId: '', quantities: {} };

function estimatedReturnAmount(quantity, item) {
  const amount = Math.round((Number(quantity) * Number(item.unitPrice || 0) + Number.EPSILON) * 100) / 100;
  const rate = Number(item.taxRate || 0);
  if (item.taxMode === 'inclusive' && rate > 0) return amount;
  const tax = Math.round((amount * rate / 100 + Number.EPSILON) * 100) / 100;
  return Math.round((amount + tax + Number.EPSILON) * 100) / 100;
}

export default function SalesReturns() {
  const { tenantId } = useParams();
  const [returns, setReturns] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refundForms, setRefundForms] = useState({});
  const [savingRefundId, setSavingRefundId] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [returnsResponse, invoicesResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/sales-returns`),
        api.get(`/tenants/${tenantId}/invoices`)
      ]);
      setReturns(returnsResponse.data.returns);
      setInvoices(invoicesResponse.data.invoices.filter((invoice) => invoice.status === 'posted'));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  const selectedInvoice = invoices.find((invoice) => invoice.id === form.invoiceId);
  const returnTotal = useMemo(() => {
    if (!selectedInvoice) return 0;
    return Object.entries(form.quantities).reduce((total, [index, quantity]) => {
      const item = selectedInvoice.items?.[Number(index)];
      return total + (item ? estimatedReturnAmount(quantity, item) : 0);
    }, 0);
  }, [form.quantities, selectedInvoice]);

  async function submitReturn(event) {
    event.preventDefault();
    const items = Object.entries(form.quantities)
      .filter(([, quantity]) => Number(quantity) > 0)
      .map(([itemIndex, quantity]) => ({ itemIndex: Number(itemIndex), quantity: Number(quantity) }));
    if (!items.length) {
      setError('Enter a return quantity for at least one invoice item.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/sales-returns`, { invoiceId: form.invoiceId, items });
      setForm(emptyForm);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  async function submitRefund(event, salesReturn) {
    event.preventDefault();
    const refundForm = refundForms[salesReturn.id] || { amount: '', method: 'cash', reference: '' };
    setSavingRefundId(salesReturn.id);
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/sales-returns/${salesReturn.id}/refund`, {
        ...refundForm,
        amount: Number(refundForm.amount)
      });
      setRefundForms({ ...refundForms, [salesReturn.id]: { ...refundForm, amount: '', reference: '' } });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSavingRefundId('');
    }
  }

  function updateRefundForm(salesReturnId, field, value) {
    const current = refundForms[salesReturnId] || { amount: '', method: 'cash', reference: '' };
    setRefundForms({ ...refundForms, [salesReturnId]: { ...current, [field]: value } });
  }

  return (
    <main className="module-page sales-returns-page">
      <p className="eyebrow">Sales module</p>
      <h1>Sales returns</h1>
      <p className="returns-note">Posted returns restock items and reduce the invoice balance. Any excess becomes customer credit, which can be recorded as a refund here.</p>

      <form className="returns-form" onSubmit={submitReturn}>
        <Select
          loading={loading}
          required
          value={form.invoiceId}
          onChange={(event) => setForm({ invoiceId: event.target.value, quantities: {} })}
        >
          <option value="">Select a posted invoice</option>
          {invoices.filter((invoice) => invoice.items?.some((item, index) =>
            Number(item.quantity) > Number(invoice.returnedQuantities?.[String(index)] || 0))).map((invoice) => (
            <option value={invoice.id} key={invoice.id}>
              {invoice.reference || invoice.id} · balance {Number(invoice.balance ?? invoice.total ?? 0).toFixed(2)}
            </option>
          ))}
        </Select>

        {selectedInvoice && (
          <div className="return-items">
            {selectedInvoice.items?.map((item, index) => {
              const returned = Number(selectedInvoice.returnedQuantities?.[String(index)] || 0);
              const remaining = Math.max(0, Number(item.quantity) - returned);
              return (
                <label className="return-item" key={`${item.productId}-${index}`}>
                  <span><strong>{item.description || item.productId}</strong><small>{remaining} remaining · {Number(item.unitPrice).toFixed(2)} each{Number(item.taxRate || 0) > 0 ? ` · ${Number(item.taxRate).toFixed(2)}% tax` : ''}</small></span>
                  <input
                    type="number"
                    min="0"
                    max={remaining}
                    step="any"
                    aria-label={`Return quantity for ${item.description || item.productId}`}
                    value={form.quantities[index] || ''}
                    onChange={(event) => setForm({
                      ...form,
                      quantities: { ...form.quantities, [index]: event.target.value }
                    })}
                    disabled={remaining === 0}
                  />
                </label>
              );
            })}
            <div className="return-total"><span>Return value</span><strong>{returnTotal.toFixed(2)}</strong></div>
            <button disabled={saving}>{saving ? 'Posting…' : 'Post return'}</button>
          </div>
        )}
      </form>

      {error && <p className="returns-error" role="alert">{error}</p>}
      {loading && <p className="customer-loading">Loading sales returns…</p>}
      <section className="purchase-table returns-table">
        <div className="returns-head"><span>Invoice</span><span>Items</span><span>Return value</span><span>Applied to balance</span><span>Credit status</span><span>Record refund</span></div>
        {returns.map((salesReturn) => (
          <div className="returns-row" key={salesReturn.id}>
            <strong>{salesReturn.invoiceId}</strong>
            <span>{salesReturn.items?.length || 0}</span>
            <strong>{Number(salesReturn.total || 0).toFixed(2)}</strong>
            <span>{Number(salesReturn.balanceReduction || 0).toFixed(2)}</span>
            <span>
              {Math.max(0, Number(salesReturn.customerCredit || 0) - Number(salesReturn.refundedAmount || 0)).toFixed(2)} remaining · {Number(salesReturn.refundedAmount || 0).toFixed(2)} refunded
              <small>{salesReturn.lastRefundMethod ? ` · ${salesReturn.lastRefundMethod}${salesReturn.lastRefundReference ? ` (${salesReturn.lastRefundReference})` : ''}` : ''}</small>
            </span>
            {Number(salesReturn.customerCredit || 0) > Number(salesReturn.refundedAmount || 0) ? (
              <form className="refund-form" onSubmit={(event) => submitRefund(event, salesReturn)}>
                <input
                  required
                  type="number"
                  min="0.01"
                  max={Number(salesReturn.customerCredit) - Number(salesReturn.refundedAmount || 0)}
                  step="0.01"
                  aria-label={`Refund amount for ${salesReturn.invoiceId}`}
                  placeholder="Amount"
                  value={refundForms[salesReturn.id]?.amount || ''}
                  onChange={(event) => updateRefundForm(salesReturn.id, 'amount', event.target.value)}
                />
                <Select
                  aria-label={`Refund method for ${salesReturn.invoiceId}`}
                  value={refundForms[salesReturn.id]?.method || 'cash'}
                  onChange={(event) => updateRefundForm(salesReturn.id, 'method', event.target.value)}
                >
                  <option value="cash">Cash</option><option value="card">Card</option><option value="bank">Bank</option><option value="upi">UPI</option><option value="other">Other</option>
                </Select>
                <input
                  aria-label={`Refund reference for ${salesReturn.invoiceId}`}
                  placeholder="Reference"
                  value={refundForms[salesReturn.id]?.reference || ''}
                  onChange={(event) => updateRefundForm(salesReturn.id, 'reference', event.target.value)}
                />
                <button disabled={savingRefundId === salesReturn.id}>
                  {savingRefundId === salesReturn.id ? 'Saving…' : 'Refund'}
                </button>
              </form>
            ) : <span>Settled</span>}
          </div>
        ))}
        {!loading && returns.length === 0 && <div className="customer-empty">No sales returns recorded.</div>}
      </section>
    </main>
  );
}
