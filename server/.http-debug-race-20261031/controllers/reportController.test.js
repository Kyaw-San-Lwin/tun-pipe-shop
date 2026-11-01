import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pool from "../config/db.js";
import {
  productSalesReport,
  customerPaymentReport,
  deliveryReport,
  goodsReceivingReport,
  lowStockReport,
  retailSalesReport,
  salesReturnReport,
  salesReport,
  stockMovementReport,
  wholesaleSalesReport,
} from "./reportController.js";

async function invokeController(t, controller, query, responses = []) {
  const statements = [];
  t.mock.method(pool, "execute", async (sql, values) => {
    statements.push({ sql: String(sql), values });
    return responses[statements.length - 1] ?? [[]];
  });
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  let nextError;
  await controller({ query, params: {} }, res, (error) => { nextError = error; });
  if (nextError) throw nextError;
  return { ...result, statements };
}

describe("report controller query regressions", () => {
  it("joins product units in Product Sales instead of reading the absent sale_item.unit column", async (t) => {
    const result = await invokeController(t, productSalesReport, { search: "Pipe" }, [[[]], [[{ productCount: 0, totalValue: 0 }]]]);
    assert.match(result.statements[0].sql, /JOIN product_unit pu ON pu\.productUnitId = si\.productUnitId/);
    assert.match(result.statements[0].sql, /pu\.unitName AS unit/);
    assert.doesNotMatch(result.statements[0].sql, /si\.unit\b/);
    assert.strictEqual(Object.hasOwn(result.body.summary, "totalQuantity"), false);
  });

  it("returns sale discount and customer snapshot fields used by Sales Summary", async (t) => {
    const result = await invokeController(t, salesReport, { page: "1", pageSize: "25" }, [[[]], [[{ totalCount: 0, totalAmount: 0 }]], [[]]]);
    assert.match(result.statements[0].sql, /s\.discount/);
    assert.match(result.statements[0].sql, /s\.customerNameSnapshot/);
  });

  it("keeps Retail filters grouped and joins the user table for username searches in both queries", async (t) => {
    const result = await invokeController(t, retailSalesReport, { startDate: "2026-01-01", search: "owner" }, [[[]], [[{ totalCount: 0, totalAmount: 0 }]]]);
    for (const { sql } of result.statements) {
      assert.match(sql, /\(\(c\.customerName LIKE \?\) OR \(u\.username LIKE \?\)\)/);
      assert.match(sql, /JOIN user u ON u\.userId = s\.userId/);
    }
  });

  it("keeps Wholesale filters grouped and returns payment and completed-return totals", async (t) => {
    const result = await invokeController(t, wholesaleSalesReport, { search: "owner" }, [[[]], [[{ totalCount: 0, totalAmount: 0 }]]]);
    assert.match(result.statements[0].sql, /\(\(c\.customerName LIKE \?\) OR \(u\.username LIKE \?\)\)/);
    assert.match(result.statements[1].sql, /JOIN user u ON u\.userId = s\.userId/);
    assert.match(result.statements[0].sql, /SUM\(amount\) AS paid FROM payment_allocation/);
    assert.match(result.statements[0].sql, /SUM\(totalAmount\) AS returned[\s\S]*FROM sales_return WHERE status = 'Completed'/);
    assert.match(result.statements[0].sql, /AS totalPaid/);
    assert.match(result.statements[0].sql, /AS outstandingBalance/);
  });

  it("summarizes and charts only completed customer collections", async (t) => {
    const result = await invokeController(t, customerPaymentReport, {}, [[[]], [[{ totalCount: 2, totalAmount: 50 }]], [[]]]);
    assert.match(result.statements[1].sql, /SUM\(CASE WHEN p\.status = 'Completed' THEN p\.amount ELSE 0 END\)/);
    assert.match(result.statements[2].sql, /p\.status = 'Completed'/);
    assert.deepStrictEqual(result.body.summary, { totalCount: 2, totalAmount: 50 });
  });

  it("returns the Low Stock totals from the first aggregate row", async (t) => {
    const result = await invokeController(t, lowStockReport, {}, [[[]], [[{ itemCount: 2 }]]]);
    assert.deepStrictEqual(result.body.summary, { itemCount: 2 });
  });

  it("uses schema-backed customer snapshots and per-item totals in Sales Returns", async (t) => {
    const result = await invokeController(t, salesReturnReport, { search: "Pipe" }, [[[]]]);
    assert.match(result.statements[0].sql, /COALESCE\(c\.customerName, s\.customerNameSnapshot\) AS customerName/);
    assert.match(result.statements[0].sql, /pu\.unitName AS unit/);
    assert.match(result.statements[0].sql, /sri\.subtotal AS totalAmount/);
    assert.match(result.statements[0].sql, /sri\.returnItemId/);
    assert.doesNotMatch(result.statements[0].sql, /s\.customerName\b|sri\.unit\b/);
  });

  it("rejects invalid stock movement pagination before querying", async (t) => {
    const result = await invokeController(t, stockMovementReport, { limit: "-2", offset: "0" });
    assert.strictEqual(result.statusCode, 400);
    assert.deepStrictEqual(result.statements, []);
  });

  it("paginates stock movement rows and calculates chart totals across all matching rows", async (t) => {
    const result = await invokeController(t, stockMovementReport, { limit: "2", offset: "2" }, [[[]], [[{ total: 5 }]], [[{ movementType: "Sale", movementCount: 3 }]]]);
    assert.match(result.statements[0].sql, /LIMIT \? OFFSET \?$/);
    assert.deepStrictEqual(result.statements[0].values.slice(-2), [2, 2]);
    assert.match(result.statements[2].sql, /GROUP BY m\.movementType/);
    assert.strictEqual(result.body.pagination.currentPage, 2);
    assert.deepStrictEqual(result.body.movementTypeTotals, [{ movementType: "Sale", movementCount: 3 }]);
  });

  it("uses the product unit relationship from the schema in Goods Receiving", async (t) => {
    const receiving = await invokeController(t, goodsReceivingReport, {}, [[[]]]);
    assert.match(receiving.statements[0].sql, /pu\.unitName AS purchaseUnit/);
    assert.doesNotMatch(receiving.statements[0].sql, /gr\.purchaseUnit\b/);
  });

  it("uses the delivery assignee relationship for display and search", async (t) => {
    const deliveries = await invokeController(t, deliveryReport, { search: "driver" }, [[[]]]);
    assert.match(deliveries.statements[0].sql, /assignedUser\.username AS assignedTo/);
    assert.match(deliveries.statements[0].sql, /assignedUser\.userId = d\.assignedTo/);
    assert.match(deliveries.statements[0].sql, /assignedUser\.username LIKE \?/);
  });
});
