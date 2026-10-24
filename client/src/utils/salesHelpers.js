export const SALE_TYPES = ["Retail", "Wholesale"];
export const SALE_STATUSES = ["Draft", "Completed", "Cancelled"];
export const DELIVERY_STATUSES = [
  "Pending",
  "In Transit",
  "Delivered",
  "Failed",
];
export const PAYMENT_METHODS = ["Cash", "Bank Transfer", "Cheque", "Other"];
export const PAYMENT_STATUSES = ["Pending", "Completed", "Failed", "Cancelled"];
export const PROCUREMENT_TYPES = ["Customer Order", "Stock Replenishment"];
export const CURRENCY_CODE = "MMK";

export function formatCurrency(value) {
  return `${Number(value || 0).toLocaleString("en-MM")} ${CURRENCY_CODE}`;
}

export function formatNumber(value, decimals = 3) {
  return Number(value || 0).toLocaleString("en-MM", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function formatDate(
  dateString,
  options = { day: "2-digit", month: "short", year: "numeric" },
) {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-MM", { ...options, timeZone: "Asia/Yangon" });
}

export function formatDateTime(dateString) {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-MM", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Yangon",
  });
}

export function parseNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function getSalesUnits(productUnits) {
  if (!Array.isArray(productUnits) || productUnits.length === 0) return [];
  const salesUnits = productUnits.filter((u) => u.isSalesUnit);
  return salesUnits.length > 0 ? salesUnits : productUnits;
}

export function getDefaultSalesUnit(productUnits) {
  const units = getSalesUnits(productUnits);
  return units[0]?.unitName || "";
}

export function resolveUnitPrice(rules, unit, saleType, customerId) {
  if (!Array.isArray(rules) || rules.length === 0 || !unit || typeof unit !== "object") return "";
  const active = rules.filter(
    (r) => (r.salesUnit === unit || String(r.productUnitId) === String(unit.productUnitId)) && (r.status === "Active" || !r.status),
  );
  if (active.length === 0) return "";

  const pick = (method) => {
    const byCustomer = customerId
      ? active.find(
          (r) =>
            r.pricingMethod === method &&
            r.customerId != null &&
            String(r.customerId) === String(customerId) &&
            parseNumber(r.fixedPrice) >= 0,
        )
      : undefined;
    if (byCustomer) return byCustomer;
    const general = active.find(
      (r) =>
        r.pricingMethod === method &&
        r.customerId == null &&
        parseNumber(r.fixedPrice) >= 0,
    );
    if (general) return general;
    return active.find(
      (r) => r.pricingMethod === method && parseNumber(r.fixedPrice) >= 0,
    );
  };

  if (saleType === "Wholesale") {
    const rule = pick("WholesaleFixed");
    if (rule) return parseNumber(rule.fixedPrice);
  } else if (saleType === "Retail") {
    const rule = pick("Fixed");
    if (rule) return parseNumber(rule.fixedPrice);
  }
  const fallback = pick("Fixed") || pick("WholesaleFixed");
  if (fallback) return parseNumber(fallback.fixedPrice);
  return "";
}

export function getStockStatus(quantity, reorderLevel) {
  if (parseNumber(quantity) === 0) return "Out of Stock";
  if (parseNumber(quantity) <= parseNumber(reorderLevel)) return "Low Stock";
  return "Available";
}

export function aggregateAvailabilityByUnit(availability) {
  if (!availability) return {};
  const byUnit = {};
  for (const warehouse of availability.warehouses || []) {
    const unit = warehouse.unit;
    if (!byUnit[unit]) {
      byUnit[unit] = { quantity: 0, warehouses: [], reorderLevel: Infinity };
    }
    byUnit[unit].quantity += parseNumber(warehouse.quantity);
    byUnit[unit].warehouses.push({
      warehouseId: warehouse.warehouseId,
      warehouseName: warehouse.warehouseName,
      warehouseType: warehouse.warehouseType,
      quantity: parseNumber(warehouse.quantity),
      stockStatus: warehouse.stockStatus,
      reorderLevel: parseNumber(warehouse.reorderLevel),
    });
    if (parseNumber(warehouse.reorderLevel) < byUnit[unit].reorderLevel) {
      byUnit[unit].reorderLevel = parseNumber(warehouse.reorderLevel);
    }
  }
  for (const unit of Object.keys(byUnit)) {
    byUnit[unit].stockStatus = getStockStatus(
      byUnit[unit].quantity,
      byUnit[unit].reorderLevel,
    );
  }
  return byUnit;
}

export function getStockStatusClass(stockStatus) {
  if (stockStatus === "Available") return "badge-green";
  if (stockStatus === "Low Stock") return "badge-amber";
  return "badge-red";
}

export function computePaymentStatus(totalSales, totalPayments) {
  const sales = parseNumber(totalSales);
  const payments = parseNumber(totalPayments);
  const balance = sales - payments;
  if (!sales && !payments) return "Outstanding";
  if (balance <= 0) return "Paid";
  if (payments > 0) return "Partially Paid";
  return "Outstanding";
}

export function computePaymentStatusFromBalance(balance) {
  const outstanding = parseNumber(balance);
  if (outstanding <= 0) return "Paid";
  return "Outstanding";
}

export function computeDeliveryStatus(deliveries, lineSummary = null) {
  if (lineSummary?.deliveryStatus) return lineSummary.deliveryStatus;
  if (Number(lineSummary?.legacyUnallocatedQuantity || 0) > 0) return "Legacy deliveries unallocated";
  const lines = lineSummary?.lines;
  if (Array.isArray(lines) && lines.length > 0) {
    if (lines.every((line) => parseNumber(line.deliveredQuantity) >= parseNumber(line.orderedQuantity))) return "Delivered";
    if (lines.some((line) => parseNumber(line.deliveredQuantity) > 0)) return "Partially Delivered";
  }
  if (!Array.isArray(deliveries) || deliveries.length === 0) return "Not Assigned";
  if (!Array.isArray(lines) && deliveries.every((delivery) => delivery.status === "Delivered")) return "Delivered";
  const activeStatuses = deliveries.filter((delivery) => delivery.status !== "Failed").map((delivery) => delivery.status);
  if (activeStatuses.includes("In Transit")) return "In Transit";
  if (activeStatuses.includes("Pending")) return "Pending";
  if (deliveries.some((delivery) => delivery.status === "Failed")) return "Failed";
  return "Not Assigned";
}

export function formatSaleReference(saleId, saleType) {
  const prefix = saleType === "Wholesale" ? "WS" : "RS";
  return `${prefix}-${saleId}`;
}

export function formatDeliveryReference(deliveryId) {
  return `DL-${deliveryId}`;
}

export function formatReturnReference(returnId) {
  return `RTN-${returnId}`;
}

export function getSaleDetailPath(sale) {
  const type = sale?.saleType === "Wholesale" ? "wholesale" : "retail";
  return `/sales/${type}/${sale?.saleId}`;
}

export function sumItemsTotal(items) {
  return items.reduce(
    (sum, item) =>
      sum + parseNumber(item.quantity) * parseNumber(item.unitPrice),
    0,
  );
}

export function distributeAdjustment(lines, adjustment) {
  const adj = parseNumber(adjustment) || 0;
  if (!adj)
    return lines.map((line) => ({
      ...line,
      unitPrice: parseNumber(line.unitPrice),
    }));
  const total = sumItemsTotal(lines);
  if (!total)
    return lines.map((line) => ({
      ...line,
      unitPrice: parseNumber(line.unitPrice),
    }));
  return lines.map((line) => {
    const qty = parseNumber(line.quantity);
    const price = parseNumber(line.unitPrice);
    const lineTotal = qty * price;
    if (!lineTotal) return { ...line, unitPrice: price };
    const share = (lineTotal / total) * adj;
    const newPrice = qty > 0 ? price + share / qty : price;
    return { ...line, unitPrice: Number(newPrice.toFixed(2)) };
  });
}

export function availabilityRows(availability) {
  if (!availability) return [];
  return availability.warehouses || [];
}

export function totalAvailableForUnit(availability, unitName) {
  if (!availability) return 0;
  const byUnit = aggregateAvailabilityByUnit(availability);
  return byUnit[unitName]?.quantity ?? 0;
}

export function stockStatusForQuantity(availability, unitName) {
  const byUnit = aggregateAvailabilityByUnit(availability);
  return byUnit[unitName]?.stockStatus || "Out of Stock";
}

export const SALE_TERM_MAP = {
  Wholesale: "Wholesale Order",
  Retail: "Retail Sale",
};

export function getMyanmarDateISO(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}
