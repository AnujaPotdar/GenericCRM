import assert from 'node:assert/strict';
import test from 'node:test';
import { calculatePurchaseReceipt } from '../src/modules/purchaseOrders.js';

const orderItems = [
  { productId: 'coffee', description: 'Coffee', orderedQuantity: 10, receivedQuantity: 0, unitCost: 2 },
  { productId: 'tea', description: 'Tea', orderedQuantity: 5, receivedQuantity: 2, unitCost: 1.5 }
];

test('purchase order receipts allow partial deliveries and track remaining quantities', () => {
  const receipt = calculatePurchaseReceipt(orderItems, [{ productId: 'coffee', quantity: 4 }]);

  assert.deepEqual(receipt.receivedItems, [{
    productId: 'coffee',
    description: 'Coffee',
    quantity: 4,
    unitCost: 2
  }]);
  assert.equal(receipt.updatedItems[0].receivedQuantity, 4);
  assert.equal(receipt.updatedItems[1].receivedQuantity, 2);
  assert.equal(receipt.status, 'partially_received');
});

test('receiving all remaining quantities completes a purchase order', () => {
  const receipt = calculatePurchaseReceipt(orderItems);

  assert.equal(receipt.status, 'received');
  assert.deepEqual(receipt.updatedItems.map((item) => item.receivedQuantity), [10, 5]);
});

test('purchase orders reject unordered products and over-receipts', () => {
  assert.throws(
    () => calculatePurchaseReceipt(orderItems, [{ productId: 'milk', quantity: 1 }]),
    { code: 'UNORDERED_PRODUCT', status: 400 }
  );
  assert.throws(
    () => calculatePurchaseReceipt(orderItems, [{ productId: 'coffee', quantity: 11 }]),
    { code: 'RECEIPT_EXCEEDS_ORDER', status: 409 }
  );
});
