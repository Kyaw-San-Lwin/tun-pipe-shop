# Sales Flow Design (`docs/design/sales-flow.md`)

ASCII flow diagrams for the three core sales workflows. These map to the
implemented pages and backend endpoints.

## Retail sale

```
Sales (/sales)
   --> [New Retail Sale]  (RetailSalesPage  /sales/retail/new)
         |
         |  Search products...            (recognition: stock + warehouse shown)
         |  Add to sale                    (qty, unit resolved from PricingRule)
         |  [Out of stock] -> [Request stock] -> external procurement
         |
         v
       Cart (sticky summary)
         Order Summary: Subtotal | Adjustment (-N MMK) | Final Total
         Payment: Method | Amount | Change
         [Complete Sale]  --> POST /sales { saleType:"Retail", customerId:null, items[] }
           |
           v
       Receipt view
         "Retail sale completed successfully."
         [View Sale]  (SaleDetail /sales/retail/:id)
         [Print Voucher]
         [New Retail Sale]
```

## Wholesale order

```
Sales (/sales)
   --> [New Wholesale Order]  (WholesaleOrderPage /sales/wholesale/new)
         |  Step 1: Customer  (Wholesale only; shows outstanding balance)
         |  Step 2: Products   (wholesale price; add lines; qty/unit)
         |  Step 3: Review     (customer + lines + fulfilment snapshot + adjustment + total)
         |  Step 4: Payment    (optional; customer-level; <= outstanding balance)
         |  Step 5: Confirmation
         |      [Place Order] -> POST /sales { saleType:"Wholesale", customerId, items[] }
         |                       (+ POST /payments if partial payment recorded)
         v
       Order created
         "Wholesale order WO-XXXX created successfully."
         [View Order] -> WholesaleOrderPage (now SaleDetail /sales/wholesale/:id)
         [Print Voucher]
         [Record Payment]   (opens payment entry; customer pre-selected)
         [Create Delivery]
```

## Sales return (from Sale Detail)

```
Sale Detail (/sales/:type/:id)
   --> Items tab -> [Create Sales Return]
         |
         |  (pre-filled: sale + sold items)
         |  For each line: Sold | Already returned | Returnable | Qty
         |  Reason: text
         |  [Return quantity cannot exceed returnable quantity of N]
         v
       [Complete Return] -> POST /sales-returns { saleId, items[], reason, totalAmount }
         |  (backend restores inventory to the matching warehouse, FIFO)
         v
       "Sales return completed successfully."
       -> updated Sale Detail (Returns tab + inventory restored)
```

## Delivery (from Sale Detail / Order)

```
Sale Detail
   --> [Create Delivery]
         |  Pre-fill: sale, customer, address
         |  Vehicle Type | Deliver By (name) | Qty | Date | Status
         |  POST /deliveries { saleId, deliveryAddress, deliveredQuantity, ... }
         v
       Delivery created  -> listed in Deliveries tab + /deliveries
         |  UPDATE status: Pending -> In Progress -> Delivered
         v
       Multiple deliveries shown separately; ordered/delivered/remaining.
```

## Notes / business rules

- Wholesale order = a `Sale` row with `saleType='Wholesale'`; there is no
  `order` table.
- Inventory deduction is automatic across warehouses (FIFO) at `createSale`.
- Payments are customer-level (`/payments` keyed by `customerId`).
- `actualLength` is supported on `sale_item` for length-based pipe sales.
- **Discount**: a sale-level `sale.discount` column (migration `005`) records a
  total reduction. The frontend sends `discount` (MMK); the backend computes
  `totalAmount = SUM(qty*unitPrice) − discount`.
- **Customer-specific wholesale pricing**: supported via `pricing_rule.customerId`
  (migration `005`, NULL = general rule). The frontend resolves the
  customer-specific `WholesaleFixed` rule first, falling back to the general rule.
