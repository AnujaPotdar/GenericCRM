import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requireTenantOwner } from '../middleware/requireTenantOwner.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { isWorkspaceThemeId } from '../modules/workspaceThemes.js';
import { getIncompatibleIndustryModules, moduleCatalog } from '../modules/catalog.js';
import { businessCategoryCatalog } from '../modules/businessRegistration.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const builtInCategoryIds = new Set(businessCategoryCatalog.map(({ id }) => id));

function validateHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

router.get('/tenants/:tenantId/onboarding', guarded, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const [tenantSnap, profileSnap, brandingSnap, modulesSnap] = await Promise.all([
    db.collection('platformTenants').doc(req.tenantId).get(),
    db.collection('tenants').doc(req.tenantId).collection('config').doc('profile').get(),
    db.collection('tenants').doc(req.tenantId).collection('config').doc('branding').get(),
    db.collection('tenants').doc(req.tenantId).collection('modules').get()
  ]);

  res.json({
    tenantId: req.tenantId,
    categoryId: tenantSnap.data()?.categoryId || null,
    onboardingStatus: tenantSnap.data()?.onboardingStatus || 'started',
    profile: profileSnap.exists ? profileSnap.data() : {},
    branding: brandingSnap.exists ? brandingSnap.data() : {},
    modules: modulesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
  });
}));

router.put('/tenants/:tenantId/profile', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 120) {
    return res.status(400).json({ error: { code: 'INVALID_PROFILE_NAME', message: 'Business name must contain 2-120 characters.' } });
  }

  const profile = {
    name: body.name.trim(),
    phone: typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '',
    email: typeof body.email === 'string' ? body.email.trim().slice(0, 160) : '',
    address: typeof body.address === 'string' ? body.address.trim().slice(0, 300) : '',
    timezone: typeof body.timezone === 'string' ? body.timezone.trim().slice(0, 80) : 'UTC',
    currency: typeof body.currency === 'string' ? body.currency.trim().slice(0, 12) : 'USD',
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  };

  await getFirestore().collection('tenants').doc(req.tenantId).collection('config').doc('profile').set(profile, { merge: true });
  res.json({ profile });
}));

router.put('/tenants/:tenantId/category', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const categoryId = req.body?.categoryId;
  let isCustomCategory = false;
  if (!builtInCategoryIds.has(categoryId) && typeof categoryId === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryId)) {
    isCustomCategory = (await getFirestore().collection('platformBusinessCategories').doc(categoryId).get()).exists;
  }
  if (!builtInCategoryIds.has(categoryId) && !isCustomCategory) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Category is not supported.' } });
  }

  await getFirestore().collection('platformTenants').doc(req.tenantId).set({
    categoryId,
    updatedAt: serverTimestamp()
  }, { merge: true });
  res.json({ categoryId });
}));

router.put('/tenants/:tenantId/branding', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (!validateHexColor(body.primaryColor) || !validateHexColor(body.secondaryColor)) {
    return res.status(400).json({ error: { code: 'INVALID_BRANDING_COLOR', message: 'Primary and secondary colors must use hex format.' } });
  }
  if (body.themeId !== undefined && !isWorkspaceThemeId(body.themeId)) {
    return res.status(400).json({ error: { code: 'INVALID_BRANDING_THEME', message: 'Workspace color theme is invalid.' } });
  }

  const branding = {
    primaryColor: body.primaryColor,
    secondaryColor: body.secondaryColor,
    logoUrl: typeof body.logoUrl === 'string' ? body.logoUrl.slice(0, 500) : '',
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  };
  if (body.themeId !== undefined) branding.themeId = body.themeId;

  const db = getFirestore();
  await Promise.all([
    db.collection('tenants').doc(req.tenantId).collection('config').doc('branding').set(branding, { merge: true }),
    db.collection('platformTenants').doc(req.tenantId).set({ branding }, { merge: true })
  ]);
  res.json({ branding });
}));

router.get('/tenants/:tenantId/modules', guarded, asyncHandler(async (req, res) => {
  const snap = await getFirestore().collection('tenants').doc(req.tenantId).collection('modules').get();
  res.json({ modules: snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.put('/tenants/:tenantId/modules/:moduleId', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const moduleId = req.params.moduleId;
  if (!/^[a-z0-9-]{2,64}$/.test(moduleId)) {
    return res.status(400).json({ error: { code: 'INVALID_MODULE_ID', message: 'Module ID is invalid.' } });
  }

  const enabled = req.body?.enabled === true;
  if (!moduleCatalog[moduleId]) {
    return res.status(404).json({ error: { code: 'MODULE_NOT_FOUND', message: 'Module is not in the platform catalog.' } });
  }
  if (enabled) {
    const tenantSnapshot = await getFirestore().collection('platformTenants').doc(req.tenantId).get();
    if (getIncompatibleIndustryModules([moduleId], tenantSnapshot.data()?.categoryId).length) {
      return res.status(409).json({
        error: {
          code: 'MODULE_CATEGORY_MISMATCH',
          message: 'This industry module does not match the workspace business category.'
        }
      });
    }
  }
  const module = {
    enabled,
    configuration: req.body?.configuration && typeof req.body.configuration === 'object' ? req.body.configuration : {},
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  };

  await getFirestore().collection('tenants').doc(req.tenantId).collection('modules').doc(moduleId).set(module, { merge: true });
  res.json({ module: { id: moduleId, ...module } });
}));

router.post('/tenants/:tenantId/onboarding/complete', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  await getFirestore().collection('platformTenants').doc(req.tenantId).set({
    onboardingStatus: 'completed',
    updatedAt: serverTimestamp()
  }, { merge: true });
  res.json({ onboardingStatus: 'completed' });
}));

export default router;
