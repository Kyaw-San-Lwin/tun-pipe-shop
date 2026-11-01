import assert from "node:assert/strict";
import test from "node:test";
import { getOpenMaterialIssueSummary, getTodayGoodsReceived } from "./dashboardController.js";

test("open material issue summary excludes completed issues", async () => {
  let executedSql = "";
  const fakeConnection = {
    async execute(sql) {
      executedSql = sql;
      return [[{ count: 2, balance: "125.00" }], []];
    },
  };

  const summary = await getOpenMaterialIssueSummary(fakeConnection);

  assert.match(executedSql, /status IN \('Pending', 'Issued', 'Partially Returned'\)/);
  assert.doesNotMatch(executedSql, /status\s*!=\s*'Returned'/);
  assert.deepEqual(summary, { count: 2, balance: "125.00" });
});

test("getTodayGoodsReceived falls back when goods_receipt_batch does not exist", async () => {
  const executedSqls = [];
  const fakeConnection = {
    async execute(sql) {
      executedSqls.push(sql);
      if (sql.includes("information_schema.TABLES")) {
        return [[{ tableExists: 0 }]];
      }
      return [[{ count: 5 }]];
    },
  };

  const result = await getTodayGoodsReceived("2026-10-31 00:00:00", "2026-10-31 23:59:59", fakeConnection);
  assert.equal(executedSqls.length, 2);
  assert.match(executedSqls[1], /FROM goods_receipt WHERE receivedDate/);
  assert.doesNotMatch(executedSqls[1], /goods_receipt_batch/);
  assert.deepEqual(result, [[{ count: 5 }]]);
});

test("getTodayGoodsReceived uses goods_receipt_batch when table exists", async () => {
  const executedSqls = [];
  const fakeConnection = {
    async execute(sql) {
      executedSqls.push(sql);
      if (sql.includes("information_schema.TABLES")) {
        return [[{ tableExists: 1 }]];
      }
      return [[{ count: 7 }]];
    },
  };

  const result = await getTodayGoodsReceived("2026-10-31 00:00:00", "2026-10-31 23:59:59", fakeConnection);
  assert.equal(executedSqls.length, 2);
  assert.match(executedSqls[1], /goods_receipt_batch/);
  assert.deepEqual(result, [[{ count: 7 }]]);
});
