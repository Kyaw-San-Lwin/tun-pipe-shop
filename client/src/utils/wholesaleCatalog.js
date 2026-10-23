import {
  aggregateAvailabilityByUnit,
  parseNumber,
  resolveUnitPrice,
} from "./salesHelpers.js";

export function buildWholesaleLine({ product, unit, pricingRules, availability, customerId, quantity }) {
  const availabilityByUnit = aggregateAvailabilityByUnit(availability);
  return {
    productId: product.productId,
    productUnitId: unit?.productUnitId || "",
    productName: product.productName,
    unitName: unit?.unitName || "",
    unitPrice: parseNumber(resolveUnitPrice(pricingRules, unit, "Wholesale", customerId)),
    quantity,
    available: availabilityByUnit[unit?.unitName]?.quantity ?? 0,
    unit,
    pricingRules,
  };
}

export function repriceWholesaleLines(lines, customerId) {
  return lines.map((line) => ({
    ...line,
    unitPrice: parseNumber(resolveUnitPrice(line.pricingRules, line.unit, "Wholesale", customerId)),
  }));
}
