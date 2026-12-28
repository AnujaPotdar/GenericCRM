import { getFirestore } from '../config/firebase.js';
import { resolvePermissions } from '../modules/permissions.js';

export function requirePermission(...requiredPermissions) {
  return async (req, res, next) => {
    try {
      const roleIds = req.membership?.roleIds || [];
      const customRoleSnapshots = await getFirestore()
        .collection('tenants').doc(req.tenantId).collection('roles').get();
      const customRoles = Object.fromEntries(
        customRoleSnapshots.docs.map((doc) => [doc.id, { id: doc.id, ...doc.data() }])
      );

      req.permissions = resolvePermissions(roleIds, customRoles, req.tenant?.categoryId, req.membership?.moduleIds);
      const allowed = requiredPermissions.every((permission) => req.permissions.includes(permission));
      if (!allowed) {
        return res.status(403).json({
          error: {
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to perform this operation.'
          }
        });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
