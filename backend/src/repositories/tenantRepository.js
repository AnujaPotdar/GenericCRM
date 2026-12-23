import { getFirestore, serverTimestamp } from '../config/firebase.js';

export class TenantRepository {
  constructor() {
    this.db = getFirestore();
  }

  async createTenant({ tenantId, name, categoryId, ownerUid }) {
    const now = serverTimestamp();

    await this.db.runTransaction(async (transaction) => {
      const tenantRef = this.db.collection('platformTenants').doc(tenantId);
      const memberRef = this.db.collection('tenants').doc(tenantId).collection('members').doc(ownerUid);
      const membershipRef = this.db.collection('platformUsers').doc(ownerUid).collection('memberships').doc(tenantId);

      const existing = await transaction.get(tenantRef);
      if (existing.exists) {
        const error = new Error('Tenant already exists.');
        error.status = 409;
        error.code = 'TENANT_EXISTS';
        throw error;
      }

      transaction.set(tenantRef, {
        id: tenantId,
        name,
        categoryId: categoryId || null,
        status: 'active',
        ownerUid,
        createdAt: now,
        updatedAt: now
      });
      transaction.set(memberRef, {
        uid: ownerUid,
        roleIds: ['owner'],
        status: 'active',
        joinedAt: now,
        updatedAt: now
      });
      transaction.set(membershipRef, {
        tenantId,
        roleIds: ['owner'],
        status: 'active',
        createdAt: now,
        updatedAt: now
      });
    });

    return this.getTenant(tenantId);
  }

  async getTenant(tenantId) {
    const snapshot = await this.db.collection('platformTenants').doc(tenantId).get();
    return snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
  }

  async listMemberships(uid) {
    const memberships = await this.db.collection('platformUsers').doc(uid).collection('memberships').get();
    return Promise.all(memberships.docs.map(async (membershipSnapshot) => {
      const membership = membershipSnapshot.data();
      if (membership.status !== 'active') return null;
      const tenant = await this.getTenant(membership.tenantId);
      if (tenant?.status !== 'active') return null;
      return { tenant, membership: { id: membershipSnapshot.id, ...membership } };
    })).then((tenants) => tenants.filter(Boolean));
  }
}
