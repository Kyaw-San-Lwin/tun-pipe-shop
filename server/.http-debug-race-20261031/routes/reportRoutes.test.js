import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateReportQuery } from "./reportRoutes.js";

function validate(query) {
  const result = { statusCode: 200, body: null, nextCalled: false };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  validateReportQuery({ query }, res, () => { result.nextCalled = true; });
  return result;
}

describe("report query validation", () => {
  it("accepts an inclusive single-day range", () => {
    assert.strictEqual(validate({ startDate: "2024-02-29", endDate: "2024-02-29" }).nextCalled, true);
  });

  it("rejects impossible dates and reversed ranges", () => {
    assert.strictEqual(validate({ startDate: "2026-02-30" }).statusCode, 400);
    assert.strictEqual(validate({ startDate: "2026-02-02", endDate: "2026-02-01" }).statusCode, 400);
  });

  it("rejects repeated or structured filter values", () => {
    assert.strictEqual(validate({ search: ["pipe", "shop"] }).statusCode, 400);
    assert.strictEqual(validate({ startDate: { gte: "2026-01-01" } }).statusCode, 400);
  });
});
