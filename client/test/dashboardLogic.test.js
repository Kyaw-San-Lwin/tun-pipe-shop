import { describe, it } from "node:test";
import assert from "node:assert";
import {
  buildDashboardUrl,
  buildSectionUrl,
  extractDashboardData,
  normalizeDashboardData,
  isAbortError,
  buildOperationalAlerts,
} from "../../client/src/utils/dashboardLogic.js";

describe("buildDashboardUrl", () => {
  it("includes all section page params", () => {
    const url = buildDashboardUrl(
      {
        lowStockPage: 2,
        pendingOrdersPage: 1,
        balancesPage: 1,
        deliveriesPage: 3,
        returnsPage: 1,
        forecastsPage: 1,
      },
      10,
    );
    const params = new URLSearchParams(new URL(url, "http://localhost").search);
    assert.strictEqual(params.get("low-stock-page"), "2");
    assert.strictEqual(params.get("orders-page"), "1");
    assert.strictEqual(params.get("balances-page"), "1");
    assert.strictEqual(params.get("deliveries-page"), "3");
    assert.strictEqual(params.get("returns-page"), "1");
    assert.strictEqual(params.get("forecasts-page"), "1");
  });

  it("includes fixed limit params", () => {
    const url = buildDashboardUrl(
      {
        lowStockPage: 1,
        pendingOrdersPage: 1,
        balancesPage: 1,
        deliveriesPage: 1,
        returnsPage: 1,
        forecastsPage: 1,
      },
      10,
    );
    const params = new URLSearchParams(new URL(url, "http://localhost").search);
    assert.strictEqual(params.get("low-stock-limit"), "10");
    assert.strictEqual(params.get("orders-limit"), "10");
    assert.strictEqual(params.get("balances-limit"), "10");
    assert.strictEqual(params.get("deliveries-limit"), "10");
    assert.strictEqual(params.get("returns-limit"), "10");
    assert.strictEqual(params.get("forecasts-limit"), "10");
    assert.strictEqual(params.get("material-issues-limit"), "10");
    assert.strictEqual(params.get("month-limit"), "12");
    assert.strictEqual(params.get("product-limit"), "10");
  });

  it("starts with /dashboard", () => {
    const url = buildDashboardUrl(
      {
        lowStockPage: 1,
        pendingOrdersPage: 1,
        balancesPage: 1,
        deliveriesPage: 1,
        returnsPage: 1,
        forecastsPage: 1,
      },
      10,
    );
    assert.ok(url.startsWith("/dashboard?"));
  });
});

describe("buildSectionUrl", () => {
  it("builds low-stock URL", () => {
    assert.strictEqual(
      buildSectionUrl("lowStock", 2, 10),
      "/dashboard/low-stock?limit=10&page=2",
    );
  });

  it("builds pending-orders URL", () => {
    assert.strictEqual(
      buildSectionUrl("orders", 1, 10),
      "/dashboard/pending-orders?limit=10&page=1",
    );
  });

  it("builds outstanding-balances URL", () => {
    assert.strictEqual(
      buildSectionUrl("balances", 3, 10),
      "/dashboard/outstanding-balances?limit=10&page=3",
    );
  });

  it("builds pending-deliveries URL", () => {
    assert.strictEqual(
      buildSectionUrl("deliveries", 1, 10),
      "/dashboard/pending-deliveries?limit=10&page=1",
    );
  });

  it("builds recent-returns URL", () => {
    assert.strictEqual(
      buildSectionUrl("returns", 2, 5),
      "/dashboard/recent-returns?limit=5&page=2",
    );
  });

  it("builds latest-forecasts URL", () => {
    assert.strictEqual(
      buildSectionUrl("forecasts", 1, 10),
      "/dashboard/latest-forecasts?limit=10&page=1",
    );
  });

  it("throws for unknown section", () => {
    assert.throws(() => buildSectionUrl("unknown", 1, 10));
  });
});

describe("normalizeDashboardData", () => {
  it("returns summary and chart data for valid payload", () => {
    const payload = {
      summary: { todaySalesTotal: 1000 },
      stockByStatus: [{ stockStatus: "Available", itemCount: 5 }],
      stockByWarehouse: [{ warehouseName: "Main Shop", quantity: 100, inventoryRecords: 10 }],
    };
    const result = normalizeDashboardData(payload);
    assert.strictEqual(result.summary.todaySalesTotal, 1000);
    assert.strictEqual(result.stockByStatus.length, 1);
    assert.strictEqual(result.stockByWarehouse.length, 1);
  });

  it("throws for incomplete data (missing summary)", () => {
    assert.throws(
      () => normalizeDashboardData({ stockByStatus: [], stockByWarehouse: [] }),
      /Dashboard data is incomplete/,
    );
  });

  it("throws for incomplete data (missing stockByStatus)", () => {
    assert.throws(
      () => normalizeDashboardData({ summary: { todaySalesTotal: 0 }, stockByWarehouse: [] }),
      /Dashboard data is incomplete/,
    );
  });

  it("throws for incomplete data (missing stockByWarehouse)", () => {
    assert.throws(
      () => normalizeDashboardData({ summary: { todaySalesTotal: 0 }, stockByStatus: [] }),
      /Dashboard data is incomplete/,
    );
  });
});

describe("extractDashboardData", () => {
  it("extracts all sections from valid payload", () => {
    const payload = {
      summary: { todaySalesTotal: 1000, todayOrdersCount: 5 },
      stockByStatus: [{ stockStatus: "Available", itemCount: 10 }],
      stockByWarehouse: [{ warehouseName: "Main Shop", quantity: 100, inventoryRecords: 10 }],
      monthlySales: [{ month: "2025-01", totalSales: 500 }],
      topProducts: [{ productName: "Pipe", totalValue: 200 }],
      lowStock: {
        items: [{ productId: 1, inventoryId: 5, productName: "Pipe" }],
        pagination: { currentPage: 1, totalPages: 1 },
      },
      pendingOrders: {
        orders: [{ saleId: 1, customerName: "Acme" }],
        pagination: { currentPage: 2, totalPages: 5 },
      },
      balances: {
        customers: [{ customerId: 1, customerName: "Acme", outstandingBalance: 500 }],
        pagination: { currentPage: 1, totalPages: 1 },
      },
      recentReturns: {
        returns: [{ returnId: 1, totalAmount: 100 }],
        pagination: { currentPage: 1, totalPages: 1 },
      },
      pendingDeliveries: {
        deliveries: [{ deliveryId: 1, customerName: "Acme" }],
        pagination: { currentPage: 1, totalPages: 1 },
      },
      latestForecasts: {
        forecasts: [{ forecastId: 1, productName: "Pipe" }],
        pagination: { currentPage: 1, totalPages: 1 },
      },
      materialIssues: { issues: [{ issueId: 1, customerName: "Acme" }] },
    };
    const result = extractDashboardData(payload);
    assert.ok(result.data);
    assert.strictEqual(result.monthlySales.length, 1);
    assert.strictEqual(result.topProducts.length, 1);
    assert.strictEqual(result.lowStock.length, 1);
    assert.strictEqual(result.pendingOrders.length, 1);
    assert.strictEqual(result.balances.length, 1);
    assert.strictEqual(result.recentReturns.length, 1);
    assert.strictEqual(result.deliveries.length, 1);
    assert.strictEqual(result.forecasts.length, 1);
    assert.strictEqual(result.materialIssues.length, 1);
    assert.strictEqual(result.pagination.lowStock.currentPage, 1);
    assert.strictEqual(result.pagination.pendingOrders.currentPage, 2);
  });

  it("handles missing optional fields with defaults", () => {
    const payload = {
      summary: { todaySalesTotal: 0 },
      stockByStatus: [],
      stockByWarehouse: [],
      monthlySales: null,
      topProducts: null,
    };
    const result = extractDashboardData(payload);
    assert.deepStrictEqual(result.monthlySales, []);
    assert.deepStrictEqual(result.topProducts, []);
    assert.deepStrictEqual(result.lowStock, []);
    assert.deepStrictEqual(result.pendingOrders, []);
    assert.deepStrictEqual(result.balances, []);
    assert.deepStrictEqual(result.recentReturns, []);
    assert.deepStrictEqual(result.deliveries, []);
    assert.deepStrictEqual(result.forecasts, []);
    assert.deepStrictEqual(result.materialIssues, []);
    assert.strictEqual(result.pagination.lowStock, undefined);
  });
});

describe("isAbortError", () => {
  it("returns true for AbortError", () => {
    assert.strictEqual(isAbortError({ name: "AbortError" }), true);
  });

  it("returns false for other errors", () => {
    assert.strictEqual(isAbortError({ name: "TypeError" }), false);
    assert.strictEqual(isAbortError(new Error("fail")), false);
  });

  it("returns false for null/undefined", () => {
    assert.strictEqual(isAbortError(null), false);
    assert.strictEqual(isAbortError(undefined), false);
  });
});

describe("buildOperationalAlerts", () => {
  const baseSummary = {
    replenishmentNeeded: 0,
    pendingOrders: 0,
    pendingDeliveries: 0,
    openMaterialIssues: 0,
    pendingProcurement: 0,
  };

  it("returns empty array when all values are zero", () => {
    const alerts = buildOperationalAlerts({ ...baseSummary }, 0);
    assert.deepStrictEqual(alerts, []);
  });

  it("returns low-stock alert when lowStockCount > 0", () => {
    const alerts = buildOperationalAlerts({ ...baseSummary }, 2);
    assert.strictEqual(alerts.length, 1);
    assert.strictEqual(alerts[0].type, "warning");
    assert.strictEqual(alerts[0].icon, "⚠");
    assert.strictEqual(alerts[0].message, "2 products are low or out of stock.");
    assert.strictEqual(alerts[0].navPath, "/inventory");
    assert.strictEqual(alerts[0].navLabel, "Review inventory");
  });

  it("returns low-stock alert with singular form when lowStockCount is 1", () => {
    const alerts = buildOperationalAlerts({ ...baseSummary }, 1);
    assert.strictEqual(alerts[0].message, "1 product is low or out of stock.");
  });

  it("returns all alert types when all summary fields are non-zero", () => {
    const summary = {
      replenishmentNeeded: 3,
      pendingOrders: 5,
      pendingDeliveries: 2,
      openMaterialIssues: 1,
      pendingProcurement: 4,
    };
    const alerts = buildOperationalAlerts(summary, 6);
    assert.strictEqual(alerts.length, 6);
    assert.strictEqual(alerts[0].type, "warning");
    assert.strictEqual(alerts[1].type, "info");
    assert.strictEqual(alerts[2].type, "info");
    assert.strictEqual(alerts[3].type, "info");
    assert.strictEqual(alerts[4].type, "info");
    assert.strictEqual(alerts[5].type, "info");
  });

  it("maps each alert to its correct navigation path", () => {
    const summary = {
      replenishmentNeeded: 1,
      pendingOrders: 1,
      pendingDeliveries: 1,
      openMaterialIssues: 1,
      pendingProcurement: 1,
    };
    const alerts = buildOperationalAlerts(summary, 1);
    const navPaths = alerts.map((a) => a.navPath);
    assert.deepStrictEqual(navPaths, [
      "/inventory",
      "/inventory",
      "/sales/wholesale",
      "/deliveries",
      "/material-issues",
      "/external-procurements",
    ]);
  });

  it("handles null/undefined summary fields gracefully", () => {
    const alerts = buildOperationalAlerts({}, 0);
    assert.deepStrictEqual(alerts, []);
  });
});
