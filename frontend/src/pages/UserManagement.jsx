import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import './UserManagement.css';

const emptyEmployee = { fullName: '', email: '', password: '', phone: '', roleId: '', details: '', moduleIds: [] };

function roleIdFromName(name, existingRoles, builtInRoleIds) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'team-role';
  const usedIds = new Set([
    ...existingRoles.map(({ id }) => id),
    ...builtInRoleIds
  ]);
  let candidate = base.length < 2 ? `${base}-role` : base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base.slice(0, 44)}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function errorMessage(cause) {
  return cause.response?.data?.error?.message || cause.message || 'The request could not be completed.';
}

function employeeStatus(status) {
  return status === 'active' ? 'Active' : 'Deactivated';
}

export default function UserManagement() {
  const { tenantId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isOnboardingSetup = searchParams.get('onboarding') === 'complete';
  const [employees, setEmployees] = useState([]);
  const [roles, setRoles] = useState([]);
  const [workspaceModules, setWorkspaceModules] = useState([]);
  const [builtInRoleIds, setBuiltInRoleIds] = useState([]);
  const [permissions, setPermissions] = useState({});
  const [employeeForm, setEmployeeForm] = useState(emptyEmployee);
  const [roleName, setRoleName] = useState('');
  const [rolePermissions, setRolePermissions] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showEmployeeForm, setShowEmployeeForm] = useState(false);
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const permissionKeys = Object.keys(permissions);
  const allPermissionsSelected = permissionKeys.length > 0
    && permissionKeys.every((permission) => rolePermissions.includes(permission));
  const somePermissionsSelected = rolePermissions.length > 0 && !allPermissionsSelected;
  const selectAllPermissionsRef = useRef(null);

  useEffect(() => {
    if (selectAllPermissionsRef.current) {
      selectAllPermissionsRef.current.indeterminate = somePermissionsSelected;
    }
  }, [somePermissionsSelected]);

  async function load() {
    setLoading(true);
    try {
      const [employeeResponse, rolesResponse, modulesResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/employees`),
        api.get(`/tenants/${tenantId}/roles`),
        api.get(`/tenants/${tenantId}/modules/effective`)
      ]);
      setEmployees(employeeResponse.data.employees || []);
      setRoles(rolesResponse.data.customRoles || []);
      setBuiltInRoleIds((rolesResponse.data.builtInRoles || []).map(({ id }) => id));
      setPermissions(rolesResponse.data.permissions || {});
      setWorkspaceModules(modulesResponse.data.modules || []);
      setError('');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [tenantId]);

  const activeRoles = roles.filter((role) => role.active !== false);
  const selectedEmployeeRole = activeRoles.find((role) => role.id === employeeForm.roleId);
  const employeeModuleOptions = selectedEmployeeRole
    ? workspaceModules.filter((module) => module.permissions?.some((permission) => (
      selectedEmployeeRole.permissions?.includes(permission)
    )))
    : [];
  const rows = useMemo(() => employees.filter((employee) => {
    const matchesStatus = statusFilter === 'all' || employee.status === statusFilter;
    const searchText = `${employee.fullName} ${employee.email} ${employee.phone || ''}`.toLowerCase();
    return matchesStatus && searchText.includes(search.trim().toLowerCase());
  }), [employees, search, statusFilter]);

  function selectEmployeeRole(roleId) {
    const role = activeRoles.find((item) => item.id === roleId);
    const hasDashboard = role?.permissions?.includes('dashboard.view')
      && workspaceModules.some((module) => module.id === 'dashboard');
    setEmployeeForm((current) => ({
      ...current,
      roleId,
      moduleIds: hasDashboard ? ['dashboard'] : []
    }));
  }

  function toggleEmployeeModule(moduleId) {
    setEmployeeForm((current) => ({
      ...current,
      moduleIds: current.moduleIds.includes(moduleId)
        ? current.moduleIds.filter((id) => id !== moduleId)
        : [...current.moduleIds, moduleId]
    }));
  }

  async function createEmployee(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.post(`/tenants/${tenantId}/employees`, employeeForm);
      setEmployeeForm(emptyEmployee);
      setShowEmployeeForm(false);
      setSuccess(data.employee.accountReused
        ? `Workspace access created for ${data.employee.email}. They should sign in with their existing password; no email was sent.`
        : `Employee account created for ${data.employee.email}. Share the initial password securely; no email was sent.`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  async function updateEmployee(uid, updates) {
    setBusyId(uid);
    setError('');
    setSuccess('');
    try {
      await api.patch(`/tenants/${tenantId}/employees/${encodeURIComponent(uid)}`, updates);
      setSuccess('Employee access updated.');
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  }

  async function removeEmployee(employee) {
    if (!window.confirm(`Remove ${employee.fullName || employee.email} from this workspace? Their Firebase account will not be deleted.`)) return;
    setBusyId(employee.uid);
    setError('');
    setSuccess('');
    try {
      await api.delete(`/tenants/${tenantId}/employees/${encodeURIComponent(employee.uid)}`);
      setSuccess(`${employee.fullName || employee.email} was removed from this workspace.`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  }

  async function saveRole(event) {
    event.preventDefault();
    const name = roleName.trim();
    if (!name) return;
    const roleId = roleIdFromName(name, roles, builtInRoleIds);
    setBusyId(`role:${roleId}`);
    setError('');
    setSuccess('');
    try {
      await api.put(`/tenants/${tenantId}/roles/${encodeURIComponent(roleId)}`, {
        name,
        permissions: rolePermissions,
        active: true
      });
      setRoleName('');
      setRolePermissions([]);
      setShowRoleForm(false);
      setSuccess(`Role “${name}” created.`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  }

  async function setRoleActive(role, active) {
    setBusyId(`role:${role.id}`);
    setError('');
    setSuccess('');
    try {
      await api.put(`/tenants/${tenantId}/roles/${encodeURIComponent(role.id)}`, {
        name: role.name,
        permissions: role.permissions || [],
        active
      });
      setSuccess(`${role.name} ${active ? 'activated' : 'deactivated'}.`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  }

  return (
    <main className="module-page user-management employee-management">
      <p className="eyebrow">User management</p>
      <div className="employee-page-heading">
        <div>
          <h1>Employees</h1>
          <p>Create employee accounts, assign workspace roles, and manage access.</p>
        </div>
        <button className="employee-primary-button" type="button" onClick={() => {
          if (showEmployeeForm) setEmployeeForm(emptyEmployee);
          setShowEmployeeForm(!showEmployeeForm);
        }}>
          <i className="fa-solid fa-user-plus" aria-hidden="true" />
          Add Employee
        </button>
      </div>

      {isOnboardingSetup && (
        <section className="invite-onboarding">
          <div>
            <h2>Add employees</h2>
            <p>Create employee accounts now, or do this later from employee management.</p>
          </div>
          <button type="button" onClick={() => navigate(`/tenants/${tenantId}/overview`)}>Skip for now</button>
        </section>
      )}

      {error && <p className="setup-error employee-message" role="alert">{error}</p>}
      {success && <p className="invite-success employee-message" role="status">{success}</p>}

      {showEmployeeForm && (
        <section className="employee-form-panel">
          <div className="employee-panel-heading">
            <div><h2>Add Employee</h2><p>Create their sign-in account directly. No invitation email is sent. The password is stored only by Firebase Auth, not in workspace records.</p></div>
            <button type="button" className="employee-text-button" onClick={() => { setEmployeeForm(emptyEmployee); setShowEmployeeForm(false); }}>Close</button>
          </div>
          {activeRoles.length === 0 ? (
            <p className="employee-inline-note">Create an active role below before adding an employee.</p>
          ) : (
            <form className="employee-form" onSubmit={createEmployee}>
              <label>
                <span>Full name *</span>
                <input required minLength="2" maxLength="120" value={employeeForm.fullName} onChange={(event) => setEmployeeForm({ ...employeeForm, fullName: event.target.value })} />
              </label>
              <label>
                <span>Email address *</span>
                <input type="email" required maxLength="254" autoComplete="email" value={employeeForm.email} onChange={(event) => setEmployeeForm({ ...employeeForm, email: event.target.value })} />
              </label>
              <label>
                <span>Initial password (new accounts only) *</span>
                <input type="password" required minLength="6" maxLength="128" autoComplete="new-password" value={employeeForm.password} onChange={(event) => setEmployeeForm({ ...employeeForm, password: event.target.value })} />
              </label>
              <label>
                <span>Phone number *</span>
                <input type="tel" required minLength="5" maxLength="30" value={employeeForm.phone} onChange={(event) => setEmployeeForm({ ...employeeForm, phone: event.target.value })} />
              </label>
              <label>
                <span>Assigned role *</span>
                <select required value={employeeForm.roleId} onChange={(event) => selectEmployeeRole(event.target.value)}>
                  <option value="">Choose an active role</option>
                  {activeRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                </select>
              </label>
              <fieldset className="employee-module-picker">
                <legend>Workspace modules</legend>
                <p>Select which enabled modules this employee can access. Their assigned role still controls what they can do within each module.</p>
                {!selectedEmployeeRole ? (
                  <small>Choose a role to see available modules.</small>
                ) : employeeModuleOptions.length === 0 ? (
                  <small>This role has no permissions for the enabled workspace modules.</small>
                ) : (
                  <div className="employee-module-grid">
                    {employeeModuleOptions.map((module) => (
                      <label key={module.id}>
                        <input
                          type="checkbox"
                          checked={employeeForm.moduleIds.includes(module.id)}
                          onChange={() => toggleEmployeeModule(module.id)}
                        />
                        <span>{module.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
              <label className="employee-details-field">
                <span>Optional employee details</span>
                <textarea rows="3" maxLength="2000" placeholder="Job title, department, or other notes" value={employeeForm.details} onChange={(event) => setEmployeeForm({ ...employeeForm, details: event.target.value })} />
              </label>
              <div className="employee-form-actions">
                <button type="button" className="employee-secondary-button" onClick={() => { setEmployeeForm(emptyEmployee); setShowEmployeeForm(false); }}>Cancel</button>
                <button type="submit" className="employee-primary-button" disabled={submitting || activeRoles.length === 0}>
                  {submitting ? 'Creating account…' : 'Create employee'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="employee-table-panel">
        <div className="employee-panel-heading">
          <div><h2>Team members</h2><p>Employee accounts and workspace access.</p></div>
          <div className="employee-filters">
            <input type="search" aria-label="Search employees" placeholder="Search employees" value={search} onChange={(event) => setSearch(event.target.value)} />
            <select aria-label="Filter employees by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="deactivated">Deactivated</option>
            </select>
          </div>
        </div>
        {loading ? <p className="employee-empty">Loading employees…</p> : rows.length === 0 ? (
          <p className="employee-empty">{search || statusFilter !== 'all' ? 'No employees match your search or filter.' : 'No employees have been added yet.'}</p>
        ) : (
          <div className="employee-table-wrap">
            <div className="employee-table employee-table-header" aria-hidden="true">
              <span>Employee</span><span>Contact</span><span>Role</span><span>Status</span><span>Actions</span>
            </div>
            {rows.map((row) => {
              const role = roles.find((item) => item.id === row.roleIds?.[0]);
              const isBusy = busyId === row.uid || busyId === `role:${role?.id}`;
              return (
                <div className="employee-table employee-row" key={row.uid}>
                  <div className="employee-name-cell">
                    <strong>{row.fullName || 'Employee'}</strong>
                    {row.details && <small>{row.details}</small>}
                  </div>
                  <div className="employee-contact-cell"><span>{row.email}</span>{row.phone && <small>{row.phone}</small>}</div>
                  <div className="employee-role-cell">
                    <select
                      aria-label={`Role for ${row.fullName || row.email}`}
                      value={row.roleIds?.[0] || ''}
                      disabled={isBusy}
                      onChange={(event) => updateEmployee(row.uid, { roleId: event.target.value })}
                    >
                      {role && role.active === false && <option value={role.id} disabled>{role.name} (inactive)</option>}
                      {activeRoles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </div>
                  <span className={`employee-status ${row.status}`}>{employeeStatus(row.status)}</span>
                  <div className="employee-actions">
                    <button type="button" className="employee-secondary-button" disabled={isBusy} onClick={() => updateEmployee(row.uid, { status: row.status === 'active' ? 'deactivated' : 'active' })}>
                      {row.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                    <button type="button" className="employee-danger-button" disabled={isBusy} onClick={() => removeEmployee(row)}>Remove</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="employee-role-panel">
        <div className="employee-panel-heading">
          <div><h2>Workspace roles</h2><p>Only active roles created in this workspace can be assigned to employees.</p></div>
          <button className="employee-secondary-button" type="button" onClick={() => setShowRoleForm((visible) => !visible)}>
            {showRoleForm ? 'Close' : 'Create role'}
          </button>
        </div>
        {showRoleForm && (
          <form className="employee-role-form" onSubmit={saveRole}>
            <label><span>Role name *</span><input required maxLength="80" value={roleName} onChange={(event) => setRoleName(event.target.value)} /></label>
            <fieldset>
              <legend>Permissions</legend>
              <label className="employee-select-all">
                <input
                  ref={selectAllPermissionsRef}
                  type="checkbox"
                  checked={allPermissionsSelected}
                  onChange={(event) => setRolePermissions(event.target.checked ? permissionKeys : [])}
                />
                <span>Select all permissions</span>
              </label>
              <div className="employee-permission-grid">
                {Object.entries(permissions).map(([permission, label]) => (
                  <label key={permission}>
                    <input
                      type="checkbox"
                      checked={rolePermissions.includes(permission)}
                      onChange={(event) => setRolePermissions((current) => (
                        event.target.checked
                          ? [...current, permission]
                          : current.filter((item) => item !== permission)
                      ))}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" className="employee-primary-button" disabled={!roleName.trim() || busyId.startsWith('role:')}>Create role</button>
          </form>
        )}
        <div className="employee-role-list">
          {roles.length === 0 ? <p className="employee-empty">No custom roles created yet.</p> : roles.map((role) => (
            <div className="employee-role-row" key={role.id}>
              <div><strong>{role.name}</strong><small>{(role.permissions || []).length} permissions</small></div>
              <span className={`employee-status ${role.active === false ? 'deactivated' : 'active'}`}>{role.active === false ? 'Inactive' : 'Active'}</span>
              <button type="button" className="employee-secondary-button" disabled={busyId === `role:${role.id}`} onClick={() => setRoleActive(role, role.active === false)}>
                {role.active === false ? 'Activate' : 'Deactivate'}
              </button>
            </div>
          ))}
        </div>
      </section>
      {isOnboardingSetup && <button className="invite-continue" type="button" onClick={() => navigate(`/tenants/${tenantId}/overview`)}>Continue to workspace</button>}
    </main>
  );
}
