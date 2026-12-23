import { isPlatformAdmin } from '../modules/platformAdmin.js';

export async function requirePlatformAdmin(req, res, next) {
  if (!isPlatformAdmin(req.auth)) {
    return res.status(403).json({
      error: { code: 'PLATFORM_ADMIN_REQUIRED', message: 'Platform administrator access is required.' }
    });
  }
  return next();
}
