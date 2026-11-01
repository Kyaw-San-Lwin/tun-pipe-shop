import assert from "node:assert/strict";
import test from "node:test";
import { upgradeLegacyDeliveryTracking } from "./upgradeLegacyDeliveryTracking.js";
import { assertNonProductionMigrationTarget } from "./migrationTarget.js";

test("legacy delivery upgrade rejects production and missing targets before opening a connection", () => {
  assert.throws(() => assertNonProductionMigrationTarget("tun_pipe_shop"), /tun_pipe_shop is blocked/);
  assert.throws(() => assertNonProductionMigrationTarget("TUN_PIPE_SHOP"), /tun_pipe_shop is blocked/);
  assert.throws(() => assertNonProductionMigrationTarget(undefined), /valid, explicit non-production database name/);
});

test("legacy delivery upgrade rejects custom connection factories before opening a connection", async () => {
  let factoryCalls = 0;
  const connectionFactory = async () => {
    factoryCalls += 1;
    return {
      async query() { return [[{ databaseName: "tun_pipe_shop_dev" }], []]; },
    };
  };

  await assert.rejects(
    upgradeLegacyDeliveryTracking({ databaseName: "tun_pipe_shop_dev", connectionFactory }),
    /Custom connectionFactory is not allowed/,
  );
  assert.equal(factoryCalls, 0, "Factory should not be invoked when rejected");
});
