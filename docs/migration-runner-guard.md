# Migration Runner Guard Documentation

## Safety guards for canonical schema generation

The generator now enforces **two additional runtime checks** before any MySQL connection is opened:

1. **Host whitelist** – only `127.0.0.1` or `localhost` are accepted. Any other `DB_HOST` value causes an immediate abort with a clear error message.
2. **Database name suffix** – the target database must end with one of the following case‑insensitive suffixes: `_test`, `_ci`, or `_sandbox`. This reduces the chance of unintentionally hitting a production database that merely matches the generic regex.

These checks are performed **before** establishing a MySQL connection, ensuring that no connection attempt is made to an unexpected host or database.

The rest of the workflow remains unchanged: after the guards the script verifies the trusted target, runs the migration chain via `migrateDatabase`, and dumps the schema with `mysqldump` preserving all metadata.

---

## Baseline comparison in CI

The CI workflow now includes a **baseline existence check** (`database/canonical_schema.baseline.sql`). If the baseline file is missing, the job fails with a helpful reminder to commit a trusted baseline before enabling comparison.

When a baseline is present, the workflow runs a **semantic diff** using:
```sh
git diff --no-index --exit-code database/canonical_schema.baseline.sql database/canonical_schema.sql
```
- Exit code `0` → schemas match.
- Exit code `1` → differences detected; the job fails and reports the mismatch.

If no baseline exists yet, the workflow explicitly fails rather than silently passing.

---

## Existing safeguards (unchanged)

- `database/migrations/` remains the authoritative source of truth.
- `migrateDatabase.js` discovers migration files via a regex filter and numeric sort.
- Root‑level dump files are never executed by the migration runner.
- The generator still requires `CANONICAL_SCHEMA_DISPOSABLE=true` and validates the database name with `assertNonProductionMigrationTarget`.

---

## Open risks

- The host whitelist assumes that a disposable MySQL instance will always be reachable via `127.0.0.1` or `localhost`. If CI or a local test environment uses a different address (e.g., a Docker network alias), the script will abort. Adjust the whitelist accordingly if needed.
- The suffix rule relies on naming conventions; a production database that inadvertently follows the pattern would still be rejected, which is safe but may require coordination with DB admins.
- No automatic cleanup of the temporary database is performed; users must drop it manually after generation.

The project's source‑of‑truth for the database structure lives in the **migration directory**:
```
/database/migrations/
```
Each file follows the `<version>_<name>.sql` convention and is applied in order by the
`migrateDatabase` script (`server/src/scripts/migrateDatabase.js`).  The migration
runner tracks applied versions in the `schema_migrations` table, validates checksums
against the canonical fingerprint stored in `0001_application_baseline.schema.json`
and prevents any out‑of‑order or ad‑hoc changes.

Because migrations are version‑controlled and verified on every run, the chain
represents the *authoritative* definition of the schema.  Historical dump files
(such as those that might appear at the repository root) are **not** executed by
the runner and must never be used as inputs to CI validation – they can drift
from the true schema.

## How the runner discovers migration files
`server/src/scripts/migrateDatabase.js` builds `migrationDirectory` as:
```js
const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../database/migrations",
);
```
It then reads the directory, filters with the regex `/^\d{4}_[a-z0-9_]+\.sql$/i`, and
sorts **numerically** (`localeCompare` with `{numeric:true}`).  This deterministic
ordering guarantees that the same sequence runs on every environment.

## Why historical root‑level SQL files must not be executed
Root‑level dumps (e.g. `schema.sql` in the repository root) are easy to forget and
can contain data‑definition statements that conflict with the migration chain.  If
they were run in CI they could mask missing migrations or allow a divergent
schema to slip through.  By restricting the runner to `database/migrations/`
*only* we keep the verification surface small and fully under version control.

## Generating and verifying the canonical schema
When a **disposable** MySQL instance is available (CI or a local test environment),
run the helper script:
```bash
node scripts/generateCanonicalSchema.js
```
The script performs the following guarded steps:
1. Checks `CANONICAL_SCHEMA_DISPOSABLE=true` – otherwise it aborts.
2. Validates the target database name via `assertNonProductionMigrationTarget`.
3. Verifies the server is a trusted, non‑production target (`verifyTrustedTarget`).
4. Executes the full migration chain using the public `migrateDatabase` API.
5. Calls `mysqldump` with schema‑only options that preserve ENGINE, CHARSET,
   DEFINER, and SQL SECURITY metadata.
6. Writes the dump to `database/canonical_schema.sql` (or a custom path).

The dump is a **derived artifact**; its correctness is guaranteed only after the
runtime steps succeed.  Until then the file may be missing – CI will flag this as
pending validation.

## Failure recovery and safety requirements
*If any guard fails* (disposable flag missing, untrusted server, checksum mismatch,
or a migration error) the script exits with a non‑zero status and **does not**
write a dump.  The CI workflow mirrors this behavior and aborts on the first
error, ensuring no partial or production‑target dumps are left behind.

## Implemented vs. pending checks
| Check | Implemented | Pending (runtime) |
|------|--------------|-------------------|
| Disposable flag guard | ✅ | – |
| Non‑production database name validation | ✅ | – |
| Trusted server verification | ✅ (calls existing helper) | – |
| Full migration execution | ✅ (via `migrateDatabase`) | – |
| Schema‑only dump with full metadata | ✅ (mysqldump options) | Verification of dump contents diff against a stored baseline |
| CI comparison of canonical schema | ✅ (workflow step) | Actual diff logic – will need a stored baseline file when ready |

---

**Note:** The canonical schema artifact (`database/canonical_schema.sql`) is not
committed by this change.  It will be generated during CI runs or local disposable
environment execution and should be reviewed manually before being stored as a
reference.

