import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateStockCountLine, summarizeStockCount } from '../src/modules/inventoryCount.js';

test('stock counts calculate inventory gains, shrinkage and their valued totals', () => {
  const lines = [
    calculateStockCountLine({
      productId: 'coffee',
      product: { name: 'Coffee', averageCost: 2.125 },
      stock: { quantity: 10 },
      countedQuantity: 12
    }),
    calculateStockCountLine({
      productId: 'tea',
      product: { name: 'Tea', averageCost: 1.5 },
      stock: { quantity: 8 },
      countedQuantity: 5
    })
  ];

  assert.deepEqual(lines.map(({ delta, adjustmentValue }) => [delta, adjustmentValue]), [
    [2, 4.25],
    [-3, 4.5]
  ]);
  assert.deepEqual(summarizeStockCount(lines), { increaseValue: 4.25, decreaseValue: 4.5 });
});
