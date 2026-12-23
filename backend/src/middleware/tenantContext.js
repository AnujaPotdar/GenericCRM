export function tenantContext(req, res, next) {
  const tenantId = req.params?.tenantId || req.get('x-tenant-id');
  if (!tenantId) {
    return res.status(400).json({ error: { code: 'TENANT_REQUIRED', message: 'X-Tenant-ID or tenant route ID is required.' } });
  }

  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(tenantId)) {
    return res.status(400).json({ error: { code: 'INVALID_TENANT', message: 'X-Tenant-ID format is invalid.' } });
  }

  req.tenantId = tenantId;
  return next();
}
