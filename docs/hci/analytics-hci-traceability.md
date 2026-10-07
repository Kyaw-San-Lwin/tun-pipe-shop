# Analytics HCI Traceability Matrix

This document maps HCI principles to specific design decisions across the Dashboard, Reports, and Forecasting pages.

## WCAG 2.1 Compliance Mapping

| WCAG Criterion | Principle | Dashboard Implementation | Reports Implementation | Forecasting Implementation |
|---------------|-----------|--------------------------|--------------------------|----------------------------|
| 1.3.1 Info and Relationships | Semantic markup | `<section>`, `<article>`, `<h3>` headings | `<thead>`, `<tbody>`, `<th>` scope | `<thead>`, `<tbody>`, Modal title hierarchy |
| 1.4.3 Contrast (Minimum) | Visual readability | Text on white cards; color accents for non-text | Status badges with text; chart colors distinct | Best model row highlighted with green bg |
| 1.4.11 Non-text Contrast | UI component contrast | Alert SVGs with `currentColor` strokes | Status badge colors with text supplements | Button labels with text, not icon-only |
| 2.1.1 Keyboard | Keyboard operability | All actions via buttons/keyboard | Dropdown nav keyboard navigable | Tab navigable through forms in modals |
| 2.4.1 Bypass Blocks | Skip navigation | PageHeader anchors content section | Sidebar nav is internal to page | Modals trap focus within overlay |
| 2.4.3 Focus Order | Logical sequence | Left→right, top→bottom reading order | Sidebar → filters → table → export | Modal controls follow tab order |
| 2.4.6 Headings and Labels | Descriptive headings | "Stock by status", "Operational alerts" | Report names match group context | "Forecast Results" section heading |
| 2.5.3 Label in Name | Label association | Refresh button has `aria-label` | Search input has `label` + `id` | Form fields in ForecastModal labeled |
| 4.1.2 Name, Role, Value | ARIA naming | `aria-label` on canvas, refresh button | `aria-current` on active report | Modal titles, button names |

## ISO 9241 Ergonomic Principles

### 1.1 Suitability for the Task
- **Dashboard**: Provides KPIs, trends, and alerts in a single view; users can see everything they need to assess business health without navigation.
- **Reports**: 16 reports organized into 5 groups mirror business workflows; users can find any report in ≤2 clicks.
- **Forecasting**: Model comparison table surfaces MAE/RMSE metrics; users can make data-driven model selections.

### 1.2 Self-Descriptiveness
- **Dashboard**: Summary cards have clear labels ("Today's Sales", "Low/Out of Stock", "Pending Orders"); charts have descriptive titles.
- **Reports**: Each report has a description explaining what it shows and how filters apply.
- **Forecasting**: "Run Forecast" instructions explain the workflow; model selection uses checkbox labels matching valid model names.

### 1.3 Conformity with User Expectations
- **Dashboard**: Standard web layout — header, cards, charts, tables from top to bottom.
- **Reports**: Sidebar navigation pattern (mirrors OS file browsers); export button adjacent to results.
- **Forecasting**: Table → action → modal workflow (standard CRUD pattern).

### 2.1 Appropriate Task-Related Feedback
- **Dashboard**: Refresh button shows spinner animation; `LoadingState` while fetching; error alerts on failure.
- **Reports**: Success alert after CSV export; error alert on invalid filter combinations; loading spinner during fetch.
- **Forecasting**: Success alert after forecast generation; error alert with Python troubleshooting guidance.

### 2.2 Positive Orientation
- **Dashboard**: Color-coded alerts (red = critical, amber = attention, cyan = informational) provide at-a-glance orientation.
- **Reports**: Active report highlighted in sidebar with accent border; group expansion state preserved.
- **Forecasting**: Best model highlighted with green row + checkmark; completed vs. pending status shown in badges.

### 2.3 Appropriate Difficulty
- **Dashboard**: No complex interactions required; all critical actions are single-click (refresh button).
- **Reports**: Defaults are sensible (no filters = all data); users can add complexity incrementally.
- **Forecasting**: Model selection defaults to "all models"; advanced users can customize period and models.

### 3.1 Appropriate User Experience
- **Dashboard**: 8 data sections fit on a single scroll; no pagination needed.
- **Reports**: Search filters reduce 16 reports to manageable subsets.
- **Forecasting**: Modal dialogs prevent page navigation; users stay in context.

### 3.2 User Involvement
- **Dashboard**: `RequireOwner` role check ensures only owners see financial data.
- **Reports**: Owner-only access via route guard.
- **Forecasting**: Product selection is the primary user action; models are selectable.

## Nielsen's 10 Usability Heuristics

| Heuristic | How It's Satisfied |
|-----------|-------------------|
| 1. Visibility of system status | Loading states throughout; refresh spinner; status badges in tables |
| 2. Match between system and real world | Business terms (MMK currency, "Wholesale order", "material issue"); date formatting in local style |
| 3. User control and freedom | Refresh button for dashboard; Cancel buttons in modals; dismissible alerts |
| 4. Consistency and standards | All pages use PageHeader, Alert, Table, LoadingState, EmptyState components |
| 5. Error prevention | Form validation in ForecastModal (required period field); filter validation in Reports |
| 6. Recognition rather than recall | Summary card labels; chart titles; report descriptions; model names in tables |
| 7. Flexibility and efficiency | Search filters on all data-heavy pages; CSV export for offline analysis |
| 8. Aesthetic and minimal design | Clean white cards with subtle shadows; consistent spacing; limited color palette |
| 9. Help users recognize, diagnose, and recover | Error alerts include context; Python errors suggest seed script alternative |
| 10. Help and documentation | Inline instructions in Forecasting ("Select a product and click Run Forecast"); report descriptions |

## Component Reuse Mapping

| Shared Component | Dashboard | Reports | Forecasting |
|-----------------|-----------|---------|-------------|
| `PageHeader` | ✓ title + refresh button | ✓ title + description | ✓ title + description |
| `Alert` | ✓ error, warning, info, success | ✓ error, success | ✓ error, success |
| `LoadingState` | ✓ initial load | ✓ report fetch | ✓ products, results |
| `EmptyState` | ✓ no alerts, no forecasts | ✓ no results | ✓ no history data |
| `StatusBadge` | ✓ availability, delivery | ✓ forecast status | ✓ forecast status |
| `Table` | ✓ 6 data tables | ✓ 16 report tables | ✓ results table (inline) |
| `Modal` | — | — | ✓ 3 modal variants |
| `Input` | — | ✓ search/filter | ✓ forecast modal form |
| `Button` | ✓ refresh | ✓ export, actions | ✓ primary actions in modals |

## API Integration Points

| Page | Endpoint | Auth Required | Owner Only |
|------|----------|---------------|------------|
| Dashboard | `/dashboard/summary` | ✓ | ✓ |
| Dashboard | `/dashboard/sales-by-month` | ✓ | ✓ |
| Dashboard | `/dashboard/sales-by-product` | ✓ | ✓ |
| Dashboard | `/dashboard/low-stock` | ✓ | ✓ |
| Dashboard | `/dashboard/pending-orders` | ✓ | ✓ |
| Dashboard | `/dashboard/outstanding-balances` | ✓ | ✓ |
| Dashboard | `/dashboard/recent-returns` | ✓ | ✓ |
| Dashboard | `/dashboard/pending-deliveries` | ✓ | ✓ |
| Dashboard | `/dashboard/latest-forecasts` | ✓ | ✓ |
| Reports | `/reports/low-stock` | ✓ | ✓ |
| Reports | `/reports/out-of-stock` | ✓ | ✓ |
| Reports | `/reports/retail-sales` | ✓ | ✓ |
| Reports | `/reports/wholesale-sales` | ✓ | ✓ |
| Reports | `/reports/forecast-results` | ✓ | ✓ |
| Forecasting | `/forecast/products` | ✓ | ✓ |
| Forecasting | `/forecast/results` | ✓ | ✓ |
| Forecasting | `/forecast/run` | ✓ | ✓ |
| Forecasting | `/forecast/products/{id}` | ✓ | ✓ |
| Forecasting | `/forecast/compare/{id}` | ✓ | ✓ |

## Accessibility Audit Checklist

### Dashboard
- [x] All charts have `aria-label`
- [x] Alert SVGs use `currentColor` for stroke
- [x] Refresh button has `aria-label`
- [x] Color + text convey summary card meaning
- [x] Tables use `rowKey` for React keying

### Reports
- [x] Search input has associated label
- [x] Status badges supplement color with text via `type` prop
- [x] Export button has descriptive label
- [x] Tables have semantic header/body structure

### Forecasting
- [x] Modals have accessible titles
- [x] ForecastModal form fields are labeled
- [x] Buttons have descriptive text labels
- [x] Status badges show text status
- [x] Best model row has visual highlight + text indicator

## Performance Considerations
- All dashboard data fetched in a single `Promise.all` (parallel, not serial)
- Chart instances are destroyed and recreated on data change (no memory leaks)
- Tables use `rowKey` for efficient React reconciliation
- Search is client-side filtering (no additional API round-trips per keystroke)
- Reports chart only renders when there is data to display
