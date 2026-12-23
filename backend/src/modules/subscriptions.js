export const subscriptionPlans = Object.freeze({
  starter: {
    id: 'starter',
    name: 'Starter',
    maxUsers: 5,
    maxStorageMb: 1024,
    modules: ['dashboard', 'customers', 'inventory', 'billing', 'reports']
  },
  professional: {
    id: 'professional',
    name: 'Professional',
    maxUsers: 25,
    maxStorageMb: 10240,
    modules: ['dashboard', 'customers', 'inventory', 'billing', 'purchases', 'accounts', 'reports']
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    maxUsers: null,
    maxStorageMb: null,
    modules: null
  }
});
