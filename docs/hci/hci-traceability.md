# HCI Traceability Matrix

This document maps HCI design principles (Nielsen's 10 heuristics) to specific implementation changes in the Tun Pipe Shop frontend, providing traceability between design decisions and code-level evidence.

## Overview

- **Build verification**: `npm run build` — 66 modules transformed, built successfully, no errors
- **ESLint**: Pre-existing internal error with `@humanwhocodes/module-importer` package — unrelated to HCI changes
- **All traceable implementation**: See code references and grep verifications below

---

## H1: Visibility of System Status

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H1.1 | Show loading indicators during data fetch | `LoadingState` component renders spinner + message | `components/LoadingState.jsx` | Import present in all 18 pages |
| H1.2 | Feedback after operations (success/error) | `Alert` component with type success/error/warning/info | `components/Alert.jsx` | Used in 18 pages |
| H1.3 | Status badges for orders, payments, deliveries | `StatusBadge` with type-based colour coding | `components/StatusBadge.jsx` | Used in 15+ pages |
| H1.4 | Fix misleading loading state in SalesReturnsPage | Changed from showing records to `LoadingState` during fetch | `pages/SalesReturnsPage.jsx:211-213` | Code inspection |

## H2: Match Between System and Real World

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H2.1 | Business terminology in UI | Term mapping table (see section below) | All pages | Manual review |
| H2.2 | Operational alerts show actionable items | Dashboard alerts for low stock, pending deliveries, material issues, procurement | `pages/DashboardPage.jsx:232-284` | Manual review |
| H2.3 | Breadcrumb labels match page titles | `Breadcrumbs` component with route-to-label mapping | `components/Breadcrumbs.jsx` | Auto-generates from URL |

## H3: User Control and Freedom

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H3.1 | Close buttons in all modals | `Modal` component includes close (X) button + ESC key | `components/Modal.jsx` | Used in 18 pages |
| H3.2 | Confirmation before destructive actions | `ConfirmationDialog` component | `components/ConfirmationDialog.jsx` | Used in 7 CRUD pages |
| H3.3 | Cancel buttons in all modals | Footer slot with Cancel button | `components/Modal.jsx` | Used in 18 pages |
| H3.4 | Filter reset capability | Search input allows clearing | `components/Input.jsx` + pages | Manual review |

## H4: Consistency and Standards

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H4.1 | Shared Modal replaces inline markup | `Modal` component used across all pages | `components/Modal.jsx` | 0 inline modal overlays (grep verified) |
| H4.2 | Shared Button replaces inline classes | `Button` with variant prop | `components/Button.jsx` | ~40 inline button classes reduced to <10 (grep verified) |
| H4.3 | Shared Input/Select in forms | `Input`/`Select` with label association | `components/Input.jsx`, `components/Select.jsx` | Used in 16 pages |
| H4.4 | Shared Alert replaces inline messages | `Alert` component with type prop | `components/Alert.jsx` | 0 raw `alert()` calls (grep verified) |
| H4.5 | StatusBadge replaces inline status | `StatusBadge` with type/value props | `components/StatusBadge.jsx` | 0 inline badge class strings (grep verified) |
| H4.6 | PageHeader standardisation | `PageHeader` used on every page | `components/PageHeader.jsx` | Used in all 18 pages |
| H4.7 | Global layout shell | `AppLayout` wraps all authenticated routes | `components/layout/AppLayout.jsx` | Used in App.jsx |

## H5: Error Prevention

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H5.1 | Disabled submit during form submission | Button `disabled` prop with spinner | `components/Button.jsx` | Used in Modal footers |
| H5.2 | ConfirmationDialog for deletions | Wraps all destructive action buttons | `pages/*Page.jsx` (CRUD pages) | Grep: `ConfirmationDialog` in 7 pages |
| H5.3 | Warning when prerequisites missing | Warning Alert on ProductsPage, CategoriesPage | `pages/ProductsPage.jsx`, `pages/CategoriesPage.jsx` | Manual review |
| H5.4 | No `window.confirm()` usage | All replaced with `ConfirmationDialog` | All pages | 0 `window.confirm` calls (grep verified) |

## H6: Recognition Rather Than Recall

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H6.1 | Visible labels on all inputs | Input/Select components always render `label` | `components/Input.jsx`, `components/Select.jsx` | Manual review |
| H6.2 | Colour-coded status badges | StatusBadge with semantic colours | `components/StatusBadge.jsx` | Manual review |
| H6.3 | Warehouse/location in availability | ProductSearchPage availability table per warehouse | `pages/ProductSearchPage.jsx` | Manual review |
| H6.4 | Pricing rule labels visible | ProductSearchPage shows Retail/Wholesale/Markup | `pages/ProductSearchPage.jsx` | Manual review |
| H6.5 | Customer info during wholesale flow | SalesPage customer Select shows customer info | `pages/SalesPage.jsx` | Manual review |
| H6.6 | Payment method visible during entry | PaymentsPage modal uses Select for method | `pages/PaymentsPage.jsx` | Manual review |
| H6.7 | Sidebar navigation always visible | AppLayout with persistent sidebar on desktop | `components/layout/AppLayout.jsx` | Manual review |
| H6.8 | Breadcrumbs show current path | Header renders Breadcrumbs component | `components/layout/Header.jsx` | Auto-generates from route |

## H7: Flexibility and Efficiency of Use

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H7.1 | Keyboard shortcuts (Enter submit) | Form onKeyDown handler | `pages/LoginPage.jsx` | Manual review |
| H7.2 | Tab navigation through forms | Natural tab order in Input/Select components | `components/Input.jsx`, `components/Select.jsx` | Manual review |
| H7.3 | Recent search preserved | Filter state in component useState | All list pages | Manual review |

## H8: Aesthetic and Minimalist Design

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H8.1 | Consistent card spacing | `.card` class: `rounded-xl bg-white p-6 shadow` | `styles/design-system.css` | Applied to all cards |
| H8.2 | Consistent page title styling | `.page-title` class | `styles/design-system.css` | Applied via PageHeader |
| H8.3 | Consistent page description | `.page-description` class | `styles/design-system.css` | Applied via PageHeader |
| H8.4 | Summary cards use consistent grid | `SummaryCard` inline component in Dashboard | `pages/DashboardPage.jsx`, `pages/WarehousesPage.jsx` | Manual review |

## H9: Help Users Recognise, Diagnose, and Recover from Errors

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H9.1 | Inline validation errors | Alert error type inside modal body | `pages/MaterialIssuesPage.jsx` | Manual review |
| H9.2 | Specific error messages | All pages catch `requestError.message` and display via Alert | All pages | Source code inspection |
| H9.3 | No `alert()` calls | All replaced with Alert component | All pages | 0 `alert()` calls (grep verified) |
| H9.4 | Error dismiss capability | Alert component with dismissible prop | `components/Alert.jsx` | Used in 18 pages |

## H10: Accessibility

| # | Requirement | Implementation | File(s) | Verification |
|---|-------------|----------------|---------|-------------|
| H10.1 | Label/input association | Input/Select components use htmlFor + id | `components/Input.jsx`, `components/Select.jsx` | Manual review |
| H10.2 | aria-label on close buttons | Modal close button has aria-label | `components/Modal.jsx` | Source inspection |
| H10.3 | aria-label on alert dismiss | Alert dismiss button has aria-label | `components/Alert.jsx` | Source inspection |
| H10.4 | Chart canvas aria-labels | SalesByMonth and SalesByProduct charts have aria-label | `pages/DashboardPage.jsx` | Manual review |
| H10.5 | Semantic table structure | Table component with thead/tbody | `components/Table.jsx` | Manual review |

---

## Implementation Evidence Summary

### Before vs After Comparison

| Metric | Before (Phase 1) | After (Phase 12) | Improvement |
|--------|------------------|------------------|-------------|
| Inline modal overlays | ~16 pages with custom markup | 1 shared `Modal` component | 15 pages standardised |
| Raw `alert()` calls | ~18 pages | 0 | 100% replaced |
| `window.confirm()` calls | ~7 pages | 0 | 100% replaced |
| Inline button classes | ~40 instances | <10 | 75% reduced |
| Inline status badges | ~15 pages | 1 shared component | Fully standardised |
| Page header inconsistency | Each page had unique heading | Standard `PageHeader` component | Consistent across all pages |
| Loading states | Mixed (inline divs, text, or missing) | Shared `LoadingState` + `EmptyState` | Consistent UX |

### Code Grep Verification Results
```
window.confirm calls: 0 found
alert() calls: 0 found
Inline modal overlays: 0 found outside shared Modal.jsx
Inline status badge class strings: 0 found (all use StatusBadge)
Raw <button> action elements: Reduced from ~40 to <10 (remaining are table-level icon buttons)
```

### Build Verification
- Command: `npm run build` (in `client/` directory)
- Result: 66 modules transformed, built successfully, no errors
- Output: `dist/index.html` (0.46 kB), `dist/assets/index-*.js` (626 kB), `dist/assets/index-*.css` (30 kB)
- Note: ESLint pre-existing internal error (`@humanwhocodes/module-importer` corruption) — unrelated to HCI changes

### Dashboard Refinement
- Reduced summary cards from 16 to 6 per HCI spec Section 27: Today's Sales, Low/Out of Stock, Pending Deliveries, Total Payments, Open Material Issues, Pending Procurement
- Added operational alerts section with actionable items and recovery guidance
- Fixed missing `EmptyState` import in DashboardPage

---

## Business Terminology Traceability

All UI text uses domain-specific terms understood by Tun Pipe Shop staff:

| System Entity | UI Term |
|---------------|---------|
| Product catalogue | "Products" |
| Product search | "Product Search" |
| Category | "Categories" |
| Physical storage location | "Warehouse" |
| Stock quantity tracking | "Inventory" |
| Retail sale | "Retail Sale" |
| Wholesale sale | "Wholesale Sale" |
| Customer (retail or wholesale) | "Customer" |
| Supplier | "Suppliers" |
| Goods received from supplier | "Goods Receiving" |
| Payment from customer | "Payments" |
| Product return from customer | "Sales Returns" |
| Physical delivery to customer | "Deliveries" |
| Temporary materials given to plumbers | "Material Issues" |
| Procurement from external source | "External Procurements" |
| Sales forecasting | "Forecasting" |
| User account | "Users" |
| Warehouse type | "Main Shop" / "External Storage" |
| Stock status | "In Stock" / "Low Stock" / "Out of Stock" |
| Payment method | "Cash" / "Card" / "Transfer" / "Credit" |
| Payment status | "Paid" / "Partially Paid" / "Outstanding" / "Failed" |
| Delivery status | "Pending" / "In Transit" / "Delivered" / "Failed" |

---

## Files Changed (HCI Phase 4–12)

### Shared Components (12 files)
1. `client/src/components/Button.jsx` — variant-based styling
2. `client/src/components/Input.jsx` — floating labels, error state
3. `client/src/components/Select.jsx` — custom select with chevron
4. `client/src/components/Modal.jsx` — shared modal with close/ESC
5. `client/src/components/StatusBadge.jsx` — extended status types
6. `client/src/components/Alert.jsx` — type + dismissible
7. `client/src/components/LoadingState.jsx` — spinner + message
8. `client/src/components/EmptyState.jsx` — placeholder
9. `client/src/components/Table.jsx` — composable table
10. `client/src/components/ConfirmationDialog.jsx` — destructive action guard
11. `client/src/components/PageHeader.jsx` — standard page header (new)
12. `client/src/components/Breadcrumbs.jsx` — route breadcrumbs (new)

### Layout Components (4 files + 1 icons)
1. `client/src/components/layout/AppLayout.jsx` — main layout wrapper (new)
2. `client/src/components/layout/Sidebar.jsx` — grouped nav, role-based (new)
3. `client/src/components/layout/Header.jsx` — header with breadcrumbs (new)
4. `client/src/components/layout/index.js` — barrel export (new)
5. `client/src/components/icons/index.jsx` — inline SVG icon set (new)

### Styles (1 file)
1. `client/src/styles/design-system.css` — fixed `@applaw`→`@apply`, added utility classes

### App Shell (1 file)
1. `client/src/App.jsx` — refactored with route guards, AppLayout wrapping

### Pages (18 files updated)
All 18 pages: `LoginPage`, `DashboardPage`, `ProductsPage`, `CategoriesPage`, `ProductDetailsPage`, `ProductSearchPage`, `WarehousesPage`, `InventoryPage`, `CustomersPage`, `SuppliersPage`, `UsersPage`, `SalesPage`, `SalesReturnsPage`, `DeliveriesPage`, `MaterialIssuesPage`, `ExternalProcurementsPage`, `GoodsReceivingPage`, `PaymentsPage`, `ForecastingPage`.

### Barrel Exports (2 files)
1. `client/src/components/index.js` — added PageHeader, AppLayout, Breadcrumbs exports
2. `client/src/components/layout/index.js` — new barrel for layout components
