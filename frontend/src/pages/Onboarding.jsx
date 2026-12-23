import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  completeOnboarding,
  getOnboarding,
  updateBranding,
  updateCategory,
  updateModule,
  updateProfile
} from '../services/tenantApi';
import { api } from '../services/api';
import ThemePalettePicker from '../components/ThemePalettePicker';
import { cacheWorkspaceBranding } from '../components/workspaceThemes';

const modules = [
  ['customers', 'Customers'],
  ['deals', 'Deals'],
  ['tasks', 'Tasks'],
  ['suppliers', 'Suppliers'],
  ['inventory', 'Inventory'],
  ['billing', 'Billing'],
  ['purchases', 'Purchases'],
  ['reports', 'Reports']
];

export default function Onboarding() {
  const { tenantId } = useParams();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [isExistingWorkspace, setIsExistingWorkspace] = useState(false);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState({ name: '', phone: '', email: '', address: '', timezone: 'UTC', currency: 'USD' });
  const [categoryId, setCategoryId] = useState('');
  const [branding, setBranding] = useState({ themeId: 'ember', primaryColor: '#ef4145', secondaryColor: '#a5a5a0', logoUrl: '' });
  const [enabledModules, setEnabledModules] = useState({
    customers: true,
    deals: false,
    tasks: true,
    inventory: true,
    billing: true
  });

  useEffect(() => {
    getOnboarding(tenantId)
      .then((data) => {
        setProfile((current) => ({ ...current, ...data.profile }));
        setCategoryId(data.categoryId || '');
        if (data.onboardingStatus === 'completed') {
          setIsExistingWorkspace(true);
          setStep(3);
        }
        setBranding((current) => ({ ...current, ...data.branding }));
        setEnabledModules((current) => ({
          ...current,
          ...Object.fromEntries((data.modules || []).map((module) => [module.id, Boolean(module.enabled)]))
        }));
      })
      .catch((cause) => setError(cause.response?.data?.error?.message || cause.message))
      .finally(() => setLoading(false));
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    api.get('/business-categories')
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

  async function saveAndContinue() {
    setError('');
    if (step === 1 && !categoryId) {
      setError('Choose a business category to continue.');
      return;
    }
    try {
      if (step === 0) await updateProfile(tenantId, profile);
      if (step === 1) await updateCategory(tenantId, categoryId);
      if (step === 2) {
        const result = await updateBranding(tenantId, branding);
        cacheWorkspaceBranding(tenantId, { ...branding, ...result.branding });
      }
      if (step === 3) {
        await Promise.all(modules.map(([id]) => updateModule(tenantId, id, { enabled: Boolean(enabledModules[id]) })));
        if (isExistingWorkspace) {
          navigate(`/tenants/${tenantId}/overview`);
          return;
        }
      }
      setStep((current) => current + 1);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function finish() {
    try {
      await updateCategory(tenantId, categoryId);
      await completeOnboarding(tenantId);
      navigate(`/tenants/${tenantId}/users?onboarding=complete`);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  if (loading) return <main className="setup-page">Loading business setup…</main>;

  return (
    <main className="setup-page" style={{ '--brand-primary': branding.primaryColor, '--brand-secondary': branding.secondaryColor }}>
      <section className="setup-card">
        {!isExistingWorkspace && <div className="setup-progress">{['Business', 'Category', 'Branding', 'Modules', 'Review'].map((label, index) => (
          <div className={index <= step ? 'step active' : 'step'} key={label}><i>{index + 1}</i><span>{label}</span></div>
        ))}</div>}

        {step === 0 && (
          <div className="setup-step">
            <h1>Set up your business</h1>
            <p>Enter the details used across invoices, reports and notifications.</p>
            <div className="form-grid">
              <label>Business name<input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} /></label>
              <label>Email<input type="email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} /></label>
              <label>Phone<input value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} /></label>
              <label>Currency<input value={profile.currency} onChange={(event) => setProfile({ ...profile, currency: event.target.value })} /></label>
              <label className="wide">Address<textarea value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} /></label>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="setup-step">
            <h1>Choose a business category</h1>
            <p>This provides sensible defaults and enables relevant extensions.</p>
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
            <h1>Customize your brand</h1>
            <p>Choose a color theme or customize your primary and secondary colors.</p>
            <ThemePalettePicker branding={branding} onChange={setBranding} />
            <div className="form-grid">
              <label>Primary color<input type="color" value={branding.primaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', primaryColor: event.target.value })} /></label>
              <label>Secondary color<input type="color" value={branding.secondaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', secondaryColor: event.target.value })} /></label>
              <label className="wide">Logo URL<input value={branding.logoUrl} onChange={(event) => setBranding({ ...branding, logoUrl: event.target.value })} /></label>
            </div>
            <div className="brand-preview" style={{ '--brand-primary': branding.primaryColor, '--brand-secondary': branding.secondaryColor }}>
              <span>{profile.name || 'Your Business'}</span>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="setup-step">
            <h1>{isExistingWorkspace ? 'Workspace settings' : 'Select modules'}</h1>
            <p>{isExistingWorkspace
              ? 'Update enabled modules for this workspace. Color theme changes are managed by the administrator.'
              : 'Enable the capabilities you want available in this business tenant.'}</p>
            <div className="module-list">
              {modules.map(([id, label]) => (
                <label key={id}><span>{label}</span><input type="checkbox" checked={Boolean(enabledModules[id])} onChange={(event) => setEnabledModules({ ...enabledModules, [id]: event.target.checked })} /></label>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="setup-step">
            <h1>Ready to launch</h1>
            <p>Review the configuration, then complete setup for this tenant.</p>
            <div className="review-list">
              <div><span>Business</span><strong>{profile.name}</strong></div>
              <div><span>Category</span><strong>{categories.find((category) => category.id === categoryId)?.label || 'Not selected'}</strong></div>
              <div><span>Enabled modules</span><strong>{modules.filter(([id]) => enabledModules[id]).map(([, label]) => label).join(', ')}</strong></div>
            </div>
          </div>
        )}

        {error && <p className="setup-error">{error}</p>}
        <div className="setup-actions">
          {isExistingWorkspace
            ? <button className="secondary-button" type="button" onClick={() => navigate(`/tenants/${tenantId}/overview`)}>Cancel</button>
            : step > 0 && <button className="secondary-button" onClick={() => setStep(step - 1)}>Back</button>}
          {isExistingWorkspace
            ? <button className="setup-primary" onClick={saveAndContinue}>Save settings</button>
            : step < 4
            ? <button className="setup-primary" onClick={saveAndContinue}>Continue</button>
            : <button className="setup-primary" onClick={finish}>Complete setup</button>}
        </div>
      </section>
    </main>
  );
}
