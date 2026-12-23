import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';

export default function UserManagement() {
  const { tenantId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isOnboardingInvite = searchParams.get('onboarding') === 'complete';
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function load() {
    try {
      const [usersResponse, rolesResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/users`, { headers: { 'X-Tenant-ID': tenantId } }),
        api.get(`/tenants/${tenantId}/roles`, { headers: { 'X-Tenant-ID': tenantId } })
      ]);
      setUsers(usersResponse.data.users);
      setRoles([
        ...(rolesResponse.data.builtInRoles || []),
        ...(rolesResponse.data.customRoles || [])
      ]);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  useEffect(() => { load(); }, [tenantId]);

  async function invite(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/invitations`, { email, roleIds: ['employee'] });
      setEmail('');
      setError('');
      setSuccess(`Invitation recorded for ${email}.`);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
      setSuccess('');
    }
  }

  return (
    <main className="module-page user-management">
      <p className="eyebrow">Tenant administration</p>
      <h1>Users & Permissions</h1>
      <p>Manage tenant memberships and assigned roles.</p>
      {isOnboardingInvite && (
        <section className="invite-onboarding">
          <div>
            <h2>Invite your employees</h2>
            <p>Add teammates now, or skip this step and invite them later from user management.</p>
          </div>
          <button type="button" onClick={() => navigate(`/tenants/${tenantId}/overview`)}>Skip for now</button>
        </section>
      )}

      <form className="invite-form" onSubmit={invite}>
        <input type="email" required placeholder="Invite by email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <button type="submit">Invite employee</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {success && <p className="invite-success" role="status">{success}</p>}
      {isOnboardingInvite && <button className="invite-continue" type="button" onClick={() => navigate(`/tenants/${tenantId}/overview`)}>Continue to workspace</button>}

      <section className="user-panel">
        <h2>Members</h2>
        {users.map((user) => (
          <div className="user-row" key={user.uid}>
            <strong>{user.uid}</strong>
            <span>{(user.roleIds || []).join(', ') || 'No role'}</span>
            <span className="stage">{user.status}</span>
          </div>
        ))}
      </section>

      <section className="role-panel">
        <h2>Roles</h2>
        {roles.map((role) => (
          <div className="role-row" key={role.id}>
            <strong>{role.name}</strong>
            <span>{(role.permissions || []).length} permissions</span>
          </div>
        ))}
      </section>
    </main>
  );
}
