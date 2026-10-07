# Table ID Column Guideline

## Rule

Raw database primary keys are retained internally but are **not displayed** in
normal user-facing business tables unless they provide genuine operational
value.

## Rationale

- **Aesthetic and minimalist design** — Remove visual clutter so users focus
  on meaningful information.
- **Recognition rather than recall** — Users recognize "PVC Pipe 1/2 inch"
  faster than `17`.
- **Reduced visual noise** — Raw numeric IDs take up space and attention
  without aiding task completion.
- **Better information hierarchy** — Screen real estate is used for columns
  users actually need: names, dates, quantities, statuses, amounts.
- **Improved scanability** — Tables with fewer columns are easier to read on
  both desktop and mobile.

## What to Remove

Any column defined as:

```js
{ key: "productId", header: "#" }
{ key: "saleId", header: "#" }
{ key: "customerId", header: "#" }
```

etc. — where `header` is `"#"` and the value is a raw database ID.

## What to Keep

- **Business references** — e.g., `RS-12345`, `WS-678`, `DL-42` (formatted sale/delivery
  references that combine a type prefix with the ID).
- **`referenceNo`** fields — user-entered payment/method references.
- **Columns used for internal logic** — IDs used as `row.key`, route params,
  action callbacks. These stay in the data; only the visual column is removed.

## Tables Updated

| Page | Column Removed | Data Key Retained |
|------|---------------|-------------------|
| DashboardPage | productId `#` (low stock) | `row.productId` for navigation |
| DashboardPage | saleId `#` (pending orders) | `row.saleId` for navigation |
| DashboardPage | customerId `#` (balances) | `row.customerId` for navigation |
| DashboardPage | returnId `#` (recent returns) | `row.returnId` for navigation |
| DashboardPage | deliveryId `#` (pending deliveries) | `row.deliveryId` for navigation |
| DashboardPage | issueId `#` (material issues) | `row.issueId` for navigation |
| ReportsPage | 15 `#`/`Sale #` columns across 13 reports | IDs remain in API responses |
| PaymentsPage | paymentId `#` (inline table) | `payment.paymentId` as key |
| SalesReturnsPage | saleId `#` (sales picker) + returnId `#` + Sale ID | `sale.saleId`, `ret.returnId` as keys |
| MaterialIssuesPage | issueId `#` | `issue.issueId` as key |
| DeliveriesPage | saleId `#` (sales picker) + deliveryId `#` + Sale ID | IDs retained as keys |
| GoodsReceivingPage | receiptId `#` | `receipt.receiptId` as key |
| ExternalProcurementsPage | procurementId `#` | `procurement.procurementId` as key |

## Internal Preservation

After removing a column, the underlying data object still contains the ID and
all IDs remain available for:

- **Routing**: `navigate(`/products/${row.productId}`)`
- **API calls**: `apiRequest(`/products/${row.productId}`)`
- **Editing/deleting**: `updateProduct(row.productId, data)`
- **Form submissions**: hidden fields still use IDs
- **Row keys**: `<tr key={row.productId}>`

## Empty State colSpan

When removing a column from an inline table, verify that `colSpan` values on
empty-state rows still match the actual number of columns. Tables without `#`
columns were already correct and were not changed.

## Verification Checklist

- [x] 0 ESLint errors (`npx eslint server/ client/src/`)
- [x] Build succeeds (`npm run build`)
- [x] All 72 server tests pass (`node --test`)
- [x] `check_loading.js` passes for 18 pages
- [x] Manual test: SalesPage loads dashboard summary, auth profile, sales list
- [x] Wholesale order creation with payment succeeds (201/201)
- [x] View/Edit/Delete actions still navigate to correct records
