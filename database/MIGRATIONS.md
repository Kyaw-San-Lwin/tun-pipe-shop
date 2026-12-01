# Database schema installation and history

## Canonical fresh install

The reproducible install sequence is the ordered set of zero-padded SQL files in `database/migrations/`. It currently contains a versioned baseline and additive migrations:

1. `0001_application_baseline.sql` creates the current 26 application tables, required indexes and `v_inventory_overview` in foreign-key dependency order. It includes the final product-unit model, wholesale fulfilment, payment allocation, goods-receipt allocation, customer snapshots, fractional quantities, and checkout/payment/return/receipt idempotency structures.
2. `0002`–`0005` add forecasting and material-issue changes.
3. `0006_goods_receipt_idempotency.sql` adds a user-scoped unique key and durable response association for goods receipt creation. Existing receipts are unchanged and remain usable. The table references its receipt with a restrictive foreign key, so an associated receipt cannot be deleted while its retry response is retained; there is no automatic cleanup or rollback that deletes idempotency history.
4. `0007_delivery_line_tracking.sql` widens the legacy delivery aggregate without changing its numeric values, adds line-level shipment records and durable create-request idempotency. Existing delivery rows are not backfilled; rows with positive quantity and no line rows remain explicitly unallocated. See `DELIVERY_LINE_TRACKING_PLAN.md` for behavior and rollback limits.
5. `0008_delivery_packaging_details.sql` adds an optional per-delivery-line packaging description. Delivered quantities remain recorded in the product's sale unit; packaging notes such as “4 bundles of 10” or “1 carton” do not convert or change the stock quantity. Existing delivery lines remain valid with a NULL description. Rollback is not automated because deleting populated descriptions would discard delivery history.
6. `0009_product_inventory_tracking.sql` adds per-product tracking status and a selected inventory unit, plus an explicit product-unit conversion (`inventoryUnitsPerUnit`: inventory units represented by one transaction unit). Historical rows receive a same-unit legacy snapshot only; their quantities are never converted. It also makes reorder thresholds nullable. This migration has no safe automatic rollback once transactions are written with snapshots; recover forward rather than dropping policy and history columns.
7. `0010_material_issue_consumption.sql` records material consumption as a distinct terminal ledger event and tracks completion metadata; existing issue history remains intact.
8. `0011_goods_receipt_batches.sql` adds a shared receiving header (supplier, date, notes, receiver) and a nullable `goods_receipt.batchId` link. Existing receipt rows remain unchanged and readable as single-line legacy receipts. Each new item remains an independently allocatable `goods_receipt` row, preserving existing allocation and stock movement traceability. No inventory is changed by this migration.
9. `0012_goods_receipt_cargo_tracking.sql` adds configurable cargo gate, arrival, transport method/cost, shop arrival, and receiving confirmation fields. Existing batches default to `Received` and retain their quantities. New cargo-tracked batches start at `Awaiting Collection`; expected quantities are kept separately from actual received quantities, and inventory remains unchanged until warehouse allocation.
10. `0013_goods_receipt_status_history.sql` adds an append-only audit trail for each cargo transit and physical shop receiving status transition, including actor, timestamp, and cumulative received quantities. Existing batch data is unchanged.
11. `0014_customer_updated_by.sql` adds nullable last-editor attribution to customer master records, matching the existing customer controller and the product/supplier attribution pattern. Existing customers remain readable with `updatedBy = NULL`; no actor is inferred for historical records. The column references `user(userId)` and is populated by customer create/update/status APIs going forward.
12. `0015_retail_checkout_payment.sql` permits a payment to have no customer when it belongs to a completed walk-in retail sale. The payment remains linked to its sale through `payment_allocation`; existing customer payment rows and their foreign-key relationship remain unchanged. Retail checkout records its full payment with the sale and stock movements in one transaction.

Products remain `Unconfigured` after migration. Their existing balances continue to be interpreted in the currently recorded unit until an authorized user explicitly selects a tracking unit. A tracked product must use that unit for inventory records, manual adjustments, and transfers. Sales, purchases, returns, and material issues convert only when the specific transaction unit has an explicitly configured factor. Missing conversions fail instead of guessing. Changing a tracked product's inventory unit is blocked; historical transactions in other units also block initial selection until reconciled. `Untracked` products cannot have positive stock or open stock-affecting workflows at the time tracking is disabled.

The baseline was reconciled from the inspected test bootstrap, application SQL, and tracked feature migrations. It does not select or create a database. Run it only after creating and selecting the intended database. The migration runner also requires an explicit database name and verifies `SELECT DATABASE()` before each migration statement. MySQL DDL is not transactional. If application stops partway through a baseline, the runner compares the partial schema with the baseline fingerprint and refuses to continue if any existing object differs; inspect and repair it manually, or rebuild only a disposable test database with the reset command below.

```powershell
cd server
npm run db:migrate -- --database tun_pipe_shop_test
```

The runner serializes concurrent invocations with a MySQL advisory lock, stores file name and SHA-256 checksum in `schema_migrations`, skips a matching recorded migration, and refuses changed or renamed applied versions. It verifies the created tables and views against the baseline fingerprint before recording the version. An existing schema without history is adopted only with `--adopt-existing` and only if every table and view exactly matches the baseline. Any divergent/partial legacy schema is refused and left unchanged for a reviewed upgrade plan.

There is no rollback for the baseline: dropping the created objects would destroy data. A future versioned migration must include an explicit data-preserving rollback assessment. Prefer additive or reversible changes; document any migration that cannot be reversed safely.

## Disposable integration-test database

`server/src/scripts/setupTestDb.js` has no second schema definition. Its destructive mode requires the literal `--reset-test-db tun_pipe_shop_test`, verifies a connection selects exactly `tun_pipe_shop_test`, recreates only that database, then installs the tracked canonical sequence. It must never be used for application data.

```powershell
cd server
npm run db:test:reset
```

## Historical files and discrepancies

The tracked root-level files `001`–`019` and `100` are retained as historical deployment/upgrade scripts; they are not replayed by the fresh-install runner. `002_sample_users.sql` is deprecated (use `npm run seed:owner` in `server/` instead), `101_cleanup_future_dates.sql` deletes business rows, and `102_verify_cleanup.sql` is a verification script. Some historical scripts hard-code `USE tun_pipe_shop`; do not point them at a test or production schema without a separately reviewed adaptation.

The old test bootstrap supplied an independent, final-state schema that the root migration history did not create. In particular, `007_product_unit_transaction_tables.sql` updates `sale_item`, `sales_return_item`, `material_issue_item`, `goods_receipt`, `receipt_allocation`, `external_procurement`, and `delivery` before ensuring those tables exist. `019_financial_inventory_integrity.sql` presupposes `supplier` and `goods_receipt`. Root migrations `010`, `015`, and `018` also add schema state not consistently represented in the old bootstrap. The canonical baseline now includes these application prerequisites directly and in dependency order; it does not replay unsafe data-conversion scripts on a clean install.

The read-only inspection of `tun_pipe_shop` found no `schema_migrations` table, so it cannot identify which historical migrations ran. Its observed schema was divergent from the current final schema (including the credit-limit and fractional-quantity changes and incomplete `019` objects). It was not modified or adopted. An automatic upgrade of that or other divergent existing databases is intentionally unsupported until their exact schema/data variants and a data-preserving conversion path are reviewed. The runner refuses such databases rather than guessing, dropping columns, or replacing data. The standalone root scripts and rollback files are not a reliable history ledger.

### Reviewed delivery upgrade for the observed legacy schema

The delivery endpoint needs `delivery_item` and `delivery_idempotency`. The observed legacy schema uses signed `INT` identity columns, while canonical migration `0007` targets the unsigned IDs in the canonical baseline. Do not replay `0007` directly on that legacy database. `server/src/scripts/upgradeLegacyDeliveryTracking.js` is a forward-only, schema-guarded adapter for the inspected schema. It checks the selected database, InnoDB engines, identity-column compatibility, existing indexes/tables, and nonnegative aggregate quantities before issuing DDL; it checks the database name again before every DDL statement. It preserves the legacy aggregate quantities unchanged and never assigns them to sale lines. New tables use ID types matching their existing referenced tables. It is safe to rerun after a partial DDL failure and refuses an incompatible partial table rather than trying to repair it silently. The adapter also adds the nullable `delivery_item.packagingDetails` column from migration `0008` for this known legacy schema; this adapter does not create migration history.

First verify the reviewed adapter against the disposable test database (which may already have the canonical objects, in which case it validates and performs no DDL):

```powershell
cd server
$env:DB_NAME = 'tun_pipe_shop_test'
node src/scripts/upgradeLegacyDeliveryTracking.js --database tun_pipe_shop_test
```

For the inspected legacy database, apply only after a current backup and an approved maintenance window:

```powershell
cd server
$env:DB_NAME = 'tun_pipe_shop'
node src/scripts/upgradeLegacyDeliveryTracking.js --database tun_pipe_shop
```

This adapter does not create or alter `schema_migrations`; this legacy schema still requires a separately reviewed plan to reconcile its full migration history. DDL cannot be rolled back transactionally. Dropping the added tables or keys after users have created deliveries would lose operational history and is not a safe rollback; recovery should be forward repair. Existing aggregate delivery rows remain unallocated and continue to block line-level delivery creation for their sale until a separately audited reconciliation is approved.

## Adding migrations

Add the next `NNNN_description.sql` file only under `database/migrations/`; never edit an already applied migration. Run it against an explicitly identified disposable database first, verify schema objects and relevant integration tests, and update the migration documentation and fingerprint if the baseline itself changes. Existing application databases without tracked history need a reviewed, backed-up upgrade procedure; exact-schema adoption is bookkeeping only and does not execute SQL.
