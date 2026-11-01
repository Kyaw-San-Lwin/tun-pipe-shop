import "dotenv/config";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mysql from "mysql2/promise";
import { verifyTrustedTarget } from "./verifyTrustedTarget.js";
import { assertNonProductionMigrationTarget, assertSafeDatabaseHost } from "./migrationTarget.js";


const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../database/migrations");
const trackingTable = "schema_migrations";

function checksum(value) {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeCreateTable(sql) {
  return sql.replace(/\sAUTO_INCREMENT=\d+/gi, "").trim();
}

export function normalizeViewDefinition(definition, currentDatabase, manifestDatabase) {
  if (typeof definition !== "string" || !currentDatabase || !manifestDatabase) return null;

  let normalized = "";
  let quote = null;
  for (let index = 0; index < definition.length; index += 1) {
    const char = definition[index];
    const next = definition[index + 1];

    if (quote === "'" || quote === '"') {
      normalized += char;
      if (char === "\\" && next) {
        normalized += next;
        index += 1;
      } else if (char === quote) {
        if (next === quote) {
          normalized += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      normalized += char;
      continue;
    }

    if (char !== "`") {
      normalized += char;
      continue;
    }

    const start = index;
    let identifier = "";
    let end = index + 1;
    let closed = false;
    while (end < definition.length) {
      if (definition[end] === "`" && definition[end + 1] === "`") {
        identifier += "`";
        end += 2;
      } else if (definition[end] === "`") {
        closed = true;
        break;
      } else {
        identifier += definition[end];
        end += 1;
      }
    }

    if (!closed) {
      normalized += char;
      continue;
    }

    let following = end + 1;
    while (/\s/.test(definition[following] || "")) following += 1;
    const isSchemaQualifier = definition[following] === ".";
    if (isSchemaQualifier && currentDatabase !== manifestDatabase && identifier === manifestDatabase) {
      return null;
    }

    if (isSchemaQualifier && identifier === currentDatabase) {
      normalized += `\`${manifestDatabase.replaceAll("`", "``")}\``;
    } else {
      normalized += definition.slice(start, end + 1);
    }
    index = end;
  }

  return normalized.trim();
}

export function splitSqlStatements(sql) {
  const statements = [];
  let statement = "";
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      statement += char;
      if (char === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      statement += char;
      if (char === "*" && next === "/") {
        statement += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      statement += char;
      if (char === "\\" && next) {
        statement += next;
        index += 1;
      } else if (char === quote) {
        if (next === quote) {
          statement += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if ((char === "-" && next === "-") || char === "#") {
      lineComment = true;
      statement += char;
      continue;
    }
    if (char === "/" && next === "*") {
      blockComment = true;
      statement += char;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      statement += char;
      continue;
    }
    if (char === ";") {
      if (statement.trim()) statements.push(statement.trim());
      statement = "";
      continue;
    }
    statement += char;
  }
  if (statement.trim()) statements.push(statement.trim());
  return statements;
}

async function assertSelectedDatabase(connection, expectedDatabase) {
  const [[row]] = await connection.query("SELECT DATABASE() AS selectedDatabase");
  if (row.selectedDatabase !== expectedDatabase) {
    throw new Error(`Refusing migration: selected database is ${row.selectedDatabase || "<none>"}; expected ${expectedDatabase}.`);
  }
}

async function getApplicationTables(connection) {
  const [rows] = await connection.execute(
    `SELECT TABLE_NAME FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_NAME <> ?
      ORDER BY TABLE_NAME`,
    [trackingTable],
  );
  return rows.map((row) => row.TABLE_NAME);
}

async function getApplicationViews(connection) {
  const [rows] = await connection.execute(
    `SELECT TABLE_NAME FROM information_schema.VIEWS
      WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME`,
  );
  return rows.map((row) => row.TABLE_NAME);
}

async function matchesSchemaFingerprint(connection, manifest, { allowPartial = false } = {}) {
  const expectedNames = Object.keys(manifest.tables).sort();
  const actualNames = await getApplicationTables(connection);
  const expectedViews = Object.keys(manifest.views || {}).sort();
  const actualViews = await getApplicationViews(connection);
  if (actualNames.some((name) => !manifest.tables[name])) return false;
  if (actualViews.some((name) => !manifest.views?.[name])) return false;
  if (allowPartial
    ? actualNames.length > expectedNames.length || actualViews.length > expectedViews.length
    : actualNames.length !== expectedNames.length || actualViews.length !== expectedViews.length) return false;
  for (const name of actualNames) {
    const escapedName = name.replaceAll("`", "``");
    const [rows] = await connection.query(`SHOW CREATE TABLE \`${escapedName}\``);
    const actualHash = checksum(normalizeCreateTable(rows[0]["Create Table"]));
    if (actualHash !== manifest.tables[name]) return false;
  }
  for (const name of actualViews) {
    const [rows] = await connection.execute(
      `SELECT VIEW_DEFINITION FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [name],
    );
    const [[databaseRow]] = await connection.query("SELECT DATABASE() AS currentDatabase");
    const definition = normalizeViewDefinition(
      rows[0]?.VIEW_DEFINITION,
      databaseRow.currentDatabase,
      manifest.database,
    );
    if (!definition || checksum(definition) !== manifest.views[name]) return false;
  }
  return allowPartial || (actualNames.length === expectedNames.length && actualViews.length === expectedViews.length);
}

export function buildTrackingTableSql() {
  return `
    CREATE TABLE IF NOT EXISTS ${trackingTable} (
      version VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
      migrationName VARCHAR(255) NOT NULL,
      checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      executionMode ENUM('applied', 'adopted') NOT NULL DEFAULT 'applied',
      appliedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `;
}

async function ensureTrackingTable(connection, databaseName) {
  await assertSelectedDatabase(connection, databaseName);
  await connection.query(buildTrackingTableSql());
}

export function assertSupportedUntrackedSchema({ existingTables, existingViews = [], exactBaseline, adoptExisting }) {
  if (existingTables.length === 0 && existingViews.length === 0) return "fresh";
  if (exactBaseline && adoptExisting) return "adopt";
  if (exactBaseline) {
    throw new Error("Database already has the verified baseline schema; pass --adopt-existing to record it without changing application tables.");
  }
  throw new Error("Database has an untracked, non-canonical or partial schema; refusing to create migration tracking or alter it.");
}

export async function migrateDatabase({ databaseName, adoptExisting = false, mysqlOptions = {}, connectionFactory = mysql.createConnection }) {
  // Public API must not accept custom connection factories or MySQL options – they bypass trust verification.
  if (connectionFactory !== mysql.createConnection) {
    throw new Error('Custom connectionFactory is not allowed in the public migrateDatabase API.');
  }
  if (Object.keys(mysqlOptions).length > 0) {
    throw new Error('Custom MySQL options are not allowed in the public migrateDatabase API.');
  }

  assertNonProductionMigrationTarget(databaseName);
  // Host whitelist guard – must be localhost or 127.0.0.1 before opening the connection.
  const safeHost = assertSafeDatabaseHost(process.env.DB_HOST || "localhost");
  const connection = await connectionFactory({
    host: safeHost,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: databaseName,
  });
  // Verify server identity and database against trusted profiles before any other work.
  // verification moved inside try block


  try {
    await verifyTrustedTarget(connection);
    await assertSelectedDatabase(connection, databaseName);
    const lockName = `migration:${databaseName}`.slice(0, 64);
    const [[lock]] = await connection.execute("SELECT GET_LOCK(?, 30) AS acquired", [lockName]);
    const lockAcquired = lock.acquired === 1;
    if (!lockAcquired) throw new Error(`Could not acquire migration lock for ${databaseName}.`);
    try {
      const files = (await readdir(migrationDirectory))
        .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(file))
        .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
      const versions = files.map((file) => file.slice(0, 4));
      if (new Set(versions).size !== versions.length) {
        throw new Error("Migration directory contains duplicate version numbers.");
      }

      const [[tracking]] = await connection.execute(
        "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND TABLE_TYPE = 'BASE TABLE'",
        [trackingTable],
      );
      if (!tracking) {
        const baselineFile = files.find((file) => file.startsWith("0001_"));
        if (!baselineFile) throw new Error("Migration sequence is missing its 0001 baseline.");
        const baselineSql = await readFile(resolve(migrationDirectory, baselineFile), "utf8");
        const manifest = JSON.parse(await readFile(resolve(migrationDirectory, "0001_application_baseline.schema.json"), "utf8"));
        if (manifest.migrationChecksum !== checksum(baselineSql)) {
          throw new Error("The baseline schema fingerprint is stale. Regenerate it with the baseline SQL change.");
        }
        const existingTables = await getApplicationTables(connection);
        const existingViews = await getApplicationViews(connection);
        const exactBaseline = existingTables.length > 0 && await matchesSchemaFingerprint(connection, manifest);
        assertSupportedUntrackedSchema({ existingTables, existingViews, exactBaseline, adoptExisting });
      }
      // No DDL occurs until an untracked schema has passed the read-only baseline check.
      await ensureTrackingTable(connection, databaseName);

      for (const file of files) {
        const version = file.slice(0, 4);
        const sql = await readFile(resolve(migrationDirectory, file), "utf8");
        const migrationChecksum = checksum(sql);
        const [[applied]] = await connection.execute(
          `SELECT migrationName, checksum FROM ${trackingTable} WHERE version = ?`,
          [version],
        );
        if (applied) {
          if (applied.migrationName !== file || applied.checksum !== migrationChecksum) {
            throw new Error(`Applied migration ${version} differs from its recorded name or checksum.`);
          }
          console.log(`Skipped applied migration ${file}`);
          continue;
        }

        if (version === "0001") {
          const manifest = JSON.parse(await readFile(resolve(migrationDirectory, "0001_application_baseline.schema.json"), "utf8"));
          if (manifest.migrationChecksum !== migrationChecksum) {
            throw new Error("The baseline schema fingerprint is stale. Regenerate it with the baseline SQL change.");
          }
          const existingTables = await getApplicationTables(connection);
          if (existingTables.length > 0) {
            const exactMatch = await matchesSchemaFingerprint(connection, manifest);
            if (exactMatch && adoptExisting) {
              await assertSelectedDatabase(connection, databaseName);
    // Server identity already verified earlier at line 186
              await connection.execute(
                `INSERT INTO ${trackingTable} (version, migrationName, checksum, executionMode) VALUES (?, ?, ?, 'adopted')`,
                [version, file, migrationChecksum],
              );
              console.log(`Adopted verified existing schema as ${file}`);
              continue;
            }
            const resumable = await matchesSchemaFingerprint(connection, manifest, { allowPartial: true });
            if (!resumable || exactMatch) {
              throw new Error(exactMatch
                ? `Database ${databaseName} already has the baseline schema; pass --adopt-existing to record it without changing application tables.`
                : `Database ${databaseName} is neither empty nor a verified baseline; refusing to alter it.`);
            }
          }
        }

        for (const statement of splitSqlStatements(sql)) {
          if (/^\s*(?:USE\b|CREATE\s+DATABASE\b)/i.test(statement.replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*/g, ""))) {
            throw new Error(`Migration ${file} may not change or create the selected database.`);
          }
          await assertSelectedDatabase(connection, databaseName);
    // Server identity already verified earlier at line 186
          await connection.query(statement);
        }

        if (version === "0001") {
          const manifest = JSON.parse(await readFile(resolve(migrationDirectory, "0001_application_baseline.schema.json"), "utf8"));
          if (!(await matchesSchemaFingerprint(connection, manifest))) {
            throw new Error("Fresh baseline application completed but the resulting schema does not match its recorded fingerprint.");
          }
        }
        await assertSelectedDatabase(connection, databaseName);
    // Server identity already verified earlier at line 186
        await connection.execute(
          `INSERT INTO ${trackingTable} (version, migrationName, checksum, executionMode) VALUES (?, ?, ?, 'applied')`,
          [version, file, migrationChecksum],
        );
        console.log(`Applied migration ${file}`);
      }
    } finally {
      if (lockAcquired) {
        await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
      }
    }
  } finally {
    await connection.end();
  }
}

async function main() {
  const databaseIndex = process.argv.indexOf("--database");
  const databaseName = databaseIndex >= 0 ? process.argv[databaseIndex + 1] : null;
  if (!databaseName) throw new Error("Usage: node src/scripts/migrateDatabase.js --database <existing-selected-database> [--adopt-existing]");
  await migrateDatabase({ databaseName, adoptExisting: process.argv.includes("--adopt-existing") });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  });
}
