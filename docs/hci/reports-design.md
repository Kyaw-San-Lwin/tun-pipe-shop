# Reports HCI Design

## Overview
The Reports page provides Tun Pipe Shop owners with 16 standardized reports across 5 logical groups (Inventory, Sales, Customer, Supplier, Forecast). It supports filtering, sorting, and CSV export with a consistent, accessible interface.

## Design Principles Applied

### 1. Information Grouping
Reports are organized into 5 intuitive groups:

| Group | Reports | Rationale |
|-------|---------|-----------|
| Inventory | Low Stock, Out of Stock, Inventory Valuation, Stock Movement | Inventory lifecycle |
| Sales | Retail Sales, Wholesale Sales, Sales Summary, Sales Returns | Revenue tracking |
| Customer | Top Customers, Customer Balances, Outstanding Balances, Customer Activity | Customer relationship management |
| Supplier | Outstanding GRN, Supplier Payables, Procurement Summary | Supplier relationship management |
| Forecast | Forecast Results, Forecast Accuracy, Material Issue Forecast | Demand planning |

### 2. Progressive Disclosure
- **Report list sidebar** (desktop) or dropdown (mobile) shows groups and reports.
- **Active report configuration** shows relevant description and filter controls.
- **Results table** only renders after the user selects a report and optionally filters.
- **Empty state** appears when no data matches the filter criteria.

### 3. Consistent Interaction Patterns
- **Left sidebar**: clickable report items with icon indicators.
- **Filter bar**: date range, status, and search inputs consistent across reports.
- **Results table**: consistent `Table` component with row keys and striped rows.
- **CSV export**: single export button applies to the active report's filtered data.
- **Chart integration**: bar charts above tables for visual trend analysis.

### 4. Feedback & States
- **Loading state**: `LoadingState` spinner shown during report fetching.
- **Error state**: dismissible `Alert` with error message at the top.
- **Empty state**: contextual message ("No results for search" vs "Report has no data yet").
- **Success state**: success `Alert` after CSV export with filename confirmation.

### 5. Accessibility
- Report sidebar items have `aria-current` for the active report.
- Tables have semantic `<thead>` and `<tbody>` sections.
- Export button has `aria-label` including the report name.
- Color coding in status badges is supplemented with text labels.

### 6. Cognitive Load Management
- 16 reports organized into 5 groups prevents overwhelming choice.
- Default report (`lowStock`) loads immediately on page entry.
- Filters are report-specific: only relevant filters appear for each report.
- Chart + table combination reduces cognitive effort for trend identification.

## UI Structure

```
┌─────────────────────────────────────────────────────┐
│ PageHeader: Reports                                 │
│   title="Reports"  description="16 reports across…"  │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Sidebar (desktop) / Dropdown (mobile)              │
│ ┌─ Inventory        ──────────────────────────────┐ │
│ │  ○ Low Stock                                    │ │
│ │  ● Out of Stock (active)                        │ │
│ │  ○ Inventory Valuation                          │ │
│ │  ○ Stock Movement                               │ │
│ ├─ Sales ──────────────────────────────────────────┤ │
│ │  ○ Retail Sales                                 │ │
│ │  ○ Wholesale Sales                              │ │
│ │  ...                                            │ │
│ ...                                                │ │
│ └─ Forecast ───────────────────────────────────────┘ │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Active Report Content                               │
│ ┌─ Report description                              │
│ ├─ Filters: date range, search                     │
│ ├─ Chart (bar visualization)                        │
│ ├─ Table (sortable, striped)                      │
│ └─ Export CSV button                              │
└─────────────────────────────────────────────────────┘
```

## Report Configuration
Each report is defined by a `reportConfig` object:

```typescript
interface ReportConfig {
  id: string;            // unique identifier
  name: string;          // display name
  group: string;         // which group it belongs to
  description: string;   // help text
  endpoint: string;      // API path
  columns: Column[];     // table columns with render functions
  chart: ChartConfig;    // chart type and data mapping
  filters: Filter[];     // available filter controls
}
```

## Error Handling & Edge Cases
- Invalid date ranges: validated client-side, error message shown.
- API timeouts: 502/error alert with retry guidance.
- Empty result sets: contextual `EmptyState` with group-appropriate description.
- Export failure: error alert with suggested troubleshooting.

## Responsiveness
- Sidebar collapses to dropdown on `md` breakpoint.
- Filter bar wraps to stacked layout on `sm`.
- Table horizontal scroll on all viewports via `overflow-x-auto`.
- Chart canvas scales responsively with `responsive: true` in Chart.js config.
