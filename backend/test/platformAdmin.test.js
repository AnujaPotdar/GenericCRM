import assert from 'node:assert/strict';
import test from 'node:test';
import { isPlatformAdmin } from '../src/modules/platformAdmin.js';

test('platform admin claims are recognized', () => {
  assert.equal(isPlatformAdmin({ platformAdmin: true }), true);
  assert.equal(isPlatformAdmin({ role: 'platform_admin' }), true);
});

test('configured platform admin emails require a verified matching address', () => {
  assert.equal(isPlatformAdmin({
    email: 'Developer@Example.com',
    email_verified: true
  }, 'developer@example.com,admin@example.com'), true);
  assert.equal(isPlatformAdmin({
    email: 'developer@example.com',
    email_verified: false
  }, 'developer@example.com'), false);
  assert.equal(isPlatformAdmin({
    email: 'other@example.com',
    email_verified: true
  }, 'developer@example.com'), false);
});
