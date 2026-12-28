export const moduleCatalog = Object.freeze({
  dashboard: {
    id: 'dashboard',
    name: 'Dashboard',
    category: 'core',
    dependencies: [],
    permissions: ['dashboard.view']
  },
  customers: {
    id: 'customers',
    name: 'Customers',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['customers.view', 'customers.manage']
  },
  deals: {
    id: 'deals',
    name: 'Deals',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['deals.view', 'deals.manage']
  },
  tasks: {
    id: 'tasks',
    name: 'Tasks',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['tasks.view', 'tasks.manage']
  },
  suppliers: {
    id: 'suppliers',
    name: 'Suppliers',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['suppliers.view', 'suppliers.manage']
  },
  inventory: {
    id: 'inventory',
    name: 'Inventory',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['inventory.view', 'inventory.manage']
  },
  billing: {
    id: 'billing',
    name: 'Billing',
    category: 'core',
    dependencies: ['dashboard', 'customers'],
    permissions: ['billing.view', 'billing.create', 'billing.post']
  },
  purchases: {
    id: 'purchases',
    name: 'Purchases',
    category: 'core',
    dependencies: ['dashboard', 'inventory'],
    permissions: ['purchases.view', 'purchases.manage']
  },
  accounts: {
    id: 'accounts',
    name: 'Accounts',
    category: 'core',
    dependencies: ['dashboard', 'billing', 'purchases'],
    permissions: ['accounts.view', 'accounts.post']
  },
  reports: {
    id: 'reports',
    name: 'Reports',
    category: 'core',
    dependencies: ['dashboard'],
    permissions: ['reports.view', 'reports.export']
  },
  jewellery: {
    id: 'jewellery',
    name: 'Jewellery',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'inventory', 'billing'],
    permissions: ['jewellery.view', 'jewellery.manage']
  },
  clothing: {
    id: 'clothing',
    name: 'Clothing & Fashion',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'inventory', 'billing'],
    permissions: ['clothing.view', 'clothing.manage']
  },
  hotel: {
    id: 'hotel',
    name: 'Hotel & Resort',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'billing'],
    permissions: ['hotel.view', 'hotel.manage']
  },
  restaurant: {
    id: 'restaurant',
    name: 'Restaurant & Cafe',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'inventory', 'billing'],
    permissions: ['restaurant.view', 'restaurant.manage']
  },
  grocery: {
    id: 'grocery',
    name: 'Grocery',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'inventory', 'purchases', 'billing'],
    permissions: ['grocery.view', 'grocery.manage']
  },
  electronics: {
    id: 'electronics',
    name: 'Electronics',
    category: 'industry',
    dependencies: ['dashboard', 'customers', 'inventory', 'purchases', 'billing'],
    permissions: ['electronics.view', 'electronics.manage']
  }
});

export function resolveModuleDependencies(moduleIds) {
  const enabled = new Set(moduleIds);
  const missing = [];

  for (const moduleId of enabled) {
    const module = moduleCatalog[moduleId];
    if (!module) continue;
    for (const dependency of module.dependencies) {
      if (!enabled.has(dependency)) missing.push({ moduleId, dependency });
    }
  }

  return missing;
}

export function getIncompatibleIndustryModules(moduleIds, categoryId) {
  return moduleIds.filter((moduleId) => (
    moduleCatalog[moduleId]?.category === 'industry' && moduleId !== categoryId
  ));
}
