import assert from "node:assert/strict";
import test from "node:test";
import pool from "../config/db.js";
import { getSaleDeliveryLines, listDeliveries, validateDelivery } from "./deliveryController.js";

test("delivery packaging notes are optional and limited to 255 characters", () => {
  const request = {
    saleId: 42,
    deliveryAddress: "Shop address",
    items: [{ saleItemId: 7, quantity: 40, packagingDetails: "4 bundles of 10 pipes" }],
  };
  assert.equal(validateDelivery(request), null);
  assert.equal(validateDelivery({ ...request, items: [{ ...request.items[0], packagingDetails: "x".repeat(256) }] }), "Packaging details must be 255 characters or fewer.");
  assert.equal(validateDelivery({ ...request, items: [{ saleItemId: 7, quantity: 40 }] }), null);
});

test("delivery history labels aggregate rows as unallocated on a legacy schema", async () => {
  const originalExecute = pool.execute;
  const statements = [];
  pool.execute = async (sql) => {
    statements.push(sql);
    if (statements.length === 1) {
      const error = new Error("Unknown column 'd.carrier' in field list");
      error.code = "ER_BAD_FIELD_ERROR";
      throw error;
    }
    if (statements.length === 2) {
      return [[{
        deliveryId: 15,
        saleId: 42,
        deliveredQuantity: 6,
        carrier: null,
        trackingNumber: null,
      }], []];
    }
    const error = new Error("Table 'tun_pipe_shop.delivery_item' doesn't exist");
    error.code = "ER_NO_SUCH_TABLE";
    throw error;
  };

  let body;
  let forwardedError;
  const response = { json(value) { body = value; return this; } };
  try {
    await listDeliveries({ query: {} }, response, (error) => { forwardedError = error; });
    assert.equal(forwardedError, undefined);
    assert.equal(statements.length, 3);
    assert.deepEqual(body.deliveries[0].lineItems, []);
    assert.equal(body.deliveries[0].legacyUnallocated, true);
    assert.equal(body.deliveries[0].deliveredQuantity, 6);
  } finally {
    pool.execute = originalExecute;
  }
});

test("sale delivery setup reports when line tracking migration is missing", async () => {
  const originalExecute = pool.execute;
  let calls = 0;
  pool.execute = async () => {
    calls += 1;
    if (calls === 1) return [[{ saleId: 43 }], []];
    const error = new Error("Table 'tun_pipe_shop.delivery_item' doesn't exist");
    error.code = "ER_NO_SUCH_TABLE";
    throw error;
  };

  let statusCode;
  let body;
  const response = {
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
  };
  try {
    await getSaleDeliveryLines({ params: { saleId: "43" } }, response, (error) => { throw error; });
    assert.equal(statusCode, 503);
    assert.match(body.message, /migration 0007/);
    assert.equal(calls, 2);
  } finally {
    pool.execute = originalExecute;
  }
});
