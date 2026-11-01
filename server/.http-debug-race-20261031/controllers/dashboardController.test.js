import assert from "node:assert/strict";
import test from "node:test";
import { getOpenMaterialIssueSummary } from "./dashboardController.js";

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
