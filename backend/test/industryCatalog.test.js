import assert from 'node:assert/strict';
import test from 'node:test';
import { industryCatalog } from '../src/modules/industries.js';

test('industry catalog covers configured categories', () => {
  for (const id of ['jewellery', 'clothing', 'hotel', 'restaurant', 'grocery', 'electronics', 'medical', 'general']) {
    assert.ok(industryCatalog[id]);
  }
});

test('core industries declare required modules', () => {
  assert.ok(industryCatalog.jewellery.requiredModules.includes('inventory'));
  assert.ok(industryCatalog.hotel.requiredModules.includes('billing'));
  assert.ok(!industryCatalog.hotel.requiredModules.includes('inventory'));
});
