import { moduleCatalog } from './catalog.js';

export const permissionCatalog = Object.freeze({
  'dashboard.view': 'View dashboard',
  'customers.view': 'View customers',
  'customers.manage': 'Manage customers',
  'deals.view': 'View deals',
  'deals.manage': 'Manage deals',
  'tasks.view': 'View tasks',
  'tasks.manage': 'Manage tasks',
  'suppliers.view': 'View suppliers',
  'suppliers.manage': 'Manage suppliers',
  'inventory.view': 'View inventory',
  'inventory.manage': 'Manage inventory',
  'billing.view': 'View invoices',
  'billing.create': 'Create invoices',
  'billing.post': 'Post invoices',
  'purchases.view': 'View purchases',
  'purchases.manage': 'Manage purchases',
  'accounts.view': 'View accounts',
  'accounts.post': 'Post accounts',
  'reports.view': 'View reports',
  'reports.export': 'Export reports',
  'restaurant.view': 'View restaurant orders',
  'restaurant.manage': 'Manage restaurant orders',
  'hotel.view': 'View rooms and bookings',
  'hotel.manage': 'Manage rooms and bookings',
  'users.view': 'View users',
  'users.invite': 'Invite users',
  'users.manage': 'Manage users',
  'roles.manage': 'Manage roles'
});

export const builtInRoles = Object.freeze({
  owner: {
    id: 'owner',
    name: 'Owner',
    permissions: Object.keys(permissionCatalog)
  },
  admin: {
    id: 'admin',
    name: 'Administrator',
    permissions: Object.keys(permissionCatalog).filter((permission) => permission !== 'roles.manage')
  },
  manager: {
    id: 'manager',
    name: 'Manager',
    permissions: [
      'dashboard.view', 'customers.view', 'customers.manage',
      'deals.view', 'deals.manage', 'tasks.view', 'tasks.manage',
      'suppliers.view', 'suppliers.manage',
      'inventory.view', 'inventory.manage', 'billing.view', 'billing.create',
      'purchases.view', 'purchases.manage', 'accounts.view', 'reports.view',
      'reports.export', 'restaurant.view', 'restaurant.manage', 'hotel.view', 'hotel.manage', 'users.view'
    ]
  },
  employee: {
    id: 'employee',
    name: 'Employee',
    permissions: [
      'dashboard.view', 'customers.view', 'deals.view', 'tasks.view', 'inventory.view',
      'suppliers.view',
      'billing.view', 'purchases.view', 'accounts.view', 'reports.view',
      'restaurant.view', 'restaurant.manage', 'hotel.view'
    ]
  }
});

export function permissionsForCategory(categoryId) {
  if (!categoryId) return permissionCatalog;

  const incompatiblePermissions = new Set(Object.values(moduleCatalog)
    .filter((module) => module.category === 'industry' && module.id !== categoryId)
    .flatMap((module) => module.permissions));
  return Object.fromEntries(Object.entries(permissionCatalog)
    .filter(([permission]) => !incompatiblePermissions.has(permission)));
}

export function resolvePermissions(roleIds, customRoles = {}, categoryId, memberModuleIds) {
  const permissions = new Set();
  for (const roleId of roleIds || []) {
    const role = builtInRoles[roleId] || customRoles[roleId];
    if (role?.active === false) continue;
    for (const permission of role?.permissions || []) permissions.add(permission);
  }
  const allowedPermissions = categoryId ? new Set(Object.keys(permissionsForCategory(categoryId))) : null;
  const modulePermissions = Array.isArray(memberModuleIds)
    ? new Set(memberModuleIds.flatMap((moduleId) => moduleCatalog[moduleId]?.permissions || []))
    : null;
  return [...permissions].filter((permission) => (
    (!allowedPermissions || allowedPermissions.has(permission))
    && (!modulePermissions || modulePermissions.has(permission))
  ));
}
