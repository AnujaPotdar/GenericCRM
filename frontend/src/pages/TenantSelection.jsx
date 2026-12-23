import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { listTenants } from '../services/tenantApi';

export default function TenantSelection() {
  const [tenants, setTenants] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const requestedDestination = location.state?.destination;
  const destination = ['customers', 'deals', 'tasks', 'reports'].includes(requestedDestination)
    ? requestedDestination
    : requestedDestination === 'settings'
      ? 'settings'
      : '';

  function openWorkspace(tenantId) {
    navigate(destination === 'settings'
      ? `/onboarding/${tenantId}`
      : destination
        ? `/tenants/${tenantId}/${destination}`
        : `/tenants/${tenantId}/overview`);
  }

  useEffect(() => {
    listTenants()
      .then((data) => setTenants(data.tenants || []))
      .catch((cause) => setError(cause.response?.data?.error?.message || cause.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="ix-auth-page">
      <section className="ix-status-card" style={{ maxWidth: 540 }}>
        <div className="ix-status-icon p2">
          <i className="fa-solid fa-building-user" aria-hidden="true" />
        </div>
        <p className="eyebrow">GenericCRM</p>
        <h1>Choose a workspace</h1>
        <p className="ix-status-sub">
          Select a business workspace to continue. Contact your administrator if you need access to another workspace.
        </p>

        {loading && (
          <div className="ix-alert info">
            <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
            <span>Loading your workspaces…</span>
          </div>
        )}
        {error && (
          <div className="ix-alert danger" role="alert">
            <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="ix-tenant-list">
          {tenants.map((item) => (
            <button type="button" className="ix-tenant-item" key={item.tenant.id} onClick={() => openWorkspace(item.tenant.id)}>
              <span className="ix-tenant-avatar">
                {(item.tenant.name || 'W').slice(0, 2).toUpperCase()}
              </span>
              <span className="ix-tenant-meta">
                <strong>{item.tenant.name}</strong>
                <small>{item.membership.roleIds?.join(', ') || 'Member'}</small>
              </span>
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
