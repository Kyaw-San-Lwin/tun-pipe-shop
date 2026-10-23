import test from "node:test";
import assert from "node:assert/strict";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../src/utils/idempotency.js";

test("keeps an idempotency key stable for the same payload and isolates scopes", () => {
  const firstRef = { current: null };
  const otherScopeRef = { current: null };
  const payload = { amount: 25, saleId: 8 };
  const firstKey = checkoutIdempotencyKey(firstRef, payload, "sale-payment-8");
  assert.equal(checkoutIdempotencyKey(firstRef, payload, "sale-payment-8"), firstKey);
  const otherKey = checkoutIdempotencyKey(otherScopeRef, payload, "receipt-allocation-4");
  assert.notEqual(otherKey, firstKey);
  clearCheckoutIdempotencyKey(firstRef, "sale-payment-8");
  assert.equal(firstRef.current, null);
  const nextKey = checkoutIdempotencyKey(firstRef, payload, "sale-payment-8");
  assert.notEqual(nextKey, firstKey);
  assert.notEqual(nextKey, otherKey);
});
