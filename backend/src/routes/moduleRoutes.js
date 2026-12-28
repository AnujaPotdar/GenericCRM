import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requireTenantOwner } from '../middleware/requireTenantOwner.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { getIncompatibleIndustryModules, moduleCatalog, resolveModuleDependencies } from '../modules/catalog.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

router.get('/modules', authenticate, (req, res) => {
  res.json({ modules: Object.values(moduleCatalog) });
});

router.get('/tenants/:tenantId/modules/effective', guarded, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const [tenantSnapshot, snapshot] = await Promise.all([
    db.collection('platformTenants').doc(req.tenantId).get(),
    db.collection('tenants').doc(req.tenantId).collection('modules').get()
  ]);
  const categoryId = tenantSnapshot.data()?.categoryId;
  const tenantModules = snapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((module) => module.enabled)
    .filter((module) => getIncompatibleIndustryModules([module.id], categoryId).length === 0);

  res.json({
    modules: tenantModules.map((module) => ({
      ...moduleCatalog[module.id],
      ...module
    }))
  });
}));

router.put('/tenants/:tenantId/modules/:moduleId/status', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const { moduleId } = req.params;
  const definition = moduleCatalog[moduleId];
  if (!definition) {
    return res.status(404).json({ error: { code: 'MODULE_NOT_FOUND', message: 'Module is not in the platform catalog.' } });
  }
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ error: { code: 'INVALID_MODULE_STATUS', message: 'enabled must be boolean.' } });
  }

  const db = getFirestore();
  if (req.body.enabled) {
    const tenantSnapshot = await db.collection('platformTenants').doc(req.tenantId).get();
    const categoryId = tenantSnapshot.data()?.categoryId;
    if (getIncompatibleIndustryModules([moduleId], categoryId).length) {
      return res.status(409).json({
        error: {
          code: 'MODULE_CATEGORY_MISMATCH',
          message: 'This industry module does not match the workspace business category.'
        }
      });
    }
  }
  const modulesRef = db.collection('tenants').doc(req.tenantId).collection('modules');
  const snapshot = await modulesRef.get();
  const enabledIds = snapshot.docs
    .filter((doc) => doc.id === moduleId ? req.body.enabled : doc.data()?.enabled)
    .map((doc) => doc.id === moduleId ? moduleId : doc.id);

  if (req.body.enabled && !enabledIds.includes(moduleId)) enabledIds.push(moduleId);
  const missing = resolveModuleDependencies(enabledIds);
  if (missing.length) {
    return res.status(409).json({
      error: {
        code: 'MODULE_DEPENDENCIES_REQUIRED',
        message: 'Required module dependencies are not enabled.',
        details: missing
      }
    });
  }

  await modulesRef.doc(moduleId).set({
    enabled: req.body.enabled,
    configuration: req.body.configuration && typeof req.body.configuration === 'object' ? req.body.configuration : {},
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  }, { merge: true });

  res.json({ module: { id: moduleId, enabled: req.body.enabled } });
}));

export default router;
