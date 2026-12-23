import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateInvoiceItems, calculateLineAmounts } from '../src/modules/taxCalculation.js';

test('exclusive tax is added to the item subtotal', () => {
  assert.deepEqual(calculateLineAmounts(3, 10, 10, 'exclusive'), {
    subtotal: 30,
    taxAmount: 3,
    total: 33
  });
});

test('inclusive tax is extracted from the entered item price', () => {
  assert.deepEqual(calculateLineAmounts(1, 11, 10, 'inclusive'), {
    subtotal: 10,
    taxAmount: 1,
    total: 11
  });
});

test('invoice items use the configured default rate and reject inactive selections', () => {
  const settings = {
    mode: 'exclusive',
    defaultRateId: 'standard',
    rates: [{ id: 'standard', name: 'Standard', rate: 8, active: true }]
  };
  const [item] = calculateInvoiceItems([{ productId: 'item-1', quantity: 1, unitPrice: 25 }], settings);
  assert.equal(item.taxRateId, 'standard');
  assert.equal(item.taxAmount, 2);
  assert.equal(item.total, 27);
  assert.throws(
    () => calculateInvoiceItems([{ quantity: 1, unitPrice: 25, taxRateId: 'inactive' }], settings),
    (error) => error.code === 'INVALID_TAX_RATE'
  );
});
