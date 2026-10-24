# Legacy MySQL Integration Fixture Runbook

**Prepared only; not executed.** No schema was created and no existing database was changed. The configured database account currently lacks schema-creation rights. This runbook is for a DBA to review and provision a disposable synthetic fixture separately.

## Names and isolation boundaries

Use the dedicated fixture name `tun_pipe_shop_legacy_it_20261024`. It is distinct from `tun_pipe_shop` and `tun_pipe_shop_test`. The test harness refuses to run unless both `DB_NAME` and `LEGACY_MYSQL_TEST_DB` exactly match this name, confirms `SELECT DATABASE()` on a direct connection, and verifies the expected signed-ID legacy shape before importing the application pool. It never defaults to the application database.

Do not use `server/src/scripts/setupTestDb.js`, `npm run db:test:reset`, `integration.test.js`, or `fulfilment.http.test.js` for this fixture. `setupTestDb.js` drops and recreates `tun_pipe_shop_test`; the integration suites truncate tables in that database. Do not execute root-level legacy migrations or cleanup scripts: several hard-code `USE tun_pipe_shop` or delete business rows.

## DBA provisioning template — review and execute separately

The following is a **template, not an executable script**. The DBA must verify the target name is absent and different from both protected database names before creating it. Do not use `IF NOT EXISTS`: if the fixture name already exists, stop and investigate rather than reuse it. Do not copy any live rows.

1. Create `tun_pipe_shop_legacy_it_20261024` with `utf8mb4` and the local test server's supported collation.
2. Create only the minimum synthetic tables listed below. Use signed `INT` identifiers for the legacy issue, issue line, customer, product, product unit, warehouse, and user rows. Preserve the legacy issue-line primary key name `issueItemId`; omit `itemId`, `warehouseId`, and `unitPrice`. Do not create `material_issue_transaction`, `material_issue_payment_allocation`, or `schema_migrations`.
3. Insert exactly one synthetic active owner, customer, product, unit, warehouse, inventory row, material issue, and issue line. Use the fixed synthetic IDs and values below. Do not infer any real-life attribution from these fixture values.
4. Give the application integration account `SELECT` only on this schema. The runner rejection path also needs read access; it must refuse before DDL. If later testing a successful migration/baseline install, provision a separate disposable schema and separately reviewed schema-scoped migration account. Do not grant global `CREATE`.
5. A DBA or fixture-loader identity may need schema-scoped `CREATE`, `ALTER`, `INDEX`, `REFERENCES`, `SELECT`, `INSERT`, `UPDATE`, and `DELETE` to set up the fixture. Do not give those privileges to the normal app test identity. There is no automatic database drop/cleanup in the harness; a DBA may remove the fixture after review by connecting to the exact fixture and verifying `SELECT DATABASE()` immediately before cleanup.

The reviewed minimal table/row template is [legacy_material_issue_schema.sql.template](fixtures/legacy_material_issue_schema.sql.template). It contains no database creation or `USE` statement and must remain unexecuted by this project task. A DBA must connect to the exact fixture, verify the selected database, review each statement, and execute the template only in that session.

Required synthetic rows (all IDs are signed `INT`):

| Table | ID / values |
|---|---|
| `user` | `userId=910001`, `username='legacy-fixture-owner'`, `role='Owner'`, `status='Active'` |
| `customer` | `customerId=910001`, `customerName='Synthetic Fixture Customer'` |
| `product` | `productId=910001`, `productName='Synthetic Fixture Pipe'` |
| `product_unit` | `productUnitId=910001`, `productId=910001`, `unitName='Synthetic Piece'` |
| `warehouse` | `warehouseId=910001`, `warehouseName='Synthetic Fixture Warehouse'` |
| `inventory` | product/unit/warehouse `910001`, `quantity=23` |
| `inventory_movement` | no rows; the starting synthetic inventory balance is 23 |
| `payment` | no rows |
| `material_issue` | `issueId=910001`, customer `910001`, date `2026-10-24`, status `Issued`, balance `123.45`, createdBy `910001` |
| `material_issue_item` | `issueItemId=910001`, issue/product/unit `910001`, `issuedQuantity=5`, `returnedQuantity=1`, `balanceQuantity=4` |

The fixture must contain exactly these ten base tables and no views: `user`, `customer`, `product`, `product_unit`, `warehouse`, `inventory`, `inventory_movement`, `payment`, `material_issue`, and `material_issue_item`. Every identifier column in the template—including foreign-key IDs and nullable `material_issue.createdBy`—must be signed `INT`. The harness rejects missing or extra tables/views and validates signed `INT` for each identifier column.

The app reads the `user`, customer, product and unit labels and the legacy issue rows. The fixture issue's header `balance` is only a stored legacy value and must not be treated by the test as a verified outstanding payment amount. No warehouse or unit price is stored on the issue line. The supplied template defines minimal synthetic `inventory_movement`, `payment`, and inventory tables; movement/payment tables start empty. The profile must remain legacy: no issue ledger tables and none of the three modern line fields above. The harness checks required support columns, signed key types, exact synthetic row counts/values, and stock quantity before importing the application pool; after import it also verifies the pool's selected database and schema.

## Running the prepared legacy HTTP and runner checks

After DBA provisioning, supply the restricted account credentials through an approved local secret mechanism for the test process only. Do not edit `server/.env`, commit credentials, print them, or pass passwords as command-line arguments. In a dedicated PowerShell process, explicitly set the two database-name guards and enable the opt-in; ensure the process has the DBA-provided connection credentials without persisting them:

```powershell
$env:DB_NAME = 'tun_pipe_shop_legacy_it_20261024'
$env:LEGACY_MYSQL_TEST_DB = 'tun_pipe_shop_legacy_it_20261024'
$env:RUN_LEGACY_MYSQL_INTEGRATION = '1'
Set-Location server
node --test src/legacyMaterialIssue.mysql.test.js
```

The test is read-only with respect to fixture rows. It exercises authenticated HTTP list/detail reads, checks exact known quantities and product/unit labels, verifies null warehouse/price and unavailable payments, and sends create/confirm/collection/return/payment requests that must receive HTTP 409 before any write. It compares material issue, issue line, inventory, movement, and payment row counts and issue table definitions before and after. It then runs migration-runner preflight twice against the exact legacy fixture and verifies the runner refuses without creating `schema_migrations` or changing the inspected rows/schema. Rejected migration preflight needs only read access and the MySQL advisory lock facility.

The test skips unless explicitly enabled. When enabled, missing or mismatched database guards are fatal; it never imports the application DB pool before validating both names and the selected database/schema. A stale `.env` value of `DB_NAME=tun_pipe_shop` is not acceptable: set the exact fixture name in the test process as shown. Never run this test with either protected database selected. The harness validates the database name but does not enforce a server-host allowlist. Before running, the operator must independently verify that `DB_HOST` (or the documented localhost default) and `DB_PORT` identify the approved isolated MySQL server; do not use a production endpoint even if a database with the fixture name exists there.

## Current-schema regression and migration-runner adoption

The legacy fixture cannot verify current-schema material-issue writes or successful baseline adoption. Those require separate synthetic databases, for example `tun_pipe_shop_current_it_20261024` and `tun_pipe_shop_baseline_adopt_it_20261024`, independently provisioned by a DBA. Do not point tests at `tun_pipe_shop_test`, because its current integration setup truncates its data. Do not use the legacy fixture for a successful migration: it must be rejected unchanged. For the canonical fixture, create an empty schema and run the tracked migration runner with an explicitly named database; for adoption, prepare a separate schema whose full `0001` fingerprint exactly matches the manifest, remove only its synthetic tracking table under a DBA-reviewed procedure, and then invoke explicit `--adopt-existing`. These DDL scenarios have not been prepared as runnable tests and require their own fail-closed harness before execution.

## Minimum grants and teardown

- **Application HTTP test identity:** `SELECT` on `tun_pipe_shop_legacy_it_20261024` only. No create/drop/reset privileges. The tests prove blocked writes do not reach DML; if a guard regresses, read-only grants also prevent accidental persistent changes.
- **Fixture loader/DBA identity:** schema-scoped setup privileges only, or DBA-run fixture SQL. It should not be reused by the app test process.
- **Migration-preflight test:** `SELECT` on the fixture plus connection/advisory-lock capability. Do not grant `CREATE`; the expected divergent-schema path must refuse before any DDL. Any unexpected DDL should fail.
- **Cleanup:** no cleanup command is included. A DBA performs fixture removal separately, after a fresh `SELECT DATABASE()` identity check, using only the fixture name. Never use `DROP DATABASE` on either protected database.

## DBA handoff checklist

1. Confirm `tun_pipe_shop_legacy_it_20261024` does not already exist and is distinct from `tun_pipe_shop` and `tun_pipe_shop_test`.
2. Create that disposable schema under DBA control; do not grant global `CREATE` to the test account.
3. Connect directly to that schema, verify `SELECT DATABASE()` is the exact fixture name, then review and execute the synthetic-only `.sql.template` in that same session.
4. Verify the documented 910001 synthetic rows, signed `INT` keys, missing modern issue columns/tables, no stock movements, no payments, and inventory quantity 23.
5. Grant a dedicated test identity `SELECT` only on this schema. Provide its credentials to the test process through an approved secret mechanism; do not edit or expose `.env` values.
6. Do not run cleanup scripts. Any later fixture removal is a separate DBA action after re-verifying the selected database.

## Tests to run after provisioning

1. In a dedicated process, set both `DB_NAME` and `LEGACY_MYSQL_TEST_DB` to the exact fixture name, enable `RUN_LEGACY_MYSQL_INTEGRATION=1`, then run `node --test src/legacyMaterialIssue.mysql.test.js`. It must verify direct connection identity/schema, then application-pool identity/schema; confirm reads, explicit unknown values, all five rejected operations, unchanged rows/stock/table definitions, and repeated runner refusal without `schema_migrations`.
2. Run `node --test src/controllers/materialIssueController.test.js src/scripts/migrateDatabase.test.js` for the mock regression layer.
3. Run targeted ESLint for the adapter, runner, and integration test.
4. Separately provision disposable current-schema and exact-baseline schemas before testing current-schema material-issue transactions, fresh canonical migrations, and explicit baseline adoption. Do not substitute either existing database, and do not claim those cases from the legacy fixture results.

## Prepared versus executed evidence

Prepared: the gated test at `server/src/legacyMaterialIssue.mysql.test.js`, this DBA runbook, and the mock tests already described in the proposal. Not executed: fixture provisioning, MySQL HTTP tests, migration-runner MySQL preflight, baseline adoption, current-schema MySQL regression, teardown, and any database mutation. Before independent review, retain the exact command output, selected database identity, before/after table definitions and synthetic row counts, and all HTTP status/body assertions. DDL is not generally transactional in MySQL; if a separately approved setup or migration stops partway, do not rerun or drop objects automatically. Inspect the selected fixture schema, record completed statements and checksums, then use a reviewed forward repair or DBA-approved disposal of that isolated fixture only.
