import test from "node:test";
import assert from "node:assert/strict";
import { getUserFriendlyError, mapApiError } from "./errors.js";

test("maps common business errors to clear next steps", () => {
  assert.match(mapApiError({ status: 400, payload: { message: "Insufficient stock for requested quantity" } }), /selected warehouse/i);
  assert.match(mapApiError({ status: 400, payload: { message: "Payment exceeds the selected sale's outstanding balance." } }), /remaining balance/i);
  assert.match(mapApiError({ status: 401, path: "/auth/login", payload: { message: "Invalid username or password." } }), /username or password is incorrect/i);
  assert.match(mapApiError({ status: 403 }), /permission/i);
});

test("hides database details and stack traces", () => {
  const message = mapApiError({ status: 500, payload: { message: "ER_NO_SUCH_TABLE: SELECT * FROM sale" } });
  assert.match(message, /couldn't complete this action/i);
  assert.doesNotMatch(message, /ER_NO_SUCH_TABLE|SELECT|sale/i);
  assert.doesNotMatch(getUserFriendlyError(new Error("TypeError: bad thing at file.js:10:2")), /TypeError|file\.js/i);
});

test("uses a friendly connection message for network failures", () => {
  assert.match(getUserFriendlyError(new TypeError("Failed to fetch")), /couldn't connect/i);
});

test("keeps safe field validation guidance", () => {
  assert.equal(mapApiError({ status: 400, payload: { message: "Please enter the product name." } }), "Please enter the product name.");
});
