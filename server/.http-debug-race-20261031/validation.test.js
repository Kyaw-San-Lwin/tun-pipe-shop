import { describe, it } from "node:test";
import assert from "node:assert";
import {
  calculateStockStatus,
  validateAdjustment,
  validateInventory,
} from "../src/controllers/inventoryController.js";
import { validateUnit } from "../src/controllers/productUnitController.js";
import { validateCategory } from "../src/controllers/categoryController.js";
import { validateWarehouse } from "../src/controllers/warehouseController.js";
import { validateUser } from "../src/controllers/userController.js";
import { validateRegistration } from "../src/controllers/authController.js";
import { validatePricingRule } from "../src/controllers/pricingController.js";
import { validateCustomer } from "../src/controllers/customerController.js";
import { validateSupplier } from "../src/controllers/supplierController.js";
import { validateSale, saleTotal, buildSaleMovementReasonPatterns, matchesSaleMovementReason } from "../src/controllers/saleController.js";

describe("calculateStockStatus", () => {
  it("returns 'Out of Stock' when quantity is 0", () => {
    assert.strictEqual(calculateStockStatus(0, 10), "Out of Stock");
  });

  it("returns 'Low Stock' when quantity <= reorderLevel", () => {
    assert.strictEqual(calculateStockStatus(5, 10), "Low Stock");
    assert.strictEqual(calculateStockStatus(10, 10), "Low Stock");
  });

  it("returns 'Available' when quantity > reorderLevel", () => {
    assert.strictEqual(calculateStockStatus(15, 10), "Available");
  });
});

describe("validateAdjustment", () => {
  it("rejects non-numeric quantityDelta", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: "abc" }), "Quantity delta must be a non-zero number.");
  });

  it("rejects zero quantityDelta", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: 0 }), "Quantity delta must be a non-zero number.");
  });

  it("accepts positive quantityDelta", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: 5 }), null);
  });

  it("accepts negative quantityDelta", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: -3 }), null);
  });

  it("rejects reason longer than 255 chars", () => {
    const longReason = "a".repeat(256);
    assert.strictEqual(validateAdjustment({ quantityDelta: 1, reason: longReason }), "Reason must be 255 characters or fewer.");
  });

  it("rejects invalid movement type", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: 1, movementType: "Invalid" }), "Invalid movement type.");
  });

  it("accepts valid movement type", () => {
    assert.strictEqual(validateAdjustment({ quantityDelta: 1, movementType: "Purchase" }), null);
  });
});

describe("validateInventory", () => {
  it("requires valid productId", () => {
    assert.strictEqual(validateInventory({ productId: 0, warehouseId: 1, productUnitId: 1, quantity: 10, reorderLevel: 5 }), "A valid product is required.");
    assert.strictEqual(validateInventory({ productId: -1, warehouseId: 1, productUnitId: 1, quantity: 10, reorderLevel: 5 }), "A valid product is required.");
    assert.strictEqual(validateInventory({ productId: "abc", warehouseId: 1, productUnitId: 1, quantity: 10, reorderLevel: 5 }), "A valid product is required.");
  });

  it("requires valid warehouseId", () => {
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 0, productUnitId: 1, quantity: 10, reorderLevel: 5 }), "A valid warehouse is required.");
  });

  it("requires productUnitId or unit", () => {
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, quantity: 10, reorderLevel: 5 }), "A product unit is required.");
  });

  it("requires non-negative quantity", () => {
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, productUnitId: 1, quantity: -1, reorderLevel: 5 }), "Quantity must be zero or greater.");
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, productUnitId: 1, quantity: "", reorderLevel: 5 }), "Quantity must be zero or greater.");
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, productUnitId: 1, quantity: null, reorderLevel: 5 }), "Quantity must be zero or greater.");
  });

  it("requires non-negative reorderLevel", () => {
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, productUnitId: 1, quantity: 10, reorderLevel: -1 }), "Reorder level must be zero or greater, or left blank.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, productUnitId: 1, quantity: 10, reorderLevel: 5 }), null);
    assert.strictEqual(validateInventory({ productId: 1, warehouseId: 1, unit: "PCS", quantity: 0, reorderLevel: 0 }), null);
  });
});

describe("validateUnit (product unit controller)", () => {
  it("requires unitName", () => {
    assert.strictEqual(validateUnit({ unitName: "", unitType: "PCS", conversionType: "Fixed", conversionFactor: 1 }), "Unit name is required.");
  });

  it("requires unitType", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "", conversionType: "Fixed", conversionFactor: 1 }), "Unit type is required.");
  });

  it("requires valid conversionType", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Invalid", conversionFactor: 1 }), "Conversion type must be Fixed or Variable.");
  });

  it("requires positive conversionFactor for Fixed type", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: 0 }), "A fixed conversion factor must be greater than zero.");
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: -1 }), "A fixed conversion factor must be greater than zero.");
  });

  it("accepts valid Fixed unit", () => {
    assert.strictEqual(validateUnit({ unitName: "BOX", unitType: "PCS", conversionType: "Fixed", conversionFactor: 12 }), null);
  });

  it("accepts valid Variable unit", () => {
    assert.strictEqual(validateUnit({ unitName: "KG", unitType: "Weight", conversionType: "Variable" }), null);
  });

  it("rejects negative totalReorderLevel", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: 1, totalReorderLevel: -1 }), "Total reorder level must be a non-negative integer or left blank.");
  });
  it("rejects negative mainShopReorderLevel", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: 1, mainShopReorderLevel: -5 }), "Main shop reorder level must be a non-negative integer or left blank.");
  });
  it("accepts valid reorder levels", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: 1, totalReorderLevel: 10, mainShopReorderLevel: 5 }), null);
  });
});

describe("validateUnit status validation", () => {
  it("validates status", () => {
    assert.strictEqual(validateUnit({ unitName: "PCS", unitType: "PCS", conversionType: "Fixed", conversionFactor: 1, status: "Invalid" }), "Status must be Active or Inactive.");
  });
});

describe("validateWarehouse (controller)", () => {
  it("requires warehouseName and location", () => {
    assert.strictEqual(validateWarehouse({ warehouseName: "", location: "Loc", warehouseType: "Main Shop" }), "Warehouse name and location are required.");
    assert.strictEqual(validateWarehouse({ warehouseName: "Name", location: "", warehouseType: "Main Shop" }), "Warehouse name and location are required.");
  });

  it("requires valid warehouseType", () => {
    assert.strictEqual(validateWarehouse({ warehouseName: "Name", location: "Loc", warehouseType: "Invalid" }), "Warehouse type must be Main Shop or External Storage.");
  });

  it("validates status", () => {
    assert.strictEqual(validateWarehouse({ warehouseName: "Name", location: "Loc", warehouseType: "Main Shop", status: "Invalid" }), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateWarehouse({ warehouseName: "Main", location: "City", warehouseType: "Main Shop", status: "Active" }), null);
    assert.strictEqual(validateWarehouse({ warehouseName: "Storage", location: "Suburb", warehouseType: "External Storage", status: "Inactive" }), null);
  });
});

describe("validateCategory (controller)", () => {
  it("requires categoryName", () => {
    assert.strictEqual(validateCategory({ categoryName: "" }), "Category name is required.");
  });

  it("validates status", () => {
    assert.strictEqual(validateCategory({ categoryName: "Pipes", status: "Invalid" }), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateCategory({ categoryName: "Pipes", status: "Active" }), null);
    assert.strictEqual(validateCategory({ categoryName: "Fittings", status: "Inactive" }), null);
  });
});

describe("validateUser (controller)", () => {
  it("requires username", () => {
    assert.strictEqual(validateUser({ username: "", password: "pass1234", role: "Owner", status: "Active" }, true), "Username is required.");
  });

  it("requires password with 8+ chars when passwordRequired", () => {
    assert.strictEqual(validateUser({ username: "user", password: "short", role: "Owner", status: "Active" }, true), "Password must contain at least 8 characters.");
  });

  it("requires valid role", () => {
    assert.strictEqual(validateUser({ username: "user", password: "password123", role: "Invalid", status: "Active" }, true), "Role must be Owner or Staff.");
  });

  it("requires valid status", () => {
    assert.strictEqual(validateUser({ username: "user", password: "password123", role: "Owner", status: "Invalid" }, true), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateUser({ username: "user", password: "password123", role: "Owner", status: "Active" }, true), null);
    assert.strictEqual(validateUser({ username: "user", role: "Staff", status: "Inactive" }, false), null);
  });
});

describe("validateRegistration (auth)", () => {
  it("requires username", () => {
    assert.strictEqual(validateRegistration({ username: "", password: "password123", confirmPassword: "password123" }), "Username is required.");
  });

  it("requires password with 8+ chars", () => {
    assert.strictEqual(validateRegistration({ username: "user", password: "short", confirmPassword: "short" }), "Password must contain at least 8 characters.");
  });

  it("requires matching passwords", () => {
    assert.strictEqual(validateRegistration({ username: "user", password: "password123", confirmPassword: "different" }), "Passwords do not match.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateRegistration({ username: "user", password: "password123", confirmPassword: "password123" }), null);
  });
});

describe("validatePricingRule", () => {
  it("requires productId", () => {
    assert.strictEqual(validatePricingRule({ productUnitId: 1, pricingMethod: "Fixed" }), "A valid product is required.");
  });

  it("requires productUnitId", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, pricingMethod: "Fixed" }), "A valid sales unit is required.");
  });

  it("requires valid pricingMethod", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "Invalid" }), "Pricing method must be Fixed, WholesaleFixed, or Markup.");
  });

  it("validates status", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "Fixed", status: "Invalid" }), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "Fixed", status: "Active" }), null);
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 2, pricingMethod: "WholesaleFixed", status: "Active" }), null);
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 3, pricingMethod: "Markup", status: "Active" }), null);
  });
});

describe("validateCustomer", () => {
  it("requires customerName", () => {
    assert.strictEqual(validateCustomer({ customerName: "", phone: "123" }), "Customer name is required.");
  });

  it("requires phone", () => {
    assert.strictEqual(validateCustomer({ customerName: "Test", phone: "" }), "Phone number is required.");
  });

  it("requires valid customerType", () => {
    assert.strictEqual(validateCustomer({ customerName: "Test", phone: "123", customerType: "Invalid" }), "Customer type must be Retail or Wholesale.");
  });

  it("validates status", () => {
    assert.strictEqual(validateCustomer({ customerName: "Test", phone: "123", status: "Invalid" }), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateCustomer({ customerName: "Test", phone: "123", customerType: "Wholesale", status: "Active" }), null);
    assert.strictEqual(validateCustomer({ customerName: "Test", phone: "123", customerType: "Retail", status: "Active" }), null);
  });
});

describe("validateSupplier", () => {
  it("requires supplierName", () => {
    assert.strictEqual(validateSupplier({ supplierName: "" }), "Supplier name is required.");
  });

  it("validates status", () => {
    assert.strictEqual(validateSupplier({ supplierName: "Test", status: "Invalid" }), "Status must be Active or Inactive.");
  });

  it("accepts valid data", () => {
    assert.strictEqual(validateSupplier({ supplierName: "Test", phone: "123", address: "Yangon", status: "Active" }), null);
    assert.strictEqual(validateSupplier({ supplierName: "Test", status: "Inactive" }), null);
  });
});

describe("validatePricingRule customer-specific pricing", () => {
  it("accepts a valid customerId", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "WholesaleFixed", fixedPrice: 4500, customerId: 3, status: "Active" }), null);
  });

  it("rejects an invalid customerId", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "WholesaleFixed", fixedPrice: 4500, customerId: "abc", status: "Active" }), "A valid customer is required.");
  });

  it("accepts a general rule (no customerId)", () => {
    assert.strictEqual(validatePricingRule({ productId: 1, productUnitId: 1, pricingMethod: "Fixed", fixedPrice: 4500, status: "Active" }), null);
  });
});

describe("validateSale discount", () => {
  it("requires at least one product line", () => {
    assert.strictEqual(validateSale({ saleType: "Retail", items: [] }), "At least one product line is required.");
  });

  it("accepts a zero discount", () => {
    assert.strictEqual(validateSale({ saleType: "Retail", discount: 0, payment: { amount: 200, paymentMethod: "Cash" }, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 100 }] }), null);
  });

  it("requires a payment for a completed retail sale", () => {
    assert.match(validateSale({ saleType: "Retail", discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 }] }), /requires full payment/i);
  });

  it("accepts a positive discount", () => {
    assert.strictEqual(validateSale({ saleType: "Wholesale", customerId: 1, discount: 100, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 100 }] }), null);
  });

  it("rejects a negative discount", () => {
    assert.strictEqual(validateSale({ saleType: "Retail", discount: -50, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 100 }] }), "Discount must be zero or greater.");
  });
});

describe("saleTotal", () => {
  const items = [{ quantity: 2, unitPrice: 100 }, { quantity: 3, unitPrice: 50 }];

  it("sums line totals without discount", () => {
    assert.strictEqual(saleTotal(items, 0), 350);
  });

  it("subtracts the discount", () => {
    assert.strictEqual(saleTotal(items, 100), 250);
  });

  it("does not go below zero", () => {
    assert.strictEqual(saleTotal(items, 500), 0);
  });

  it("ignores a non-numeric discount", () => {
    assert.strictEqual(saleTotal(items, "abc"), 350);
  });
});

describe("buildSaleMovementReasonPatterns", () => {
  it("returns empty array for invalid saleId", () => {
    assert.deepStrictEqual(buildSaleMovementReasonPatterns(null), []);
    assert.deepStrictEqual(buildSaleMovementReasonPatterns(0), []);
    assert.deepStrictEqual(buildSaleMovementReasonPatterns("abc"), []);
  });

  it("returns all four reason patterns for a valid saleId", () => {
    const patterns = buildSaleMovementReasonPatterns(42);
    assert.deepStrictEqual(patterns, [
      "Sale #42",
      "Fulfilment for sale #42",
      "Fulfilment for WS-42",
      "Fulfilment for RS-42",
    ]);
  });

  it("accepts numeric string saleId", () => {
    const patterns = buildSaleMovementReasonPatterns("7");
    assert.strictEqual(patterns[0], "Sale #7");
    assert.strictEqual(patterns[1], "Fulfilment for sale #7");
  });
});

describe("matchesSaleMovementReason", () => {
  const saleId = 123;

  it("matches legacy 'Sale #ID' reason", () => {
    assert.strictEqual(matchesSaleMovementReason("Sale #123", saleId), true);
  });

  it("matches server default 'Fulfilment for sale #ID' reason", () => {
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for sale #123", saleId), true);
  });

  it("matches client wholesale 'Fulfilment for WS-ID' reason", () => {
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for WS-123", saleId), true);
  });

  it("matches client wholesale 'Fulfilment for WS-ID' with suffix", () => {
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for WS-123 partial", saleId), true);
  });

  it("matches client retail 'Fulfilment for RS-ID' reason", () => {
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for RS-123", saleId), true);
  });

  it("does NOT match a different sale's reason", () => {
    assert.strictEqual(matchesSaleMovementReason("Sale #456", saleId), false);
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for sale #456", saleId), false);
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for WS-456", saleId), false);
    assert.strictEqual(matchesSaleMovementReason("Fulfilment for RS-456", saleId), false);
  });

  it("returns false for null/undefined reason", () => {
    assert.strictEqual(matchesSaleMovementReason(null, saleId), false);
    assert.strictEqual(matchesSaleMovementReason(undefined, saleId), false);
    assert.strictEqual(matchesSaleMovementReason("", saleId), false);
  });

  it("returns false for invalid saleId", () => {
    assert.strictEqual(matchesSaleMovementReason("Sale #123", null), false);
    assert.strictEqual(matchesSaleMovementReason("Sale #123", 0), false);
  });
});
