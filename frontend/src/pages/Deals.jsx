import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];

export default function Deals() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'deals');
  const [deals, setDeals] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [form, setForm] = useState({
    title: '',
    customerId: '',
    value: '',
    expectedCloseDate: '',
    notes: ''
  });
  const [customValues, setCustomValues] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [dealResponse, customerResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/deals`),
        api.get(`/tenants/${tenantId}/customers`)
      ]);
      setDeals(dealResponse.data.deals);
      setCustomers(customerResponse.data.customers);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createDeal(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.post(`/tenants/${tenantId}/deals`, {
        ...form,
        value: Number(form.value || 0),
        stage: 'lead',
        customFields: customValues
      });
      setForm({ title: '', customerId: '', value: '', expectedCloseDate: '', notes: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateStage(dealId, stage) {
    try {
      await api.patch(`/tenants/${tenantId}/deals/${dealId}/stage`, { stage });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  const activeValue = deals
    .filter((deal) => !['won', 'lost'].includes(deal.stage))
    .reduce((total, deal) => total + Number(deal.value || 0), 0);
  const wonValue = deals
    .filter((deal) => deal.stage === 'won')
    .reduce((total, deal) => total + Number(deal.value || 0), 0);

  return (
    <main className="module-page crm-page">
      <p className="eyebrow">CRM · Sales pipeline</p>
      <h1>Deals</h1>
      <p className="crm-intro">Track opportunities from initial lead through close.</p>

      <section className="crm-summary">
        <div><span>Open opportunities</span><strong>{deals.filter((deal) => !['won', 'lost'].includes(deal.stage)).length}</strong></div>
        <div><span>Pipeline value</span><strong>{activeValue.toFixed(2)}</strong></div>
        <div><span>Won value</span><strong>{wonValue.toFixed(2)}</strong></div>
      </section>

      <form className="crm-form deals-form" onSubmit={createDeal}>
        <input required minLength="2" maxLength="160" placeholder="Deal title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <Select loading={loading} value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })}>
          <option value="">No linked customer</option>
          {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
        </Select>
        <input required type="number" min="0" step="0.01" placeholder="Deal value" value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} />
        <input type="date" aria-label="Expected close date" value={form.expectedCloseDate} onChange={(event) => setForm({ ...form, expectedCloseDate: event.target.value })} />
        <input maxLength="2000" placeholder="Notes (optional)" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button disabled={saving}>{saving ? 'Saving…' : 'Add deal'}</button>
      </form>

      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading deals…</p>}
      <div className="crm-table">
        <div className="crm-deal-head"><span>Deal</span><span>Customer</span><span>Value</span><span>Expected close</span><span>Stage</span></div>
        {deals.map((deal) => (
          <div className="crm-deal-row" key={deal.id}>
            <div><strong>{deal.title}</strong>{deal.notes && <small>{deal.notes}</small>}</div>
            <span>{deal.customerName || '—'}</span>
            <strong>{Number(deal.value || 0).toFixed(2)}</strong>
            <span>{deal.expectedCloseDate || '—'}</span>
            <Select aria-label={`Stage for ${deal.title}`} value={deal.stage} onChange={(event) => updateStage(deal.id, event.target.value)}>
              {stages.map((stage) => <option value={stage} key={stage}>{stage.replace('_', ' ')}</option>)}
            </Select>
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="deals"
              record={deal}
              fields={customFields}
              onSaved={(values) => setDeals((current) => current.map((item) => item.id === deal.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && deals.length === 0 && <div className="customer-empty">No deals yet. Add an opportunity above to start your pipeline.</div>}
      </div>
    </main>
  );
}
