import { useEffect, useMemo, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

const emptyForm = { purchaseId: '', quantities: {} };

export default function SupplierReturns() {
  const { tenantId } = useParams();
  const [returns, setReturns] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [returnsResponse, purchasesResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/supplier-returns`),
        api.get(`/tenants/${tenantId}/purchases`)
      ]);
      setReturns(returnsResponse.data.returns);
      setPurchases(purchasesResponse.data.purchases.filter((purchase) => purchase.status === 'posted'));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  const selectedPurchase = purchases.find((purchase) => purchase.id === form.purchaseId);
  const returnTotal = useMemo(() => {
    if (!selectedPurchase) return 0;
    return Object.entries(form.quantities).reduce((total, [index, quantity]) => {
      const item = selectedPurchase.items?.[Number(index)];
      return total + (item ? Number(quantity || 0) * Number(item.unitCost || 0) : 0);
    }, 0);
  }, [form.quantities, selectedPurchase]);

  async function submitReturn(event) {
    event.preventDefault();
    const items = Object.entries(form.quantities)
      .filter(([, quantity]) => Number(quantity) > 0)
      .map(([itemIndex, quantity]) => ({ itemIndex: Number(itemIndex), quantity: Number(quantity) }));
    if (!items.length) {
      setError('Enter a return quantity for at least one purchase item.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/supplier-returns`, { purchaseId: form.purchaseId, items });
      setForm(emptyForm);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="module-page supplier-returns-page">
      <p className="eyebrow">Purchases module</p>
      <h1>Supplier returns</h1>
      <p className="returns-note">Posting a supplier return decreases on-hand stock and adds the return value to that supplier’s credit balance.</p>

      <form className="returns-form" onSubmit={submitReturn}>
        <Select
          loading={loading}
          required
          value={form.purchaseId}
          onChange={(event) => setForm({ purchaseId: event.target.value, quantities: {} })}
        >
          <option value="">Select a posted purchase</option>
          {purchases.filter((purchase) => purchase.items?.some((item, index) =>
            Number(item.quantity) > Number(purchase.returnedQuantities?.[String(index)] || 0))).map((purchase) => (
            <option value={purchase.id} key={purchase.id}>
              {purchase.reference || purchase.id} · {purchase.supplierName || purchase.supplierId}
            </option>
          ))}
        </Select>

        {selectedPurchase && (
          <div className="return-items">
            {selectedPurchase.items?.map((item, index) => {
              const returned = Number(selectedPurchase.returnedQuantities?.[String(index)] || 0);
              const remaining = Math.max(0, Number(item.quantity) - returned);
              return (
                <label className="return-item" key={`${item.productId}-${index}`}>
                  <span><strong>{item.description || item.productId}</strong><small>{remaining} remaining · cost {Number(item.unitCost).toFixed(2)} each</small></span>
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
            <div className="return-total"><span>Supplier credit</span><strong>{returnTotal.toFixed(2)}</strong></div>
            <button disabled={saving}>{saving ? 'Posting…' : 'Post supplier return'}</button>
          </div>
        )}
      </form>

      {error && <p className="returns-error" role="alert">{error}</p>}
      {loading && <p className="customer-loading">Loading supplier returns…</p>}
      <section className="purchase-table returns-table">
        <div className="supplier-returns-head"><span>Purchase</span><span>Supplier</span><span>Items</span><span>Return value</span><span>Applied to balance</span><span>Credit added</span></div>
        {returns.map((supplierReturn) => (
          <div className="supplier-returns-row" key={supplierReturn.id}>
            <strong>{supplierReturn.purchaseId}</strong>
            <span>{supplierReturn.supplierName || supplierReturn.supplierId}</span>
            <span>{supplierReturn.items?.length || 0}</span>
            <strong>{Number(supplierReturn.total || 0).toFixed(2)}</strong>
            <span>{Number(supplierReturn.balanceReduction || 0).toFixed(2)}</span>
            <span>{Number(supplierReturn.supplierCredit || 0).toFixed(2)}</span>
          </div>
        ))}
        {!loading && returns.length === 0 && <div className="customer-empty">No supplier returns recorded.</div>}
      </section>
    </main>
  );
}
