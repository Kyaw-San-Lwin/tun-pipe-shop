import test from "node:test";
import assert from "node:assert/strict";
import { isValidReceivingTransition, validateGoodsReceipt, validateReceiptAllocation, validateReceivedLineQuantities } from "./goodsReceiptController.js";

const validLine = { productId: 1, productUnitId: 2, quantity: 3, unitCost: 10.25 };
const cargoHeader = {
  cargoGateName: "Cargo Gate 1",
  cargoArrivalDate: "2026-10-30",
  transportationMethod: "Shop Own Vehicle",
};

test("goods receipt validation requires cargo tracking for new single-line receipts", () => {
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine }), /cargo gate name/i);
  assert.equal(validateGoodsReceipt({ supplierId: 4, ...cargoHeader, ...validLine }), null);
});

test("goods receipt validation accepts multiple unit-priced product lines and shared header fields", () => {
  assert.equal(validateGoodsReceipt({
    supplierId: 4,
    receivedDate: "2026-10-30",
    notes: "Morning delivery",
    ...cargoHeader,
    items: [validLine, { productId: 8, productUnitId: 9, quantity: 1, unitCost: 0 }],
  }), null);
});

test("goods receipt validation rejects empty, fractional, and non-positive quantities", () => {
  assert.match(validateGoodsReceipt({ supplierId: 4, items: [] }), /at least one/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, quantity: 1.5 }), /whole number/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, quantity: 0 }), /whole number/i);
});

test("goods receipt validation rejects invalid costs, headers, dates, and client-controlled statuses", () => {
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, unitCost: -1 }), /unit cost/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, unitCost: 1.001 }), /two decimal places/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, receivedDate: "2026-02-30" }), /valid date/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...cargoHeader, ...validLine, status: "Allocated" }), /assigned by the server/i);
  assert.match(validateGoodsReceipt({ supplierId: 4, ...validLine, notes: "x".repeat(501) }), /500 characters/i);
});

test("receipt allocation rejects direct customer delivery until sale/order and delivery links are atomic", () => {
  const error = validateReceiptAllocation({
    productId: 1,
    quantity: 2,
    destinationType: "Customer",
    customerId: 4,
  });
  assert.equal(error.status, 409);
  assert.equal(error.code, "DIRECT_DELIVERY_NOT_INTEGRATED");
  assert.match(error.message, /linked to a sale or existing order and delivery record/i);
  assert.equal(validateReceiptAllocation({
    productId: 1,
    quantity: 2,
    destinationType: "Warehouse",
    warehouseId: 3,
  }), null);
});

test("cargo receipt validation accepts supported transportation and rejects invalid cargo metadata", () => {
  const request = {
    supplierId: 4,
    receivedDate: "2026-10-30",
    cargoGateName: "Cargo Gate 2",
    cargoArrivalDate: "2026-10-30",
    transportationMethod: "Cargo Gate Service",
    transportationCost: 1500.5,
    items: [validLine],
  };
  assert.equal(validateGoodsReceipt(request), null);
  assert.equal(validateGoodsReceipt({ ...request, transportationMethod: "Shop Own Vehicle", vehicleInformation: "Van 1" }), null);
  assert.match(validateGoodsReceipt({ ...request, transportationMethod: "Unknown Service" }), /shop own vehicle|cargo gate service/i);
  assert.match(validateGoodsReceipt({ ...request, cargoGateName: "" }), /cargo gate name/i);
  assert.match(validateGoodsReceipt({ ...request, transportationCost: -1 }), /transportation cost/i);
});

test("cargo receipt status transitions enforce collection, transit, and final confirmation", () => {
  assert.equal(isValidReceivingTransition("Awaiting Collection", "In Transit"), true);
  assert.equal(isValidReceivingTransition("Awaiting Collection", "Received"), false);
  assert.equal(isValidReceivingTransition("In Transit", "Partially Received"), true);
  assert.equal(isValidReceivingTransition("Received", "In Transit"), false);
});

test("shop receiving quantities support partial receipts and prevent over-, under-, and duplicate quantities", () => {
  const lines = [
    { receiptId: 10, expectedQuantity: 10, quantity: 0 },
    { receiptId: 11, expectedQuantity: 5, quantity: 0 },
  ];
  assert.deepEqual(validateReceivedLineQuantities(lines, [
    { receiptId: 10, receivedQuantity: 7 }, { receiptId: 11, receivedQuantity: 2 },
  ], "Partially Received").updates, [{ id: 10, received: 7 }, { id: 11, received: 2 }]);
  assert.match(validateReceivedLineQuantities(lines, [
    { receiptId: 10, receivedQuantity: 10 }, { receiptId: 11, receivedQuantity: 5 },
  ], "Partially Received").error, /use received/i);
  assert.match(validateReceivedLineQuantities(lines, [
    { receiptId: 10, receivedQuantity: 11 }, { receiptId: 11, receivedQuantity: 0 },
  ], "Partially Received").error, /exceed/i);
  assert.match(validateReceivedLineQuantities(lines, [
    { receiptId: 10, receivedQuantity: 10 },
  ], "Received").error, /each product line/i);
  assert.equal(validateReceivedLineQuantities(lines, [
    { receiptId: 10, receivedQuantity: 10 }, { receiptId: 11, receivedQuantity: 5 },
  ], "Received").totalReceived, 15);
});
