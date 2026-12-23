import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { builtInRoles, permissionCatalog, resolvePermissions } from '../modules/permissions.js';

const router = Router();
const tenantGuard = [authenticate, tenantContext, requireTenantMembership];

router.get('/tenants/:tenantId/users/me', tenantGuard, asyncHandler(async (req, res) => {
  const customRolesSnap = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('roles').get();
  const customRoles = Object.fromEntries(
    customRolesSnap.docs.map((doc) => [doc.id, { id: doc.id, ...doc.data() }])
  );
  res.json({
    uid: req.auth.uid,
    roleIds: req.membership.roleIds || [],
    permissions: resolvePermissions(req.membership.roleIds || [], customRoles)
  });
}));

router.get('/tenants/:tenantId/users', tenantGuard, requirePermission('users.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('members').get();
  res.json({ users: snapshot.docs.map((doc) => ({ uid: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/invitations', tenantGuard, requirePermission('users.invite'), asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const roleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds.slice(0, 10) : [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: { code: 'INVALID_EMAIL', message: 'A valid invitation email is required.' } });
  }

  const db = getFirestore();
  const invitationId = `${Date.now()}-${Buffer.from(email).toString('base64url').slice(0, 16)}`;
  await db.collection('tenants').doc(req.tenantId).collection('invitations').doc(invitationId).set({
    email,
    roleIds,
    status: 'pending',
    invitedBy: req.auth.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  res.status(201).json({ invitation: { id: invitationId, email, roleIds, status: 'pending' } });
}));

router.patch('/tenants/:tenantId/users/:uid', tenantGuard, requirePermission('users.manage'), asyncHandler(async (req, res) => {
  const roleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds.slice(0, 10) : null;
  const status = req.body?.status;
  if (roleIds === null && status === undefined) {
    return res.status(400).json({ error: { code: 'INVALID_MEMBER_UPDATE', message: 'roleIds or status is required.' } });
  }
  if (status !== undefined && !['active', 'disabled'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_MEMBER_STATUS', message: 'Status is invalid.' } });
  }

  const updates = { updatedAt: serverTimestamp(), updatedBy: req.auth.uid };
  if (roleIds !== null) updates.roleIds = roleIds;
  if (status !== undefined) updates.status = status;
  await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('members').doc(req.params.uid)
    .set(updates, { merge: true });
  res.json({ uid: req.params.uid, ...updates });
}));

router.get('/tenants/:tenantId/roles', tenantGuard, asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('roles').get();
  res.json({
    builtInRoles: Object.values(builtInRoles),
    customRoles: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    permissions: permissionCatalog
  });
}));

router.put('/tenants/:tenantId/roles/:roleId', tenantGuard, requirePermission('roles.manage'), asyncHandler(async (req, res) => {
  const roleId = req.params.roleId;
  if (!/^[a-z0-9-]{2,64}$/.test(roleId)) {
    return res.status(400).json({ error: { code: 'INVALID_ROLE_ID', message: 'Role ID is invalid.' } });
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
  if (!name || permissions.some((permission) => !permissionCatalog[permission])) {
    return res.status(400).json({ error: { code: 'INVALID_ROLE', message: 'Role name or permissions are invalid.' } });
  }

  await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('roles').doc(roleId)
    .set({
      name,
      permissions,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  res.json({ role: { id: roleId, name, permissions } });
}));

export default router;
