import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

export default function Expenses() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'expenses');
  const [expenses, setExpenses] = useState([]);
  const [form, setForm] = useState({ description: '', category: '', amount: '', paymentMethod: 'cash', reference: '' });
  const [customValues, setCustomValues] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get(`/tenants/${tenantId}/expenses`);
      setExpenses(response.data.expenses);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createExpense(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/tenants/${tenantId}/expenses`, {
        ...form,
        amount: Number(form.amount),
        customFields: customValues
      });
      setForm({ description: '', category: '', amount: '', paymentMethod: 'cash', reference: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

  return (
    <main className="module-page expense-page">
      <p className="eyebrow">Finance module</p>
      <h1>Expenses</h1>
      <div className="expense-total"><span>Posted expense total</span><strong>{total.toFixed(2)}</strong></div>
      <form className="expense-form" onSubmit={createExpense}>
        <input required minLength="2" placeholder="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        <input required minLength="2" placeholder="Category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} />
        <input required type="number" min="0.01" step="0.01" placeholder="Amount" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
        <Select aria-label="Payment account" value={form.paymentMethod} onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}>
          <option value="cash">Cash</option><option value="bank">Bank</option>
        </Select>
        <input placeholder="Reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button disabled={saving}>{saving ? 'Saving…' : 'Record expense'}</button>
      </form>
      {error && <p className="expense-error" role="alert">{error}</p>}
      {loading && <p className="customer-loading">Loading expenses…</p>}
      <div className="purchase-table">
        <div className="expense-head"><span>Description</span><span>Category</span><span>Amount</span><span>Method</span><span>Reference</span><span>Status</span></div>
        {expenses.map((expense) => (
          <div className="expense-row" key={expense.id}>
            <strong>{expense.description}</strong>
            <span>{expense.category}</span>
            <strong>{Number(expense.amount || 0).toFixed(2)}</strong>
            <span>{expense.paymentMethod || 'cash'}</span>
            <span>{expense.reference || '—'}</span>
            <span className="stage">{expense.status}</span>
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="expenses"
              record={expense}
              fields={customFields}
              onSaved={(values) => setExpenses((current) => current.map((item) => item.id === expense.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && expenses.length === 0 && <div className="customer-empty">No expenses found.</div>}
      </div>
    </main>
  );
}
