import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { pricingStrategyForCategory, validatePricingConfiguration } from '../modules/pricingEngine.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

function defaultConfiguration(categoryId) {
  if (categoryId === 'jewellery') {
    return { metalRates: { gold: 0, silver: 0, platinum: 0, mixed: 0 }, makingChargeMode: 'fixed' };
  }
  if (categoryId === 'hotel') return { seasonalRates: [] };
  if (categoryId === 'restaurant') return { serviceChargePercent: 0, variantAttributes: [] };
  return { variantAttributes: [] };
}

function requireOwner(req, res, next) {
  if (!(req.membership?.roleIds || []).includes('owner')) {
    return res.status(403).json({
      error: { code: 'OWNER_REQUIRED', message: 'Only a business owner can manage pricing configuration.' }
    });
  }
  return next();
}

router.get('/tenants/:tenantId/pricing', guarded, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const [tenantSnapshot, pricingSnapshot] = await Promise.all([
    db.collection('platformTenants').doc(req.tenantId).get(),
    db.collection('tenants').doc(req.tenantId).collection('config').doc('pricing').get()
  ]);
  if (!tenantSnapshot.exists) {
    return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Business workspace was not found.' } });
  }

  const categoryId = tenantSnapshot.data()?.categoryId || 'general';
  const saved = pricingSnapshot.exists && pricingSnapshot.data()?.categoryId === categoryId
    ? pricingSnapshot.data()?.configuration
    : null;
  res.json({
    categoryId,
    strategy: pricingStrategyForCategory(categoryId),
    configuration: saved || defaultConfiguration(categoryId)
  });
}));

router.put('/tenants/:tenantId/pricing', guarded, requireOwner, asyncHandler(async (req, res) => {
  const db = getFirestore();
  const tenantSnapshot = await db.collection('platformTenants').doc(req.tenantId).get();
  if (!tenantSnapshot.exists) {
    return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Business workspace was not found.' } });
  }

  const categoryId = tenantSnapshot.data()?.categoryId || 'general';
  const result = validatePricingConfiguration(categoryId, req.body?.configuration);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }

  const strategy = pricingStrategyForCategory(categoryId);
  await db.collection('tenants').doc(req.tenantId).collection('config').doc('pricing').set({
    categoryId,
    strategy,
    configuration: result.value,
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  });
  res.json({ categoryId, strategy, configuration: result.value });
}));

export default router;
