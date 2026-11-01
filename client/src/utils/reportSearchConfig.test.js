import assert from "node:assert/strict";
import test from "node:test";
import { reportSearchConfig, reportSearchHelperText } from "./reportSearchConfig.js";

test("every report with a backend search filter has a specific label and supported-field placeholder", () => {
  const reportIdsWithSearch = [
    "sales", "product-sales", "retail-sales", "wholesale-sales", "inventory",
    "low-stock", "out-of-stock", "stock-movements", "customer-payments",
    "outstanding-balances", "goods-receiving", "sales-returns", "deliveries",
    "material-issues", "external-procurements",
  ];

  assert.deepStrictEqual(Object.keys(reportSearchConfig).sort(), [...reportIdsWithSearch].sort());
  for (const reportId of reportIdsWithSearch) {
    const { label, placeholder } = reportSearchConfig[reportId];
    assert.ok(label && !/^search$/i.test(label), `${reportId} should have a specific accessible label`);
    assert.ok(placeholder && !/^search\.{0,3}$/i.test(placeholder), `${reportId} should describe searchable input`);
  }
  assert.match(reportSearchHelperText, /other filters/i);
  assert.match(reportSearchHelperText, /Generate Report/);
});

test("Warehouse Stock and Forecast Results do not advertise unsupported free-text filters", () => {
  assert.strictEqual(Object.hasOwn(reportSearchConfig, "warehouse-stock"), false);
  assert.strictEqual(Object.hasOwn(reportSearchConfig, "forecast-results"), false);
});
