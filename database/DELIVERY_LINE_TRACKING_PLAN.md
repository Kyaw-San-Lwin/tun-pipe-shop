# Delivery line tracking plan

## Current behavior and limitation

`delivery` stores one integer `deliveredQuantity` per sale and shipment. `sale_item` stores product, unit, and ordered quantity, but there is no relationship from a delivery to a sale line. The existing delivery forms total quantities across lines, so a mixed-unit order can be recorded as an ambiguous aggregate. Existing rows cannot be safely distributed across lines from these columns.

## New data model

- Keep `delivery` as the shipment header for date, address, status, carrier/vehicle, and assignee.
- Add `delivery_item`, linked to both its shipment and `sale_item`, with product/unit foreign keys, a line quantity, and an ordered-quantity snapshot. A shipment may contain several lines; a sale line may appear in several shipments.
- Widen the header aggregate quantity to three decimal places so it can equal the exact sum of line quantities for mixed-unit shipments. Existing integer values remain numerically unchanged.
- Add a user-scoped `delivery_idempotency` table with unique key, request hash, response status/body, sale, and delivery association. Claim, shipment, lines, and replay response commit in one transaction.

## API and concurrency

- `POST /api/deliveries` requires `Idempotency-Key` and `items: [{ saleItemId, quantity }]`; quantity is positive and limited to the sale line's configured three decimal places.
- `GET /api/deliveries/sales/:saleId/lines` returns product/unit, ordered quantity, delivered quantity, active reserved quantity, remaining quantity, and any unallocated legacy aggregate.
- Each create and status change locks the parent sale row before shipment/line rows. That serializes capacity checks for the order. Pending and In Transit quantities reserve capacity; Failed shipments release it; only Delivered shipments count toward delivered-to-date and completed delivery status.
- Request retries with the same user/key and payload replay the saved response. A changed payload conflicts. Over-delivery returns a conflict and rolls back.

## Legacy handling and status

- Do not update or backfill existing delivery records. A delivery row with positive aggregate quantity and no `delivery_item` rows is returned as `legacyUnallocated`.
- If an order has a positive unallocated legacy quantity, line-level delivery creation is blocked. Its displayed status is “Legacy deliveries unallocated”; the system does not claim a line-level remainder or completion for that order.
- No manual reconciliation endpoint is included in this change. Assigning units/products requires source documents and an audited, separately authorized process; no safe allocation can be inferred from the current schema.
- For orders without unallocated legacy quantities: all lines delivered means Delivered; some delivered means Partially Delivered; otherwise active shipment states determine Pending/In Transit, and no shipment means Not Assigned.

## Migration and rollback

Use additive migration `0007_delivery_line_tracking.sql`; do not edit the baseline or transform historical quantities. The only type change widens the existing integer to a compatible unsigned decimal range without changing its stored numeric values. The migration is applied only after the test database is explicitly verified. MySQL DDL is not transactional; rollback is not automated because dropping line history/idempotency data would be destructive. A reviewed backup and manual schema/data export would be required before any rollback.
