import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../auth/AuthContext';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

const emptyActivity = { type: 'note', summary: '', details: '' };

export default function Customers() {
  const { tenantId: routeTenantId } = useParams();
  const tenantId = routeTenantId || 'demo';
  const { isConfigured } = useAuth();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'customers');
  const [customers, setCustomers] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [customValues, setCustomValues] = useState({});
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerForm, setCustomerForm] = useState({ name: '', email: '', phone: '', status: 'active' });
  const [activities, setActivities] = useState([]);
  const [activityForm, setActivityForm] = useState(emptyActivity);
  const [activityLoading, setActivityLoading] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get(`/tenants/${tenantId}/customers`);
      setCustomers(response.data.customers);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setSelectedCustomerId('');
    setActivities([]);
    if (!isConfigured) {
      setError('Firebase and tenant configuration are required to load customer data.');
      return;
    }
    if (tenantId === 'demo') {
      setError('Select a business workspace to manage tenant customers.');
      return;
    }
    load();
  }, [tenantId, isConfigured]);

  async function createCustomer(event) {
    event.preventDefault();
    if (!isConfigured) {
      setError('Firebase and tenant configuration are required to create customer data.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/customers`, { ...form, customFields: customValues });
      setForm({ name: '', email: '', phone: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function loadActivities(customerId) {
    setActivityLoading(true);
    try {
      const response = await api.get(`/tenants/${tenantId}/customers/${customerId}/activities`);
      setActivities(response.data.activities);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setActivityLoading(false);
    }
  }

  function openCustomer(customer) {
    setSelectedCustomerId(customer.id);
    setCustomerForm({
      name: customer.name || '',
      email: customer.email || '',
      phone: customer.phone || '',
      status: customer.status || 'active'
    });
    setActivityForm(emptyActivity);
    loadActivities(customer.id);
  }

  async function updateCustomer(event) {
    event.preventDefault();
    try {
      const response = await api.patch(`/tenants/${tenantId}/customers/${selectedCustomerId}`, customerForm);
      setCustomers((current) => current.map((customer) => (
        customer.id === selectedCustomerId ? response.data.customer : customer
      )));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function addActivity(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/customers/${selectedCustomerId}/activities`, activityForm);
      setActivityForm(emptyActivity);
      setError('');
      await loadActivities(selectedCustomerId);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function displayDate(value) {
    const date = value?._seconds ? new Date(value._seconds * 1000) : new Date(value);
    return Number.isNaN(date.getTime()) ? 'Just now' : date.toLocaleString();
  }

  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId);

  return (
    <main className="module-page customer-page">
      <p className="eyebrow">Core module</p>
      <h1>{tenantId === 'demo' ? 'Customers' : `Customers · ${tenantId}`}</h1>
      {tenantId === 'demo' && (
        <div className="customer-workspace-callout">
          Open a tenant workspace before loading or creating customers.
        </div>
      )}
      <form className="customer-form" onSubmit={createCustomer}>
        <input required minLength="2" maxLength="120" placeholder="Customer name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <input type="email" maxLength="160" placeholder="Email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <input maxLength="40" placeholder="Phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button>Add customer</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading customers…</p>}
      <div className="customer-table">
        <div className="customer-head"><span>Name</span><span>Email</span><span>Phone</span><span>Status</span><span /></div>
        {customers.map((customer) => (
          <div className="customer-row" key={customer.id}>
            <strong>{customer.name}</strong>
            <span>{customer.email || '—'}</span>
            <span>{customer.phone || '—'}</span>
            <span className="stage">{customer.status}</span>
            <button type="button" className="customer-open-button" onClick={() => openCustomer(customer)}>
              {selectedCustomerId === customer.id ? 'Viewing' : 'Profile'}
            </button>
          </div>
        ))}
        {!loading && customers.length === 0 && (
          <div className="customer-empty">No customers found.</div>
        )}
      </div>

      {selectedCustomer && (
        <section className="customer-profile">
          <div className="customer-profile-heading">
            <div>
              <p className="eyebrow">Customer profile</p>
              <h2>{selectedCustomer.name}</h2>
            </div>
            <button type="button" className="customer-close-button" onClick={() => setSelectedCustomerId('')}>Close</button>
          </div>
          <form className="customer-profile-form" onSubmit={updateCustomer}>
            <label>Name<input required minLength="2" maxLength="120" value={customerForm.name} onChange={(event) => setCustomerForm({ ...customerForm, name: event.target.value })} /></label>
            <label>Email<input type="email" maxLength="160" value={customerForm.email} onChange={(event) => setCustomerForm({ ...customerForm, email: event.target.value })} /></label>
            <label>Phone<input maxLength="40" value={customerForm.phone} onChange={(event) => setCustomerForm({ ...customerForm, phone: event.target.value })} /></label>
            <label>Status<select value={customerForm.status} onChange={(event) => setCustomerForm({ ...customerForm, status: event.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
            <button>Save profile</button>
          </form>
          <CustomFieldRecordEditor
            tenantId={tenantId}
            module="customers"
            record={selectedCustomer}
            fields={customFields}
            onSaved={(values) => setCustomers((current) => current.map((customer) => (
              customer.id === selectedCustomer.id ? { ...customer, customFields: values } : customer
            )))}
          />

          <div className="customer-activity-layout">
            <form className="customer-activity-form" onSubmit={addActivity}>
              <h3>Log an interaction</h3>
              <select value={activityForm.type} onChange={(event) => setActivityForm({ ...activityForm, type: event.target.value })}>
                <option value="note">Note</option>
                <option value="call">Call</option>
                <option value="email">Email</option>
                <option value="meeting">Meeting</option>
              </select>
              <input required minLength="2" maxLength="160" placeholder="Summary" value={activityForm.summary} onChange={(event) => setActivityForm({ ...activityForm, summary: event.target.value })} />
              <textarea maxLength="2000" rows="3" placeholder="Details (optional)" value={activityForm.details} onChange={(event) => setActivityForm({ ...activityForm, details: event.target.value })} />
              <button>Save interaction</button>
            </form>
            <div className="customer-activity-list">
              <h3>Recent activity</h3>
              {activityLoading && <p className="customer-loading">Loading activity…</p>}
              {!activityLoading && activities.length === 0 && <p className="customer-empty">No interactions logged yet.</p>}
              {activities.map((activity) => (
                <article className="customer-activity-item" key={activity.id}>
                  <div className="customer-activity-meta"><span className="stage">{activity.type}</span><time>{displayDate(activity.createdAt)}</time></div>
                  <strong>{activity.summary}</strong>
                  {activity.details && <p>{activity.details}</p>}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
