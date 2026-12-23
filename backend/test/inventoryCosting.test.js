import assert from 'node:assert/strict';
import test from 'node:test';
import { roundMoney, roundUnitCost, weightedAverageCost } from '../src/modules/inventoryCosting.js';

test('weighted average cost combines existing and incoming inventory value', () => {
  assert.equal(weightedAverageCost(10, 2, 5, 45), 4.3333);
});

test('weighted average cost uses incoming value when starting with no stock', () => {
  assert.equal(weightedAverageCost(0, 0, 3, 7.5), 2.5);
});

test('weighted average cost returns zero for no inventory and rounds unit precision', () => {
  assert.equal(weightedAverageCost(0, 25, 0, 0), 0);
  assert.equal(roundUnitCost(1.23456), 1.2346);
  assert.equal(roundMoney(1.005), 1.01);
});
