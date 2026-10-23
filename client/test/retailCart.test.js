import assert from "node:assert/strict";
import test from "node:test";
import { mergeRetailProductLine, runWithProductAddGuard } from "../src/utils/retailCart.js";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("simultaneous additions of different products merge into current cart state", async () => {
  const pending = new Set();
  let cart = [{ productId: "", quantity: "1" }];
  const requests = [deferred(), deferred()];
  const add = (productId, request) => runWithProductAddGuard(pending, productId, async () => {
    const availability = await request.promise;
    cart = mergeRetailProductLine(cart, { productId, quantity: "1", availability });
  });

  const first = add(10, requests[0]);
  const second = add(11, requests[1]);
  requests[1].resolve({ available: 4 });
  requests[0].resolve({ available: 5 });
  await Promise.all([first, second]);

  assert.deepEqual(cart.map(({ productId }) => productId).sort(), [10, 11]);
});

test("rapid repeated addition of one product is guarded and existing quantity updates safely", async () => {
  const pending = new Set();
  let cart = [{ productId: "", quantity: "1" }];
  const request = deferred();
  let requestCount = 0;
  const add = () => runWithProductAddGuard(pending, 10, async () => {
    requestCount += 1;
    await request.promise;
    cart = mergeRetailProductLine(cart, { productId: 10, quantity: "1" });
  });

  const first = add();
  const duplicate = await add();
  request.resolve();
  const completed = await first;
  cart = mergeRetailProductLine(cart, { productId: 10, quantity: "1" });

  assert.equal(duplicate, false);
  assert.equal(completed, true);
  assert.equal(requestCount, 1);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, "2");
});

test("availability failure leaves cart unchanged and releases the pending guard", async () => {
  const pending = new Set();
  const cart = [{ productId: "", quantity: "1" }];
  const error = new Error("Availability service is unavailable.");

  await assert.rejects(
    runWithProductAddGuard(pending, 12, async () => { throw error; }),
    /Availability service is unavailable/,
  );

  assert.deepEqual(cart, [{ productId: "", quantity: "1" }]);
  assert.equal(pending.has(12), false);
});
