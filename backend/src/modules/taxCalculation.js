import { roundMoney } from './inventoryCosting.js';

export function calculateLineAmounts(quantity, unitPrice, taxRate = 0, taxMode = 'exclusive', discountAmount = 0) {
  const grossAmount = roundMoney(Number(quantity) * Number(unitPrice));
  const rate = Number(taxRate);
  const discount = Number(discountAmount);
  if (!Number.isFinite(discount) || discount < 0 || discount > grossAmount) {
    const error = new Error('Discount must be a non-negative amount not exceeding the line price.');
    error.status = 400;
    error.code = 'INVALID_DISCOUNT';
    throw error;
  }
  const discountedAmount = roundMoney(grossAmount - discount);
  if (taxMode === 'inclusive' && rate > 0) {
    const taxAmount = roundMoney(discountedAmount * rate / (100 + rate));
    const result = {
      subtotal: roundMoney(discountedAmount - taxAmount),
      taxAmount,
      total: discountedAmount
    };
    if (discount > 0) result.discountAmount = discount;
    return result;
  }

  const subtotal = discountedAmount;
  const taxAmount = roundMoney(subtotal * rate / 100);
  const result = {
    subtotal,
    taxAmount,
    total: roundMoney(subtotal + taxAmount)
  };
  if (discount > 0) result.discountAmount = discount;
  return result;
}

export function calculateInvoiceItems(items, taxSettings) {
  const activeRates = new Map(
    (taxSettings.rates || [])
      .filter((rate) => rate.active !== false)
      .map((rate) => [rate.id, rate])
  );
  const taxMode = taxSettings.mode === 'inclusive' ? 'inclusive' : 'exclusive';

  return items.map((item) => {
    const taxRateId = item.taxRateId === undefined ? taxSettings.defaultRateId || '' : item.taxRateId;
    const rate = taxRateId ? activeRates.get(taxRateId) : null;
    if (taxRateId && !rate) {
      const error = new Error('One or more selected tax rates are unavailable.');
      error.status = 400;
      error.code = 'INVALID_TAX_RATE';
      throw error;
    }

    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const grossAmount = roundMoney(quantity * unitPrice);
    const discountPercent = item.discountPercent === undefined || item.discountPercent === null || item.discountPercent === ''
      ? 0
      : Number(item.discountPercent);
    const suppliedDiscountAmount = item.discountAmount === undefined || item.discountAmount === null || item.discountAmount === ''
      ? null
      : Number(item.discountAmount);
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100 ||
        (suppliedDiscountAmount !== null &&
          (!Number.isFinite(suppliedDiscountAmount) || suppliedDiscountAmount < 0 || suppliedDiscountAmount > grossAmount)) ||
        (discountPercent > 0 && suppliedDiscountAmount !== null)) {
      const error = new Error('Discount must be a percentage from 0 to 100 or a non-negative amount not exceeding the line price.');
      error.status = 400;
      error.code = 'INVALID_DISCOUNT';
      throw error;
    }
    const discountAmount = suppliedDiscountAmount ?? roundMoney(grossAmount * discountPercent / 100);
    return {
      ...item,
      taxRateId,
      taxName: rate?.name || '',
      taxRate: Number(rate?.rate || 0),
      taxMode,
      discountPercent,
      ...calculateLineAmounts(quantity, unitPrice, rate?.rate || 0, taxMode, discountAmount)
    };
  });
}
