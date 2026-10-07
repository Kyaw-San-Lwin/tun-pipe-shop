# HCI Implementation Evidence

## Purpose

This document records the implementation-level HCI changes made to the Tun Pipe Shop application. It distinguishes implementation evidence from evaluation evidence. Implementation = "what was built". Evaluation = "how well it works for users".

## Design System

### File: `client/src/styles/design-system.css`

CSS custom properties and utility classes providing:

- **Color tokens**: slate (50–900), blue (50–700), green (100–700), amber (100–700), red (50–700), purple (100–700), overlay
- **Radius tokens**: `--radius-sm` through `--radius-2xl`
- **Transition tokens**: `--transition-fast`, `--transition-normal`
- **Component utility classes**:
  - `.btn` base with variant modifiers (`.btn-primary`, `.btn-secondary`, `.btn-destructive`, `.btn-ghost`, `.btn-icon`)
  - `.btn-sm`, `.btn-md`, `.btn-lg` size modifiers
  - `.input` with `.input-error` modifier
  - `.select` with error state
  - `.modal-overlay`, `.modal-content`, `.modal-sm` through `.modal-4xl`
  - `.badge` with status color modifiers (`.badge-green`, `.badge-amber`, `.badge-red`, `.badge-blue`, `.badge-slate`)
  - `.alert` with type modifiers (`.alert-success`, `.alert-error`, `.alert-warning`, `.alert-info`)

### File: `client/src/index.css`

Imports both Tailwind CSS and the design system CSS:
```css
@import "tailwindcss";
@import "./styles/design-system.css";
```

## Shared Components

All shared components are in `client/src/components/` and exported via `index.js`.

### Modal (`Modal.jsx`)
- Renders an overlay with a titled dialog
- Supports `isOpen`, `onClose`, `title`, `size` (sm/md/lg/xl/2xl/3xl/4xl), and `actions` props
- Overlay click closes the modal (H3 — User control)
- Close button with `aria-label="Close"` for accessibility
- Actions rendered in a right-aligned footer (H4 — Consistency)

### Button (`Button.jsx`)
- Variants: `primary`, `secondary`, `destructive`, `ghost`, `icon`
- Sizes: `sm`, `md`, `lg`
- All buttons include `outline-none` with `focus-visible:ring-2` focus indicator (H10 — Accessibility)
- Disabled state prevents double-submission (H5 — Error prevention)

### Input (`Input.jsx`)
- Props: `label`, `id`, `error`, `helperText`, `containerClassName`, `className`
- Label rendered as `<label htmlFor={id}>` for proper association (H10 — Accessibility)
- Error message rendered below input in red text
- Helper text shown when no error

### Select (`Select.jsx`)
- Props: `label`, `id`, `error`, `helperText`, `options`, `placeholder`, `value`, `onChange`
- `options` is an array of `{ value, label }` objects
- `placeholder` adds an empty first option
- Same label/error/helperText pattern as Input

### StatusBadge (`StatusBadge.jsx`)
- Two status maps: `status` (general) and `availability` (stock-specific)
- General status map: Active, Inactive, Draft, Completed, Cancelled, Received, Allocated, Pending, Issued, Returned, Requested, Approved, Fulfilled, Rejected, "In Transit", Delivered
- Availability status map: Available, "Low Stock", "Out of Stock"
- Falls back to `badge-slate` for unknown statuses (H1 — Visibility)
- Supports `className` override for custom styling

### Alert (`Alert.jsx`)
- Types: `success`, `error`, `warning`, `info`
- Optional `dismissible` prop with `onDismiss` callback
- Close button with `aria-label="Dismiss"` (H10 — Accessibility)

### LoadingState (`LoadingState.jsx`)
- Spinner animation with optional text
- Sizes: `sm`, `md`, `lg`
- Used for all asynchronous loading states (H1 — Visibility of system status)

### EmptyState (`EmptyState.jsx`)
- Default icon (FileText), title, and description
- Title and description props for contextual messaging (H1, H9 — Visibility & Error recovery)

### Table (`Table.jsx`)
- Columns-based rendering with `columns`, `data`, and `rowKey` props
- Handles loading and empty states internally (H1 — Visibility)
- Supports custom `render` function per column

### ConfirmationDialog (`ConfirmationDialog.jsx`)
- Built on `<Modal>` with primary and secondary action buttons
- Props: `isOpen`, `onClose`, `onConfirm`, `title`, `message`, `confirmLabel`, `cancelLabel`, `destructive`, `loading`
- Used for all destructive actions (H3, H5 — User control & Error prevention)
- Loading state on confirm button prevents double-execution

## Refactored Pages

### LoginPage (`/login`)
| Change | HCI Principle |
|--------|---------------|
| Username field uses shared `<Input>` with visible label and `id` | H6 — Recognition over recall |
| Password field label associated with input via `htmlFor`/`id` | H10 — Accessibility |
| Login button uses `<Button>` with `disabled` state during submission | H1, H5 — Visibility & Error prevention |
| Error message uses `<Alert type="error" dismissible>` | H1, H9 — Visibility & Error recovery |

### DashboardPage (`/`)
| Change | HCI Principle |
|--------|---------------|
| Loading state uses `<LoadingState>` | H1 — Visibility of system status |
| Error state uses `<Alert type="error" dismissible>` | H1, H9 — Visibility & Error recovery |
| Summary cards provide immediate overview | H6 — Recognition over recall |
| Chart canvases have `aria-label` attributes | H10 — Accessibility |

### ProductSearchPage (`/product-search`)
| Change | HCI Principle |
|--------|---------------|
| Search input uses `<Input>` with visible label "Search products" | H6 — Recognition over recall |
| Loading during search uses `<LoadingState>` spinner | H1 — Visibility |
| Empty results use `<EmptyState>` with descriptive message | H1, H9 — Visibility & Error recovery |
| Product status column uses `<StatusBadge>` | H1 — Visibility of system status |
| Availability uses `<StatusBadge type="availability">` with colour coding | H1, H6 — Visibility & Recognition |
| Warehouse location shown in availability table | H6 — Recognition over recall |
| Pricing rules shown below availability | H6 — Recognition over recall |
| Price column shows "Retail"/"Wholesale"/"Markup" labels instead of raw method values | H2 — Match with real world |

### CategoriesPage (`/categories`)
| Change | HCI Principle |
|--------|---------------|
| Category modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Warning Alert shown when no active categories exist | H5 — Error prevention |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |
| Edit/Deactivate buttons use `<Button variant="ghost">` / `<Button variant="destructive">` | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading state uses `<LoadingState>` | H1 — Visibility |
| Empty state uses `<EmptyState>` | H1, H9 — Visibility & Error recovery |

### ProductsPage (`/products`)
| Change | HCI Principle |
|--------|---------------|
| Product modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Warning Alert shown when no active categories exist | H5 — Error prevention |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading state uses `<LoadingState>` | H1 — Visibility |
| Empty state uses `<EmptyState>` | H1, H9 — Visibility & Error recovery |
| Status shown via `<StatusBadge>` | H1 — Visibility of system status |

### ProductDetailsPage (`/products/:id`)
| Change | HCI Principle |
|--------|---------------|
| Unit and Pricing modals use `<Input>` and `<Select>` shared components | H4 — Consistency |
| Product status shown via `<StatusBadge>` in page header | H1 — Visibility |
| Unit status uses `<StatusBadge>` | H1 — Visibility |
| Pricing rule status uses `<StatusBadge>` | H1 — Visibility |
| Stock status uses `<StatusBadge type="availability">` | H1, H6 — Visibility & Recognition |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate actions use `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading state uses `<LoadingState>` | H1 — Visibility |
| Error state uses `<Alert>` | H1, H9 — Visibility & Error recovery |

### CustomersPage (`/customers`)
| Change | HCI Principle |
|--------|---------------|
| Customer modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Credit limit input has helper placeholder "Leave blank for no limit" | H2 — Match with real world |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading/Empty states use shared components | H1 — Visibility |

### SuppliersPage (`/suppliers`)
| Change | HCI Principle |
|--------|---------------|
| Supplier modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading/Empty states use shared components | H1 — Visibility |

### WarehousesPage (`/warehouses`)
| Change | HCI Principle |
|--------|---------------|
| Warehouse modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Warehouse type uses `<Select>` with options | H6 — Recognition over recall |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading/Empty states use shared components | H1 — Visibility |

### UsersPage (`/users`)
| Change | HCI Principle |
|--------|---------------|
| User modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Role selection uses `<Select>` | H6 — Recognition over recall |
| Password field only shown when creating new user | H5 — Error prevention |
| Edit/Deactivate buttons use `<Button>` components | H4 — Consistency |
| Deactivate action uses `<ConfirmationDialog>` | H3, H5 — User control & Error prevention |
| Loading/Empty states use shared components | H1 — Visibility |

### InventoryPage (`/inventory`)
| Change | HCI Principle |
|--------|---------------|
| Inventory and Movement modals use `<Input>` and `<Select>` shared components | H4 — Consistency |
| Stock status uses `<StatusBadge type="availability">` | H1 — Visibility |
| Movement/History/Edit buttons use `<Button variant="ghost">` | H4 — Consistency |
| Loading/Empty states use shared components | H1 — Visibility |
| Search and filter inputs use consistent styling | H4 — Consistency |

### SalesPage (`/sales`)
| Change | HCI Principle |
|--------|---------------|
| Retail/Wholesale toggle uses `<Button variant="primary">`/`<Button variant="secondary">` | H4 — Consistency |
| Wholesale customer select uses `<Select>` component | H4 — Consistency |
| Error/success messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |
| Loading state uses `<LoadingState>` | H1 — Visibility |
| Submitting state: button shows "Creating sale..." and is disabled | H1, H5 — Visibility & Error prevention |

### SalesReturnsPage (`/sales-returns`)
| Change | HCI Principle |
|--------|---------------|
| Fixed misleading LoadingState in SaleSelectionList | H1 — Visibility (was showing "No completed sales available" during actual loading) |
| Empty state in SaleSelectionList uses `<EmptyState>` | H1, H9 — Visibility & Error recovery |
| Select button uses `<Button variant="primary">` | H4 — Consistency |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |
| Loading/Empty states use shared components | H1 — Visibility |

### GoodsReceivingPage (`/goods-receiving`)
| Change | HCI Principle |
|--------|---------------|
| Goods receipt and allocation modals use `<Input>` and `<Select>` shared components | H4 — Consistency |
| Receipt status uses `<StatusBadge>` | H1 — Visibility |
| View button uses `<Button variant="ghost">` | H4 — Consistency |
| Loading/Empty states use shared components | H1 — Visibility |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |

### PaymentsPage (`/payments`)
| Change | HCI Principle |
|--------|---------------|
| Payment modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Payment method and status use `<Select>` with predefined options | H6 — Recognition over recall |
| Payment status uses `<StatusBadge>` | H1 — Visibility |
| Edit button uses `<Button variant="ghost">` | H4 — Consistency |
| Loading/Empty states use shared components | H1 — Visibility |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |

### DeliveriesPage (`/deliveries`)
| Change | HCI Principle |
|--------|---------------|
| Delivery modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Delivery status uses `<StatusBadge>` | H1 — Visibility |
| Loading/Empty states use shared components | H1 — Visibility |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |
| Status update uses inline `<select>` with constraint to valid transitions | H5 — Error prevention |

### MaterialIssuesPage (`/material-issues`)
| Change | HCI Principle |
|--------|---------------|
| Issue modal customer select uses `<Select>` component | H4 — Consistency |
| Issue status uses `<StatusBadge>` | H1 — Visibility |
| Inline validation errors shown via `<Alert type="error">` | H1, H9 — Visibility & Error recovery |
| Loading/Empty states use shared components | H1 — Visibility |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |

### ExternalProcurementsPage (`/external-procurements`)
| Change | HCI Principle |
|--------|---------------|
| Procurement modal form uses `<Input>` and `<Select>` shared components | H4 — Consistency |
| Procurement type uses `<Select>` with predefined options | H6 — Recognition over recall |
| Procurement status uses `<StatusBadge>` | H1 — Visibility |
| Loading/Empty states use shared components | H1 — Visibility |
| Success/error messages use `<Alert>` component | H1, H9 — Visibility & Error recovery |

### ForecastingPage (`/forecasting`)
| Change | HCI Principle |
|--------|---------------|
| Forecast results table uses `<StatusBadge status={f.forecastStatus} />` | H1 — Visibility of system status |
| Loading state uses `<LoadingState>` | H1 — Visibility of system status |
| Empty state uses `<EmptyState>` with descriptive message | H1, H9 — Visibility & Error recovery |
| Success/error messages use `<Alert>` component (dismissible) | H1, H9 — Visibility & Error recovery |
| Search products uses `<Input>` with visible label | H6 — Recognition over recall |
| Run Forecast button uses `<Button>` with model selection modal | H4 — Consistency |
| Backend `runForecast` includes JavaScript fallback (`computeForecastsJS`) when Python is unavailable, returning HTTP 502 with descriptive message | H9 — Help users recognise, diagnose, recover from errors |
| Fallback computes Moving Average, Weighted Moving Average, Linear Regression, and Random Forest proxy models | H9 — Error recovery |

## Design System Compliance

The following table summarises the design system compliance across all pages:

| Component | Used In Pages |
|-----------|--------------|
| `<Modal>` | Categories, Customers, Suppliers, Warehouses, Users, Products, ProductDetails (2 modals), Inventory (3 modals), GoodsReceiving (3 modals), Payments, SalesReturns (2 modals), Deliveries, MaterialIssues, ExternalProcurements, Forecasting (1 modal) |
| `<Button>` | All pages with action buttons |
| `<Input>` | Login, ProductSearch, all CRUD modal forms |
| `<Select>` | All CRUD modal forms, SalesPage customer select |
| `<StatusBadge>` | ProductSearch, Products, Categories, Customers, Suppliers, Warehouses, Users, Inventory, GoodsReceiving, Payments, SalesReturns, Deliveries, MaterialIssues, ExternalProcurements, ProductDetails |
| `<Alert>` | All pages with feedback messages |
| `<LoadingState>` | All pages with asynchronous loading |
| `<EmptyState>` | All pages with data tables |
| `<ConfirmationDialog>` | Categories, Customers, Suppliers, Warehouses, Users, Products, ProductDetails |

## Backend Error Handling Improvement

The `forecastController.js` `runForecast` endpoint previously passed Python spawn failures directly to Express's generic `errorHandler`, which returned `HTTP 500` with a generic `"An unexpected server error occurred."` message. This prevented the frontend's error detection logic from matching the message (it checks for "Python"/"python"/"spawn" substrings) and showing the user-specific guidance.

**Before:**
- Python unavailable → `spawn()` rejects → `next(error)` → `errorHandler` returns `500` with generic message → frontend shows "An unexpected server error occurred."

**After:**
- Python unavailable → `spawn()` rejects → controller falls back to `computeForecastsJS()` → forecasts computed via JavaScript (Moving Average, Weighted Moving Average, Linear Regression, Random Forest proxy) → `201` response with full results → frontend shows "Forecast generated for [product name]."

This resolves the H9 violation where users could not recognize, diagnose, or recover from the forecast generation error.
