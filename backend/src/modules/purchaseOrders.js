function purchaseOrderError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function calculatePurchaseReceipt(orderItems, requestedItems = null) {
  const itemByProduct = new Map(orderItems.map((item) => [item.productId, item]));
  const toReceive = requestedItems || orderItems
    .filter((item) => Number(item.orderedQuantity) > Number(item.receivedQuantity || 0))
    .map((item) => ({
      productId: item.productId,
      quantity: Number(item.orderedQuantity) - Number(item.receivedQuantity || 0)
    }));

  if (toReceive.length === 0) {
    throw purchaseOrderError('No remaining quantities are available to receive.', 409, 'PURCHASE_ORDER_ALREADY_RECEIVED');
  }

  const receivedItems = toReceive.map((requested) => {
    const orderItem = itemByProduct.get(requested.productId);
    if (!orderItem) {
      throw purchaseOrderError('A received product is not part of this purchase order.', 400, 'UNORDERED_PRODUCT');
    }
    const quantity = Number(requested.quantity);
    const remaining = Number(orderItem.orderedQuantity) - Number(orderItem.receivedQuantity || 0);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > remaining) {
      throw purchaseOrderError(`Received quantity exceeds the remaining order quantity for ${orderItem.description}.`, 409, 'RECEIPT_EXCEEDS_ORDER');
    }
    return {
      productId: orderItem.productId,
      description: orderItem.description,
      quantity,
      unitCost: Number(orderItem.unitCost)
    };
  });
  const receivedByProduct = new Map(receivedItems.map((item) => [item.productId, item.quantity]));
  const updatedItems = orderItems.map((item) => ({
    ...item,
    receivedQuantity: Number(item.receivedQuantity || 0) + Number(receivedByProduct.get(item.productId) || 0)
  }));
  const status = updatedItems.every((item) =>
    Number(item.receivedQuantity) >= Number(item.orderedQuantity)
  ) ? 'received' : 'partially_received';

  return { receivedItems, updatedItems, status };
}
