import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../auth/AuthContext';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

export default function Suppliers() {
  const { tenantId: routeTenantId } = useParams();
  const tenantId = routeTenantId || 'demo';
  const { isConfigured } = useAuth();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'suppliers');
  const [suppliers, setSuppliers] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', phone: '', address: '' });
  const [customValues, setCustomValues] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get(`/tenants/${tenantId}/suppliers`);
      setSuppliers(response.data.suppliers);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isConfigured) {
      setError('Firebase and tenant configuration are required to load supplier data.');
      return;
    }
    if (tenantId === 'demo') {
      setError('Select a business workspace to manage tenant suppliers.');
      return;
    }
    load();
  }, [tenantId, isConfigured]);

  async function createSupplier(event) {
    event.preventDefault();
    if (tenantId === 'demo') {
      setError('Select a business workspace before creating suppliers.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/suppliers`, { ...form, customFields: customValues });
      setForm({ name: '', email: '', phone: '', address: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  return (
    <main className="module-page customer-page">
      <p className="eyebrow">Core module</p>
      <h1>{tenantId === 'demo' ? 'Suppliers' : `Suppliers · ${tenantId}`}</h1>
      {tenantId === 'demo' && <div className="customer-workspace-callout">Open a tenant workspace before loading or creating suppliers.</div>}
      <form className="supplier-form" onSubmit={createSupplier}>
        <input required minLength="2" placeholder="Supplier name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <input type="email" placeholder="Email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <input placeholder="Phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        <input placeholder="Address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button>Add supplier</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading suppliers…</p>}
      <div className="customer-table">
        <div className="supplier-head"><span>Name</span><span>Email</span><span>Phone</span><span>Address</span><span>Status</span></div>
        {suppliers.map((supplier) => (
          <div className="supplier-row" key={supplier.id}>
            <strong>{supplier.name}</strong>
            <span>{supplier.email || '—'}</span>
            <span>{supplier.phone || '—'}</span>
            <span>{supplier.address || '—'}</span>
            <span className="stage">{supplier.status}</span>
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="suppliers"
              record={supplier}
              fields={customFields}
              onSaved={(values) => setSuppliers((current) => current.map((item) => item.id === supplier.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && suppliers.length === 0 && <div className="customer-empty">No suppliers found.</div>}
      </div>
    </main>
  );
}
