# Sales UI/UX Design (hci)

**Frontend:** React + Vite + Tailwind CSS v4
**Backend:** Express.js / MySQL (`/api/*` routes, JWT auth)
**Design tokens:** `client/src/styles/design-system.css`

This document records the Sales frontend design, the HCI reasoning behind each
decision, and the alignment between the spec and the actual backend contracts.
It is referenced by engineers and reviewers (HCI principle mapping in §61 of
the task spec).

---

## 1. Sales UI objectives

- **Fast for experienced staff** — keyboard-focused search, sticky live total,
  one-click add, double-submission prevention.
- **Understandable / low cognitive load** — information that the staff would
  otherwise have to remember is always visible (stock, warehouse, price, unit,
  balance, statuses).
- **Recognition over recall** (spec §2) — warehouse locations, customer info,
  outstanding balance, payment/delivery/order status are shown inline, never
  hidden behind a click.
- **Consistent** — uses only the shared component library.
- **Error-resistant** — specific, inline validation messages; disable-while-saving.
- **Business-realistic** — never forces "one product = one unit = one warehouse".

---

## 2. Current pages / routes

| Route | Page | Purpose |
|-------|------|---------|
| `/sales` | SalesPage | Entry point: today's sales + quick actions |
| `/sales/retail/new` | RetailSalesPage | POS-style retail sale |
| `/sales/retail` | RetailSalesListPage | Retail sale history |
| `/sales/wholesale/new` | WholesaleOrderPage | Wholesale order (customer→products→review→payment→confirm) |
| `/sales/wholesale` | WholesaleOrdersPage | Wholesale order list |
| `/sales/:type/:id` | SaleDetailPage | Sale detail (Overview/Items/Payments/Deliveries/Returns/Fulfilment) |
| `/payments` | PaymentsPage | Customer payment list |
| `/sales-returns` | SalesReturnsPage | Return list + ad-hoc return creation |
| `/deliveries` | DeliveriesPage | Delivery list |

> **Backend fact (must not be changed):** there is **no separate Order entity**.
> A wholesale order is a `Sale` with `saleType = 'Wholesale'`. Inventory is
> deducted across warehouses (FIFO) at sale creation. Payments are
> **customer-level** (`/payments` keyed by `customerId`), not per sale.

---

## 3. Retail sales structure

Page: `/products/retail/new`

Desktop POS two-column layout (spec §6):

```
┌─ Product Search ──────────────────┬─ Current Sale ───────────┐
│ Search products...               │ Items                   │
│ [Product] [Units] [Price] [Stock]│  Product  Qty Unit Price │
│   (per-warehouse stock visible)  │  Subtotal                │
│                                  │ Order Summary           │
│                                  │  Subtotal               │
│                                  │  Adjustment (-100 MMK)  │
│                                  │  Final Total            │
│                                  │ Payment                 │
│                                  │  Method  Amount         │
│                                  │ [Complete Sale]         │
└──────────────────────────────────┴─────────────────────────┘
```

- Left column: product search + results with **per-warehouse stock** (spec §11).
- Right column: live cart, sticky summary, payment, complete action.
- Retail is a walk-in; no mandatory customer (spec §19).

---

## 4. Wholesale order structure

Page: `/sales/wholesale/new`

Stepper (spec §25):

1. **Customer** — select a Wholesale customer; show name, phone, delivery
   address, type, and **outstanding balance** (recognition, spec §17/28).
2. **Products** — product search + add lines at wholesale price.
3. **Review** — customer + lines + warehouse fulfilment snapshot + adjustment + total.
4. **Payment** — optional partial/full payment (customer-level).
5. **Confirmation** — place order.

A sticky right summary keeps Items count, Subtotal, Adjustment, Final Total,
Outstanding visible while scrolling (spec §57).

---

## 5. Product search

- Search by product name or code (spec §49).
- Optional filters: Category, Availability, Warehouse (spec §7).
- Results show: Product Name, SKU/code, available quantity, sales units,
  **price**, **warehouse(s)**, and a **StatusBadge** (`In Stock` / `Low Stock`
  / `Out of Stock`).
- Stock status computed from `calculateStockStatus(qty, reorderLevel)` and
  surfaced via `StatusBadge type="availability"` (spec §7, §88).

---

## 6. Product / unit selection

- Only units where `ProductUnit.isSalesUnit = true` are offered
  (`getSalesUnits` in `salesHelpers.js`); falls back to all units if none marked.
- No silent conversion — the frontend reads `conversionType`/`conversionFactor`
  but does not invent conversions (spec §9, §63).
- Price is resolved from `PricingRule` (`resolveUnitPrice`):
  - Retail → `Fixed` method
  - Wholesale → `WholesaleFixed` method
  - Falls back to any active fixed price.

---

## 7. Multi-warehouse fulfilment

- `/inventory/availability/:productId` returns a per-warehouse breakdown
  `{ warehouses: [{ warehouseId, warehouseName, unit, quantity, stockStatus, reorderLevel }], totalAvailableQuantity, totalUnit }`.
- Retail search results + line stock check show the warehouse list, not just a
  total (spec §11, §62).
- SaleDetail "Fulfilment" tab shows, per item: Requested (sold qty), the
  per-warehouse current stock after deduction, and Remaining (spec §36).
- The backend performs FIFO deduction across warehouses, so the UI does **not**
  ask staff to pick a warehouse at sale entry — it only *surfaces* the locations
  (spec §11: "preserve business rule that the owner makes the final decision").

---

## 8. Pricing

- Retail and wholesale prices are resolved from separate `PricingRule` records
  (`pricingMethod`), never mixed on one voucher (spec §16, §18).
- **Customer-specific wholesale pricing** is supported by a nullable
  `pricing_rule.customerId` column (added in migration `005`). When a wholesale
  customer is selected, the frontend resolves the customer-specific
  `WholesaleFixed` rule first, falling back to the general rule
  (`customerId IS NULL`). Staff always see the actual selling price they should
  use (spec §16, §28).
- **Discount / price reduction**: a sale-level `discount` column
  (`sale.discount`, added in migration `005`) records a total reduction. The
  frontend sends `discount` (MMK) on create; the backend computes
  `totalAmount = SUM(qty*unitPrice) − discount`. UI shows Subtotal → Reduction →
  Final Total (spec §17). Staff can still edit a line `unitPrice` directly within
  the cart; the discount is an additional convenience.

---

## 9. Payment

- Retail: cash received / change computed automatically (spec §20).
- Wholesale: optional payment at order creation; recorded **customer-level**
  via `/payments` (spec §25 backend). The UI never asks for payment > the
  customer's outstanding balance (spec §32): validation is
  `Payment amount cannot be greater than the outstanding balance.`
- Outstanding balance sourced from `/reports/outstanding-balances`
  (`customers[].outstandingBalance`).

---

## 10. Delivery

- Created from SaleDetail (spec §42). Pre-fills sale, customer, address.
- Fields: Vehicle Type, Deliver By (free-text name, no User link, spec §42),
  Delivery Date, Delivered Quantity, Address, Tracking, Carrier, Status.
- Status values: `Pending | In Transit | Delivered | Failed` (spec §43,
  from `deliveryController.js`).
- Multiple deliveries per sale are listed in the Deliveries tab (spec §37, §44).

---

## 11. Sales returns

- Entry point: SaleDetail → "Create Sales Return" (spec §40-41).
- For each sold line the UI shows: Sold, Already Returned (computed from
  existing returns on the same sale), Returnable, and a Return Quantity input.
- Validation: `Return quantity cannot exceed the remaining returnable quantity
  of N.` (spec §40).
- On complete, inventory is restored (backend `createSalesReturn`) and the
  Returns tab refreshes.
- Reason is a free-text field (backend `reason` column).

---

## 12. Error prevention

All messages are specific (spec §51, §H5):

- "Add at least one product before completing the sale."
- "Enter a quantity greater than 0."
- "Only N … are currently available at the selected location."
- "Quantity cannot exceed available stock for this unit."
- "Payment amount cannot be greater than the outstanding balance."
- "Return quantity cannot exceed the remaining returnable quantity of N."
- "Select a customer before creating a wholesale order."

---

## 13. Feedback

- Loading: `LoadingState` for every async operation; buttons show
  `Completing Sale…` / `Creating Order…` / `Recording Payment…` etc.
  (spec §52, §55).
- Success: inline `Alert type="success"` with reference + next-action links
  (spec §53).
- Error: inline `Alert type="error"`; form state preserved (spec §54).
- Double-submit prevented via disabled+label swap on primary buttons (spec §55).

---

## 14. Recognition vs recall

Always visible without extra clicks: warehouse, stock quantity + status,
unit price (retail vs wholesale), customer name + outstanding balance,
selected-unit, order total + adjustment, payment status, delivery status,
returnable quantity.

---

## 15. Accessibility

- All inputs have associated `<label>` (Input/Select wrappers).
- `aria-label` on icon-only buttons (remove ×, close, print).
- StatusBadge always includes a text label (colour is not the only indicator).
- Focus rings on interactive elements (`focus-visible:ring`).
- Tables wrapped in `overflow-x-auto` for horizontal scroll on mobile.

---

## 16. Responsive design

- Retail: 2-column grid on `lg+`, collapses to single column on mobile
  (search → cart → payment → complete, spec §58).
- Wholesale: stacked sections on mobile; sticky summary on `lg+`.
- Tables: `min-w-[...]` + `overflow-x-auto`.

---

## 17. Page transitions

- Retail: Sales → New Retail Sale → Search/Add → Cart → Payment → Complete →
  receipt view (no hard redirect; Next/New buttons).
- Wholesale: Orders → New → Customer → Products → Review → Payment →
  Confirmation → Order Detail.
- Returns: Sale Detail → Create Return → Review → Complete → updated detail.
- Payments: Sale Detail → Record Payment → updated summary.
- Delivery: Order Detail → Create Delivery → Delivery status update.

State is preserved across the wholesale step navigation; `ConfirmationDialog`
guards wholesale order placement.
