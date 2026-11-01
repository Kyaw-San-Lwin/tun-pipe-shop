# Combined Goods Receiving and Inventory Production Readiness Audit

**Audit date:** 2026-10-31  
**Environment examined:** read-only connection to `tun_pipe_shop`  
**Overall decision:** **Do not deploy Goods Receiving or enable production stock-affecting workflows yet.** The implementation has passed its prior test-database HTTP integration suite, but the production-like schema is divergent, configured conversions are incomplete, the live ledger has unresolved opening balances, and real-browser E2E remains outstanding.

## Executive summary

The Goods Receiving implementation is not an isolated feature. Its stock allocation uses the same conversion and inventory movement services as sales, returns, fulfilment, material issues, adjustments, and transfers. The production-like database stores several central quantities as integers while the application supports thousandths. It also has no explicit initial-stock movements and many balances do not reconcile to movement deltas. Those balances cannot be repaired by adding synthetic movements without evidence.

The schema-specific Goods Receiving SQL is only a review proposal. It has not been executed. Do not run the canonical migration runner on `tun_pipe_shop`; its refusal is appropriate for this divergent schema. Do not infer or populate migration history from the schema.

For the row-by-row CSV findings—including affected inventory IDs by product, all 20 positive balances without movements, and source-reference checks—see the [detailed CSV review](goods_receiving_inventory_csv_detail_review.md). The movement linkage extract now includes preliminary source categories and match status; a matching current ID does not prove the quantity or exactly-once posting.

For owner decisions, evidence status for each positive no-movement balance and unmatched source reference, and the conversion gaps that remain unresolved, see the [business decision and reconciliation review](inventory_reconciliation_business_decisions.md).

## Verified production-like database facts

All database inspections for this audit used `START TRANSACTION READ ONLY` and selected database identity checks. No database rows or schema were changed.

### Schema and migration state

- `schema_migrations` exists but contains zero rows. It does not establish which historical migrations were applied.
- `goods_receipt_batch`, `goods_receipt_status_history`, and `goods_receipt_idempotency` are absent.
- `goods_receipt` lacks `batchId`, `expectedQuantity`, and `lineNotes`.
- `receipt_allocation` lacks `requestKey` and `requestHash`, which the current allocation endpoint expects for retry protection.
- Existing `user`, `supplier`, `goods_receipt`, and allocation parent identifiers are signed `INT`, while canonical migration definitions use unsigned IDs for some related foreign keys.
- Prior Goods Receiving review found only the Goods Receiving page calls the new receipt API in application code. The historical seed script writes directly to the tables using the old schema and is destructive; it clears transaction tables and must not be used on business data.

The current code requires cargo fields and an idempotency key when creating a receipt. Older external clients are not represented in this repository and may still use the former POST contract. The backend permits only Owners on the Goods Receiving routes. Direct customer delivery is explicitly not integrated and returns `DIRECT_DELIVERY_NOT_INTEGRATED`.

### Configured product units

The database has 26 product-unit rows, four variable units, and five non-null `inventoryUnitsPerUnit` values. All five configured inventory factors equal 1; none of the configured factors is fractional or non-1. There are no fractional fixed `conversionFactor` values in the configured rows inspected.

Relevant examples:

- **Hex Bolt M10:** tracked in Piece. Pair has `conversionFactor = 2`, Dozen has `conversionFactor = 12`, but both have `inventoryUnitsPerUnit = NULL`. The stock service uses `inventoryUnitsPerUnit`, not `conversionFactor`, so those alternate units cannot currently resolve to the Piece stock unit. No historical sale lines were found for those Pair/Dozen units.
- **Hex Nut M10:** Pair and Dozen have factors 2 and 12 but no designated product inventory unit because the product is Unconfigured.
- **Wood Screw 2 inch:** Box is a purchase/sales unit; Dozen and Piece are sales units, but there is no designated inventory base unit. The unit factors do not express a complete, verified Box-to-Piece relationship.
- **Pipe products:** some are tracked in Piece while Foot/Feet is a variable sales unit with no inventory conversion; Flexible Pipe has Coil and Foot units with no verified stock conversion between them.

The full product-by-product record, including base unit, purchase/sales flags, configured factors, and current stock by unit, is in [the unit decision table](tun_pipe_shop_unit_conversion_decisions.csv). A designated base unit is shown as blank where the product is Unconfigured; that is intentional and calls for a business decision.

### Quantity precision and module behavior

The application normalizes stock to 0.001 units and rejects unsupported conversion precision. Some proportional return paths round to 0.001. The inspected DB session is strict (`STRICT_TRANS_TABLES`), and these production-like column types are integer:

- `inventory.quantity`: `INT UNSIGNED`
- `inventory_movement.quantityDelta`: `INT`
- `inventory_movement.quantityAfter`: `INT UNSIGNED`
- `sale_item.quantity`, `sales_return_item.quantity`, Goods Receipt quantity, material issue quantities, and external procurement quantity: `INT`

Several transaction snapshot columns are decimal, but that does not permit fractional balances or movement entries in the integer ledger. Retail sale validation accepts decimal quantities while this DB’s `sale_item.quantity` is integer, so a fractional retail sale is a schema/API mismatch and is expected to fail under strict SQL mode rather than be safely represented.

Shared stock services are used for receipt allocation, sale/fulfilment stock effects, returns, material issue stock effects, and inventory movements. However, they do not make the business rules consistent by themselves:

- Stock conversion uses `inventoryUnitsPerUnit`; fixed `conversionFactor` is not used in the stock conversion service.
- Retail sale item quantities can be decimal in validation; wholesale fulfilment, receipt allocations, adjustments, and transfers are whole-number validated.
- Some return paths proportionally round converted inventory quantities to 0.001.
- External Procurement records requests/status only and does not change warehouse stock.
- Two Goods Receipt allocations are recorded as `Transfer In`, not `Purchase`; there are no `Transfer Out` movements in the inspected data. Movement-type reporting can therefore misclassify receiving allocations.

No fractional sale quantities, receipt quantities, return-item quantities, issue quantities, inventory balances, or movement deltas were found in the sampled live tables. This describes stored history; it does not prove fractional workflows are supported.

### Inventory ledger reconciliation

| Read-only check | Result |
|---|---:|
| Inventory records | 141 |
| Current inventory total | 5,365 |
| Movement records | 343 |
| Inventory records with no movements | 23 |
| Positive inventory with no movement | 20 |
| Current balance differs from movement-delta sum | 123 |
| Current balances minus movement deltas (net residual) | 3,096 |
| Orphan movements (no inventory row) | 0 |
| Current balance differs from latest chronological `quantityAfter` snapshot | 0 |
| Explicit `Initial Stock` movement records | 0 |

The 3,096 residual is **not established as missing stock**. It may include opening balances that predate the movement ledger, omitted events, or other legacy history. The 20 positive balances with no movement prove that summing deltas from zero is not a valid reconciliation equation for the whole database. For inventory records that do have movements, the latest chronological movement snapshot matches the current balance, but that does not prove the earlier event sequence is complete.

Movement totals are Purchase +3,019; Sale −892; Adjustment −82; Transfer In +200; Return +24. The two Transfer In entries are Goods Receipt allocations. A pair of identical-looking material-issue movements was reviewed with the intervening return; that sequence is explainable as separate business events and is not counted as a proven duplicate. The movement schema has no source transaction foreign key or movement-level idempotency key, so this audit cannot prove each event was recorded exactly once.

Use [the opening-balance worksheet](tun_pipe_shop_opening_balance_reconciliation.csv) to collect an evidence-backed baseline for each inventory row. Use [the movement-to-source worksheet](tun_pipe_shop_movement_source_linkage.csv) to verify each movement’s `reason` against source records. Both contain audit observations, not owner-approved adjustments.

## Combined Goods Receiving production-readiness findings

| Severity | Finding |
|---|---|
| **High** | Production-like `tun_pipe_shop` has a divergent schema, empty migration history, and missing Goods Receiving batch, status-history, and idempotency objects. Canonical migrations 0011–0013 must not be applied directly. |
| **High** | Integer database quantity columns conflict with the application’s 0.001 stock precision and retail decimal validation. Conversion, sales, and inventory updates need a coordinated schema and application plan. |
| **High** | 123 inventory balances differ from movement delta totals; 20 positive balances have no movements and no explicit opening movement type exists. Do not fabricate movements to force equality. |
| **High** | Fixed and variable product-unit conversions are incomplete for some configured units. Fixed `conversionFactor` is not consumed by stock calculations; alternate units without inventory factors cannot reliably affect tracked stock. |
| **High** | Real-browser E2E against the actual backend and a database-backed staging environment has not been completed. |
| **Medium** | Receipt allocation movements are labeled `Transfer In`; source references are free-text reasons without relational links. |
| **Medium** | External clients using the old Goods Receiving POST contract may be incompatible. External client inventory was not available to inspect. |
| **Medium** | Direct customer delivery is not integrated with existing order/sale/delivery workflows and is rejected by the endpoint. |
| **Medium** | The historical `seed_18months.mjs` script deletes transaction data and writes incompatible old column shapes; it must not be used against business or staging data. |

Migration 0011–0013 are additive in the canonical schema, but the actual parent ID signedness differs. The prior schema-specific SQL remains a proposal only: [schema-specific Goods Receiving proposal](../../database/upgrade-plans/tun_pipe_shop_goods_receiving_forward_only_proposal.sql). MySQL DDL is not transactionally reversible; retain a verified backup and plan forward repair, not rollback.

## Quantity design options and recommendation

| Approach | Fit and risks |
|---|---|
| Keep integer stock and require integer conversions | Lowest schema change and suitable for countable goods, but does not support measured/cut pipe or fractional retail quantities. It would require blocking those workflows and ensuring all conversions resolve to whole base units. |
| Decimal quantities to 0.001 | Matches the current stock-service precision and decimal transaction snapshots. It requires coordinated schema changes and consistent validation across stock, movements, sale/return, receipt/allocation, issue, adjustment, and transfer paths. Whole-count products should still be constrained to whole numbers by product/unit policy. |
| Smallest integer base unit | Can be exact for products with a meaningful smallest unit, but requires business-defined base units and conversions. It may be awkward for measured goods unless the shop defines a precise, usable measurement quantum. |

**Recommendation:** use decimal quantities to three places for measured stock, with product/unit-specific whole-number rules for countable goods. Define one explicit base inventory unit and conversion semantics per product. Treat fixed pack conversions as actual stock conversions only when approved (for example Pair = 2 Piece); keep variable length conversions separate and require measured quantities. Do not round silently. Validate that every allowed transaction quantity converts exactly to the permitted precision.

This recommendation is not implementation approval. The database migration must coordinate all participating quantity columns and application validators; changing only `inventory` and `inventory_movement` would leave fractional sale/receipt/return quantities unrepresentable.

## Required business-owner decisions

1. Which products may be stocked or sold fractionally, and at what precision?
2. What is each product’s base inventory unit? In particular, is pipe stock Piece, Foot, or measured length, and what length does one Piece represent?
3. Are Pair/Dozen and Box relationships inventory conversions or sales-only units? Confirm exact factors and direction relative to the base unit.
4. For variable units such as Feet and Coil, what measurement source and conversion rule is authoritative?
5. Should Goods Receipt quantity be the supplier purchase unit, inventory base unit, or both with a conversion snapshot?
6. Which source documents or owner attestations can establish each current opening balance? Who approves those values?
7. Which movement types should represent purchase receiving allocations, warehouse transfers, returns, and corrections?
8. Is direct customer delivery in scope for this release? If yes, choose existing-order fulfilment and/or new sale integration and define how duplicate sales, payment, and stock deduction are prevented.

## Next steps

1. Obtain business decisions above and sign off a per-product base-unit/conversion table. The attached CSV is the inventory currently configured, not an approved policy.
2. Reconcile all 141 inventory balances against source documents and owner-confirmed cutover counts. Do not post balancing adjustments until approved evidence exists.
3. Trace all 343 movement rows to source transactions using the linkage worksheet. Review movement type and idempotency behavior; add durable source-event linkage in the redesign.
4. Design one coordinated, schema-specific forward-only migration and application release for the actual signed-ID legacy schema and agreed quantity precision. Do not replay canonical migrations or populate guessed migration history.
5. Restore a verified production backup to an isolated staging database. Validate the migration, all affected APIs/reports, rollback recovery by restore, and real-browser E2E on that clone.
6. Re-run production-readiness review before any deployment decision.

## Tests and actions actually performed

- Prior Goods Receiving audit: 29 database-backed integration/unit tests passed on the disposable `tun_pipe_shop_test`; client production build, client lint, and targeted server lint passed. Those results are not production-schema or browser-E2E validation.
- Real-browser E2E was not completed; the available browser runtime was unavailable during the prior audit.
- This combined audit performed read-only queries only against `tun_pipe_shop`. No migration, test reset, production-like write, application test, or staging restore was performed.
- No deployment readiness is claimed.

## Burmese summary

လက်ရှိအခြေအနေမှာ Goods Receiving ကို Production မှာ အသုံးပြုရန် မသင့်သေးပါ။ Database quantity type နဲ့ application precision မကိုက်ညီခြင်း၊ unit conversion မပြည့်စုံခြင်း၊ opening stock များကို အထောက်အထားနဲ့ မစစ်ဆေးရသေးခြင်းတို့ကို အရင်ဖြေရှင်းရန်လိုပါတယ်။ Movement အတုထည့်ပြီး စုစုပေါင်းကိုညှိခြင်း မလုပ်သင့်ပါ။ Business rules အတည်ပြုခြင်း၊ source document နဲ့ opening balance စစ်ဆေးခြင်း၊ backup restore လုပ်ထားတဲ့ staging database မှာ migration နှင့် browser E2E စမ်းသပ်ခြင်းပြီးမှ deployment ကို ပြန်လည်သုံးသပ်သင့်ပါတယ်။
