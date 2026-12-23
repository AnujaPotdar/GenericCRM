import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { TenantRepository } from '../repositories/tenantRepository.js';
import { isPlatformAdmin } from '../modules/platformAdmin.js';

const router = Router();

router.get('/auth/me', authenticate, asyncHandler(async (req, res) => {
  const tenants = await new TenantRepository().listMemberships(req.auth.uid);
  res.json({
    uid: req.auth.uid,
    email: req.auth.email || null,
    name: req.auth.name || null,
    platformAdmin: isPlatformAdmin(req.auth),
    tenants
  });
}));

export default router;
