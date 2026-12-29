import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

const emptySettings = { mode: 'exclusive', rates: [], defaultRateId: '' };

function rateIdFor(name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28);
  return `${slug || 'rate'}-${Date.now().toString(36)}`;
}

export default function TaxSettings() {
  const { tenantId } = useParams();
  const [settings, setSettings] = useState(emptySettings);
  const [newRate, setNewRate] = useState({ name: '', rate: '' });
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get(`/tenants/${tenantId}/tax-settings`);
      setSettings({ ...emptySettings, ...response.data.taxSettings });
      setCanManage(Boolean(response.data.canManage));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  function addRate(event) {
    event.preventDefault();
    const name = newRate.name.trim();
    const rate = Number(newRate.rate);
    if (name.length < 2 || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      setError('Enter a tax name and a percentage from 0 to 100.');
      return;
    }
    const nextRate = { id: rateIdFor(name), name, rate, active: true };
    setSettings((current) => ({
      ...current,
      rates: [...current.rates, nextRate],
      defaultRateId: current.defaultRateId || nextRate.id
    }));
    setNewRate({ name: '', rate: '' });
    setError('');
  }

  function updateRate(rateId, changes) {
    setSettings((current) => ({
      ...current,
      rates: current.rates.map((rate) => rate.id === rateId ? { ...rate, ...changes } : rate),
      defaultRateId: current.defaultRateId === rateId && changes.active === false
        ? ''
        : current.defaultRateId
    }));
  }

  function removeRate(rateId) {
    setSettings((current) => ({
      ...current,
      rates: current.rates.filter((rate) => rate.id !== rateId),
      defaultRateId: current.defaultRateId === rateId ? '' : current.defaultRateId
    }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await api.put(`/tenants/${tenantId}/tax-settings`, settings);
      setSettings({ ...emptySettings, ...response.data.taxSettings });
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="module-page tax-settings-page">
      <p className="eyebrow">Billing configuration</p>
      <h1>Tax settings</h1>
      <p className="crm-intro">Configure general sales tax rates for invoices. Confirm your local tax requirements with a qualified tax professional.</p>
      {loading && <p className="customer-loading">Loading tax settings…</p>}
      {error && <p className="setup-error" role="alert">{error}</p>}

      <form className="tax-settings-form" onSubmit={save}>
        <label>Price mode
          <Select value={settings.mode} onChange={(event) => setSettings({ ...settings, mode: event.target.value })} disabled={!canManage}>
            <option value="exclusive">Tax added to entered prices (exclusive)</option>
            <option value="inclusive">Tax included in entered prices (inclusive)</option>
          </Select>
        </label>
        <label>Default invoice rate
          <Select loading={loading} value={settings.defaultRateId} onChange={(event) => setSettings({ ...settings, defaultRateId: event.target.value })} disabled={!canManage}>
            <option value="">No default tax</option>
            {settings.rates.filter((rate) => rate.active).map((rate) => (
              <option value={rate.id} key={rate.id}>{rate.name} · {Number(rate.rate).toFixed(2)}%</option>
            ))}
          </Select>
        </label>

        <section className="tax-rate-list">
          <h2>Tax rates</h2>
          <div className="tax-rate-head"><span>Name</span><span>Rate (%)</span><span>Active</span><span></span></div>
          {settings.rates.map((rate) => (
            <div className="tax-rate-row" key={rate.id}>
              <input aria-label="Tax name" value={rate.name} onChange={(event) => updateRate(rate.id, { name: event.target.value })} disabled={!canManage} />
              <input aria-label="Tax percentage" type="number" min="0" max="100" step="0.01" value={rate.rate} onChange={(event) => updateRate(rate.id, { rate: event.target.value === '' ? '' : Number(event.target.value) })} disabled={!canManage} />
              <input aria-label="Tax rate active" type="checkbox" checked={rate.active} onChange={(event) => updateRate(rate.id, { active: event.target.checked })} disabled={!canManage} />
              <button type="button" className="tax-remove-button" onClick={() => removeRate(rate.id)} disabled={!canManage}>Remove</button>
            </div>
          ))}
          {settings.rates.length === 0 && <p className="empty-state">No tax rates configured. Invoices will have no tax until a rate is added.</p>}
        </section>

        {canManage && (
          <section className="tax-add-rate">
            <h2>Add rate</h2>
            <input maxLength="80" placeholder="Rate name (e.g. Standard)" value={newRate.name} onChange={(event) => setNewRate({ ...newRate, name: event.target.value })} />
            <input type="number" min="0" max="100" step="0.01" placeholder="Percentage" value={newRate.rate} onChange={(event) => setNewRate({ ...newRate, rate: event.target.value })} />
            <button type="button" className="secondary-button" onClick={addRate}>Add rate</button>
          </section>
        )}

        {canManage
          ? <button className="tax-save-button" disabled={saving}>{saving ? 'Saving…' : 'Save tax settings'}</button>
          : <p className="financial-warning">You can view tax settings but need account-management permission to change them.</p>}
      </form>
    </main>
  );
}
