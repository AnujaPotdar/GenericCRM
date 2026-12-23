import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { TenantRepository } from '../repositories/tenantRepository.js';

const router = Router();
const tenantIdPattern = /^[a-z0-9][a-z0-9-]{2,127}$/;
const supportedCategoryIds = new Set([
  'jewellery', 'clothing', 'hotel', 'restaurant', 'grocery',
  'electronics', 'medical', 'general'
]);

router.post('/tenants', authenticate, requirePlatformAdmin, asyncHandler(async (req, res) => {
  const { tenantId, name, categoryId } = req.body || {};

  if (!tenantId || !tenantIdPattern.test(tenantId)) {
    return res.status(400).json({
      error: { code: 'INVALID_TENANT_ID', message: 'Tenant ID must contain 3-128 lowercase letters, numbers or hyphens.' }
    });
  }
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 120) {
    return res.status(400).json({
      error: { code: 'INVALID_TENANT_NAME', message: 'Tenant name must contain 2-120 characters.' }
    });
  }
  if (categoryId !== undefined && (!supportedCategoryIds.has(categoryId))) {
    return res.status(400).json({
      error: { code: 'INVALID_CATEGORY', message: 'Category ID is invalid.' }
    });
  }

  const tenant = await new TenantRepository().createTenant({
    tenantId,
    name: name.trim(),
    categoryId,
    ownerUid: req.auth.uid
  });

  return res.status(201).json({ tenant });
}));

router.get('/tenants', authenticate, asyncHandler(async (req, res) => {
  const tenants = await new TenantRepository().listMemberships(req.auth.uid);
  return res.json({ tenants });
}));

router.get('/tenants/:tenantId', authenticate, tenantContext, requireTenantMembership, (req, res) => {
  res.json({
    tenant: req.tenant,
    membership: req.membership
  });
});

export default router;
