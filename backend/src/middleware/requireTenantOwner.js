export function requireTenantOwner(req, res, next) {
  if (req.tenant?.ownerUid !== req.auth?.uid || !(req.membership?.roleIds || []).includes('owner')) {
    return res.status(403).json({
      error: { code: 'BUSINESS_OWNER_REQUIRED', message: 'Only this workspace’s business owner can manage its settings.' }
    });
  }
  return next();
}
