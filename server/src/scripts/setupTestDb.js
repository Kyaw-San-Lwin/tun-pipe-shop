import "dotenv/config";
import mysql from "mysql2/promise";
import { pathToFileURL } from "node:url";
import { migrateDatabase } from "./migrateDatabase.js";

export const TEST_DB_NAME = "tun_pipe_shop_test";

function mysqlOptions(database) {
  return {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    ...(database ? { database } : {}),
  };
}

export async function resetTestDatabase() {
  if (TEST_DB_NAME !== "tun_pipe_shop_test") {
    throw new Error("Refusing destructive test setup: the configured target is not tun_pipe_shop_test.");
  }

  const identityConnection = await mysql.createConnection(mysqlOptions(TEST_DB_NAME));
  try {
    const [[identity]] = await identityConnection.query("SELECT DATABASE() AS selectedDatabase");
    if (identity.selectedDatabase !== TEST_DB_NAME) {
      throw new Error(`Refusing destructive test setup for ${identity.selectedDatabase || "<none>"}.`);
    }
    console.log(`Verified destructive test target: ${identity.selectedDatabase}`);
  } finally {
    await identityConnection.end();
  }

  const adminConnection = await mysql.createConnection(mysqlOptions());
  try {
    const [matches] = await adminConnection.execute(
      "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
      [TEST_DB_NAME],
    );
    if (matches.length !== 1 || matches[0].SCHEMA_NAME !== TEST_DB_NAME) {
      throw new Error("Refusing destructive test setup because the verified test database is unavailable.");
    }
    await adminConnection.query(`DROP DATABASE \`${TEST_DB_NAME}\``);
    await adminConnection.query(
      `CREATE DATABASE \`${TEST_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
    );
    await adminConnection.query(`USE \`${TEST_DB_NAME}\``);
    const [[identity]] = await adminConnection.query("SELECT DATABASE() AS selectedDatabase");
    if (identity.selectedDatabase !== TEST_DB_NAME) {
      throw new Error(`Refusing migration for unexpected database ${identity.selectedDatabase || "<none>"}.`);
    }
  } finally {
    await adminConnection.end();
  }

  await migrateDatabase({ databaseName: TEST_DB_NAME });
  console.log(`Disposable database ${TEST_DB_NAME} rebuilt from database/migrations.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--reset-test-db" || args[1] !== TEST_DB_NAME) {
    console.error(`Destructive setup requires explicit invocation: node src/scripts/setupTestDb.js --reset-test-db ${TEST_DB_NAME}`);
    process.exitCode = 2;
  } else {
    resetTestDatabase().catch((error) => {
      console.error("Failed to rebuild the disposable test database:", error.message);
      process.exitCode = 1;
    });
  }
}
