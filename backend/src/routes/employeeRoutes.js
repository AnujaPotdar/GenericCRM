import { createHash } from 'node:crypto';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireTenantOwner } from '../middleware/requireTenantOwner.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { getFirestore, initializeFirebase, serverTimestamp } from '../config/firebase.js';
import { builtInRoles } from '../modules/permissions.js';
import { getIncompatibleIndustryModules, moduleCatalog } from '../modules/catalog.js';

const router = Router();
const tenantGuard = [authenticate, tenantContext, requireTenantMembership];
const ownerGuard = [...tenantGuard, requireTenantOwner];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const employeeRoleIdPattern = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])$/;

function requestError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function toDate(value) {
  if (value?.toDate) return value.toDate();
  if (value instanceof Date) return value;
  return value ? new Date(value) : null;
}

function toIso(value) {
  return toDate(value)?.toISOString() || null;
}

function getTenantCollections(tenantId) {
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(tenantId);
  return {
    db,
    tenantRef,
    members: tenantRef.collection('members'),
    invitations: tenantRef.collection('employeeInvitations'),
    roles: tenantRef.collection('roles'),
    audit: tenantRef.collection('employeeAudit')
  };
}

function serializeEmployee(snapshot) {
  const employee = snapshot.data();
  return {
    uid: snapshot.id,
    fullName: employee.fullName || '',
    email: employee.email || '',
    phone: employee.phone || '',
    details: employee.details || '',
    roleIds: employee.roleIds || [],
    moduleIds: Array.isArray(employee.moduleIds) ? employee.moduleIds : null,
    status: employee.status === 'active' ? 'active' : 'deactivated',
    joinedAt: toIso(employee.joinedAt)
  };
}

function invitationTokenRef(db, hash) {
  return db.collection('employeeInvitationTokens').doc(hash);
}

function appendAudit(transaction, auditCollection, { action, actorUid, employeeUid = null, invitationId = null, email, roleId = null, changes = {} }) {
  transaction.set(auditCollection.doc(), {
    action,
    actorUid,
    employeeUid,
    invitationId,
    email: email || null,
    roleId,
    changes,
    createdAt: serverTimestamp()
  });
}

export function validateEmployeeInput(body) {
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
  const roleId = typeof body?.roleId === 'string' ? body.roleId.trim() : '';
  const details = typeof body?.details === 'string' ? body.details.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const moduleIds = body?.moduleIds === undefined ? null : body.moduleIds;
  if (fullName.length < 2 || fullName.length > 120) {
    return { error: { code: 'INVALID_EMPLOYEE_NAME', message: 'Employee name must contain 2 to 120 characters.' } };
  }
  if (email.length > 254 || !emailPattern.test(email)) {
    return { error: { code: 'INVALID_EMAIL', message: 'Enter a valid employee email address.' } };
  }
  if (password.length < 6 || password.length > 128) {
    return { error: { code: 'INVALID_PASSWORD', message: 'Employee password must contain 6 to 128 characters.' } };
  }
  if (phone.length > 30 || !/^\+?[\d\s().-]{5,29}$/.test(phone)) {
    return { error: { code: 'INVALID_PHONE', message: 'Enter a valid employee phone number.' } };
  }
  if (!employeeRoleIdPattern.test(roleId) || builtInRoles[roleId]) {
    return { error: { code: 'INVALID_EMPLOYEE_ROLE', message: 'Select an active workspace role for this employee.' } };
  }
  if (details.length > 2000) {
    return { error: { code: 'EMPLOYEE_DETAILS_TOO_LONG', message: 'Employee details must be 2,000 characters or fewer.' } };
  }
  if (moduleIds !== null && (!Array.isArray(moduleIds) || moduleIds.some((moduleId) => (
    typeof moduleId !== 'string' || !/^[a-z0-9-]{2,64}$/.test(moduleId)
  )))) {
    return { error: { code: 'INVALID_EMPLOYEE_MODULES', message: 'Choose valid workspace modules for this employee.' } };
  }
  return {
    value: {
      fullName,
      email,
      emailLower: email,
      phone,
      roleId,
      details,
      password,
      moduleIds: moduleIds === null ? null : [...new Set(moduleIds)]
    }
  };
}

export function resolveEmployeeModuleIds(selectedModuleIds, enabledModuleIds, rolePermissions, categoryId) {
  const enabled = new Set([...enabledModuleIds, 'dashboard']);
  const permittedModuleIds = [...enabled].filter((moduleId) => (
    moduleCatalog[moduleId]?.permissions?.some((permission) => rolePermissions.includes(permission))
    && getIncompatibleIndustryModules([moduleId], categoryId).length === 0
  ));
  const moduleIds = selectedModuleIds === null ? permittedModuleIds : selectedModuleIds;
  if (moduleIds.some((moduleId) => !permittedModuleIds.includes(moduleId))) {
    throw requestError(400, 'INVALID_EMPLOYEE_MODULES', "Select only enabled modules allowed by the employee's assigned role.");
  }
  return moduleIds;
}

export async function createOrReuseEmployeeAccount(firebaseAuth, employee, password) {
  try {
    return {
      account: await firebaseAuth.createUser({
        email: employee.email,
        password,
        displayName: employee.fullName
      }),
      created: true
    };
  } catch (error) {
    if (error.code === 'auth/invalid-password') {
      throw requestError(400, 'INVALID_PASSWORD', 'Employee password must contain at least 6 characters.');
    }
    if (error.code !== 'auth/email-already-exists') throw error;
  }

  const account = await firebaseAuth.getUserByEmail(employee.email);
  if (account.disabled) {
    throw requestError(409, 'EMPLOYEE_ACCOUNT_DISABLED', 'The existing account is disabled and cannot be added to this workspace.');
  }
  return { account, created: false };
}

router.get('/tenants/:tenantId/employees', ownerGuard, asyncHandler(async (req, res) => {
  const { members } = getTenantCollections(req.tenantId);
  const membersSnapshot = await members.get();
  const employees = membersSnapshot.docs
    .filter((snapshot) => snapshot.id !== req.tenant.ownerUid && !(snapshot.data().roleIds || []).includes('owner'))
    .map(serializeEmployee);
  res.json({ employees });
}));

router.post('/tenants/:tenantId/employees', ownerGuard, asyncHandler(async (req, res) => {
  const validated = validateEmployeeInput(req.body);
  if (validated.error) return res.status(400).json({ error: validated.error });
  const { password, ...employee } = validated.value;
  const { db, members, invitations, roles, audit } = getTenantCollections(req.tenantId);
  const firebaseAuth = initializeFirebase().auth();
  let account;
  let accountCreated = false;
  ({ account, created: accountCreated } = await createOrReuseEmployeeAccount(firebaseAuth, employee, password));

  const memberRef = members.doc(account.uid);
  const platformMembershipRef = db.collection('platformUsers').doc(account.uid)
    .collection('memberships').doc(req.tenantId);
  const roleRef = roles.doc(employee.roleId);
  const modulesRef = db.collection('tenants').doc(req.tenantId).collection('modules');
  const memberQuery = members.where('emailLower', '==', employee.email);
  let assignedModuleIds = [];
  try {
    assignedModuleIds = await db.runTransaction(async (transaction) => {
      const [roleSnapshot, memberSnapshot, platformMembershipSnapshot, matchingMembers, matchingInvitations, modulesSnapshot] = await Promise.all([
        transaction.get(roleRef),
        transaction.get(memberRef),
        transaction.get(platformMembershipRef),
        transaction.get(memberQuery),
        transaction.get(invitations.where('emailLower', '==', employee.email)),
        transaction.get(modulesRef)
      ]);
      if (!roleSnapshot.exists || roleSnapshot.data()?.active === false) {
        throw requestError(400, 'INVALID_EMPLOYEE_ROLE', 'The selected role is unavailable. Choose an active role created in this workspace.');
      }
      if (memberSnapshot.exists || platformMembershipSnapshot.exists
        || matchingMembers.docs.length > 0) {
        throw requestError(409, 'EMPLOYEE_MEMBERSHIP_EXISTS', 'This person already has a membership in this workspace.');
      }

      const enabledModuleIds = modulesSnapshot.docs
        .filter((snapshot) => snapshot.data()?.enabled)
        .map((snapshot) => snapshot.id);
      const moduleIds = resolveEmployeeModuleIds(
        employee.moduleIds,
        enabledModuleIds,
        roleSnapshot.data().permissions || [],
        req.tenant?.categoryId
      );

      const timestamp = serverTimestamp();
      for (const invitationSnapshot of matchingInvitations.docs) {
        const invitation = invitationSnapshot.data();
        if (invitation.status !== 'pending') continue;
        if (invitation.tokenHash) transaction.delete(invitationTokenRef(db, invitation.tokenHash));
        transaction.update(invitationSnapshot.ref, {
          status: 'cancelled',
          tokenHash: null,
          cancelledAt: timestamp,
          cancelledBy: req.auth.uid,
          updatedAt: timestamp
        });
        appendAudit(transaction, audit, {
          action: 'invitation_cancelled',
          actorUid: req.auth.uid,
          invitationId: invitationSnapshot.id,
          email: invitation.email,
          roleId: invitation.roleId,
          changes: { reason: 'replaced_by_direct_employee_creation' }
        });
      }

      transaction.create(memberRef, {
        uid: account.uid,
        ...employee,
        roleIds: [employee.roleId],
        moduleIds,
        status: 'active',
        joinedAt: timestamp,
        updatedAt: timestamp
      });
      transaction.create(platformMembershipRef, {
        tenantId: req.tenantId,
        roleIds: [employee.roleId],
        moduleIds,
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp
      });
      appendAudit(transaction, audit, {
        action: 'employee_created',
        actorUid: req.auth.uid,
        employeeUid: account.uid,
        email: employee.email,
        roleId: employee.roleId
      });
      return moduleIds;
    });
  } catch (error) {
    if (accountCreated) {
      try {
        await firebaseAuth.deleteUser(account.uid);
      } catch (cleanupError) {
        console.error('Could not remove an employee account after workspace setup failed.', {
          uid: account.uid,
          code: cleanupError.code || 'UNKNOWN'
        });
        throw requestError(500, 'EMPLOYEE_PROVISIONING_INCOMPLETE', 'The employee account was created but workspace setup failed. Contact support before retrying.');
      }
    }
    throw error;
  }
  res.status(201).json({
    employee: {
      uid: account.uid,
      fullName: employee.fullName,
      email: employee.email,
      phone: employee.phone,
      details: employee.details,
      roleIds: [employee.roleId],
      moduleIds: assignedModuleIds,
      accountReused: !accountCreated,
      status: 'active'
    }
  });
}));

router.patch('/tenants/:tenantId/employees/:uid', ownerGuard, asyncHandler(async (req, res) => {
  const roleId = req.body?.roleId === undefined ? undefined : String(req.body.roleId).trim();
  const status = req.body?.status;
  if (roleId === undefined && status === undefined) {
    return res.status(400).json({ error: { code: 'INVALID_EMPLOYEE_UPDATE', message: 'An employee role or status change is required.' } });
  }
  if (roleId !== undefined && !employeeRoleIdPattern.test(roleId)) {
    return res.status(400).json({ error: { code: 'INVALID_EMPLOYEE_ROLE', message: 'Select an active workspace role.' } });
  }
  if (status !== undefined && !['active', 'deactivated'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_EMPLOYEE_STATUS', message: 'Employee status must be active or deactivated.' } });
  }

  const { db, members, roles, audit } = getTenantCollections(req.tenantId);
  const memberRef = members.doc(req.params.uid);
  const platformMembershipRef = db.collection('platformUsers').doc(req.params.uid)
    .collection('memberships').doc(req.tenantId);
  const result = await db.runTransaction(async (transaction) => {
    const [memberSnapshot, platformMembershipSnapshot] = await Promise.all([
      transaction.get(memberRef),
      transaction.get(platformMembershipRef)
    ]);
    if (!memberSnapshot.exists) throw requestError(404, 'EMPLOYEE_NOT_FOUND', 'Employee membership was not found.');
    const member = memberSnapshot.data();
    if (req.params.uid === req.tenant.ownerUid || (member.roleIds || []).includes('owner')) {
      throw requestError(403, 'BUSINESS_OWNER_PROTECTED', 'The business owner membership cannot be changed here.');
    }
    const nextRoleIds = roleId === undefined ? (member.roleIds || []) : [roleId];
    const nextRoleId = nextRoleIds[0];
    const roleSnapshot = nextRoleId ? await transaction.get(roles.doc(nextRoleId)) : null;
    const roleMustBeActive = roleId !== undefined || status === 'active';
    if (roleMustBeActive && (!roleSnapshot?.exists || roleSnapshot.data()?.active === false)) {
      throw requestError(400, 'INVALID_EMPLOYEE_ROLE', 'The employee must have an active role created in this workspace.');
    }
    const nextStatus = status === undefined ? member.status : (status === 'active' ? 'active' : 'disabled');
    const roleChanged = roleId !== undefined && roleId !== member.roleIds?.[0];
    const statusChanged = nextStatus !== member.status;
    if (!roleChanged && !statusChanged) return { member, changed: false };

    const updates = {
      roleIds: nextRoleIds,
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    };
    transaction.set(memberRef, updates, { merge: true });
    transaction.set(platformMembershipRef, {
      tenantId: req.tenantId,
      ...updates
    }, { merge: true });
    if (roleChanged) {
      appendAudit(transaction, audit, {
        action: 'employee_role_changed',
        actorUid: req.auth.uid,
        employeeUid: req.params.uid,
        email: member.email,
        roleId: nextRoleId,
        changes: { previousRoleId: member.roleIds?.[0] || null, roleId: nextRoleId }
      });
    }
    if (statusChanged) {
      appendAudit(transaction, audit, {
        action: nextStatus === 'active' ? 'employee_activated' : 'employee_deactivated',
        actorUid: req.auth.uid,
        employeeUid: req.params.uid,
        email: member.email,
        roleId: nextRoleId,
        changes: { previousStatus: member.status, status: nextStatus }
      });
    }
    return { member: { ...member, ...updates }, changed: true };
  });
  res.json({
    employee: {
      uid: req.params.uid,
      roleIds: result.member.roleIds || [],
      status: result.member.status === 'active' ? 'active' : 'deactivated'
    }
  });
}));

router.delete('/tenants/:tenantId/employees/:uid', ownerGuard, asyncHandler(async (req, res) => {
  const { db, members, audit } = getTenantCollections(req.tenantId);
  const memberRef = members.doc(req.params.uid);
  const platformMembershipRef = db.collection('platformUsers').doc(req.params.uid)
    .collection('memberships').doc(req.tenantId);
  await db.runTransaction(async (transaction) => {
    const memberSnapshot = await transaction.get(memberRef);
    if (!memberSnapshot.exists) throw requestError(404, 'EMPLOYEE_NOT_FOUND', 'Employee membership was not found.');
    const member = memberSnapshot.data();
    if (req.params.uid === req.tenant.ownerUid || (member.roleIds || []).includes('owner')) {
      throw requestError(403, 'BUSINESS_OWNER_PROTECTED', 'The business owner membership cannot be removed.');
    }
    transaction.delete(memberRef);
    transaction.delete(platformMembershipRef);
    appendAudit(transaction, audit, {
      action: 'employee_removed',
      actorUid: req.auth.uid,
      employeeUid: req.params.uid,
      email: member.email,
      roleId: member.roleIds?.[0] || null
    });
  });
  res.status(204).end();
}));

router.post('/employee-invitations/accept', authenticate, asyncHandler(async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const email = typeof req.auth.email === 'string' ? req.auth.email.trim().toLowerCase() : '';
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return res.status(400).json({ error: { code: 'INVALID_INVITATION_TOKEN', message: 'Invitation link is invalid.' } });
  }
  if (!email) {
    return res.status(403).json({ error: { code: 'INVITATION_EMAIL_REQUIRED', message: 'Sign in with the invited email address.' } });
  }
  const db = getFirestore();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const tokenRef = invitationTokenRef(db, tokenHash);
  const result = await db.runTransaction(async (transaction) => {
    const tokenSnapshot = await transaction.get(tokenRef);
    if (!tokenSnapshot.exists) throw requestError(404, 'INVITATION_NOT_FOUND', 'Invitation link is invalid, expired, or already used.');
    const tokenRecord = tokenSnapshot.data();
    const tenantRef = db.collection('platformTenants').doc(tokenRecord.tenantId);
    const tenantCollection = db.collection('tenants').doc(tokenRecord.tenantId);
    const invitationRef = tenantCollection.collection('employeeInvitations').doc(tokenRecord.invitationId);
    const invitationSnapshot = await transaction.get(invitationRef);
    if (!invitationSnapshot.exists) throw requestError(404, 'INVITATION_NOT_FOUND', 'Invitation link is invalid or expired.');
    const invitation = invitationSnapshot.data();
    if (invitation.emailLower !== email) {
      throw requestError(403, 'INVITATION_EMAIL_MISMATCH', 'Sign in with the email address that received this invitation.');
    }
    if (invitation.status !== 'pending' || invitation.tokenHash !== tokenHash) {
      throw requestError(410, 'INVITATION_INACTIVE', 'This invitation is no longer active. Ask the business owner to add your account directly.');
    }
    const expiry = toDate(invitation.expiresAt);
    if (!expiry || expiry <= new Date()) {
      transaction.update(invitationRef, { status: 'expired', tokenHash: null, updatedAt: serverTimestamp() });
      transaction.delete(tokenRef);
      appendAudit(transaction, tenantCollection.collection('employeeAudit'), {
        action: 'invitation_expired',
        actorUid: req.auth.uid,
        invitationId: invitationRef.id,
        email,
        roleId: invitation.roleId
      });
      return { error: { status: 410, code: 'INVITATION_EXPIRED', message: 'This invitation has expired. Ask the business owner to add your account directly.' } };
    }
    const tenantSnapshot = await transaction.get(tenantRef);
    const roleRef = tenantCollection.collection('roles').doc(invitation.roleId);
    const memberRef = tenantCollection.collection('members').doc(req.auth.uid);
    const platformMembershipRef = db.collection('platformUsers').doc(req.auth.uid)
      .collection('memberships').doc(tokenRecord.tenantId);
    const [roleSnapshot, memberSnapshot, platformMembershipSnapshot] = await Promise.all([
      transaction.get(roleRef),
      transaction.get(memberRef),
      transaction.get(platformMembershipRef)
    ]);
    if (!tenantSnapshot.exists || tenantSnapshot.data()?.status !== 'active') {
      throw requestError(404, 'INVITATION_WORKSPACE_UNAVAILABLE', 'This workspace is no longer active.');
    }
    if (!roleSnapshot.exists || roleSnapshot.data()?.active === false) {
      throw requestError(409, 'INVITATION_ROLE_INACTIVE', 'The assigned role is no longer active. Ask the business owner to add your account directly.');
    }
    if (memberSnapshot.exists || platformMembershipSnapshot.exists) {
      throw requestError(409, 'EMPLOYEE_MEMBERSHIP_EXISTS', 'This account already has a membership in this workspace.');
    }
    const timestamp = serverTimestamp();
    const membership = {
      tenantId: tokenRecord.tenantId,
      roleIds: [invitation.roleId],
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp
    };
    transaction.create(memberRef, {
      uid: req.auth.uid,
      fullName: invitation.fullName,
      email,
      emailLower: email,
      phone: invitation.phone,
      details: invitation.details || '',
      roleIds: [invitation.roleId],
      status: 'active',
      joinedAt: timestamp,
      updatedAt: timestamp
    });
    transaction.create(platformMembershipRef, membership);
    transaction.update(invitationRef, {
      status: 'accepted',
      tokenHash: null,
      acceptedBy: req.auth.uid,
      acceptedAt: timestamp,
      updatedAt: timestamp
    });
    transaction.delete(tokenRef);
    appendAudit(transaction, tenantCollection.collection('employeeAudit'), {
      action: 'employee_created',
      actorUid: req.auth.uid,
      employeeUid: req.auth.uid,
      invitationId: invitationRef.id,
      email,
      roleId: invitation.roleId
    });
    return { tenantId: tokenRecord.tenantId };
  });
  if (result.error) throw requestError(result.error.status, result.error.code, result.error.message);
  res.json({ tenantId: result.tenantId, status: 'accepted' });
}));

export default router;
