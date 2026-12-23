import assert from 'node:assert/strict';
import test from 'node:test';
import { canTransitionRestaurantOrder } from '../src/modules/restaurantOrders.js';

test('kitchen orders advance through valid stages and keep terminal states closed', () => {
  assert.equal(canTransitionRestaurantOrder('queued', 'preparing'), true);
  assert.equal(canTransitionRestaurantOrder('preparing', 'ready'), true);
  assert.equal(canTransitionRestaurantOrder('ready', 'served'), true);
  assert.equal(canTransitionRestaurantOrder('served', 'preparing'), false);
  assert.equal(canTransitionRestaurantOrder('cancelled', 'queued'), false);
  assert.equal(canTransitionRestaurantOrder('queued', 'served'), false);
});
