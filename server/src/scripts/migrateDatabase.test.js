import { readFileSync, readdirSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { assertSupportedUntrackedSchema, buildTrackingTableSql, migrateDatabase, normalizeViewDefinition, splitSqlStatements } from "./migrateDatabase.js";
import { assertNonProductionMigrationTarget } from "./migrationTarget.js";
import { verifyTrustedTarget } from "./verifyTrustedTarget.js";

test("migration preflight permits an empty database to receive the baseline", () => {
  assert.equal(assertSupportedUntrackedSchema({ existingTables: [], exactBaseline: false, adoptExisting: false }), "fresh");
});

test("migration preflight only adopts an exact baseline with explicit opt-in", () => {
  assert.throws(
    () => assertSupportedUntrackedSchema({ existingTables: ["product"], exactBaseline: true, adoptExisting: false }),
    /--adopt-existing/,
  );
  assert.equal(assertSupportedUntrackedSchema({ existingTables: ["product"], exactBaseline: true, adoptExisting: true }), "adopt");
});

test("migration preflight rejects divergent and partial schemas without tracking-table creation", () => {
  assert.throws(
    () => assertSupportedUntrackedSchema({ existingTables: ["material_issue", "product"], exactBaseline: false, adoptExisting: true }),
    /non-canonical or partial schema/,
  );
  assert.throws(
    () => assertSupportedUntrackedSchema({ existingTables: [], existingViews: ["legacy_view"], exactBaseline: false, adoptExisting: true }),
    /non-canonical or partial schema/,
  );
});

test("tracking-table SQL uses valid primary-key syntax and expected migration metadata", () => {
  const sql = buildTrackingTableSql();
  assert.match(sql, /version VARCHAR\(32\)[^,]*NOT NULL PRIMARY KEY/);
  assert.doesNotMatch(sql, /PRIMARYKEY/i);
  assert.match(sql, /migrationName VARCHAR\(255\) NOT NULL/);
  assert.match(sql, /checksum CHAR\(64\)[^,]*NOT NULL/);
  assert.match(sql, /executionMode ENUM\('applied', 'adopted'\)/);
  assert.match(sql, /appliedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP/);
  assert.match(sql, /ENGINE=InnoDB/);
});

test("view fingerprints normalize only the current database qualifier to the manifest database", () => {
  const definition = "SELECT '`sandbox_db`.`literal`' AS label FROM `sandbox_db` . `product`";
  assert.equal(
    normalizeViewDefinition(definition, "sandbox_db", "tun_pipe_shop_test"),
    "SELECT '`sandbox_db`.`literal`' AS label FROM `tun_pipe_shop_test` . `product`",
  );
  assert.equal(
    normalizeViewDefinition("SELECT * FROM `other_schema`.`product`", "sandbox_db", "tun_pipe_shop_test"),
    "SELECT * FROM `other_schema`.`product`",
  );
  assert.equal(
    normalizeViewDefinition("SELECT * FROM `tun_pipe_shop_test`.`product`", "sandbox_db", "tun_pipe_shop_test"),
    null,
  );
});

test("migration target validation blocks production and missing names", () => {
  assert.throws(
    () => assertNonProductionMigrationTarget("tun_pipe_shop"),
    /tun_pipe_shop is blocked/,
  );
  assert.throws(
    () => assertNonProductionMigrationTarget("TUN_PIPE_SHOP"),
    /tun_pipe_shop is blocked/,
  );
  assert.throws(
    () => assertNonProductionMigrationTarget(undefined),
    /valid, explicit non-production database name/,
  );
});

test("migration runner rejects custom connection factories before opening a connection", async () => {
  let factoryCalls = 0;
  const connectionFactory = async () => {
    factoryCalls += 1;
    throw new Error("Connection factory must not run.");
  };

  await assert.rejects(
    migrateDatabase({ databaseName: "tun_pipe_shop_test", connectionFactory }),
    /Custom connectionFactory is not allowed/,
  );
  assert.equal(factoryCalls, 0);
});

test("migration runner preflight rejects divergent schemas without DDL", () => {
  assert.throws(
    () => assertSupportedUntrackedSchema({ existingTables: ["material_issue", "product"], exactBaseline: false, adoptExisting: true }),
    /non-canonical or partial schema/,
  );
  assert.throws(
    () => assertSupportedUntrackedSchema({ existingTables: [], existingViews: ["legacy_view"], exactBaseline: false, adoptExisting: true }),
    /non-canonical or partial schema/,
  );
});

const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../database/migrations");
const migration0009Path = resolve(migrationDirectory, "0009_product_inventory_tracking.sql");
const migration0010Path = resolve(migrationDirectory, "0010_material_issue_consumption.sql");
const migration0011Path = resolve(migrationDirectory, "0011_goods_receipt_batches.sql");
const migration0012Path = resolve(migrationDirectory, "0012_goods_receipt_cargo_tracking.sql");
const migration0013Path = resolve(migrationDirectory, "0013_goods_receipt_status_history.sql");
const migration0014Path = resolve(migrationDirectory, "0014_customer_updated_by.sql");

test("migration filenames use the required naming convention", () => {
  const sqlFiles = readdirSync(migrationDirectory).filter((name) => name.endsWith(".sql"));
  assert.equal(sqlFiles.length, 15);
  for (const file of sqlFiles) {
    assert.match(file, /^\d{4}_[a-z0-9_]+\.sql$/i);
  }
});

test("migration versions are unique", () => {
  const sqlFiles = readdirSync(migrationDirectory).filter((name) => name.endsWith(".sql"));
  const versions = sqlFiles.map((file) => file.slice(0, 4));
  assert.equal(new Set(versions).size, versions.length);
});

test("migration files are ordered by numeric version", () => {
  const sqlFiles = readdirSync(migrationDirectory).filter((name) => name.endsWith(".sql"));
  const expected = [
    "0001_application_baseline.sql",
    "0002_forecast_table.sql",
    "0003_forecast_units_and_material_issue_ledger.sql",
    "0004_remove_legacy_material_issue_unit.sql",
    "0005_material_issue_pending_balance.sql",
    "0006_goods_receipt_idempotency.sql",
    "0007_delivery_line_tracking.sql",
    "0008_delivery_packaging_details.sql",
    "0009_product_inventory_tracking.sql",
    "0010_material_issue_consumption.sql",
    "0011_goods_receipt_batches.sql",
    "0012_goods_receipt_cargo_tracking.sql",
    "0013_goods_receipt_status_history.sql",
    "0014_customer_updated_by.sql",
    "0015_retail_checkout_payment.sql",
  ];
  const sorted = [...sqlFiles].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  assert.deepEqual(sorted, expected);
  const trickyOrder = ["0010_example.sql", "0002_example.sql", "0001_example.sql"].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true }),
  );
  assert.deepEqual(trickyOrder, ["0001_example.sql", "0002_example.sql", "0010_example.sql"]);
});

test("material issue consumption migration distinguishes completion metadata and ledger types", () => {
  const sql = readFileSync(migration0010Path, "utf8");
  const statements = splitSqlStatements(sql);
  assert.match(sql, /status VARCHAR\(20\)/);
  assert.match(sql, /ENUM\('Issue', 'Collection', 'Return', 'Consume'\)/);
  assert.match(sql, /completedAt DATETIME NULL/);
  assert.match(sql, /completedBy INT UNSIGNED NULL/);
  assert.match(sql, /FOREIGN KEY \(completedBy\) REFERENCES `user`\(userId\)/);
  assert.equal(statements.some((statement) => /UPDATE\s+material_issue|DELETE\s+FROM/i.test(statement)), false);
});

test("goods receipt batch migration preserves existing line receipts and adds shared header fields", () => {
  const sql = readFileSync(migration0011Path, "utf8");
  assert.match(sql, /CREATE TABLE goods_receipt_batch/);
  assert.match(sql, /supplierId INT UNSIGNED NOT NULL/);
  assert.match(sql, /receivedDate DATETIME NOT NULL/);
  assert.match(sql, /notes VARCHAR\(500\) NULL/);
  assert.match(sql, /ALTER TABLE goods_receipt\s+ADD COLUMN batchId INT UNSIGNED NULL/);
  assert.match(sql, /FOREIGN KEY \(batchId\) REFERENCES goods_receipt_batch\(batchId\)/);
  assert.doesNotMatch(sql, /UPDATE\s+goods_receipt\s+SET/i);
  assert.doesNotMatch(sql, /DROP\s+TABLE|DELETE\s+FROM/i);
});

test("cargo receiving migration preserves old quantities and adds transport and confirmation tracking", () => {
  const sql = readFileSync(migration0012Path, "utf8");
  assert.match(sql, /cargoGateName VARCHAR\(150\)/);
  assert.match(sql, /ENUM\('Shop Own Vehicle', 'Cargo Gate Service'\)/);
  assert.match(sql, /ENUM\('Awaiting Collection', 'In Transit', 'Partially Received', 'Received'\)/);
  assert.match(sql, /ADD COLUMN expectedQuantity INT UNSIGNED/);
  assert.match(sql, /UPDATE goods_receipt SET expectedQuantity = quantity/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE TABLE|DELETE FROM goods_receipt/i);
});

test("goods receipt status history is append-only and linked to batches and users", () => {
  const sql = readFileSync(migration0013Path, "utf8");
  assert.match(sql, /CREATE TABLE goods_receipt_status_history/);
  assert.match(sql, /fromStatus ENUM/);
  assert.match(sql, /toStatus ENUM/);
  assert.match(sql, /receivedQuantities JSON/);
  assert.match(sql, /FOREIGN KEY \(batchId\).*goods_receipt_batch/);
  assert.match(sql, /FOREIGN KEY \(changedBy\).*`user`/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE TABLE|DELETE FROM/i);
});

test("customer updater attribution is added without rewriting existing customer records", () => {
  const sql = readFileSync(migration0014Path, "utf8");
  assert.match(sql, /ALTER TABLE customer\s+ADD COLUMN updatedBy INT UNSIGNED NULL/);
  assert.match(sql, /FOREIGN KEY \(updatedBy\) REFERENCES `user`\(userId\)/);
  assert.doesNotMatch(sql, /UPDATE\s+customer|DELETE\s+FROM|DROP\s+TABLE|TRUNCATE\s+TABLE/i);
});

test("migration SQL splits into statements without executing them", () => {
  const sql = readFileSync(migration0009Path, "utf8");
  const statements = splitSqlStatements(sql);
  assert.equal(statements.length, 13);
  assert.match(statements[0], /ALTER TABLE product\b/);
  assert.match(statements[12], /UPDATE sales_return_item\b/);
});

test("migration 0009 source contains expected DDL and backfills", () => {
  const sql = readFileSync(migration0009Path, "utf8");
  const statements = splitSqlStatements(sql);
  assert.equal(statements.filter((statement) => /\bALTER TABLE\b/i.test(statement)).length, 8);
  assert.equal(statements.filter((statement) => /\bUPDATE\b/i.test(statement)).length, 5);
  const combined = statements.join("\n");
  assert.match(combined, /fk_product_inventory_unit/);
  assert.match(combined, /chk_product_unit_inventory_conversion/);
  assert.match(combined, /inventoryTrackingStatus/);
  assert.match(combined, /inventoryUnitId IS NULL/);
  assert.match(combined, /mit\.inventoryUnitId IS NULL/);
});

test("migration runner source records tracking only after the statement loop", () => {
  const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "./migrateDatabase.js"), "utf8");
  const loopIndex = source.indexOf("for (const statement of splitSqlStatements(sql))");
  const trackingInsertIndex = source.lastIndexOf("INSERT INTO ${trackingTable}");
  assert.ok(loopIndex >= 0);
  assert.ok(trackingInsertIndex > loopIndex);
});

test("trusted target validation fails closed without a database query", async () => {
  let queryCalled = false;
  const connection = {
    async query() {
      queryCalled = true;
      throw new Error("query should not run");
    },
  };
  const prev = process.env.TRUSTED_TARGETS_PATH;
  const tmpEmpty = resolve(dirname(fileURLToPath(import.meta.url)), "emptyTargets.test.json");
  writeFileSync(tmpEmpty, "[]", "utf8");
  try {
    process.env.TRUSTED_TARGETS_PATH = tmpEmpty;
    await assert.rejects(verifyTrustedTarget(connection), /No trusted migration targets/);
    assert.equal(queryCalled, false);
  } finally {
    if (prev !== undefined) process.env.TRUSTED_TARGETS_PATH = prev;
    else delete process.env.TRUSTED_TARGETS_PATH;
    try { unlinkSync(tmpEmpty); } catch { /* ignore */ }
  }
});

test("migration files do not contain USE or CREATE DATABASE statements", () => {
  const sqlFiles = readdirSync(migrationDirectory).filter((name) => name.endsWith(".sql"));
  for (const file of sqlFiles) {
    const sql = readFileSync(resolve(migrationDirectory, file), "utf8");
    for (const statement of splitSqlStatements(sql)) {
      const executableStatement = statement.replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*/g, "");
      assert.doesNotMatch(
        executableStatement,
        /^\s*(?:USE\b|CREATE\s+DATABASE\b)/i,
        `${file} contains a database-switching or database-creation statement`,
      );
    }
  }
});

test("assertNonProductionMigrationTarget accepts valid names and rejects protected or malformed names", () => {
  assert.equal(assertNonProductionMigrationTarget("tun_pipe_shop_test"), "tun_pipe_shop_test");
  assert.equal(assertNonProductionMigrationTarget("tun_pipe_shop_dev"), "tun_pipe_shop_dev");
  assert.throws(() => assertNonProductionMigrationTarget("tun_pipe_shop"), /tun_pipe_shop is blocked/);
  assert.throws(() => assertNonProductionMigrationTarget("TUN_PIPE_SHOP"), /tun_pipe_shop is blocked/);
  assert.throws(() => assertNonProductionMigrationTarget(undefined), /valid, explicit non-production database name/);
  assert.throws(() => assertNonProductionMigrationTarget("bad name"), /valid, explicit non-production database name/);
});
