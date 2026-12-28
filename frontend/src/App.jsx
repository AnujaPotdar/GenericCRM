import { useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import ProfileDialog from './components/ProfileDialog';
import Onboarding from './pages/Onboarding';
import UserManagement from './pages/UserManagement';
import Customers from './pages/Customers';
import Suppliers from './pages/Suppliers';
import Inventory from './pages/Inventory';
import Purchases from './pages/Purchases';
import SalesWorkspace from './pages/SalesWorkspace';
import Payments from './pages/Payments';
import Expenses from './pages/Expenses';
import SalesReturns from './pages/SalesReturns';
import SupplierReturns from './pages/SupplierReturns';
import SupplierPayments from './pages/SupplierPayments';
import FinancialManagement from './pages/FinancialManagement';
import IndustryWorkspace from './pages/IndustryWorkspace';
import PlatformAdmin from './pages/PlatformAdmin';
import BusinessRegistration from './pages/BusinessRegistration';
import Deals from './pages/Deals';
import Tasks from './pages/Tasks';
import Reports from './pages/Reports';
import TaxSettings from './pages/TaxSettings';
import CustomFieldsSettings from './pages/CustomFieldsSettings';
import AuthPage from './pages/AuthPage';
import TenantSelection from './pages/TenantSelection';
import LandingPage from './pages/LandingPage';
import FeaturesPricing from './pages/FeaturesPricing';
import AcceptInvitation from './pages/AcceptInvitation';
import WorkspacePending from './pages/WorkspacePending';
import { useAuth } from './auth/AuthContext';
import { db } from './config/firebase';
import { getCurrentUser, getDashboardSummary, getEffectiveModules, getOnboarding } from './services/tenantApi';
import { api } from './services/api';
import { cacheWorkspaceBranding, getCachedWorkspaceBranding, getWorkspaceThemeStyle } from './components/workspaceThemes';

const navIconClasses = {
  dashboard: 'fa-solid fa-table-columns',
  reports: 'fa-solid fa-chart-pie',
  customers: 'fa-solid fa-users',
  deals: 'fa-solid fa-handshake',
  tasks: 'fa-regular fa-circle-check',
  suppliers: 'fa-solid fa-truck-field',
  inventory: 'fa-solid fa-boxes-stacked',
  purchases: 'fa-solid fa-cart-shopping',
  supplierReturns: 'fa-solid fa-rotate-left',
  supplierPayments: 'fa-solid fa-money-bill-transfer',
  billing: 'fa-solid fa-file-invoice-dollar',
  hotelBookings: 'fa-solid fa-calendar-check',
  hotelInvoices: 'fa-solid fa-file-invoice',
  taxes: 'fa-solid fa-percent',
  returns: 'fa-solid fa-arrow-rotate-left',
  payments: 'fa-regular fa-credit-card',
  expenses: 'fa-solid fa-wallet',
  accounts: 'fa-solid fa-scale-balanced',
  industry: 'fa-solid fa-store',
  users: 'fa-solid fa-user-shield',
  settings: 'fa-solid fa-gear',
  customFields: 'fa-solid fa-list-check',
  logout: 'fa-solid fa-arrow-right-from-bracket',
  search: 'fa-solid fa-magnifying-glass',
  bell: 'fa-regular fa-bell',
};

const reportNavigation = [
  { id: 'overview', label: 'Financial overview', permission: 'dashboard.view' },
  { id: 'sales', label: 'Sales', modules: ['billing'], permission: 'billing.view' },
  { id: 'inventory', label: 'Inventory', modules: ['inventory'], permission: 'inventory.view' },
  { id: 'payments', label: 'Payments', modules: ['billing', 'purchases'], anyPermissions: ['billing.view', 'purchases.view'] },
  { id: 'purchases', label: 'Purchases', modules: ['purchases'], permission: 'purchases.view' },
  { id: 'expenses', label: 'Expenses', modules: ['accounts'], permission: 'accounts.view' },
];

const navigationPermissions = Object.freeze({
  dashboard: 'dashboard.view',
  reports: 'reports.view',
  customers: 'customers.view',
  deals: 'deals.view',
  tasks: 'tasks.view',
  suppliers: 'suppliers.view',
  inventory: 'inventory.view',
  purchases: 'purchases.view',
  supplierReturns: 'purchases.view',
  supplierPayments: 'purchases.view',
  billing: 'billing.view',
  hotelBookings: 'hotel.view',
  hotelInvoices: 'billing.view',
  taxes: 'billing.view',
  returns: 'billing.view',
  payments: 'billing.view',
  expenses: 'accounts.view',
  accounts: 'accounts.view',
});

function Icon({ name, className = '' }) {
  const iconClass = navIconClasses[name] || 'fa-solid fa-circle';
  return <i className={`${iconClass} ${className}`.trim()} aria-hidden="true" />;
}

function WorkspaceRedirect({ destination }) {
  const { user, isConfigured } = useAuth();
  if (!isConfigured || !user) return <Navigate to="/login" replace />;
  return <Navigate to="/workspaces" replace state={{ destination }} />;
}

const workspaceProfileRetryDelays = [500, 1000, 2000, 2500];

function isTransientWorkspaceError(error) {
  const status = error.response?.status;
  return !error.response || status === 429 || status >= 500;
}

async function getWorkspaceProfile(signal) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await getCurrentUser({ signal });
    } catch (error) {
      if (signal.aborted || attempt >= workspaceProfileRetryDelays.length || !isTransientWorkspaceError(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, workspaceProfileRetryDelays[attempt]));
    }
  }
}

function workspaceLoadError(error) {
  if (!error.response && !String(error.code || '').startsWith('auth/')) {
    return `Could not reach the CRM API at ${api.defaults.baseURL}. Make sure the backend is running, then try again.`;
  }
  if (!error.response && String(error.code || '').startsWith('auth/')) {
    return 'Firebase could not confirm your sign-in. Check your connection and Firebase configuration, then try again.';
  }
  if (error.response.status >= 500) {
    return `The CRM backend returned HTTP ${error.response.status} while loading your workspace. Check the backend logs, then try again.`;
  }
  return error.response?.data?.error?.message || error.message || 'Could not identify your account role.';
}

function RequireAuth() {
  const { user, isConfigured } = useAuth();
  if (!isConfigured || !user) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

function RequirePlatformAdmin() {
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [verificationError, setVerificationError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((profile) => {
        if (active) {
          setAuthorized(Boolean(profile.platformAdmin));
          setVerificationError('');
        }
      })
      .catch((cause) => {
        if (active) {
          setAuthorized(false);
          setVerificationError(cause.response?.data?.error?.message || cause.message || 'Could not verify administrator access.');
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => { active = false; };
  }, [attempt]);

  if (checking) return <main className="auth-page">Checking administrator access…</main>;
  if (verificationError) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>Could not verify administrator access</h1>
          <p className="setup-error" role="alert">{verificationError}</p>
          <button type="button" onClick={() => {
            setChecking(true);
            setAttempt((value) => value + 1);
          }}>Try again</button>
        </section>
      </main>
    );
  }
  if (!authorized) return <Navigate to="/" replace />;
  return <Outlet />;
}

function RegistrationRoute() {
  const location = useLocation();
  const invitationRegistration = location.state?.from?.startsWith('/accept-invitation');
  return invitationRegistration
    ? <AuthPage mode="register" />
    : <BusinessRegistration />;
}

function RoleRedirect() {
  const [destination, setDestination] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError('');
    async function identifyAccount() {
      try {
        const profile = await getWorkspaceProfile(controller.signal);
        if (!active) return;
        if (profile.platformAdmin) {
          setDestination('/platform/admin');
          return;
        }
        const tenants = profile.tenants || [];
        tenants.forEach(({ tenant }) => {
          if (tenant.branding) cacheWorkspaceBranding(tenant.id, tenant.branding);
        });
        if (tenants.length === 0) {
          setDestination('/workspace-pending');
          return;
        }
        const setupTenant = tenants.find(({ tenant }) => tenant.onboardingStatus !== 'completed');
        if (setupTenant) {
          setDestination(`/onboarding/${setupTenant.tenant.id}`);
        } else if (tenants.length === 1) {
          setDestination(`/tenants/${tenants[0].tenant.id}/overview`);
        } else {
          setDestination('/workspaces');
        }
      } catch (cause) {
        if (active) {
          setError(workspaceLoadError(cause));
        }
      }
    }
    identifyAccount();
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  if (destination) return <Navigate to={destination} replace />;
  if (error) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>Could not load your workspace</h1>
          <p className="setup-error" role="alert">{error}</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </section>
      </main>
    );
  }
  return <main className="auth-page">Identifying your account…</main>;
}

function HomeRoute() {
  const { user, isConfigured } = useAuth();
  if (!isConfigured || !user) return <LandingPage />;
  return <RoleRedirect />;
}

function Sidebar({
  tenantId,
  enabledModules = [],
  memberPermissions = [],
  isBusinessOwner = false,
  categoryId = '',
  branding = null,
  tenantName = '',
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const isReportsPage = Boolean(tenantId && location.pathname === `/tenants/${tenantId}/reports`);
  const isHotelWorkspace = categoryId === 'hotel';
  const [reportsOpen, setReportsOpen] = useState(isReportsPage);
  const [logoFailed, setLogoFailed] = useState(false);
  const [profileDialogMode, setProfileDialogMode] = useState('');
  const [profileState, setProfileState] = useState({
    uid: user?.uid,
    displayName: user?.displayName || '',
    photoURL: user?.photoURL || ''
  });
  const [profileImageFailed, setProfileImageFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [branding?.logoUrl]);

  useEffect(() => {
    setProfileState({
      uid: user?.uid,
      displayName: user?.displayName || '',
      photoURL: user?.photoURL || ''
    });
    setProfileImageFailed(false);
    if (!user?.uid || !db) return undefined;

    let active = true;
    getDoc(doc(db, 'userProfiles', user.uid))
      .then((snapshot) => {
        const photoURL = snapshot.data()?.photoDataUrl;
        if (active && typeof photoURL === 'string') {
          setProfileState((current) => current.uid === user.uid ? { ...current, photoURL } : current);
        }
      })
      .catch((error) => {
        console.error('Could not load the profile picture.', error);
      });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const tenantSections = [
    {
      title: 'General',
      items: [
        ['dashboard', 'Overview', `/tenants/${tenantId}/overview`],
        ['reports', 'Reports', `/tenants/${tenantId}/reports`],
        ['customers', 'Customers', `/tenants/${tenantId}/customers`],
        ['deals', 'Deals', `/tenants/${tenantId}/deals`],
        ['tasks', 'Tasks', `/tenants/${tenantId}/tasks`],
      ],
    },
    {
      title: 'Operations',
      items: [
        ['suppliers', 'Suppliers', `/tenants/${tenantId}/suppliers`],
        ['inventory', 'Inventory', `/tenants/${tenantId}/inventory`],
        ['purchases', 'Purchases', `/tenants/${tenantId}/purchases`],
        ['supplierReturns', 'Supplier Returns', `/tenants/${tenantId}/supplier-returns`],
        ...(isHotelWorkspace
          ? [
            ['hotelBookings', 'Hotel Bookings', `/tenants/${tenantId}/invoices`],
            ['hotelInvoices', 'Invoices', `/tenants/${tenantId}/invoices?view=invoices`],
          ]
          : [['billing', 'Sales & Invoices', `/tenants/${tenantId}/invoices`]]),
        ['returns', 'Sales Returns', `/tenants/${tenantId}/returns`],
      ],
    },
    {
      title: 'Finance',
      items: [
        ['payments', 'Payments', `/tenants/${tenantId}/payments`],
        ['supplierPayments', 'Supplier Payments', `/tenants/${tenantId}/supplier-payments`],
        ['expenses', 'Expenses', `/tenants/${tenantId}/expenses`],
        ['accounts', 'Accounts', `/tenants/${tenantId}/financial`],
        ['taxes', 'Tax Settings', `/tenants/${tenantId}/taxes`],
      ],
    },
    {
      title: 'User Management',
      items: [
        ['users', 'Employees', `/tenants/${tenantId}/users`],
      ],
    },
    {
      title: 'Workspace',
      items: [
        ['industry', 'Industry', `/tenants/${tenantId}/industry`],
        ['settings', 'Settings', `/onboarding/${tenantId}`],
        ['customFields', 'Custom Fields', `/tenants/${tenantId}/custom-fields`],
      ],
    },
  ];

  const defaultSections = [
    {
      title: 'General',
      items: [
        ['dashboard', 'Overview', '/'],
        ['customers', 'Customers', '/customers'],
        ['deals', 'Deals', '/deals'],
        ['tasks', 'Tasks', '/tasks'],
        ['reports', 'Reports', '/reports'],
        ['settings', 'Settings', '/settings'],
      ],
    },
  ];

  const enabled = new Set(enabledModules);
  const alwaysVisible = new Set([
    'dashboard', 'tasks', 'reports', 'taxes', 'suppliers', 'inventory',
    'purchases', 'supplierReturns', 'supplierPayments', 'payments',
    'expenses', 'industry', 'users', 'settings', 'customFields',
    'hotelBookings', 'hotelInvoices',
  ]);

  const sections = tenantId
    ? tenantSections
      .map((section) => ({
        ...section,
      items: section.items.filter(([key]) => {
        const ownerOnly = ['users', 'settings', 'customFields', 'industry'].includes(key);
        const requiredPermission = navigationPermissions[key];
        return (!ownerOnly || isBusinessOwner)
          && (!requiredPermission || memberPermissions.includes(requiredPermission))
          && (alwaysVisible.has(key) || enabled.has(key) || (key === 'returns' && enabled.has('billing')));
      }),
      }))
      .filter((section) => section.items.length > 0)
    : defaultSections;

  const allItems = sections.flatMap((section) => section.items);
  const visibleReports = reportNavigation.filter((item) => (
    (!item.modules || item.modules.some((moduleId) => enabled.has(moduleId)))
    && (!item.permission || memberPermissions.includes(item.permission))
    && (!item.anyPermissions || item.anyPermissions.some((permission) => memberPermissions.includes(permission)))
  ));
  const selectedReport = new URLSearchParams(location.search).get('view') || 'overview';
  const active = isHotelWorkspace && location.pathname === `/tenants/${tenantId}/invoices` && selectedReport === 'invoices'
    ? 'hotelInvoices'
    : allItems.find(([, , route]) => location.pathname === route.split('?')[0])?.[0]
    || (tenantId && location.pathname === `/onboarding/${tenantId}` ? 'settings' : '');

  const displayBrand = branding?.appName || tenantName || 'NexusBiz';
  const userLabel = (profileState.uid === user?.uid ? profileState.displayName : '')
    || user?.displayName || user?.email?.split('@')[0] || 'Workspace User';
  const profilePhotoURL = profileState.uid === user?.uid ? profileState.photoURL : user?.photoURL;
  const userInitials = userLabel.slice(0, 2).toUpperCase();

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={onCloseMobile}
        />
      )}
      <aside className={`sidebar intelly-sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`} aria-label="Main navigation">
        {onToggleCollapse && (
          <button
            type="button"
            className="sidebar-collapse-pip"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={onToggleCollapse}
          >
            <i className="fa-solid fa-chevron-left" aria-hidden="true" />
          </button>
        )}

        <div className="sidebar-brand" title={displayBrand}>
          <div className="brand-mark">
            {branding?.logoUrl && !logoFailed ? (
              <img
                src={branding.logoUrl}
                alt={`${displayBrand} logo`}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <svg className="brand-fallback-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <rect x="4" y="4" width="12" height="12" rx="4" fill="#141416" />
                <rect x="20" y="4" width="12" height="12" rx="4" fill="#f3b8e4" />
                <rect x="4" y="20" width="12" height="12" rx="4" fill="#c5daf8" />
                <rect x="20" y="20" width="12" height="12" rx="4" fill="#141416" />
              </svg>
            )}
          </div>
          <div className="brand-copy">
            <span className="brand-text">{displayBrand}</span>
            <small className="brand-subtext">{tenantId ? 'Business Workspace' : 'GenericCRM'}</small>
          </div>
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          {sections.map((section) => (
            <div className="nav-group" key={section.title}>
              <div className="nav-section-label">{section.title}</div>
              {section.items.map(([key, label, route]) => {
                const isActive = active === key;
                const button = (
                  <button
                    type="button"
                    key={key}
                    className={isActive ? 'side-button active' : 'side-button'}
                    onClick={() => {
                      if (key === 'reports' && tenantId && !collapsed) {
                        setReportsOpen((open) => !open);
                        if (!isReportsPage) navigate(route);
                        return;
                      }
                      setReportsOpen(false);
                      navigate(route);
                      if (onCloseMobile) onCloseMobile();
                    }}
                    aria-label={label}
                    aria-expanded={key === 'reports' && tenantId ? reportsOpen : undefined}
                    title={label}
                  >
                    <span className="side-icon-wrap"><Icon name={key} /></span>
                    <span className="nav-label">{label}</span>
                    {key === 'reports' && tenantId && !collapsed && (
                      <i
                        className={`fa-solid fa-chevron-down nav-caret${reportsOpen ? ' open' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );

                if (key !== 'reports' || !tenantId) return button;
                return (
                  <div className="sidebar-report-item" key={key}>
                    {button}
                    {reportsOpen && !collapsed && (
                      <div className="sidebar-report-menu" aria-label="Report options">
                        {visibleReports.map((item) => (
                          <button
                            type="button"
                            key={item.id}
                            className={selectedReport === item.id ? 'active' : ''}
                            onClick={() => {
                              navigate(`${route}?view=${encodeURIComponent(item.id)}`);
                              if (onCloseMobile) onCloseMobile();
                            }}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-user-chip"
            aria-label="View profile"
            aria-haspopup="dialog"
            aria-expanded={Boolean(profileDialogMode)}
            title={collapsed ? `${userLabel} · View profile` : 'View profile'}
            onClick={() => setProfileDialogMode('view')}
          >
            <span className="sidebar-user-avatar">
              {profilePhotoURL && !profileImageFailed
                ? <img src={profilePhotoURL} alt="" onError={() => setProfileImageFailed(true)} />
                : userInitials}
            </span>
            <div className="sidebar-user-meta">
              <strong>{userLabel}</strong>
              <small>{tenantId ? 'Workspace Member' : 'Platform User'}</small>
            </div>
          </button>
          <button
            type="button"
            className="side-button logout"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            <span className="side-icon-wrap"><Icon name="logout" /></span>
            <span className="nav-label">Log out</span>
          </button>
        </div>
      </aside>
      {profileDialogMode && (
        <ProfileDialog
          user={user}
          profilePhotoURL={profileState.uid === user?.uid ? profileState.photoURL : user?.photoURL}
          mode={profileDialogMode}
          onClose={() => setProfileDialogMode('')}
          onSwitchWorkspace={tenantId ? () => {
            setProfileDialogMode('');
            navigate('/workspaces');
          } : undefined}
          onSaved={(profile) => {
            setProfileState({ uid: user?.uid, ...profile });
            setProfileDialogMode('');
          }}
        />
      )}
    </>
  );
}

function TenantPageLayout() {
  const { tenantId } = useParams();
  const [enabledModules, setEnabledModules] = useState([]);
  const [memberAccess, setMemberAccess] = useState({ permissions: [], isBusinessOwner: false, loading: true });
  const [categoryId, setCategoryId] = useState('');
  const [brandingState, setBrandingState] = useState(() => ({
    tenantId,
    branding: getCachedWorkspaceBranding(tenantId)
  }));
  const branding = brandingState.tenantId === tenantId
    ? brandingState.branding
    : getCachedWorkspaceBranding(tenantId);
  const [tenantName, setTenantName] = useState('');
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('genericcrm_sidebar_collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('genericcrm_sidebar_collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    const cachedBranding = getCachedWorkspaceBranding(tenantId);
    setEnabledModules([]);
    setCategoryId('');
    setMemberAccess({ permissions: [], isBusinessOwner: false, loading: true });
    setBrandingState({ tenantId, branding: cachedBranding });
    setTenantName('');
    setError('');
    Promise.all([
      getOnboarding(tenantId),
      api.get(`/tenants/${tenantId}/users/me`)
    ])
      .then(([configuration, accessResponse]) => {
        if (!active) return;
        setCategoryId(configuration.categoryId || '');
        setEnabledModules((configuration.modules || [])
          .filter((module) => module.enabled)
          .map((module) => module.id));
        const nextBranding = configuration.branding || null;
        cacheWorkspaceBranding(tenantId, nextBranding);
        setBrandingState({ tenantId, branding: nextBranding });
        setTenantName(configuration.profile?.name || '');
        setMemberAccess({
          permissions: accessResponse.data.permissions || [],
          isBusinessOwner: Boolean(accessResponse.data.isBusinessOwner),
          loading: false
        });
      })
      .catch((cause) => {
        if (active) {
          setMemberAccess({ permissions: [], isBusinessOwner: false, loading: false });
          setError(cause.response?.data?.error?.message || cause.message || 'Could not load workspace navigation.');
        }
      });
    return () => { active = false; };
  }, [tenantId]);

  return (
    <div
      className={`workspace-pages-shell${collapsed ? ' sidebar-collapsed' : ''}`}
      style={branding ? getWorkspaceThemeStyle(branding.themeId, branding) : undefined}
    >
      <Sidebar
        tenantId={tenantId}
        enabledModules={enabledModules}
        memberPermissions={memberAccess.permissions}
        isBusinessOwner={memberAccess.isBusinessOwner}
        categoryId={categoryId}
        branding={branding}
        tenantName={tenantName}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="workspace-pages-content">
        <div className="mobile-page-bar">
          <button type="button" className="mobile-menu-btn" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <i className="fa-solid fa-bars" aria-hidden="true" />
          </button>
          <span className="mobile-brand-label">{branding?.appName || tenantName || 'NexusBiz'}</span>
        </div>
        {error && <div className="workspace-navigation-error" role="alert">{error}</div>}
        <Outlet context={{ enabledModules, memberPermissions: memberAccess.permissions, isBusinessOwner: memberAccess.isBusinessOwner }} />
      </div>
    </div>
  );
}

const metrics = [
  { label: 'Total revenue', value: '$124,860', detail: '+12.4% this month', tone: 'ink' },
  { label: 'Open deals', value: '48', detail: '$86,240 pipeline', tone: 'blue' },
  { label: 'New customers', value: '126', detail: '+18 this month', tone: 'green' },
];

const pipeline = [
  ['Qualified', 18, '$28.4k', '56%'],
  ['Proposal', 12, '$24.8k', '38%'],
  ['Negotiation', 8, '$19.6k', '24%'],
];

const deals = [
  { company: 'Northstar Labs', contact: 'Olivia Chen', value: '$18,400', stage: 'Proposal', initials: 'NL', tone: 'lavender' },
  { company: 'Brightline Studio', contact: 'Marcus Reed', value: '$12,750', stage: 'Negotiation', initials: 'BS', tone: 'peach' },
  { company: 'Atlas Foods', contact: 'Priya Shah', value: '$9,200', stage: 'Qualified', initials: 'AF', tone: 'mint' },
];

function RevenueChart() {
  return (
    <div className="revenue-chart">
      <div className="chart-y-axis"><span>$40k</span><span>$30k</span><span>$20k</span><span>$10k</span></div>
      <svg viewBox="0 0 560 150" preserveAspectRatio="none" aria-label="Revenue trend">
        <defs>
          <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand-secondary)" stopOpacity=".28" />
            <stop offset="100%" stopColor="var(--brand-secondary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 119 C45 112 55 93 92 98 S150 108 188 79 S245 74 278 82 S340 54 378 61 S435 29 475 42 S520 23 560 31 L560 150 L0 150Z" fill="url(#revenueFill)" />
        <path d="M0 119 C45 112 55 93 92 98 S150 108 188 79 S245 74 278 82 S340 54 378 61 S435 29 475 42 S520 23 560 31" fill="none" stroke="var(--brand-secondary)" strokeWidth="2.2" />
        <circle cx="475" cy="42" r="5" fill="#fff" stroke="var(--brand-secondary)" strokeWidth="2.5" />
      </svg>
      <div className="chart-tooltip">$32,480</div>
      <div className="chart-x-axis"><span>Jan</span><span>Feb</span><span>Mar</span><span>Apr</span><span>May</span><span>Jun</span></div>
    </div>
  );
}

function ThemeSwitcher() {
  const themes = [
    { id: 'indigo', label: 'Warm Ink', color: '#f5c3e6', border: '#141416' },
    { id: 'emerald', label: 'Emerald', color: '#0f766e', border: '#0f2925' },
    { id: 'rose', label: 'Rose', color: '#be123c', border: '#4c1125' },
    { id: 'ocean', label: 'Ocean', color: '#1d4ed8', border: '#102c57' },
    { id: 'slate', label: 'Slate Dark', color: '#1e293b', border: '#94a3b8' },
  ];
  const [theme, setTheme] = useState(() => localStorage.getItem('nexus_theme') || 'indigo');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('nexus_theme', theme);
  }, [theme]);

  return (
    <div className="theme-dropdown-wrap">
      <button
        type="button"
        className="ink-circle"
        aria-label="Theme switcher"
        aria-expanded={open}
        title="Choose theme"
        onClick={() => setOpen((prev) => !prev)}
      >
        <i className="fa-solid fa-palette" aria-hidden="true" />
      </button>
      {open && (
        <div className="top-popover theme-popover" role="menu">
          <strong className="theme-popover-title">Choose Theme</strong>
          <div className="intelly-swatch-grid">
            {themes.map((t) => (
              <button
                key={t.id}
                type="button"
                className={theme === t.id ? 'intelly-swatch active' : 'intelly-swatch'}
                style={{ background: t.color, boxShadow: `inset 0 0 0 3px ${t.border}` }}
                title={`${t.label} theme`}
                aria-label={`${t.label} theme`}
                onClick={() => {
                  setTheme(t.id);
                  setOpen(false);
                }}
              />
            ))}
          </div>
          <small className="theme-popover-hint">{themes.find((t) => t.id === theme)?.label}</small>
        </div>
      )}
    </div>
  );
}

function ClientDashboard({
  tenantId,
  tenantName,
  dashboardSummary,
  dashboardError,
  enabledModules,
  memberPermissions,
  memberAccessLoading,
  currency,
  fmtMoney,
  navigate
}) {
  const canView = (permission) => memberPermissions.includes(permission);
  if (memberAccessLoading) {
    return <div className="tenant-dashboard-error" role="status">Loading dashboard access…</div>;
  }
  if (!canView('dashboard.view')) {
    const landingRoute = [
      ['reports.view', 'reports'],
      ['customers.view', 'customers'],
      ['deals.view', 'deals'],
      ['tasks.view', 'tasks'],
      ['suppliers.view', 'suppliers'],
      ['inventory.view', 'inventory'],
      ['purchases.view', 'purchases'],
      ['hotel.view', 'invoices'],
      ['restaurant.view', 'invoices'],
      ['billing.view', 'invoices'],
      ['accounts.view', 'financial']
    ].find(([permission]) => canView(permission))?.[1];
    return landingRoute
      ? <Navigate to={`/tenants/${tenantId}/${landingRoute}`} replace />
      : <div className="tenant-dashboard-error" role="alert">Your assigned role does not include access to a workspace module. Ask the business owner to update your role.</div>;
  }
  const financial = dashboardSummary?.financial;
  const monthlyPerformance = dashboardSummary?.monthlyPerformance || [];
  const revenue = Number(financial?.revenue || 0);
  const pending = Number(financial?.pendingPayments || 0);
  const grossProfit = Number(financial?.grossProfit || 0);
  const collectionRate = revenue + pending > 0 ? Math.round((revenue / (revenue + pending)) * 100) : 0;
  const grossMargin = revenue > 0 ? Math.max(0, Math.min(100, Math.round((grossProfit / revenue) * 100))) : 0;
  const monthlyRevenue = monthlyPerformance.reduce((sum, month) => sum + Number(month.revenue || 0), 0);
  const monthlyPending = monthlyPerformance.reduce((sum, month) => sum + Number(month.pending || 0), 0);
  const monthlyVolume = monthlyRevenue + monthlyPending;
  const monthlyRevenueRate = monthlyVolume > 0 ? monthlyRevenue / monthlyVolume * 100 : 0;
  const maximumMonth = Math.max(1, ...monthlyPerformance.map((month) => Number(month.revenue || 0) + Number(month.pending || 0)));
  const maximumRevenue = Math.max(1, ...monthlyPerformance.map((month) => Number(month.revenue || 0)));
  const revenuePoints = monthlyPerformance.map((month, index) => {
    const x = monthlyPerformance.length > 1 ? (index / (monthlyPerformance.length - 1)) * 420 : 210;
    const y = 116 - (Number(month.revenue || 0) / maximumRevenue) * 92;
    return { x, y, month, revenue: Number(month.revenue || 0) };
  });
  const revenueLine = revenuePoints.reduce((path, point, index, points) => {
    if (index === 0) return `M${point.x},${point.y}`;
    const previous = points[index - 1];
    const beforePrevious = points[index - 2] || previous;
    const next = points[index + 1] || point;
    const control1X = previous.x + (point.x - beforePrevious.x) / 6;
    const control1Y = previous.y + (point.y - beforePrevious.y) / 6;
    const control2X = point.x - (next.x - previous.x) / 6;
    const control2Y = point.y - (next.y - previous.y) / 6;
    return `${path} C${control1X},${control1Y} ${control2X},${control2Y} ${point.x},${point.y}`;
  }, '');
  const revenueArea = revenuePoints.length
    ? `${revenueLine} L${revenuePoints[revenuePoints.length - 1].x},140 L${revenuePoints[0].x},140 Z`
    : '';
  const cards = [
    { label: 'Posted revenue', value: fmtMoney(financial?.revenue), icon: 'fa-solid fa-arrow-trend-up', tone: 'blue', permission: 'billing.view' },
    { label: 'Pending payments', value: fmtMoney(financial?.pendingPayments), icon: 'fa-regular fa-clock', tone: 'cyan', permission: 'billing.view' },
    { label: 'Total customers', value: dashboardSummary ? dashboardSummary.counts.customers : '—', icon: 'fa-solid fa-users', tone: 'amber', permission: 'customers.view' },
    { label: 'Active products', value: dashboardSummary ? dashboardSummary.counts.activeProducts : '—', icon: 'fa-solid fa-box', tone: 'coral', permission: 'inventory.view' },
  ];

  return (
    <div className="client-dashboard">
      <div className="client-dashboard-heading">
        <div>
          <p className="eyebrow">{tenantName}</p>
          <h1>Business dashboard</h1>
          <p className="client-dashboard-subtitle">A current snapshot of sales, cash flow, and operations.</p>
        </div>
        <div className="client-dashboard-actions">
          {enabledModules.includes('inventory') && canView('inventory.view') && (
            <button type="button" className="dashboard-action-soft" onClick={() => navigate(`/tenants/${tenantId}/inventory`)}>
              <i className="fa-solid fa-boxes-stacked" aria-hidden="true" /> Inventory
            </button>
          )}
          {enabledModules.includes('billing') && canView('billing.view') && (
            <button type="button" className="dashboard-action-primary" onClick={() => navigate(`/tenants/${tenantId}/invoices`)}>
              <i className={enabledModules.includes('hotel') ? 'fa-solid fa-calendar-check' : 'fa-solid fa-plus'} aria-hidden="true" />
              {enabledModules.includes('hotel') ? ' Hotel bookings' : ' Sales & invoices'}
            </button>
          )}
          {enabledModules.includes('hotel') && canView('billing.view') && (
            <button type="button" className="dashboard-action-soft" onClick={() => navigate(`/tenants/${tenantId}/invoices?view=invoices`)}>
              <i className="fa-solid fa-file-invoice" aria-hidden="true" /> Invoices
            </button>
          )}
        </div>
      </div>

      {dashboardError && <div className="tenant-dashboard-error" role="alert">{dashboardError}</div>}

      <section className="client-kpi-grid" aria-label="Key performance indicators">
        {cards.filter((card) => canView(card.permission)).map((card) => (
          <article className={`client-kpi-card ${card.tone}`} key={card.label}>
            <div>
              <strong>{card.value}</strong>
              <span>{card.label}</span>
            </div>
            <span className="client-kpi-icon"><i className={card.icon} aria-hidden="true" /></span>
          </article>
        ))}
      </section>

      {canView('billing.view') && <section className="client-chart-grid">
        <article className="client-dashboard-card collection-card">
          <div className="client-card-heading"><h2>Collection &amp; margin</h2></div>
          <div className="collection-donuts">
            <div className="collection-donut-block">
              <div className="collection-donut" style={{ '--donut-value': `${collectionRate}%`, '--donut-color': 'var(--dashboard-blue)' }}>
                <div><strong>{dashboardSummary ? `${collectionRate}%` : '—'}</strong></div>
              </div>
              <span><i className="legend-blue" /> Collected</span>
            </div>
            <div className="collection-donut-block">
              <div className="collection-donut" style={{ '--donut-value': `${grossMargin}%`, '--donut-color': 'var(--dashboard-teal)' }}>
                <div><strong>{dashboardSummary ? `${grossMargin}%` : '—'}</strong></div>
              </div>
              <span><i className="legend-teal" /> Gross margin</span>
            </div>
          </div>
          <p className="client-chart-caption">Based on posted sales and outstanding invoice balances.</p>
        </article>

        <article className="client-dashboard-card sales-chart-card">
          <div className="client-card-heading">
            <div><h2>Sales dashboard</h2><p>Posted revenue and outstanding balances · last 8 months</p></div>
            <span className="client-currency-tag">{currency}</span>
          </div>
          <div className="sales-chart-content">
            <div>
              <div className="monthly-bars" role="group" aria-label="Monthly posted revenue and pending payments">
                {monthlyPerformance.map((month) => (
                  <div className="monthly-bar-column" key={month.key}>
                    <div className="monthly-bar-visual">
                      <button
                        type="button"
                        className="monthly-bar-stack"
                        aria-label={`${month.label}: revenue ${fmtMoney(month.revenue)}, pending ${fmtMoney(month.pending)}`}
                        title={`${month.label} · Revenue ${fmtMoney(month.revenue)} · Pending ${fmtMoney(month.pending)}`}
                      >
                        <span className="monthly-revenue" style={{ height: `${Number(month.revenue || 0) / maximumMonth * 84}px` }} />
                        <span className="monthly-pending" style={{ height: `${Number(month.pending || 0) / maximumMonth * 84}px` }} />
                      </button>
                      <span className="monthly-bar-tooltip" role="tooltip">
                        <strong>{month.label}</strong>
                        <span>Revenue: {fmtMoney(month.revenue)}</span>
                        <span>Pending: {fmtMoney(month.pending)}</span>
                      </span>
                    </div>
                    <small>{month.label}</small>
                  </div>
                ))}
              </div>
              <div className="monthly-chart-legend">
                <span><i className="legend-blue" /> Pending</span>
                <span><i className="legend-green" /> Revenue</span>
              </div>
            </div>
            <div className="volume-donut-block">
              <div className="volume-donut" style={{ '--volume-revenue': `${monthlyRevenueRate}%` }}>
                <div><strong>{dashboardSummary ? (monthlyVolume >= 1000 ? `${(monthlyVolume / 1000).toFixed(1)}k` : moneyLabel(monthlyVolume)) : '—'}</strong></div>
              </div>
              <span>{currency} volume</span>
            </div>
          </div>
        </article>
      </section>}

      {(canView('billing.view') || canView('inventory.view')) && <section className="client-highlight-grid" aria-label="Business highlights">
        {canView('billing.view') && <article className="client-highlight-card highlight-blue">
          <div><span>Gross profit</span><button type="button" onClick={() => navigate(`/tenants/${tenantId}/financial`)}>View</button></div>
          <strong>{fmtMoney(financial?.grossProfit)}</strong>
          <small>{grossMargin}% margin on posted revenue</small>
        </article>}
        {canView('billing.view') && <article className="client-highlight-card highlight-cyan">
          <div><span>Cost of goods sold</span><button type="button" onClick={() => navigate(`/tenants/${tenantId}/reports`)}>View</button></div>
          <strong>{fmtMoney(financial?.costOfGoodsSold)}</strong>
          <small>{dashboardSummary ? `${dashboardSummary.counts.invoices} invoices recorded` : 'Loading invoice totals'}</small>
        </article>}
        {canView('inventory.view') && <article className="client-highlight-card highlight-teal">
          <div><span>Low-stock alerts</span><button type="button" onClick={() => navigate(`/tenants/${tenantId}/inventory`)}>Action</button></div>
          <strong>{dashboardSummary ? `${dashboardSummary.alerts.lowStock} ${dashboardSummary.alerts.lowStock === 1 ? 'item' : 'items'}` : '—'}</strong>
          <small>At or below reorder level</small>
        </article>}
      </section>}

      <section className="client-bottom-grid">
        {canView('billing.view') && <article className="client-volume-card">
          <div><strong>{dashboardSummary ? fmtMoney(monthlyVolume) : '—'}</strong><span>8-month sales volume</span></div>
          <svg viewBox="0 0 220 80" role="img" aria-label="Revenue trend over the last eight months">
            <polyline points={revenuePoints.map(({ x, y }) => `${x / 420 * 220} ${y / 150 * 80}`).join(' ')} fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </article>}

        {canView('billing.view') && <article className="client-dashboard-card client-overview-chart">
          <div className="client-card-heading"><div><h2>Overview</h2><p>Posted revenue by month</p></div></div>
          <svg viewBox="0 0 420 150" preserveAspectRatio="none" role="img" aria-label="Posted revenue trend">
            <defs>
              <linearGradient id="clientRevenueFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--dashboard-green)" stopOpacity=".24" />
                <stop offset="100%" stopColor="var(--dashboard-green)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {revenueArea && <path d={revenueArea} fill="url(#clientRevenueFill)" />}
            {revenueLine && <path d={revenueLine} fill="none" stroke="var(--dashboard-green)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
            {revenuePoints.map(({ x, y, month, revenue: monthRevenue }) => (
              <circle key={month.key} cx={x} cy={y} r="4" fill="var(--surface)" stroke="var(--dashboard-green)" strokeWidth="2.5" tabIndex="0">
                <title>{`${month.label} posted revenue: ${fmtMoney(monthRevenue)}`}</title>
              </circle>
            ))}
          </svg>
          <div className="client-trend-labels">{monthlyPerformance.map((month) => <span key={month.key}>{month.label}</span>)}</div>
        </article>}

        {[
          ['Suppliers', dashboardSummary?.counts.suppliers, 'suppliers', 'suppliers.view'],
          ['Expenses', dashboardSummary?.counts.expenses, 'expenses', 'accounts.view'],
          ['Accounts', dashboardSummary?.counts.accounts, 'financial', 'accounts.view'],
          ['Sales', dashboardSummary?.counts.invoices, 'invoices', 'billing.view'],
          ['Purchases', dashboardSummary?.counts.purchases, 'purchases', 'purchases.view']
        ].filter(([, , , permission]) => canView(permission)).length > 0 && <article className="client-dashboard-card client-records-card">
          <div className="client-card-heading"><div><h2>Workspace records</h2><p>Current records in this workspace</p></div></div>
          {[
            ['Suppliers', dashboardSummary?.counts.suppliers, 'suppliers', 'suppliers.view'],
            ['Expenses', dashboardSummary?.counts.expenses, 'expenses', 'accounts.view'],
            ['Accounts', dashboardSummary?.counts.accounts, 'financial', 'accounts.view'],
            ['Sales', dashboardSummary?.counts.invoices, 'invoices', 'billing.view'],
            ['Purchases', dashboardSummary?.counts.purchases, 'purchases', 'purchases.view']
          ].filter(([, , , permission]) => canView(permission)).map(([label, count, route]) => (
            <button type="button" className="client-record-row" key={label} onClick={() => navigate(`/tenants/${tenantId}/${route}`)}>
              <span>{label}</span><strong>{count ?? '—'}</strong>
            </button>
          ))}
          {canView('billing.view') && <div className="client-availability-row">
            <span>Sales data</span>
            <span className={dashboardSummary?.availability.sales ? 'client-availability-pill available' : 'client-availability-pill'}>
              {dashboardSummary?.availability.sales ? 'Available' : 'No records'}
            </span>
          </div>}
          {canView('purchases.view') && <div className="client-availability-row">
            <span>Purchases data</span>
            <span className={dashboardSummary?.availability.purchases ? 'client-availability-pill available' : 'client-availability-pill'}>
              {dashboardSummary?.availability.purchases ? 'Available' : 'No records'}
            </span>
          </div>}
        </article>}
      </section>
    </div>
  );
}

function moneyLabel(value) {
  return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function Dashboard() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('genericcrm_sidebar_collapsed') === 'true');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState('');
  const { tenantId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tenantName, setTenantName] = useState('NexusBiz');
  const [categoryId, setCategoryId] = useState('');
  const [brandingState, setBrandingState] = useState({ tenantId: null, branding: null });
  const branding = tenantId
    ? brandingState.tenantId === tenantId
      ? brandingState.branding
      : getCachedWorkspaceBranding(tenantId)
    : null;
  const [enabledModules, setEnabledModules] = useState([]);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [dashboardError, setDashboardError] = useState('');
  const [memberAccess, setMemberAccess] = useState({ permissions: [], isBusinessOwner: false, loading: Boolean(tenantId) });
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  useEffect(() => {
    if (!user) {
      setIsPlatformAdmin(false);
      return undefined;
    }
    let active = true;
    getCurrentUser()
      .then((profile) => {
        if (active) setIsPlatformAdmin(Boolean(profile?.platformAdmin));
      })
      .catch(() => {
        if (active) setIsPlatformAdmin(false);
      });
    return () => { active = false; };
  }, [user]);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('genericcrm_sidebar_collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    if (!tenantId) {
      setMemberAccess({ permissions: [], isBusinessOwner: false, loading: false });
      return undefined;
    }

    let active = true;
    const cachedBranding = getCachedWorkspaceBranding(tenantId);
    setBrandingState({ tenantId, branding: cachedBranding });
    setTenantName(cachedBranding?.appName || tenantId);
    setCategoryId('');
    setEnabledModules([]);
    setDashboardSummary(null);
    setDashboardError('');
    setMemberAccess({ permissions: [], isBusinessOwner: false, loading: true });

    api.get(`/tenants/${tenantId}/users/me`)
      .then(({ data }) => {
        if (!active) return;
        setMemberAccess({
          permissions: data.permissions || [],
          isBusinessOwner: Boolean(data.isBusinessOwner),
          loading: false
        });
      })
      .catch((cause) => {
        if (active) {
          setMemberAccess({ permissions: [], isBusinessOwner: false, loading: false });
          setDashboardError(cause.response?.data?.error?.message || cause.message || 'Workspace permissions unavailable.');
        }
      });
    getOnboarding(tenantId).then((configuration) => {
      if (!active) return;
      setCategoryId(configuration.categoryId || '');
      setTenantName(configuration.branding?.appName || configuration.profile?.name || tenantId);
      const nextBranding = configuration.branding || null;
      cacheWorkspaceBranding(tenantId, nextBranding);
      setBrandingState({ tenantId, branding: nextBranding });
    })
      .catch((cause) => {
        if (active) setDashboardError(cause.response?.data?.error?.message || cause.message || 'Workspace configuration unavailable.');
      });
    getEffectiveModules(tenantId)
      .then((modules) => {
        if (active) setEnabledModules(modules.modules?.map((module) => module.id) || []);
      })
      .catch((cause) => {
        if (active) setDashboardError(cause.response?.data?.error?.message || cause.message || 'Workspace modules unavailable.');
      });
    getDashboardSummary(tenantId)
      .then((summary) => {
        if (!active) return;
        setDashboardSummary(summary);
        setDashboardError('');
      })
      .catch((cause) => {
        if (active) setDashboardError(cause.response?.data?.error?.message || cause.message || 'Dashboard summary unavailable.');
      });
    return () => { active = false; };
  }, [tenantId]);

  useEffect(() => {
    const query = searchQuery.trim().toLowerCase();
    let active = true;
    if (!searchOpen || query.length < 2) {
      setSearchResults([]);
      setSearchError('');
      setSearchLoading(false);
      return undefined;
    }
    if (!tenantId) {
      setSearchError('Select a workspace to search tenant records.');
      return undefined;
    }
    const timeout = setTimeout(async () => {
      setSearchLoading(true);
      const sources = [
        { type: 'Customer', path: 'customers', endpoint: 'customers', title: (item) => item.name, detail: (item) => [item.email, item.phone].filter(Boolean).join(' · ') },
        { type: 'Deal', path: 'deals', endpoint: 'deals', title: (item) => item.title, detail: (item) => item.stage || '' },
        { type: 'Task', path: 'tasks', endpoint: 'tasks', title: (item) => item.title, detail: (item) => item.status || '' },
        { type: 'Supplier', path: 'suppliers', endpoint: 'suppliers', title: (item) => item.name, detail: (item) => item.email || item.phone || '' },
        { type: 'Product', path: 'inventory', endpoint: 'products', title: (item) => item.name, detail: (item) => [item.sku, item.category].filter(Boolean).join(' · ') },
        { type: 'Invoice', path: 'invoices', endpoint: 'invoices', title: (item) => item.reference || item.id, detail: (item) => `${item.customerName || item.customerId || ''} · ${item.status || ''}` }
      ].filter((source) => source.endpoint !== 'deals' || enabledModules.includes('deals'));
      const responses = await Promise.allSettled(sources.map((source) =>
        api.get(`/tenants/${tenantId}/${source.endpoint}`)
      ));
      if (!active) return;
      const results = [];
      responses.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const source = sources[index];
        const records = result.value.data[source.endpoint] || [];
        records.forEach((record) => {
          const title = String(source.title(record) || '');
          const detail = String(source.detail(record) || '');
          if (`${title} ${detail}`.toLowerCase().includes(query)) {
            results.push({
              id: `${source.type}-${record.id}`,
              type: source.type,
              title: title || source.type,
              detail,
              to: `/tenants/${tenantId}/${source.path}`
            });
          }
        });
      });
      const failedSource = responses.find((result) => result.status === 'rejected');
      setSearchResults(results.slice(0, 12));
      setSearchError(failedSource
        ? failedSource.reason?.response?.data?.error?.message || failedSource.reason?.message || 'Some record types could not be searched.'
        : '');
      setSearchLoading(false);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [searchOpen, searchQuery, tenantId, enabledModules]);

  useEffect(() => {
    if (!notificationsOpen || !tenantId) return undefined;
    let active = true;
    setNotificationsLoading(true);
    Promise.allSettled([
      api.get(`/tenants/${tenantId}/tasks`),
      api.get(`/tenants/${tenantId}/inventory`),
      api.get(`/tenants/${tenantId}/products`)
    ]).then((responses) => {
      if (!active) return;
      const [tasksResponse, inventoryResponse, productsResponse] = responses;
      const todayDate = new Date();
      todayDate.setHours(0, 0, 0, 0);
      const cutoffDate = new Date(todayDate);
      cutoffDate.setDate(cutoffDate.getDate() + 7);
      const dateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const today = dateString(todayDate);
      const cutoff = dateString(cutoffDate);
      const reminders = [];
      if (tasksResponse.status === 'fulfilled') {
        (tasksResponse.value.data.tasks || [])
          .filter((task) => !['completed', 'cancelled'].includes(task.status) && task.dueDate && task.dueDate <= cutoff)
          .forEach((task) => reminders.push({
            id: `task-${task.id}`,
            title: task.title,
            detail: task.dueDate < today ? `Overdue · ${task.dueDate}` : `Due ${task.dueDate}`,
            to: `/tenants/${tenantId}/tasks`
          }));
      }
      if (inventoryResponse.status === 'fulfilled' && productsResponse.status === 'fulfilled') {
        const productsById = new Map((productsResponse.value.data.products || []).map((product) => [product.id, product]));
        (inventoryResponse.value.data.stockLevels || [])
          .filter((level) => Number(level.quantity || 0) <= Number(level.reorderLevel || 0))
          .forEach((level) => {
            const product = productsById.get(level.productId);
            if (product && product.status !== 'inactive') reminders.push({
              id: `stock-${product.id}`,
              title: `${product.name} is low on stock`,
              detail: `${Number(level.quantity || 0)} available · reorder at ${Number(level.reorderLevel || 0)}`,
              to: `/tenants/${tenantId}/inventory`
            });
          });
      }
      setNotifications(reminders.slice(0, 12));
      const failed = responses.find((result) => result.status === 'rejected');
      setNotificationsError(failed
        ? failed.reason?.response?.data?.error?.message || failed.reason?.message || 'Some reminders could not be loaded.'
        : '');
      setNotificationsLoading(false);
    });
    return () => { active = false; };
  }, [notificationsOpen, tenantId]);

  const tenantMetrics = tenantId ? [
    { label: 'Customers', value: dashboardSummary ? String(dashboardSummary.counts.customers) : '—', detail: 'Registered customers', tone: 'p1', icon: 'fa-solid fa-users', badge: 'Active' },
    { label: 'Products', value: dashboardSummary ? String(dashboardSummary.counts.products) : '—', detail: 'Active inventory records', tone: 'p2', icon: 'fa-solid fa-boxes-stacked', badge: 'Catalog' },
    { label: 'Low-stock alerts', value: dashboardSummary ? String(dashboardSummary.alerts.lowStock) : '—', detail: 'At or below reorder level', tone: 'p3', icon: 'fa-solid fa-triangle-exclamation', badge: dashboardSummary?.alerts.lowStock > 0 ? 'Action' : 'OK' }
  ] : metrics.map((m, i) => ({
    ...m,
    tone: ['p1', 'p2', 'p3'][i] || 'p1',
    icon: ['fa-solid fa-wallet', 'fa-solid fa-handshake', 'fa-solid fa-users'][i],
    badge: ['↑ 12%', 'Pipeline', '+18'][i],
  }));

  const currency = dashboardSummary?.financial?.currency || 'INR';
  const fmtMoney = (val) => dashboardSummary ? `${currency} ${Number(val || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
  const revenueVal = Number(dashboardSummary?.financial?.revenue || 0);
  const pendingVal = Number(dashboardSummary?.financial?.pendingPayments || 0);
  const expenseVal = Number(dashboardSummary?.financial?.expenses || 0);
  const totalVolume = revenueVal + pendingVal + expenseVal;
  const donutTotalLabel = dashboardSummary
    ? (totalVolume >= 1000 ? `${(totalVolume / 1000).toFixed(1)}k` : String(Math.round(totalVolume)))
    : '—';
  const circumference = 2 * Math.PI * 80;
  const seg1 = totalVolume > 0 ? (revenueVal / totalVolume) * circumference : circumference * 0.45;
  const seg2 = totalVolume > 0 ? (pendingVal / totalVolume) * circumference : circumference * 0.25;
  const seg3 = totalVolume > 0 ? (expenseVal / totalVolume) * circumference : circumference * 0.18;

  return (
    <div className="page">
      <div
        className={`app-window${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}
        style={{
          ...(tenantId ? getWorkspaceThemeStyle(branding?.themeId, branding || {}) : {}),
          '--brand-primary': branding?.primaryColor || '#141416',
          '--brand-secondary': branding?.secondaryColor || '#f3b8e4'
        }}
      >
        <Sidebar
          tenantId={tenantId}
          enabledModules={enabledModules}
          memberPermissions={memberAccess.permissions}
          isBusinessOwner={memberAccess.isBusinessOwner}
          categoryId={categoryId}
          branding={branding}
          tenantName={tenantName}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapse}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
        <div className="main-panel">
          <header className="topbar intelly-topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="mobile-menu-btn"
                aria-label="Open menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <i className="fa-solid fa-bars" aria-hidden="true" />
              </button>
              <div className="search-pill-bar">
                <i className="fa-solid fa-magnifying-glass search-pill-icon" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search workspace"
                  placeholder="Search customers, tasks, products…"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(event) => {
                    setSearchOpen(true);
                    setSearchQuery(event.target.value);
                  }}
                />
                {tenantId && (
                  <div className="search-quick-tags">
                    {memberAccess.permissions.includes('customers.view') && <button type="button" onClick={() => navigate(`/tenants/${tenantId}/customers`)}>Customers</button>}
                    {memberAccess.permissions.includes('inventory.view') && <button type="button" onClick={() => navigate(`/tenants/${tenantId}/inventory`)}>Inventory</button>}
                    {memberAccess.permissions.includes('billing.view') && <button type="button" onClick={() => navigate(`/tenants/${tenantId}/invoices`)}>Invoices</button>}
                  </div>
                )}
              </div>
              {searchOpen && searchQuery.trim().length >= 2 && (
                <div className="top-popover search-popover" role="status">
                  {searchLoading && <p>Searching workspace…</p>}
                  {searchError && <p className="popover-error">{searchError}</p>}
                  {!searchLoading && searchResults.map((result) => (
                    <button type="button" className="search-result" key={result.id} onClick={() => {
                      navigate(result.to);
                      setSearchOpen(false);
                    }}>
                      <span className="search-result-type">{result.type}</span><strong>{result.title}</strong><small>{result.detail}</small>
                    </button>
                  ))}
                  {!searchLoading && !searchError && searchResults.length === 0 && <p>No matching tenant records.</p>}
                </div>
              )}
            </div>

            <div className="top-actions">
              {(memberAccess.permissions.includes('tasks.view') || memberAccess.permissions.includes('inventory.view')) && <button
                type="button"
                className="ink-circle notification"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => {
                  setNotificationsOpen((open) => !open);
                  setSearchOpen(false);
                }}
              >
                <Icon name="bell" />
                {notifications.length > 0 && <span className="ink-badge">{notifications.length}</span>}
              </button>}

              {isPlatformAdmin && <ThemeSwitcher />}

              {notificationsOpen && (
                <div className="top-popover notifications-popover">
                  <strong>Attention items</strong>
                  {notificationsLoading && <p>Checking due tasks and stock…</p>}
                  {notificationsError && <p className="popover-error">{notificationsError}</p>}
                  {!notificationsLoading && notifications.map((notification) => (
                    <button type="button" className="notification-item" key={notification.id} onClick={() => {
                      navigate(notification.to);
                      setNotificationsOpen(false);
                    }}><strong>{notification.title}</strong><small>{notification.detail}</small></button>
                  ))}
                  {!notificationsLoading && !notificationsError && notifications.length === 0 && <p>No due tasks or low-stock items.</p>}
                </div>
              )}

            </div>
          </header>

          <main className="dashboard intelly-dashboard">
            {!tenantId && <div className="intelly-page-head">
              <div>
                <p className="eyebrow">{tenantName}</p>
                <h1>Overview &amp; billing summary</h1>
              </div>
              {tenantId && (
                <div className="intelly-head-actions">
                  <button type="button" className="pill-action-soft" onClick={() => navigate(`/tenants/${tenantId}/inventory`)}>
                    <i className="fa-solid fa-boxes-stacked" aria-hidden="true" /> Inventory
                  </button>
                  <button type="button" className="pill-action-ink" onClick={() => navigate(`/tenants/${tenantId}/invoices`)}>
                    <i className="fa-solid fa-plus" aria-hidden="true" /> Sales &amp; Invoices
                  </button>
                </div>
              )}
            </div>}

            {!tenantId && dashboardError && (
              <div className="tenant-dashboard-error">{dashboardError}</div>
            )}

            {tenantId ? (
              <ClientDashboard
                tenantId={tenantId}
                tenantName={tenantName}
                dashboardSummary={dashboardSummary}
                dashboardError={dashboardError}
                enabledModules={enabledModules}
                memberPermissions={memberAccess.permissions}
                memberAccessLoading={memberAccess.loading}
                currency={currency}
                fmtMoney={fmtMoney}
                navigate={navigate}
              />
            ) : (
              <div className="intelly-overview-grid">
                <section className="intelly-left-col">
                  <div className="intelly-pastel-stack">
                    {tenantMetrics.map((metric) => (
                      <article className={`intelly-pastel-card ${metric.tone}`} key={metric.label}>
                        <div className="intelly-pastel-label">
                          <i className={metric.icon} aria-hidden="true" />
                          <span>{metric.label}</span>
                        </div>
                        <div className="intelly-pastel-row">
                          <div>
                            <strong>{metric.value}</strong>
                            <small>{metric.detail}</small>
                          </div>
                          <span className="intelly-delta-chip">{metric.badge}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
                <div className="intelly-right-col">
                  <section className="intelly-card">
                    <div className="intelly-card-head">
                      <div><h2>Revenue overview</h2><p>Sales performance for 2026</p></div>
                    </div>
                    <div className="revenue-card"><RevenueChart /></div>
                  </section>
                  <section className="intelly-card">
                    <div className="intelly-card-head">
                      <div><h2>Recent deals</h2><p>Latest opportunities requiring attention</p></div>
                    </div>
                    <div className="deal-table">
                      <div className="deal-head"><span>Company</span><span>Contact</span><span>Value</span><span>Stage</span></div>
                      {deals.map((deal) => (
                        <div className="deal-row" key={deal.company}>
                          <div className="company"><div className={`company-logo ${deal.tone}`}>{deal.initials}</div><strong>{deal.company}</strong></div>
                          <span>{deal.contact}</span>
                          <strong>{deal.value}</strong>
                          <span className="stage">{deal.stage}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { loading } = useAuth();

  useEffect(() => {
    const saved = localStorage.getItem('nexus_theme') || 'indigo';
    document.documentElement.setAttribute('data-theme', saved);
  }, []);

  if (loading) return <main className="auth-page">Loading…</main>;

  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/admin/login" element={<Navigate to="/login" replace />} />
      <Route path="/register" element={<RegistrationRoute />} />
      <Route path="/register-business" element={<BusinessRegistration />} />
      <Route path="/features-pricing" element={<FeaturesPricing />} />
      <Route path="/verify-email" element={<Navigate to="/" replace />} />
      <Route path="/accept-invitation" element={<AcceptInvitation />} />
      <Route path="/preview" element={<Dashboard />} />
      <Route path="/" element={<HomeRoute />} />
      <Route element={<RequireAuth />}>
        <Route path="/workspaces" element={<TenantSelection />} />
        <Route path="/workspace-pending" element={<WorkspacePending />} />
        <Route path="/tenants/:tenantId/overview" element={<Dashboard />} />
        <Route path="/customers" element={<WorkspaceRedirect destination="customers" />} />
        <Route path="/deals" element={<WorkspaceRedirect destination="deals" />} />
        <Route path="/tasks" element={<WorkspaceRedirect destination="tasks" />} />
        <Route path="/reports" element={<WorkspaceRedirect destination="reports" />} />
        <Route path="/settings" element={<WorkspaceRedirect destination="settings" />} />
        <Route path="/onboarding/:tenantId" element={<TenantPageLayout />}>
          <Route index element={<Onboarding />} />
        </Route>
        <Route path="/tenants/:tenantId" element={<TenantPageLayout />}>
          <Route path="users" element={<UserManagement />} />
          <Route path="customers" element={<Customers />} />
          <Route path="deals" element={<Deals />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="reports" element={<Reports />} />
          <Route path="taxes" element={<TaxSettings />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="inventory" element={<Inventory />} />
          <Route path="purchases" element={<Purchases />} />
          <Route path="invoices" element={<SalesWorkspace />} />
          <Route path="payments" element={<Payments />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="returns" element={<SalesReturns />} />
          <Route path="supplier-returns" element={<SupplierReturns />} />
          <Route path="supplier-payments" element={<SupplierPayments />} />
          <Route path="financial" element={<FinancialManagement />} />
          <Route path="industry" element={<IndustryWorkspace />} />
          <Route path="custom-fields" element={<CustomFieldsSettings />} />
        </Route>
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<RequirePlatformAdmin />}>
          <Route path="/platform/admin" element={<PlatformAdmin />} />
          <Route path="/admin/dashboard" element={<Navigate to="/platform/admin" replace />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
