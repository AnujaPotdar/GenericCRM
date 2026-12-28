import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api } from '../services/api';

export default function AcceptInvitation() {
  const { user, loading, isConfigured, logout } = useAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [accepting, setAccepting] = useState(false);
  const acceptanceRequest = useRef(null);
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const token = searchParams.get('token') || hashParams.get('token') || '';
  const invitationType = searchParams.get('type') === 'employee' ? 'employee' : 'owner';
  const invitationPath = `${location.pathname}${location.search}${location.hash}`;

  useEffect(() => {
    if (!user || !token) return undefined;
    let active = true;
    const requestKey = `${user.uid}:${token}`;
    if (acceptanceRequest.current?.key !== requestKey) {
      acceptanceRequest.current = {
        key: requestKey,
        promise: api.post(invitationType === 'employee' ? '/employee-invitations/accept' : '/invitations/accept', { token })
      };
    }
    const request = acceptanceRequest.current.promise;
    setAccepting(true);
    setError('');
    request
      .then(({ data }) => {
        if (active) navigate(`/tenants/${data.tenantId}/overview`, { replace: true });
      })
      .catch((cause) => {
        if (active) setError(cause.response?.data?.error?.message || cause.message || 'Could not accept this invitation.');
      })
      .finally(() => {
        if (acceptanceRequest.current?.promise === request) acceptanceRequest.current = null;
        if (active) setAccepting(false);
      });
    return () => { active = false; };
  }, [user, token, invitationType, navigate]);

  if (loading) {
    return (
      <main className="ix-auth-page">
        <div className="ix-status-card"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Loading…</div>
      </main>
    );
  }
  if (!token) {
    return (
      <main className="ix-auth-page">
        <section className="ix-status-card">
          <div className="ix-status-icon p3"><i className="fa-solid fa-link-slash" aria-hidden="true" /></div>
          <p className="eyebrow">Invitation warning</p>
          <h1>Invitation link is missing</h1>
          <p className="ix-status-sub">Ask your business owner to add your employee account directly.</p>
          <div className="ix-status-actions">
            <Link className="ix-btn ix-btn-ink ix-btn-full" to="/login">Go to sign in</Link>
          </div>
        </section>
      </main>
    );
  }
  if (!isConfigured) {
    return (
      <main className="ix-auth-page">
        <section className="ix-status-card">
          <div className="ix-status-icon danger"><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /></div>
          <p className="eyebrow">Configuration warning</p>
          <h1>Account setup is unavailable</h1>
          <p className="ix-status-sub">Firebase authentication must be configured before this invitation can be accepted.</p>
        </section>
      </main>
    );
  }
  if (!user) {
    return (
      <main className="ix-auth-page">
        <section className="ix-status-card">
          <div className="ix-status-icon p1"><i className="fa-solid fa-envelope-open-text" aria-hidden="true" /></div>
          <p className="eyebrow">GenericCRM client access</p>
          <h1>You’re invited</h1>
          <p className="ix-status-sub">Sign in or create an account using the email address that received this invitation.</p>
          <div className="ix-status-actions">
            <Link className="ix-btn ix-btn-ink ix-btn-full" to="/register" state={{ from: invitationPath }}>
              Create account <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
            <Link className="ix-btn ix-btn-soft ix-btn-full" to="/login" state={{ from: invitationPath }}>
              Sign in
            </Link>
          </div>
        </section>
      </main>
    );
  }
  return (
    <main className="ix-auth-page">
      <section className="ix-status-card">
        <div className={`ix-status-icon ${error ? 'danger' : 'p2'}`}>
          <i className={error ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-spinner fa-spin'} aria-hidden="true" />
        </div>
        <p className="eyebrow">GenericCRM client access</p>
        <h1>{accepting ? 'Setting up your workspace…' : error ? 'Invitation could not be accepted' : 'Accepting invitation…'}</h1>
        {error && (
          <div className="ix-alert danger" role="alert">
            <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {error && (
          <div className="ix-status-actions">
            <button
              className="ix-btn ix-btn-ink ix-btn-full"
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login', { state: { from: invitationPath } });
              }}
            >
              Sign in with the invited email
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
