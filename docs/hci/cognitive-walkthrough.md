# Cognitive Walkthrough Protocol

## Purpose

This document defines the cognitive walkthrough protocol used to evaluate the two critical business workflows in the Tun Pipe Shop application. The walkthrough follows standard HCI principles and is designed to be completed by a single evaluator or in a small group.

## Walkthrough Principles

For each step in the workflow, the evaluator answers four questions:

1. **Is the correct action obvious?** — Does the interface make the next action clear?
2. **Is the action available?** — Can the user find and access the action?
3. **Will the user understand the system response?** — Does the feedback confirm the action was received?
4. **Does the user know what to do next?** — Is the next step clearly indicated?

These questions align with the cognitive walkthrough method (Wharton, Lewis, & Bowers 1994) and map to Nielsen's heuristics for visibility and feedback.

---

## WALKTHROUGH 1: Product Search → Availability Check

**Scenario:** A staff member needs to find a product, identify where it is stored, and check whether enough stock is available across warehouses.

### Steps and Evaluation Questions

| Step | Action | Q1: Obvious? | Q2: Available? | Q3: Understandable? | Q4: Knows next step? |
|------|--------|--------------|----------------|---------------------|----------------------|
| 1 | Navigate to Product Search page | | | | |
| 2 | Enter product name or ID in search field | | | | |
| 3 | Observe search results table | | | | |
| 4 | Identify product from results | | | | |
| 5 | Click "Check availability" button | | | | |
| 6 | Read warehouse/quantity/status table | | | | |
| 7 | Interpret stock status badge colours | | | | |
| 8 | Read total available quantity | | | | |
| 9 | Read pricing rules | | | | |

### Evaluation Notes

- **Search discoverability**: The search field has a visible label "Search products" and placeholder "Enter product name or ID". The label is always visible (H6 — Recognition over recall).
- **Result visibility**: Search results display product name, category, status badge, and an "Check availability" action button (H1, H6).
- **Loading feedback**: While searching, a `<LoadingState>` spinner is displayed (H1).
- **Empty state**: When no results are found, an `<EmptyState>` with "No products found" and descriptive message is shown (H1, H9).
- **Warehouse visibility**: The availability table shows warehouse name, unit, available quantity, and stock status badge for each location (H6 — Recognition over recall, previously this required memory of where stock was stored).
- **Status interpretation**: Stock status uses `<StatusBadge type="availability">` with colour coding: green (Available), amber (Low Stock), red (Out of Stock) (H1, H6).
- **Pricing visibility**: Active pricing rules are shown below availability with clear "Retail"/"Wholesale"/"Markup" labels (H2 — Match between system and real world).
- **Unit mismatch warning**: When a product has incompatible units across warehouses, an amber warning message explains why total availability cannot be calculated (H1, H9).

---

## WALKTHROUGH 2: Wholesale Order → Payment → Delivery

**Scenario:** A staff member creates a wholesale order for a customer, records a payment, and tracks the delivery status.

### Steps and Evaluation Questions

| Step | Action | Q1: Obvious? | Q2: Available? | Q3: Understandable? | Q4: Knows next step? |
|------|--------|--------------|----------------|---------------------|----------------------|
| 1 | Navigate to Sales page | | | | |
| 2 | Select "Wholesale Sale" tab | | | | |
| 3 | Select a wholesale customer | | | | |
| 4 | Add product line(s) with quantities | | | | |
| 5 | Read calculated total | | | | |
| 6 | Click "Create Sale" button | | | | |
| 7 | Read confirmation message with sale # and total | | | | |
| 8 | Navigate to Payments page | | | | |
| 9 | Record payment for the sale's customer | | | | |
| 10 | Read payment status badge | | | | |
| 11 | Navigate to Deliveries page | | | | |
| 12 | Read delivery status | | | | |

### Evaluation Notes

- **Sale type selection**: Retail/Wholesale toggle uses shared `<Button>` components with clear labels (H4 — Consistency).
- **Customer selection**: Wholesale mode shows a visible `<Select>` with label "Customer" listing all wholesale customers (H6 — Recognition over recall).
- **Product entry**: Dynamic table with product dropdown, unit, quantity, and auto-calculated unit price (H6).
- **Total calculation**: Subtotals and total are calculated and displayed in real-time (H1 — Visibility of system status).
- **Submission feedback**: On success, an `<Alert type="success">` shows the sale ID and total amount (H1, H9).
- **Payment recording**: Payments page has a form with customer, amount, method, and status fields (H2 — Match with real world).
- **Payment status**: Payment status displayed as `<StatusBadge>` in the table (H1 — Visibility).
- **Delivery tracking**: Deliveries page shows delivery status as `<StatusBadge>` with a status update `<select>` constrained to valid transitions (H5 — Error prevention).
- **Error handling**: All pages show inline `<Alert type="error">` for API failures with clear error messages (H9 — Help users recognise, diagnose, and recover from errors).

---

## Walkthrough Completion

After completing both walkthroughs, record findings in `docs/hci/data/cognitive-walkthrough.csv`. Each cell in the Q1–Q4 columns should be marked Y (Yes), N (No), or P (Partially), with notes on any issues discovered.
