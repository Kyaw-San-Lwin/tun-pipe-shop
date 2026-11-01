import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Load trusted profiles – kept empty until a verified server is added.
// The file lives next to this module for simplicity.
const defaultTrustedPath = resolve(dirname(fileURLToPath(import.meta.url)), "trustedTargets.json");
export function getTrustedPath() {
  return process.env.TRUSTED_TARGETS_PATH || defaultTrustedPath;
}
/**
 * Verify that the MySQL connection is to a trusted non‑production server
 * and that the selected database matches the allowed list for that server.
 * Throws on any mismatch or when no trusted profiles exist.
 */
export async function verifyTrustedTarget(connection) {
  const raw = await readFile(getTrustedPath(), "utf8");
  const profiles = JSON.parse(raw);
  if (!Array.isArray(profiles) || profiles.length === 0) {
    throw new Error("No trusted migration targets are configured – aborting for safety.");
  }

  const [[row]] = await connection.query(
    "SELECT @@global.server_uuid AS serverUuid, DATABASE() AS currentDb",
  );
  const { serverUuid, currentDb } = row;

  const match = profiles.find(
    (p) => p.serverUuid === serverUuid && p.database === currentDb,
  );
  if (!match) {
    throw new Error(
      `Untrusted MySQL server or database – serverUuid=${serverUuid}, database=${currentDb}.`,
    );
  }
}

/**
 * Verify only the MySQL server identity (UUID) against trusted profiles,
 * ignoring the database. Used for admin connections that have not selected a database yet.
 */
export async function verifyTrustedTestServer(connection, expectedDatabase) {
  const raw = await readFile(getTrustedPath(), "utf8");
  const profiles = JSON.parse(raw);
  if (!Array.isArray(profiles) || profiles.length === 0) {
    throw new Error("No trusted migration targets are configured; aborting for safety.");
  }

  const [[row]] = await connection.query(
    "SELECT @@global.server_uuid AS serverUuid",
  );
  const match = profiles.find(
    (profile) => profile.serverUuid === row.serverUuid && profile.database === expectedDatabase,
  );
  if (!match) {
    throw new Error(`Untrusted MySQL server or test database; serverUuid=${row.serverUuid}, expectedDatabase=${expectedDatabase}.`);
  }
}
