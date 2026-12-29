import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/authenticate.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import { getFirestore, initializeFirebase, serverTimestamp } from '../config/firebase.js';
import { businessCategoryCatalog, buildRegistrationRecord, validateBusinessRegistration } from '../modules/businessRegistration.js';
import { getIncompatibleIndustryModules, moduleCatalog } from '../modules/catalog.js';
import { isPlatformAdmin } from '../modules/platformAdmin.js';

const router = Router();
const adminGuard = [authenticate, requirePlatformAdmin];

function createTenantId(requestedWorkspaceId) {
  const suffix = randomBytes(4).toString('hex');
  return `${requestedWorkspaceId.slice(0, 119)}-${suffix}`;
}

function throwRequestError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}

router.get('/business-categories', asyncHandler(async (req, res) => {
  const snapshot = await getFirestore().collection('platformBusinessCategories').get();
  const customCategories = snapshot.docs
    .map((doc) => ({ id: doc.id, label: doc.data().label, custom: true }))
    .sort((left, right) => left.label.localeCompare(right.label));
  res.json({
    categories: [
      ...businessCategoryCatalog.map((category) => ({ ...category, custom: false })),
      ...customCategories
    ]
  });
}));

router.post('/platform/business-categories', adminGuard, asyncHandler(async (req, res) => {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
  if (label.length < 2 || label.length > 80) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY_LABEL', message: 'Category name must contain 2-80 characters.' } });
  }
  if (businessCategoryCatalog.some((category) => category.label.toLowerCase() === label.toLowerCase())) {
    return res.status(409).json({ error: { code: 'CATEGORY_EXISTS', message: 'This business category already exists.' } });
  }

  const categoryId = label.toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryId) || categoryId.length > 64) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY_LABEL', message: 'Category name must contain letters or numbers.' } });
  }

  const category = {
    id: categoryId,
    label,
    custom: true,
    createdAt: serverTimestamp(),
    createdBy: req.auth.uid
  };
  try {
    await getFirestore().collection('platformBusinessCategories').doc(categoryId).create(category);
  } catch (cause) {
    if (cause.code === 6 || cause.code === 'already-exists') {
      return res.status(409).json({ error: { code: 'CATEGORY_EXISTS', message: 'A category with this name already exists.' } });
    }
    throw cause;
  }
  res.status(201).json({ category: { id: categoryId, label, custom: true } });
}));

router.post('/business-registration-requests', asyncHandler(async (req, res) => {
  let validation = validateBusinessRegistration(req.body);
  if (validation.error?.code === 'INVALID_CATEGORY') {
    const customCategories = await getFirestore().collection('platformBusinessCategories').get();
    const allowedCategoryIds = new Set([
      ...businessCategoryCatalog.map(({ id }) => id),
      ...customCategories.docs.map((doc) => doc.id)
    ]);
    validation = validateBusinessRegistration(req.body, allowedCategoryIds);
  }

  if (validation.error) {
    return res.status(400).json({ error: validation.error });
  }

  const registration = validation.value;
  const firebaseAdmin = initializeFirebase();
  const firebaseAuth = firebaseAdmin.auth();
  const authorization = req.get('authorization');
  let user;
  let reusedAccount = false;
  let createdAuthUser = false;

  if (authorization) {
    if (!authorization.startsWith('Bearer ')) {
      return res.status(401).json({ error: { code: 'INVALID_AUTHORIZATION', message: 'A valid Firebase bearer token is required.' } });
    }

    let claims;
    try {
      claims = await firebaseAuth.verifyIdToken(authorization.slice('Bearer '.length), true);
    } catch {
      return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'The Firebase ID token is invalid or expired.' } });
    }

    if (claims.email?.toLowerCase() !== registration.email) {
      return res.status(403).json({ error: { code: 'REGISTRATION_EMAIL_MISMATCH', message: 'Sign in with the email address entered for this business.' } });
    }
    if (isPlatformAdmin(claims)) {
      return res.status(403).json({ error: { code: 'PLATFORM_ADMIN_REGISTRATION', message: 'Platform administrator accounts cannot be used to register a business.' } });
    }

    user = await firebaseAuth.getUser(claims.uid);
    if (user.disabled || user.email?.toLowerCase() !== registration.email) {
      return res.status(403).json({ error: { code: 'REGISTRATION_ACCOUNT_UNAVAILABLE', message: 'This account cannot be used to submit a business registration.' } });
    }

    const db = getFirestore();
    const [existingRequest, memberships, ownedTenants, invitations] = await Promise.all([
      db.collection('platformRegistrationRequests').doc(user.uid).get(),
      db.collection('platformUsers').doc(user.uid).collection('memberships').get(),
      db.collection('platformTenants').where('ownerUid', '==', user.uid).limit(1).get(),
      db.collection('platformInvitations').where('email', '==', registration.email).get()
    ]);

    if (existingRequest.exists) {
      return res.status(409).json({
        error: {
          code: 'REGISTRATION_ALREADY_EXISTS',
          message: 'A business registration request already exists for this account.'
        }
      });
    }
    if (!memberships.empty || !ownedTenants.empty || invitations.docs.some((doc) => doc.data().status === 'pending')) {
      return res.status(409).json({
        error: {
          code: 'ACCOUNT_ALREADY_LINKED',
          message: 'This account is already linked to a workspace or invitation. Sign in to that workspace or contact the administrator.'
        }
      });
    }
    reusedAccount = true;
  } else {
    try {
      user = await firebaseAuth.createUser({
        email: registration.email,
        password: registration.password,
        displayName: registration.ownerName,
        disabled: true,
        emailVerified: false
      });
      createdAuthUser = true;
    } catch (cause) {
      if (cause.code === 'auth/email-already-exists') {
        return res.status(409).json({
          error: {
            code: 'EMAIL_ALREADY_REGISTERED',
            message: 'An account already exists for this email. Confirm its password to register a business with this account.'
          }
        });
      }
      throw cause;
    }
  }

  try {
    const db = getFirestore();
    const requestRef = db.collection('platformRegistrationRequests').doc(user.uid);
    const record = buildRegistrationRecord(registration, user.uid);
    await requestRef.create({
      ...record,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (cause) {
    if (createdAuthUser) {
      try {
        await firebaseAuth.deleteUser(user.uid);
      } catch (cleanupError) {
        console.error('Could not remove disabled Firebase user after registration write failed.', {
          uid: user.uid,
          code: cleanupError.code || 'UNKNOWN'
        });
        return res.status(500).json({
          error: {
            code: 'REGISTRATION_CLEANUP_FAILED',
            message: 'Registration could not be saved. Contact the administrator before trying again.'
          }
        });
      }
    }
    throw cause;
  }

  if (reusedAccount) {
    try {
      await firebaseAuth.updateUser(user.uid, { disabled: true });
    } catch (cause) {
      console.error('Could not disable an existing account after business registration.', {
        uid: user.uid,
        code: cause.code || 'UNKNOWN'
      });
      const error = new Error('The registration request was saved, but sign-in could not be paused. Contact your GenericCRM administrator.');
      error.status = 503;
      error.code = 'REGISTRATION_ACCOUNT_LOCK_FAILED';
      error.publicMessage = error.message;
      throw error;
    }
    try {
      await firebaseAuth.revokeRefreshTokens(user.uid);
    } catch (cause) {
      console.error('Could not revoke existing sessions after business registration.', {
        uid: user.uid,
        code: cause.code || 'UNKNOWN'
      });
    }
  }

  return res.status(202).json({
    request: { id: user.uid, status: 'pending', reusedAccount },
    message: reusedAccount
      ? 'Registration submitted. This existing account cannot access the new workspace until administrator approval.'
      : 'Registration submitted. Workspace access will be enabled after administrator approval.'
  });
}));

router.get('/platform/registration-requests', adminGuard, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const [tenantCount, pendingCount, approvedCount, rejectedCount, requestSnapshot] = await Promise.all([
    db.collection('platformTenants').count().get(),
    db.collection('platformRegistrationRequests').where('status', '==', 'pending').count().get(),
    db.collection('platformRegistrationRequests').where('status', '==', 'approved').count().get(),
    db.collection('platformRegistrationRequests').where('status', '==', 'rejected').count().get(),
    db.collection('platformRegistrationRequests').orderBy('submittedAt', 'desc').limit(500).get()
  ]);
  const requests = requestSnapshot.docs.map((snapshot) => {
    const request = snapshot.data();
    return {
      id: snapshot.id,
      ...request,
      submittedAt: request.submittedAt?.toDate?.().toISOString() || null
    };
  });

  res.json({
    requests,
    stats: {
      totalBusinesses: tenantCount.data().count,
      pendingRequests: pendingCount.data().count,
      approvedBusinesses: approvedCount.data().count,
      rejectedRequests: rejectedCount.data().count
    }
  });
}));

router.patch('/platform/registration-requests/:requestId/approve', adminGuard, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const firebaseAdmin = initializeFirebase();
  const requestRef = db.collection('platformRegistrationRequests').doc(req.params.requestId);
  const initialSnapshot = await requestRef.get();
  if (!initialSnapshot.exists) {
    return res.status(404).json({ error: { code: 'REGISTRATION_NOT_FOUND', message: 'Registration request was not found.' } });
  }

  const initialRequest = initialSnapshot.data();
  if (!['pending', 'approved'].includes(initialRequest.status)) {
    return res.status(409).json({ error: { code: 'REGISTRATION_NOT_PENDING', message: 'Only pending requests can be approved.' } });
  }
  if (!initialRequest.uid || !initialRequest.email || !initialRequest.businessName) {
    return res.status(409).json({ error: { code: 'REGISTRATION_INCOMPLETE', message: 'This registration request is missing required account details.' } });
  }
  if (getIncompatibleIndustryModules(initialRequest.moduleIds || [], initialRequest.categoryId).length) {
    throwRequestError(409, 'MODULE_CATEGORY_MISMATCH', 'This registration request includes modules that do not match its business category.');
  }

  const account = await firebaseAdmin.auth().getUser(initialRequest.uid);
  if (account.email?.toLowerCase() !== initialRequest.email.toLowerCase()) {
    throwRequestError(409, 'REGISTRATION_ACCOUNT_MISMATCH', 'The registration email does not match its Firebase account.');
  }
  if (initialRequest.status === 'pending' && !account.disabled) {
    await firebaseAdmin.auth().updateUser(initialRequest.uid, { disabled: true });
    await firebaseAdmin.auth().revokeRefreshTokens(initialRequest.uid);
  }

  const tenantId = initialRequest.tenantId || createTenantId(initialRequest.requestedWorkspaceId);
  const tenantRef = db.collection('platformTenants').doc(tenantId);
  const profileRef = db.collection('tenants').doc(tenantId).collection('config').doc('profile');
  const brandingRef = db.collection('tenants').doc(tenantId).collection('config').doc('branding');
  const memberRef = db.collection('tenants').doc(tenantId).collection('members').doc(initialRequest.uid);
  const membershipRef = db.collection('platformUsers').doc(initialRequest.uid).collection('memberships').doc(tenantId);
  const timestamp = serverTimestamp();

  const approvedTenantId = await db.runTransaction(async (transaction) => {
    const [requestSnapshot, tenantSnapshot] = await Promise.all([
      transaction.get(requestRef),
      transaction.get(tenantRef)
    ]);
    if (!requestSnapshot.exists) {
      throwRequestError(404, 'REGISTRATION_NOT_FOUND', 'Registration request was not found.');
    }

    const request = requestSnapshot.data();
    if (request.status === 'approved' && request.tenantId) return request.tenantId;
    if (request.status !== 'pending') {
      throwRequestError(409, 'REGISTRATION_NOT_PENDING', 'Only pending requests can be approved.');
    }
    if (tenantSnapshot.exists) {
      throwRequestError(409, 'WORKSPACE_ID_COLLISION', 'Could not assign a unique workspace ID. Retry approval.');
    }

    transaction.set(tenantRef, {
      id: tenantId,
      name: request.businessName,
      categoryId: request.categoryId,
      ownerUid: request.uid,
      ownerName: request.ownerName,
      ownerEmail: request.email,
      branding: request.branding,
      status: 'active',
      onboardingStatus: 'completed',
      setupStatus: 'active',
      planId: 'starter',
      createdAt: timestamp,
      updatedAt: timestamp
    });
    transaction.set(profileRef, {
      name: request.businessName,
      ownerName: request.ownerName,
      email: request.email,
      phone: request.phone,
      address: request.address,
      currency: request.currency,
      timezone: 'UTC',
      updatedAt: timestamp,
      updatedBy: req.auth.uid
    });
    transaction.set(brandingRef, {
      ...request.branding,
      updatedAt: timestamp,
      updatedBy: req.auth.uid
    });
    transaction.set(memberRef, {
      uid: request.uid,
      roleIds: ['owner'],
      status: 'active',
      joinedAt: timestamp,
      updatedAt: timestamp
    });
    transaction.set(membershipRef, {
      tenantId,
      roleIds: ['owner'],
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp
    });

    const enabledModules = new Set(['dashboard', ...(request.moduleIds || [])]);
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
    transaction.set(requestRef, {
      status: 'approved',
      activationStatus: 'pending',
      tenantId,
      decidedBy: req.auth.uid,
      decidedAt: timestamp,
      updatedAt: timestamp
    }, { merge: true });

    return tenantId;
  });

  await firebaseAdmin.auth().setCustomUserClaims(initialRequest.uid, {
    tenantId: approvedTenantId,
    role: 'owner'
  });
  await firebaseAdmin.auth().updateUser(initialRequest.uid, { disabled: false });
  await db.runTransaction(async (transaction) => {
    const requestSnapshot = await transaction.get(requestRef);
    if (!requestSnapshot.exists || requestSnapshot.data()?.status !== 'approved') {
      throwRequestError(409, 'REGISTRATION_STATUS_CHANGED', 'The registration status changed before account activation completed.');
    }
    transaction.set(requestRef, {
      activationStatus: 'active',
      accountActivatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true });
  });

  return res.json({
    requestId: req.params.requestId,
    status: 'approved',
    tenantId: approvedTenantId
  });
}));

router.patch('/platform/registration-requests/:requestId/reject', adminGuard, asyncHandler(async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) {
    return res.status(400).json({
      error: { code: 'INVALID_REJECTION_REASON', message: 'Rejection reason must contain 3-500 characters.' }
    });
  }

  const db = getFirestore();
  const requestRef = db.collection('platformRegistrationRequests').doc(req.params.requestId);
  const timestamp = serverTimestamp();
  const result = await db.runTransaction(async (transaction) => {
    const requestSnapshot = await transaction.get(requestRef);
    if (!requestSnapshot.exists) {
      throwRequestError(404, 'REGISTRATION_NOT_FOUND', 'Registration request was not found.');
    }
    const request = requestSnapshot.data();
    if (request.status !== 'pending') {
      throwRequestError(409, 'REGISTRATION_NOT_PENDING', 'Only pending requests can be rejected.');
    }
    transaction.set(requestRef, {
      status: 'rejected',
      rejectionReason: reason,
      decidedBy: req.auth.uid,
      decidedAt: timestamp,
      updatedAt: timestamp
    }, { merge: true });
    return { uid: request.uid };
  });

  if (result.uid) {
    await initializeFirebase().auth().updateUser(result.uid, { disabled: true });
    await initializeFirebase().auth().revokeRefreshTokens(result.uid);
  }

  return res.json({
    requestId: req.params.requestId,
    status: 'rejected'
  });
}));

export default router;
