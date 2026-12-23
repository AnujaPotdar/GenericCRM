export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function roundUnitCost(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

export function weightedAverageCost(existingQuantity, existingUnitCost, incomingQuantity, incomingValue) {
  const totalQuantity = Number(existingQuantity) + Number(incomingQuantity);
  if (totalQuantity <= 0) return 0;
  const inventoryValue = Number(existingQuantity) * Number(existingUnitCost) + Number(incomingValue);
  return roundUnitCost(inventoryValue / totalQuantity);
}
