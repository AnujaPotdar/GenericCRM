import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export default function WorkspacePending() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <main className="ix-auth-page">
      <section className="ix-status-card">
        <div className="ix-status-icon p3">
          <i className="fa-solid fa-hourglass-half" aria-hidden="true" />
        </div>
        <p className="eyebrow">GenericCRM client access</p>
        <h1>Workspace setup is pending</h1>
        <p className="ix-status-sub">
          {user?.email
            ? `No client workspace is linked to ${user.email} yet. Ask your GenericCRM administrator to provision your workspace and send you an invitation link.`
            : 'Ask your GenericCRM administrator to provision your workspace and send you an invitation link.'}
        </p>

        <div className="ix-alert warning">
          <i className="fa-solid fa-circle-info" aria-hidden="true" />
          <span>Once you accept an invitation link, you’ll automatically land on your business dashboard.</span>
        </div>

        <div className="ix-status-actions">
          <button
            className="ix-btn ix-btn-ink ix-btn-full"
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true" /> Sign out
          </button>
        </div>
      </section>
    </main>
  );
}
