# Forecasting HCI Design

## Overview
The Forecasting page enables Tun Pipe Shop owners to generate sales forecasts for products, compare forecasting models, and view historical sales data. It follows HCI principles of direct manipulation, visible system status, and meaningful feedback.

## Design Principles Applied

### 1. Task-Centered Design
The page is organized around three core tasks:
1. **Generate forecasts** — Product selection → model selection → run → feedback
2. **View historical data** — Product selection → historical chart + table
3. **Compare models** — Product selection → side-by-side model metrics + chart

### 2. Visible System Status
- **Product table** shows `monthsOfData` and `totalQuantity` columns so users can assess data quality before forecasting.
- **Forecast results table** shows `Status` column (via `StatusBadge`) to indicate which forecasts are completed vs pending.
- **Best model indicator** — a green highlight row and checkmark badge identify the top-performing model.
- **Model count cards** show how many models were generated and how many completed.

### 3. Direct Manipulation
- **"Run Forecast" button** directly opens the ForecastModal pre-populated with the product name.
- **"View History" button** opens the HistoryModal with a chart and data table for the selected product.
- **"Compare Models" button** opens the ForecastComparison modal with side-by-side model metrics.
- **Search bar** filters both products and forecast results simultaneously.

### 4. Feedback & Error Recovery
- **Success alert** after forecast generation: "Forecast generated for {productName}."
- **Error alert** for Python environment issues: clear guidance to run the seed script.
- **Loading states** shown while products, forecasts, or model runs are in progress.
- **Modal dismiss**: Cancel buttons and ESC/keyboard trap support via the `Modal` component.

### 5. Model Comparison & Decision Support
The `ForecastComparison` modal provides:

| Element | Purpose |
|---------|---------|
| Best model Alert | Immediately highlights the recommended model |
| Model count cards | Shows how many models ran vs completed |
| Predicted value bar chart | Visual comparison of model outputs |
| Model comparison table | Detailed metrics (MAE, RMSE, predicted value) |
| Business context box | Guidance on using the forecast for reorder planning |

### 6. Accessibility
- Modal dialogs have proper title attributes and close handlers.
- Search input has `label` and `id` attributes for form association.
- Buttons have descriptive text ("Run Forecast", "View History", "Compare Models").
- Tables have semantic `<thead>`/`<tbody>` structure.
- Canvas elements have `aria-label` attributes.

### 7. Progressive Disclosure
- Product list is shown initially.
- Forecast results load in parallel and display as a separate table.
- Detailed charts and model comparisons are revealed in modals only when requested.
- The ForecastModal starts collapsed to just the period input; models expand on click.

## UI Structure

```
┌─────────────────────────────────────────────────────┐
│ PageHeader: Forecasting                             │
│   title="Forecasting"                              │
│   description="Generate sales forecasts…"           │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Run Forecast Instructions                           │
│   (static info box with workflow guidance)          │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Search: [Search products or forecasts    ]          │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Products Available for Forecasting                  │
│ ┌─ Product | Category | Months | Total Qty | Actions │
│ │  Pipe A  | Pipes    | 12     | 1,200      | [Buttons]│
│ │  ...                                               │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│ Forecast Results                                    │
│ ┌─ Product | Period | Model | Predicted | MAE | RMSE│
│ │  Pipe A  | 2024-06 |RF     | 1,500     | 23.5│31.2│
│ │  ...                                               │
└─────────────────────────────────────────────────────┘
┌─ Modals (conditionally rendered)                    │
│  ├─ ForecastModal: period + model selection         │
│  ├─ HistoryModal: historical sales chart + table    │
│  └─ ForecastComparison: best model + metrics chart │
└─────────────────────────────────────────────────────┘
```

## Data Flow
1. Page load: Fetch products (`/forecast/products?status=Active`) + results (`/forecast/results`) in parallel.
2. User searches: Client-side filter on `productName` or `modelName`.
3. User clicks "Run Forecast": Opens modal → POST `/forecast/run` → refresh results.
4. User clicks "View History": GET `/forecast/products/{id}` → show modal with historical chart.
5. User clicks "Compare": GET `/forecast/compare/{id}` → show comparison modal with charts + table.

## Error Handling
- **Python environment missing**: Error message guides user to run seed script.
- **No sales history**: "Insufficient data for forecasting" empty state in HistoryModal.
- **No completed models**: Comparison chart hidden, message shown instead.
- **Network failure**: Dismissible error alert at the top of the page.

## Responsiveness
- Product and results tables have `min-w-[750px]` and `min-w-[900px]` with horizontal scroll.
- Search input is full-width on all viewports.
- Modal sizes: `md` for forecast, `2xl` for history, `3xl` for comparison.
- Model count cards stack vertically on `sm`, side-by-side on `md+`.
