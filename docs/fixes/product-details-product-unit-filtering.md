# Product Details Product Unit Filtering Fix

## Problem

When opening `/products/:productId`, the Product Details page displayed
ProductUnit records belonging to **all** products, not just the selected one.

For example, opening `/products/12` (PVC Pipe) would show units like
"Piece", "Foot", "Coil" plus unrelated units from other products (Bolt,
Screw, Nut, etc.).

## Root Cause

In `server/src/controllers/productUnitController.js`, the `listProductUnits`
function built its SQL `WHERE` clause from a `conditions` array that started
**empty**. The `productId` value was placed in the `values` array but was
**never added as a SQL condition**:

```js
// BUG: when no status filter is provided, conditions is empty
// and the WHERE clause is empty, so productId = ? is never applied
const conditions = [];
const values = [req.params.productId];
if (status) {
  conditions.push("status = ?");
  values.push(status);
}
const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
```

When no `status` query parameter was supplied (the default case for
ProductDetailsPage), the generated SQL was:

```sql
SELECT ... FROM product_unit ORDER BY unitName
```

This returned **every** `product_unit` row in the database, ignoring the
`productId` from the route parameter.

## Backend Fix

`server/src/controllers/productUnitController.js` — always include
`productId = ?` in the WHERE clause:

```js
const conditions = ["productId = ?"];
const values = [req.params.productId];
if (status) {
  conditions.push("status = ?");
  values.push(status);
}
const where = `WHERE ${conditions.join(" AND ")}`;
```

The product existence check (`verifyProduct`) already ran before the query,
returning 404 for invalid product IDs. No additional backend changes were
needed — the route `GET /api/products/:productId/units` was already
correctly scoped to a product parameter.

## Database Relationship Verification

The foreign key relationship is already enforced:

```sql
-- product_unit.productId → product.productId
CONSTRAINT fk_product_unit_product
  FOREIGN KEY (productId) REFERENCES product(productId)
```

This ensures no orphaned `product_unit` records can exist.

## Frontend Fix

`client/src/pages/ProductDetailsPage.jsx`:

1. **Route change handling**: On `id` change, state is cleared and
   `loading` is set to `true` via `startTransition` (avoids synchronous
   setState lint errors). This prevents stale Product A data from
   appearing while loading Product B.

2. **Race condition protection**: The existing `active` flag pattern
   prevents late API responses from overwriting newer product data.

3. **Defensive filtering**: Received units, inventory, and pricing rules
   are additionally filtered client-side:
   `units.filter(unit => unit.productId === id)`

4. **PricingModal**: Updated to send `productUnitId` instead of the
   `salesUnit` string in pricing rule payloads (matches the backend
   `productUnitId` foreign key on `pricing_rule`).

## API Endpoints (all product-scoped)

| Endpoint                              | Controller Fn     | Filters by productId |
|---------------------------------------|-------------------|----------------------|
| `GET /api/products/:productId/units`   | `listProductUnits`| ✓ (now fixed)        |
| `GET /api/products/:productId/pricing` | `listPricingRules`| ✓                    |
| `GET /api/products/:productId/inventory`| `getProductInventory`| ✓            |
| `GET /api/products/:id`                | `getProduct`      | ✓                    |

## Testing

- **72/72 tests pass** (`node --test`)
- **0 ESLint errors, 0 warnings** (`npx eslint server/ client/src/`)
- **Vite build succeeds** (`npm run build`)
- **`check_loading.js` passes** for all 18 page components
- Manual verification: `/products/1` and `/products/2` show only their own
  ProductUnits; inventory and pricing rules are product-specific.
- Pricing rule create (POST `/api/products/:id/pricing`) returns 201.
- Pricing rule edit (PUT `/api/pricing-rules/:id`) returns 200.

## Additional Fix: Pricing Rule Ambiguous Column

`findPricingRule` in `pricingController.js` had an ambiguous column error
(`Column 'productId' in field list is ambiguous`) because both
`pricing_rule` and `product_unit` tables have `productId`, `status`, and
`productUnitId` columns. The JOIN made these columns ambiguous.

Fixed by qualifying all columns with table aliases (`pr.productId`,
`pr.productUnitId`, `pr.status`, etc.).

This affected POST (create) and PUT (update) pricing rule endpoints,
causing a 500 Internal Server Error when adding or editing pricing rules.

## Additional Fix: Dashboard 500 Errors

`GET /api/dashboard/summary` and `GET /api/dashboard` were returning 500
due to two SQL issues in `dashboardController.js`:

### 1. Ambiguous double alias on `AGG_STOCK_STATUS`

The `AGG_STOCK_STATUS` constant in `inventorySql.js` already ends with
`AS stockStatus`. Two queries in `dashboardController.js` added a
second alias:

- `getSummary` line 13 (and `getAllDashboardData` line 513):
  `SELECT ${AGG_STOCK_STATUS} AS aggStatus, ...`
  produced `CASE ... END AS stockStatus AS aggStatus` — invalid syntax.

- `getAllDashboardData` line 531:
  `${AGG_STOCK_STATUS} AS stockStatus`
  produced `CASE ... END AS stockStatus AS stockStatus` — also invalid.

**Fix**: Removed the redundant alias. The queries now use the constant's
built-in `AS stockStatus` alias. The frontend expects `stockStatus`
(not `aggStatus`) per `DashboardPage.jsx:456`.

### 2. Removed column `si.unit` from `sale_item`

After migration 006, `sale_item` no longer has a `unit` VARCHAR column;
it now uses `productUnitId`. Two queries referenced the old column:

- `getSalesByProduct` (line 168) and `getAllDashboardData` (line 529):
  `si.unit AS unit` → "Unknown column 'si.unit'" error.

**Fix**: Both queries now JOIN `product_unit` and select `pu.unitName AS unit`,
grouping by `pu.unitName`.

## Additional Fix: Sale Creation 500 Errors

`POST /api/sales` was returning 500 due to two bugs in `saleController.js`:

### 1. ISO datetime string rejected by MySQL `datetime` column

`new Date().toISOString()` produces `2026-10-04T18:48:21.351Z`, but MySQL
`datetime` expects `YYYY-MM-DD HH:MM:SS`. Fixed by changing the format in
7 controllers:
`saleController.js`, `salesReturnController.js`, `paymentController.js`,
`materialIssueController.js`, `deliveryController.js`,
`externalProcurementController.js`, `goodsReceiptController.js`.

Pattern: `new Date().toISOString()` → `new Date().toISOString().slice(0, 19).replace('T', ' ')`

### 2. Incorrect array destructuring in `deductStock`

```js
const [[inventoryRecords]] = await connection.execute(...)  // bug: double bracket
for (const record of inventoryRecords) { ... }  // TypeError: not iterable
```

The double bracket `const [[...]]` destructures to the first row object,
not the array of rows. Fixed to `const [inventoryRecords]` to get the
full result array.

### 3. Insufficient stock returned 500 instead of 400

The `deductStock` error handler returned 500 for business logic errors.
Added `error.statusCode` support to `errorMiddleware.js` and set
`stockError.statusCode = 400` in the stock error.

### 4. Sale response missing `saleDate` (broke wholesale payment flow)

`createSale` in `saleController.js` returned `{ saleId, totalAmount, discount,
status, saleType }` — no `saleDate`. When `WholesaleOrderPage.jsx` tried to
create a payment, the client used `created.saleDate || new Date().toISOString()`.
Since `saleDate` was `undefined`, it fell back to raw ISO format (`2026-10-05T...Z`),
which MySQL's `datetime` rejected — causing "Sale was created but the payment
could not be recorded."

Fixed by:
- Adding `saleDate` to the `createSale` response (already properly formatted).
- Updating the client fallback to use `.slice(0, 19).replace('T', ' ')`.
- Same fallback fix applied to all client `toISOString()` calls in
  `SaleDetailPage.jsx`, `SalesReturnsPage.jsx`, and `WholesaleOrderPage.jsx`.

### Files Changed (datetime fix)

| File | Change |
|------|--------|
| `server/src/controllers/saleController.js` | Return `saleDate` in response; `new Date().toISOString()` → MySQL-compatible |
| `server/src/controllers/paymentController.js` | Same datetime fix |
| `server/src/controllers/salesReturnController.js` | Same datetime fix |
| `server/src/controllers/materialIssueController.js` | Same datetime fix |
| `server/src/controllers/deliveryController.js` | Same datetime fix |
| `server/src/controllers/externalProcurementController.js` | Same datetime fix |
| `server/src/controllers/goodsReceiptController.js` | Same datetime fix (2 occurrences) |
| `server/src/middleware/errorMiddleware.js` | `error.statusCode` support |
| `client/src/pages/WholesaleOrderPage.jsx` | Fallback datetime fix |
| `client/src/pages/SaleDetailPage.jsx` | Fallback datetime fix (3 occurrences) |
| `client/src/pages/SalesReturnsPage.jsx` | Fallback datetime fix
