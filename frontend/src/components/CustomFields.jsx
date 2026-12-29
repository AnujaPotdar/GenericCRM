import { useEffect, useState } from 'react';
import Select from './Select.jsx';
import { api } from '../services/api';
import './CustomFields.css';

export function useCustomFieldDefinitions(tenantId, module) {
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tenantId || !module) return undefined;
    let active = true;
    setFields([]);
    setError('');
    setLoading(true);
    api.get(`/tenants/${tenantId}/custom-fields`, { params: { module, includeInactive: 'true' } })
      .then(({ data }) => {
        if (active) setFields(data.fields || []);
      })
      .catch((cause) => {
        if (active) setError(cause.response?.data?.error?.message || cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [tenantId, module]);

  return { fields, loading, error };
}

function fieldValue(field, values) {
  if (values[field.id] !== undefined && values[field.id] !== null) return values[field.id];
  if (field.defaultValue !== undefined && field.defaultValue !== null) return field.defaultValue;
  if (field.type === 'checkbox') return false;
  if (field.type === 'multiselect') return [];
  return '';
}

export function CustomFieldInputs({ fields, values = {}, onChange, disabled = false, loading = false, error = '' }) {
  if (error) return <p className="setup-error" role="alert">{error}</p>;
  if (loading) return <p className="customer-loading">Loading custom fields…</p>;
  if (!fields?.length) return null;
  return (
    <div className="custom-field-inputs">
      {fields.filter((field) => field.active !== false).map((field) => {
        const value = fieldValue(field, values);
        const common = {
          id: `custom-field-${field.id}`,
          name: field.id,
          required: field.required,
          disabled,
          placeholder: field.placeholder || undefined,
          value: field.type === 'checkbox' || field.type === 'multiselect' ? undefined : value,
          onChange: (event) => onChange({
            ...values,
            [field.id]: field.type === 'checkbox'
              ? event.target.checked
              : field.type === 'multiselect'
                ? Array.from(event.target.selectedOptions, (option) => option.value)
                : field.type === 'number' || field.type === 'currency'
                  ? event.target.value === '' ? '' : Number(event.target.value)
                  : event.target.value
          })
        };
        let control;
        if (field.type === 'textarea') {
          control = <textarea {...common} rows="3" />;
        } else if (field.type === 'dropdown' || field.type === 'multiselect') {
          control = (
            <Select
              {...common}
              multiple={field.type === 'multiselect'}
              value={field.type === 'multiselect' ? value : value}
            >
              {field.type === 'dropdown' && <option value="">Select {field.label}</option>}
              {(field.options || []).map((option) => <option value={option} key={option}>{option}</option>)}
            </Select>
          );
        } else if (field.type === 'checkbox') {
          control = <input {...common} type="checkbox" checked={Boolean(value)} />;
        } else {
          const type = {
            number: 'number',
            currency: 'number',
            date: 'date',
            email: 'email',
            phone: 'tel',
            url: 'url'
          }[field.type] || 'text';
          control = <input {...common} type={type} step={type === 'number' ? 'any' : undefined} />;
        }
        return (
          <label className={`custom-field-control${field.type === 'checkbox' ? ' custom-field-checkbox' : ''}`} htmlFor={common.id} key={field.id}>
            <span>{field.label}{field.required && <b aria-hidden="true"> *</b>}</span>
            {control}
          </label>
        );
      })}
    </div>
  );
}

export function CustomFieldValues({ fields, values = {} }) {
  const visible = (fields || []).filter((field) => values[field.id] !== undefined && values[field.id] !== null && values[field.id] !== '');
  if (!visible.length) return null;
  return (
    <dl className="custom-field-values">
      {visible.map((field) => (
        <div key={field.id}>
          <dt>{field.label}</dt>
          <dd>{Array.isArray(values[field.id]) ? values[field.id].join(', ') : typeof values[field.id] === 'boolean' ? values[field.id] ? 'Yes' : 'No' : String(values[field.id])}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CustomFieldRecordEditor({ tenantId, module, record, fields, recordType = '', onSaved }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function beginEdit() {
    setValues(Object.fromEntries(fields
      .filter((field) => field.active !== false)
      .map((field) => [field.id, fieldValue(field, record.customFields || {})])));
    setError('');
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await api.patch(
        `/tenants/${tenantId}/custom-fields/${module}/${record.id}/values${recordType ? `?recordType=${encodeURIComponent(recordType)}` : ''}`,
        { customFields: values }
      );
      onSaved(data.customFields);
      setEditing(false);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  if (!fields?.length) return null;
  return editing ? (
    <form className="custom-field-record-editor" onSubmit={save}>
      <CustomFieldInputs fields={fields} values={values} onChange={setValues} disabled={saving} />
      {error && <p className="setup-error" role="alert">{error}</p>}
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save custom fields'}</button>
      <button type="button" className="secondary-button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
    </form>
  ) : (
    <div className="custom-field-record">
      <CustomFieldValues fields={fields} values={record.customFields} />
      {fields.some((field) => field.active !== false) && (
        <button type="button" className="custom-field-edit-button" onClick={beginEdit}>
          {record.customFields && Object.keys(record.customFields).length ? 'Edit custom fields' : 'Add custom values'}
        </button>
      )}
    </div>
  );
}
