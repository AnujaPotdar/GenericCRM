import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, initializeFirebase, serverTimestamp } from '../config/firebase.js';
import { subscriptionPlans } from '../modules/subscriptions.js';
import { getIncompatibleIndustryModules, moduleCatalog, resolveModuleDependencies } from '../modules/catalog.js';
import { isWorkspaceThemeId } from '../modules/workspaceThemes.js';
import { isPlatformAdmin } from '../modules/platformAdmin.js';
import { businessCategoryCatalog } from '../modules/businessRegistration.js';

const router = Router();
const guarded = [authenticate, requirePlatformAdmin];
const tenantIdPattern = /^[a-z0-9][a-z0-9-]{2,127}$/;
const builtInCategoryIds = new Set(businessCategoryCatalog.map(({ id }) => id));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hexColorPattern = /^#[0-9a-f]{6}$/i;

function createTenantDeletionError(tenantId, stage, cause) {
  console.error('Platform tenant deletion failed.', {
    tenantId,
    stage,
    code: cause.code || 'UNKNOWN',
    message: cause.message
  });
  const error = new Error(`Workspace deletion failed during: ${stage}.`);
  error.status = 500;
  error.code = 'TENANT_DELETE_FAILED';
  error.publicMessage = error.message;
  error.cause = cause;
  return error;
}

async function runTenantDeletionStep(tenantId, stage, operation) {
  try {
    return await operation();
  } catch (cause) {
    throw createTenantDeletionError(tenantId, stage, cause);
  }
}

router.post('/platform/tenants', guarded, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const tenantId = typeof body.tenantId === 'string' ? body.tenantId.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const ownerEmail = typeof body.ownerEmail === 'string' ? body.ownerEmail.trim().toLowerCase() : '';
  const categoryId = body.categoryId;
  const planId = body.planId || 'starter';
  const moduleIds = Array.isArray(body.moduleIds) ? [...new Set(body.moduleIds)] : [];
  const branding = body.branding || {};
  const profile = body.profile || {};

  if (!tenantIdPattern.test(tenantId)) {
    return res.status(400).json({ error: { code: 'INVALID_TENANT_ID', message: 'Workspace ID must contain 3-128 lowercase letters, numbers or hyphens.' } });
  }
  if (name.length < 2 || name.length > 120) {
    return res.status(400).json({ error: { code: 'INVALID_TENANT_NAME', message: 'Business name must contain 2-120 characters.' } });
  }
  if (!emailPattern.test(ownerEmail)) {
    return res.status(400).json({ error: { code: 'INVALID_OWNER_EMAIL', message: 'A valid client owner email is required.' } });
  }
  let isCustomCategory = false;
  if (!builtInCategoryIds.has(categoryId) && typeof categoryId === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryId)) {
    isCustomCategory = (await getFirestore().collection('platformBusinessCategories').doc(categoryId).get()).exists;
  }
  if (!builtInCategoryIds.has(categoryId) && !isCustomCategory) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Business category is invalid.' } });
  }
  if (!Object.prototype.hasOwnProperty.call(subscriptionPlans, planId)) {
    return res.status(400).json({ error: { code: 'INVALID_PLAN', message: 'Subscription plan is invalid.' } });
  }
  if (moduleIds.some((moduleId) => (
    typeof moduleId !== 'string' || !Object.prototype.hasOwnProperty.call(moduleCatalog, moduleId)
  ))) {
    return res.status(400).json({ error: { code: 'INVALID_MODULES', message: 'One or more selected modules are invalid.' } });
  }
  const incompatibleModules = getIncompatibleIndustryModules(moduleIds, categoryId);
  if (incompatibleModules.length) {
    return res.status(400).json({
      error: {
        code: 'MODULE_CATEGORY_MISMATCH',
        message: 'Industry modules must match the selected business category.',
        details: incompatibleModules
      }
    });
  }

  const enabledModules = new Set(['dashboard', ...moduleIds]);
  const missingDependencies = resolveModuleDependencies([...enabledModules]);
  if (missingDependencies.length) {
    return res.status(400).json({
      error: {
        code: 'MODULE_DEPENDENCIES_REQUIRED',
        message: 'Select the required modules before provisioning this workspace.',
        details: missingDependencies
      }
    });
  }
  if (!hexColorPattern.test(branding.primaryColor || '') || !hexColorPattern.test(branding.secondaryColor || '')) {
    return res.status(400).json({ error: { code: 'INVALID_BRANDING_COLOR', message: 'Brand colors must use six-digit hex format.' } });
  }
  const themeId = branding.themeId || 'ember';
  if (!isWorkspaceThemeId(themeId)) {
    return res.status(400).json({ error: { code: 'INVALID_BRANDING_THEME', message: 'Workspace color theme is invalid.' } });
  }

  const db = getFirestore();
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const tenantRef = db.collection('platformTenants').doc(tenantId);
  const profileRef = db.collection('tenants').doc(tenantId).collection('config').doc('profile');
  const brandingRef = db.collection('tenants').doc(tenantId).collection('config').doc('branding');
  const invitationRef = db.collection('platformInvitations').doc(tokenHash);
  const timestamp = serverTimestamp();

  await db.runTransaction(async (transaction) => {
    const [existingTenant, existingInvitation] = await Promise.all([
      transaction.get(tenantRef),
      transaction.get(invitationRef)
    ]);
    if (existingTenant.exists) {
      const error = new Error('Workspace ID is already in use.');
      error.status = 409;
      error.code = 'TENANT_EXISTS';
      throw error;
    }
    if (existingInvitation.exists) {
      const error = new Error('Could not create a unique invitation. Please try again.');
      error.status = 409;
      error.code = 'INVITATION_COLLISION';
      throw error;
    }

    transaction.set(tenantRef, {
      id: tenantId,
      name,
      categoryId,
      ownerUid: null,
      ownerEmail,
      branding: {
        themeId,
        primaryColor: branding.primaryColor,
        secondaryColor: branding.secondaryColor,
        logoUrl: typeof branding.logoUrl === 'string' ? branding.logoUrl.trim().slice(0, 500) : ''
      },
      status: 'active',
      onboardingStatus: 'completed',
      setupStatus: 'invitation_pending',
      planId,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    transaction.set(profileRef, {
      name,
      email: ownerEmail,
      phone: typeof profile.phone === 'string' ? profile.phone.trim().slice(0, 40) : '',
      address: typeof profile.address === 'string' ? profile.address.trim().slice(0, 300) : '',
      currency: typeof profile.currency === 'string' ? profile.currency.trim().slice(0, 12) : 'USD',
      timezone: typeof profile.timezone === 'string' ? profile.timezone.trim().slice(0, 80) : 'UTC',
      updatedAt: timestamp,
      updatedBy: req.auth.uid
    });
    transaction.set(brandingRef, {
      themeId,
      primaryColor: branding.primaryColor,
      secondaryColor: branding.secondaryColor,
      logoUrl: typeof branding.logoUrl === 'string' ? branding.logoUrl.trim().slice(0, 500) : '',
      updatedAt: timestamp,
      updatedBy: req.auth.uid
    });
    for (const moduleId of Object.keys(moduleCatalog)) {
      transaction.set(
        db.collection('tenants').doc(tenantId).collection('modules').doc(moduleId),
        {
          enabled: enabledModules.has(moduleId),
          configuration: {},
          updatedAt: timestamp,
          updatedBy: req.auth.uid
        }
      );
    }
    transaction.set(invitationRef, {
      tenantId,
      email: ownerEmail,
      status: 'pending',
      invitedBy: req.auth.uid,
      createdAt: timestamp,
      expiresAt
    });
  });

  const appBaseUrl = process.env.APP_BASE_URL || req.get('origin') || 'http://localhost:5173';
  const acceptUrl = new URL('/accept-invitation', appBaseUrl);
  acceptUrl.searchParams.set('token', token);

  res.status(201).json({
    tenant: { id: tenantId, name, categoryId, status: 'active', planId, setupStatus: 'invitation_pending' },
    invitation: { email: ownerEmail, acceptUrl: acceptUrl.toString(), expiresAt: expiresAt.toISOString() }
  });
}));

router.get('/platform/subscriptions', guarded, (req, res) => {
  res.json({ plans: Object.values(subscriptionPlans) });
});

router.get('/platform/tenants', guarded, asyncHandler(async (req, res) => {
  const snapshot = await getFirestore().collection('platformTenants').limit(200).get();
  res.json({
    tenants: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
  });
}));

router.delete('/platform/tenants/:tenantId', guarded, asyncHandler(async (req, res) => {
  const { tenantId } = req.params;
  if (!tenantIdPattern.test(tenantId)) {
    return res.status(400).json({ error: { code: 'INVALID_TENANT_ID', message: 'Workspace ID is invalid.' } });
  }

  let deletionStage = 'initialize deletion';
  try {
  const db = getFirestore();
  deletionStage = 'load workspace';
  const tenantRef = db.collection('platformTenants').doc(tenantId);
  const tenantSnapshot = await runTenantDeletionStep(tenantId, 'load workspace', () => tenantRef.get());
  if (!tenantSnapshot.exists) {
    return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Business workspace was not found.' } });
  }

  deletionStage = 'load workspace members and linked records';
  const tenantDataRef = db.collection('tenants').doc(tenantId);
  const [memberSnapshot, invitationSnapshot, requestSnapshot, ownerProfileSnapshot] = await Promise.all([
    runTenantDeletionStep(tenantId, 'load workspace members', () => tenantDataRef.collection('members').get()),
    runTenantDeletionStep(tenantId, 'load workspace invitations', () => db.collection('platformInvitations').where('tenantId', '==', tenantId).get()),
    runTenantDeletionStep(tenantId, 'load registration records', () => db.collection('platformRegistrationRequests').where('tenantId', '==', tenantId).get()),
    runTenantDeletionStep(tenantId, 'load owner profile', () => tenantDataRef.collection('config').doc('profile').get())
  ]);
  const tenantData = tenantSnapshot.data();
  const profileEmail = ownerProfileSnapshot.data()?.email;
  const ownerEmail = (typeof tenantData.ownerEmail === 'string'
    ? tenantData.ownerEmail
    : typeof profileEmail === 'string' ? profileEmail : '').trim().toLowerCase();
  const ownerMember = memberSnapshot.docs.find((member) => member.data().roleIds?.includes('owner'));
  const ownerUid = tenantData.ownerUid || ownerMember?.data().uid || ownerMember?.id || null;
  const memberUids = new Set([
    ownerUid,
    ...memberSnapshot.docs.map((member) => member.data().uid || member.id)
  ].filter(Boolean));
  const membershipRefs = [...memberUids].map((uid) => (
    db.collection('platformUsers').doc(uid).collection('memberships').doc(tenantId)
  ));

  deletionStage = 'remove member workspace links';
  for (let index = 0; index < membershipRefs.length; index += 450) {
    const batch = db.batch();
    membershipRefs.slice(index, index + 450).forEach((ref) => batch.delete(ref));
    await runTenantDeletionStep(tenantId, 'remove member workspace links', () => batch.commit());
  }
  deletionStage = 'remove workspace invitations';
  for (let index = 0; index < invitationSnapshot.docs.length; index += 450) {
    const batch = db.batch();
    invitationSnapshot.docs.slice(index, index + 450).forEach((doc) => batch.delete(doc.ref));
    await runTenantDeletionStep(tenantId, 'remove workspace invitations', () => batch.commit());
  }
  deletionStage = 'remove registration records';
  for (let index = 0; index < requestSnapshot.docs.length; index += 450) {
    const batch = db.batch();
    requestSnapshot.docs.slice(index, index + 450).forEach((doc) => batch.delete(doc.ref));
    await runTenantDeletionStep(tenantId, 'remove registration records', () => batch.commit());
  }

  deletionStage = 'delete tenant data';
  await runTenantDeletionStep(tenantId, 'delete tenant data', () => db.recursiveDelete(tenantDataRef));
  let ownerAccountCleanupStatus = ownerUid ? 'retained' : 'not-applicable';
  let ownerAccountCleanupErrorCode = '';
  if (ownerUid) {
    let firebaseAuth;
    let ownerAccount = null;
    try {
      firebaseAuth = initializeFirebase().auth();
      ownerAccount = await firebaseAuth.getUser(ownerUid);
    } catch (cause) {
      if (ownerEmail && ['auth/user-not-found', 'auth/invalid-uid'].includes(cause.code)) {
        try {
          ownerAccount = await firebaseAuth.getUserByEmail(ownerEmail);
        } catch (emailLookupError) {
          if (emailLookupError.code === 'auth/user-not-found') {
            ownerAccountCleanupStatus = 'already-removed';
          } else {
            ownerAccountCleanupStatus = 'failed';
            ownerAccountCleanupErrorCode = emailLookupError.code || 'UNKNOWN';
            console.error('Could not load the workspace owner Firebase account by email during workspace deletion.', {
              tenantId,
              code: ownerAccountCleanupErrorCode,
              message: emailLookupError.message
            });
          }
        }
      } else {
        ownerAccountCleanupStatus = 'failed';
        ownerAccountCleanupErrorCode = cause.code || 'UNKNOWN';
        console.error('Could not load the workspace owner Firebase account during workspace deletion.', {
          tenantId,
          code: ownerAccountCleanupErrorCode,
          message: cause.message
        });
      }
    }

    if (ownerAccount && !isPlatformAdmin({
      ...ownerAccount.customClaims,
      email: ownerAccount.email,
      email_verified: ownerAccount.emailVerified
    })) {
      try {
        await db.collection('platformUsers').doc(ownerAccount.uid)
          .collection('memberships').doc(tenantId).delete();
        const [otherMemberships, otherOwnedTenants, otherInvitations] = await Promise.all([
          db.collection('platformUsers').doc(ownerAccount.uid).collection('memberships').get(),
          db.collection('platformTenants').where('ownerUid', '==', ownerAccount.uid).get(),
          ownerAccount.email
            ? db.collection('platformInvitations').where('email', '==', ownerAccount.email.toLowerCase()).get()
            : Promise.resolve({ docs: [] })
        ]);
        const hasOtherOwnedTenant = otherOwnedTenants.docs.some((doc) => doc.id !== tenantId);
        const hasOtherInvitation = otherInvitations.docs.some((doc) => doc.data().tenantId !== tenantId);
        if (otherMemberships.empty && !hasOtherOwnedTenant && !hasOtherInvitation) {
          await firebaseAuth.deleteUser(ownerAccount.uid);
          ownerAccountCleanupStatus = 'deleted';
        } else {
          ownerAccountCleanupStatus = 'retained-linked';
        }
      } catch (cause) {
        ownerAccountCleanupStatus = 'failed';
        ownerAccountCleanupErrorCode = cause.code || 'UNKNOWN';
        console.error('Could not safely remove the workspace owner Firebase account during workspace deletion.', {
          tenantId,
          code: ownerAccountCleanupErrorCode,
          message: cause.message
        });
      }
    } else if (ownerAccount) {
      ownerAccountCleanupStatus = 'retained-admin';
    }
  }
  deletionStage = 'delete workspace record';
  await runTenantDeletionStep(tenantId, 'delete workspace record', () => tenantRef.delete());

  return res.json({
    tenantId,
    status: 'deleted',
    ownerAccountCleanupStatus,
    ...(ownerAccountCleanupErrorCode ? { ownerAccountCleanupErrorCode } : {}),
    message: ownerAccountCleanupStatus === 'failed'
      ? `Business workspace and its tenant data were deleted, but owner account cleanup failed (${ownerAccountCleanupErrorCode}).`
      : 'Business workspace and its tenant data were deleted.'
  });
  } catch (cause) {
    if (cause.code === 'TENANT_DELETE_FAILED') throw cause;
    throw createTenantDeletionError(tenantId, deletionStage, cause);
  }
}));

router.patch('/platform/tenants/:tenantId/status', guarded, asyncHandler(async (req, res) => {
  const status = req.body?.status;
  if (!['active', 'suspended', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_TENANT_STATUS', message: 'Tenant status is invalid.' } });
  }
  await getFirestore().collection('platformTenants').doc(req.params.tenantId).set({
    status,
    updatedAt: serverTimestamp()
  }, { merge: true });
  res.json({ tenantId: req.params.tenantId, status });
}));

router.put('/platform/tenants/:tenantId/subscription', guarded, asyncHandler(async (req, res) => {
  const planId = req.body?.planId;
  if (!Object.prototype.hasOwnProperty.call(subscriptionPlans, planId)) {
    return res.status(400).json({ error: { code: 'INVALID_PLAN', message: 'Subscription plan is invalid.' } });
  }

  const tenantRef = getFirestore().collection('platformTenants').doc(req.params.tenantId);
  const tenant = await tenantRef.get();
  if (!tenant.exists) {
    return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Tenant was not found.' } });
  }

  await tenantRef.set({
    planId,
    subscriptionStatus: req.body?.status === 'cancelled' ? 'cancelled' : 'active',
    subscriptionUpdatedAt: serverTimestamp()
  }, { merge: true });
  res.json({ tenantId: req.params.tenantId, planId, subscriptionStatus: req.body?.status === 'cancelled' ? 'cancelled' : 'active' });
}));

router.get('/platform/audit', guarded, asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('platformAuditLogs')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ logs: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

export default router;
