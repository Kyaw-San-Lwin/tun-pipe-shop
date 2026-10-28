import "dotenv/config";
import { createConnection } from "mysql2/promise";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { verifyTrustedTarget } from "./verifyTrustedTarget.js";
import { assertNonProductionMigrationTarget } from "./migrationTarget.js";
import { migrateDatabase } from "./migrateDatabase.js";

const execFileAsync = promisify(execFile);

/**
 * Generate a canonical schema dump for the current migration chain.
 *
 * The script **must** be pointed at a disposable, non‑production MySQL target.
 * It refuses to run unless the environment variable `CANONICAL_SCHEMA_DISPOSABLE`
 * is set to `true` (or any truthy value).  This guard mirrors the runtime guard used
 * by the CI workflow and prevents accidental execution against a production host.
 *
 * The script:
 *   1. Validates the target database name using the same checks as `migrateDatabase`.
 *   2. Connects to the database using standard env vars (DB_HOST, DB_PORT, DB_USER,
 *      DB_PASSWORD).  No credentials are ever logged.
 *   3. Verifies the server is a trusted target via `verifyTrustedTarget`.
 *   4. Runs the full migration chain via the public `migrateDatabase` API.
 *   5. Calls `mysqldump` with options that produce a *schema‑only* dump, preserving
 *      engine, charset, collation, DEFINER, and SQL SECURITY metadata.
 *   6. Writes the dump to `database/canonical_schema.sql` (or a path supplied via
 *      `CANONICAL_SCHEMA_OUTPUT`).
 *   7. Exits with code 0 on success; any error yields a non‑zero exit code.
 */
async function main() {
  const disposableFlag = process.env.CANONICAL_SCHEMA_DISPOSABLE;
  if (!disposableFlag || disposableFlag === "false" || disposableFlag === "0") {
    console.error(
      "Refusing to generate canonical schema: target is not marked as disposable.\n" +
        "Set CANONICAL_SCHEMA_DISPOSABLE=true to proceed.",
    );
    process.exitCode = 1;
    return;
  }

  const databaseName = process.env.CANONICAL_SCHEMA_DB;
  if (!databaseName) {
    console.error(
      "Environment variable CANONICAL_SCHEMA_DB must specify the target database name.",
    );
    process.exitCode = 1;
    return;
  }

  // Guard against accidental production names – reuse the same helper as migration.
  try {
    assertNonProductionMigrationTarget(databaseName);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
    return;
  }

  // ----- Safety guard: restrict host to disposable/local targets -----
const allowedHosts = [/^127\.0\.0\.1$/, /^localhost$/];
if (!allowedHosts.some((re) => re.test(process.env.DB_HOST || "localhost"))) {
  console.error(
    "Refusing to connect: DB_HOST must be a localhost address for disposable schema generation.",
  );
  process.exitCode = 1;
  return;
}

// Additional guard: enforce a test‑or‑ci suffix on the database name to reduce
// the chance of hitting a production database that happens to match the regex.
if (!/(?:_test|_ci|_sandbox)$/i.test(databaseName)) {
  console.error(
    "Refusing to connect: database name must end with _test, _ci, or _sandbox for disposable schema generation.",
  );
  process.exitCode = 1;
  return;
}

const connection = await createConnection({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: databaseName,
});

  try {
    await verifyTrustedTarget(connection);
    await connection.end(); // `migrateDatabase` will create its own connection.

    // Run migrations – this will fail and abort if any migration errors.
    await migrateDatabase({ databaseName, adoptExisting: false });

    const dumpPath = process.env.CANONICAL_SCHEMA_OUTPUT ||
      "database/canonical_schema.sql";

    // mysqldump options:
    //   --no-data           : dump only table definitions (no rows)
    //   --skip-add-locks    : avoid LOCK statements that are irrelevant for a schema dump
    //   --skip-comments     : keep comments that are part of the schema definition
    //   --routines          : include stored procedures / functions
    //   --events            : include events
    //   --skip-triggers     : triggers are schema objects – we keep them (do not skip)
    //   --dump-date         : include dump timestamp (harmless for diff)
    //   --skip-dump-date    : we *omit* the timestamp to make diffs stable – use --skip-dump-date.
    // The command purposefully does **not** strip ENGINE, CHARSET, or DEFINER metadata.
    const args = [
      "--user=" + (process.env.DB_USER || "root"),
      "--password=" + (process.env.DB_PASSWORD || ""),
      "--host=" + (process.env.DB_HOST || "localhost"),
      "--port=" + (process.env.DB_PORT || "3306"),
      "--no-data",
      "--skip-add-locks",
      "--skip-comments",
      "--routines",
      "--events",
      "--skip-dump-date",
      databaseName,
    ];

    // Execute mysqldump; we pipe the output directly to the target file.
    const { stdout, stderr } = await execFileAsync("mysqldump", args, {
      maxBuffer: 10 * 1024 * 1024,
    });

    // Write output – the file is created relative to the project root.
    await import("node:fs/promises").then((fs) =>
      fs.writeFile(dumpPath, stdout, { encoding: "utf8" })
    );

    console.log(`Canonical schema written to ${dumpPath}`);
  } catch (err) {
    console.error("Failed to generate canonical schema:", err.message);
    process.exitCode = 1;
  }
}

if (import.meta.url === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

