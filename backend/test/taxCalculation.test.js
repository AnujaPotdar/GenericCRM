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

test('line discounts reduce the taxable amount before exclusive tax', () => {
  const [item] = calculateInvoiceItems([{
    quantity: 2,
    unitPrice: 100,
    discountPercent: 10,
    taxRateId: 'standard'
  }], {
    mode: 'exclusive',
    rates: [{ id: 'standard', name: 'Standard', rate: 10 }]
  });
  assert.equal(item.discountAmount, 20);
  assert.equal(item.subtotal, 180);
  assert.equal(item.taxAmount, 18);
  assert.equal(item.total, 198);
});

test('line discounts reduce tax-inclusive totals without changing their stored rate', () => {
  const [item] = calculateInvoiceItems([{
    quantity: 1,
    unitPrice: 110,
    discountAmount: 11,
    taxRateId: 'standard'
  }], {
    mode: 'inclusive',
    rates: [{ id: 'standard', name: 'Standard', rate: 10 }]
  });
  assert.equal(item.discountAmount, 11);
  assert.equal(item.subtotal, 90);
  assert.equal(item.taxAmount, 9);
  assert.equal(item.total, 99);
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

test('service and booking lines retain their pricing snapshots and do not require product ids', () => {
  const [service, booking] = calculateInvoiceItems([
    { itemType: 'service', description: 'Consultation', quantity: 1, unitPrice: 40, pricingSnapshot: { strategy: 'fixed' } },
    { itemType: 'booking', description: 'Room · 2 nights', quantity: 1, unitPrice: 200, pricingSnapshot: { strategy: 'booking-duration', nights: 2 } }
  ], {
    mode: 'exclusive',
    rates: [{ id: 'tax', name: 'Tax', rate: 10, active: true }],
    defaultRateId: 'tax'
  });

  assert.equal(service.total, 44);
  assert.equal(service.itemType, 'service');
  assert.deepEqual(service.pricingSnapshot, { strategy: 'fixed' });
  assert.equal(booking.total, 220);
  assert.equal(booking.itemType, 'booking');
  assert.equal(booking.pricingSnapshot.nights, 2);
});
