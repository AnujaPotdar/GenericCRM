import { getFirestore } from '../config/firebase.js';

export async function requireTenantMembership(req, res, next) {
  try {
    const db = getFirestore();
    const uid = req.auth.uid;
    const tenantId = req.tenantId;

    const [tenantSnapshot, memberSnapshot] = await Promise.all([
      db.collection('platformTenants').doc(tenantId).get(),
      db.collection('tenants').doc(tenantId).collection('members').doc(uid).get()
    ]);

    if (!tenantSnapshot.exists || tenantSnapshot.data()?.status !== 'active') {
      return res.status(404).json({ error: { code: 'TENANT_NOT_FOUND', message: 'Tenant was not found or is inactive.' } });
    }

    if (!memberSnapshot.exists || memberSnapshot.data()?.status !== 'active') {
      return res.status(403).json({ error: { code: 'TENANT_ACCESS_DENIED', message: 'You are not an active member of this tenant.' } });
    }

    req.tenant = tenantSnapshot.data();
    req.membership = memberSnapshot.data();
    return next();
  } catch (error) {
    return next(error);
  }
}
