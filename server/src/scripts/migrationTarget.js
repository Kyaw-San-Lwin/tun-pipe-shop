const validDatabaseName = /^[A-Za-z0-9_]+$/;
const allowedHosts = new Set(["localhost", "127.0.0.1"]);
const allowedDatabaseSuffix = /(?:_test|_ci|_sandbox|_dev)$/i;

/**
 * Verify that the supplied DB_HOST is one of the whitelisted, disposable hosts.
 * Throws on any mismatch.
 */
export function assertSafeDatabaseHost(host) {
  if (typeof host !== "string" || !allowedHosts.has(host.trim().toLowerCase())) {
    throw new Error(
      "Refusing database operation: DB_HOST must be localhost or 127.0.0.1.",
    );
  }
  return host.trim().toLowerCase();
}

/**
 * Validate that a migration target is explicitly non‑production.
 * - Must match the simple alphanumeric/underscore regex.
 * - Must not be the real production name (`tun_pipe_shop`).
 * - Must end with a recognised non-production suffix.
 */
export function assertNonProductionMigrationTarget(databaseName) {
  if (typeof databaseName !== "string" || !validDatabaseName.test(databaseName)) {
    throw new Error("Pass a valid, explicit non-production database name.");
  }

  if (databaseName.toLowerCase() === "tun_pipe_shop") {
    throw new Error("The production database tun_pipe_shop is blocked.");
  }

  if (!allowedDatabaseSuffix.test(databaseName)) {
    throw new Error(
      "Migration target must end with _test, _ci, or _sandbox.",
    );
  }

  return databaseName;
}
