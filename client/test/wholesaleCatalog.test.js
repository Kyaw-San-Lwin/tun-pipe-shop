import assert from "node:assert/strict";
import test from "node:test";
import { buildWholesaleLine, repriceWholesaleLines } from "../src/utils/wholesaleCatalog.js";

test("wholesale lines use customer-specific prices and sum stock across warehouses by unit", () => {
  const product = { productId: 7, productName: "PVC Pipe" };
  const piece = { productUnitId: 71, unitName: "Piece", isSalesUnit: true };
  const bundle = { productUnitId: 72, unitName: "Bundle", isSalesUnit: true };
  const rules = [
    { productUnitId: 71, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: "100", status: "Active" },
    { productUnitId: 71, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: "80", customerId: 1, status: "Active" },
    { productUnitId: 71, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: "70", customerId: 2, status: "Active" },
    { productUnitId: 72, salesUnit: "Bundle", pricingMethod: "WholesaleFixed", fixedPrice: "900", customerId: 2, status: "Active" },
  ];
  const stock = { warehouses: [
    { warehouseId: 1, unit: "Piece", quantity: 5 },
    { warehouseId: 2, unit: "Piece", quantity: 7 },
    { warehouseId: 2, unit: "Bundle", quantity: 2 },
  ] };

  const line = buildWholesaleLine({ product, unit: piece, pricingRules: rules, availability: stock, customerId: 1, quantity: 3 });
  assert.equal(line.unitPrice, 80);
  assert.equal(line.available, 12);
  assert.equal(line.productUnitId, 71);
  const switched = repriceWholesaleLines([line], 2);
  assert.equal(switched[0].unitPrice, 70);
  assert.equal(switched[0].quantity, 3);
  assert.equal(buildWholesaleLine({ product, unit: bundle, pricingRules: rules, availability: stock, customerId: 2, quantity: 1 }).available, 2);
});
