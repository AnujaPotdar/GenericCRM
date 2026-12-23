import { lazy } from 'react';

export const moduleRegistry = {
  dashboard: {
    id: 'dashboard',
    label: 'Overview',
    icon: 'dashboard',
    route: '/',
    component: null
  },
  customers: {
    id: 'customers',
    label: 'Customers',
    icon: 'customers',
    route: '/customers',
    component: lazy(() => import('./pages/Customers'))
  },
  inventory: {
    id: 'inventory',
    label: 'Inventory',
    icon: 'cube',
    route: '/inventory',
    component: lazy(() => import('./pages/PlaceholderModule'))
  },
  billing: {
    id: 'billing',
    label: 'Billing',
    icon: 'deals',
    route: '/billing',
    component: lazy(() => import('./pages/PlaceholderModule'))
  },
  purchases: {
    id: 'purchases',
    label: 'Purchases',
    icon: 'tasks',
    route: '/purchases',
    component: lazy(() => import('./pages/PlaceholderModule'))
  },
  accounts: {
    id: 'accounts',
    label: 'Accounts',
    icon: 'reports',
    route: '/accounts',
    component: lazy(() => import('./pages/PlaceholderModule'))
  },
  reports: {
    id: 'reports',
    label: 'Reports',
    icon: 'reports',
    route: '/reports',
    component: lazy(() => import('./pages/PlaceholderModule'))
  }
};

export function getEnabledModuleEntries(enabledIds) {
  const enabled = new Set(enabledIds);
  return Object.values(moduleRegistry).filter((module) => module.id === 'dashboard' || enabled.has(module.id));
}
