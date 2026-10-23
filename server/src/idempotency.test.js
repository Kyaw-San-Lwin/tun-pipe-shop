import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashLogicalRequest, isValidIdempotencyKey } from "./utils/idempotency.js";
import { normalizeSaleIdempotencyPayload } from "./controllers/saleController.js";

describe("checkout idempotency helpers", () => {
  it("accepts a bounded, safe key alphabet", () => {
    assert.equal(isValidIdempotencyKey("checkout_1234-abc"), true);
    assert.equal(isValidIdempotencyKey("short"), false);
    assert.equal(isValidIdempotencyKey("contains space"), false);
    assert.equal(isValidIdempotencyKey("x".repeat(129)), false);
  });

  it("hashes object keys independent of JSON property order", () => {
    assert.equal(
      hashLogicalRequest({ first: 1, second: { left: true, right: false } }),
      hashLogicalRequest({ second: { right: false, left: true }, first: 1 }),
    );
  });

  it("normalizes equivalent ID and quantity representations before hashing", () => {
    const first = normalizeSaleIdempotencyPayload({
      customerId: "4", saleType: "Wholesale", discount: "0",
      items: [{ productId: "2", productUnitId: "7", quantity: "3", unitPrice: "12.5" }],
    });
    const second = normalizeSaleIdempotencyPayload({
      saleType: "Wholesale", customerId: 4, discount: 0,
      items: [{ unitPrice: 12.5, quantity: 3, productUnitId: 7, productId: 2 }],
    });
    assert.equal(hashLogicalRequest(first), hashLogicalRequest(second));
  });

  it("keeps item order significant", () => {
    const first = normalizeSaleIdempotencyPayload({
      saleType: "Retail", discount: 0,
      items: [
        { productId: 1, productUnitId: 1, quantity: 1, unitPrice: 10 },
        { productId: 2, productUnitId: 2, quantity: 1, unitPrice: 20 },
      ],
    });
    const second = { ...first, items: [...first.items].reverse() };
    assert.notEqual(hashLogicalRequest(first), hashLogicalRequest(second));
  });
});
