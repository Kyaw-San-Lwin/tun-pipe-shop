import test from "node:test";
import assert from "node:assert/strict";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "./idempotency.js";

test("keeps the same payment key for a retry and starts a new key after success", () => {
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map();
  try {
    globalThis.sessionStorage = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    };
    const ref = { current: null };
    const payload = { customerId: 7, amount: 1250, paymentMethod: "Cash" };

    const firstKey = checkoutIdempotencyKey(ref, payload, "payment-create");
    assert.equal(checkoutIdempotencyKey(ref, payload, "payment-create"), firstKey);
    clearCheckoutIdempotencyKey(ref, "payment-create");
    const nextKey = checkoutIdempotencyKey(ref, payload, "payment-create");
    assert.notEqual(nextKey, firstKey);
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = originalStorage;
  }
});
