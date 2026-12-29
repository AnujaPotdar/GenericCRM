import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

const statuses = ['open', 'in_progress', 'completed', 'cancelled'];

export default function Tasks() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'tasks');
  const [tasks, setTasks] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [deals, setDeals] = useState([]);
  const [form, setForm] = useState({
    title: '',
    description: '',
    dueDate: '',
    priority: 'normal',
    customerId: '',
    dealId: ''
  });
  const [customValues, setCustomValues] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [taskResponse, customerResponse, dealResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/tasks`),
        api.get(`/tenants/${tenantId}/customers`),
        api.get(`/tenants/${tenantId}/deals`)
      ]);
      setTasks(taskResponse.data.tasks);
      setCustomers(customerResponse.data.customers);
      setDeals(dealResponse.data.deals);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createTask(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.post(`/tenants/${tenantId}/tasks`, { ...form, customFields: customValues });
      setForm({ title: '', description: '', dueDate: '', priority: 'normal', customerId: '', dealId: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(taskId, status) {
    try {
      await api.patch(`/tenants/${tenantId}/tasks/${taskId}/status`, { status });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  const openCount = tasks.filter((task) => !['completed', 'cancelled'].includes(task.status)).length;

  return (
    <main className="module-page crm-page">
      <p className="eyebrow">CRM · Follow-ups</p>
      <h1>Tasks</h1>
      <p className="crm-intro">Create reminders linked to a customer or deal and track completion.</p>
      <section className="crm-summary task-summary">
        <div><span>Open tasks</span><strong>{openCount}</strong></div>
        <div><span>Completed</span><strong>{tasks.filter((task) => task.status === 'completed').length}</strong></div>
        <div><span>High priority</span><strong>{tasks.filter((task) => task.priority === 'high' && !['completed', 'cancelled'].includes(task.status)).length}</strong></div>
      </section>

      <form className="crm-form tasks-form" onSubmit={createTask}>
        <input required minLength="2" maxLength="160" placeholder="Task title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <input maxLength="2000" placeholder="Description (optional)" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        <input type="date" aria-label="Due date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
        <Select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
          <option value="low">Low priority</option>
          <option value="normal">Normal priority</option>
          <option value="high">High priority</option>
        </Select>
        <Select loading={loading} value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })}>
          <option value="">No linked customer</option>
          {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
        </Select>
        <Select loading={loading} value={form.dealId} onChange={(event) => setForm({ ...form, dealId: event.target.value })}>
          <option value="">No linked deal</option>
          {deals.map((deal) => <option value={deal.id} key={deal.id}>{deal.title}</option>)}
        </Select>
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button disabled={saving}>{saving ? 'Saving…' : 'Add task'}</button>
      </form>

      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading tasks…</p>}
      <div className="crm-table">
        <div className="task-head"><span>Task</span><span>Due date</span><span>Priority</span><span>Linked record</span><span>Status</span></div>
        {tasks.map((task) => (
          <div className="task-row" key={task.id}>
            <div><strong>{task.title}</strong>{task.description && <small>{task.description}</small>}</div>
            <span>{task.dueDate || 'No due date'}</span>
            <span className={`priority ${task.priority}`}>{task.priority}</span>
            <span>{task.dealTitle || task.customerName || '—'}</span>
            <Select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => updateStatus(task.id, event.target.value)}>
              {statuses.map((status) => <option value={status} key={status}>{status.replace('_', ' ')}</option>)}
            </Select>
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="tasks"
              record={task}
              fields={customFields}
              onSaved={(values) => setTasks((current) => current.map((item) => item.id === task.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && tasks.length === 0 && <div className="customer-empty">No tasks yet. Create a follow-up above.</div>}
      </div>
    </main>
  );
}
