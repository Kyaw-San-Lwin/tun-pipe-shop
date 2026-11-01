import test from "node:test";
import assert from "node:assert/strict";
import { errorHandler, notFound } from "./errorMiddleware.js";

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("returns a safe message for unexpected server errors", () => {
  const res = responseRecorder();
  errorHandler(Object.assign(new Error("ER_NO_SUCH_TABLE SELECT * FROM secret_table"), { code: "ER_NO_SUCH_TABLE" }), {}, res, () => {});
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.code, "INTERNAL_ERROR");
  assert.match(res.body.message, /couldn't complete this action/i);
  assert.doesNotMatch(JSON.stringify(res.body), /ER_NO_SUCH_TABLE|SELECT|secret_table/i);
});

test("keeps business status and wording for safe errors", () => {
  const res = responseRecorder();
  errorHandler(Object.assign(new Error("Only an Owner may override the configured product price."), { statusCode: 403 }), {}, res, () => {});
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Only an Owner may override the configured product price.");
});

test("returns a user-friendly not-found response without exposing the URL", () => {
  const res = responseRecorder();
  notFound({ method: "GET", originalUrl: "/api/private/path" }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.code, "NOT_FOUND");
  assert.doesNotMatch(JSON.stringify(res.body), /private|api/i);
});
