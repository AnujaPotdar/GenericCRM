import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRegistrationRecord,
  validateBusinessRegistration
} from '../src/modules/businessRegistration.js';

const validRegistration = {
  businessName: 'Northwind Retail',
  ownerName: 'Morgan Lee',
  email: 'OWNER@EXAMPLE.COM',
  workspaceId: 'northwind-retail',
  password: 'secure-password-123',
  categoryId: 'general',
  currency: 'usd',
  phone: '+1 555 0100',
  address: '12 Market Street',
  moduleIds: ['customers', 'tasks', 'inventory', 'billing', 'reports'],
  branding: {
    themeId: 'ember',
    primaryColor: '#ef4145',
    secondaryColor: '#a5a5a0',
    logoUrl: ''
  }
};

test('business registration normalizes account and contact fields', () => {
  const result = validateBusinessRegistration(validRegistration);
  assert.equal(result.error, undefined);
  assert.equal(result.value.email, 'owner@example.com');
  assert.equal(result.value.currency, 'USD');
});

test('business registration accepts administrator-defined categories', () => {
  const result = validateBusinessRegistration({
    ...validRegistration,
    categoryId: 'home-and-garden'
  }, new Set(['general', 'home-and-garden']));
  assert.equal(result.error, undefined);
  assert.equal(result.value.categoryId, 'home-and-garden');
});

test('business registration rejects invalid module dependencies', () => {
  const result = validateBusinessRegistration({
    ...validRegistration,
    moduleIds: ['billing']
  });
  assert.equal(result.error.code, 'MODULE_DEPENDENCIES_REQUIRED');
});

test('business registration rejects an industry module for a different category', () => {
  const result = validateBusinessRegistration({
    ...validRegistration,
    categoryId: 'clothing',
    moduleIds: ['customers', 'inventory', 'billing', 'hotel']
  });
  assert.equal(result.error.code, 'MODULE_CATEGORY_MISMATCH');
  assert.deepEqual(result.error.details, ['hotel']);
});

test('business registration rejects oversized fields rather than truncating them', () => {
  const result = validateBusinessRegistration({
    ...validRegistration,
    businessName: 'A'.repeat(121)
  });
  assert.equal(result.error.code, 'INVALID_BUSINESS_NAME');
});

test('registration records never persist the submitted password', () => {
  const { value } = validateBusinessRegistration(validRegistration);
  const record = buildRegistrationRecord(value, 'firebase-user-id');
  assert.equal(record.uid, 'firebase-user-id');
  assert.equal(record.status, 'pending');
  assert.equal(Object.hasOwn(record, 'password'), false);
});
