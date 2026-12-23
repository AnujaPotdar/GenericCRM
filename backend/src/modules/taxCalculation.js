import { roundMoney } from './inventoryCosting.js';

export function calculateLineAmounts(quantity, unitPrice, taxRate = 0, taxMode = 'exclusive') {
  const grossAmount = roundMoney(Number(quantity) * Number(unitPrice));
  const rate = Number(taxRate);
  if (taxMode === 'inclusive' && rate > 0) {
    const taxAmount = roundMoney(grossAmount * rate / (100 + rate));
    return {
      subtotal: roundMoney(grossAmount - taxAmount),
      taxAmount,
      total: grossAmount
    };
  }

  const subtotal = grossAmount;
  const taxAmount = roundMoney(subtotal * rate / 100);
  return {
    subtotal,
    taxAmount,
    total: roundMoney(subtotal + taxAmount)
  };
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

    return {
      ...item,
      taxRateId,
      taxName: rate?.name || '',
      taxRate: Number(rate?.rate || 0),
      taxMode,
      ...calculateLineAmounts(item.quantity, item.unitPrice, rate?.rate || 0, taxMode)
    };
  });
}
