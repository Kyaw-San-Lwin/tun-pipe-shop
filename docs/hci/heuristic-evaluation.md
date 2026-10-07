# HCI Heuristic Evaluation

## Purpose

This document records a structured evaluation of the Tun Pipe Shop web application against Jakob Nielsen's 10 usability heuristics. Each application page is reviewed to identify HCI issues, map them to the relevant heuristic, and document the implementation change made to address them.

## Evaluation Scope

The following pages and routes were identified during codebase audit:

| # | Page | Route | Primary User |
|---|------|-------|--------------|
| 1 | Login | `/login` | Owner, Staff |
| 2 | Dashboard | `/` | Owner, Staff |
| 3 | Categories | `/categories` | Owner |
| 4 | Products | `/products` | Owner |
| 5 | Product Details | `/products/:id` | Owner |
| 6 | Product Search | `/product-search` | Owner, Staff |
| 7 | Customers | `/customers` | Owner, Staff |
| 8 | Suppliers | `/suppliers` | Owner |
| 9 | Warehouses | `/warehouses` | Owner |
| 10 | Inventory | `/inventory` | Owner, Staff |
| 11 | Sales | `/sales` | Owner, Staff |
| 12 | Goods Receiving | `/goods-receiving` | Owner, Staff |
| 13 | Payments | `/payments` | Owner, Staff |
| 14 | Sales Returns | `/sales-returns` | Owner, Staff |
| 15 | Deliveries | `/deliveries` | Owner, Staff |
| 16 | Material Issues | `/material-issues` | Owner, Staff |
| 17 | External Procurements | `/external-procurements` | Owner, Staff |
| 18 | Users | `/users` | Owner |

## Evaluation Procedure

1. **Page-by-page inspection**: Each page was read and analysed for heuristic violations.
2. **Nielsen's 10 Heuristics** were used as the evaluation framework (see reference table below).
3. **Severity scale** was applied:
   - 1 = Cosmetic (minor visual or terminological issue)
   - 2 = Minor (causes minor usability friction)
   - 3 = Major (causes significant task difficulty or errors)
   - 4 = Critical (blocks task completion or causes data loss)

### Nielsen's 10 Heuristics

| Heuristic | Description |
|-----------|-------------|
| H1 | Visibility of system status |
| H2 | Match between system and real world |
| H3 | User control and freedom |
| H4 | Consistency and standards |
| H5 | Error prevention |
| H6 | Recognition rather than recall |
| H7 | Flexibility and efficiency of use |
| H8 | Aesthetic and minimalist design |
| H9 | Help users recognise, diagnose, and recover from errors |
| H10 | Help and documentation |

## Findings

> **Note:** The findings below document implementation-level observations verified through
> source-code inspection and build verification. User-perceived improvements are to be
> recorded after formal usability testing (see `usability-results-template.md`).

### Product Search Page (`/product-search`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Search input had only a placeholder label, no visible text label — relied on user recall of the field's purpose | H6 | 2 | Added visible `<label>` via shared `<Input>` component with `label="Search products"` | "Search products" label always visible; placeholder retained for format hint |
| 2 | Product status in search results shown as raw text, not visually scannable | H1 | 2 | Replaced raw `{product.status}` text with `<StatusBadge status={product.status} />` | Status rendered as consistent colour-coded badge |
| 3 | Search loading state was an inline `<p>` tag with non-standard styling | H4 | 1 | Replaced with shared `<LoadingState>` component | Consistent spinner and text styling across all loading states |

### Product Details Page (`/products/:id`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Product status shown as raw text in page header | H1 | 2 | Replaced `{product.status}` with `<StatusBadge status={product.status} />` | Status visible as colour-coded badge |
| 2 | Modal forms used inline `<label><input className="input" /></label>` markup, inconsistent with shared components | H4 | 2 | Replaced with `<Input>` and `<Select>` shared components | Consistent label/input association and styling |
| 3 | Table action buttons used raw `<button>` with inline classes | H4 | 1 | Replaced with `<Button variant="ghost">` and `<Button variant="destructive">` | Consistent action button styling across all pages |

### Goods Receiving Page (`/goods-receiving`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Receipt status shown as raw text in detail modal | H1 | 2 | Replaced `{receipt.status}` with `<StatusBadge status={receipt.status} />` | Status visible as colour-coded badge |
| 2 | Modal forms used inline form elements instead of shared components | H4 | 2 | Replaced with `<Input>` and `<Select>` shared components | Consistent form field styling and label association |
| 3 | View button used raw `<button>` with inline classes | H4 | 1 | Replaced with `<Button variant="ghost">` | Consistent action button styling |

### Sales Page (`/sales`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Tab toggle buttons for Retail/Wholesale used raw `<button>` with inline conditional classes | H4 | 2 | Replaced with shared `<Button>` component using `variant="primary"` / `variant="secondary"` | Consistent tab button styling with focus ring |
| 2 | Wholesale customer select used inline `<select>` instead of shared `<Select>` | H4 | 2 | Replaced with `<Select>` component | Consistent label association and styling |

### Sales Returns Page (`/sales-returns`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | `SaleSelectionList` displayed `<LoadingState>` with text "No completed sales available." when loadingSales was true — misleading because the list was not actually loading, it was empty | H1 | 3 | Split into proper loading and empty states: `<LoadingState>` for actual loading, `<EmptyState>` for no matching results | Loading spinner only appears during actual data fetching; empty state shows descriptive message |

### Categories, Customers, Suppliers, Warehouses, Users, Products Pages

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Modal forms used inline `<label><input className="input" /></label>` instead of shared `<Input>` and `<Select>` | H4 | 2 | Replaced all inline form elements with shared `<Input>` and `<Select>` components | Consistent form field styling, label association, and error display |
| 2 | Table action buttons (Edit, Deactivate) used raw `<button>` with inline classes | H4 | 1 | Replaced with `<Button variant="ghost">` for Edit and `<Button variant="destructive">` for Deactivate | Consistent action button styling with colour-coded destructive actions |
| 3 | (Categories, Products) No warning shown when prerequisites missing for creating records | H5 | 2 | Added `<Alert type="warning">` for Categories (no active categories) and Products (no categories) | Users receive clear guidance before attempting to create records |

### Login Page (`/login`)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Password field label was not associated with the input via `htmlFor`/`id` — accessibility issue for screen readers | H10 | 2 | Added `htmlFor="password"` to label and `id="password"` to input | Screen readers can now programmatically associate the label |

### Payments, External Procurements, Inventory, Material Issues Pages

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
| 1 | Modal forms used inline form elements instead of shared components | H4 | 2 | Replaced with `<Input>` and `<Select>` shared components | Consistent form field styling and label association |
| 2 | Material Issues modal used `<Alert>` without dismissible handler for inline validation errors | H9 | 2 | Alert is non-dismissible (appropriate for inline form validation) — documented as intentional design | Inline validation errors shown with clear messaging |

### Dashboard Page (`/`)

_Note: Dashboard page was already using shared `<Alert>`, `<LoadingState>`, and `<StatusBadge>` components before the current implementation phase._

## Evaluation Template

For future evaluators, use the following template for each page:

```markdown
### [Page Name] (route)

| # | Problem / Issue | Nielsen Heuristic | Severity | Change Made | Before → After Result |
|---|-----------------|-------------------|----------|-------------|-----------------------|
|   |                 |                   |          |             |                       |
```

### Severity Scale Details

- **1 — Cosmetic**: Does not impede task completion; purely visual or terminological.
- **2 — Minor**: Causes minor friction or momentary confusion; task can be completed.
- **3 — Major**: Significantly increases task time or error likelihood; may cause task abandonment.
- **4 — Critical**: Prevents task completion entirely or causes data loss.

## Structured Data

Findings are also recorded in structured CSV format at `docs/hci/data/heuristic-findings.csv` for analysis and reporting.
