# Empty Database Migration Validation

**Run date:** 2026-10-31 (local time, Asia/Rangoon)  
**Current result (2026-10-31):** Migrations 0001 through 0015, current-version recovery restore, authenticated API checks, recovery-copy transactions, and a fresh sandbox installation with selected API workflows have been validated on disposable sandboxes. Fresh sandbox sales, payments, outstanding balance, receipt allocation, and inventory ledger totals reconciled. The dashboard incorrectly counted a completed material issue as open; see the latest fresh-install follow-up. Browser E2E is skipped per user decision, refund remains unsupported/unverified, and production readiness is not established.

## 1. Disposable database identity

**Passed â€” isolation verified before creation.**

| Property | Verified value |
|---|---|
| MySQL host and port | `localhost:3306` |
| MySQL server hostname | `DESKTOP-RGRPVGO` |
| Server UUID | `35bf266b-6009-11ed-84bc-005056c00001` |
| MySQL version | `8.0.31` |
| Disposable database | `tun_pipe_shop_migration_validation_20261031_sandbox` |
| Follow-up migration database | `tun_pipe_shop_migration_validation_20261031_portable_sandbox` |
| Database selected during preflight | None (`DATABASE()` was `NULL`) |
| Name collision check | No schema with the target name existed |
| Existing databases excluded | `tun_pipe_shop`, `tun_pipe_shop_test` |

The connection credentials came from `server/.env`, but the preflight connection did not select the configured `tun_pipe_shop` database. The target name was checked against both prohibited names and for prior existence before it was created. The newly created schema was then selected explicitly and verified to contain zero objects before migration.

## 2. Migration-by-migration results

The canonical directory contains 13 numbered SQL migrations. The first attempt used the initial sandbox below. After diagnosing and fixing its view fingerprint comparison, the same supported runner was invoked against the second, newly created empty sandbox. No migration was manually marked as applied and no safety guard was disabled or bypassed.

### Initial attempt: `tun_pipe_shop_migration_validation_20261031_sandbox`

| Version | Migration | Result |
|---|---|---|
| 0001 | `0001_application_baseline.sql` | **Failed validation.** SQL created the baseline tables and view, but the runner rejected the view fingerprint after DDL completed. No history row was written. |
| 0002 | `0002_forecast_table.sql` | **Not Run** â€” runner stopped at 0001. |
| 0003 | `0003_forecast_units_and_material_issue_ledger.sql` | **Not Run** |
| 0004 | `0004_remove_legacy_material_issue_unit.sql` | **Not Run** |
| 0005 | `0005_material_issue_pending_balance.sql` | **Not Run** |
| 0006 | `0006_goods_receipt_idempotency.sql` | **Not Run** |
| 0007 | `0007_delivery_line_tracking.sql` | **Not Run** |
| 0008 | `0008_delivery_packaging_details.sql` | **Not Run** |
| 0009 | `0009_product_inventory_tracking.sql` | **Not Run** |
| 0010 | `0010_material_issue_consumption.sql` | **Not Run** |
| 0011 | `0011_goods_receipt_batches.sql` | **Not Run** |
| 0012 | `0012_goods_receipt_cargo_tracking.sql` | **Not Run** |
| 0013 | `0013_goods_receipt_status_history.sql` | **Not Run** |

**Verified failure:** `Fresh baseline application completed but the resulting schema does not match its recorded fingerprint.` The 26 application table definitions match the manifest. MySQL stores the view definition with the selected database name; the manifest was generated for `tun_pipe_shop_test`. Replacing the sandbox name in the observed view definition with that manifest database name makes the hash match. This is a database-name-dependent fingerprint check, not evidence that the table DDL is wrong.

The runner created `schema_migrations` before applying 0001. Its row count is zero because the runner only records a migration after its post-application verification succeeds. MySQL DDL is not rolled back as a unit here: the sandbox currently contains the 26 baseline application tables, `schema_migrations`, and `v_inventory_overview`. Do not simply rerun the runner against this partial schema; fix and review the fingerprint/recovery behavior, then rehearse on a newly verified empty sandbox.

### Follow-up after fingerprint correction: `tun_pipe_shop_migration_validation_20261031_portable_sandbox`

**Passed:** the canonical runner applied migrations 0001â€“0013 in chronological order. Every migration history row contains the matching migration name, SHA-256 checksum, and `executionMode='applied'`. This confirms the schema migration chain succeeds from empty on the verified MySQL 8.0.31 server after the runner correction.

## 3. Schema validation results

The first table describes the **partial 0001 result in the initial sandbox**. The second describes the complete follow-up migration sandbox.

| Check | Result |
|---|---|
| Baseline application tables | **Passed:** 26 present; all 26 table fingerprints match the 0001 manifest. |
| Baseline view (initial attempt) | **Failed before correction:** view fingerprint differed when the selected database name differed from the manifest database name. |
| Migration history | **Failed/incomplete:** `schema_migrations` exists but contains 0 rows. |
| Foreign keys | **Passed for baseline only:** 59 constraints; 0 references to missing columns. |
| Baseline indexes | **Observed:** 39 unique index definitions; these do not validate indexes introduced by later migrations. |
| Goods Receipt idempotency (initial attempt) | **Absent** because the first runner stopped at 0001. |
| Delivery line and idempotency tables (initial attempt) | **Absent** because 0007 and 0008 were not run there. |
| Goods Receipt batch, cargo, and status-history schema (initial attempt) | **Absent** because 0011â€“0013 were not run there. |

Quantity types observed in the partial baseline:

| Table.column | Observed type | Interpretation |
|---|---|---|
| `inventory.quantity` | `DECIMAL(13,3) UNSIGNED` | Fractional stock balance is represented in this baseline. |
| `inventory_movement.quantityDelta` | `DECIMAL(13,3)` | Fractional signed movement is represented. |
| `inventory_movement.quantityAfter` | `DECIMAL(13,3) UNSIGNED` | Fractional resulting balance is represented. |
| `sale_item.quantity` | `DECIMAL(13,3)` | Fractional sale quantity is represented. |
| `goods_receipt.quantity` | `INT` | Whole-number receipt quantity in the baseline. |
| `receipt_allocation.quantity` | `INT UNSIGNED` | Whole-number allocation quantity in the baseline. |

Goods Receipt quantities therefore do not have the same precision as inventory and sales quantities. Whether this is an intentional whole-unit receiving rule must be confirmed against business requirements; the migration run did not validate the later receiving workflow.

### Complete follow-up schema

- **Passed:** all 34 expected application tables and `v_inventory_overview` exist; no missing or extra application tables were found. Schema defaults are `utf8mb4` / `utf8mb4_0900_ai_ci`.
- **Passed:** `schema_migrations` contains exactly 13 records. Each recorded filename/version and SHA-256 matches the current migration file.
- **Passed:** 138 foreign-key constraints were present; all referenced columns exist. There are 51 unique index definitions, including `goods_receipt_idempotency` primary key `(userId, idempotencyKey)`.
- **Passed:** Goods Receipt idempotency duplicate-key behavior was exercised inside a transaction on this sandbox. The second identical key was rejected with a duplicate-key error; the transaction was rolled back and the user/idempotency row counts returned to zero.
- **Observed:** final quantity types include `inventory.quantity DECIMAL(13,3) UNSIGNED`, movement delta `DECIMAL(13,3)`, movement after `DECIMAL(13,3) UNSIGNED`, and sale quantity `DECIMAL(13,3)`. Goods Receipt and receipt-allocation quantities remain integer types; `expectedQuantity` is `INT UNSIGNED`.

## 4. Migration dependency and compatibility assessment

**Verified from migration files:** chronological numbering gives the intended execution order. 0001 creates the baseline entities and relationships; 0002â€“0005 add forecast/material-issue schema; 0006 adds Goods Receipt request idempotency; 0007â€“0008 add delivery line and packaging details; 0009 adds product inventory tracking/conversion policy; 0010 adds material consumption tracking; 0011 adds receipt batches and nullable legacy receipt linkage; 0012 adds cargo/transport/partial-receiving fields; and 0013 adds receipt status history.

**Verified:** after correcting view comparison, migrations 0001â€“0013 ran successfully in sequence on the follow-up empty sandbox. Final schema metadata, migration checksums, foreign-key reference targets, key quantity types, and Goods Receipt idempotency uniqueness were checked. This is database migration validation only, not application workflow validation.

The initial failure was corrected in `server/src/scripts/migrateDatabase.js`: the runner now normalizes only the current database qualifier to the manifest database name when comparing view definitions. A view that unexpectedly refers to the manifest database as a separate schema is rejected. The runnerâ€™s host, target, trusted-server, and migration checksum guards remain in place. A regression test covers schema-name normalization and rejects a non-current manifest-schema reference.

## 5. Seed script compatibility

**Verified â€” historical seed is unsafe and was not run.** `server/src/scripts/seed_18months.mjs` defaults to `DB_NAME=tun_pipe_shop`, disables foreign-key checks, and deletes transaction rows before beginning its transaction. A later failure would not roll those deletes back. It inserts synthetic history directly rather than using current Goods Receiving and sales workflows. Its Goods Receipt insert uses legacy `purchaseUnit`/`purchaseWeight` fields and omits the canonical required `productUnitId`; it also generates fractional quantities despite integer Goods Receipt storage. It assumes fixed product, unit, warehouse, supplier, and user IDs already exist. Do not use it to initialize a clean database.

`seedOwner.js` can create an Owner if credentials are supplied and no same-name account exists, but it uses the application database configuration. The current `server/.env` and checked-in `.env.example` select `tun_pipe_shop` by default, and `db.js` falls back to that same name. The owner seed has no explicit disposable-target guard. It was not run.

## 6. Application integration checks

**Migration runner unit tests: Passed (21/21).** This includes the database-name normalization regression check and existing migration guard/source checks.

**Application integration: Partially Passed; one workflow failed.** The actual `server/src/server.js` process was started with `DB_NAME` explicitly set to the fully migrated sandbox, and requests used its real HTTP API and MySQL database. The migration runner was not rerun, and no API responses were mocked.

| Area | Result and evidence |
|---|---|
| Authentication and authorization | **Passed:** Owner login/profile returned 200; unauthenticated products returned 401; Staff registration/login succeeded; Staff access to Owner-only Goods Receiving returned 403. |
| Product/warehouse/supplier management | **Passed:** category, product, product unit, tracked inventory policy, two warehouses, and supplier were created through APIs; product, warehouse, and supplier reads returned 200. |
| Customer management | **Failed in create path:** `POST /api/customers` returned 500, `ER_BAD_FIELD_ERROR: Unknown column 'updatedBy' in 'field list'`. Canonical `customer` schema has no `updatedBy`, while `customerController.js` inserts it. Customer listing returned 200. For dependent workflow checks only, two customers were inserted directly into this empty disposable sandbox using columns present in the migration schema. |
| Goods Receiving and inventory allocation | **Passed:** create and idempotent replay; transit, partial receipt of 5, then receipt confirmation at 10; allocated 3 and 7 units to two warehouses. SQL checks found full receipt quantity 10, allocations 10, and two purchase movements totalling 10. No inventory was added before allocation. |
| Direct delivery from receiving | **Unsupported:** API returned 409 `DIRECT_DELIVERY_NOT_INTEGRATED` and reported no allocation saved. The requirement to link this quantity to an existing order or create a sale/delivery at receiving time is not implemented. |
| Retail sale | **Passed:** sale of 2 units returned 201 and reduced stock by exactly 2. |
| Wholesale order and payments | **Passed:** a Wholesale sale for 3 units remained pending fulfilment and did not deduct stock at creation. Voucher payment of 20 and an additional payment of 10 were recorded once each. Sales report showed total sales 115; payment report showed 2 payments totalling 30; outstanding-balance report showed 45 remaining on the 75 wholesale sale. |
| Fulfilment and delivery | **Passed:** fulfilment deducted 3 units; delivery of 3 units was created and marked Delivered. Delivery report returned the matching delivery record. |
| Temporary material issue and return | **Passed:** one unit was issued, then returned; the issue ended as `Returned` with zero outstanding quantity. Movement history contained the issue adjustment and return. |
| External procurement | **Passed:** customer-order procurement was created and transitioned to Approved; report returned it. |
| Inventory, sales, and operational reports | **Passed for the fixture:** Goods Receiving report showed quantity 10; warehouse stock showed 2 and 3 remaining in the two warehouses; stock ledger summed to current stock (5); sales, payment, delivery, issue, procurement, and movement report endpoints returned 200 with matching fixture values. |
| Dashboard | **Passed for the fixture:** aggregate and summary returned 200 and showed quantity 5, sales 115, payments 30, outstanding 45, one goods receipt, and one completed delivery. |

The initial integration sequence produced 13 passing checks and the customer-create failure. The continuation produced 47 passing endpoint checks after direct insertion of the two customer fixtures. These results validate only the exercised paths and disposable fixture, not every application rule.

**Not Tested:** browser E2E, sales returns, backup/restore, and broader authorization coverage beyond the Owner/Staff checks above.

## 7. Errors and required corrections

1. Keep the first failed sandbox for diagnosis until its records are no longer needed; do not point the app at it or rerun migrations there. No schema or data changes were made to it after the 0001 failure.
2. Review the integer Goods Receipt/allocation versus fractional inventory/movement/sales quantity design with the business owner. Do not infer rounding behavior.
3. Replace or quarantine `seed_18months.mjs`; do not run it for initialization. Add explicit database-target safeguards to any future bootstrap seed and remove production-like defaults from runtime configuration.
4. In a later, separately scoped stage, configure minimal approved master data on a disposable/staging database and exercise real backend integrations, verifying database effects and reports.
5. Correct the Goods Receiving controller/schema mismatch for `customer.updatedBy` (or make the controller conform to the canonical schema), then retest customer create, update, and detail routes on a fresh disposable install.
6. Direct customer delivery during Goods Receiving remains unavailable. Implement a reviewed link to existing wholesale orders or the supported sale/delivery workflow before treating that business requirement as covered.

## 8. Cleanup status

The initial disposable database was **retained** for inspection after the fingerprint mismatch. It contains baseline DDL only and no migration history rows. The follow-up migration sandbox and customer API sandbox were retained with disposable integration fixtures and migration history. The separate backup/restore sandbox was retained with the restored copy and subsequent browser E2E test records. The idempotency constraint fixture was fully rolled back and verified absent. No disposable schema was dropped or reset. No existing database was dropped, reset, or migrated.

All temporary Node scripts and the temporary Vite config used for validation were removed. The temporary trusted-target profile was restored byte-for-byte to the prior `server/src/scripts/trustedTargets.json` contents (`{}`).

## 9. Recommendation for next deployment stage

**Deployment remains pending.** Migrations 0001 through 0014 and customer-dependent backend APIs passed in disposable sandboxes. A logical backup/restore passed for a disposable database. Browser UI validation was partial: customer create/edit/search and role-based route checks passed, while Goods Receiving, sales, payment, delivery, and report transaction submissions were not tested through the browser. Direct customer delivery remains unsupported and requires a business scope decision. Full browser transaction coverage, production-like staging validation, and production recovery validation remain outstanding.

## 10. Files and data access record

**Inspected:**

- `docs/audits/clean_database_migration_readiness.md`
- `database/migrations/0001_application_baseline.sql`
- `database/migrations/0001_application_baseline.schema.json`
- `database/migrations/0002_forecast_table.sql` through `0013_goods_receipt_status_history.sql` (migration inventory; 0011â€“0013 also read in detail)
- `database/MIGRATIONS.md`
- `server/src/scripts/migrateDatabase.js`
- `server/src/scripts/migrateDatabase.test.js`
- `server/src/scripts/migrationTarget.js`
- `server/src/scripts/verifyTrustedTarget.js`
- `server/src/scripts/trustedTargets.json`
- `server/src/scripts/seed_18months.mjs`
- `server/src/scripts/seedOwner.js`
- `server/src/scripts/setupTestDb.js`
- `server/src/config/db.js`
- `server/package.json`
- `server/.env.example` and the non-secret target/host settings in `server/.env`
- `server/src/server.js`, `server/src/app.js`, and the authentication, customer, product, product-unit, warehouse, supplier, Goods Receiving, sales, fulfilment, payment, delivery, material-issue, external-procurement, report, and dashboard routes/controllers

**Database facts queried:** local MySQL server identity and database-less preflight; target-name absence; target emptiness before migration; and schema metadata, migration history/checksums, constraints, indexes, quantity types, and application workflow effects in the sandbox. Application fixtures and transactions were written only to the disposable sandbox. The schema-only duplicate idempotency test was rolled back and verified to leave no rows.

**Safety confirmation:** no write connection selected `tun_pipe_shop` or `tun_pipe_shop_test`; no repository backup dump or seed script was executed. The only SQL dump executed was freshly generated from the disposable customer API sandbox and restored into the separate disposable backup/restore sandbox. Migrations and all application writes remained confined to disposable schemas. Neither existing database was modified.

## Follow-up: Customer schema fix and regression (2026-10-31)

**Migration 0014:** Controller and canonical-schema review showed `customer.updatedBy` is used by customer create, update, status, and detail operations. Canonical `customer` was missing the field, while Product and Supplier already use nullable last-editor attribution. A forward-only additive migration, `database/migrations/0014_customer_updated_by.sql`, adds nullable `INT UNSIGNED updatedBy` and a foreign key to `user(userId)`. It does not backfill old rows; historical editors cannot be inferred. Migrations 0001–0013 were left unchanged. Existing customers will retain `NULL` until edited through the application.

**Unit/lint checks: Passed.** `node --test src/scripts/migrateDatabase.test.js src/controllers/customerController.test.js` completed with 24 passing tests and 0 failures. ESLint passed for the migration runner/test and customer controller/test files.

**Fresh sandbox migration: Passed.** The canonical guarded migration runner applied 0001–0014 to the new disposable schema `tun_pipe_shop_customer_api_20261031_sandbox` on MySQL server UUID `35bf266b-6009-11ed-84bc-005056c00001`. Read-only verification found 14 migration records, `customer.updatedBy INT UNSIGNED NULL`, and FK `fk_customer_updated_by` references `user(userId)`. Temporary trusted-target configuration was restored to its prior `{}` contents. No application writes were sent to either existing database.

**Real backend/API regression: Passed on the disposable sandbox.** The backend process used an explicit `DB_NAME` for the sandbox and an integration-only JWT secret. Owner login, customer create, detail, update, and search/list returned expected results; create/update attribution matched the Owner user ID. A customer-linked wholesale sale of 100 was created with an initial payment of 20, followed by a 10 payment. The customer outstanding API and corresponding reports showed 70 outstanding; the sales report showed 100 and the completed customer-payment report showed 30. SQL verification found exactly one sale, payment allocations totaling 30, and no stock movement for the unfulfilled wholesale order. Test fixtures remain only in this disposable database.

**Status at the customer-API follow-up milestone:** browser E2E, backup/restore, staff role browser permissions, and direct customer delivery had not yet been tested. The subsequent browser and backup/restore results are recorded below. The existing Goods Receiving direct-delivery path remains explicitly unsupported (`DIRECT_DELIVERY_NOT_INTEGRATED`); that follow-up did not change this workflow.

**Safety:** `tun_pipe_shop` and `tun_pipe_shop_test` were not selected for write operations and were not modified. The disposable customer API sandbox is retained; it was not dropped or reset.

## Follow-up: Browser UI and backup/restore validation (2026-10-31)

### Backup and restore

**Passed on disposable databases only.** A logical backup was created from `tun_pipe_shop_customer_api_20261031_sandbox` with MySQL 8 `mysqldump` and restored into a newly created, initially empty `tun_pipe_shop_backup_restore_20261031_sandbox`. Both database names were checked to exclude `tun_pipe_shop` and `tun_pipe_shop_test`; the local MySQL server UUID remained `35bf266b-6009-11ed-84bc-005056c00001`. The generated dump had no `USE` or `CREATE DATABASE` directives before restore.

After restore, comparison found 35 base tables and 1 view in each database, matching row counts for every base table, 14 migration records with matching version/checksum values, 88 foreign keys, and 51 primary/unique constraints in each. The restored copy was then used for browser testing. The generated test-only dump is retained temporarily at `%TEMP%\tun_pipe_shop_customer_api_backup_restore_20261031.sql` (138,786 bytes). This validates this logical backup/restore path for the disposable snapshot; it is not a production backup or recovery drill. A later read-only recount confirmed 35 base tables + 1 view; this corrects the earlier table-count typo in this report.

### Browser E2E coverage

**Partially passed using real Chromium (Playwright), frontend at `http://127.0.0.1:5175`, and a real backend on port 5001 connected explicitly to the restored disposable database.** The Computer Use browser host was unavailable, so the local Playwright Chromium browser was used. No mocked API responses were used.

- Owner login and dashboard loaded.
- Customer create, edit, and search were submitted through the UI and succeeded.
- Owner Sales, Wholesale Orders, Payments, Deliveries, Goods Receiving, and Reports pages loaded.
- Staff login, customer access, and Material Issues page loaded.
- Staff access to owner-only Reports and Goods Receiving routes redirected to the dashboard.
- No browser page errors or API 5xx responses were observed during the page checks.

**Not tested in the browser:** submitting Goods Receiving, sales, payment, delivery, or report workflows end to end; retail checkout; sales returns; and additional staff permission cases. The pages loaded, but that does not establish that those business transactions work through the UI. Backend API checks for customer-linked wholesale sale, payments, and reports passed earlier on the isolated customer API sandbox, not in this browser run.

### Remaining scope and readiness

`DIRECT_DELIVERY_NOT_INTEGRATED` remains a known unsupported Goods Receiving behavior. Whether direct customer delivery should be added to the business scope still requires an owner decision. No browser direct-delivery flow was attempted. Full browser transaction coverage, production-like staging validation, and a production backup restore drill remain outstanding. **Production readiness is not established.**

The browser frontend/backend processes started for this run were stopped afterward. The restored disposable database and test fixtures were retained; neither existing database was modified.

## Follow-up: Isolated browser transaction validation (2026-10-31)

### Environment and method

**Passed for isolation.** The application UI was opened in real headless Chromium via Playwright at `http://127.0.0.1:5176`; the Vite proxy sent `/api` traffic to the actual Express backend at `127.0.0.1:5002`. The backend process was configured explicitly for the newly created disposable schema `tun_pipe_shop_browser_txn_20261031_sandbox` (MySQL server UUID `35bf266b-6009-11ed-84bc-005056c00001`). The sandbox was cloned from the retained 0014 backup/restore sandbox and already had migration history through 0014. Migrations were not rerun. Existing rows from that source snapshot remained in place; the new checks used distinguishable IDs 1/3/4 and cargo reference `TXN-E2E-GR-01`. All database inspections below were read-only. The earlier `tun_pipe_shop` and `tun_pipe_shop_test` schemas were not used for writes.

This was a real UI + backend + MySQL run; API responses were not mocked. Browser screenshots are retained under `docs/audits/evidence/browser_txn_20261031/`. CUA native browser control was unavailable; Chromium was controlled locally by Playwright.

### Required workflow results

| Workflow | Result | Executed steps and verified outcome |
|---|---|---|
| Goods Receiving, partial receipt, warehouse allocation | **Passed** | UI created GR batch 1 / receipt 1, expected 10; confirmed 4 first, then received and allocated the remaining 6. Read-only DB query found batch `Received`, receipt quantity 10, allocations totaling 10 (4 + 6), and two receipt allocation rows. Inventory rose to 10 with +4 and +6 movements. |
| Retail sale and payment | **Failed (payment portion)** | UI created Retail sale 3 for MMK 200. DB shows one completed sale and exactly one `Sale #3` movement of -2; inventory progression reached 8 after retail. The current retail UI has no payment entry during checkout, and the saved sale has `paymentAtVoucher=0`, no payment allocation, and balanceAfter 200. Thus sale/stock passed but the requested sale-plus-payment workflow did not. No payment was invented or inserted. |
| Wholesale order, partial payment, fulfilment, delivery | **Passed with test-data caveat** | UI created WS-4 (sale 4), 2 units at total MMK 160, with initial payment MMK 50 and balance MMK 110. Fulfilment allocated 2 from warehouse 1 and produced one -2 movement. UI then created one delivery for quantity 2 with status Pending. Sale detail UI recorded another MMK 30 payment; payment allocation and sale query confirmed paid MMK 80 and balance MMK 80 at that point. A repeated browser payment attempt also created a separate MMK 30 completed payment (payment 7, reference `Sale WS-4`); no cancellation route is available in the current Payments API, so it is retained and flagged. Final DB state is 3 allocated payment rows totaling MMK 110 and outstanding MMK 50. The extra row is an operator/test-attempt side effect in this disposable run; this does not establish that one submission is duplicated by the application. |
| Temporary Material Issue, additional collection, return, balance, close | **Passed** | UI created issue 1 for customer 4 with 3 Piece, confirmed it, collected 1 additional Piece, returned 2, then completed it with 2 remaining Pieces consumed. The details view showed Partially Returned and MMK 160 balance before close, then Completed with zero outstanding quantity and MMK 160 financial balance. The ledger has -3 issue, -1 collection, +2 return; completion recorded 2 consumed without a further stock movement. Inventory ended at 4 and movement delta sum and last `quantityAfter` both equal 4. |
| Owner and Staff permissions (navigation + direct API) | **Passed** | Owner UI opened Goods Receiving; Owner direct API GET `/api/goods-receipts` and `/api/reports/sales` returned 200. Staff UI attempts to open Goods Receiving and Reports redirected to `/`; direct API GETs to those same routes returned 403, while Staff GET `/api/material-issues` returned 200. No browser page errors or API 5xx responses were observed in these checks. |

The test campaign's final stock reconciliation for inventory 1 is consistent: its seven movements (+4, +6, -2 retail, -2 wholesale fulfilment, -3 material issue, -1 additional collection, +2 return) sum to net +4; current quantity and last movement `quantityAfter` are both 4. Material issue completion is a consumption classification and does not post another stock delta.

### Additional API observation

A submission from the generic Payments page without a sale reference returned HTTP 400 (`A sale is required to record a completed customer payment.`) and created no payment. The sale-detail payment path, which supplies the sale reference, succeeded. Retail checkout does not collect payment or create a payment allocation. These are current UI/workflow limitations observed during the test.

### Evidence references

- Goods Receiving: `docs/audits/evidence/browser_txn_20261031/04-goods-receipt-created.png`, `05-goods-receipt-partial.png`, `06-goods-receipt-fully-received.png`
- Retail sale: `07-retail-sale-confirmation.png`, `08-retail-sale-completed.png`
- Wholesale and delivery: `09-wholesale-order-review.png`, `10-wholesale-order-created.png`, `11-wholesale-fulfilment-page.png`, `12-wholesale-fulfilled.png`, `13-wholesale-delivery-created.png`, `20-wholesale-partial-payment.png`
- Material issue: `14-material-issue-created.png`, `15-material-issue-confirmed.png`, `16-material-issue-returned.png`, `17-material-issue-closed.png`
- Authorization: `18-owner-permissions.png`, `19-staff-permissions.png`

### Remaining workflow status

- Goods Receiving normal warehouse receipt: **Passed**. Direct Customer Delivery remained unsupported and was not attempted, per scope.
- Retail sale with payment: **Failed** as an end-to-end requirement; retail sale and stock deduction themselves passed.
- Wholesale order/payment/fulfilment/delivery: **Passed**, with the extra test payment recorded above; delivery was created in Pending status, not marked Delivered.
- Temporary Material Issue lifecycle: **Passed**.
- Owner/Staff restrictions: **Passed** for the tested routes and operations only.
- Browser return/refund flow, delivery completion/status progression, untested permission routes, and cross-module comprehensive report totals: **Not Tested**.
- Backup restore was not repeated in this run; prior disposable backup/restore result remains in the earlier section.

The disposable schema and test fixtures were retained and not reset. No schema change, migration, seed execution, or application source change was made. A test Staff login fixture was inserted directly into this disposable schema before browser permission checks; business transactions themselves were created only through the UI. Temporary local backend/frontend processes and the temporary Vite proxy config were stopped/removed after evidence collection. The extra test payment remains in the disposable schema for traceability. **Production readiness remains unestablished.**



## Follow-up: Retail checkout payment integration (2026-10-31)

### Change made

**Implemented on the application code and disposable sandbox.** Retail checkout now requires a full payment for a completed Retail sale. The UI captures payment method and an optional reference and sends payment information with the sale in one `/api/sales` request. The backend validates that the payment equals the authoritative final sale total, then writes the sale, sale items, payment, payment allocation, and stock movements within the existing checkout transaction. A rejected payment write rolls the entire checkout back; retrying the same checkout reuses the existing idempotency key.

Walk-in sales do not have a customer account. New migration `database/migrations/0015_retail_checkout_payment.sql` makes `payment.customerId` nullable while preserving its FK. Retail payment records remain linked to the sale through `payment_allocation`. Payment list/detail and customer-payment report queries now include those records as “Walk-in customer”; customer-account balance calculations continue to use customer-linked payments only. No prior migration was edited.

### Validation results

| Check | Result | Evidence |
|---|---|---|
| Migration 0015 | **Passed** | Canonical guarded migration runner applied it to `tun_pipe_shop_browser_txn_20261031_sandbox`, whose read-only preflight showed local MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`, migration history through 0014, and the expected disposable database name. `tun_pipe_shop` and `tun_pipe_shop_test` were not targets. |
| Payment failure rollback through UI | **Passed** | On the actual browser checkout, a temporary failure trigger in the disposable schema rejected the sale-payment allocation. API returned 500 and the UI kept checkout open with an explanation. Read-only DB verification showed unchanged counts: 4 sales, 7 payments, 7 allocations, 7 inventory movements, and inventory quantity 4; no checkout idempotency row was committed for the rejected attempt. The trigger was dropped immediately afterward. |
| Retry after payment failure | **Passed** | Retrying the same open UI checkout after dropping the temporary trigger succeeded. The first successful test transaction was sale 7/payment 10; payment was MMK 100 Cash, sale total and payment allocation were both MMK 100, balanceAfter was 0, and exactly one -1 stock movement was recorded. |
| Successful retail checkout in Chromium | **Passed** | A second UI transaction was sale 8/payment 11 for MMK 100, with Bank Transfer and reference `TXN-E2E-RETAIL-PAY-02`. The saved sale had `paymentAtVoucher=100`, `balanceAfter=0`; payment had `customerId=NULL`, status Completed; one allocation linked payment 11 to sale 8; inventory movement was -1. |
| Idempotent retry | **Passed** | Replaying the exact sale 8 request and idempotency key returned HTTP 201 with `Idempotency-Replayed: true`, the same sale 8 and payment 11 IDs. No extra sale, payment, allocation, or stock movement was created by the replay. |
| Payment reads and report | **Passed** | Real backend GET `/api/payments`, `/api/payments/11`, and `/api/reports/customer-payments` returned 200. Payment 11 was visible as “Walk-in customer”; report total reflected the payment. |
| Unit tests and lint/build | **Passed** | `node --test src/validation.test.js`: 78/78 passed. Server ESLint passed on changed controller/test files; client `npm run lint` and `npm run build` passed. |
| Full database HTTP test suite | **Not run** | `fulfilment.http.test.js` is updated with retail payment and rollback coverage, but its configured integration database is `tun_pipe_shop_test`, which this task forbids writing to. Equivalent key behavior was exercised against the disposable sandbox through real Chromium and actual APIs. |

Failure-state semantics are now clear: checkout does not produce a committed sale with missing payment. If the server rejects the payment write, sale, payment, allocation, and stock changes roll back together. If the server commits but the browser loses the response, the same idempotency key retrieves the committed checkout rather than creating another transaction. The visible UI instructs the cashier to keep the checkout open and retry it.

New browser evidence is stored in `docs/audits/evidence/browser_txn_20261031/21-retail-payment-confirmation.png`, `22-retail-payment-rollback.png`, `25-retail-payment-confirmation.png`, and `26-retail-payment-completed.png`. Payment API/report evidence is `24-retail-payment-records.png`.

The old WS-4 test data, including its extra MMK 30 test-side payment and MMK 50 final outstanding balance, was left unchanged. Retail test records were added separately in the same isolated disposable sandbox; neither existing database was modified. The sandbox and its new migration record were retained. Temporary migration trust configuration was restored byte-for-byte, the injected trigger was removed, and browser/backend processes and temporary Vite configuration were stopped/removed.

### Current readiness

Retail checkout sale/payment consistency is now validated in a disposable sandbox, including failure rollback and idempotent retry. Other earlier gaps remain: delivery completion, returns/refunds, comprehensive report totals, and a backup restore in this latest run have not been tested. Production-like staging validation and production recovery validation are still outstanding. **Production readiness remains unestablished.**

## Follow-up: Partial and completed delivery validation (2026-10-31)

**Passed on the disposable sandbox through Chromium and the real API.** The backend was explicitly configured for `tun_pipe_shop_browser_txn_20261031_sandbox` on local MySQL server UUID `35bf266b-6009-11ed-84bc-005056c00001`, migration history 0015. Existing WS-4 and its delivery/payment data were left unchanged.

The UI created a separate completed Retail sale 9 for two Piece (MMK 200, fully paid), then created two separate delivery records for one Piece each. Each delivery was transitioned through `Pending` → `In Transit` → `Delivered` in the UI. After the first delivery, the actual API `/api/deliveries/sales/9/lines` returned `Partially Delivered` with ordered 2, delivered 1, reserved 1, remaining 1. After the second, it returned `Delivered` with ordered 2, delivered 2, reserved 2, remaining 0.

Read-only MySQL verification found exactly two `delivery_item` records (1 Piece each), both in Delivered status, under sale 9. The sale remains Completed. Retail sale 9 has one payment of MMK 200 and one sale stock movement of -2. Delivery status changes created no inventory movements and did not deduct stock again. The UI/API calls returned no 4xx/5xx responses.

Screenshots: `docs/audits/evidence/browser_txn_20261031/27-delivery-test-sale.png`, `28-partial-delivery-created.png`, `29-partial-delivery-completed.png`, `31-final-delivery-created.png`, `32-final-delivery-completed.png`.

The sandbox retains this test sale and delivery history. No migration or source changes were made in this follow-up. Temporary frontend/backend processes were stopped and the temporary Vite config was removed. `tun_pipe_shop` and `tun_pipe_shop_test` were not modified. Returns/refunds, comprehensive report totals, and production recovery validation remain outstanding; production readiness remains unestablished.

## Follow-up: Sales return and refund validation (2026-10-31)

### Environment and steps

**Passed for isolation.** The real Chromium UI and backend used `tun_pipe_shop_browser_txn_20261031_sandbox` on MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`; migration history remained at 0015. Read-only preflight found sale 9 (Retail, two Piece, total MMK 200), a completed payment/allocation of MMK 200, inventory 0, and no prior returns. WS-4 was not used or changed.

Using Sale Detail in Chromium, I created a Completed partial return for 1 Piece at the original MMK 100 unit price. The browser showed return total MMK 100 and reported that inventory was restored. The actual backend APIs returned 200 for sale/return/payment reads; no browser page errors or API failures occurred during the supported return flow.

### Verified effects and refund limitation

| Check | Result | Verified state |
|---|---|---|
| Sales return | **Passed** | Return 1 for sale 9, status Completed, quantity 1, return amount MMK 100. |
| Inventory restoration | **Passed** | Exactly one movement `Return from sale #9`, +1, `quantityAfter=1`; inventory changed from 0 to 1. |
| Original payment | **Unchanged** | Payment 12 remains Completed for MMK 200 and its sale allocation remains MMK 200. |
| Refund | **Not supported / Not tested** | The return UI offers no refund method/amount, and the return controller records no payment reversal/refund. Read-only schema inspection found no refund table. No refund was fabricated or entered. |
| Duplicate/over-return attempt | **Not tested** | The supported one-unit return was verified; a second over-return request was not submitted. |

The return feature restores inventory and records a return valuation; it does not issue money back or change the original payment/allocation. Therefore the requested end-to-end return-plus-refund workflow is **not validated**. A business decision is needed on refund methods (cash/bank reversal/store credit) and how each should be represented in payment and reporting records before a refund feature can be considered complete.

Evidence: `docs/audits/evidence/browser_txn_20261031/33-return-before.png`, `34-return-review.png`, `35-return-completed.png`.

No application source, schema, migration, or database data was written directly during this validation; the return business transaction was submitted through the UI. Its test records remain only in the disposable sandbox. Temporary app processes/configuration were stopped/removed. Neither `tun_pipe_shop` nor `tun_pipe_shop_test` was modified. Comprehensive report totals and production recovery validation remain outstanding; production readiness remains unestablished.

## Follow-up: Comprehensive report totals (2026-10-31)

**Passed for the queried report totals on the disposable sandbox.** The real report UI was opened in Chromium and report APIs were called from the actual backend connected explicitly to `tun_pipe_shop_browser_txn_20261031_sandbox` (MySQL server UUID `35bf266b-6009-11ed-84bc-005056c00001`, migrations through 0015). The compared API endpoints returned HTTP 200. Read-only SQL was used for source-record comparisons; no report workflow inserted or changed business data.

| Report / reconciliation | Result | Evidence |
|---|---|---|
| All sales | **Passed** | API summary: 7 sales, MMK 960; raw `sale` rows: 7, MMK 960. |
| Retail sales | **Passed** | API summary: 4 sales, MMK 600; raw Retail rows: 4, MMK 600. |
| Wholesale sales | **Passed** | API summary: 3 sales, MMK 360; raw Wholesale rows: 3, MMK 360. |
| Completed payments | **Passed** | API total: 10 payments / MMK 570; raw completed payment rows and allocations: 10 / MMK 570. |
| Customer outstanding balances | **Passed** | API balances matched customer payment/sale source calculations: customer 1 MMK 70, customer 2 MMK 70, customer 4 (WS-4) MMK 50. The WS-4 value includes the previously documented extra MMK 30 test payment and was not changed. |
| Inventory and warehouse stock | **Passed for the queried product/snapshot** | Product 1 inventory report returned one row, matching the raw inventory row; positive warehouse stock returned one row, matching the raw positive-balance count. Product 1 on-hand quantity was 1. |
| Product 1 stock movement history | **Passed** | API returned 11 movements, matching the 11 raw movement rows. Their net delta was +1, equal to inventory quantity 1; the latest `quantityAfter` also equalled 1. This check covers the sandbox snapshot, not historic production ledger completeness. |
| Sales returns | **Passed for recorded return totals** | Report returned one completed return totaling MMK 100, matching the raw return record. |

**Financial interpretation limitation:** the sales endpoints report gross sale totals (including sale 9 at MMK 200), while returns are presented separately (MMK 100). Payments remain gross at MMK 570, and the original MMK 200 payment for sale 9 is unchanged after the MMK 100 product return. There is no refund workflow/table in the inspected schema. Therefore these checks establish that the queried report totals agree with their current source tables; they do **not** establish net revenue after returns, refunded cash, or a comprehensive financial statement reconciliation. Refunds remain unsupported/unverified, and reports must not be interpreted as net-of-refund totals.

Evidence: Chromium report page `docs/audits/evidence/browser_txn_20261031/36-reports-browser.png`; actual API responses for `/api/reports/sales`, `/retail-sales`, `/wholesale-sales`, `/customer-payments`, `/outstanding-balances`, `/inventory?productId=1`, `/warehouse-stock`, `/stock-movements?limit=100&productId=1`, and `/sales-returns`; read-only source SQL comparison recorded during this run.

The report UI and API were read-only during this follow-up. Temporary backend/frontend processes were stopped and the temporary Vite configuration was removed. No migration was run. `tun_pipe_shop` and `tun_pipe_shop_test` were not used for writes and remain unchanged. Production recovery validation remains outstanding; **production readiness is not established**.

## Follow-up: Recovery reconnection check (2026-10-31)

### Read-only target verification

The existing restored copy `tun_pipe_shop_backup_restore_20261031_sandbox` was selected explicitly. A read-only MySQL preflight returned server UUID `35bf266b-6009-11ed-84bc-005056c00001`, database name `tun_pipe_shop_backup_restore_20261031_sandbox`, and MySQL `8.0.31`. It contained 35 base tables and 1 view, 14 migration rows (0001–0014), and these representative row counts: user 2, product 2, warehouse 0, inventory 0, sale 2, payment 4, payment allocation 4, inventory movement 0. This target is distinct from both protected databases.

### Backend reconnection and authentication

**Database connectivity: Passed.** The actual Express backend was started on port 5009 with `DB_NAME` explicitly set to the restored sandbox. This verifies the application process can establish its configured MySQL connection to that restored database.

**Login and authenticated smoke checks: Blocked.** Two login attempts returned HTTP 401 (`Invalid username or password`): first with the configured seed-owner credentials, then with the documented development sample owner credential. No token was issued, so authenticated product, inventory, sales, payments, reports, and dashboard checks could not be performed. Credentials were not reset or changed. No business rows were written. The subsequent current-version restore investigation below identified that the restored application account is named `sandbox_owner_customer_api`, not the configured `owner`; the test passwords available here also do not match its stored bcrypt hash.

**Version coverage limitation:** this restored copy contains migration history through 0014; it does not contain 0015. Therefore this check does not validate backup/restore of the current 0015 application schema or its Retail Checkout payment field. The prior backup/restore comparison remains valid only for the earlier 0014 snapshot. The current 0015 browser sandbox was not modified or used as a backup source in this follow-up.

### Recovery validation status

| Check | Result | Notes |
|---|---|---|
| Restored database identity and migration history | **Passed (0014 snapshot)** | Read-only verification confirmed explicit disposable database identity and 14 migration rows. |
| Backend database reconnection | **Passed (0014 snapshot)** | Express process started against the restored database. |
| Owner authentication on restored copy | **Blocked** | Available credentials returned 401; no credential reset was attempted. |
| Authenticated application smoke tests | **Not Tested** | Login did not provide a token. |
| Restore and smoke test at current migration 0015 | **Not Tested** | No 0015 backup was created/restored in this follow-up. |
| Production recovery readiness | **Not established** | Requires a current-version disposable backup/restore and valid approved test credentials for read-only authenticated smoke tests. |

The temporary backend process and temporary scripts were stopped/removed. This follow-up used read-only database queries and login attempts only. Neither `tun_pipe_shop` nor `tun_pipe_shop_test` was modified; no migration, data correction, password reset, backup, or restore was performed in this follow-up. Production readiness remains unestablished.

## Follow-up: Current-version (0015) backup and recovery restore (2026-10-31)

### Isolation and backup

**Passed.** Before backup, a database-less MySQL connection verified server UUID `35bf266b-6009-11ed-84bc-005056c00001`, MySQL `8.0.31`, source `tun_pipe_shop_browser_txn_20261031_sandbox`, and absence of target `tun_pipe_shop_recovery_20261031_sandbox`. The target name is a disposable `_sandbox` name and is not `tun_pipe_shop` or `tun_pipe_shop_test`. Source migration history was checked to contain all 15 migrations through `0015_retail_checkout_payment.sql`. The canonical migration runner was not invoked.

A logical dump was generated with MySQL 8 `mysqldump` using a single-transaction snapshot and without `CREATE DATABASE` or `USE` statements. The dump is retained at `%TEMP%\tun_pipe_shop_recovery_20261031_sandbox_67f286.sql` (89,656 bytes; SHA-256 `4053d4ae873a038504659f0f49062d035c70955d8b78237be30ede806f456abe`). It was restored into the newly created empty `tun_pipe_shop_recovery_20261031_sandbox` schema using the MySQL client. The restored database is retained for review; it has not been dropped or reset.

### Restore integrity comparison

**Passed.** Read-only comparison after restore confirmed:

- Same MySQL server UUID and version; `DATABASE()` was the new recovery schema.
- 35 base tables and 1 view in source and restored schema.
- Migration history contains versions 0001–0015 with names and checksums identical to source.
- 88 foreign keys and 51 primary/unique indexes in both schemas.
- All column metadata signatures match, including quantity and payment-related columns.
- Row counts match for every base table (all table-by-table counts were compared).
- `v_inventory_overview` executes in both schemas and returns 2 rows; the restored view references the recovery schema, not the source schema.

No migration was rerun during backup or restore. This validates the tested logical dump/restore procedure for this disposable 0015 snapshot, not production backup media, off-host recovery, or recovery time objectives.

### Authentication and backend reconnection

The actual Express backend was started on port 5010 with `DB_NAME=tun_pipe_shop_recovery_20261031_sandbox` and a temporary integration JWT secret. `/api/health` returned HTTP 200. Read-only inspection found two active accounts: `sandbox_owner_customer_api` (Owner) and `sandbox_staff_e2e` (Staff). The configured seed-owner username/password and the documented sample Owner password did not match the restored Owner account: bcrypt comparisons returned false. Attempts using these available candidate credentials returned HTTP 401; an unauthenticated product request returned the expected HTTP 401. No password reset or database mutation was made.

This narrows the observed 401 to unavailable/mismatched credentials for the restored sandbox user; it does **not** demonstrate a password-hash format or authentication implementation defect. The original sandbox password was not available in the repository/configuration. Because valid Owner credentials were unavailable, authenticated product, inventory, sales, payment, report, and dashboard smoke tests remain **Not Tested**.

### Result classification

| Check | Result | Evidence |
|---|---|---|
| Isolated source and new target verification | **Passed** | Source explicitly 0015 sandbox; target absent and distinct from protected databases before creation. |
| Logical backup generation | **Passed** | Dump file, byte size, SHA-256, and absence of database-selection statements recorded above. |
| Current-version 0015 restore | **Passed** | New isolated recovery schema restored without rerunning migrations. |
| Migration history, schema, keys, and row counts | **Passed** | 15 migration checksums match; 35 tables + 1 view; 88 FKs; 51 unique/primary indexes; columns and each table's row count match. |
| Restored view binding | **Passed** | View query works and resolves against the recovery schema. |
| Backend database reconnection | **Passed** | `/api/health` returned 200 from backend configured for the restored target. |
| Owner authentication | **Blocked** | Active Owner exists, but available credentials do not match; no reset was attempted. |
| Authenticated application smoke tests | **Not Tested** | No valid token was available. |
| Production recovery readiness | **Not established** | Current-version restore passed, but authenticated smoke checks and production-like recovery controls remain unverified. |

### Data safety and cleanup

The only database writes in this follow-up were `CREATE DATABASE` for the verified absent disposable recovery target and restoration of the logical backup into it. Application login and reads did not write business data. The source disposable sandbox was read-only throughout. `tun_pipe_shop` and `tun_pipe_shop_test` were not selected as write targets and remain unchanged. No application files were changed; temporary scripts and the backend process were removed/stopped. The new recovery sandbox and dump are intentionally retained for review. Production readiness remains unestablished.

## Follow-up: Owner authentication evidence review (2026-10-31)

**Read-only source-to-restore comparison: Passed.** The Owner record in `tun_pipe_shop_browser_txn_20261031_sandbox` and `tun_pipe_shop_recovery_20261031_sandbox` has the same user ID, username (`sandbox_owner_customer_api`), role (`Owner`), and active status. The stored password hash is byte-for-byte identical after restore. Both hashes are 60-character bcrypt `$2b$10$` strings. The Staff test account and its role/status/hash format were also preserved. No hash or account row was changed.

**Available credentials do not match the recovered account.** The configured seed-owner username does not identify the restored Owner account. The configured seed-owner password and documented sample password both return false from `bcryptjs.compare` against the recovered Owner hash. Login attempts using those candidates returned 401. In `authController.login`, the 401 response occurs when the username is not found or the bcrypt comparison fails; JWT signing happens only after that check. Therefore the observed 401 does not implicate the JWT secret/configuration and is not evidence of a hash-format incompatibility: `bcryptjs` recognized the `$2b$10$` hash and returned a non-match for the unavailable candidate passwords. The actual test-account password is not present in the repository/configured seed environment, so its correctness cannot be independently verified.

**Account creation authorization at that review point:** permission had not yet been provided, so no account was created and the recovery database remained unchanged. The user later explicitly authorized one temporary Owner account in the recovery sandbox only; it was created, used, and removed as documented in the follow-up below. The following table records the earlier checkpoint, not the latest status.

| Recovery check | Result |
|---|---|
| Database restore at migration 0015 | **Passed** |
| Schema, migration history, and data comparison | **Passed** |
| Owner/Staff auth records preserved exactly | **Passed** |
| Authentication with available test credentials | **Blocked (credential mismatch/unavailable)** |
| JWT configuration as cause of observed 401 | **Ruled out for this response path** |
| Authenticated smoke tests | **Not Tested** |
| Overall end-to-end recovery | **Incomplete / Not Verified** |
| Production readiness | **Not established** |

## Follow-up: Authorized authenticated recovery API smoke tests (2026-10-31)

### Target and temporary account

**Passed for isolation and scope.** Before opening the target-specific connection, a database-less connection verified local MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`. The script required the exact target name `tun_pipe_shop_recovery_20261031_sandbox`, confirmed the current-version source sandbox exists, selected only the recovery database, then verified `DATABASE()` returned the exact authorized target and migration history ended at 0015. No migration was run. `tun_pipe_shop` and `tun_pipe_shop_test` were not selected as application connection targets.

With the user's explicit authorization, one random-credential temporary Owner account (user ID 3; generated `recovery_owner_*` username) was inserted into that recovery database only. The password was held in memory for login and was not printed or recorded. A real Express server was started with `DB_NAME=tun_pipe_shop_recovery_20261031_sandbox`, a temporary integration JWT secret, and port 5011.

### Authenticated API and role checks

**Passed.** `/api/health` and temporary Owner login returned 200. With the issued Owner token, each GET below returned HTTP 200 with a JSON response:

`/api/auth/profile`, `/api/products`, `/api/warehouses`, `/api/inventory`, `/api/sales`, `/api/payments`, `/api/goods-receipts`, `/api/dashboard`, and report endpoints `/api/reports/sales`, `/retail-sales`, `/wholesale-sales`, `/customer-payments`, `/outstanding-balances`, `/inventory?productId=1`, `/warehouse-stock`, `/stock-movements?limit=50&productId=1`, and `/sales-returns`.

**Passed for server-side Staff authorization checks; Staff password login was not tested.** To verify authorization without creating a second account or altering an existing hash, a short-lived JWT was signed with the temporary test secret for the existing active Staff user ID. Its token role claim was deliberately set to `Owner`; middleware loaded the user's persisted Staff role from the database. GET `/api/material-issues` returned 200, while GET `/api/goods-receipts` and `/api/reports/sales` returned 403. This tests role enforcement against the real backend and database; it is not a Staff credential/login test.

These were read-only API smoke checks after login; no new sales, payments, inventory movements, or other business transactions were submitted.

### Cleanup and post-checks

**Passed.** After the API checks, the backend was stopped and a conditional delete targeting only temporary user ID 3, its generated username, Owner role, and Active status affected exactly one row. The verification query confirmed all original user rows and hashes were unchanged, counts for the protected business tables were unchanged, and all 15 migration rows remained unchanged. The temporary account no longer exists. As expected after inserting then deleting ID 3, the `user` table's next auto-increment value is 4; it was not reset because cleanup authorization covered only removal of the temporary account. The restored recovery database and backup remain retained.

### Result

| Check | Result |
|---|---|
| Current-version database recovery (migrations 0001–0015) | **Passed** |
| Temporary Owner login on restored database | **Passed** |
| Owner product/warehouse/inventory/sales/payment/report APIs | **Passed (GET smoke checks)** |
| Owner-only endpoint enforcement against Staff DB role | **Passed (403 checks)** |
| Staff permitted Material Issues read | **Passed (200; test token, not Staff login)** |
| Temporary account cleanup | **Passed; exactly one temporary user row removed** |
| Original Owner/Staff rows, business counts, migration history | **Unchanged** |
| Transactional business workflows after recovery | **Not tested in this smoke run** |
| Production recovery readiness | **Not established** |

Only the expressly authorized recovery sandbox was modified: one temporary Owner row was created and then removed. Existing users, application business data, schema, and migration history were not modified by the API checks. Neither protected database was used as a write target. No application source files were changed.

## Follow-up: Recovery-copy transaction workflow validation (2026-10-31)

### Isolation and method

**Passed for target isolation.** Before API transaction calls, a database-less connection verified local MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`; the selected application database was explicitly `tun_pipe_shop_recovery_20261031_sandbox`; migration history remained at 0015. No migration was run. The backend process was the actual Express server connected to this restored recovery database, and API responses were not mocked. Requests used a short-lived, locally signed test JWT mapped to the existing active Owner user ID; the server re-read the persisted Owner role/status. Owner password login was not repeated in this transaction run (the separate authenticated recovery smoke test above did successfully log in a temporary Owner account and then clean it up).

The first orchestration attempt submitted a fulfilment request without the required product and unit identifiers. The request was rejected and left the sale unfulfilled; the exact HTTP response was not retained because that attempt's reporting harness failed while handling the error. Read-only inspection confirmed stock was still 10 and sale 11 remained `Pending` for fulfilment. The corrected request supplied product 1, Piece unit 1, warehouse 1, and quantity 1; it returned 200. No receipt, sale, or payment from the first attempt was replayed or duplicated.

The continuation run then completed all remaining API operations. Its final summary script expected the sales-return response to be nested under a `return` property, while the API correctly returns `{ returnId, totalAmount }`; this caused a local reporting error after the transaction and report assertions had completed. A separate read-only database/API verification immediately afterward confirmed the saved return and every downstream effect. These two harness/reporting issues did not leave unverified stock changes.

### Workflow outcomes

| Workflow | Result | Executed and verified outcome |
|---|---|---|
| Goods Receiving, partial receipt, allocation | **Passed** | Created receipt/batch 2 for product 1, expected 10 Piece. Confirmed 5, allocated 5 to warehouse 1, confirmed the remaining 5, then allocated the remaining 5. Final receipt quantity 10, allocation sum 10, batch `Received`; inventory rose from 1 to 11 through two +5 movements. Creating the receipt alone did not change stock. |
| Retail sale, payment, stock deduction | **Passed** | Sale 10 completed for 1 Piece / MMK 100. Payment 13 is Completed for MMK 100 with one MMK 100 sale allocation. The sale created one -1 movement and reduced stock from 11 to 10. |
| Wholesale order, partial payments, fulfilment, partial delivery | **Passed** | Sale 11 totals MMK 160 for 2 Piece. Initial payment MMK 20 and subsequent payment MMK 30 total MMK 50; outstanding is MMK 110 for customer 3. Order creation did not deduct inventory. Fulfilled 1 Piece from warehouse 1; sale status is `PartiallyFulfilled` and stock fell from 10 to 9. Delivery 4 for 1 Piece transitioned Pending → In Transit → Delivered. Stock remained 9 after delivery status changes; there was no delivery-specific extra deduction. One Piece remains unfulfilled/undelivered. |
| Temporary material issue, additional collection, return, close/payment | **Passed** | Issue 2 for customer 3 issued 1 Piece, collected 1 more, returned 1 unused Piece, then consumed the remaining 1 on completion. The ledger shows Issue 1, Collection 1, Return 1, Consume 1. Issue status is `Completed`, outstanding quantity is 0, and after an MMK 80 issue payment the financial balance is 0. Stock movements were -1, -1, +1; completion did not deduct a second time. |
| Sales return versus refund | **Return passed; refund unsupported** | Return 2 completed against Retail sale 10 for 1 Piece / MMK 100; one +1 stock movement restored the unit. Original payment 13 and its allocation remain MMK 100. No refund was recorded; schema inspection still finds no refund table. Return value is not treated as a refund or net payment. |

### Report and ledger reconciliation

**Passed for these recovery-copy records.** Report APIs returned HTTP 200 for sales, customer payments, outstanding balances, Goods Receiving, stock movements, sales returns, deliveries, material issues, warehouse stock, and dashboard. API totals matched raw source records:

- Sales: 9 records, MMK 1,220.
- Completed payments: 14 records, MMK 800 (includes the MMK 80 material-issue payment).
- Customer 3 sales outstanding: MMK 110.
- Goods Receiving batch 2: 10 units confirmed; all 10 allocated.
- Sales Return 2: MMK 100; original Retail payment remains MMK 100.
- Product 1 inventory: quantity 9; movement count 19, net delta +9, latest `quantityAfter` 9.
- Warehouse stock, delivery, material-issue, and dashboard GETs returned successfully; delivery 4 and completed issue 2 were present in their corresponding reports.

The sales totals are gross sale totals, and the return is reported separately. No refund flow exists, so these checks do not establish net sales after refunds.

### Data and cleanup status

No new user account was created in this transaction run. The only writes were the explicitly requested test transactions submitted through APIs to the authorized recovery copy. New records include receipt/batch 2, Retail sale 10/payment 13, Wholesale sale 11/payments 14–15, delivery 4, material issue 2 and its payment, and sales return 2. They remain in the disposable recovery database as traceable test evidence. The earlier temporary Owner account remains deleted; original Owner/Staff records and migration history are unchanged. Temporary API processes and scripts were stopped/removed. `tun_pipe_shop` and `tun_pipe_shop_test` were not used as write targets. No application source code was modified.

| Recovery status | Result |
|---|---|
| Current-version restore and schema | **Verified** |
| Authenticated API recovery | **Passed** (separate Owner login smoke run) |
| Recovery-copy transaction API workflows above | **Passed for the listed flows** |
| Return/refund end-to-end | **Incomplete** (return works; refund unsupported) |
| Browser transaction E2E on restored recovery copy | **Not tested in this run** |
| Production-environment recovery | **Not tested** |
| Production readiness | **Not established** |

## Follow-up: Recovery-copy browser E2E attempt (2026-10-31)

### Isolation and outcome

**Blocked before any browser transaction was submitted.** The backend was started with `DB_NAME=tun_pipe_shop_recovery_20261031_sandbox`; a separate read-only MySQL connection confirmed `DATABASE()` was exactly that name, server UUID `35bf266b-6009-11ed-84bc-005056c00001`, and migration history contained 15 rows through `0015_retail_checkout_payment.sql`. The account query showed only the existing active Owner (ID 1) and Staff (ID 2). No account or business data was changed, no migration was run, and no API transaction was submitted.

The browser-control host was unavailable (`cua.getState()` reported that its browser access host was unavailable, and the computer-use native pipe could not connect). A separately launched Chromium instance also did not expose its requested DevTools endpoint, so no page could be observed or operated. The local Vite client briefly started on port 5174; both it and the backend were stopped after the browser control failure. The app's login page requires credentials; no valid Owner/Staff password was available for this run, and no temporary account or token was created to bypass the login screen.

### Workflow classification

| Browser workflow | Result | Evidence / limitation |
|---|---|---|
| Owner login through UI | **Blocked** | Browser control unavailable; no credentials used. Separate prior authenticated API checks remain as recorded above. |
| Staff login through UI | **Blocked** | Browser control unavailable; no Staff credentials used. |
| Retail checkout, payment, and stock | **Not tested** | No UI action or transaction request was submitted in this run. Prior API transaction validation remains separate evidence. |
| Wholesale order, partial payment, fulfilment, and delivery | **Not tested** | No UI action or transaction request was submitted in this run. Prior API transaction validation remains separate evidence. |
| Temporary Material Issue lifecycle | **Not tested** | No UI action or transaction request was submitted in this run. Prior API transaction validation remains separate evidence. |
| Sales Return | **Not tested in browser** | Prior API return validation is recorded above; it is not browser evidence. |
| Refund | **Not supported / not tested** | Prior schema and API review found no refund workflow/table; no refund was attempted. |
| Recovery-copy browser E2E overall | **Blocked / incomplete** | Browser-control infrastructure failure prevented an actual UI run. |

### Result and cleanup

The recovery-copy API transaction results above remain valid only as API-level evidence. This attempted run adds no browser transaction evidence and does not establish browser E2E or production readiness. Both application processes were stopped. No database or application data was changed during this follow-up; `tun_pipe_shop` and `tun_pipe_shop_test` were not used as connection targets.

## Current disposition: Browser E2E skipped (2026-10-31)

Per the user's decision, no further browser-control or transaction attempts are required for project completion. The prior attempt remains recorded as blocked by the unavailable browser-control environment; the current validation disposition is **Skipped — Browser-control environment limitation**, not an application failure. API results below refer only to the separately executed API-level checks above.

| Validation area | Current status |
|---|---|
| API validation | **Passed** |
| Recovery transaction validation | **Passed** (API-level) |
| Report reconciliation | **Passed** (API/database comparison) |
| Browser E2E | **Skipped — Browser-control environment limitation** |
| Refund | **Unsupported / Not verified** |
| Production readiness | **Not established** |

No additional transaction was submitted for this disposition update. Neither `tun_pipe_shop` nor `tun_pipe_shop_test` was accessed or modified.

## Follow-up: Fresh clean sandbox installation and API workflow validation (2026-10-31)

### Isolation and migration

**Passed.** A database-less local MySQL connection confirmed `DATABASE() = NULL`, server UUID `35bf266b-6009-11ed-84bc-005056c00001`, MySQL 8.0.31, and that `tun_pipe_shop_fresh_setup_20261031_sandbox` did not exist. That exact new sandbox was created with `utf8mb4` / `utf8mb4_0900_ai_ci`. The runner trust list was configured for this exact UUID/database pair; no safety guard was bypassed. `tun_pipe_shop` and `tun_pipe_shop_test` were not selected as application targets.

The supported runner applied migrations **0001–0015 in order**, each successfully. Read-only validation found:

- 15 migration-history rows; every stored checksum matched its current migration file.
- 35 base tables and one view.
- 88 foreign keys, with no references to missing tables.
- 51 primary/unique indexes.
- Goods Receipt idempotency, batch, and status-history tables present.
- Inventory and movement quantities use `DECIMAL(13,3)`; Goods Receipt received/expected and allocation quantities remain whole-number `INT`.
- All non-migration tables were empty immediately after migration.

### Controlled master data and API workflows

A disposable Owner and clearly named QA master records were added. The historical/destructive `seed_18months.mjs` was not run. Goods Receiving, master-data creation, sales, payments, fulfilment, delivery, material issues, and related API operations used the real Express server connected to the exact fresh sandbox. No browser UI was used. Owner login through `/api/auth/login` returned 200 during bootstrap; later workflow calls used a short-lived test JWT associated with that same active database Owner. The generated Owner password was not retained as a reusable credential.

| Workflow | Result | Evidence |
|---|---|---|
| Health, Owner login/profile, initial product/warehouse/inventory reads | **Passed** | Health and authenticated API responses were 200; empty reads were successful. |
| Master data bootstrap | **Passed** | Category, supplier, Main Shop warehouse, Wholesale customer, product, Piece unit, tracking policy, and retail/wholesale prices were created through APIs (201/200). |
| Goods Receipt partial receiving and allocation | **Passed** | Receipt expected 4 Piece; confirmed 2 then 4; allocated 4 to the warehouse. Final receipt quantity 4, allocation sum 4, receipt `Allocated`, batch `Received`. |
| Retail sale, payment, stock deduction | **Passed** | One Piece sale for MMK 100 and one full MMK 100 checkout payment. One sale stock movement; balance reduced accordingly. |
| Wholesale order, partial payments, fulfilment, delivery | **Passed** | Sale MMK 90; initial payment MMK 30 and additional payment MMK 20; outstanding MMK 40. Fulfilment deducted stock once; delivery reached `Delivered` without a second stock movement. |
| Temporary Material Issue lifecycle and payment | **Passed** | Issue 1, additional collection 1, return 1, consume 1. Final issue `Completed`, outstanding quantity 0, MMK balance 0 after MMK 90 payment. Ledger types: Issue, Collection, Return, Consume. |
| Sales/payment/outstanding/inventory reports | **Passed with dashboard finding below** | API totals matched SQL: sales 2 / MMK 190; payments 4 / MMK 240; customer outstanding MMK 40; inventory 1 and movement delta +1 across 6 movements. Report GETs returned 200. |
| Dashboard material-issue count | **Failed (classification inconsistency)** | Dashboard showed `openMaterialIssues = 1` for the sole `Completed` issue, while its balance was 0. Source query counts every status except `Returned`, thus includes `Completed`. No code was changed. |
| Staff authorization on this new sandbox | **Not tested** | Only Owner requests were used in this setup validation. |
| Sales Return / Refund | **Not tested** | No return/refund was submitted on the fresh sandbox. Refund remains unsupported/unverified based on prior schema/API review. |
| Fresh sandbox backup/restore | **Not tested** | Prior recovery-copy restore evidence is separate and was not repeated here. |
| Browser E2E | **Skipped — Browser-control environment limitation** | Per the user's explicit decision. This is not an application failure. |

### Data and disposition

The fresh sandbox, its generated Owner, QA master data, and API-created transactions are retained as controlled staging evidence; no reset or cleanup was performed. A transient malformed Authorization header during an initial material-issue payment attempt returned 401 and made no change; the corrected request succeeded with 201. API workflow checks are not browser E2E evidence.

**Current result:** fresh database migration and the listed API transactions are validated on this sandbox. Report reconciliation passed for the queried sales, payments, customer outstanding, receipt, and inventory data, with the documented dashboard open-issue classification defect. Refund, Staff authorization in this fresh database, backup/restore of this fresh database, and browser E2E remain unverified/skipped. **Production readiness is not established.** `tun_pipe_shop` and `tun_pipe_shop_test` were not modified; no historical seed, test reset, or migration was run against either protected database.

## Dashboard Open Material Issue Status Filtering — Fixed and Validated (2026-10-31)

### Change

The dashboard count and balance now use the same active status set as its open-material-issues list: `Pending`, `Issued`, and `Partially Returned`. Completed issues are excluded from the open count. Both `/api/dashboard/summary` and `/api/dashboard` use the shared query helper; the open-issues list uses the same status set. No material-issue records or balances were changed.

### Regression results

| Check | Result |
|---|---|
| Focused unit regression test | **Passed (1/1)** — confirms completed status is excluded and the active status set is explicit. |
| ESLint on dashboard controller and focused test | **Passed** |
| Real API on `tun_pipe_shop_fresh_setup_20261031_sandbox` | **Passed** — `/api/dashboard`, `/api/dashboard/summary`, and `/api/dashboard/open-material-issues` each returned HTTP 200. |
| Database comparison | **Passed** — read-only status query found one `Completed` issue with balance 0 and no active-status issues; both dashboard counts and the open-issue list returned 0. |
| Database writes during regression check | **None** |

The existing fresh sandbox remains unchanged and retained. The earlier dashboard defect finding above describes the pre-fix validation; this follow-up records its correction and regression result. Browser E2E remains skipped as requested. Staff permissions, Sales Return/Refund, and backup/restore of this fresh sandbox remain unverified. Production readiness remains **not established**. Neither `tun_pipe_shop` nor `tun_pipe_shop_test` was used as a target.

## Current project validation baseline

| Area | Current status |
|---|---|
| Dashboard Open Material Issue Status Filtering | **Completed — fixed and validated** |
| Unit regression test | **Passed (1/1)** |
| ESLint | **Passed** |
| Disposable sandbox dashboard APIs | **Passed (HTTP 200)** |
| Completed issue count and open-issue list | **Passed — both 0** |
| Database row changes during dashboard regression check | **None** |
| Staff permission validation | **Outstanding** |
| Sales Return validation | **Outstanding** |
| Fresh-sandbox Backup/Restore validation | **Outstanding** |
| Automated HTTP test suites | **Outstanding** |
| Browser E2E | **Skipped — browser-control limitation** |
| Production readiness | **Not established** |

For subsequent validation, use a disposable sandbox only. Do not use `tun_pipe_shop` or `tun_pipe_shop_test` as write targets.

## Staff permission validation — pricing authorization corrected (2026-10-31)

### Route review and correction

Read-only route review found that pricing management routes required authentication but did not require the Owner role. This conflicted with the project's permission matrix, which treats Pricing Management as Owner-only. `allowRoles("Owner")` is now applied to pricing-rule creation, update, status change, and deletion. Authenticated pricing reads remain available to Staff. No migration or schema change was made.

### Disposable sandbox API regression

The API was run with `DB_NAME` explicitly set to `tun_pipe_shop_fresh_setup_20261031_sandbox`; after connecting, `SELECT DATABASE()` was checked against that exact name before any writes. The test used the real Express app and MySQL database. The initial attempt stopped before requests because the loaded `.env` defaulted to `tun_pipe_shop`; no requests or writes occurred in that attempt. The succeeding run explicitly pinned the approved sandbox. Neither `tun_pipe_shop` nor `tun_pipe_shop_test` was used as a target.

| Check | Result |
|---|---|
| Temporary Staff creation and password login | **Passed** — HTTP 201 / 200 |
| Staff product list and pricing-rule read | **Passed** — HTTP 200 / 200 |
| Staff access to Owner-only Users API | **Denied as expected** — HTTP 403 |
| Staff create pricing rule | **Denied as expected** — HTTP 403 |
| Staff update pricing rule | **Denied as expected** — HTTP 403 |
| Staff change pricing-rule status | **Denied as expected** — HTTP 403 |
| Staff delete pricing rule | **Denied as expected** — HTTP 403 |
| Temporary pricing sentinel and test Staff cleanup | **Passed** — sentinel removed; Staff ID 3 set Inactive |
| Pricing-rule row count | **Passed** — returned to baseline 2 |
| Lint on modified route files | **Passed** — ESLint |

Before the guard correction, direct API checks in the same disposable sandbox had returned successful responses for Staff pricing create/update/status/delete operations. The after-fix checks returned 403 for all four mutation routes. The sentinel pricing row was created by the Owner solely for the update/status/delete denial checks and was removed during cleanup. No stock, sales, payment, or receiving records were involved.

**Current validation baseline:** Staff permission validation is **Completed** for the API routes checked here, including the pricing mutation defect correction. Pricing reads remain available to Staff. This is API evidence, not browser E2E. Sales Return validation, fresh-sandbox Backup/Restore validation, and automated HTTP suites remain **Outstanding**; Browser E2E remains **Skipped — browser-control environment limitation**; production readiness remains **Not established**.

## Sales Return API validation (2026-10-31)

### Target and fixture

Validation used the real Express API and MySQL database. The process explicitly set `DB_NAME=tun_pipe_shop_fresh_setup_20261031_sandbox`, and verified `SELECT DATABASE()` returned that exact name on MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001` before requests. No migration was run. The chosen fixture was completed Retail sale 1 for one Piece at MMK 100; it had no prior returns. Before the request, product 1 inventory at warehouse 1 was 1 Piece, with 6 movements; the sandbox had 2 sales and 4 payments.

### Results

| Check | Result |
|---|---|
| Create completed one-Piece return for sale 1 | **Passed** — `POST /api/sales-returns` returned 201, return ID 1, total MMK 100. |
| Replay same request with same idempotency key | **Passed** — HTTP 201, `Idempotency-Replayed: true`, same return ID 1. |
| Attempt to return another Piece after the full return | **Passed** — rejected with HTTP 400 because the sold quantity had already been returned. |
| Sales Returns report | **Passed** — `GET /api/reports/sales-returns` returned 200 and included return ID 1. |
| Stock movement and inventory | **Passed** — exactly one `Return` movement of +1.000, quantity after 2.000; inventory rose from 1 to 2. |
| Duplicate sale/payment side effects | **Passed** — sales remained 2 and payments remained 4. |

The return record is `Completed`, linked to sale 1, and totals MMK 100. No payment/refund record was created or changed. This validates Sales Return and stock restoration; **Refund remains unsupported / not verified**, and return amount must not be treated as proof that money was refunded. The created return remains in the disposable sandbox as test evidence. No browser E2E was performed.

**Updated validation baseline:** Dashboard fix, Staff API permissions, and Sales Return API validation are **Completed**. Fresh-sandbox Backup/Restore and automated HTTP suites remain **Outstanding**. Browser E2E remains **Skipped** per the user's decision. Refund remains **Unsupported / Not verified**. Production readiness remains **Not established**. The protected databases `tun_pipe_shop` and `tun_pipe_shop_test` were not selected or modified.

## Fresh-sandbox backup/restore validation (2026-10-31)

### Isolation and execution

Source was `tun_pipe_shop_fresh_setup_20261031_sandbox`; restore target was the newly created `tun_pipe_shop_fresh_restore_20261031_sandbox`, on MySQL UUID `35bf266b-6009-11ed-84bc-005056c00001`. A database-less connection confirmed the expected server UUID. The source connection was checked with `SELECT DATABASE()`. The restore target returned `ER_BAD_DB_ERROR` before creation and was not visible in the schema list. The target was then created with the source character set/collation. An early sequencing check attempted to query `schema_migrations` before restoring and stopped; it left the new target empty. A second preflight confirmed the target was empty before the backup was restored. No source rows or schema were changed by these setup checks.

A fresh SQL backup (85,837 bytes) was created with MySQL 8.0.31 `mysqldump` using a single-transaction dump, then restored with the MySQL 8.0.31 client into the empty restore target. The temporary dump file was removed after the restore. No migrations were run. The restored database is retained for review and was not dropped or reset.

### Restore comparisons

| Check | Result |
|---|---|
| Base tables and views | **Passed** — 35 tables and 1 view in source and restore. |
| Foreign keys | **Passed** — 88 in each. |
| Primary/unique indexes | **Passed** — 51 in each. |
| Migration history | **Passed** — all 15 rows through `0015`; names, execution modes, and checksums matched. |
| Table row counts | **Passed** — exact counts matched for all 35 base tables. |
| Inventory and movement quantity types | **Passed** — matched between source and restore. |
| Database character set/collation | **Passed** — `utf8mb4` / `utf8mb4_0900_ai_ci` matched. |
| `v_inventory_overview` | **Passed** — raw definition text contains the respective database-qualified names; after normalizing the source/restore schema names, definitions match. |
| Restore process | **Passed** — MySQL client exited 0. |

### Application reconnection smoke checks

The Express app was started with `DB_NAME` explicitly set to the restore target and the selected database/server UUID were verified. Health, profile, products, inventory, and Sales Returns report APIs all returned HTTP 200. A short-lived local test JWT was signed for the active Owner record so authenticated database-backed reads could be checked. **Password login was not tested** in this restore run. The smoke checks made no database writes. The restored Sales Return ID 1 was present in the report.

**Updated validation baseline:** Fresh-sandbox Backup/Restore is **Completed for database restore, structural/data comparison, and API reconnection smoke checks**. Owner password login and full transaction workflows on the restored copy were not tested. Dashboard fix, Staff API permission, and Sales Return API validation are completed. Automated HTTP suites remain **Blocked / not run** because the configured suites hard-code `tun_pipe_shop_test` and contain destructive `TRUNCATE` setup; that protected database was not used. Browser E2E remains **Skipped**; Refund remains **Unsupported / Not verified**; production readiness remains **Not established**.
