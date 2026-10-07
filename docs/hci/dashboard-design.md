# Dashboard HCI Design

## Overview
The Dashboard page provides Tun Pipe Shop owners with a single-page overview of critical business metrics, operational status, and actionable alerts. It follows HCI principles of visibility, feedback, and progressive disclosure.

## Design Principles Applied

### 1. Visual Hierarchy
- **Summary cards** are the most prominent element (3xl grid on xl screens, 2 columns on sm), using color-coded accent bars to encode meaning at a glance.
- **Charts** are placed in paired articles (2-column grid) to facilitate direct comparison.
- **Alert banners** appear above data tables to ensure critical information is seen first.
- **Tables** use zebra striping and clear column headers for scanability.

### 2. Color Semantics
| Color | Meaning |
|-------|---------|
| Green (`bg-green-600`) | Positive / Completed sales |
| Orange (`bg-orange-500`) | Warning / Low stock |
| Red (`bg-red-600`) | Critical / Outstanding balance |
| Amber (`bg-amber-600`) | Attention / Pending deliveries |
| Cyan (`bg-cyan-600`) | Informational / Payments |
| Purple (`bg-purple-600`) | Operational / Material issues |
| Rose (`bg-rose-600`) | Pending action / Procurement |
| Blue (`bg-blue-600`) | Neutral info / Pending orders |

### 3. Feedback & Interactivity
- **Refresh button** provides immediate feedback: spinner animation during refresh, disabled state to prevent duplicate requests.
- **Consolidated initial load**: The dashboard makes a single request to `/api/dashboard` (passing pagination params for all tables) instead of 10+ separate API calls. This reduces network latency and server load.
- **Per-table loading states**: After the initial consolidated load, each data table tracks its own loading state (`loadingLowStock`, `loadingOrders`, etc.) for pagination changes. Pagination `useEffect`s only fire when a page exceeds page 1, preventing redundant fetches of data already loaded.
- **Error alerts** (`Alert type="error"`) are dismissible with `onDismiss` callback.
- **Operational alerts** use contextual alert types (warning for stock, info for deliveries/issues/procurement).

### 4. Progressive Disclosure
- Summary cards show aggregate counts/totals.
- Charts visualize trends without overwhelming detail.
- Tables are expandable to full detail via the dedicated pages (Inventory, Orders, etc.).
- Alerts include links/references to relevant pages for deeper action.
- Pagination is handled inline per table, with independent page controls for low stock, pending orders, balances, deliveries, returns, and forecasts.

### 5. Accessibility
- Chart canvases have `aria-label` attributes for screen readers.
- Color is never the sole indicator: text labels accompany all summary cards and alerts.
- Refresh button has `aria-label="Refresh dashboard"` for screen reader context.
- Per-table loading states include `aria-hidden` on spinner elements.
- Tables include `aria-label` on chart canvases and proper column headers.
- Status badges use semantic color coding with text labels.

### 6. Layout & Spacing
- Consistent 16px base spacing unit (`mt-4`, `mt-6`, `gap-4`, `gap-6`).
- Card-based layout with `rounded-xl`, `bg-white`, and `shadow` for depth.
- Responsive grid: `sm:grid-cols-2` for cards, `lg:grid-cols-2` for charts and tables.

## Data Sections

| Section | Data Source | HCI Rationale |
|---------|-------------|---------------|
| Summary Cards | `/dashboard` (consolidated) | Immediate visibility of KPIs; single request replaces 10+ API calls |
| Stock by Status Chart | `/dashboard` (stockByStatus) | Visual encoding of inventory distribution |
| Stock by Warehouse Chart | `/dashboard` (stockByWarehouse) | Spatial comparison across locations |
| Sales by Month Chart | `/dashboard` (monthlySales) | Trend detection over time |
| Top Products Chart | `/dashboard` (topProducts) | Pareto principle: focus on high-value items |
| Operational Alerts | Derived from summary | Preventive action triggers |
| Recent Low Stock Table | `/dashboard` (lowStock) + pagination via `/dashboard/low-stock` | Actionable list with status badges |
| Pending Orders Table | `/dashboard` (pendingOrders) + pagination via `/dashboard/pending-orders` | Workflow tracking |
| Outstanding Balances Table | `/dashboard` (balances) + pagination via `/dashboard/outstanding-balances` | Financial health monitoring |
| Pending Deliveries Table | `/dashboard` (pendingDeliveries) + pagination via `/dashboard/pending-deliveries` | Logistics tracking |
| Recent Returns Table | `/dashboard` (recentReturns) + pagination via `/dashboard/recent-returns` | Quality control monitoring |
| Forecast Summary Table | `/dashboard` (latestForecasts) + pagination via `/dashboard/latest-forecasts` | Future demand planning |
| Open Material Issues Table | `/dashboard` (materialIssues) | Financial/health tracking of material issues |

## Error Handling
- Network/API errors surface as dismissible error alerts at the top of the dashboard.
- The entire dashboard shows `LoadingState` until the initial consolidated fetch completes.
- Per-table loading states are only triggered during pagination changes (not on initial load), since all table data is pre-loaded in the consolidated `/api/dashboard` response.
- Error alerts use the same dismissible `Alert` component with `onDismiss` callback.

## Responsiveness
- Summary cards: `sm:grid-cols-2 xl:grid-cols-4` — 2 columns on tablets, 4 on desktops.
- Chart pairs: `lg:grid-cols-2` — single column on mobile, paired on tablets+.
- Tables: horizontal scroll (`overflow-x`) on smaller viewports via the `Table` component.
- Pagination controls are responsive and adapt to available screen width.
