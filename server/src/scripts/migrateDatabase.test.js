import test from "node:test";
import assert from "node:assert/strict";
import { assertSupportedUntrackedSchema, buildTrackingTableSql, migrateDatabase } from "./migrateDatabase.js";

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

test("runner rejects a divergent schema before issuing any DDL", async () => {
  const statements = [];
  const connection = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes("SELECT DATABASE()")) return [[{ selectedDatabase: "migration_unit_fixture" }], []];
      if (sql.includes("SHOW CREATE TABLE")) {
        return [[{ "Create Table": "CREATE TABLE `partial_table` (`id` int) ENGINE=InnoDB" }], []];
      }
      throw new Error(`Unexpected query in migration preflight test: ${sql}`);
    },
    async execute(sql) {
      statements.push(sql);
      if (sql.includes("GET_LOCK")) return [[{ acquired: 1 }], []];
      if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }], []];
      if (sql.includes("TABLE_TYPE = 'BASE TABLE' AND TABLE_NAME <> ?")) {
        return [[{ TABLE_NAME: "partial_table" }], []];
      }
      if (sql.includes("information_schema.VIEWS")) return [[], []];
      if (sql.includes("TABLE_TYPE = 'BASE TABLE'")) return [[], []];
      throw new Error(`Unexpected statement in migration preflight test: ${sql}`);
    },
    async end() { statements.push("CONNECTION END"); },
  };

  await assert.rejects(
    migrateDatabase({ databaseName: "migration_unit_fixture", connectionFactory: async () => connection }),
    /non-canonical or partial schema/,
  );
  assert.equal(statements.some((sql) => /^\s*(CREATE|ALTER|DROP|TRUNCATE|RENAME)\b/i.test(sql)), false);
  assert.ok(statements.some((sql) => sql.includes("information_schema.TABLES")));
  assert.ok(statements.includes("CONNECTION END"));
});
