import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantRepository } from '../src/repositories/tenantRepository.js';

test('listMemberships excludes inactive memberships and inactive tenants', async () => {
  const membershipDocs = [
    { id: 'active-tenant', data: () => ({ tenantId: 'active-tenant', status: 'active' }) },
    { id: 'inactive-member', data: () => ({ tenantId: 'inactive-member', status: 'inactive' }) },
    { id: 'inactive-tenant', data: () => ({ tenantId: 'inactive-tenant', status: 'active' }) }
  ];
  const tenantData = {
    'active-tenant': { id: 'active-tenant', name: 'Active', status: 'active' },
    'inactive-member': { id: 'inactive-member', name: 'Inactive membership', status: 'active' },
    'inactive-tenant': { id: 'inactive-tenant', name: 'Inactive tenant', status: 'suspended' }
  };
  const repository = Object.create(TenantRepository.prototype);
  repository.db = {
    collection(name) {
      return {
        doc(id) {
          if (name === 'platformUsers') {
            return { collection: () => ({ get: async () => ({ docs: membershipDocs }) }) };
          }
          return {
            get: async () => {
              const tenant = tenantData[id];
              return { exists: Boolean(tenant), data: () => tenant };
            }
          };
        }
      };
    }
  };

  const result = await repository.listMemberships('user-1');

  assert.deepEqual(result.map(({ tenant }) => tenant.id), ['active-tenant']);
});

test('listMemberships loads active tenants in parallel', async () => {
  const membershipDocs = ['tenant-1', 'tenant-2'].map((tenantId) => ({
    id: tenantId,
    data: () => ({ tenantId, status: 'active' })
  }));
  const repository = Object.create(TenantRepository.prototype);
  repository.db = {
    collection: () => ({
      doc: () => ({
        collection: () => ({ get: async () => ({ docs: membershipDocs }) })
      })
    })
  };
  let activeReads = 0;
  let maxActiveReads = 0;
  repository.getTenant = async (tenantId) => {
    activeReads += 1;
    maxActiveReads = Math.max(maxActiveReads, activeReads);
    await new Promise((resolve) => setTimeout(resolve, 0));
    activeReads -= 1;
    return { id: tenantId, status: 'active' };
  };

  const result = await repository.listMemberships('user-1');

  assert.equal(result.length, 2);
  assert.equal(maxActiveReads, 2);
});
