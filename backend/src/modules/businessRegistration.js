import { getIncompatibleIndustryModules, moduleCatalog, resolveModuleDependencies } from './catalog.js';
import { isWorkspaceThemeId } from './workspaceThemes.js';

export const businessCategoryCatalog = [
  { id: 'jewellery', label: 'Jewellery' },
  { id: 'clothing', label: 'Clothing & Fashion' },
  { id: 'hotel', label: 'Hotel & Resort' },
  { id: 'restaurant', label: 'Restaurant & Cafe' },
  { id: 'grocery', label: 'Grocery' },
  { id: 'electronics', label: 'Electronics' },
  { id: 'medical', label: 'Medical' },
  { id: 'general', label: 'General Business' }
];
const builtInCategoryIds = new Set(businessCategoryCatalog.map(({ id }) => id));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tenantIdPattern = /^[a-z0-9][a-z0-9-]{2,127}$/;
const hexColorPattern = /^#[0-9a-f]{6}$/i;

function trimmedText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateBusinessRegistration(body, allowedCategoryIds = builtInCategoryIds) {
  const input = body && typeof body === 'object' ? body : {};
  const businessName = trimmedText(input.businessName);
  const ownerName = trimmedText(input.ownerName);
  const email = trimmedText(input.email).toLowerCase();
  const requestedWorkspaceId = trimmedText(input.workspaceId).toLowerCase();
  const categoryId = input.categoryId;
  const currency = trimmedText(input.currency).toUpperCase();
  const phone = trimmedText(input.phone);
  const address = trimmedText(input.address);
  const password = typeof input.password === 'string' ? input.password : '';
  const moduleIds = Array.isArray(input.moduleIds) ? [...new Set(input.moduleIds)] : [];
  const branding = input.branding && typeof input.branding === 'object' ? input.branding : {};
  const logoUrl = trimmedText(branding.logoUrl);

  if (businessName.length < 2 || businessName.length > 120) {
    return { error: { code: 'INVALID_BUSINESS_NAME', message: 'Business name must contain 2-120 characters.' } };
  }
  if (ownerName.length < 2 || ownerName.length > 120) {
    return { error: { code: 'INVALID_OWNER_NAME', message: 'Owner name must contain 2-120 characters.' } };
  }
  if (email.length > 160 || !emailPattern.test(email)) {
    return { error: { code: 'INVALID_OWNER_EMAIL', message: 'Enter a valid owner email address.' } };
  }
  if (requestedWorkspaceId.length > 128 || !tenantIdPattern.test(requestedWorkspaceId)) {
    return { error: { code: 'INVALID_WORKSPACE_ID', message: 'Workspace ID must contain 3-128 lowercase letters, numbers, or hyphens.' } };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: { code: 'INVALID_PASSWORD', message: 'Password must contain 8-128 characters.' } };
  }
  if (!allowedCategoryIds.has(categoryId)) {
    return { error: { code: 'INVALID_CATEGORY', message: 'Choose a supported business category.' } };
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { error: { code: 'INVALID_CURRENCY', message: 'Currency must be a three-letter code.' } };
  }
  if (phone.length > 40 || address.length > 300 || logoUrl.length > 500) {
    return { error: { code: 'INVALID_CONTACT_DETAILS', message: 'Phone, address, or logo URL exceeds the supported length.' } };
  }
  if (moduleIds.some((moduleId) => (
    typeof moduleId !== 'string' || !Object.prototype.hasOwnProperty.call(moduleCatalog, moduleId)
  ))) {
    return { error: { code: 'INVALID_MODULES', message: 'One or more selected modules are invalid.' } };
  }
  const incompatibleModules = getIncompatibleIndustryModules(moduleIds, categoryId);
  if (incompatibleModules.length) {
    return {
      error: {
        code: 'MODULE_CATEGORY_MISMATCH',
        message: 'Industry modules must match the selected business category.',
        details: incompatibleModules
      }
    };
  }
  const enabledModules = new Set(['dashboard', ...moduleIds]);
  const missingDependencies = resolveModuleDependencies([...enabledModules]);
  if (missingDependencies.length) {
    return {
      error: {
        code: 'MODULE_DEPENDENCIES_REQUIRED',
        message: 'Select the required modules before submitting your registration.',
        details: missingDependencies
      }
    };
  }
  if (
    !hexColorPattern.test(branding.primaryColor || '')
    || !hexColorPattern.test(branding.secondaryColor || '')
    || !isWorkspaceThemeId(branding.themeId)
  ) {
    return { error: { code: 'INVALID_BRANDING', message: 'Choose a valid workspace theme and colors.' } };
  }

  return {
    value: {
      businessName,
      ownerName,
      email,
      requestedWorkspaceId,
      categoryId,
      currency,
      phone,
      address,
      moduleIds,
      branding: {
        themeId: branding.themeId,
        primaryColor: branding.primaryColor,
        secondaryColor: branding.secondaryColor,
        logoUrl
      },
      password
    }
  };
}

export function buildRegistrationRecord(registration, uid) {
  const { password, ...safeRegistration } = registration;
  return {
    ...safeRegistration,
    uid,
    status: 'pending'
  };
}
