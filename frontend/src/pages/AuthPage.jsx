import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { getCurrentUser } from '../services/tenantApi';

export default function AuthPage({ mode = 'login', adminOnly = false }) {
  const { user, loading, isConfigured, login, register, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(location.state?.notice || '');
  const [submitting, setSubmitting] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);

  useEffect(() => {
    if (!adminOnly || !user) return undefined;
    let active = true;
    setCheckingAdmin(true);
    async function verifyAdministrator() {
      async function signOutUnauthorized(message) {
        if (active) setError(message);
        try {
          await logout();
        } catch (cause) {
          if (active) setError(`${message} Sign out failed: ${cause.message}`);
        }
      }

      try {
        const profile = await getCurrentUser();
        if (!active) return;
        if (profile.platformAdmin) {
          navigate('/platform/admin', { replace: true });
          return;
        }
        await signOutUnauthorized('This account does not have platform administrator access.');
      } catch (cause) {
        await signOutUnauthorized(cause.response?.data?.error?.message || cause.message || 'Could not verify administrator access.');
      } finally {
        if (active) setCheckingAdmin(false);
      }
    }
    verifyAdministrator();
    return () => { active = false; };
  }, [adminOnly, user?.uid, navigate, logout]);

  if (loading || (adminOnly && user && checkingAdmin)) {
    return (
      <main className="ix-auth-page">
        <div className="ix-status-card"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> {adminOnly ? 'Verifying administrator access…' : 'Loading…'}</div>
      </main>
    );
  }

  const invitationRegistration = mode === 'register' && location.state?.from?.startsWith('/accept-invitation');
  const safeFrom = location.state?.from && location.state.from.startsWith('/accept-invitation')
    ? location.state.from
    : '/';

  if (mode === 'register' && !invitationRegistration) {
    return <Navigate to="/register-business" replace />;
  }
  if (user && !adminOnly) {
    return <Navigate to={safeFrom} replace />;
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(email, password);
        navigate(safeFrom);
      } else {
        await login(email, password);
        if (adminOnly) return;
        navigate(safeFrom);
      }
    } catch (cause) {
      setError(cause.code === 'auth/user-disabled'
        ? 'This account is not active yet. If you recently registered a business, sign-in will be available after administrator approval. If your request was rejected or you believe this is an error, contact your GenericCRM administrator.'
        : cause.response?.data?.error?.message || cause.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const isRegister = mode === 'register';
  const loginPage = !adminOnly && !isRegister;
  const brandedLoginPage = !isRegister;

  return (
    <main className={`ix-auth-page${brandedLoginPage ? ' ix-login-page' : ''}`}>
      <div className={`ix-auth-split${brandedLoginPage ? ' ix-login-split' : ''}`}>
        <section className="ix-auth-banner ix-login-welcome-banner" aria-label="Welcome">
          {!brandedLoginPage && (
            <Link to="/" className="ix-auth-brand-link">
              <span className="ix-brand-badge"><i className="fa-solid fa-shapes" aria-hidden="true" /></span>
              <span>GenericCRM</span>
            </Link>
          )}

          <div className="ix-auth-banner-copy">
            {!brandedLoginPage && <span className="ix-auth-kicker"><i className="fa-solid fa-sparkles" aria-hidden="true" /> Business, all in one place</span>}
            <h2>{brandedLoginPage ? <>One workspace.<br />Every moving part.</> : 'Your workspace starts here.'}</h2>
            <p>{brandedLoginPage
              ? 'Track customers, sales, inventory, and billing in real time.'
              : 'Customers, sales, inventory, and daily operations—together in one clear workspace.'}</p>
            {!loginPage && !adminOnly && (
              <Link className="ix-auth-welcome-action" to="/register-business">
                Create a workspace <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </Link>
            )}
          </div>

          {brandedLoginPage ? (
            <div className="ix-login-art">
              <div className="ix-login-art-stage">
                <img
                  className="ix-login-illustration"
                  src="/images/landing-illustration.png"
                  alt="A business owner working on a laptop at a desk"
                />
              </div>
              <article className="ix-login-metric ix-login-revenue">
                <small>EXAMPLE · POSTED REVENUE</small>
                <strong>INR 5,000.00</strong>
                <svg viewBox="0 0 120 22" aria-hidden="true"><path d="M2 18C18 14 19 9 32 13S50 17 61 10 79 15 91 8 108 7 118 3" /></svg>
              </article>
              <article className="ix-login-metric ix-login-stock">
                <small>EXAMPLE · LOW-STOCK ALERTS</small>
                <strong>1 sample item</strong>
              </article>
              <article className="ix-login-metric ix-login-collection">
                <strong><i className="fa-solid fa-chart-pie" aria-hidden="true" /> 83%</strong>
                <span>Sample collection</span>
              </article>
            </div>
          ) : (
            <img
              className="ix-login-illustration"
              src="/images/landing-illustration.png"
              alt="A business owner working on a laptop at a desk"
            />
          )}

          {brandedLoginPage ? (
            <small className="ix-login-theme-note"><i className="fa-solid fa-bolt" aria-hidden="true" /> Available in Crimson Red, Terra Brown, and Slate Blue</small>
          ) : (
            <small className="ix-auth-banner-foot">
              <i className="fa-solid fa-shield-halved" aria-hidden="true" /> Secured with Firebase Authentication
            </small>
          )}
        </section>

        <section className={`ix-auth-form-card${brandedLoginPage ? ' ix-login-form-card' : ''}`}>
          {brandedLoginPage && (
            <div className="ix-login-form-top">
              <Link to="/" className="ix-login-form-brand">
                <span className="ix-brand-badge"><i className="fa-solid fa-shapes" aria-hidden="true" /></span>
                <span><strong>GenericCRM</strong><small>Business Workspace</small></span>
              </Link>
              <Link className="ix-login-back" to="/"><i className="fa-solid fa-arrow-left" aria-hidden="true" /> Back to website</Link>
            </div>
          )}
          {adminOnly ? (
            <p className="ix-admin-login-label"><i className="fa-solid fa-shield-halved" aria-hidden="true" /> Platform administrator</p>
          ) : !isRegister && (
            <div className="ix-mode-tabs" role="tablist" aria-label="Authentication mode">
              <button type="button" role="tab" aria-selected="true" className="ix-mode-tab active">Sign in</button>
              <button type="button" role="tab" aria-selected="false" className="ix-mode-tab" onClick={() => navigate('/register-business')}>Register Business</button>
            </div>
          )}

          <p className="eyebrow">{adminOnly ? 'SECURE ADMIN ACCESS' : 'YOUR BUSINESS WORKSPACE'}</p>
          <h1>{adminOnly ? 'Administrator sign in' : isRegister ? 'Create your account' : 'Welcome back'}</h1>
          <p className="ix-auth-sub">
            {adminOnly
              ? 'Sign in with your authorized administrator account.'
              : isRegister
              ? 'Create your account to accept a client workspace invitation.'
              : 'Log in to access your business workspace.'}
          </p>

          {!isConfigured && (
            <div className="ix-alert warning" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>Firebase web configuration is missing. Add the <code>VITE_FIREBASE_*</code> values to <code>frontend/.env.local</code> before authentication can be used.</span>
            </div>
          )}

          {notice && (
            <div className="ix-alert warning" role="status">
              <i className="fa-solid fa-circle-info" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          <form className="ix-auth-form" onSubmit={submit}>
            <label>
              <span><i className="fa-regular fa-envelope" aria-hidden="true" />{brandedLoginPage ? 'Workspace / Email Address' : 'Email address'}</span>
              <input
                type="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className={brandedLoginPage ? 'ix-password-field' : ''}>
              <span><i className="fa-solid fa-lock" aria-hidden="true" /> Password</span>
              <div className={brandedLoginPage ? 'ix-password-control' : undefined}>
                <input
                  type={brandedLoginPage && showPassword ? 'text' : 'password'}
                  required
                  minLength="6"
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                {brandedLoginPage && (
                  <button
                    className="ix-password-toggle"
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    <i className={`fa-regular ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                )}
              </div>
            </label>

            {error && (
              <div className="ix-alert danger" role="alert">
                <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button className="ix-btn ix-btn-ink ix-btn-full" type="submit" disabled={!isConfigured || submitting}>
              {submitting ? 'Please wait…' : isRegister ? 'Create account' : adminOnly ? 'Sign in as administrator' : loginPage ? 'Sign In' : 'Sign in to workspace'}
              {!submitting && <i className="fa-solid fa-arrow-right" aria-hidden="true" />}
            </button>
          </form>

          {!isConfigured && (
            <button type="button" className="ix-btn ix-btn-soft ix-btn-full" style={{ marginTop: 10 }} onClick={() => navigate('/preview')}>
              <i className="fa-solid fa-eye" aria-hidden="true" /> Open local UI preview
            </button>
          )}

          <div className="ix-auth-footer">
            {!brandedLoginPage && <Link to="/"><i className="fa-solid fa-arrow-left" aria-hidden="true" /> Back to home</Link>}
            {adminOnly
              ? <Link className="ix-link-btn" to="/login">Business user sign in</Link>
              : isRegister
                ? <Link className="ix-link-btn" to="/login" state={location.state}>Already have an account? Sign in</Link>
                : <Link className="ix-link-btn" to="/register-business">Don't have an account? Register Business</Link>}
          </div>
        </section>
      </div>
    </main>
  );
}
