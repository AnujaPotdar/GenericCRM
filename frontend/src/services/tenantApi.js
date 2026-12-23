import { api } from './api';
import { auth } from '../config/firebase';

const currentUserCache = new Map();
const currentUserRequests = new Map();
const currentUserCacheDuration = 5000;

export async function getCurrentUser(config) {
  const uid = auth.currentUser?.uid;
  if (!uid || config?.signal) {
    const { data } = await api.get('/auth/me', config);
    return data;
  }

  const cached = currentUserCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) return cached.profile;

  const pendingRequest = currentUserRequests.get(uid);
  if (pendingRequest) return pendingRequest;

  const request = api.get('/auth/me')
    .then(({ data }) => {
      currentUserCache.set(uid, { profile: data, expiresAt: Date.now() + currentUserCacheDuration });
      return data;
    })
    .finally(() => currentUserRequests.delete(uid));
  currentUserRequests.set(uid, request);
  return request;
}

export async function createTenant(payload) {
  const { data } = await api.post('/tenants', payload);
  return data;
}

export async function listTenants() {
  const { data } = await api.get('/tenants');
  return data;
}

export async function getTenant(tenantId) {
  const { data } = await api.get(`/tenants/${encodeURIComponent(tenantId)}`);
  return data;
}

export async function getOnboarding(tenantId) {
  const { data } = await api.get(`/tenants/${encodeURIComponent(tenantId)}/onboarding`);
  return data;
}

export async function updateProfile(tenantId, payload) {
  const { data } = await api.put(`/tenants/${encodeURIComponent(tenantId)}/profile`, payload);
  return data;
}

export async function updateCategory(tenantId, categoryId) {
  const { data } = await api.put(`/tenants/${encodeURIComponent(tenantId)}/category`, { categoryId });
  return data;
}

export async function updateBranding(tenantId, payload) {
  const { data } = await api.put(`/tenants/${encodeURIComponent(tenantId)}/branding`, payload);
  return data;
}

export async function updateModule(tenantId, moduleId, payload) {
  const { data } = await api.put(`/tenants/${encodeURIComponent(tenantId)}/modules/${encodeURIComponent(moduleId)}`, payload);
  return data;
}

export async function completeOnboarding(tenantId) {
  const { data } = await api.post(`/tenants/${encodeURIComponent(tenantId)}/onboarding/complete`);
  return data;
}

export async function listModuleCatalog() {
  const { data } = await api.get('/modules');
  return data;
}

export async function getEffectiveModules(tenantId) {
  const { data } = await api.get(`/tenants/${encodeURIComponent(tenantId)}/modules/effective`);
  return data;
}

export async function updateModuleStatus(tenantId, moduleId, payload) {
  const { data } = await api.put(
    `/tenants/${encodeURIComponent(tenantId)}/modules/${encodeURIComponent(moduleId)}/status`,
    payload
  );
  return data;
}

export async function getDashboardSummary(tenantId) {
  const { data } = await api.get(`/tenants/${encodeURIComponent(tenantId)}/dashboard/summary`);
  return data;
}
