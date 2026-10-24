import test from "node:test";
import assert from "node:assert/strict";
import { computeDeliveryStatus } from "./salesHelpers.js";

test("delivery status uses line quantities and exposes unallocated legacy history", () => {
  const lines = [
    { orderedQuantity: 10, deliveredQuantity: 4 },
    { orderedQuantity: 2, deliveredQuantity: 0 },
  ];
  assert.equal(computeDeliveryStatus([{ status: "Delivered" }], { lines, legacyUnallocatedQuantity: 0 }), "Partially Delivered");
  assert.equal(computeDeliveryStatus([{ status: "Delivered" }], {
    lines: [{ orderedQuantity: 10, deliveredQuantity: 10 }], legacyUnallocatedQuantity: 0,
  }), "Delivered");
  assert.equal(computeDeliveryStatus([{ status: "Delivered" }], { lines, legacyUnallocatedQuantity: 3 }), "Legacy deliveries unallocated");
});

test("delivery status uses active shipment state when no delivered quantities exist", () => {
  const lines = [{ orderedQuantity: 10, deliveredQuantity: 0 }];
  assert.equal(computeDeliveryStatus([{ status: "In Transit" }], { lines, legacyUnallocatedQuantity: 0 }), "In Transit");
  assert.equal(computeDeliveryStatus([{ status: "Pending" }], { lines, legacyUnallocatedQuantity: 0 }), "Pending");
  assert.equal(computeDeliveryStatus([{ status: "Failed" }], { lines, legacyUnallocatedQuantity: 0 }), "Failed");
  assert.equal(computeDeliveryStatus([], { lines, legacyUnallocatedQuantity: 0 }), "Not Assigned");
});
