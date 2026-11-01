# Evidence-Based Inventory Reconciliation Review

**Review date:** 2026-10-31  
**Disposition:** **Inventory reconciliation remains incomplete; production readiness has not changed.** This review distinguishes values observed in the database extracts from evidence that establishes how those values originated. It does not authorize a balance correction, migration, or deployment.

## Executive summary

The audit files identify 20 positive inventory balances without movement rows, 23 Goods Receipt references and 3 Sale references that do not match current source-table rows, and several incomplete or ambiguous product-unit conversions.

I also inspected the repository file [tun_pipe_shop_post_partial_0009_backup.sql](../../tun_pipe_shop_post_partial_0009_backup.sql) as text only. Its header identifies it as a `tun_pipe_shop` MySQL 8.0.31 dump completed 2026-10-25. Its data section contains 141 inventory rows and 312 movements (maximum movement ID 546). The 20 balances below are present with the same quantities and have no movement rows in that dump. This confirms that those balances existed in that snapshot, but it does **not** identify their opening source or authorize treating them as correct. The dump also contains the 26 movement references, while the corresponding source rows remain absent from its `goods_receipt` and `sale` inserts.

That SQL dump contains `DROP TABLE` statements and was not executed or restored. Its chain of custody and completeness as a business archive were not established. No vouchers, scanned documents, or independent archival source were found in the supplied audit files or repository search.

## 1. Positive balances without movement records

Status for all 20 records: **Unverified**. Evidence available is the current audit extract and the 2026-10-25 SQL-dump candidate, both showing the same current quantity with no movement rows for that inventory ID. Neither source establishes the originating purchase, physical count, warehouse placement, or approved opening date.

| Product | Inventory ID | Warehouse | Current quantity | Movement evidence | Status |
|---|---:|---|---:|---|---|
| Water Pump 1 inch | 18015 | Warehouse 4 | 16 | No movement rows in current extract or dump candidate | Unverified |
| Water Pump 1 inch | 18037 | Warehouse 9 | 11 | No movement rows in current extract or dump candidate | Unverified |
| Water Pump 1 inch | 18110 | Warehouse 5 | 16 | No movement rows in current extract or dump candidate | Unverified |
| Hex Nut M10 | 18024 | Warehouse 3 | 23 | No movement rows in current extract or dump candidate | Unverified |
| Gasoline Engine 5.5HP | 18025 | Warehouse 8 | 1 | No movement rows in current extract or dump candidate | Unverified |
| Gasoline Engine 5.5HP | 18026 | Warehouse 3 | 26 | No movement rows in current extract or dump candidate | Unverified |
| Gasoline Engine 5.5HP | 18075 | Warehouse 5 | 2 | No movement rows in current extract or dump candidate | Unverified |
| PVC Pipe 2 inch | 18035 | Warehouse 3 | 19 | No movement rows in current extract or dump candidate | Unverified |
| PVC Pipe 2 inch | 18067 | Warehouse 9 | 11 | No movement rows in current extract or dump candidate | Unverified |
| PVC Pipe 2 inch | 18114 | Warehouse 8 | 17 | No movement rows in current extract or dump candidate | Unverified |
| Hex Bolt M10 | 18044 | Warehouse 4 | 27 | No movement rows in current extract or dump candidate | Unverified |
| Hex Bolt M10 | 18095 | Warehouse 5 | 18 | No movement rows in current extract or dump candidate | Unverified |
| Air Compressor 2HP | 18045 | Warehouse 6 | 19 | No movement rows in current extract or dump candidate | Unverified |
| PVC Pipe 1 inch | 18047 | Warehouse 4 | 25 | No movement rows in current extract or dump candidate | Unverified |
| PVC Pipe 1 inch | 18091 | Warehouse 2 | 8 | No movement rows in current extract or dump candidate | Unverified |
| Drill Bit 10mm | 18049 | Warehouse 5 | 8 | No movement rows in current extract or dump candidate | Unverified |
| Drill Bit 10mm | 18089 | Warehouse 8 | 5 | No movement rows in current extract or dump candidate | Unverified |
| PVC Elbow 1 inch | 18063 | Warehouse 3 | 18 | No movement rows in current extract or dump candidate | Unverified |
| PVC Elbow 1 inch | 18084 | Warehouse 2 | 16 | No movement rows in current extract or dump candidate | Unverified |
| PVC Socket 2 inch | 18077 | Warehouse 8 | 33 | No movement rows in current extract or dump candidate | Unverified |

The current legacy `goods_receipt` table has receipt lines by product, but the reviewed legacy structure does not tie these 20 inventory rows to a specific receipt allocation/warehouse. A receipt for the same product would be a lead to investigate, not row-level opening-balance evidence. The two current receipt-allocation records relate to receipt #19017 and do not document these 20 opening balances.

### Evidence required from the owner or source records

For each ID above, record the physical count date, person who counted, owner approval, unit/base-unit, warehouse confirmation, and supporting purchase voucher or prior stocktake if available. If no such evidence is found, retain `Unverified`; do not create an opening movement just to make the ledger sum match.

## 2. Unmatched source references

All 26 references remain **Unresolved**. The SQL dump candidate contains the associated movement reason rows, but the referenced source records are absent there as well as from the current source tables. That is not evidence of deletion; it means this available dump does not resolve the references.

### Receipt references (23)

The referenced `goods_receipt` rows are absent from the current source table and from the inspected dump candidate:

| Receipt ID | Movement ID(s) | Status | Evidence / next check |
|---:|---|---|---|
| 152 | 471 | Unresolved | Movement row exists in extract and dump; receipt source row not found in either. Search voucher/archive. |
| 153 | 472 | Unresolved | Same. |
| 154 | 473 | Unresolved | Same. |
| 157 | 476 | Unresolved | Same. |
| 158 | 477 | Unresolved | Same. |
| 159 | 478 | Unresolved | Same. |
| 160 | 486 | Unresolved | Same. |
| 161 | 487 | Unresolved | Same. |
| 162 | 488 | Unresolved | Same. |
| 163 | 489 | Unresolved | Same. |
| 164 | 490 | Unresolved | Same. |
| 165 | 491 | Unresolved | Same. |
| 166 | 492 | Unresolved | Same. |
| 167 | 493 | Unresolved | Same. |
| 168 | 494 | Unresolved | Same. |
| 169 | 497 | Unresolved | Same. |
| 170 | 498 | Unresolved | Same. |
| 171 | 499 | Unresolved | Same. |
| 172 | 500 | Unresolved | Same. |
| 173 | 501 | Unresolved | Same. |
| 174 | 502 | Unresolved | Same. |
| 175 | 503 | Unresolved | Same. |
| 176 | 504 | Unresolved | Same. |

Receipt IDs 155 and 156 do appear in the candidate dump, but they are not among the 23 unmatched references and do not resolve any row above.

### Sale references (3)

| Sale ID | Movement ID | Status | Evidence / next check |
|---:|---:|---|---|
| 337 | 479 | Unresolved | Movement row exists in extract and dump; sale source row not found in either. Search voucher/archive. |
| 338 | 480 | Unresolved | Same. |
| 399 | 507 | Unresolved | Same. |

The candidate dump has 357 Sale rows, but none with IDs 337, 338, or 399. Its movement records for those IDs do not establish the customer, item lines, price, payment, or whether an ID was renumbered. No alternative mapping was found. Do not classify any as `Archived`, `Renumbered`, or `Verified` without independent evidence.

## 3. Product unit conversion gaps

The 26-row unit CSV records existing configuration, not owner-approved business rules. Confirmed below means “value observed in the extract,” not “business conversion validated.” No missing ratio has been inferred.

| Product | Observed configuration | Gap / decision needed |
|---|---|---|
| 1\" pipe (product 1) | Tracked in Piece; Feet is variable and purchase/sales enabled; Feet inventory factor is null | Confirm length represented by one Piece, how cut length is measured, and whether Feet sales decrement Piece-based stock. |
| PVC Pipe 1 inch (14001) | Unconfigured; 274 Piece on hand; Foot is variable and sales-enabled | Select a base unit and provide a measured Piece-to-Foot rule if these units share stock. |
| PVC Pipe 2 inch (14002) | Tracked in Piece; 431 Piece on hand; Foot is variable and sales-enabled without inventory factor | Define the length measurement and conversion to Piece/base stock. |
| Flexible Pipe 1 inch (14003) | Unconfigured; 346 Coil on hand; Foot is sales-enabled with fixed factor 1, but no inventory factor | Confirm coil length/variability. Factor 1 does not establish Coil-to-Foot equivalence. |
| Hex Bolt M10 (14005) | Tracked in Piece; Pair factor 2 and Dozen factor 12; alternate inventory factors null | Confirm these are stock conversions, then configure the corresponding base-unit factors. Current values alone do not drive stock conversion. |
| Hex Nut M10 (14006) | Unconfigured; Piece stock 670; Pair factor 2 and Dozen factor 12 | Confirm base unit and whether the observed factors are intended to be stock conversions. |
| Wood Screw 2 inch (14007) | Unconfigured; Box stock 443; Dozen factor 12 and Piece factor 1; Box factor 1 | Confirm units per Box and the base unit. Do not interpret Box factor 1 as one piece per box. |

All 26 rows are in [the unit conversion decision CSV](tun_pipe_shop_unit_conversion_decisions.csv). The application’s stock conversion reads `inventoryUnitsPerUnit`; it does not use `conversionFactor` for stock math. This is a code/configuration observation, not approval to merge the fields or reuse the existing numbers.

## 4. Reconciliation recommendations

### Can be reconciled from current evidence

- The current balance values and warehouse/unit labels are known for all 141 inventory rows.
- The 20 balances above are corroborated as existing in the 2026-10-25 dump candidate at the same quantities, and that candidate also has no movement rows for them.
- The current movement extract has 343 rows; 274 parsed references point to a current source record. Those ID matches still require event/quantity checks before being called fully verified.
- The last chronological `quantityAfter` matches the current balance for every inventory row that has at least one movement row.

### Must remain unverified

- Opening source, date, physical count, and owner approval for each of the 20 positive no-movement rows.
- All 23 receipt and 3 sale references, pending source vouchers or trusted archives.
- Whether movement quantities represent the entire source transaction and were posted exactly once.
- Product base units and all variable-length or packaging conversion rules pending owner approval.
- The net 3,096 difference between current balances and movement delta sums. It is not a proposed correction amount.

## 5. Business-owner decisions required

1. For each product, confirm the base inventory unit and permitted purchase/sales units.
2. Confirm which products permit fractional quantities and their measurement precision.
3. Approve exact Pair/Dozen/Box ratios and state the ratio direction relative to the base unit.
4. Define the measurement source for Feet/Foot and Coil transactions, including whether pipe is sold by cut length.
5. Supply or attest to opening counts for each inventory ID in section 1, including count date and warehouse.
6. Search original receipts and sales vouchers for the 26 IDs in section 2; provide archival references or a documented renumbering map if one exists.
7. Define movement classification for purchase receiving allocations versus warehouse transfers.

## 6. Recommended next actions

1. Give the owner the inventory-ID list and conversion table for sign-off; keep all 20 rows `Unverified` until evidence is supplied.
2. Search physical vouchers, accounting exports, and independently maintained archives for the 26 unmatched references. Update status only with cited evidence.
3. Complete a source-event review of the remaining movement reasons, including generic `Refill from goods receipt` and `Transfer Error` records.
4. Build an approved opening-balance worksheet with evidence, unit, count date, approver, and reviewer columns. Reconcile from an approved opening point plus verified subsequent events; do not force deltas to equal current stock by inventing movements.
5. Only after data and unit rules are approved, design a backed-up, restore-tested staging migration and coordinated application validation.

## 7. Verification status

**Verified:** current extract values; the 20 inventory IDs, product/warehouse/quantity and absence of movement rows; 26 source-reference strings and current-source-table misses; configured unit values; presence and contents of a repository SQL dump candidate; the candidate’s matching 20 quantities and lack of those movement rows; the candidate’s missing source rows for all 26 references.

**Unverified:** whether any unmatched source exists outside the repository; whether balances reflect correct physical stock; business intent for base units and conversions; correctness and uniqueness of every historic stock event; provenance and completeness of the dump candidate beyond its internal header and contents.

**Requires owner confirmation:** every opening balance, each base unit, allowed fractional precision, every ambiguous pack/length conversion, and any proposed source-ID mapping.

**Production readiness:** unchanged and not established. No database or application data was changed, no migration was executed, no tests were run, and the dump file was not restored or executed.

## Files reviewed

The five requested audit files were reviewed:

1. `docs/audits/goods_receiving_inventory_production_readiness.md`
2. `docs/audits/goods_receiving_inventory_csv_detail_review.md`
3. `docs/audits/tun_pipe_shop_opening_balance_reconciliation.csv`
4. `docs/audits/tun_pipe_shop_movement_source_linkage.csv`
5. `docs/audits/tun_pipe_shop_unit_conversion_decisions.csv`

Additional source inspected: `tun_pipe_shop_post_partial_0009_backup.sql` (header and relevant INSERT data were read as text only). Repository searches were run for the unmatched reference strings and archive/backup file names; the dump above was the available SQL backup candidate found. No SQL in it was executed.
