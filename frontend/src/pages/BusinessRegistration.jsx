import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import ThemePalettePicker from '../components/ThemePalettePicker';
import { api } from '../services/api';

const modules = [
  ['customers', 'Customers'],
  ['deals', 'Deals'],
  ['tasks', 'Tasks'],
  ['inventory', 'Inventory'],
  ['billing', 'Sales & Billing'],
  ['purchases', 'Purchases'],
  ['reports', 'Reports']
];

const currencies = [
  ['AED', 'UAE Dirham'],
  ['AUD', 'Australian Dollar'],
  ['BDT', 'Bangladeshi Taka'],
  ['BRL', 'Brazilian Real'],
  ['CAD', 'Canadian Dollar'],
  ['CHF', 'Swiss Franc'],
  ['CNY', 'Chinese Yuan'],
  ['DKK', 'Danish Krone'],
  ['EGP', 'Egyptian Pound'],
  ['EUR', 'Euro'],
  ['GBP', 'British Pound'],
  ['HKD', 'Hong Kong Dollar'],
  ['IDR', 'Indonesian Rupiah'],
  ['INR', 'Indian Rupee'],
  ['JPY', 'Japanese Yen'],
  ['KES', 'Kenyan Shilling'],
  ['KRW', 'South Korean Won'],
  ['KWD', 'Kuwaiti Dinar'],
  ['LKR', 'Sri Lankan Rupee'],
  ['MXN', 'Mexican Peso'],
  ['MYR', 'Malaysian Ringgit'],
  ['NGN', 'Nigerian Naira'],
  ['NOK', 'Norwegian Krone'],
  ['NPR', 'Nepalese Rupee'],
  ['NZD', 'New Zealand Dollar'],
  ['PHP', 'Philippine Peso'],
  ['PKR', 'Pakistani Rupee'],
  ['PLN', 'Polish Zloty'],
  ['QAR', 'Qatari Riyal'],
  ['RUB', 'Russian Ruble'],
  ['SAR', 'Saudi Riyal'],
  ['SEK', 'Swedish Krona'],
  ['SGD', 'Singapore Dollar'],
  ['THB', 'Thai Baht'],
  ['TRY', 'Turkish Lira'],
  ['TWD', 'New Taiwan Dollar'],
  ['USD', 'US Dollar'],
  ['VND', 'Vietnamese Dong'],
  ['ZAR', 'South African Rand']
];

export default function BusinessRegistration() {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [form, setForm] = useState({
    name: '',
    workspaceId: '',
    ownerName: '',
    email: user?.email || '',
    password: '',
    phone: '',
    address: '',
    currency: 'USD',
  });
  const [categoryId, setCategoryId] = useState('');
  const [enabledModules, setEnabledModules] = useState({
    customers: true,
    deals: false,
    tasks: true,
    inventory: true,
    billing: true,
    purchases: false,
    reports: true
  });
  const [branding, setBranding] = useState({
    themeId: 'ember',
    primaryColor: '#ef4145',
    secondaryColor: '#a5a5a0',
    logoUrl: ''
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api.get('/business-categories', { skipAuth: true })
      .then(({ data }) => {
        if (active) setCategories(data.categories || []);
      })
      .catch((cause) => {
        if (active) setError(cause.response?.data?.error?.message || 'Could not load business categories.');
      })
      .finally(() => {
        if (active) setCategoriesLoading(false);
      });
    return () => { active = false; };
  }, []);

  function continueSetup() {
    setError('');
    if (step === 0) {
      if (form.name.trim().length < 2 || form.name.trim().length > 120) {
        setError('Business name must contain 2-120 characters.');
        return;
      }
      if (!/^[a-z0-9][a-z0-9-]{2,127}$/.test(form.workspaceId.trim().toLowerCase())) {
        setError('Workspace ID must be 3-128 lowercase letters, numbers, or hyphens, and start with a letter or number.');
        return;
      }
      if (form.ownerName.trim().length < 2) {
        setError('Owner name must contain at least 2 characters.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        setError('Enter a valid owner email address.');
        return;
      }
      if (form.password.length < 8 || form.password.length > 128) {
        setError('Password must contain 8-128 characters.');
        return;
      }
    }
    if (step === 1 && !categoryId) {
      setError('Choose a business category to continue.');
      return;
    }
    if (step === 2 && modules.some(([moduleId]) => enabledModules[moduleId] && (
      moduleId === 'billing' && (!enabledModules.customers || !enabledModules.inventory)
      || moduleId === 'purchases' && !enabledModules.inventory
    ))) {
      setError('Billing requires Customers and Inventory. Purchases requires Inventory.');
      return;
    }
    setStep((current) => current + 1);
  }

  async function submitRegistration() {
    setError('');
    setSubmitting(true);
    const registration = {
      businessName: form.name.trim(),
      workspaceId: form.workspaceId.trim().toLowerCase(),
      ownerName: form.ownerName.trim(),
      email: form.email.trim().toLowerCase(),
      password: form.password,
      phone: form.phone.trim(),
      address: form.address.trim(),
      currency: form.currency.trim().toUpperCase(),
      categoryId,
      moduleIds: modules.filter(([moduleId]) => enabledModules[moduleId]).map(([moduleId]) => moduleId),
      branding
    };
    try {
      let response;
      try {
        response = await api.post('/business-registration-requests', registration, { skipAuth: true });
      } catch (cause) {
        if (cause.response?.data?.error?.code !== 'EMAIL_ALREADY_REGISTERED') throw cause;
        try {
          await login(registration.email, registration.password);
          response = await api.post('/business-registration-requests', registration);
        } catch (loginCause) {
          if (loginCause.response) throw loginCause;
          if (loginCause.code === 'auth/user-disabled') {
            throw new Error('This account is disabled or awaiting approval. Contact the administrator for help.');
          }
          if (loginCause.code === 'auth/invalid-credential' || loginCause.code === 'auth/wrong-password') {
            throw new Error('This email already has an account. Enter its current password to confirm ownership, or reset the password first.');
          }
          throw new Error(`Could not verify the existing account: ${loginCause.message}`);
        }
      }
      await logout();
      navigate('/login', {
        replace: true,
        state: {
          notice: `Your registration for ${registration.businessName} was submitted and is awaiting administrator approval. You can sign in once it is approved.`
        }
      });
    } catch (cause) {
      const details = cause.response?.data?.error?.details;
      const dependencyMessage = Array.isArray(details)
        ? ` Required modules: ${details.map(({ moduleId, dependency }) => `${moduleId} needs ${dependency}`).join('; ')}.`
        : '';
      const message = cause.response?.data?.error?.message
        || (cause.isAxiosError && !cause.response
          ? 'Could not reach the registration API. Check that the backend is running and VITE_API_URL points to it.'
          : cause.message)
        || 'Could not submit the business registration.';
      setError(`${message}${dependencyMessage}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="setup-page" style={{ '--brand-primary': branding.primaryColor, '--brand-secondary': branding.secondaryColor }}>
      <section className="setup-card">
        <p className="eyebrow">GenericCRM</p>
        <h1 className="setup-title">Register your business</h1>
        <div className="setup-progress">
          {['Business & owner', 'Category', 'Modules', 'Branding', 'Review'].map((label, index) => (
            <div className={index <= step ? 'step active' : 'step'} key={label}>
              <i>{index + 1}</i><span>{label}</span>
            </div>
          ))}
        </div>

        {step === 0 && (
          <div className="setup-step">
            <h2>Tell us about your business and its owner</h2>
            <p>The new business workspace cannot be accessed until an administrator approves this request.</p>
            <div className="form-grid">
              <label>Business name<input required maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label>Requested workspace ID<input required pattern="[a-z0-9][a-z0-9\-]{2,127}" value={form.workspaceId} onChange={(event) => setForm({ ...form, workspaceId: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></label>
              <label>Owner name<input required minLength="2" maxLength="120" value={form.ownerName} onChange={(event) => setForm({ ...form, ownerName: event.target.value })} /></label>
              <label>Owner email<input required type="email" maxLength="160" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
              <label>Password<input required type="password" autoComplete="current-password" minLength="8" maxLength="128" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><small>If this email already has an account, enter its current password to confirm ownership.</small></label>
              <label>Phone<input maxLength="40" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
              <label>Currency
                <Select required value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value })}>
                  {currencies.map(([code, name]) => <option value={code} key={code}>{code} — {name}</option>)}
                </Select>
              </label>
              <label className="wide">Business address<textarea maxLength="300" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="setup-step">
            <h2>Choose a business category</h2>
            <p>Set defaults and enable workflows relevant to your industry.</p>
            {categoriesLoading && <p>Loading business categories…</p>}
            {!categoriesLoading && categories.length === 0 && <p>No business categories are currently available.</p>}
            <div className="category-grid">
              {categories.map((category) => (
                <button
                  type="button"
                  className={categoryId === category.id ? 'category-card selected' : 'category-card'}
                  onClick={() => setCategoryId(category.id)}
                  key={category.id}
                  disabled={categoriesLoading}
                >
                  {category.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="setup-step">
            <h2>Select your modules</h2>
            <p>Choose the capabilities to make available in this workspace.</p>
            <div className="module-list">
              {modules.map(([id, label]) => (
                <label key={id}>
                  <span>{label}</span>
                  <input type="checkbox" checked={Boolean(enabledModules[id])} onChange={(event) => setEnabledModules({ ...enabledModules, [id]: event.target.checked })} />
                </label>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="setup-step">
            <h2>Customize your brand</h2>
            <p>Choose a color theme or customize your primary and secondary colors.</p>
            <ThemePalettePicker branding={branding} onChange={setBranding} />
            <div className="form-grid">
              <label>Primary color<input type="color" value={branding.primaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', primaryColor: event.target.value })} /></label>
              <label>Secondary color<input type="color" value={branding.secondaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', secondaryColor: event.target.value })} /></label>
              <label className="wide">Logo URL<input type="url" value={branding.logoUrl} onChange={(event) => setBranding({ ...branding, logoUrl: event.target.value })} /></label>
            </div>
            <div className="brand-preview" style={{ '--brand-primary': branding.primaryColor, '--brand-secondary': branding.secondaryColor }}>
              <span>{form.name || 'Your Business'}</span>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="setup-step">
            <h2>Review your registration</h2>
            <p>Your business workspace is created only after administrator approval.</p>
            <div className="review-list">
              <div><span>Business</span><strong>{form.name || 'Not set'}</strong></div>
              <div><span>Requested workspace ID</span><strong>{form.workspaceId || 'Not set'}</strong></div>
              <div><span>Owner</span><strong>{form.ownerName || 'Not set'}</strong></div>
              <div><span>Owner email</span><strong>{form.email || 'Not set'}</strong></div>
              <div><span>Password</span><strong>Provided (hidden)</strong></div>
              <div><span>Phone</span><strong>{form.phone || 'Not provided'}</strong></div>
              <div><span>Address</span><strong>{form.address || 'Not provided'}</strong></div>
              <div><span>Currency</span><strong>{form.currency}</strong></div>
              <div><span>Category</span><strong>{categories.find((category) => category.id === categoryId)?.label || 'Not selected'}</strong></div>
              <div><span>Modules</span><strong>{modules.filter(([id]) => enabledModules[id]).map(([, label]) => label).join(', ') || 'None selected'}</strong></div>
              <div><span>Theme</span><strong>{branding.themeId}</strong></div>
              <div><span>Primary color</span><strong>{branding.primaryColor}</strong></div>
              <div><span>Secondary color</span><strong>{branding.secondaryColor}</strong></div>
              <div><span>Logo URL</span><strong>{branding.logoUrl || 'Not provided'}</strong></div>
            </div>
          </div>
        )}

        {error && <p className="setup-error" role="alert">{error}</p>}
        <div className="setup-actions">
          {step > 0 && <button className="secondary-button" type="button" disabled={submitting} onClick={() => setStep((current) => current - 1)}>Back</button>}
          {step < 4
            ? <button className="setup-primary" type="button" onClick={continueSetup}>Continue</button>
            : <button className="setup-primary" type="button" disabled={submitting} onClick={submitRegistration}>{submitting ? 'Submitting registration…' : 'Register business'}</button>}
        </div>
      </section>
    </main>
  );
}
