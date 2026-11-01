# Clean Database Migration Readiness Audit

**Assessment date:** 2026-10-31  
**Scope:** Repository migration/seed/configuration review plus read-only metadata inspection of `tun_pipe_shop` and `tun_pipe_shop_test`.  
**Decision:** Clean setup is a reasonable direction if the existing records are confirmed to be disposable placeholders. A clean production database has not been provisioned or validated. **Deployment readiness is not established.**

**Latest follow-up:** A separate `tun_pipe_shop_fresh_setup_20261031_sandbox` was provisioned and migrations 0001–0015 plus selected API workflows were validated there. This does not modify the decision above: a dashboard material-issue count inconsistency remains, browser E2E is skipped, and production readiness is not established. See [Fresh sandbox setup and API validation](#fresh-sandbox-setup-and-api-validation-2026-10-31).

## 1. Executive summary

- **Verified — `tun_pipe_shop` is not empty and is not on the canonical tracked schema.** A read-only inspection found 32 schema objects including the inventory view, an existing `schema_migrations` table with zero rows, and 31 base tables. The Goods Receiving batch, idempotency, and status-history tables are absent. Existing application tables and placeholder records were not changed.
- **Verified — `tun_pipe_shop_test` records migrations 0001–0013 as applied.** All three Goods Receiving tables are present there. This verifies the current test database's migration metadata, not that the chain was freshly replayed today from an empty schema.
- **Needs correction — the canonical runner cannot currently perform a migration.** `trustedTargets.json` is empty. The runner requires a trusted server/database profile, an explicit selected database, a local host, and a non-production name ending `_test`, `_ci`, or `_sandbox`. It explicitly blocks `tun_pipe_shop`. The runner does not create the database.
- **Needs correction — the historical 18-month seed is destructive and incompatible with the current receipt API/schema.** It deletes transaction rows before starting its transaction, disables foreign-key checks, defaults to `tun_pipe_shop`, inserts old Goods Receiving fields directly, and generates fractional quantities that the current Goods Receiving API rejects.
- **Needs correction — quantity rules need an explicit product decision.** Canonical inventory and movement quantities are decimal to three places, while receipt, expected receipt, receipt allocation, and current Goods Receiving API quantities are whole numbers. The observed `tun_pipe_shop` inventory and movement quantity columns are also integers.
- **Needs correction — documentation overstates what the 0001 baseline contains.** It says that baseline includes receipt idempotency and fractional quantities. The SQL shows those are partial/later concerns: receipt idempotency is added in 0006, and receipt quantity remains integer after 0012.
- **Unverified — a fresh canonical install succeeds end to end.** Static review shows a plausible dependency order and a matching baseline SQL checksum, but the migration chain was not run. A runtime fresh-install rehearsal is blocked by the empty trust profile and was outside this read-only task.

## 2. Migration inventory and execution order

### Canonical runner sequence

`server/src/scripts/migrateDatabase.js` selects only files matching `NNNN_lowercase_name.sql` in `database/migrations/` and sorts them numerically. It rejects duplicate version numbers. The current sequence is continuous from 0001 to 0013. Rollback files and the root-level numbered scripts are not selected.

| Version | File | Main schema work and prerequisites |
|---|---|---|
| 0001 | `0001_application_baseline.sql` | Creates the 26-table core application baseline and `v_inventory_overview`; orders core tables by foreign-key dependency. Requires an already selected database. The adjacent manifest records the baseline schema fingerprint. |
| 0002 | `0002_forecast_table.sql` | Creates `forecast`; depends on `product` and `user`. |
| 0003 | `0003_forecast_units_and_material_issue_ledger.sql` | Adds forecast unit linkage and material-issue columns/warehouse linkage, creates material issue transaction and payment-allocation tables, and backfills material issue balances. Depends on baseline forecast, material issue, payment, warehouse, product unit, and user tables. |
| 0004 | `0004_remove_legacy_material_issue_unit.sql` | Conditionally drops the duplicate text `material_issue_item.unit` column after normalized product-unit linkage exists. Destructive schema cleanup, not purely additive. |
| 0005 | `0005_material_issue_pending_balance.sql` | Updates pending material issue quantities and monetary balances. On an empty database, there are no rows to change. |
| 0006 | `0006_goods_receipt_idempotency.sql` | Creates `goods_receipt_idempotency`, referencing baseline `user` and `goods_receipt`. |
| 0007 | `0007_delivery_line_tracking.sql` | Changes delivery quantity to decimal, adds delivery tracking fields and composite keys, then creates line-level delivery and idempotency tables. Depends on baseline `delivery`, `sale_item`, `sale`, `product`, `product_unit`, and `user`. |
| 0008 | `0008_delivery_packaging_details.sql` | Adds nullable packaging text to `delivery_item`; depends on 0007. |
| 0009 | `0009_product_inventory_tracking.sql` | Adds product inventory policy, explicit conversion factors, transaction snapshots, nullable reorder levels, and historical same-unit backfills. Depends on baseline sales, receipt, return, inventory, and material issue tables plus 0003. |
| 0010 | `0010_material_issue_consumption.sql` | Expands material issue status/transaction type and conditionally adds completion metadata and user FK. Depends on 0003's transaction table and baseline material issue/user tables. |
| 0011 | `0011_goods_receipt_batches.sql` | Creates `goods_receipt_batch` and nullable `goods_receipt.batchId`. Depends on supplier, user, and goods receipt. Existing receipt rows are left unlinked. |
| 0012 | `0012_goods_receipt_cargo_tracking.sql` | Adds cargo/transport/shop-arrival fields, receiving status, confirmation fields, expected quantity, and line notes; backfills `expectedQuantity = quantity`. Depends on 0011. |
| 0013 | `0013_goods_receipt_status_history.sql` | Creates status history with batch/user foreign keys and a JSON received-quantity snapshot. Depends on 0011 and 0012-era batch workflow. |

The canonical baseline SHA-256 **matches** the `migrationChecksum` in `0001_application_baseline.schema.json` (verified by hashing the file and comparing the manifest). That establishes checksum consistency only; it does not prove that MySQL can execute the chain or that all resulting objects match the fingerprint.

### Historical root-level SQL

The following files are present at `database/` but are **not** in the canonical runner's directory and are not replayed by it. They form an older, overlapping deployment history with hard-coded database selection and schema assumptions. Do not combine them with the canonical sequence for a new install.

| Historical order | File(s) | Observed role / concern |
|---|---|---|
| 001 | `001_initial_schema.sql` | Older `CREATE DATABASE`/`USE tun_pipe_shop` schema definition; overlaps the core tables in canonical 0001 but is not the same schema. |
| 002 | `002_sample_users.sql` | Sample user data, not a schema migration. Hard-codes `USE tun_pipe_shop` and a shared sample password. |
| 003–010 | `003_timebox1_migration.sql`, `004_timebox3_forecast.sql`, `005_timebox4_sales_discount_customer_pricing.sql`, `006_integer_quantities.sql`, `007_product_unit_transaction_tables.sql`, `008_drop_unit_columns.sql`, `009_product_unit_pricing_refactor.sql`, `010_product_unit_reorder_levels.sql` | Historical sequential upgrades. They include data updates, quantity rounding/conversion, column removal, conditional DDL, and dependencies on earlier root-level schema state. `007` updates transaction tables before ensuring all those tables exist, as also noted in `MIGRATIONS.md`. |
| 011–016 | `011_wholesale_fulfilment.sql`, `012_sale_item_fulfilled.sql`, `013_fulfilment_allocation.sql`, `014_sale_cancellation_indexes.sql`, `015_drop_credit_limit.sql`, `016_checkout_idempotency.sql` | Historical fulfilment, cancellation, credit-limit and idempotency changes; not the canonical migration sequence. |
| 017 | `017_retail_sale_customer_snapshots.sql`, `017_retail_sale_customer_snapshots.rollback.sql` | Forward and rollback files share a version prefix; the canonical runner does not scan this directory. |
| 018 | `018_fractional_retail_quantities.sql`, `018_fractional_retail_quantities.rollback.md` | Historical fractional quantity change and rollback notes; do not apply to a fresh canonical database. |
| 019 | `019_financial_inventory_integrity.sql`, `019_financial_inventory_integrity.rollback.sql` | Historical financial/inventory integrity changes with prerequisites on supplier and goods receipt; not part of the canonical runner. |
| 100–102 | `100_wholesale_customer_account.sql`, `101_cleanup_future_dates.sql`, `102_verify_cleanup.sql` | Separate customer-account script, destructive future-date cleanup, and verification script. 101 deletes business data and is not a setup step. |
| Dump | `tun_pipe_shop.sql` | Full database dump containing `DROP TABLE`, `CREATE TABLE`, and placeholder-data inserts. It is not a migration or clean-install script; it was inspected as text only and not executed. |

## 3. Migration dependency analysis

**Verified from SQL:** The canonical chain creates its core foreign-key parents in the baseline before later migrations use them. Versions 0002–0013 refer to objects created in 0001 or earlier canonical versions. In particular, 0011 requires baseline `supplier`, `user`, and `goods_receipt`; 0012 requires the new batch table; and 0013 requires the batch table and user table. The test database's recorded 0001–0013 sequence and presence of the corresponding Goods Receiving tables are consistent with this dependency order.

**Needs correction:** The canonical migrations are not all additive, despite the broad description in `MIGRATIONS.md`. They alter column types, remove a legacy column, and update existing rows (notably 0003–0005, 0007, 0009, and 0010). MySQL DDL auto-commits; a failure partway through a migration may leave partial schema state.

**Needs correction:** `database/MIGRATIONS.md` describes 0001 as containing receipt idempotency and the final fractional-quantity model. The baseline has no `goods_receipt_idempotency` table; 0006 creates it. The baseline's `goods_receipt.quantity` is `INT`, and 0012 adds `expectedQuantity INT UNSIGNED`. The current receipt controller also deliberately rejects fractional quantities. The document should distinguish decimal inventory/sales fields from whole-unit receiving fields and describe the actual migration stages.

**Unverified:** Static inspection found no definite missing foreign-key prerequisite in 0001–0013, but only a MySQL execution from a genuinely empty disposable schema can establish compatibility. No such execution was made in this audit.

## 4. Empty-database compatibility assessment

**Static assessment — Unverified at runtime:** A fresh database must first be provisioned empty and selected. The runner itself does not create a database. From SQL inspection, the canonical sequence appears intentionally ordered so that 0001 creates its baseline before later versions add forecast, material-issue, delivery, tracking, and Goods Receiving structures. The baseline checksum matches its manifest. This is not a successful-install claim.

**Needs correction / current blocker:** No migration is currently runnable with the checked-in trust configuration because `server/src/scripts/trustedTargets.json` contains `[]`. The migrator refuses when there are no trusted profiles. It also rejects `tun_pipe_shop` and accepts only explicit local targets with `_test`, `_ci`, or `_sandbox` suffixes. A production database name is intentionally blocked; do not bypass this guard.

**Verified current state:** `tun_pipe_shop` currently has 31 base tables plus one view and a `schema_migrations` table with **zero rows**. It is not an empty database. It contains some post-baseline structures, but lacks `goods_receipt_idempotency`, `goods_receipt_batch`, and `goods_receipt_status_history`. Because its history is empty and its schema differs from the baseline, the canonical runner's fingerprint/adoption checks should reject it. No migration was attempted.

**Verified type divergence:** In the inspected database, `inventory.quantity` is `INT UNSIGNED`, `inventory_movement.quantityDelta` is signed `INT`, and `inventory_movement.quantityAfter` is `INT UNSIGNED`; canonical baseline quantities are `DECIMAL(13,3)`, `DECIMAL(13,3)`, and `DECIMAL(13,3) UNSIGNED`, respectively. Current inventory/receipt/allocation identity fields inspected are signed `INT` while the canonical definitions use `INT UNSIGNED`. Current `receipt_allocation.quantity` is signed `INT` versus canonical unsigned `INT`; `goods_receipt.status` is `VARCHAR(20)` versus canonical `ENUM`; `receipt_allocation.destinationType` is `VARCHAR(30)` versus canonical `VARCHAR(20)`. These differences independently prevent treating the live schema as canonical. The read-only comparison covered the migration history, object inventory, and relevant receipt/inventory columns; it was not a full per-column fingerprint of every application table.

**Verified test state:** Read-only metadata inspection of `tun_pipe_shop_test` found versions 0001–0013 with `executionMode = applied`, and confirmed all three missing Goods Receiving tables are present there. No tests were run and no test data was reset.

## 5. Goods Receiving schema requirements

The current backend is owner-only and exposes list, detail, create, status-update, and warehouse-allocation routes. The create API requires a valid `Idempotency-Key`, active supplier, product lines with product-unit IDs, positive whole quantities, unit costs, cargo-gate name, cargo-arrival date, and a supported transportation method. It inserts a receiving batch and receipt lines in a transaction. Status updates write `goods_receipt_status_history`; warehouse allocation uses `receipt_allocation` and updates stock through the stock service.

The schema requirements added by these migrations are:

- **0006:** `goods_receipt_idempotency` for replay-safe create requests.
- **0011:** `goods_receipt_batch` plus nullable `goods_receipt.batchId`.
- **0012:** cargo and transport fields on the batch; `receivingStatus`; confirmation metadata; `goods_receipt.expectedQuantity` and `lineNotes`.
- **0013:** `goods_receipt_status_history`, including actor, transition, timestamps, and cumulative received quantities.

**Verified:** All four table/column groups required by the current workflow are missing from `tun_pipe_shop` as described above (the pre-existing receipt line and allocation tables do exist). They exist in the migrated test database.

**Verified compatibility limitation:** Goods Receiving creation, confirmation, and allocation currently require whole-number quantities (`Number.isInteger`). `goods_receipt.quantity` and `receipt_allocation.quantity` are whole-number columns; 0012 defines expected quantity as `INT UNSIGNED`. Canonical inventory and inventory-movement columns, in contrast, allow three decimal places. Thus any receiving-unit-to-inventory-unit conversion that produces a fractional stock amount is a business/schema gap, not solved by migrations 0011–0013.

**Verified workflow limitation:** Customer destination allocation is explicitly rejected with `DIRECT_DELIVERY_NOT_INTEGRATED`; the current code does not create a sale/order or delivery from Goods Receiving. Clean setup must not seed or assume a direct-delivery flow that the supported API does not provide.

## 6. Seed-script safety assessment

| Script | Finding |
|---|---|
| `server/src/scripts/seed_18months.mjs` | **Needs correction / do not run.** Defaults to `DB_NAME=tun_pipe_shop`; disables foreign-key checks; deletes rows from inventory movement, sales, returns, payments, deliveries, material issues, external procurement, receipt allocations, goods receipts, and forecasts. These deletes occur before `beginTransaction()`, so a later failure cannot roll them back. It writes a synthetic 18-month transaction history directly instead of using current workflows. Its Goods Receipt insert names a `purchaseUnit` column that is absent from the canonical schema and omits required `productUnitId`; the current controller instead requires cargo fields and idempotency. It generates three-decimal quantities although current Goods Receiving validation rejects fractions and canonical receipt quantity is integer. Fixed IDs also assume master rows already exist. Script was read only; it was not run. |
| `server/src/scripts/seedOwner.js` | **Needs correction before production use.** Creates one bcrypt-hashed Owner if the username is absent, but uses the shared application DB configuration, whose fallback is `tun_pipe_shop`; it has no target allowlist. It requires explicit username/password variables and is idempotent for an existing username, but must only be used after explicit database targeting and credential review. Not run. |
| `database/002_sample_users.sql` | **Needs correction / development-only.** Hard-codes `USE tun_pipe_shop` and inserts Owner/Staff accounts with a shared sample password. Do not use for production initialization. Not executed. |
| `database/tun_pipe_shop.sql` | **Destructive dump, not a seed.** Contains table drops followed by schema and placeholder data inserts. Do not use to provision or reset the new database. Not executed. |
| `database/101_cleanup_future_dates.sql` | **Destructive cleanup, not a seed.** Deletes business rows based on dates and hard-codes `USE tun_pipe_shop`. Never use as clean setup. Not executed. |

No safe, complete production master-data seed was found. A new database requires deliberate setup of an Owner account, categories, products, product units, suppliers, and warehouses as needed. Goods Receiving specifically requires an active supplier, active product and purchase unit, and authenticated Owner; warehouse allocation additionally requires an active warehouse. Pricing/customer data is required for the corresponding sales workflows. New stock should begin at zero unless a separately approved physical opening count is entered through an authorized opening-stock process. Do not use synthetic transactions to initialize production.

## 7. Database environment separation

**Verified:** `server/src/config/db.js` defaults to `DB_NAME || "tun_pipe_shop"`; the checked-in `server/.env.example` also sets `DB_NAME=tun_pipe_shop`. The currently loaded local `server/.env` selected `tun_pipe_shop`, confirmed by `SELECT DATABASE()` in the read-only inspection. Its secrets were not printed in this report.

**Needs correction:** Development can therefore point to the production-like schema by default. Require an explicit database name for each environment and fail closed if it is absent. Keep separate credentials/configuration for development, test, staging, and production; do not rely on an operator remembering to override a production-like default. The checked-in example also contains a fixed `JWT_SECRET` rather than a generated placeholder; replace it with setup guidance for a unique strong secret, and rotate any deployed secret that used the example value.

**Verified:** Test reset is hard-coded to `tun_pipe_shop_test` and requires `SETUP_TEST_DB_DISPOSABLE=true`, a local host, exact target checks, and a trusted server profile. `trustedTargets.json` is empty, so the reset/migration tooling currently refuses to run. The current `db:test:reset` npm script does not itself set the required disposable flag.

**Needs correction:** The migration-target suffix allowlist does not include `_staging`. Decide whether staging will use the supported `_sandbox` suffix or whether staging-target support should be intentionally designed and reviewed. Do not add a production target by simply weakening the guard. Current runner has no authorized path for applying migrations to `tun_pipe_shop`.

## 8. Required corrections before a clean setup

1. Correct `database/MIGRATIONS.md` to match the actual baseline and versioned migrations; clearly distinguish canonical migrations from root-level historical scripts, the dump, and destructive cleanup SQL.
2. Decide and document whether received quantities are whole units or may be fractional. If fractional receiving is required, design a separately reviewed forward migration and update API validation, receipt/allocation types, reports, and tests; do not silently change the old seed or round quantities.
3. Establish dedicated development/test/staging/production DB configuration. Remove the `tun_pipe_shop` application fallback and keep credentials out of committed examples. Ensure `seedOwner` requires an explicit safe target.
4. Keep `seed_18months.mjs`, `002_sample_users.sql`, `101_cleanup_future_dates.sql`, and `tun_pipe_shop.sql` out of any production setup procedure. Replace synthetic placeholder seeding only if repeatable development fixtures are still needed, with explicit disposable-target guards and current APIs/schema.
5. Configure a trusted server profile only for an identified disposable staging/test target, then validate a fresh empty-database run. The current empty trust list means this cannot be done yet.
6. Design and approve a separate production release migration procedure that preserves the current safety guard, verifies the target identity, and explicitly handles MySQL DDL partial-failure recovery. Do not point the current runner at `tun_pipe_shop` or bypass its guard.
7. Define minimum master data and product unit/conversion approvals before operating Goods Receiving or stock-affecting workflows.

## 9. Recommended clean database creation procedure

This is a **proposed procedure**, not an executed setup:

1. Preserve `tun_pipe_shop` untouched. If a new system is desired, provision a separate, empty database through the DBA/hosting process with the required MySQL 8.0-compatible charset/collation (`utf8mb4` / `utf8mb4_0900_ai_ci`) and dedicated least-privilege credentials.
2. Use a disposable name supported by the migrator (for example, a controlled `_sandbox` target) for the staging rehearsal. Configure and verify the exact local server UUID/database trust profile first. The checked-in empty profile currently blocks this step.
3. After the empty-target check, apply only `database/migrations/0001` through `0013` in canonical order using the guarded runner. Confirm all 13 history entries/checksums and schema objects before connecting the application. Do not apply the root-level historical scripts, dump, cleanup, rollback files, or 18-month seed.
4. Bootstrap the Owner with a new strong secret only after explicitly selecting the new database; then create approved master data. Leave inventory at zero absent an approved opening count. Configure each product's tracked unit and conversion only from an owner-approved rule.
5. Validate Goods Receiving with the real backend against this disposable database: receipt creation, idempotent retry, cargo status history, partial receiving, allocation, inventory movement, and reports. Validate the current whole-number limitation and do not test direct customer delivery as supported—the route currently rejects it.
6. Keep the old placeholder database isolated while the new schema and initial master data are reviewed. Cut over only after a production-specific migration/configuration path, backup/recovery plan, migration rehearsal, and business sign-off are approved. Do not drop or reset the old database as part of this procedure.

## 10. Staging and production deployment checklist

### Staging

- [ ] Provision a separate disposable empty database; do not use `tun_pipe_shop`.
- [ ] Choose an allowed database suffix, configure a verified trusted target, and set the explicit target name.
- [ ] Rehearse the canonical 0001–0013 sequence from empty on the same supported MySQL version/collation intended for production.
- [ ] Verify migration checksums, tables, columns, indexes, foreign keys, and view against the expected final schema.
- [ ] Create minimal master data and run current Goods Receiving/inventory integration and browser workflows against the real staging API/database.
- [ ] Verify reports, whole-number quantity behavior, idempotent retries, and rollback on transactional application failures.
- [ ] Confirm no script or app environment falls back to `tun_pipe_shop`.

### Production

- [ ] Do not deploy through the current migration runner: it explicitly blocks `tun_pipe_shop`.
- [ ] Approve a production migration mechanism that preserves target identity and human-reviewed release controls; do not bypass `assertNonProductionMigrationTarget` or trust verification.
- [ ] Take and restore-test a database backup before cutover, even when the new system is provisioned separately.
- [ ] Provision the new production schema separately; leave the existing database untouched until an approved cutover and retention plan exists.
- [ ] Apply only the reviewed canonical migration package with a controlled service window and partial-DDL recovery plan.
- [ ] Bootstrap production Owner credentials and approved master data; never use sample users or synthetic transaction seeds.
- [ ] Verify all migration history and final schema, then run smoke checks and reconcile initial physical stock only from approved counts.
- [ ] Keep the system unavailable for business transactions until product-unit rules and Goods Receiving limitations are accepted and the production validation evidence is complete.

## Findings by status

### Verified

- The canonical migration directory contains versions 0001–0013 in numeric order; the baseline SQL checksum matches its manifest.
- `tun_pipe_shop` currently has a `schema_migrations` table with zero recorded rows, lacks the Goods Receiving batch/idempotency/status-history tables, and has integer `inventory.quantity`, `inventory_movement.quantityDelta`, and `inventory_movement.quantityAfter` columns.
- `tun_pipe_shop_test` records 0001–0013 as applied and has the three Goods Receiving tables.
- Current `server/.env` selected `tun_pipe_shop`; the API database config and example also default to `tun_pipe_shop`.
- The trusted migration target list is empty; the current migrator blocks `tun_pipe_shop` and the test reset requires an explicit disposable flag.
- The current Goods Receiving API validates whole quantities, uses an idempotency header, requires cargo inputs, and does not support direct customer allocation.
- The 18-month seed deletes transaction data before beginning its transaction and contains an obsolete direct Goods Receipt insert contract.

### Needs correction

- Correct migration documentation claims that 0001 contains later receipt-idempotency/fractional-receiving schema and that the full chain is additive.
- Eliminate production-like application defaults and add target guards to owner seeding.
- Retire or redesign destructive/outdated seed and dump workflows before any fresh production process.
- Resolve integer-versus-decimal receiving and allocation requirements.
- Define trusted staging setup and a separate approved production migration procedure.

### Unverified

- Whether all 0001–0013 migrations execute cleanly on a newly provisioned empty database; no migration or test was run.
- MySQL server version/collation compatibility on the intended deployment host.
- A production backup restoration and staging/browser validation.
- Whether placeholder data should be retained, archived, or retired; this audit does not authorize deletion.
- Business-approved base units, fractional precision, conversion factors, opening stock, and direct customer delivery workflow.

## Work performed and files inspected

Read-only checks only. Queried `information_schema` and `schema_migrations` in read-only transactions on `tun_pipe_shop` and `tun_pipe_shop_test`. No tests, migrations, seed scripts, dump imports, DDL, inserts, updates, or deletes were run. No database or application data was changed, and no application code was edited.

Files inspected:

- Canonical migration and runner documentation: `database/MIGRATIONS.md`; `database/migrations/0001_application_baseline.sql`; `database/migrations/0001_application_baseline.schema.json`; `database/migrations/0002_forecast_table.sql`; `database/migrations/0003_forecast_units_and_material_issue_ledger.sql`; `database/migrations/0004_remove_legacy_material_issue_unit.sql`; `database/migrations/0005_material_issue_pending_balance.sql`; `database/migrations/0006_goods_receipt_idempotency.sql`; `database/migrations/0007_delivery_line_tracking.sql`; `database/migrations/0008_delivery_packaging_details.sql`; `database/migrations/0009_product_inventory_tracking.sql`; `database/migrations/0010_material_issue_consumption.sql`; `database/migrations/0011_goods_receipt_batches.sql`; `database/migrations/0012_goods_receipt_cargo_tracking.sql`; `database/migrations/0013_goods_receipt_status_history.sql`.
- Historical root-level SQL inventory: `database/001_initial_schema.sql`; `database/002_sample_users.sql`; `database/003_timebox1_migration.sql`; `database/004_timebox3_forecast.sql`; `database/005_timebox4_sales_discount_customer_pricing.sql`; `database/006_integer_quantities.sql`; `database/007_product_unit_transaction_tables.sql`; `database/008_drop_unit_columns.sql`; `database/009_product_unit_pricing_refactor.sql`; `database/010_product_unit_reorder_levels.sql`; `database/011_wholesale_fulfilment.sql`; `database/012_sale_item_fulfilled.sql`; `database/013_fulfilment_allocation.sql`; `database/014_sale_cancellation_indexes.sql`; `database/015_drop_credit_limit.sql`; `database/016_checkout_idempotency.sql`; `database/017_retail_sale_customer_snapshots.sql`; `database/017_retail_sale_customer_snapshots.rollback.sql`; `database/018_fractional_retail_quantities.sql`; `database/019_financial_inventory_integrity.sql`; `database/019_financial_inventory_integrity.rollback.sql`; `database/100_wholesale_customer_account.sql`; `database/101_cleanup_future_dates.sql`; `database/102_verify_cleanup.sql`; `database/tun_pipe_shop.sql` (text inspection only).
- Runner and environment: `server/src/scripts/migrateDatabase.js`; `server/src/scripts/migrationTarget.js`; `server/src/scripts/verifyTrustedTarget.js`; `server/src/scripts/trustedTargets.json`; `server/src/scripts/setupTestDb.js`; `server/src/config/db.js`; `server/.env.example`; `server/.env` was loaded only to identify the local selected database; `server/package.json`; root `package.json`.
- Seeds and Goods Receiving workflow: `server/src/scripts/seed_18months.mjs`; `server/src/scripts/seedOwner.js`; `server/src/controllers/goodsReceiptController.js`; `server/src/routes/goodsReceiptRoutes.js`; `client/src/pages/GoodsReceivingPage.jsx`.

**No database or application data was modified. No migration was applied. Production readiness is not established.**

## Repository re-review for clean setup (2026-10-31)

This addendum records a read-only review of the shared local workspace after migrations 0014 and 0015 were added. It supersedes older migration-count statements above only where stated; it is not a database installation result.

### Verified in the current workspace

- The canonical `database/migrations/` directory contains migrations 0001–0015 in numeric order. Migrations 0014 and 0015 add nullable customer updater attribution and nullable `payment.customerId` respectively. The earlier sections describing a 0001–0013 chain are historical and should be read with this addendum.
- `server/src/scripts/migrationTarget.js` permits only local MySQL hosts and database names ending `_test`, `_ci`, `_sandbox`, or `_dev`; it blocks the exact database name `tun_pipe_shop`.
- `server/src/scripts/migrateDatabase.js` requires an existing explicitly named database, checks the selected database, and calls `verifyTrustedTarget()` before running migrations. It does not create the database.
- `server/src/scripts/trustedTargets.json` is currently `{}` rather than a populated profile list. `verifyTrustedTarget()` requires a nonempty array matching both MySQL server UUID and exact database name. Therefore the canonical runner will refuse to migrate in this workspace until an exact staging target profile is deliberately configured. This guard has not been bypassed.
- `server/.env.example` still defaults `DB_NAME` to `tun_pipe_shop`; `server/src/config/db.js` also falls back to that name. The example contains a fixed JWT secret. A clean setup must explicitly override database configuration and must not copy the example secret into a deployed environment.
- `server/src/scripts/seed_18months.mjs` still defaults to `tun_pipe_shop`, disables foreign-key checks, deletes transaction rows before its transaction begins, and inserts synthetic records directly. It remains unsafe for clean setup and was not run.
- `server/src/scripts/seedOwner.js` uses the shared application DB pool and has no target allowlist. It is not safe to invoke until an explicit disposable target has been established. No seed was run.
- `server/package.json` exposes `db:migrate` and `seed:owner`; its destructive test reset command targets only `tun_pipe_shop_test` and is not appropriate for staging setup.

### Validation status and next gate

The separate `empty_database_migration_validation.md` records prior disposable-sandbox validation through migration 0015 and API-level recovery transaction checks. Those are existing recorded results, not a fresh replay against a newly created database during this repository review. No database connection was opened, no schema existence check was made, and no migration, seed, or test was run in this re-review.

**Setup is blocked before database creation/migration:** the new staging database name and exact target profile have not been specified or verified, and the current trusted profile list is empty. Before proceeding, choose a unique local disposable name, verify it does not exist using a database-less connection and confirm the server UUID, then review and configure one exact trusted profile for that server UUID and database. Only then should the database be created and the canonical runner invoked. Do not change the existing migration guard behavior or select `tun_pipe_shop` / `tun_pipe_shop_test`.

Files re-inspected: this report; `docs/audits/empty_database_migration_validation.md`; `database/MIGRATIONS.md`; `database/migrations/0014_customer_updated_by.sql`; `database/migrations/0015_retail_checkout_payment.sql`; `server/src/scripts/migrateDatabase.js`; `server/src/scripts/migrationTarget.js`; `server/src/scripts/verifyTrustedTarget.js`; `server/src/scripts/trustedTargets.json`; `server/src/scripts/setupTestDb.js`; `server/src/scripts/seedOwner.js`; `server/src/scripts/seed_18months.mjs`; `server/src/config/db.js`; `server/.env.example`; and `server/package.json`.

No database or application data was changed in this re-review. No application code or migration configuration was modified. Browser E2E remains skipped per the user's decision; production readiness is not established.

## Fresh sandbox setup and API validation (2026-10-31)

This follow-up supersedes the preceding addendum's statement that setup was blocked before database creation. The next exact target was verified and provisioned as a disposable sandbox; this does not change the separate production-like databases.

- **Target:** `tun_pipe_shop_fresh_setup_20261031_sandbox` on local MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`, MySQL 8.0.31. Before creation, a database-less connection returned `DATABASE() = NULL`, and a read-only schema-name check confirmed the target did not exist.
- **Runner trust:** Added one exact server-UUID/database pair to `server/src/scripts/trustedTargets.json`, preserving the canonical runner's guard. The runner's host/name checks and target verification were not bypassed.
- **Migrations:** The canonical runner applied 0001–0015 in order. A subsequent read-only check found 15 history rows, all file checksums matching the current migration files, 35 base tables, one view, 88 foreign keys, and 51 primary/unique indexes. No foreign-key reference pointed to a missing table. Goods Receipt idempotency, batch, and status-history tables exist.
- **Quantity schema:** Inventory quantity and movement delta/after are `DECIMAL(13,3)` as defined by the canonical schema; Goods Receipt expected/received and receipt allocation quantities remain whole-number `INT` columns.
- **Controlled test data:** A disposable Owner and master-data fixtures were created. The historical `seed_18months.mjs` was not run. Master data and transactions were submitted through the real Express APIs. Later requests used a short-lived test JWT for the same active Owner record; this was API validation, not browser validation.
- **Executed API workflows:** Partial Goods Receiving (2 of 4, then 4 of 4), warehouse allocation of all 4, Retail sale/payment, Wholesale order with partial payments, fulfilment and delivery, and Material Issue → collection → return → completion → issue payment all returned successful API responses and were checked against database rows.
- **Reconciliation:** Sales report matched 2 sales / MMK 190; completed payments report matched 4 payments / MMK 240 (including a separate MMK 90 material-issue payment); customer outstanding matched MMK 40; inventory report matched a balance of 1 and movement delta of +1 across 6 movements. Receipt expected/received/allocation quantities were each 4. Wholesale fulfilment and delivery status did not create a second stock deduction.
- **Finding requiring correction:** Dashboard `openMaterialIssues` returned 1 after the only issue was `Completed`, while its `materialIssueBalance` was zero. Source inspection confirms the dashboard summary query counts `material_issue` rows with `status != 'Returned'`, which includes `Completed`. This is a verified dashboard classification inconsistency, not a migration failure. It was not fixed in this setup task.
- **Not tested:** Staff authorization on this new database, sales return/refund, backup/restore of this new sandbox, browser E2E, and the automated HTTP test suites. Browser E2E remains skipped by the user's decision. Existing report/API recovery evidence elsewhere in this audit remains a separate run.

The generated disposable Owner credential was not retained for reuse. This is a test fixture, not an approved production Owner setup. No production seed or production provisioning occurred. The fresh sandbox and its controlled test data are retained for review. `tun_pipe_shop` and `tun_pipe_shop_test` were not selected as database targets or modified. Production readiness remains **not established**, including because of the dashboard issue and the outstanding production recovery/setup decisions.

No application source files or migrations were changed in this follow-up. The only project configuration change was the exact disposable target entry in `server/src/scripts/trustedTargets.json`; audit documentation was updated to record evidence.

## Dashboard Open Material Issue Status Filtering — Fixed and Validated (2026-10-31)

The dashboard summary and aggregate dashboard now share one query for open material issues. It counts only `Pending`, `Issued`, and `Partially Returned`, matching the statuses used by the dashboard's open-issues list. `Completed` and `Returned` issues are excluded from the open count; their balance is not otherwise altered.

**Regression validation passed:** `server/src/controllers/dashboardController.test.js` passed (1/1), and ESLint passed for the controller and test. A real backend connected to `tun_pipe_shop_fresh_setup_20261031_sandbox` returned 200 from `/api/dashboard`, `/api/dashboard/summary`, and `/api/dashboard/open-material-issues`. Read-only inspection found the retained issue was `Completed` with balance 0; both dashboard counts and the open-issue list returned 0, matching the database status set. No database rows were changed during this regression check.

The pre-existing Goods Receiving metric change in `dashboardController.js` was preserved. No other application code was changed in this correction. `tun_pipe_shop` and `tun_pipe_shop_test` were not used as targets. Browser E2E remains skipped; Staff permission, Return/Refund, and fresh-sandbox backup/restore checks remain outstanding. Production readiness is not established.

## Staff permission validation follow-up (2026-10-31)

Route review found pricing mutations lacked the Owner role guard required by the stated permission matrix. Owner-only guards were added to pricing-rule creation, update, status change, and deletion; Staff pricing reads remain authenticated-only. A live API regression against the explicitly selected `tun_pipe_shop_fresh_setup_20261031_sandbox` confirmed Staff receives 403 for all four mutation routes and the Owner-only Users API, while product listing and pricing reads return 200. A temporary pricing sentinel was removed, pricing-rule count returned to its baseline of 2, and temporary Staff user ID 3 was deactivated. ESLint passed for both changed route files. The first run attempt stopped before making requests because the default `.env` targeted `tun_pipe_shop`; the successful run explicitly overrode the database name and verified the connected schema before writes.

This completes API-level Staff permission validation for the routes listed in the permission matrix and confirms correction of the pricing authorization defect. It does not complete Browser E2E. Sales Return/Refund, fresh-sandbox Backup/Restore, and automated HTTP suites remain outstanding. Browser E2E remains skipped by user decision. `tun_pipe_shop` and `tun_pipe_shop_test` were not used as targets, and production readiness remains **not established**.

## Sales Return API validation follow-up (2026-10-31)

The Sales Return API was exercised on `tun_pipe_shop_fresh_setup_20261031_sandbox`, with the database name explicitly pinned and verified after connecting (MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`). A completed one-Piece Retail return for MMK 100 returned HTTP 201. Replaying the same idempotency key returned the same return ID with `Idempotency-Replayed: true`; an attempt to return beyond the sold quantity returned HTTP 400. Exactly one +1.000 `Return` movement was recorded, inventory changed from 1 to 2, the sales-return report included the return, and sale/payment counts remained unchanged (2 sales, 4 payments). No refund or payment was created. The test return remains in the disposable sandbox as evidence. No migration was run; `tun_pipe_shop` and `tun_pipe_shop_test` were not used as targets.

Sales Return API validation is **Completed**. Refund remains **Unsupported / Not verified**; fresh-sandbox Backup/Restore and automated HTTP suites remain outstanding; Browser E2E remains skipped. Production readiness is **not established**.

## Fresh-sandbox backup/restore follow-up (2026-10-31)

A new isolated restore target, `tun_pipe_shop_fresh_restore_20261031_sandbox`, was confirmed absent before creation and restored from `tun_pipe_shop_fresh_setup_20261031_sandbox` on MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`. MySQL 8.0.31 dump/restore completed successfully. All 35 table row counts, 15 migration checksums, 35 tables, one view, 88 foreign keys, 51 primary/unique indexes, quantity column types, and database collation matched. The inventory overview view definition matched after normalizing the database-specific qualifiers. The temporary backup file was removed; the restored database remains available for review.

With the app explicitly pointed to the restore target, health, profile, products, inventory, and Sales Returns report GETs returned 200. Authenticated reads used a short-lived local JWT for the restored Owner; password login was not tested. No writes occurred during API smoke checks. `tun_pipe_shop` and `tun_pipe_shop_test` were not targets.

Fresh-sandbox Backup/Restore is **Completed for restore, comparison, and API reconnection smoke checks**. Automated HTTP suites remain **Blocked / not run** because their test setup hard-codes `tun_pipe_shop_test` and truncates its tables. Do not run those suites against the protected database; they need an isolated MySQL server or a safely configurable disposable target. Browser E2E remains skipped; Refund is unsupported / not verified; production readiness remains not established.
