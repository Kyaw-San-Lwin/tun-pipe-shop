# Traceability Matrix

This document maps HCI principles to specific implementation changes, providing traceability between design decisions and code-level evidence.

## Principle-to-Implementation Traceability

| HCI Principle | Requirement / Description | Implementation File(s) | Verification Method |
|---------------|---------------------------|------------------------|--------------------|
| H1: Visibility of system status | Loading indicators during data fetch | `LoadingState.jsx` (shared), used in all 18 pages | Manual UI inspection + build verification |
| H1: Visibility of system status | Success/error feedback after operations | `Alert.jsx` (shared), used in all 18 pages | Manual UI inspection + build verification |
| H1: Visibility of system status | Status badges for orders, payments, deliveries | `StatusBadge.jsx` (shared), used in 15+ pages | Source code grep for `<StatusBadge>` |
| H1: Visibility of system status | Fix misleading loading state in SalesReturnsPage | `SalesReturnsPage.jsx` (lines 211-213) | Source code inspection |
| H3: User control and freedom | Cancel/Close buttons in all modals | `Modal.jsx` (shared close button + actions) | Manual UI inspection |
| H3: User control and freedom | Confirmation dialogs for destructive actions | `ConfirmationDialog.jsx` (shared), used in 7 pages | Grep for `ConfirmationDialog` |
| H4: Consistency and standards | Shared Modal replaces inline modal markup | `Modal.jsx` used in 16 pages | Grep for inline modal overlays (none found) |
| H4: Consistency and standards | Shared Button replaces inline button classes | `Button.jsx` used in all pages with actions | Grep for inline `btn-` classes in pages |
| H4: Consistency and standards | Shared Input/Select in modal forms | `Input.jsx`, `Select.jsx` used in 12 pages | Source code review |
| H4: Consistency and standards | Shared Alert replaces inline alert messages | `Alert.jsx` used in all pages | Grep for inline alert divs in pages |
| H5: Error prevention | Disabled submit buttons during form submission | `Button` with `disabled` prop, used in SalesPage, LoginPage | Source code inspection |
| H5: Error prevention | ConfirmationDialog for status deactivation | `ConfirmationDialog` in 7 CRUD pages | Grep for `ConfirmationDialog` |
| H5: Error prevention | Warning alert when prerequisites missing | `Alert type="warning"` in ProductsPage, CategoriesPage | Source code inspection |
| H6: Recognition rather than recall | Visible search field label | `Input` component with `label` prop in ProductSearchPage | Manual UI inspection |
| H6: Recognition rather than recall | Status badges with colour coding | `StatusBadge` with `type="availability"` and `type="status"` | Source code inspection |
| H6: Recognition rather than recall | Warehouse/location visible in availability table | `ProductSearchPage.jsx` availability table | Manual UI inspection |
| H6: Recognition rather than recall | Pricing rule labels (Retail/Wholesale/Markup) | `ProductSearchPage.jsx` pricing table | Manual UI inspection |
| H6: Recognition rather than recall | Customer info visible during wholesale flow | `SalesPage.jsx` customer Select, `SalesReturnsPage.jsx` sale details | Manual UI inspection |
| H6: Recognition rather than recall | Payment method/status as Select with options | `PaymentsPage.jsx` PaymentModal | Source code inspection |
| H9: Help users recognise, diagnose, recover | Inline validation errors in MaterialIssuesPage | `Alert type="error"` inside IssueModal | Manual UI inspection |
| H9: Help users recognise, diagnose, recover | Specific error messages via API error propagation | All pages catch and display `requestError.message` | Source code inspection |
| H10: Accessibility | Label/input association via htmlFor/id | LoginPage password field, all Input/Select components | Source code inspection |
| H10: Accessibility | aria-label on modal close buttons | `Modal.jsx` close button, `Alert.jsx` dismiss button | Source code inspection |

## Page-by-Page Implementation Summary

| Page | Modal Form Standardized | Action Buttons | Status Badges | Loading/Empty States | Confirmation Dialogs |
|------|------------------------|----------------|---------------|---------------------|---------------------|
| Login | N/A | Button | N/A | N/A | N/A |
| Dashboard | N/A | N/A | Implicit (charts) | Yes | N/A |
| Categories | Yes | Yes | Yes | Yes | Yes |
| Products | Yes | Yes | Yes | Yes | Yes |
| ProductDetails | Yes (2 modals) | Yes | Yes | Yes | Yes (2) |
| ProductSearch | N/A | Yes | Yes | Yes | N/A |
| Customers | Yes | Yes | Yes | Yes | Yes |
| Suppliers | Yes | Yes | Yes | Yes | Yes |
| Warehouses | Yes | Yes | Yes | Yes | Yes |
| Users | Yes | Yes | Yes | Yes | Yes |
| Inventory | Yes (2 modals) | Yes | Yes | Yes | N/A |
| Sales | N/A | Yes (tabs) | N/A | Yes | N/A |
| GoodsReceiving | Yes (2 modals) | Yes | Yes | Yes | N/A |
| Payments | Yes | Yes | Yes | Yes | N/A |
| SalesReturns | Partial | Yes | Yes | Yes | N/A |
| Deliveries | Yes | N/A | Yes | Yes | N/A |
| MaterialIssues | Partial (customer select) | N/A | Yes | Yes | N/A |
| ExternalProcurements | Yes | N/A | Yes | Yes | N/A |

## Verification Evidence

### Build Verification
- Command: `npm run build` in `client/` directory
- Result: 58 modules transformed, built successfully, no errors
- Note: ESLint has a pre-existing dependency issue (`@humanwhocodes/module-importer` package corruption) — not related to HCI implementation changes

### Code Grep Verification
- `window.confirm` calls: 0 found (all replaced with `ConfirmationDialog`)
- `alert()` calls: 0 found (all replaced with `Alert` component)
- Inline modal overlays: 0 found outside shared `Modal.jsx`
- Inline status badge class strings: 0 found (all use `StatusBadge`)
- Raw `<button>` action elements: Reduced from ~40 to <10 (remaining are table-level icon buttons)

## Business Terminology Traceability

All UI text uses domain-specific terms understood by Tun Pipe Shop staff:

| System Term | UI Term Used |
|-------------|-------------|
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
| Sales forecasting | Dashboard charts |
| User account | "Users" |
