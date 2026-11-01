import assert from "node:assert/strict";
import test from "node:test";
import { buildDashboardUrl } from "./dashboardLogic.js";

test("dashboard data request targets the aggregate dashboard route and keeps section limits", () => {
  const url = new URL(buildDashboardUrl({
    lowStockPage: 2,
    pendingOrdersPage: 3,
    balancesPage: 4,
    deliveriesPage: 5,
    returnsPage: 6,
    forecastsPage: 7,
  }, 10), "http://localhost");

  assert.strictEqual(url.pathname, "/dashboard");
  assert.strictEqual(url.searchParams.get("low-stock-page"), "2");
  assert.strictEqual(url.searchParams.get("orders-page"), "3");
  assert.strictEqual(url.searchParams.get("balances-page"), "4");
  assert.strictEqual(url.searchParams.get("deliveries-page"), "5");
  assert.strictEqual(url.searchParams.get("returns-page"), "6");
  assert.strictEqual(url.searchParams.get("forecasts-page"), "7");
  assert.strictEqual(url.searchParams.get("month-limit"), "12");
  assert.strictEqual(url.searchParams.get("product-limit"), "10");
});
