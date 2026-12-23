import assert from 'node:assert/strict';
import test from 'node:test';
import { subscriptionPlans } from '../src/modules/subscriptions.js';

test('subscription catalog contains expected plans', () => {
  assert.ok(subscriptionPlans.starter);
  assert.ok(subscriptionPlans.professional);
  assert.ok(subscriptionPlans.enterprise);
});

test('enterprise plan has unrestricted limits', () => {
  assert.equal(subscriptionPlans.enterprise.maxUsers, null);
  assert.equal(subscriptionPlans.enterprise.modules, null);
});
