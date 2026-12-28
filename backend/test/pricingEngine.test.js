import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePrice,
  pricingStrategyForCategory,
  validatePricingConfiguration
} from '../src/modules/pricingEngine.js';

test('pricing strategy is selected from the tenant business category', () => {
  assert.equal(pricingStrategyForCategory('jewellery'), 'weight-rate');
  assert.equal(pricingStrategyForCategory('hotel'), 'booking-duration');
  assert.equal(pricingStrategyForCategory('restaurant'), 'menu');
  assert.equal(pricingStrategyForCategory('clothing'), 'fixed');
  assert.equal(pricingStrategyForCategory('custom-retail'), 'fixed');
});

test('fixed pricing stores the selected variant and applies line discounts', () => {
  const result = calculatePrice('clothing', {
    quantity: 2,
    unitPrice: 25,
    discountPercent: 10,
    variant: { size: 'M', color: 'Blue' }
  });

  assert.equal(result.unitPrice, 25);
  assert.equal(result.discountAmount, 5);
  assert.deepEqual(result.pricingSnapshot.variant, { size: 'M', color: 'Blue' });
});

test('menu pricing includes configured service charges, variants, and line discounts', () => {
  const result = calculatePrice('restaurant', {
    quantity: 2,
    unitPrice: 10,
    discountPercent: 10,
    variant: { size: 'Large' }
  }, {
    configuration: { serviceChargePercent: 5, variantAttributes: ['size'] }
  });

  assert.equal(result.unitPrice, 10.5);
  assert.equal(result.discountAmount, 2);
  assert.equal(result.pricingSnapshot.serviceChargeTotal, 1);
  assert.deepEqual(result.pricingSnapshot.variant, { size: 'Large' });
});

test('jewellery pricing snapshots the tenant metal rate and all charge inputs', () => {
  const result = calculatePrice('jewellery', {
    metalType: 'Gold',
    purity: 75,
    grossWeight: 2.2,
    netWeight: 2,
    makingCharge: 10,
    wastagePercent: 10,
    stoneCharge: 5,
    discountPercent: 10
  }, {
    configuration: { metalRates: { gold: 100 }, makingChargeMode: 'fixed' }
  });

  assert.equal(result.unitPrice, 180);
  assert.equal(result.discountAmount, 18);
  assert.deepEqual(result.pricingSnapshot, {
    strategy: 'weight-rate',
    metalType: 'gold',
    quantity: 1,
    metalRatePerGram: 100,
    purity: 75,
    grossWeight: 2.2,
    netWeight: 2,
    metalValue: 150,
    makingChargeMode: 'fixed',
    makingChargeInput: 10,
    makingChargeAmount: 10,
    wastagePercent: 10,
    wastageCharge: 15,
    stoneCharge: 5,
    subtotal: 180,
    discountPercent: 10,
    discountAmount: 18,
    totalBeforeTax: 162
  });
});

test('jewellery pricing rejects missing tenant rates and invalid net weight', () => {
  assert.throws(
    () => calculatePrice('jewellery', {
      metalType: 'gold',
      purity: 75,
      grossWeight: 2,
      netWeight: 2
    }),
    { code: 'METAL_RATE_UNAVAILABLE' }
  );
  assert.throws(
    () => calculatePrice('jewellery', {
      metalType: 'gold',
      purity: 75,
      grossWeight: 2,
      netWeight: 3
    }, { configuration: { metalRates: { gold: 100 } } }),
    { code: 'INVALID_WEIGHT_PRICING' }
  );
});

test('hotel pricing uses nightly seasonal rates, services, and discounts', () => {
  const result = calculatePrice('hotel', {
    checkIn: '2026-12-24',
    checkOut: '2026-12-26',
    guests: 2,
    nightlyRate: 100,
    services: [{ name: 'Breakfast', amount: 25 }],
    discountAmount: 10
  }, {
    configuration: {
      seasonalRates: [{
        name: 'Holiday',
        startDate: '2026-12-25',
        endDate: '2026-12-25',
        nightlyRate: 150
      }]
    }
  });

  assert.equal(result.nights, 2);
  assert.equal(result.roomSubtotal, 250);
  assert.equal(result.serviceTotal, 25);
  assert.equal(result.totalBeforeTax, 265);
  assert.equal(result.pricingSnapshot.nightlyRates[1].seasonName, 'Holiday');
});

test('tenant pricing configuration rejects unsupported values', () => {
  assert.equal(validatePricingConfiguration('jewellery', {
    metalRates: { gold: -1 }
  }).error.code, 'INVALID_JEWELLERY_PRICING');
  assert.equal(validatePricingConfiguration('hotel', {
    seasonalRates: [{ name: 'Invalid', startDate: 'bad', endDate: 'bad', nightlyRate: 10 }]
  }).error.code, 'INVALID_HOTEL_PRICING');
  assert.equal(validatePricingConfiguration('restaurant', {
    serviceChargePercent: 5,
    variantAttributes: ['portion', 'size']
  }).error.code, 'INVALID_VARIANT_ATTRIBUTES');
});
