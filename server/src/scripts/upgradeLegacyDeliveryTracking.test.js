import assert from "node:assert/strict";
import test from "node:test";
import { upgradeLegacyDeliveryTracking } from "./upgradeLegacyDeliveryTracking.js";

test("legacy delivery upgrade verifies selected database before any schema work", async () => {
  let schemaQueries = 0;
  let ddlStatements = 0;
  const connection = {
    async query() { return [[{ databaseName: "tun_pipe_shop" }], []]; },
    async execute(sql) {
      if (sql.includes("information_schema")) schemaQueries += 1;
      else ddlStatements += 1;
      throw new Error("The database identity check should stop this operation first.");
    },
  };

  await assert.rejects(
    upgradeLegacyDeliveryTracking(connection, "tun_pipe_shop_test"),
    /selected database is tun_pipe_shop; expected tun_pipe_shop_test/,
  );
  assert.equal(schemaQueries, 0);
  assert.equal(ddlStatements, 0);
});

test("legacy delivery upgrade refuses unsupported database names", async () => {
  let calls = 0;
  const connection = {
    async query() { calls += 1; return [[{ databaseName: "tun_pipe_shop" }], []]; },
    async execute() { calls += 1; throw new Error("Should not execute."); },
  };

  await assert.rejects(upgradeLegacyDeliveryTracking(connection, "other_database"), /unsupported database name/);
  assert.equal(calls, 0);
});
