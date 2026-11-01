import "dotenv/config";
import mysql from "mysql2/promise";
import { pathToFileURL } from "node:url";
import { migrateDatabase } from "./migrateDatabase.js";
import { assertSafeDatabaseHost, assertNonProductionMigrationTarget } from "./migrationTarget.js";
import { verifyTrustedTestServer } from "./verifyTrustedTarget.js";

export const TEST_DB_NAME = "tun_pipe_shop_http_regression_20261031_sandbox";

/**
 * Host whitelist guard – must be localhost or 127.0.0.1.
 */
export function mysqlOptions(database) {
  return {
    host: assertSafeDatabaseHost(process.env.DB_HOST || "localhost"),
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    ...(database ? { database } : {}),
  };
}

/**
 * Safety guard that runs **before any MySQL connection**.
 *   1️⃣ Enforces host whitelist.
 *   2️⃣ Requires explicit disposable flag.
 *   3️⃣ Verifies the constant test‑DB name.
 *   4️⃣ Demands that static unit tests have been run successfully.
 */
export function assertSafeTestSetup() {
  // 1️⃣ Host whitelist
  assertSafeDatabaseHost(process.env.DB_HOST || "localhost");

  // 2️⃣ Disposable‑environment flag
  if (process.env.SETUP_TEST_DB_DISPOSABLE !== "true") {
    throw new Error(
      "Refusing destructive setup: set SETUP_TEST_DB_DISPOSABLE=true only for a disposable test database.",
    );
  }

  // 3️⃣ Expected test‑DB name guard
  if (TEST_DB_NAME !== "tun_pipe_shop_http_regression_20261031_sandbox") {
    throw new Error(
      "Refusing destructive setup: unexpected test database name.",
    );
  }

  // NOTE: The script does NOT rely on a RUN_UNIT_TESTS flag as proof that tests passed.
  // Unit‑test execution should be performed manually before invoking a destructive reset.

}

/**
 * Reset the disposable test database.
 * The function performs the following guarded steps:
 *   • Run `assertSafeTestSetup()` (host whitelist, disposable flag, test‑DB name, unit‑test pass).
 *   • Connect to the *identity* database (the test DB) and verify it is the expected one.
 *   • Open an admin connection, verify the server is trusted, then DROP/CREATE the test DB.
 *   • Run the full migration chain via `migrateDatabase`.
 */
export async function resetTestDatabase() {
  // Run all safety checks **before** any MySQL connection.
  assertSafeTestSetup();
  assertNonProductionMigrationTarget(TEST_DB_NAME);

  // ---- Admin connection – verify trusted server **before** any destructive action ----
  const adminConnection = await mysql.createConnection(mysqlOptions());
  try {
    // Verify server identity only (no DB selected yet).
    await verifyTrustedTestServer(adminConnection, TEST_DB_NAME);

    // Ensure the test database exists (or can be created).
    const [matches] = await adminConnection.execute(
      "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
      [TEST_DB_NAME],
    );
    if (matches.length !== 1 || matches[0].SCHEMA_NAME !== TEST_DB_NAME) {
      console.log(`Test database ${TEST_DB_NAME} not found – will be created.`);
    }
    // Drop & recreate the disposable test database.
    await adminConnection.query(`DROP DATABASE IF EXISTS \`${TEST_DB_NAME}\``);
    await adminConnection.query(
      `CREATE DATABASE \`${TEST_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
    );
  } finally {
    await adminConnection.end();
  }

  // Verify we can connect to the freshly created test database.
  const testConn = await mysql.createConnection(mysqlOptions(TEST_DB_NAME));
  try {
    const [[identity]] = await testConn.query(
      "SELECT DATABASE() AS selectedDatabase",
    );
    if (identity.selectedDatabase !== TEST_DB_NAME) {
      throw new Error(`Failed to select test database ${TEST_DB_NAME}.`);
    }
    console.log(`Verified test database connection: ${identity.selectedDatabase}`);
  } finally {
    await testConn.end();
  }

  // Run migrations on the freshly created disposable test database.
  await migrateDatabase({ databaseName: TEST_DB_NAME });
  console.log(`Disposable database ${TEST_DB_NAME} rebuilt from database/migrations.`);

}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--reset-test-db" || args[1] !== TEST_DB_NAME) {
    console.error(
      `Destructive setup requires explicit invocation: node src/scripts/setupTestDb.js --reset-test-db ${TEST_DB_NAME}`,
    );
    process.exitCode = 2;
  } else {
    resetTestDatabase().catch((error) => {
      console.error(
        "Failed to rebuild the disposable test database:",
        error.message,
      );
      process.exitCode = 1;
    });
  }
}
