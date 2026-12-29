import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import './CustomFieldsSettings.css';

const modules = [
  ['customers', 'Customers'],
  ['deals', 'Deals'],
  ['tasks', 'Tasks'],
  ['suppliers', 'Suppliers'],
  ['inventory', 'Inventory'],
  ['purchases', 'Purchases'],
  ['invoices', 'Sales & Invoices'],
  ['expenses', 'Expenses'],
  ['payments', 'Payments'],
  ['supplier-payments', 'Supplier Payments']
];

const types = [
  ['text', 'Text'], ['textarea', 'Textarea'], ['number', 'Number'], ['currency', 'Currency'],
  ['date', 'Date'], ['dropdown', 'Dropdown'], ['multiselect', 'Multi-select'],
  ['checkbox', 'Checkbox'], ['email', 'Email'], ['phone', 'Phone'], ['url', 'URL']
];
const emptyField = { label: '', module: 'customers', type: 'text', required: false, placeholder: '', defaultValue: '', optionsText: '', active: true };

export default function CustomFieldsSettings() {
  const { tenantId } = useParams();
  const [fields, setFields] = useState([]);
  const [form, setForm] = useState(emptyField);
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function load() {
    setLoading(true);
    try {
      const results = await Promise.all(modules.map(([module]) =>
        api.get(`/tenants/${tenantId}/custom-fields`, { params: { module, includeInactive: 'true' } })
      ));
      setFields(results.flatMap((result) => result.data.fields || []));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  function editField(field) {
    setEditingId(field.id);
    setForm({
      label: field.label,
      module: field.module,
      type: field.type,
      required: Boolean(field.required),
      placeholder: field.placeholder || '',
      defaultValue: field.defaultValue === null || field.defaultValue === undefined ? '' : Array.isArray(field.defaultValue) ? field.defaultValue.join(', ') : String(field.defaultValue),
      optionsText: (field.options || []).join('\n'),
      active: field.active !== false
    });
    setError('');
    setSuccess('');
  }

  function payload() {
    const defaultValue = form.type === 'checkbox'
      ? form.defaultValue === 'true'
      : ['number', 'currency'].includes(form.type) && form.defaultValue !== ''
        ? Number(form.defaultValue)
        : form.type === 'multiselect'
          ? form.defaultValue.split(',').map((option) => option.trim()).filter(Boolean)
          : form.defaultValue || null;
    return {
      label: form.label,
      module: form.module,
      type: form.type,
      required: form.required,
      placeholder: form.placeholder,
      defaultValue,
      options: ['dropdown', 'multiselect'].includes(form.type)
        ? form.optionsText.split(/\r?\n/).map((option) => option.trim()).filter(Boolean)
        : [],
      active: form.active
    };
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (editingId) {
        await api.patch(`/tenants/${tenantId}/custom-fields/${editingId}`, payload());
      } else {
        await api.post(`/tenants/${tenantId}/custom-fields`, payload());
      }
      setForm(emptyField);
      setEditingId('');
      setSuccess(editingId ? 'Custom field updated.' : 'Custom field created.');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(field) {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/tenants/${tenantId}/custom-fields/${field.id}`, { active: field.active === false });
      setSuccess(field.active === false ? 'Custom field activated.' : 'Custom field deactivated. Saved record values are preserved.');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function deleteField(field) {
    if (!window.confirm(`Deactivate and archive “${field.label}”? Saved values on records will be retained.`)) return;
    setError('');
    setSuccess('');
    try {
      await api.delete(`/tenants/${tenantId}/custom-fields/${field.id}`);
      setSuccess('Custom field archived. Existing record values are retained.');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  const selectionType = ['dropdown', 'multiselect'].includes(form.type);

  return (
    <main className="module-page custom-fields-settings">
      <p className="eyebrow">Business settings</p>
      <h1>Custom Fields</h1>
      <p className="crm-intro">Create tenant-specific fields for existing records. Archiving a field never removes its saved values.</p>
      {error && <p className="setup-error" role="alert">{error}</p>}
      {success && <p className="custom-fields-success" role="status">{success}</p>}

      <section className="custom-fields-settings-card">
        <h2>{editingId ? 'Edit custom field' : 'Add custom field'}</h2>
        <form className="custom-field-definition-form" onSubmit={save}>
          <label>Field name
            <input required minLength="2" maxLength="80" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} />
          </label>
          <label>Module
            <Select value={form.module} onChange={(event) => setForm({ ...form, module: event.target.value })}>
              {modules.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </Select>
          </label>
          <label>Field type
            <Select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
              {types.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </Select>
          </label>
          <label>Placeholder
            <input maxLength="200" value={form.placeholder} onChange={(event) => setForm({ ...form, placeholder: event.target.value })} />
          </label>
          {selectionType && <label className="custom-field-options">Options (one per line)
            <textarea required rows="4" value={form.optionsText} onChange={(event) => setForm({ ...form, optionsText: event.target.value })} />
          </label>}
          {form.type === 'checkbox' ? (
            <label>Default value
              <Select value={form.defaultValue} onChange={(event) => setForm({ ...form, defaultValue: event.target.value })}>
                <option value="">No default</option><option value="true">Checked</option><option value="false">Unchecked</option>
              </Select>
            </label>
          ) : (
            <label>Default value
              <input
                type={form.type === 'date' ? 'date' : ['number', 'currency'].includes(form.type) ? 'number' : 'text'}
                step={['number', 'currency'].includes(form.type) ? 'any' : undefined}
                value={form.defaultValue}
                onChange={(event) => setForm({ ...form, defaultValue: event.target.value })}
              />
            </label>
          )}
          <label className="custom-field-required"><input type="checkbox" checked={form.required} onChange={(event) => setForm({ ...form, required: event.target.checked })} /> Required</label>
          {editingId && <label className="custom-field-required"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Active</label>}
          <div className="custom-field-form-actions">
            <button type="submit" className="custom-field-create-button" disabled={saving}>
              {!editingId && <i className="fa-solid fa-plus" aria-hidden="true" />}
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create field'}
            </button>
            {editingId && <button type="button" className="secondary-button" disabled={saving} onClick={() => { setEditingId(''); setForm(emptyField); }}>Cancel</button>}
          </div>
        </form>
      </section>

      <section className="custom-fields-settings-card">
        <h2>Configured fields</h2>
        {loading && <p className="customer-loading">Loading custom fields…</p>}
        {!loading && fields.length === 0 && <p className="empty-state">No custom fields have been created.</p>}
        <div className="custom-field-definition-list">
          {fields.map((field) => (
            <article className="custom-field-definition" key={field.id}>
              <div>
                <strong>{field.label}</strong>
                <p>{modules.find(([id]) => id === field.module)?.[1] || field.module} · {types.find(([id]) => id === field.type)?.[1] || field.type}{field.required ? ' · Required' : ' · Optional'} · {field.active === false ? 'Inactive' : 'Active'}</p>
                {field.options?.length > 0 && <small>{field.options.join(', ')}</small>}
              </div>
              <div className="custom-field-definition-actions">
                <button type="button" onClick={() => editField(field)}>Edit</button>
                {!field.deletedAt && <button type="button" onClick={() => toggleActive(field)}>{field.active === false ? 'Activate' : 'Deactivate'}</button>}
                {field.deletedAt
                  ? <span>Archived</span>
                  : <button type="button" className="secondary-button" onClick={() => deleteField(field)}>Delete</button>}
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
