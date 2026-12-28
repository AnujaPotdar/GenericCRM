import assert from 'node:assert/strict';
import test from 'node:test';
import { permissionsForCategory, resolvePermissions } from '../src/modules/permissions.js';

test('owner resolves all catalog permissions', () => {
  const permissions = resolvePermissions(['owner']);
  assert.ok(permissions.includes('roles.manage'));
  assert.ok(permissions.includes('billing.post'));
  assert.ok(permissions.includes('deals.manage'));
  assert.ok(permissions.includes('tasks.manage'));
});

test('permissions combine across multiple roles', () => {
  const permissions = resolvePermissions(['employee', 'manager']);
  assert.ok(permissions.includes('customers.manage'));
  assert.ok(permissions.includes('reports.export'));
});

test('custom role permissions are resolved', () => {
  const permissions = resolvePermissions(['reviewer'], {
    reviewer: { permissions: ['reports.view', 'reports.export'] }
  });
  assert.deepEqual(permissions, ['reports.view', 'reports.export']);
});

test('inactive custom roles no longer grant API permissions', () => {
  const permissions = resolvePermissions(['reviewer'], {
    reviewer: { active: false, permissions: ['reports.view'] }
  });
  assert.deepEqual(permissions, []);
});

test('employees can view CRM work but only managers can manage it', () => {
  const employeePermissions = resolvePermissions(['employee']);
  const managerPermissions = resolvePermissions(['manager']);
  assert.ok(employeePermissions.includes('deals.view'));
  assert.ok(employeePermissions.includes('tasks.view'));
  assert.ok(!employeePermissions.includes('deals.manage'));
  assert.ok(!employeePermissions.includes('tasks.manage'));
  assert.ok(managerPermissions.includes('deals.manage'));
  assert.ok(managerPermissions.includes('tasks.manage'));
});

test('restaurant staff can manage kitchen tickets without ledger posting privileges', () => {
  const employeePermissions = resolvePermissions(['employee']);
  const managerPermissions = resolvePermissions(['manager']);
  assert.ok(employeePermissions.includes('restaurant.view'));
  assert.ok(employeePermissions.includes('restaurant.manage'));
  assert.ok(!employeePermissions.includes('billing.post'));
  assert.ok(managerPermissions.includes('restaurant.manage'));
});

test('role permissions expose industry access only for the matching category', () => {
  const clothingPermissions = permissionsForCategory('clothing');
  assert.equal(clothingPermissions['hotel.view'], undefined);
  assert.equal(clothingPermissions['hotel.manage'], undefined);
  assert.equal(clothingPermissions['restaurant.view'], undefined);
  assert.equal(clothingPermissions['customers.view'], 'View customers');

  const effectivePermissions = resolvePermissions(['owner'], {}, 'clothing');
  assert.ok(!effectivePermissions.includes('hotel.view'));
  assert.ok(!effectivePermissions.includes('hotel.manage'));
});

test('employee module access comes from the assigned role permissions', () => {
  const permissions = resolvePermissions(['operations'], {
    operations: { permissions: ['dashboard.view', 'customers.view', 'suppliers.view', 'suppliers.manage'] }
  }, 'clothing');
  assert.deepEqual(permissions, ['dashboard.view', 'customers.view', 'suppliers.view', 'suppliers.manage']);
});
