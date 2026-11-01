# Detailed Review of Goods Receiving and Inventory Audit CSVs

**Source:** the three audit extracts under this directory, plus read-only checks against `tun_pipe_shop` for movement-source existence. No database rows were changed. This is a diagnostic review, not an inventory adjustment or source-document approval.

## 1. Product unit and conversion records

The 26 rows cover the configured product-unit relationships. The CSV identifies purchase/sales flags, the current designated inventory unit (if any), both conversion fields, and balances currently stored under each product unit.

### Product records needing business or configuration review

| Product | Current configuration | Why review is needed |
|---|---|---|
| **1\" pipe** (product 1) | Tracked in Piece; Feet is variable, purchase and sales enabled; no Feet inventory factor | Feet transactions cannot be converted to Piece stock from current data. No current stock in either listed unit. |
| **PVC Pipe 1 inch** (14001) | Unconfigured; Piece and variable Foot are purchase/sales units; Piece has 274 stock | No formal base unit. Foot is a separate product unit with no dimensional conversion; current Piece balance cannot safely answer Foot availability. |
| **PVC Pipe 2 inch** (14002) | Tracked in Piece; variable Foot is sales-enabled without inventory factor; 431 Piece stock | Sales by Foot cannot be reconciled to Piece stock using the current configuration. |
| **Flexible Pipe 1 inch** (14003) | Unconfigured; Coil purchase/sales unit has 346 stock; Foot sales-enabled with fixed `conversionFactor = 1` and no inventory factor | A factor of 1 does not establish how much pipe is in a coil. Coil-to-foot relationship is variable and has no approved measurement rule. |
| **Hex Bolt M10** (14005) | Tracked in Piece; 573 Piece stock; Pair factor 2 and Dozen factor 12; both inventory factors null | Fixed pack ratios exist in `conversionFactor`, but stock calculation reads `inventoryUnitsPerUnit`. Alternate-unit stock conversion is therefore unresolved. No sales history was found in Pair/Dozen. |
| **Hex Nut M10** (14006) | Unconfigured; 670 Piece stock; Pair 2 and Dozen 12 | No designated inventory base unit and no inventory conversion factors. Existing piece balance does not automatically cover pair/dozen sales. |
| **Wood Screw 2 inch** (14007) | Unconfigured; 443 Box stock; Dozen factor 12 and Piece factor 1 | No base unit is declared. The current values do not document how many pieces a Box contains; stock conversion from Box is not established. |

The other listed products have a single Piece unit in the extract. Several are Unconfigured, which still needs an owner-approved base unit even when there is only one active unit today. The complete 26-row detail is in [the unit conversion decision CSV](tun_pipe_shop_unit_conversion_decisions.csv).

**Observed source-code behavior:** stock conversion uses `inventoryUnitsPerUnit`; `conversionFactor` is not used by the stock conversion service. For an Unconfigured product, the legacy fallback treats the selected product unit as its own inventory unit, rather than converting across sibling units. Thus Pair/Dozen factors do not currently establish a shared Piece balance.

**No fractional configured value was found** in the extracted fixed factors or inventory factors. Fractional quantities remain a design risk because code supports 0.001 precision, retail quantity validation permits decimals, and variable measurement conversions are incomplete.

## 2. Opening-balance worksheet: affected inventory rows

The worksheet contains all 141 inventory records. Affected means `currentQuantity` differs from the sum of recorded movement deltas; it does **not** mean the balance is proven wrong. For all inventory rows with any movements, the latest chronological `quantityAfter` matched the current balance.

| Product | Rows differing / rows | Positive balances with no movement | Net residual across product rows | Affected inventory IDs |
|---|---:|---:|---:|---|
| PVC Pipe 1 inch (14001) | 9 / 9 | 2 | 220 | 18001, 18002, 18003, 18022, 18047, 18048, 18073, 18091, 18097 |
| PVC Pipe 2 inch (14002) | 10 / 10 | 3 | 151 | 18004, 18005, 18035, 18043, 18067, 18078, 18104, 18111, 18114, 18139 |
| Flexible Pipe 1 inch (14003) | 10 / 10 | 0 | 159 | 18006, 18007, 18055, 18072, 18082, 18086, 18100, 18103, 18106, 18125 |
| PVC Elbow 1 inch (14004) | 10 / 10 | 2 | 295 | 18008, 18009, 18021, 18027, 18051, 18063, 18065, 18068, 18084, 18087 |
| Hex Bolt M10 (14005) | 9 / 10 | 2 | 416 | 18010, 18041, 18042, 18044, 18062, 18064, 18080, 18095, 18105 |
| Hex Nut M10 (14006) | 9 / 10 | 1 | 389 | 18011, 18024, 18039, 18056, 18060, 18071, 18085, 18116, 18126 |
| Wood Screw 2 inch (14007) | 8 / 9 | 0 | 304 | 18012, 18040, 18046, 18052, 18054, 18061, 18092, 18096 |
| Adjustable Wrench 12 inch (14008) | 7 / 9 | 0 | 163 | 18013, 18028, 18074, 18081, 18083, 18088, 18094 |
| Electric Drill 13mm (14009) | 8 / 9 | 0 | 201 | 18014, 18023, 18033, 18034, 18059, 18101, 18102, 18124 |
| Water Pump 1 inch (14010) | 8 / 10 | 3 | 235 | 18015, 18029, 18030, 18037, 18058, 18069, 18110, 18120 |
| Electric Motor 2HP (14011) | 8 / 9 | 0 | 105 | 18016, 18070, 18079, 18090, 18098, 18108, 18109, 18118 |
| Gasoline Engine 5.5HP (14012) | 6 / 10 | 3 | 82 | 18017, 18025, 18026, 18036, 18038, 18075 |
| Air Compressor 2HP (14013) | 7 / 8 | 1 | 57 | 18018, 18031, 18032, 18045, 18099, 18133, 18137 |
| PVC Socket 2 inch (14014) | 6 / 9 | 1 | 257 | 18019, 18053, 18066, 18076, 18077, 18128 |
| Drill Bit 10mm (14015) | 8 / 9 | 2 | 62 | 18020, 18049, 18057, 18089, 18107, 18113, 18115, 18138 |

These 15 products account for all 141 inventory rows. 123 rows differ from movement-delta sums; the product residuals total 3,096. The residual is not a proposed adjustment amount.

### Positive inventory with no movement rows

These 20 balances have no movement history at all in the extract and need opening-stock evidence or owner-confirmed cutover counts:

| Inventory ID | Product | Warehouse | Current quantity |
|---:|---|---|---:|
| 18015 | Water Pump 1 inch | Warehouse 4 | 16 |
| 18024 | Hex Nut M10 | Warehouse 3 | 23 |
| 18025 | Gasoline Engine 5.5HP | Warehouse 8 | 1 |
| 18026 | Gasoline Engine 5.5HP | Warehouse 3 | 26 |
| 18035 | PVC Pipe 2 inch | Warehouse 3 | 19 |
| 18037 | Water Pump 1 inch | Warehouse 9 | 11 |
| 18044 | Hex Bolt M10 | Warehouse 4 | 27 |
| 18045 | Air Compressor 2HP | Warehouse 6 | 19 |
| 18047 | PVC Pipe 1 inch | Warehouse 4 | 25 |
| 18049 | Drill Bit 10mm | Warehouse 5 | 8 |
| 18063 | PVC Elbow 1 inch | Warehouse 3 | 18 |
| 18067 | PVC Pipe 2 inch | Warehouse 9 | 11 |
| 18075 | Gasoline Engine 5.5HP | Warehouse 5 | 2 |
| 18077 | PVC Socket 2 inch | Warehouse 8 | 33 |
| 18084 | PVC Elbow 1 inch | Warehouse 2 | 16 |
| 18089 | Drill Bit 10mm | Warehouse 8 | 5 |
| 18091 | PVC Pipe 1 inch | Warehouse 2 | 8 |
| 18095 | Hex Bolt M10 | Warehouse 5 | 18 |
| 18110 | Water Pump 1 inch | Warehouse 5 | 16 |
| 18114 | PVC Pipe 2 inch | Warehouse 8 | 17 |

Three zero-quantity rows also have no movements: inventory IDs 18050, 18093, and 18112. They do not explain a positive stock balance but remain part of the opening-balance review.

### Examples of largest residuals

- Inventory 18011, Hex Nut M10 / Warehouse 2: current 289, movement sum 17, residual 272; one movement row.
- Inventory 18010, Hex Bolt M10 / Warehouse 2: current 245, movement sum 5, residual 240; one movement row.
- Inventory 18007, Flexible Pipe 1 inch / Warehouse 5 / Coil: current 130, movement sum 32, residual 98; seven movement rows.
- Inventory 18012, Wood Screw 2 inch / Warehouse 4 / Box: current 147, movement sum 49, residual 98; two movement rows.

## 3. Movement-to-source CSV review

The linkage CSV now includes `sourceCategory`, `sourceReferenceId`, `sourceRecordExists`, and `reviewNote`. These checks compare parsed references to current source-table IDs; they do not determine whether an absent source record was historically deleted or whether the movement quantity is correct.

| Movement reason category | Rows | Current source rows found | Follow-up |
|---|---:|---:|---|
| `Goods receipt #<id>` | 176 | 153 | 23 references do not match a current receipt row. Review receipt IDs 152–154 and 157–176 against archive/source records. |
| `Allocated from receipt #<id>` | 2 | 2 | Both receipt references exist; verify quantity and destination against allocation rows. |
| `Sale #<id>` | 95 | 92 | Sale references 337, 338, and 399 do not match current sale rows. Check archive/source documents. |
| `Fulfilment for WS-<id>` | 2 | 2 | Both identifiers map to current sale IDs; confirm fulfilment rows and movement quantities. |
| Material Issue references | 25 | 25 | All issue references exist (1 original issue, 11 collection movements, 13 return movements). Verify each movement against the detailed issue transaction rows. |
| `Refill from goods receipt` | 41 | Not testable by ID | Reason contains no receipt identifier. Trace by timestamp, product, quantity, user, and source documents. |
| `Transfer Error` | 2 | Not testable by ID | Generic reason gives no source/destination. Review movements 509 and 578 and the corresponding operational records. |

Overall, 274 movements have a parsed source ID that exists in the relevant current table, 26 parsed references have no current source row, and 43 need manual tracing because the reason does not carry a stable source ID. A matching ID is only a preliminary linkage check, not proof of exactly-once posting.

### Movement records requiring priority review

- Receipt source IDs absent now: movement IDs 471–473 (receipt refs 152–154), 476–478 (157–159), 486–494 (160–168), and 497–504 (169–176). Their movements are dated together in the extract; establish whether the corresponding receipts were archived, deleted, or renumbered before drawing a conclusion.
- Sale source IDs absent now: movements 479 (`Sale #337`), 480 (`Sale #338`), and 507 (`Sale #399`).
- Receiving allocations 532 and 533 are classified as `Transfer In`, although their reasons say “Allocated from receipt #19017”. Correct movement classification in a future code change; do not rewrite history without an approved audit trail.
- Movements 509 and 578 have reason `Transfer Error`, type `Adjustment`, and negative deltas −44 and −12. The reason alone is insufficient to prove which transfer they relate to or why the balance was adjusted.

## 4. Required reconciliation workflow

For each inventory row, fill the opening worksheet’s supporting evidence outside the database first: physical count date, source document, confirmed base unit, owner approval, and reviewer. Then compare the opening balance plus verified post-opening movements to the current balance. Keep unexplained residuals open; do not insert balancing movements until the source event and approved correction are known.

For each movement row, validate source existence, source product/unit/warehouse, quantity, timestamp, actor, and whether the source operation was posted once. Resolve missing source rows through archive documents, not by creating replacement sales or receipts. Keep `Refill from goods receipt` and `Transfer Error` rows unresolved until evidence is found.

## 5. Deployment relevance

These CSV findings strengthen the prior **not ready for production** decision. They do not clear the divergent schema, integer/decimal mismatch, incomplete conversion policy, migration history gap, or missing real-browser E2E. No migration or database/application data repair is authorized by this review.
