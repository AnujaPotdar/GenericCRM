import assert from 'node:assert/strict';
import test from 'node:test';
import { getIncompatibleIndustryModules, resolveModuleDependencies } from '../src/modules/catalog.js';

test('billing requires a customer workspace but not product inventory', () => {
  const missing = resolveModuleDependencies(['dashboard', 'billing']);
  assert.deepEqual(missing, [
    { moduleId: 'billing', dependency: 'customers' }
  ]);
});

test('billing dependencies resolve when prerequisites are enabled', () => {
  const missing = resolveModuleDependencies(['dashboard', 'customers', 'billing']);
  assert.deepEqual(missing, []);
});

test('deal and task modules are available with the dashboard foundation', () => {
  const missing = resolveModuleDependencies(['dashboard', 'deals', 'tasks']);
  assert.deepEqual(missing, []);
});

test('industry modules are restricted to the matching business category', () => {
  assert.deepEqual(getIncompatibleIndustryModules(['hotel', 'clothing'], 'clothing'), ['hotel']);
  assert.deepEqual(getIncompatibleIndustryModules(['hotel'], 'hotel'), []);
  assert.deepEqual(getIncompatibleIndustryModules(['customers', 'billing'], 'clothing'), []);
});
