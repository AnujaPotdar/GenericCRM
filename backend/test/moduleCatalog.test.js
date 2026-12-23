import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveModuleDependencies } from '../src/modules/catalog.js';

test('billing reports missing core dependencies', () => {
  const missing = resolveModuleDependencies(['dashboard', 'billing']);
  assert.deepEqual(missing, [
    { moduleId: 'billing', dependency: 'customers' },
    { moduleId: 'billing', dependency: 'inventory' }
  ]);
});

test('billing dependencies resolve when prerequisites are enabled', () => {
  const missing = resolveModuleDependencies(['dashboard', 'customers', 'inventory', 'billing']);
  assert.deepEqual(missing, []);
});

test('deal and task modules are available with the dashboard foundation', () => {
  const missing = resolveModuleDependencies(['dashboard', 'deals', 'tasks']);
  assert.deepEqual(missing, []);
});
