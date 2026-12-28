import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { requireTenantOwner } from '../middleware/requireTenantOwner.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { builtInRoles, permissionsForCategory, resolvePermissions } from '../modules/permissions.js';

const router = Router();
const tenantGuard = [authenticate, tenantContext, requireTenantMembership];
const ownerGuard = [...tenantGuard, requireTenantOwner];

function auditEmployeeChange(transaction, auditCollection, { action, actorUid, employeeUid, email, roleId, changes }) {
  transaction.set(auditCollection.doc(), {
    action,
    actorUid,
    employeeUid,
    email: email || null,
    roleId: roleId || null,
    changes,
    createdAt: serverTimestamp()
  });
}

router.get('/tenants/:tenantId/users/me', tenantGuard, asyncHandler(async (req, res) => {
  const customRolesSnap = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('roles').get();
  const customRoles = Object.fromEntries(
    customRolesSnap.docs.map((doc) => [doc.id, { id: doc.id, ...doc.data() }])
  );
  res.json({
    uid: req.auth.uid,
    roleIds: req.membership.roleIds || [],
    isBusinessOwner: req.tenant?.ownerUid === req.auth.uid,
    permissions: resolvePermissions(
      req.membership.roleIds || [],
      customRoles,
      req.tenant?.categoryId,
      req.membership.moduleIds
    ),
    moduleIds: Array.isArray(req.membership.moduleIds) ? req.membership.moduleIds : null
  });
}));

router.get('/tenants/:tenantId/users', tenantGuard, requirePermission('users.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('members').get();
  res.json({ users: snapshot.docs.map((doc) => ({ uid: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/invitations', ownerGuard, asyncHandler(async (req, res) => {
  return res.status(410).json({
    error: {
      code: 'EMPLOYEE_INVITATION_FLOW_UPDATED',
      message: 'Employee invitations are no longer sent. Create the account directly from User Management.'
    }
  });
}));

router.patch('/tenants/:tenantId/users/:uid', ownerGuard, asyncHandler(async (req, res) => {
  const roleIds = req.body?.roleIds === undefined ? null : req.body.roleIds;
  const status = req.body?.status;
  if (roleIds === null && status === undefined) {
    return res.status(400).json({ error: { code: 'INVALID_MEMBER_UPDATE', message: 'roleIds or status is required.' } });
  }
  if (roleIds !== null && (!Array.isArray(roleIds) || roleIds.length !== 1
    || typeof roleIds[0] !== 'string' || builtInRoles[roleIds[0]])) {
    return res.status(400).json({ error: { code: 'INVALID_EMPLOYEE_ROLE', message: 'Assign one active custom role created in this workspace.' } });
  }
  if (status !== undefined && !['active', 'disabled', 'deactivated'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_MEMBER_STATUS', message: 'Status is invalid.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const memberRef = tenantRef.collection('members').doc(req.params.uid);
  const platformMembershipRef = db.collection('platformUsers').doc(req.params.uid)
    .collection('memberships').doc(req.tenantId);
  const result = await db.runTransaction(async (transaction) => {
    const memberSnapshot = await transaction.get(memberRef);
    if (!memberSnapshot.exists) {
      const error = new Error('Employee membership was not found.');
      error.status = 404;
      error.code = 'EMPLOYEE_NOT_FOUND';
      throw error;
    }
    const member = memberSnapshot.data();
    if (req.params.uid === req.tenant.ownerUid || (member.roleIds || []).includes('owner')) {
      const error = new Error('The business owner membership cannot be changed here.');
      error.status = 403;
      error.code = 'BUSINESS_OWNER_PROTECTED';
      throw error;
    }
    const nextRoleIds = roleIds || member.roleIds || [];
    const nextRoleId = nextRoleIds[0];
    const roleSnapshot = nextRoleId ? await transaction.get(tenantRef.collection('roles').doc(nextRoleId)) : null;
    const nextStatus = status === undefined ? member.status : (status === 'deactivated' ? 'disabled' : status);
    const roleMustBeActive = roleIds !== null || nextStatus === 'active';
    if (roleMustBeActive && (!roleSnapshot?.exists || roleSnapshot.data()?.active === false)) {
      const error = new Error('The employee must have an active role created in this workspace.');
      error.status = 400;
      error.code = 'INVALID_EMPLOYEE_ROLE';
      throw error;
    }
    const roleChanged = roleIds !== null && roleIds[0] !== member.roleIds?.[0];
    const statusChanged = nextStatus !== member.status;
    if (!roleChanged && !statusChanged) return { roleIds: member.roleIds || [], status: member.status };

    const updates = {
      roleIds: nextRoleIds,
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    };
    transaction.set(memberRef, updates, { merge: true });
    transaction.set(platformMembershipRef, { tenantId: req.tenantId, ...updates }, { merge: true });
    if (roleChanged) {
      auditEmployeeChange(transaction, tenantRef.collection('employeeAudit'), {
        action: 'employee_role_changed',
        actorUid: req.auth.uid,
        employeeUid: req.params.uid,
        email: member.email,
        roleId: nextRoleId,
        changes: { previousRoleId: member.roleIds?.[0] || null, roleId: nextRoleId }
      });
    }
    if (statusChanged) {
      auditEmployeeChange(transaction, tenantRef.collection('employeeAudit'), {
        action: nextStatus === 'active' ? 'employee_activated' : 'employee_deactivated',
        actorUid: req.auth.uid,
        employeeUid: req.params.uid,
        email: member.email,
        roleId: nextRoleId,
        changes: { previousStatus: member.status, status: nextStatus }
      });
    }
    return { roleIds: nextRoleIds, status: nextStatus };
  });
  res.json({ uid: req.params.uid, roleIds: result.roleIds, status: result.status });
}));

router.get('/tenants/:tenantId/roles', tenantGuard, asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('roles').get();
  res.json({
    builtInRoles: Object.values(builtInRoles),
    customRoles: snapshot.docs.map((doc) => ({ id: doc.id, active: doc.data().active !== false, ...doc.data() })),
    permissions: permissionsForCategory(req.tenant?.categoryId)
  });
}));

router.put('/tenants/:tenantId/roles/:roleId', ownerGuard, asyncHandler(async (req, res) => {
  const roleId = req.params.roleId;
  if (!/^[a-z0-9-]{2,64}$/.test(roleId) || builtInRoles[roleId]) {
    return res.status(400).json({ error: { code: 'INVALID_ROLE_ID', message: 'Role ID is invalid.' } });
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
  const allowedPermissions = permissionsForCategory(req.tenant?.categoryId);
  if (!name || (req.body?.active !== undefined && typeof req.body.active !== 'boolean')
    || permissions.some((permission) => !allowedPermissions[permission])) {
    return res.status(400).json({ error: { code: 'INVALID_ROLE', message: 'Role name or permissions are invalid.' } });
  }

  const roleRef = getFirestore().collection('tenants').doc(req.tenantId).collection('roles').doc(roleId);
  const existing = await roleRef.get();
  const active = req.body?.active === undefined ? existing.data()?.active !== false : req.body.active;
  await roleRef.set({
      name,
      permissions,
      active,
      ...(!existing.exists ? { createdAt: serverTimestamp(), createdBy: req.auth.uid } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  res.json({ role: { id: roleId, name, permissions, active } });
}));

export default router;
