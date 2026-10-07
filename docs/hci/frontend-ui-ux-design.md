# Frontend UI/UX Design

## Design System Overview

The Tun Pipe Shop frontend follows a cohesive design system that prioritises clarity, consistency, and operational efficiency for retail and wholesale staff.

### Colour Palette

| Purpose | Classes | Visual |
|---------|---------|--------|
| Primary (slate surfaces) | `bg-slate-50`, `bg-white`, `text-slate-800`, `text-slate-500` | Neutral, high-contrast workspace |
| Accent (actions) | `bg-cyan-700` (`bg-primary`), `hover:bg-cyan-800` | Used for primary buttons and active nav items |
| Status — success | `bg-green-100`, `text-green-800` (StatusBadge `success`) | Payments received, completed deliveries |
| Status — warning | `bg-amber-100`, `text-amber-800` (StatusBadge `warning`) | Low stock, partially paid |
| Status — danger | `bg-rose-100`, `text-rose-800` (StatusBadge `error`) | Failed payments, damaged goods |
| Status — info | `bg-cyan-100`, `text-cyan-800` (StatusBadge `info`/`badge-cyan`) | In progress, open material issues |
| Status — neutral | `bg-slate-100`, `text-slate-700` (StatusBadge `status`) | Draft, inactive warehouses |
| Purple accent (procurement) | `bg-purple-100`, `text-purple-800` (`badge-purple`) | Procurement-related tags |

### Typography

| Element | Class | Size / Weight |
|---------|-------|---------------|
| Page title | `.page-title` | `text-2xl font-semibold text-slate-800` |
| Page description | `.page-description` | `text-sm text-slate-500 mt-1` |
| Card header | `text-lg font-semibold text-slate-800` | Medium emphasis |
| Body text | `text-sm text-slate-600` | Standard content |
| Table headers | `text-xs font-medium text-slate-500 uppercase` | Caps for scanability |

### Spacing & Layout

- **Page shell**: `px-4 sm:px-6 lg:px-8 py-6` — responsive padding for desktop/tablet/mobile
- **Card spacing**: `p-6` standard card padding with `rounded-xl shadow`
- **Element gap**: `gap-3` to `gap-6` between form fields and sections (consistent vertical rhythm)
- **Table row height**: `py-3` on `td`, `py-2` on `th` for comfortable scanning

## Component Library

All shared components live in `client/src/components/` and are exported via barrel files.

### Core Components

#### Button
`client/src/components/Button.jsx`

- Props: `variant` (`primary`, `secondary`, `outline`, `ghost`, `destructive`, `success`), `size` (`sm`, `md`, `lg`), `disabled`
- Disabled state uses `opacity-50 cursor-not-allowed`
- Used for: form submits, table actions, modal confirmations, primary page actions

#### Input
`client/src/components/Input.jsx`

- Props: `label`, `type`, `placeholder`, `error`, `required`, plus standard input props
- Renders a floating-style label above the field
- Error state: red border + error message below
- Used for: search fields, form fields in modals, filter inputs

#### Select
`client/src/components/Select.jsx`

- Props: `label`, `options` (array of `{value, label}`), `error`, `required`
- Custom-styled native select with chevron icon
- Used for: sale type, status filtering, customer/supplier selection, payment method

#### Modal
`client/src/components/Modal.jsx`

- Props: `open`, `onClose`, `title`, `description` (optional), `children`, actions via footer slot
- Includes built-in close button (X) top-right and ESC key handling
- Backdrop: semi-transparent overlay that closes modal on click

#### StatusBadge
`client/src/components/StatusBadge.jsx`

- Props: `type` (`availability`, `status`, `payment`, `delivery`, `order`, `material`, `priority`), `value`
- Colour-coded based on the status value and type
- Special handling: `availability` type maps "Available" → green "In Stock" badge
- Status type mappings:
  - Payment: Paid (green), Partially Paid (amber), Outstanding (rose), Failed (rose)
  - Delivery: Delivered (green), In Transit (cyan), Pending (amber), Failed (rose)
  - Order: Completed (green), In Progress (cyan), Pending (amber), Cancelled (slate)
  - Material: Issued (cyan), Returned (green), Open (amber)

#### Alert
`client/src/components/Alert.jsx`

- Props: `type` (`success`, `error`, `warning`, `info`), `dismissible`, `onDismiss`
- Includes icon for each type, optional dismiss (X) button
- Used for: form validation errors, success confirmations, operational alerts

#### LoadingState
`client/src/components/LoadingState.jsx`

- Props: `message` (default "Loading...")
- Centered spinner with label
- Used while fetching data in all 18 pages

#### EmptyState
`client/src/components/EmptyState.jsx`

- Props: `title`, `description`, optional `action` (slot)
- Simple placeholder for empty data states
- Used when no records exist

#### Table
`client/src/components/Table.jsx`

- Composable table with `TableHead`, `TableHeader`, `TableBody`, `TableRow`, `TableHeadCell`, `TableCell`
- Consistent header styling (caps, small, grey)
- Hover on data rows (`hover:bg-slate-50`)

#### ConfirmationDialog
`client/src/components/ConfirmationDialog.jsx`

- Props: `open`, `onClose`, `title`, `message`, `confirmLabel`, `cancelLabel`, `variant`
- Used before destructive actions (delete, deactivate, status change)

#### PageHeader
`client/src/components/PageHeader.jsx`

- Props: `title`, `description` (optional), `children` (action slot, right-aligned)
- Standardised top-of-page heading for every page
- Action buttons (e.g., "+ Add Warehouse") placed in the children slot

#### Breadcrumbs
`client/src/components/Breadcrumbs.jsx`

- Props: none (reads from `useLocation()`)
- Auto-generates breadcrumb path from the current route
- Format: Home > Section > Sub-section
- Final crumb is the page title, styled in bold

### Layout Components

#### AppLayout
`client/src/components/layout/AppLayout.jsx`

- Wraps all authenticated routes
- Contains: Sidebar + Header + Outlet
- Responsive: sidebar collapses to icon-only on <1024px
- Page container: `ml-64` on desktop, `ml-0` on mobile (sidebar overlays)

#### Sidebar
`client/src/components/layout/Sidebar.jsx`

- Grouped navigation sections:
  - MAIN: Dashboard, Products, Sales, Customers, Suppliers
  - Products & Inventory: Categories, Warehouses, Inventory, Product Search, External Procurements, Goods Receiving
  - Sales: Payments, Sales Returns, Deliveries
  - Operations: Material Issues
  - Analytics: Forecasting
  - Management: Users
- Role-based: Staff users cannot see Users, Forecasting, Goods Receiving, or External Procurements
- Current route highlighted with cyan left border
- Logout button at the bottom

#### Header
`client/src/components/layout/Header.jsx`

- Left: Breadcrumbs (auto-generated)
- Right: User name, role badge, Logout button
- Mobile: Hamburger toggle for sidebar (top-left)

### Icons

All icons are inline SVG components defined in `client/src/icons/index.jsx`:
16 icons covering: dashboard, products, categories, warehouses, inventory, sales, customers, suppliers, payments, returns, deliveries, material issues, procurement, goods receiving, forecasting, users, search, logout, and more.

## Layout & Responsiveness

### Grid System
- Primary page wrapper: `max-w-7xl mx-auto`
- Dashboard cards: responsive grid `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`
- Summary cards: `grid gap-4 rounded-xl bg-white p-6 shadow sm:grid-cols-3`
- Form modals: `p-6` standard form padding

### Breakpoints
| Breakpoint | Width | Layout Behaviour |
|------------|-------|-----------------|
| `sm` | 640px+ | Grid cards wrap to 2 columns |
| `md` | 768px+ | Standard table scroll handling |
| `lg` | 1024px+ | Sidebar becomes fixed-width (256px); page margin shifts right |
| `xl` | 1280px+ | Content max-width container (`max-w-7xl`) |

### Mobile-First Patterns
- Sidebar: overlay on mobile (toggled by hamburger), fixed on desktop
- Tables: horizontal scroll wrapper (`overflow-x-auto`) on smaller screens
- Forms: single-column stack on mobile, two-column on `md+`
- Action buttons: full-width on mobile, inline on desktop

## Interaction Patterns

### CRUD Operations
1. User clicks "+ Add" button in PageHeader → Modal opens
2. Form uses shared `Input`/`Select` components with label association
3. Submit button shows disabled state (`disabled={isSubmitting}`) during API call
4. On success: Modal closes, page refetches data, success Alert appears
5. On error: Inline error Alert in the modal body

### Filtering
- Each list page has a filter bar above the table with shared `Input` (search) and `Select` (type/status)
- Filter state managed via `useState`
- Clear button (X icon) to reset filters
- Search is debounced at the API level

### Navigation
- Clicking any sidebar link navigates via react-router `Link`
- Active route shows cyan highlight in sidebar
- Breadcrumbs update automatically from URL path
- Browser back/forward fully supported

### Role-Based Access
| Role | Visible Pages | Hidden Pages |
|------|---------------|--------------|
| Owner | All pages | — |
| Staff | Dashboard, Products, Categories, Warehouses, Inventory, Product Search, Sales, Payments, Sales Returns, Deliveries, Material Issues, Customers, Suppliers | Users, Forecasting, Goods Receiving, External Procurements |

Staff users are redirected at the route level — not just hidden from the menu.
