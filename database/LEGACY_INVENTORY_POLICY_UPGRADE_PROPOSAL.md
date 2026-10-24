# Legacy Inventory Policy Upgrade Proposal

**Status: NOT READY TO APPLY.** This plan is for the observed legacy `tun_pipe_shop` schema. It is not a canonical fresh-install migration and must not be placed under `database/migrations/` or passed to the current migration runner until the legacy migration protocol is designed. The guarded application adapter and runner preflight described in the 2026-10-24 addendum are implemented and mock-fixture tested; no live data was changed.

## Verified database and data

Read-only inspection selected `tun_pipe_shop` and reported MySQL 8.0.31. The application config in `server/src/config/db.js` uses `DB_NAME` and defaults to `tun_pipe_shop`; the server environment currently selects that database. It has no `schema_migrations` table. The inspected transactional and inventory tables use InnoDB.

The following counts are observations from that database at inspection time, not migration preconditions: 16 products, 26 product units, 141 inventory rows, 312 inventory movements, 867 sale lines, 154 goods receipts, 32 material issues, 68 material issue lines, 28 returns, and zero return lines. There are no orphaned inventory-to-product-unit references and no product currently has inventory records in multiple units. Sales lines inspected also used the sole inventory-recorded unit for their product. These facts do not prove which unit the business intends to designate for future inventory tracking.

All 22 `Fixed` product-unit rows have a legacy `conversionFactor`; 4 `Variable` rows have it NULL. The application does not use that field to convert inventory quantities. It is not evidence of the direction or validity of the new `inventoryUnitsPerUnit` conversion. Do not copy it into that field.

## Schema comparison

| Area | Actual live schema | Current migration/application expectation | Required action |
|---|---|---|---|
| Product policy | `product.productId` is signed `INT`; no policy columns. Product uses InnoDB. | `inventoryTrackingStatus` plus an inventory-unit reference; 0009 declares the referenced ID `INT UNSIGNED`. | A legacy-specific additive change must use signed `INT` to match `product_unit.productUnitId`; initial state must be `Unconfigured`. Add FK only after validating exact signed types and existing indexes. |
| Product unit conversion | `product_unit.productUnitId`/`productId` are signed `INT`; `conversionFactor DECIMAL(12,4)`; both reorder values are `INT UNSIGNED NOT NULL DEFAULT 0`. | `inventoryUnitsPerUnit DECIMAL(18,6)`; optional reorder values. | Add nullable conversion; leave it NULL until an authorized user verifies it. Make reorder values nullable while preserving existing numeric values. Do not reinterpret zeros as unknown automatically. |
| Inventory | Signed `INT` IDs, `quantity INT UNSIGNED`, `reorderLevel INT UNSIGNED NOT NULL DEFAULT 0`; unique key `(productId, warehouseId, productUnitId)` and existing product/unit/warehouse FKs. | 0009 makes reorder nullable; application expects policy-aware unit rows. | An additive nullable reorder change is technically compatible; retain quantities and keys. Do not recast balances. |
| Sale lines | Signed `INT` IDs; integer quantity and `productUnitId`; existing product/unit/sale FKs and line identity unique key. No policy snapshots. | Application inserts and reads inventory snapshot columns; 0009 uses unsigned snapshot IDs. | If later approved, add nullable snapshot columns with signed `INT` matching the referenced unit. Backfill same-unit legacy facts only after query validation; never convert quantities. |
| Goods receipts | Signed `INT` IDs, integer quantity and `productUnitId`; no inventory snapshots. | Receipt creation reads/writes policy snapshot fields. | Same as sale lines; preserve all receipt values and statuses. |
| Sales returns | Signed `INT` IDs; line table exists with no rows observed; no inventory snapshots. | Return code reads/writes snapshot fields. | Add nullable signed snapshot fields; do not infer or fabricate return quantities. |
| Material issues | `material_issue_item` primary key is `issueItemId INT`, not `itemId`; it has no `warehouseId`, no `unitPrice`, and no policy snapshots. `material_issue` has no `outstandingQuantity`. There are 32 issue headers and 68 issue lines. No `material_issue_transaction` or payment allocation table exists. | Migrations 0003/0009 and current controller require `itemId`, warehouse attribution, price snapshots, append-only transaction rows, and `material_issue_transaction`. Current controller joins/updates by `itemId`. | **Blocking prerequisite.** Do not create a fake ledger or infer warehouse, price, or legacy collection/return events. Resolve legacy issue identity and data policy separately before claiming workflow compatibility. |
| Migration history | No `schema_migrations`; current tables are a divergent legacy schema. | Runner requires the complete canonical 0001 fingerprint before applying later migrations. | Do not run the canonical runner on this database. It creates `schema_migrations` before refusing a divergent baseline. A separate explicit legacy-upgrade mechanism and ledger/adoption record must be designed and tested. |

The test database is not a legacy-schema surrogate. Read-only inspection selected `tun_pipe_shop_test` and found migration 0009 recorded with checksum `624021c77d21d29715f999faaff05bb61c697ab8b34cfa1e1297815e5e49a9d3`; its IDs are unsigned and its issue table has `itemId`, `warehouseId`, `unitPrice`, and an append-only transaction ledger. Passing tests there do not validate the live legacy shape.

## Proposed migration shape (not executable yet)

The eventual live upgrade should be a separately reviewed, forward-only adapter for an exact legacy schema fingerprint, rather than replaying 0009. It should be numbered `0010` only after the legacy tracking mechanism is settled. Candidate additive DDL, subject to independent review:

```sql
-- Candidate operations only. Do not execute this block.
ALTER TABLE product
  ADD COLUMN inventoryTrackingStatus ENUM('Unconfigured','Tracked','Untracked')
    NOT NULL DEFAULT 'Unconfigured',
  ADD COLUMN inventoryUnitId INT NULL,
  ADD KEY idx_product_inventory_unit (inventoryUnitId),
  ADD CONSTRAINT fk_product_inventory_unit
    FOREIGN KEY (inventoryUnitId) REFERENCES product_unit(productUnitId);

ALTER TABLE product_unit
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL,
  MODIFY COLUMN totalReorderLevel INT UNSIGNED NULL DEFAULT NULL,
  MODIFY COLUMN mainShopReorderLevel INT UNSIGNED NULL DEFAULT NULL,
  ADD CONSTRAINT chk_product_unit_inventory_conversion
    CHECK (inventoryUnitsPerUnit IS NULL OR inventoryUnitsPerUnit > 0);

ALTER TABLE inventory
  MODIFY COLUMN reorderLevel INT UNSIGNED NULL DEFAULT NULL;
```

These statements alone do **not** make the feature compatible with the current application: the app also expects snapshots on sale/receipt/return rows and a fully attributed material-issue ledger. Do not extend this draft with invented issue data. A complete migration must wait for the material-issue prerequisite below. Snapshot columns, if approved, must use signed `INT` IDs and remain nullable for legacy rows; the conversion field remains NULL until verified. Do not automatically set any product to `Tracked`, choose its unit, populate a conversion factor from `conversionFactor`, or alter quantities.

### Material-issue prerequisite

Create a separately reviewed legacy material-issue plan before the policy migration. It must decide how the application will address `issueItemId` versus `itemId`, how new issue lines receive IDs compatible with the ledger, and how existing rows with no recorded warehouse or unit price are displayed and protected from stock-changing operations. Preserve their existing issue/item rows unchanged. Do not create transaction ledger entries for old rows without verified warehouse, price, and event history. Any manual reconciliation needs explicit authorization and an audit trail. Until this work exists, the whole inventory-policy upgrade is **not ready** because the requirement to preserve material-issue workflow compatibility cannot be met.

## Migration runner and tracking strategy

The current runner is for the canonical schema only. It now checks an untracked schema against the 0001 fingerprint before creating `schema_migrations`; unknown, partial, and divergent schemas are refused before tracking-table DDL. This preflight does not make the canonical runner a legacy upgrader. Do not add a legacy SQL file into `database/migrations/` yet: the live schema has no recognized legacy upgrade path.

Before future implementation, choose one explicit approach: (a) extend the runner with a reviewed, exact legacy-schema profile and a distinct `adopted` baseline representation that cannot falsely claim the canonical baseline; or (b) implement a dedicated, guarded legacy-upgrade runner with its own append-only upgrade ledger. The latter must verify database identity, schema fingerprint, migration checksum, and each DDL precondition before every operation. Do not insert a fabricated 0001 record into `schema_migrations`.

## DDL and data-preservation review

- Adding nullable policy/conversion/snapshot columns and indexes preserves existing rows. The default tracking state is `Unconfigured`; no unit is inferred.
- The new unit FK uses signed `INT`, matching both live endpoint columns. Refuse if a fresh inspection finds different types, orphan references, or conflicting constraint/index names.
- Widening reorder nullability preserves current values. A future UI may treat existing zero as “no threshold” only if the business accepts that interpretation; keep zero unchanged during migration.
- MySQL 8.0.31 enforces CHECK constraints. Validate positive conversion values in application code and with the DB constraint.
- Do not backfill or convert inventory balances, sale/receipt/return quantities, or material-issue quantities. If historical snapshot backfill is eventually justified, write only same-unit snapshots (factor 1) after proving the source transaction quantity was recorded in that same product unit; otherwise leave snapshots NULL and block unsafe stock changes until reviewed.
- DDL implicitly commits. The migration is forward-only; recovery is restore from a verified pre-migration backup or a separately reviewed forward repair. Dropping columns/constraints is not an automatic rollback, especially after the app writes policy snapshots.

## Pre-migration checklist

1. Obtain and restore-test a current backup in an isolated environment; a backup must not be called restorable until restoration is demonstrated.
2. Re-run read-only schema fingerprint, MySQL version, row counts, engines, indexes, FK/type checks, and orphan checks immediately before deployment.
3. Confirm product-unit uniqueness and validate all product/unit references in inventory, movements, sale lines, receipts, issue lines, and return lines.
4. Report per-product inventory-bearing unit IDs and transaction unit IDs. Require an authorized owner to choose a tracking unit; do not assign one from a heuristic.
5. Leave all conversion factors unset unless staff verify product-specific values and their direction.
6. Resolve the material-issue prerequisite and application compatibility before deployment.
7. Test the exact adapter against a sanitized legacy-schema fixture and the canonical `tun_pipe_shop_test` regression suite. Do not reset the existing test DB; use only a disposable isolated fixture created from schema definitions without business data.
8. Schedule a maintenance window; stop writers, verify `SELECT DATABASE()` equals the intended target before each mutation, and record checksums and affected row counts.

## Post-migration validation and recovery

After a future approved execution, verify every expected column, type, default, index, FK and CHECK in `information_schema`; compare pre/post row counts and keyed hashes or totals for products, units, stock, movements, sales, receipts, issues and returns; confirm all inventory balances and transaction quantities remain identical; confirm all products still start `Unconfigured`; verify all new conversions are NULL; exercise policy configuration and same-unit checkout/receipt/return/transfer behavior; and verify material issue endpoints under the separately approved compatibility plan.

If a DDL step fails, stop writes and do not rerun blindly. Record the completed step and current schema fingerprint, compare it to the expected partial state, then either perform a reviewed forward repair or restore the verified backup under an approved recovery procedure. Never drop partially created or populated objects automatically.

## Test and validation results

- `node --test src/validation.test.js`: 77 tests, 74 passed, 3 failed. The three failed assertions expect the previous exact wording for negative optional reorder-level inputs; current validators append “or left blank.” The validation behavior is consistent with optional reorder levels; these assertions are stale wording checks, not evidence of database corruption. They should be updated in a separately scoped test change, not hidden by changing validation semantics.
- The runner previously verified all canonical migrations through 0009 on `tun_pipe_shop_test`; no test DB reset was performed for this assessment. The test schema is not representative of the live material-issue schema.
- The policy API succeeded against `tun_pipe_shop_test` with a temporary isolated fixture in a prior focused check. The live handler correctly returns a controlled 503 because its required columns are absent.
- No migration was run and no data was changed in `tun_pipe_shop` during this assessment.

## Recommendation

**Not ready for independent migration approval.** The product/unit DDL is straightforward and additive, but the app's material-issue contract cannot safely be reconciled with the 32 existing issues and 68 issue lines without deciding how missing warehouse and historical price/event data will be represented. First approve a no-fabrication legacy material-issue compatibility design and a legacy migration-tracking strategy; then prepare an executable, schema-guarded adapter and validate it against a sanitized legacy fixture. Live execution requires its own explicit approval after backup restoration and representative testing.

## 2026-10-24 compatibility and runner safety addendum

### Implemented guarded material-issue adapter

`server/src/controllers/materialIssueController.js` now checks the material-issue columns and ledger-table presence using read-only `information_schema` queries. It recognizes only the known legacy shape (legacy `issueItemId`, no `outstandingQuantity`, no line warehouse/price, and neither ledger table) and the complete current shape. Other partial or unknown combinations return a controlled unsupported-schema response. Current-schema writes continue through existing transaction paths only when all required current columns and ledger tables exist.

For recognized legacy records, list/detail responses preserve stored header and line values, join the existing product/unit names, expose the legacy line identifier, and mark `dataCompleteness: "legacy-read-only"`. Unknown warehouse and price are returned as null; payment history is null rather than an invented empty list. The existing stored header balance is labelled as a recorded legacy balance in the UI, not an asserted current payable balance. Issue confirmation, collection, return, payment, and creation are blocked before transactional writes. No stock movement or payment allocation is generated from legacy records. This is a read-only compatibility path, not reconciliation.

### Migration runner ordering

`migrateDatabase.js` now checks the selected database and obtains its migration lock, then checks for a pre-existing tracking table and inspects an untracked schema before creating `schema_migrations`. An empty database may proceed to the baseline. A complete exact baseline still requires `--adopt-existing`. Any partial, divergent, or view-only untracked schema is refused before tracking-table DDL. The runner does not recognize or adopt the legacy `tun_pipe_shop` schema, and this change does not enable legacy migration execution. Databases that were interrupted partway through baseline application without a tracking table now require manual review instead of automatic continuation.

### Sanitized fixture and evidence

Added mock metadata fixtures in `server/src/controllers/materialIssueController.test.js` for the verified legacy column shape, an unknown partial variant, safe read-only line detail, and blocked creation before a transaction. Added pure preflight tests in `server/src/scripts/migrateDatabase.test.js` for empty, explicitly adopted exact, divergent/partial, and view-only untracked schemas. These tests do not connect to MySQL and do not mutate any database. No isolated disposable MySQL legacy fixture was created: the existing `tun_pipe_shop_test` is the canonical migrated schema, not a legacy surrogate, and resetting it or creating another database was outside this task's verified isolation. Therefore actual MySQL compatibility against a legacy clone remains unverified.

### 2026-10-24 isolated-MySQL verification attempt

The configured MySQL account was tested without selecting a database (`SELECT DATABASE()` returned NULL). Read-only schema lookup found no database named `tun_pipe_shop_legacy_test_20261024`. `SHOW GRANTS` was evaluated without printing grant contents or credentials and showed neither global `CREATE` nor `CREATE` on that proposed fixture. The project environment still names `tun_pipe_shop` as its default application database, so no default-configured test process was used. The fixture was not created and no DDL/DML was issued. This is the concrete blocker: a DBA must provide a local account with permission to create and use a uniquely named disposable fixture database, or create an empty disposable schema and grant the test account rights limited to it. Then verify `SELECT DATABASE()` equals that exact fixture name before setup and every mutating test. Do not grant or use broader access to the live database for this purpose.

The only validation run after this check was non-mutating: `node --test src/controllers/materialIssueController.test.js src/scripts/migrateDatabase.test.js` passed 9/9 mock/unit tests, and targeted ESLint passed. No actual MySQL legacy HTTP, DDL preflight, data-preservation, current-schema, or recovery test ran. The evidence does not establish MySQL compatibility.

## 2026-10-24 fixture preparation (not executed)

Added [LEGACY_MYSQL_FIXTURE_RUNBOOK.md](LEGACY_MYSQL_FIXTURE_RUNBOOK.md) and the non-executed schema/data template [legacy_material_issue_schema.sql.template](fixtures/legacy_material_issue_schema.sql.template). The runbook specifies a fixture-only account design, synthetic signed-ID records, required identity checks, and excludes the existing destructive `setupTestDb.js`/integration suite. The template does not create or select a database. It is not applied by application code or test scripts.

Added `server/src/legacyMaterialIssue.mysql.test.js`, gated by `RUN_LEGACY_MYSQL_INTEGRATION=1`. It requires exact fixture database-name environment guards and validates the selected database and legacy column profile before importing the application pool. If provisioned, it will issue HTTP reads and rejected writes, compare synthetic table counts/definitions before and after, and run the divergent-schema migration preflight twice. It deliberately does not seed, reset, or clean the database. On the current environment, the test remains skipped until the DBA creates and provisions the fixture.

The DBA account must create the distinct fixture separately; the existing application account has no global or fixture-scoped `CREATE` privilege. The legacy test identity should receive `SELECT` only on the fixture for the read/rejection test; a separate DBA/fixture-loader identity prepares synthetic objects. No global `CREATE` is required. Exact baseline adoption and current-schema write regressions still require separately provisioned disposable schemas and additional DDL-capable harnesses; they remain outstanding. Evidence for independent review must include selected database identity, before/after definitions and row counts, all HTTP results, and runner refusal output. This preparation does not change the readiness recommendation: no real MySQL integration result exists, and live migration approval remains blocked.

### Remaining decisions and readiness

Historical line quantities/product/unit references are exposed only because the observed legacy columns and relationships provide those facts. The adapter does not establish whether a stored legacy balance is money, whether payments occurred outside the absent allocation ledger, or which warehouse supplied/received material. No return, collection, payment, stock adjustment, or status transition is safe for those records until those facts are reconciled with an authorized, audited process. Unknown schema variants also remain blocked. The current-schema integration suite was not run because its setup resets tables; no test database was mutated. The proposal remains **not ready for independent live-migration approval**. The mock tests support review of the adapter and runner gate, but a sanitized MySQL legacy fixture and current-schema MySQL regression run are still required before acceptance.
