import { roundMoney } from './inventoryCosting.js';

export function calculateStockCountLine({ productId, product, stock, countedQuantity }) {
  const expectedQuantity = Number(stock?.quantity || 0);
  const averageCost = Number(product.averageCost || 0);
  const delta = Number(countedQuantity) - expectedQuantity;
  return {
    productId,
    productName: product.name || productId,
    expectedQuantity,
    countedQuantity: Number(countedQuantity),
    delta,
    averageCost,
    adjustmentValue: roundMoney(Math.abs(delta) * averageCost)
  };
}

export function summarizeStockCount(lines) {
  return lines.reduce((summary, line) => {
    if (line.delta > 0) summary.increaseValue = roundMoney(summary.increaseValue + line.adjustmentValue);
    if (line.delta < 0) summary.decreaseValue = roundMoney(summary.decreaseValue + line.adjustmentValue);
    return summary;
  }, { increaseValue: 0, decreaseValue: 0 });
}
