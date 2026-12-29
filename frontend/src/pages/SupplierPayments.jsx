import { useEffect, useMemo, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

const emptyPayment = { purchaseId: '', amount: '', method: 'bank', reference: '' };
const emptyApplication = { supplierId: '', purchaseId: '', amount: '', reference: '' };

function getBalance(purchase) {
  return Math.max(0, Number(purchase.balance ??
    Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) -
    Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0)));
}

export default function SupplierPayments() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'supplier-payments');
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [applications, setApplications] = useState([]);
  const [paymentForm, setPaymentForm] = useState(emptyPayment);
  const [customValues, setCustomValues] = useState({});
  const [applicationForm, setApplicationForm] = useState(emptyApplication);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [purchaseResponse, supplierResponse, paymentResponse, applicationResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/purchases`),
        api.get(`/tenants/${tenantId}/suppliers`),
        api.get(`/tenants/${tenantId}/supplier-payments`),
        api.get(`/tenants/${tenantId}/supplier-credit-applications`)
      ]);
      setPurchases(purchaseResponse.data.purchases.filter((purchase) => purchase.status === 'posted'));
      setSuppliers(supplierResponse.data.suppliers);
      setPayments(paymentResponse.data.payments);
      setApplications(applicationResponse.data.applications);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  const openPurchases = purchases.filter((purchase) => getBalance(purchase) > 0);
  const selectedCreditSupplier = suppliers.find((supplier) => supplier.id === applicationForm.supplierId);
  const creditPurchases = openPurchases.filter((purchase) => purchase.supplierId === applicationForm.supplierId);
  const selectedCreditPurchase = creditPurchases.find((purchase) => purchase.id === applicationForm.purchaseId);
  const pendingTotal = useMemo(() => openPurchases.reduce((total, purchase) => total + getBalance(purchase), 0), [purchases]);
  const creditTotal = useMemo(() => suppliers.reduce((total, supplier) => total + Number(supplier.creditBalance || 0), 0), [suppliers]);

  async function submitPayment(event) {
    event.preventDefault();
    setSaving('payment');
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/supplier-payments`, {
        ...paymentForm,
        amount: Number(paymentForm.amount),
        customFields: customValues
      });
      setPaymentForm(emptyPayment);
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving('');
    }
  }

  async function submitCreditApplication(event) {
    event.preventDefault();
    setSaving('credit');
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/supplier-credit-applications`, {
        ...applicationForm,
        amount: Number(applicationForm.amount)
      });
      setApplicationForm(emptyApplication);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving('');
    }
  }

  return (
    <main className="module-page supplier-finance-page">
      <p className="eyebrow">Purchases module</p>
      <h1>Supplier payments</h1>
      <section className="supplier-finance-summary">
        <div><span>Outstanding purchase balances</span><strong>{pendingTotal.toFixed(2)}</strong></div>
        <div><span>Available supplier credits</span><strong>{creditTotal.toFixed(2)}</strong></div>
      </section>

      <div className="supplier-finance-grid">
        <section className="supplier-finance-card">
          <h2>Record payment</h2>
          <form className="supplier-finance-form" onSubmit={submitPayment}>
            <label>Purchase
              <Select loading={loading} required value={paymentForm.purchaseId} onChange={(event) => setPaymentForm({ ...paymentForm, purchaseId: event.target.value })}>
                <option value="">Select an outstanding purchase</option>
                {openPurchases.map((purchase) => (
                  <option value={purchase.id} key={purchase.id}>
                    {purchase.reference || purchase.id} · {purchase.supplierName || purchase.supplierId} · due {getBalance(purchase).toFixed(2)}
                  </option>
                ))}
              </Select>
            </label>
            <label>Amount<input required type="number" min="0.01" step="0.01" placeholder="Payment amount" value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} /></label>
            <label>Method
              <Select value={paymentForm.method} onChange={(event) => setPaymentForm({ ...paymentForm, method: event.target.value })}>
                <option value="cash">Cash</option><option value="card">Card</option><option value="bank">Bank</option><option value="upi">UPI</option><option value="other">Other</option>
              </Select>
            </label>
            <label>Reference<input maxLength="80" placeholder="Optional reference" value={paymentForm.reference} onChange={(event) => setPaymentForm({ ...paymentForm, reference: event.target.value })} /></label>
            <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
            <button disabled={saving !== ''}>{saving === 'payment' ? 'Saving…' : 'Post payment'}</button>
          </form>
        </section>

        <section className="supplier-finance-card">
          <h2>Apply supplier credit</h2>
          <form className="supplier-finance-form" onSubmit={submitCreditApplication}>
            <label>Supplier
              <Select
                loading={loading}
                required
                value={applicationForm.supplierId}
                onChange={(event) => setApplicationForm({ ...emptyApplication, supplierId: event.target.value })}
              >
                <option value="">Select supplier</option>
                {suppliers.filter((supplier) => Number(supplier.creditBalance || 0) > 0).map((supplier) => (
                  <option value={supplier.id} key={supplier.id}>{supplier.name} · credit {Number(supplier.creditBalance).toFixed(2)}</option>
                ))}
              </Select>
            </label>
            <label>Open purchase
              <Select
                loading={loading}
                required
                value={applicationForm.purchaseId}
                onChange={(event) => setApplicationForm({ ...applicationForm, purchaseId: event.target.value })}
                disabled={!applicationForm.supplierId}
              >
                <option value="">Select purchase</option>
                {creditPurchases.map((purchase) => (
                  <option value={purchase.id} key={purchase.id}>
                    {purchase.reference || purchase.id} · due {getBalance(purchase).toFixed(2)}
                  </option>
                ))}
              </Select>
            </label>
            <label>Amount<input required type="number" min="0.01" step="0.01" placeholder="Credit to apply" value={applicationForm.amount} onChange={(event) => setApplicationForm({ ...applicationForm, amount: event.target.value })} /></label>
            <label>Reference<input maxLength="80" placeholder="Optional reference" value={applicationForm.reference} onChange={(event) => setApplicationForm({ ...applicationForm, reference: event.target.value })} /></label>
            {selectedCreditSupplier && <p className="supplier-credit-hint">Available credit: {Number(selectedCreditSupplier.creditBalance || 0).toFixed(2)}{selectedCreditPurchase ? ` · Purchase due: ${getBalance(selectedCreditPurchase).toFixed(2)}` : ''}</p>}
            <button disabled={saving !== ''}>{saving === 'credit' ? 'Applying…' : 'Apply credit'}</button>
          </form>
        </section>
      </div>

      {error && <p className="returns-error" role="alert">{error}</p>}
      {loading && <p className="customer-loading">Loading supplier balances…</p>}

      <section className="supplier-finance-card supplier-ledger">
        <h2>Recent supplier payments</h2>
        <div className="supplier-ledger-table">
          <div className="supplier-ledger-head"><span>Purchase</span><span>Supplier</span><span>Amount</span><span>Method</span><span>Reference</span></div>
          {payments.map((payment) => (
            <div className="supplier-ledger-row" key={payment.id}>
              <strong>{payment.purchaseId}</strong><span>{payment.supplierName || payment.supplierId}</span>
              <strong>{Number(payment.amount || 0).toFixed(2)}</strong><span>{payment.method}</span><span>{payment.reference || '—'}</span>
              <CustomFieldRecordEditor
                tenantId={tenantId}
                module="supplier-payments"
                record={payment}
                fields={customFields}
                onSaved={(values) => setPayments((current) => current.map((item) => item.id === payment.id ? { ...item, customFields: values } : item))}
              />
            </div>
          ))}
          {!loading && payments.length === 0 && <div className="customer-empty">No supplier payments recorded.</div>}
        </div>
      </section>

      <section className="supplier-finance-card supplier-ledger">
        <h2>Recent supplier credit applications</h2>
        <div className="supplier-ledger-table">
          <div className="supplier-credit-head"><span>Supplier</span><span>Purchase</span><span>Amount</span><span>Reference</span></div>
          {applications.map((application) => (
            <div className="supplier-credit-row" key={application.id}>
              <strong>{application.supplierName || application.supplierId}</strong><span>{application.purchaseId}</span>
              <strong>{Number(application.amount || 0).toFixed(2)}</strong><span>{application.reference || '—'}</span>
            </div>
          ))}
          {!loading && applications.length === 0 && <div className="customer-empty">No supplier credits applied.</div>}
        </div>
      </section>
    </main>
  );
}
