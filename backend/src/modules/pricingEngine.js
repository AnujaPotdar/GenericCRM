import { roundMoney } from './inventoryCosting.js';

const strategyByCategory = Object.freeze({
  jewellery: 'weight-rate',
  hotel: 'booking-duration',
  restaurant: 'menu'
});

function pricingError(code, message) {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  return error;
}

function validDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeDiscount(input, amount) {
  const percent = input.discountPercent === undefined || input.discountPercent === ''
    ? 0
    : Number(input.discountPercent);
  const fixedAmount = input.discountAmount === undefined || input.discountAmount === ''
    ? 0
    : Number(input.discountAmount);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100 ||
      !Number.isFinite(fixedAmount) || fixedAmount < 0 ||
      (percent > 0 && fixedAmount > 0) || fixedAmount > amount) {
    throw pricingError('INVALID_DISCOUNT', 'Discount must be a percentage from 0 to 100 or a non-negative amount not exceeding the line price.');
  }
  const discountAmount = roundMoney(fixedAmount || amount * percent / 100);
  return { discountPercent: percent, discountAmount };
}

function discountFields(discount) {
  return { discountAmount: discount.discountAmount };
}

function calculateFixed(input, configuration = {}) {
  const quantity = Number(input.quantity);
  const unitPrice = Number(input.unitPrice);
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
    throw pricingError('INVALID_FIXED_PRICE', 'Fixed-price items require a positive quantity and non-negative unit price.');
  }
  const gross = roundMoney(quantity * unitPrice);
  const discount = normalizeDiscount(input, gross);
  const allowedAttributes = new Set(
    configuration.variantAttributes?.length
      ? configuration.variantAttributes
      : ['size', 'color', 'brand']
  );
  const variant = {};
  if (input.variant && typeof input.variant === 'object' && !Array.isArray(input.variant)) {
    for (const [key, value] of Object.entries(input.variant)) {
      if (!allowedAttributes.has(key)) continue;
      if (typeof value !== 'string' || value.trim().length > 100) {
        throw pricingError('INVALID_PRODUCT_VARIANT', 'Variant values must be text no longer than 100 characters.');
      }
      if (value.trim()) variant[key] = value.trim();
    }
  }
  return {
    quantity,
    unitPrice,
    ...discountFields(discount),
    pricingSnapshot: {
      strategy: 'fixed',
      quantity,
      unitPrice,
      discountPercent: discount.discountPercent,
      discountAmount: discount.discountAmount,
      variant: Object.keys(variant).length ? variant : null
    }
  };
}

function calculateWeightRate(input, configuration = {}) {
  const metalType = typeof input.metalType === 'string' ? input.metalType.trim().toLowerCase() : '';
  const rate = Number(configuration.metalRates?.[metalType]);
  const quantity = Number(input.quantity === undefined ? 1 : input.quantity);
  const purity = Number(input.purity);
  const grossWeight = Number(input.grossWeight);
  const netWeight = Number(input.netWeight);
  const makingCharge = Number(input.makingCharge || 0);
  const wastagePercent = Number(input.wastagePercent || 0);
  const stoneCharge = Number(input.stoneCharge || 0);

  if (!metalType || !Number.isFinite(rate) || rate <= 0) {
    throw pricingError('METAL_RATE_UNAVAILABLE', 'A positive tenant-configured rate is required for the selected metal.');
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000 ||
      !Number.isFinite(purity) || purity <= 0 || purity > 100 ||
      !Number.isFinite(grossWeight) || grossWeight <= 0 ||
      !Number.isFinite(netWeight) || netWeight <= 0 || netWeight > grossWeight ||
      !Number.isFinite(makingCharge) || makingCharge < 0 ||
      !Number.isFinite(wastagePercent) || wastagePercent < 0 || wastagePercent > 100 ||
      !Number.isFinite(stoneCharge) || stoneCharge < 0) {
    throw pricingError('INVALID_WEIGHT_PRICING', 'Enter valid purity, gross/net weights, making charge, wastage percentage, and stone charge.');
  }

  const metalValue = roundMoney(netWeight * rate * purity / 100);
  const makingChargeMode = configuration.makingChargeMode === 'percentage' ? 'percentage' : 'fixed';
  const makingChargeValue = makingChargeMode === 'percentage'
    ? roundMoney(metalValue * makingCharge / 100)
    : roundMoney(makingCharge);
  const wastageCharge = roundMoney(metalValue * wastagePercent / 100);
  const unitSubtotal = roundMoney(metalValue + makingChargeValue + wastageCharge + stoneCharge);
  const subtotal = roundMoney(unitSubtotal * quantity);
  const discount = normalizeDiscount(input, subtotal);

  return {
    quantity,
    unitPrice: unitSubtotal,
    ...discountFields(discount),
    pricingSnapshot: {
      strategy: 'weight-rate',
      metalType,
      quantity,
      metalRatePerGram: rate,
      purity,
      grossWeight,
      netWeight,
      metalValue,
      makingChargeMode,
      makingChargeInput: makingCharge,
      makingChargeAmount: makingChargeValue,
      wastagePercent,
      wastageCharge,
      stoneCharge: roundMoney(stoneCharge),
      subtotal,
      discountPercent: discount.discountPercent,
      discountAmount: discount.discountAmount,
      totalBeforeTax: roundMoney(subtotal - discount.discountAmount)
    }
  };
}

function calculateBookingDuration(input, configuration = {}) {
  const checkIn = input.checkIn;
  const checkOut = input.checkOut;
  const nightlyRate = Number(input.nightlyRate);
  const guests = Number(input.guests);
  if (!validDateOnly(checkIn) || !validDateOnly(checkOut) || checkOut <= checkIn ||
      !Number.isFinite(nightlyRate) || nightlyRate < 0 ||
      !Number.isInteger(guests) || guests < 1 || guests > 100) {
    throw pricingError('INVALID_BOOKING_PRICE', 'Provide valid stay dates, nightly rate, and guest count.');
  }
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00.000Z`) - Date.parse(`${checkIn}T00:00:00.000Z`)) / 86400000);
  let roomSubtotal = 0;
  const nightlyRates = [];
  for (let offset = 0; offset < nights; offset += 1) {
    const date = new Date(Date.parse(`${checkIn}T00:00:00.000Z`) + offset * 86400000).toISOString().slice(0, 10);
    const seasonalRate = (configuration.seasonalRates || []).find((season) =>
      season.startDate <= date && date <= season.endDate
    );
    const rate = Number(seasonalRate?.nightlyRate ?? nightlyRate);
    if (!Number.isFinite(rate) || rate < 0) {
      throw pricingError('INVALID_SEASONAL_RATE', 'Seasonal nightly rates must be non-negative numbers.');
    }
    roomSubtotal = roundMoney(roomSubtotal + rate);
    nightlyRates.push({ date, rate, seasonName: seasonalRate?.name || '' });
  }

  const services = Array.isArray(input.services) ? input.services : [];
  if (services.some((service) => !service || typeof service.name !== 'string' ||
      !Number.isFinite(Number(service.amount)) || Number(service.amount) < 0)) {
    throw pricingError('INVALID_BOOKING_SERVICE', 'Booking services require a name and a non-negative amount.');
  }
  const serviceTotal = roundMoney(services.reduce((sum, service) => sum + Number(service.amount), 0));
  const subtotal = roundMoney(roomSubtotal + serviceTotal);
  const discount = normalizeDiscount(input, subtotal);
  return {
    nights,
    unitPrice: subtotal,
    ...discountFields(discount),
    roomSubtotal,
    serviceTotal,
    subtotal,
    totalBeforeTax: roundMoney(subtotal - discount.discountAmount),
    pricingSnapshot: {
      strategy: 'booking-duration',
      checkIn,
      checkOut,
      nights,
      guests,
      nightlyRates,
      roomSubtotal,
      services: services.map((service) => ({ name: service.name.trim(), amount: roundMoney(Number(service.amount)) })),
      serviceTotal,
      subtotal,
      discountPercent: discount.discountPercent,
      discountAmount: discount.discountAmount,
      totalBeforeTax: roundMoney(subtotal - discount.discountAmount)
    }
  };
}

function calculateMenu(input, configuration = {}) {
  const result = calculateFixed(input, configuration);
  const serviceChargePercent = Number(configuration.serviceChargePercent || 0);
  if (!Number.isFinite(serviceChargePercent) || serviceChargePercent < 0 || serviceChargePercent > 100) {
    throw pricingError('INVALID_MENU_PRICING', 'Restaurant service charge must be between 0 and 100 percent.');
  }
  const serviceChargeAmount = roundMoney(result.unitPrice * serviceChargePercent / 100);
  const serviceChargeTotal = roundMoney(serviceChargeAmount * result.quantity);
  return {
    ...result,
    unitPrice: roundMoney(result.unitPrice + serviceChargeAmount),
    pricingSnapshot: {
      ...result.pricingSnapshot,
      strategy: 'menu',
      baseUnitPrice: result.unitPrice,
      serviceChargePercent,
      serviceChargeAmount,
      serviceChargeTotal
    }
  };
}

export const pricingStrategies = Object.freeze({
  fixed: Object.freeze({ id: 'fixed', calculate: calculateFixed }),
  'weight-rate': Object.freeze({ id: 'weight-rate', calculate: calculateWeightRate }),
  'booking-duration': Object.freeze({ id: 'booking-duration', calculate: calculateBookingDuration }),
  menu: Object.freeze({ id: 'menu', calculate: calculateMenu })
});

export function pricingStrategyForCategory(categoryId) {
  return strategyByCategory[categoryId] || 'fixed';
}

export function calculatePrice(categoryId, input, context = {}) {
  const strategyId = pricingStrategyForCategory(categoryId);
  const strategy = pricingStrategies[strategyId];
  return strategy.calculate(input, context.configuration || {});
}

function validateVariantAttributes(attributes) {
  const variantAttributes = Array.isArray(attributes) ? attributes : [];
  const allowedAttributes = new Set(['size', 'color', 'brand']);
  if (variantAttributes.length > 3 || variantAttributes.some((attribute) =>
    typeof attribute !== 'string' || !allowedAttributes.has(attribute.trim().toLowerCase())
  ) || new Set(variantAttributes.map((attribute) => attribute.trim().toLowerCase())).size !== variantAttributes.length) {
    return { error: { code: 'INVALID_VARIANT_ATTRIBUTES', message: 'Variant attributes may contain size, color, and brand once each.' } };
  }
  return { value: variantAttributes.map((attribute) => attribute.trim().toLowerCase()) };
}

export function validatePricingConfiguration(categoryId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: { code: 'INVALID_PRICING_CONFIGURATION', message: 'Pricing configuration must be an object.' } };
  }
  if (categoryId === 'jewellery') {
    const metalRates = input.metalRates;
    const allowedMetals = ['gold', 'silver', 'platinum', 'mixed'];
    if (!metalRates || typeof metalRates !== 'object' || Array.isArray(metalRates) ||
        Object.keys(metalRates).some((metal) => !allowedMetals.includes(metal)) ||
        Object.values(metalRates).some((rate) => !Number.isFinite(Number(rate)) || Number(rate) < 0) ||
        !['fixed', 'percentage'].includes(input.makingChargeMode || 'fixed')) {
      return { error: { code: 'INVALID_JEWELLERY_PRICING', message: 'Provide valid non-negative metal rates and a supported making-charge mode.' } };
    }
    return { value: { metalRates: Object.fromEntries(allowedMetals.map((metal) => [metal, Number(metalRates[metal] || 0)])), makingChargeMode: input.makingChargeMode || 'fixed' } };
  }
  if (categoryId === 'hotel') {
    const seasonalRates = Array.isArray(input.seasonalRates) ? input.seasonalRates : [];
    const invalidSeason = seasonalRates.some((season) =>
      !season || typeof season.name !== 'string' || season.name.trim().length > 80 ||
      !validDateOnly(season.startDate) || !validDateOnly(season.endDate) || season.endDate < season.startDate ||
      !Number.isFinite(Number(season.nightlyRate)) || Number(season.nightlyRate) < 0
    );
    const sortedRates = invalidSeason
      ? []
      : [...seasonalRates].sort((left, right) => left.startDate.localeCompare(right.startDate));
    const hasOverlap = sortedRates.some((season, index) =>
      index > 0 && sortedRates[index - 1].endDate >= season.startDate
    );
    if (seasonalRates.length > 100 || invalidSeason || hasOverlap) {
      return { error: { code: 'INVALID_HOTEL_PRICING', message: 'Seasonal rates require a name, valid date range, and non-negative nightly rate.' } };
    }
    return {
      value: {
        seasonalRates: seasonalRates.map((season) => ({
          name: season.name.trim(),
          startDate: season.startDate,
          endDate: season.endDate,
          nightlyRate: Number(season.nightlyRate)
        }))
      }
    };
  }
  if (categoryId === 'restaurant') {
    const serviceChargePercent = Number(input.serviceChargePercent || 0);
    if (!Number.isFinite(serviceChargePercent) || serviceChargePercent < 0 || serviceChargePercent > 100) {
      return { error: { code: 'INVALID_MENU_PRICING', message: 'Restaurant service charge must be between 0 and 100 percent.' } };
    }
    const variants = validateVariantAttributes(input.variantAttributes);
    if (variants.error) return variants;
    return { value: { serviceChargePercent, variantAttributes: variants.value } };
  }
  const variants = validateVariantAttributes(input.variantAttributes);
  return variants.error ? variants : { value: { variantAttributes: variants.value } };
}
