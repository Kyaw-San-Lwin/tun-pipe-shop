import assert from "node:assert/strict";
import test from "node:test";
import { buildReportFilterParams } from "./reportFilterParams.js";

test("report requests, pagination, and CSV requests retain active search and entity filters", () => {
  const filters = {
    startDate: "2026-10-01",
    endDate: "2026-10-31",
    customerId: "42",
    search: "ABC Construction",
    status: "Completed",
    productId: "",
  };
  const requestParams = buildReportFilterParams(filters);
  assert.deepStrictEqual(Object.fromEntries(requestParams), {
    startDate: "2026-10-01",
    endDate: "2026-10-31",
    customerId: "42",
    search: "ABC Construction",
    status: "Completed",
  });

  const pageParams = new URLSearchParams(requestParams);
  pageParams.set("page", "2");
  pageParams.set("pageSize", "25");
  assert.strictEqual(pageParams.get("search"), "ABC Construction");
  assert.strictEqual(pageParams.get("customerId"), "42");
  assert.strictEqual(pageParams.get("page"), "2");

  const csvParams = buildReportFilterParams(filters);
  assert.strictEqual(csvParams.get("search"), "ABC Construction");
  assert.strictEqual(csvParams.get("customerId"), "42");
  assert.strictEqual(csvParams.has("productId"), false);
});

test("clearing search omits it so the other selected filters can restore their full result set", () => {
  const params = buildReportFilterParams({ warehouseId: "7", search: "", categoryId: "3" });
  assert.strictEqual(params.has("search"), false);
  assert.strictEqual(params.get("warehouseId"), "7");
  assert.strictEqual(params.get("categoryId"), "3");
});
