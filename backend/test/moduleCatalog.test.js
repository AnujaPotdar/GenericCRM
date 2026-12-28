import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveModuleDependencies } from '../src/modules/catalog.js';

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
