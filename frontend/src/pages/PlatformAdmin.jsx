import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../auth/AuthContext';
import ThemePalettePicker from '../components/ThemePalettePicker';
import { getWorkspaceTheme, getWorkspaceThemeStyle } from '../components/workspaceThemes';

const moduleOptions = [
  ['customers', 'Customers'],
  ['deals', 'Deals'],
  ['tasks', 'Tasks'],
  ['suppliers', 'Suppliers'],
  ['inventory', 'Inventory'],
  ['billing', 'Sales & Billing'],
  ['purchases', 'Purchases'],
  ['accounts', 'Accounts'],
  ['reports', 'Reports'],
  ['jewellery', 'Jewellery workflows'],
  ['clothing', 'Clothing workflows'],
  ['hotel', 'Hotel workflows'],
  ['restaurant', 'Restaurant workflows'],
  ['grocery', 'Grocery workflows'],
  ['electronics', 'Electronics workflows']
];
const industryModuleIds = new Set(['jewellery', 'clothing', 'hotel', 'restaurant', 'grocery', 'electronics']);

const initialForm = {
  name: '',
  tenantId: '',
  ownerEmail: '',
  categoryId: 'general',
  planId: 'starter',
  phone: '',
  address: '',
  currency: 'USD'
};

const defaultWorkspaceTheme = getWorkspaceTheme('ember');
const initialBranding = {
  themeId: defaultWorkspaceTheme.id,
  primaryColor: defaultWorkspaceTheme.primaryColor,
  secondaryColor: defaultWorkspaceTheme.secondaryColor,
  logoUrl: ''
};

const adminThemes = [
  { id: 'indigo', label: 'Warm Ink', color: '#f5c3e6', border: '#141416' },
  { id: 'emerald', label: 'Emerald', color: '#0f766e', border: '#0f2925' },
  { id: 'rose', label: 'Rose', color: '#be123c', border: '#4c1125' },
  { id: 'ocean', label: 'Ocean', color: '#1d4ed8', border: '#102c57' },
  { id: 'slate', label: 'Slate Dark', color: '#1e293b', border: '#94a3b8' },
];

const sectionHeadings = {
  workspaces: { title: 'Platform overview', description: 'Manage client workspaces, owners, and subscription status.' },
  requests: { title: 'Business registration requests', description: 'Review submitted business details and approve or reject pending requests.' },
  provision: { title: 'Create a workspace', description: 'Configure a client workspace and send its owner an invitation.' },
  plans: { title: 'Subscription plans', description: 'Review the plans available to client workspaces.' },
  categories: { title: 'Business categories', description: 'Manage categories available during business registration.' }
};

export default function PlatformAdmin() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState('workspaces');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('nexus_theme') || 'indigo');
  const [tenants, setTenants] = useState([]);
  const [categories, setCategories] = useState([]);
  const [registrationRequests, setRegistrationRequests] = useState([]);
  const [registrationStats, setRegistrationStats] = useState({
    totalBusinesses: 0,
    pendingRequests: 0,
    approvedBusinesses: 0,
    rejectedRequests: 0
  });
  const [plans, setPlans] = useState([]);
  const [categoryName, setCategoryName] = useState('');
  const [form, setForm] = useState(initialForm);
  const [selectedModules, setSelectedModules] = useState(['customers', 'tasks', 'inventory', 'billing', 'reports']);
  const [branding, setBranding] = useState(initialBranding);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [invitation, setInvitation] = useState(null);
  const [copied, setCopied] = useState(false);
  const [success, setSuccess] = useState('');
  const [processingRequestId, setProcessingRequestId] = useState('');
  const [deletingTenantId, setDeletingTenantId] = useState('');
  const [deletingTenantName, setDeletingTenantName] = useState('');
  const [expandedRequestId, setExpandedRequestId] = useState('');
  const [rejectionReasons, setRejectionReasons] = useState({});

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('nexus_theme', theme);
  }, [theme]);

  async function load() {
    setError('');
    try {
      const [tenantsResponse, plansResponse, requestsResponse, categoriesResponse] = await Promise.all([
        api.get('/platform/tenants'),
        api.get('/platform/subscriptions'),
        api.get('/platform/registration-requests'),
        api.get('/business-categories')
      ]);
      const requests = requestsResponse.data.requests || [];
      const requestByTenantId = new Map(
        requests.filter((request) => request.tenantId).map((request) => [request.tenantId, request])
      );
      setTenants((tenantsResponse.data.tenants || []).map((tenant) => ({
        ...tenant,
        ownerName: tenant.ownerName || requestByTenantId.get(tenant.id)?.ownerName || ''
      })));
      setPlans(plansResponse.data.plans || []);
      setCategories(categoriesResponse.data.categories || []);
      setRegistrationRequests(requests);
      setRegistrationStats(requestsResponse.data.stats || registrationStats);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function toggleModule(moduleId) {
    setSelectedModules((current) => current.includes(moduleId)
      ? current.filter((id) => id !== moduleId)
      : [...current, moduleId]);
  }

  function changeBusinessCategory(categoryId) {
    setForm((current) => ({ ...current, categoryId }));
    setSelectedModules((current) => current.filter((moduleId) => (
      !industryModuleIds.has(moduleId) || moduleId === categoryId
    )));
  }

  const visibleModuleOptions = moduleOptions.filter(([moduleId]) => (
    !industryModuleIds.has(moduleId) || moduleId === form.categoryId
  ));

  async function provisionWorkspace(event) {
    event.preventDefault();
    setError('');
    setInvitation(null);
    setCopied(false);
    setSubmitting(true);
    try {
      const { data } = await api.post('/platform/tenants', {
        tenantId: form.tenantId.trim().toLowerCase(),
        name: form.name.trim(),
        ownerEmail: form.ownerEmail.trim().toLowerCase(),
        categoryId: form.categoryId,
        planId: form.planId,
        moduleIds: selectedModules,
        profile: {
          phone: form.phone,
          address: form.address,
          currency: form.currency
        },
        branding
      });
      setInvitation(data.invitation);
      setForm(initialForm);
      setSelectedModules(['customers', 'tasks', 'inventory', 'billing', 'reports']);
      setBranding(initialBranding);
      await load();
    } catch (cause) {
      const details = cause.response?.data?.error?.details;
      const dependencyMessage = Array.isArray(details)
        ? ` Required modules: ${details.map(({ moduleId, dependency }) => `${moduleId} needs ${dependency}`).join('; ')}.`
        : '';
      setError(`${cause.response?.data?.error?.message || cause.message}${dependencyMessage}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function addBusinessCategory(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const { data } = await api.post('/platform/business-categories', { label: categoryName.trim() });
      setCategoryName('');
      await load();
      setSuccess(`Added “${data.category.label}”. It is now available in business registration.`);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitation.acceptUrl);
      setCopied(true);
    } catch (cause) {
      setError(`Could not copy the invitation link: ${cause.message}`);
    }
  }

  async function updateStatus(tenantId, status) {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/platform/tenants/${encodeURIComponent(tenantId)}/status`, { status });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function deleteTenant(tenant) {
    const ownerLabel = tenant.ownerName || tenant.ownerEmail || 'unassigned owner';
    const businessLabel = tenant.name || tenant.id;
    const confirmed = window.confirm(
      `Permanently delete "${businessLabel}" owned by ${ownerLabel}? This removes the workspace, its data, memberships, and invitations. This cannot be undone.`
    );
    if (!confirmed) return;

    setError('');
    setSuccess('');
    setDeletingTenantId(tenant.id);
    setDeletingTenantName(businessLabel);
    try {
      const { data } = await api.delete(`/platform/tenants/${encodeURIComponent(tenant.id)}`);
      setSuccess(data.message || `Deleted ${businessLabel}.`);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message || 'Could not delete the business workspace.');
    } finally {
      setDeletingTenantId('');
      setDeletingTenantName('');
    }
  }

  async function decideRegistration(request, decision) {
    setError('');
    setSuccess('');
    const reason = rejectionReasons[request.id]?.trim() || '';
    if (decision === 'reject' && (reason.length < 3 || reason.length > 500)) {
      setError('Enter a rejection reason between 3 and 500 characters.');
      return;
    }

    setProcessingRequestId(request.id);
    try {
      const { data } = await api.patch(
        `/platform/registration-requests/${encodeURIComponent(request.id)}/${decision}`,
        decision === 'reject' ? { reason } : {}
      );
      setSuccess(data.status === 'approved'
        ? `Business approved. Workspace ${data.tenantId} is ready for its owner.`
        : 'Business registration rejected. The reason has been saved.');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message || 'Could not update the registration request.');
    } finally {
      setProcessingRequestId('');
    }
  }

  const adminLabel = user?.displayName || user?.email?.split('@')[0] || 'Platform Admin';
  const activeSectionHeading = sectionHeadings[section] || sectionHeadings.workspaces;

  const navItems = [
    ['workspaces', 'fa-solid fa-building', 'Workspaces'],
    ['requests', 'fa-solid fa-inbox', 'Registration Requests'],
    ['provision', 'fa-solid fa-circle-plus', 'Provision New'],
    ['plans', 'fa-solid fa-layer-group', 'Plans'],
    ['categories', 'fa-solid fa-tags', 'Business Categories'],
  ];

  return (
    <div className={`app-window ix-admin-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      {mobileOpen && (
        <button type="button" className="sidebar-backdrop" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
      )}
      <aside className={`sidebar intelly-sidebar${sidebarCollapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`} aria-label="Admin navigation">
        <button
          type="button"
          className="sidebar-collapse-pip"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed((v) => !v)}
        >
          <i className="fa-solid fa-chevron-left" aria-hidden="true" />
        </button>

        <div className="sidebar-brand">
          <div className="brand-mark">
            <svg className="brand-fallback-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <rect x="4" y="4" width="12" height="12" rx="4" fill="#141416" />
              <rect x="20" y="4" width="12" height="12" rx="4" fill="#f3b8e4" />
              <rect x="4" y="20" width="12" height="12" rx="4" fill="#c5daf8" />
              <rect x="20" y="20" width="12" height="12" rx="4" fill="#141416" />
            </svg>
          </div>
          <div className="brand-copy">
            <span className="brand-text">GenericCRM</span>
            <small className="brand-subtext">Admin Console</small>
          </div>
        </div>

        <nav className="side-nav" aria-label="Platform admin sections">
          <div className="nav-group">
            <div className="nav-section-label">Platform</div>
            {navItems.map(([id, icon, label]) => (
              <button
                key={id}
                type="button"
                className={section === id ? 'side-button active' : 'side-button'}
                onClick={() => { setSection(id); setMobileOpen(false); }}
                title={label}
              >
                <span className="side-icon-wrap"><i className={icon} aria-hidden="true" /></span>
                <span className="nav-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user-chip">
            <div className="sidebar-user-avatar">{adminLabel.slice(0, 2).toUpperCase()}</div>
            <div className="sidebar-user-meta">
              <strong>{adminLabel}</strong>
              <small>Platform Admin</small>
            </div>
          </div>
          <button
            type="button"
            className="side-button logout"
            onClick={async () => { await logout(); navigate('/login'); }}
          >
            <span className="side-icon-wrap"><i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true" /></span>
            <span className="nav-label">Log out</span>
          </button>
        </div>
      </aside>

      <div className="main-panel">
        <header className="topbar intelly-topbar">
          <div className="topbar-left">
            <button type="button" className="mobile-menu-btn" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
              <i className="fa-solid fa-bars" aria-hidden="true" />
            </button>
            <div>
              <p className="eyebrow">Platform administration</p>
              <h1 className="ix-admin-title">{activeSectionHeading.title}</h1>
              <p className="ix-admin-description">{activeSectionHeading.description}</p>
            </div>
          </div>

          <div className="top-actions">
            <div className="theme-dropdown-wrap">
              <button
                type="button"
                className="ink-circle"
                aria-label="Admin theme switcher"
                title="Change platform theme"
                onClick={() => setThemeOpen((o) => !o)}
              >
                <i className="fa-solid fa-palette" aria-hidden="true" />
              </button>
              {themeOpen && (
                <div className="top-popover theme-popover" role="menu">
                  <strong className="theme-popover-title">Admin Theme</strong>
                  <div className="intelly-swatch-grid">
                    {adminThemes.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={theme === t.id ? 'intelly-swatch active' : 'intelly-swatch'}
                        style={{ background: t.color, boxShadow: `inset 0 0 0 3px ${t.border}` }}
                        title={t.label}
                        onClick={() => { setTheme(t.id); setThemeOpen(false); }}
                      />
                    ))}
                  </div>
                  <small className="theme-popover-hint">{adminThemes.find((t) => t.id === theme)?.label}</small>
                </div>
              )}
            </div>
            <button type="button" className="pill-action-ink" onClick={() => setSection('provision')}>
              <i className="fa-solid fa-plus" aria-hidden="true" /> Provision workspace
            </button>
          </div>
        </header>

        <main className="dashboard intelly-dashboard">
          {error && (
            <div className="ix-alert danger" role="alert">
              <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="ix-alert success" role="status">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
              <span>{success}</span>
            </div>
          )}
          {deletingTenantId && (
            <div className="ix-alert warning" role="status" aria-live="polite">
              <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
              <div>
                <strong>Deleting {deletingTenantName}…</strong>
                <p>Removing its workspace data, memberships, and invitations. Larger workspaces can take longer. Please keep this page open and don’t start another deletion.</p>
              </div>
            </div>
          )}

          <section className="ix-admin-kpis" aria-label="Platform statistics">
            <article className="intelly-pastel-card p1">
              <div className="intelly-pastel-label"><i className="fa-solid fa-building" aria-hidden="true" /> Registered businesses</div>
              <div className="intelly-pastel-row">
                <div><strong>{registrationStats.totalBusinesses}</strong><small>Provisioned client tenants</small></div>
                <span className="intelly-delta-chip">All</span>
              </div>
            </article>
            <article className="intelly-pastel-card p2">
              <div className="intelly-pastel-label"><i className="fa-solid fa-hourglass-half" aria-hidden="true" /> Pending requests</div>
              <div className="intelly-pastel-row">
                <div><strong>{registrationStats.pendingRequests}</strong><small>Awaiting review</small></div>
                <span className="intelly-delta-chip">Pending</span>
              </div>
            </article>
            <article className="intelly-pastel-card p3">
              <div className="intelly-pastel-label"><i className="fa-solid fa-circle-check" aria-hidden="true" /> Approved businesses</div>
              <div className="intelly-pastel-row">
                <div><strong>{registrationStats.approvedBusinesses}</strong><small>Approved by admin</small></div>
                <span className="intelly-delta-chip">Approved</span>
              </div>
            </article>
            <article className="intelly-pastel-card p4">
              <div className="intelly-pastel-label"><i className="fa-solid fa-circle-xmark" aria-hidden="true" /> Rejected requests</div>
              <div className="intelly-pastel-row">
                <div><strong>{registrationStats.rejectedRequests}</strong><small>Declined by admin</small></div>
                <span className="intelly-delta-chip">Rejected</span>
              </div>
            </article>
          </section>

          {section === 'requests' && (
            <section className="intelly-card registration-requests-card">
              <div className="intelly-card-head">
                <div>
                  <h2>Business registration requests</h2>
                  <p>Expand a request to review all submitted business information before deciding.</p>
                </div>
                <button type="button" className="pill-action-soft" onClick={load} disabled={loading}>
                  <i className="fa-solid fa-rotate" aria-hidden="true" /> Refresh
                </button>
              </div>
              {loading && <p className="admin-empty">Loading registration requests…</p>}
              {!loading && registrationRequests.length === 0 && (
                <p className="admin-empty">There are no business registration requests yet.</p>
              )}
              <div className="registration-request-list">
                {registrationRequests.map((request) => {
                  const expanded = expandedRequestId === request.id;
                  const categoryLabel = categories.find((category) => category.id === request.categoryId)?.label || request.categoryId;
                  const moduleLabels = (request.moduleIds || []).map((id) => moduleOptions.find(([moduleId]) => moduleId === id)?.[1] || id);
                  const submitted = request.submittedAt
                    ? new Date(request.submittedAt).toLocaleString()
                    : 'Date unavailable';
                  const statusClass = request.status === 'approved' ? 'active' : request.status === 'rejected' ? 'suspended' : 'pending';
                  const activationRetryRequired = request.status === 'approved' && request.activationStatus !== 'active';
                  const statusLabel = activationRetryRequired ? 'Approved · activation pending' : request.status;
                  return (
                    <article className="registration-request" key={request.id}>
                      <div className="registration-request-head">
                        <div>
                          <strong>{request.businessName}</strong>
                          <span>{request.ownerName} · {request.email}</span>
                          <small>Submitted {submitted}</small>
                        </div>
                        <span className={`ix-pill ${statusClass}`}>{statusLabel}</span>
                        <button
                          type="button"
                          className="pill-action-soft"
                          aria-expanded={expanded}
                          onClick={() => setExpandedRequestId(expanded ? '' : request.id)}
                        >
                          {expanded ? 'Hide details' : 'View details'}
                        </button>
                      </div>
                      {expanded && (
                        <div className="registration-request-details">
                          <dl>
                            <div><dt>Business name</dt><dd>{request.businessName}</dd></div>
                            <div><dt>Requested workspace ID</dt><dd>{request.requestedWorkspaceId}</dd></div>
                            <div><dt>Owner</dt><dd>{request.ownerName}</dd></div>
                            <div><dt>Email</dt><dd>{request.email}</dd></div>
                            <div><dt>Phone</dt><dd>{request.phone || 'Not provided'}</dd></div>
                            <div><dt>Address</dt><dd>{request.address || 'Not provided'}</dd></div>
                            <div><dt>Category</dt><dd>{categoryLabel}</dd></div>
                            <div><dt>Currency</dt><dd>{request.currency}</dd></div>
                            <div><dt>Requested modules</dt><dd>{moduleLabels.join(', ') || 'Dashboard only'}</dd></div>
                            <div><dt>Theme</dt><dd>{request.branding?.themeId || 'Not provided'}</dd></div>
                            <div><dt>Primary color</dt><dd>{request.branding?.primaryColor || 'Not provided'}</dd></div>
                            <div><dt>Secondary color</dt><dd>{request.branding?.secondaryColor || 'Not provided'}</dd></div>
                            <div><dt>Logo URL</dt><dd>{request.branding?.logoUrl || 'Not provided'}</dd></div>
                            {request.tenantId && <div><dt>Workspace ID</dt><dd>{request.tenantId}</dd></div>}
                          </dl>
                          <p className="registration-password-note">
                            The submitted password is held only by Firebase Authentication and is never stored in this request.
                          </p>
                          {request.status === 'rejected' && (
                            <p className="registration-rejection-reason"><strong>Rejection reason:</strong> {request.rejectionReason}</p>
                          )}
                          {request.status === 'pending' && (
                            <div className="registration-request-actions">
                              <label>
                                Rejection reason
                                <textarea
                                  maxLength="500"
                                  value={rejectionReasons[request.id] || ''}
                                  onChange={(event) => setRejectionReasons({
                                    ...rejectionReasons,
                                    [request.id]: event.target.value
                                  })}
                                  placeholder="Required when rejecting a request"
                                />
                              </label>
                              <div>
                                <button
                                  type="button"
                                  className="pill-action-ink"
                                  disabled={processingRequestId === request.id}
                                  onClick={() => decideRegistration(request, 'approve')}
                                >
                                  {processingRequestId === request.id ? 'Processing…' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="pill-action-soft"
                                  disabled={processingRequestId === request.id}
                                  onClick={() => decideRegistration(request, 'reject')}
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          )}
                          {activationRetryRequired && (
                            <div className="registration-request-actions">
                              <p className="registration-rejection-reason">
                                Workspace approval succeeded, but Firebase account activation did not finish. Retry to enable owner login.
                              </p>
                              <button
                                type="button"
                                className="pill-action-ink"
                                disabled={processingRequestId === request.id}
                                onClick={() => decideRegistration(request, 'approve')}
                              >
                                {processingRequestId === request.id ? 'Processing…' : 'Retry account activation'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {section === 'provision' && (
            <section className="intelly-card">
              <div className="intelly-card-head">
                <div>
                  <h2>Provision a client workspace</h2>
                  <p>Configure business details, modules, and white-label branding. Share the generated invitation link with the owner.</p>
                </div>
                <button type="button" className="pill-action-soft" onClick={() => setSection('workspaces')}>
                  <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Back to list
                </button>
              </div>
              <form className="platform-provision-form" onSubmit={provisionWorkspace}>
                <label>Business name<input required minLength="2" maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                <label>Workspace ID<input required pattern="[a-z0-9][a-z0-9\-]{2,127}" placeholder="e.g. sharma-jewellery" value={form.tenantId} onChange={(event) => setForm({ ...form, tenantId: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></label>
                <label>Client owner email<input required type="email" value={form.ownerEmail} onChange={(event) => setForm({ ...form, ownerEmail: event.target.value })} /></label>
                <label>Business category
                  <Select loading={loading} value={form.categoryId} onChange={(event) => changeBusinessCategory(event.target.value)}>
                    {categories.map((category) => <option value={category.id} key={category.id}>{category.label}</option>)}
                  </Select>
                </label>
                <label>Plan
                  <Select loading={loading} value={form.planId} onChange={(event) => setForm({ ...form, planId: event.target.value })}>
                    {plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name}</option>)}
                  </Select>
                </label>
                <label>Currency<input required maxLength="12" value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /></label>
                <label>Phone<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
                <label>Address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>

                <fieldset className="platform-module-picker">
                  <legend>Client modules</legend>
                  <p>Dashboard is included automatically. Billing requires Customers and Inventory; Purchases requires Inventory; Accounts requires Billing and Purchases.</p>
                  <div className="module-list">
                    {visibleModuleOptions.map(([id, label]) => (
                      <label key={id}>
                        <span>{label}</span>
                        <input type="checkbox" checked={selectedModules.includes(id)} onChange={() => toggleModule(id)} />
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="platform-brand-picker">
                  <legend>Workspace colors and branding</legend>
                  <ThemePalettePicker branding={branding} onChange={setBranding} />
                  <div className="form-grid">
                    <label>Primary color<input type="color" value={branding.primaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', primaryColor: event.target.value })} /></label>
                    <label>Secondary color<input type="color" value={branding.secondaryColor} onChange={(event) => setBranding({ ...branding, themeId: 'custom', secondaryColor: event.target.value })} /></label>
                    <label className="wide">Logo URL<input type="url" value={branding.logoUrl} onChange={(event) => setBranding({ ...branding, logoUrl: event.target.value })} /></label>
                  </div>
                  <div className="brand-preview platform-brand-preview" role="img" aria-label="Workspace theme preview" style={getWorkspaceThemeStyle(branding.themeId, branding)}>
                    <div className="platform-preview-sidebar"><i /></div>
                    <div className="platform-preview-main">
                      <strong>{form.name || 'Business workspace preview'}</strong>
                      <div className="platform-preview-kpis"><i /><i /><i /><i /></div>
                      <div className="platform-preview-chart"><i /><i /><i /><i /><i /><i /><i /></div>
                    </div>
                  </div>
                </fieldset>

                <button className="ix-btn ix-btn-ink" type="submit" disabled={submitting} style={{ width: 'fit-content' }}>
                  <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                  {submitting ? 'Provisioning…' : 'Create workspace & invitation'}
                </button>
              </form>

              {invitation && (
                <div className="platform-invitation-result" role="status">
                  <strong>Workspace configured. Share this link with {invitation.email}.</strong>
                  <p>It expires {new Date(invitation.expiresAt).toLocaleString()}.</p>
                  <div>
                    <input aria-label="Client workspace invitation link" readOnly value={invitation.acceptUrl} onFocus={(event) => event.target.select()} />
                    <button type="button" onClick={copyInvitation}>{copied ? 'Copied' : 'Copy invitation link'}</button>
                  </div>
                </div>
              )}
            </section>
          )}

          {section === 'plans' && (
            <section className="ix-admin-kpis" aria-label="Subscription plans">
              {plans.map((plan, idx) => (
                <article className="intelly-card" key={plan.id}>
                  <div className={`ix-cap-icon p${(idx % 3) + 1}`} style={{ marginBottom: 14 }}>
                    <i className="fa-solid fa-layer-group" aria-hidden="true" />
                  </div>
                  <h2 style={{ fontSize: 20, margin: '0 0 6px' }}>{plan.name}</h2>
                  <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
                    {plan.maxUsers ? `Up to ${plan.maxUsers} users` : 'Unlimited users'}
                  </p>
                </article>
              ))}
            </section>
          )}

          {section === 'categories' && (
            <section className="intelly-card">
              <div className="intelly-card-head">
                <div>
                  <h2>Business categories</h2>
                  <p>Add a category that business owners can select when registering.</p>
                </div>
              </div>
              <form onSubmit={addBusinessCategory} style={{ display: 'flex', gap: 12, margin: '0 22px 22px', maxWidth: 620 }}>
                <input
                  required
                  minLength="2"
                  maxLength="80"
                  aria-label="New business category name"
                  placeholder="e.g. Home & Garden"
                  value={categoryName}
                  onChange={(event) => setCategoryName(event.target.value)}
                />
                <button type="submit" className="pill-action-ink" disabled={submitting}>
                  {submitting ? 'Adding…' : 'Add category'}
                </button>
              </form>
              <div className="registration-request-list">
                {categories.map((category) => (
                  <article className="registration-request" key={category.id}>
                    <div className="registration-request-head">
                      <div>
                        <strong>{category.label}</strong>
                        <span>{category.id}</span>
                      </div>
                      <span className={`ix-pill ${category.custom ? 'pending' : 'active'}`}>
                        {category.custom ? 'Custom' : 'Built-in'}
                      </span>
                    </div>
                  </article>
                ))}
                {!loading && categories.length === 0 && <p className="admin-empty">No business categories are available.</p>}
              </div>
            </section>
          )}

          {section === 'workspaces' && (
            <section className="intelly-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="intelly-card-head" style={{ padding: '20px 22px 14px', margin: 0 }}>
                <div>
                  <h2>Registered client workspaces</h2>
                  <p>Manage tenant activation status and review assigned plans</p>
                </div>
              </div>
              <div className="admin-table" style={{ border: 0, boxShadow: 'none', borderRadius: 0 }}>
                <div className="admin-head"><span>Client workspace</span><span>Owner</span><span>Plan</span><span>Status</span><span>Actions</span></div>
                {loading && <p className="admin-empty">Loading client workspaces…</p>}
                {!loading && tenants.length === 0 && <p className="admin-empty">No client workspaces have been provisioned yet.</p>}
                {tenants.map((tenant) => {
                  const isSuspended = tenant.status !== 'active';
                  const isPending = tenant.setupStatus === 'invitation_pending';
                  const pillClass = isPending ? 'ix-pill pending' : isSuspended ? 'ix-pill suspended' : 'ix-pill active';
                  const statusLabel = isPending ? 'Invitation pending' : tenant.setupStatus || tenant.status;
                  return (
                    <div className="admin-row" key={tenant.id}>
                      <span className="ix-ws-cell">
                        <span className="ix-tenant-avatar sm">{(tenant.name || tenant.id || 'W').slice(0, 2).toUpperCase()}</span>
                        <strong>{tenant.name || tenant.id}</strong>
                      </span>
                      <span className="muted">
                        {tenant.ownerName && <strong style={{ display: 'block', color: 'var(--text)' }}>{tenant.ownerName}</strong>}
                        <small>{tenant.ownerEmail || 'Owner not assigned'}</small>
                      </span>
                      <span>{tenant.planId || 'Starter'}</span>
                      <span><span className={pillClass}>{statusLabel}</span></span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {isSuspended
                          ? <button type="button" className="pill-action-ink" style={{ padding: '6px 14px', fontSize: 12.5 }} onClick={() => updateStatus(tenant.id, 'active')} disabled={Boolean(deletingTenantId)}>Activate</button>
                          : <button type="button" className="pill-action-soft" style={{ padding: '6px 14px', fontSize: 12.5 }} onClick={() => updateStatus(tenant.id, 'suspended')} disabled={Boolean(deletingTenantId)}>Suspend</button>}
                        <button
                          type="button"
                          className="pill-action-soft"
                          style={{ padding: '6px 10px', fontSize: 12.5, color: 'var(--danger)', borderColor: 'var(--danger)' }}
                          aria-label={`Delete ${tenant.name || tenant.id} owned by ${tenant.ownerName || tenant.ownerEmail || 'unassigned owner'}`}
                          onClick={() => deleteTenant(tenant)}
                          disabled={Boolean(deletingTenantId)}
                        >
                          <i className="fa-solid fa-trash" aria-hidden="true" />
                          {deletingTenantId === tenant.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
