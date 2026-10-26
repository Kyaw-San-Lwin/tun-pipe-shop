import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Load trusted profiles – kept empty until a verified server is added.
// The file lives next to this module for simplicity.
const trustedPath = resolve(dirname(fileURLToPath(import.meta.url)), "trustedTargets.json");
let trustedProfiles = {};
try {
  trustedProfiles = JSON.parse(readFileSync(trustedPath, "utf8"));
  } catch {
    // If missing or malformed, treat as no trusted profiles.
    trustedProfiles = {};
  }

/**
 * Verify that the MySQL connection is to a trusted non‑production server
 * and that the selected database matches the allowed list for that server.
 * Throws on any mismatch or when no trusted profiles exist.
 */
export async function verifyTrustedTarget(connection) {
  // Fail‑closed if no profiles configured.
  if (!trustedProfiles || Object.keys(trustedProfiles).length === 0) {
    throw new Error(
      "No trusted migration targets are configured; aborting migration.",
    );
  }

  const [[row]] = await connection.query(
    "SELECT @@global.server_uuid AS uuid, DATABASE() AS db",
  );
  const { uuid, db } = row;

  const matching = Object.values(trustedProfiles).find(
    (p) => p.serverUuid === uuid && p.databases.includes(db),
  );

  if (!matching) {
    throw new Error(
      "Untrusted MySQL server or database; migration aborted.",
    );
  }

  return true;
}

