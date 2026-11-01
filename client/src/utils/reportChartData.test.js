import assert from "node:assert/strict";
import test from "node:test";
import { getCustomerPaymentChartSeries, getReportChartSeries } from "./reportChartData.js";

test("customer payment chart uses the report API daily total field", () => {
  const series = getCustomerPaymentChartSeries([
    { paymentDate: "2026-10-28", totalAmount: 1200 },
    { paymentDate: "2026-10-29", totalAmount: "850.50" },
  ], (date) => `day:${date}`);

  assert.deepStrictEqual(series, {
    labels: ["day:2026-10-28", "day:2026-10-29"],
    values: [1200, 850.5],
  });
});

test("customer payment chart safely handles an empty API result", () => {
  assert.deepStrictEqual(getCustomerPaymentChartSeries(null), { labels: [], values: [] });
});

test("all report graph series read the fields returned by their report APIs", () => {
  const formatDate = (date) => `date:${date}`;
  const cases = [
    ["sales", [{ saleDate: "2026-10-01", totalAmount: "1250" }], ["date:2026-10-01"], [1250]],
    ["retail-sales", [{ saleDate: "2026-10-01", totalAmount: 300 }, { saleDate: "2026-10-01", totalAmount: 200 }], ["date:2026-10-01"], [500]],
    ["wholesale-sales", [{ saleDate: "2026-10-02", totalAmount: 5000 }], ["date:2026-10-02"], [5000]],
    ["product-sales", [{ productName: "Pipe A", unit: "Piece", totalValue: "900" }], ["Pipe A · Piece"], [900]],
    ["low-stock", [{ productName: "Pipe A", warehouseName: "Main Shop", quantity: "2" }], ["Pipe A · Main Shop"], [2]],
    ["out-of-stock", [{ productName: "Pipe B", warehouseName: "Main Shop", quantity: 0 }], ["Pipe B · Main Shop"], [0]],
    ["inventory", [{ stockStatus: "Available" }, { stockStatus: "Low Stock" }, { stockStatus: "Available" }], ["Available", "Low Stock"], [2, 1]],
    ["customer-payments", [{ paymentDate: "2026-10-03", totalAmount: "750" }], ["date:2026-10-03"], [750]],
    ["outstanding-balances", [{ customerName: "ABC Co", outstandingBalance: "2400" }], ["ABC Co"], [2400]],
    ["stock-movements", [{ movementType: "Sale", movementCount: 3 }, { movementType: "Return", movementCount: "2" }], ["Sale", "Return"], [3, 2]],
    ["forecast-results", [{ productName: "Pipe C", forecastPeriod: "Nov 2026", modelName: "Moving Average", predictedValue: "12.5" }], ["Pipe C · Nov 2026 · Moving Average"], [12.5]],
    ["goods-receiving", [{ receivedDate: "2026-10-03", quantity: 10, purchaseUnit: "Piece" }, { receivedDate: "2026-10-03", quantity: 2, purchaseUnit: "Box" }, { receivedDate: "2026-10-04", quantity: 1, purchaseUnit: "Piece" }], ["date:2026-10-03", "date:2026-10-04"], [2, 1]],
  ];

  for (const [reportId, rows, labels, values] of cases) {
    assert.deepStrictEqual(getReportChartSeries(reportId, rows, formatDate), { labels, values }, reportId);
  }
});
