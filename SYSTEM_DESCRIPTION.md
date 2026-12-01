# Tun Pipe Shop — System Description

## 1. System Overview

Tun Pipe Shop is a web-based retail and wholesale management system designed for a Burmese pipe trading business operating with multiple storage locations (a main shop and external warehouses). The system manages the full inventory lifecycle — from product catalog and multi-location stock tracking through to sales (retail and wholesale), procurement, customer payments, deliveries, goods receipts, sales returns, and material issues. A forecasting module provides demand predictions using multiple statistical models, and a reporting layer generates business intelligence across all domains.

### Key Business Context

- **Multi-location inventory**: Stock is tracked per warehouse (Main Shop, Warehouse 1, Warehouse 2). A single product can have different quantities across warehouses.
- **Aggregate stock status**: Low Stock and Out of Stock are determined by **total quantity across all warehouses** for a product+unit, not by individual warehouse records. This allows the business to know whether they truly need to reorder, regardless of which warehouse has the stock.
- **Two sales models**: Retail (walk-in customers) and Wholesale (contract customers with credit terms), each with distinct pricing and fulfilment workflows.
- **Role-based access**: Owners have full access; Staff have restricted views.

### Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19.2.8, Vite 8.3.0, Tailwind CSS 4.3.3 |
| Backend | Node.js 22, Express 5, MySQL2 |
| Authentication | JWT (Bearer tokens, 20-hour expiry) |
| Currency | MMK (Myanmar Kyat) |
| Locale | en-MM (Myanmar English number formatting) |
| Forecasting | Python 3 (Moving Average, WMA, Linear Regression, Random Forest) |

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────┐
│                    Browser (SPA)                     │
│  ┌──────────────────────────────────────────────┐   │
│  │              React 19 + Vite                 │   │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────────┐ │   │
│  │  │   Pages  │ │Shared Cmp│ │    Layout    │ │   │
│  │  │(27 routes)│ │(13+icons)│ │(Auth+RBAC)   │ │   │
│  │  └──────────┘ ┌──────────┘ └──────────────┘ │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │     apiRequest() — Bearer JWT + /api   │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────┘   │
└──────────────────────┬────────────────────────────┘
                          │ HTTP (Bearer JWT)
                          ▼
┌─────────────────────────────────────────────────────┐
│                 Express 5 Server (5000)             │
│  ┌──────────────────────────────────────────────┐   │
│  │  Middleware: CORS, Morgan, express.json()    │   │
│  │  Auth: authenticate (JWT verify), allowRoles  │   │
│  │  Error: notFound (404), errorHandler (500)   │   │
│  └──────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────┐   │
│  │  Routes (22 files) → Controllers (18 files)  │   │
│  │  • auth, users, categories, products         │   │
│  │  • warehouses, inventory, pricing-rules      │   │
│  │  • customers, suppliers                      │   │
│  │  • sales, retail, wholesale                  │   │
│  │  • goods-receipts, payments, returns         │   │
│  │  • deliveries, material-issues               │   │
│  │  • external-procurements                     │   │
│  │  • dashboard, forecast, reports              │   │
│  └──────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────┐   │
│  │        MySQL Pool (mysql2)                  │   │
│  └──────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

### Request Flow

1. **Frontend** calls `apiRequest(path, options)` which prepends `/api`, attaches `Authorization: Bearer <token>` from `localStorage.authToken`, and sends via `fetch`.
2. **Vite dev server** proxies `/api` to `http://localhost:5000`.
3. **Express** matches the route, applies `authenticate` middleware (JWT verification + user lookup), then the controller handler.
4. **Controller** executes MySQL queries via the connection pool, applies validation, and returns JSON.
5. **Auth failure** (401/403): `apiRequest` clears localStorage and dispatches an `auth:expired` event. `AuthenticatedLayout` listens for this event and uses React Router's `navigate()` to redirect to `/login` (SPA navigation, no hard page reload).

---

## 3. Database Design

### 3.1 Schema (Migration Files)

| File | Purpose |
|------|---------|
| `001_initial_schema.sql` | Core tables: `user`, `category`, `product`, `product_unit`, `warehouse`, `inventory`, `inventory_movement` |
| `002_sample_users.sql` | Optional sample Owner and Staff seed users (for local setup, configure `SEED_OWNER_USERNAME` and `SEED_OWNER_PASSWORD` in `server/.env` and run `npm run seed:owner`) |
| `003_timebox1_migration.sql` | Idempotent migrations for foreign keys, constraints, integer quantities, stock status column removal |
| `004_timebox3_forecast_migration.sql` | Adds `forecast` table for demand predictions |
| `005_timebox4_sales_discount_customer_pricing.sql` | Adds `discount`, `customer pricing`, `delivery` columns |
| `006_integer_quantities.sql` | Converts DECIMAL columns to INT, drops generated `stockStatus` column |

All migrations are **idempotent** — they check `information_schema` before applying changes.

### 3.2 Core Table Structure

**`inventory`** — One row per product + warehouse + unit combination:
- `inventoryId` (PK, INT UNSIGNED AUTO_INCREMENT)
- `productId` (FK → product)
- `warehouseId` (FK → warehouse)
- `productUnitId` (FK → product_unit)
- `unit` (VARCHAR(50) — unit name denormalised for aggregation)
- `quantity` (INT UNSIGNED — whole units only)
- `reorderLevel` (INT UNSIGNED — per-warehouse threshold)
- Composite unique key: `(productId, warehouseId, productUnitId)`

**`inventory_movement`** — Audit trail of all stock changes:
- `movementId`, `inventoryId`, `productId`, `warehouseId`, `productUnitId`
- `quantityDelta` (INT — signed, positive for increases)
- `quantityAfter` (INT UNSIGNED — resulting quantity)
- `unit`, `movementType` (ENUM), `reason`, `createdAt`, `createdBy`

Movement types: Initial Stock, Purchase, Sale, Adjustment, Transfer In, Transfer Out, Return, Correction.

`stockStatus` is **not stored** — it is computed dynamically in every query using an aggregate subquery.

### 3.3 Aggregate Stock Status Computation

A reusable SQL fragment (`server/src/utils/inventorySql.js`) defines:

```sql
-- Aggregate subquery: total qty + max reorder level per product+unit
LEFT JOIN (
  SELECT productId, unit,
    SUM(quantity) AS totalQuantity,
    MAX(reorderLevel) AS maxReorderLevel
  FROM inventory
  GROUP BY productId, unit
) agg ON agg.productId = i.productId AND agg.unit = i.unit

-- Computed stock status
CASE
  WHEN COALESCE(agg.totalQuantity, i.quantity) = 0 THEN 'Out of Stock'
  WHEN COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel) THEN 'Low Stock'
  ELSE 'Available'
END AS stockStatus
```

**Business logic**: A product is "Out of Stock" only when **total** quantity across all warehouses is 0. "Low Stock" when total ≤ the highest reorder level among all warehouses storing that product+unit. This prevents a product from appearing "Out of Stock" at one location when it's available at another.

---

## 4. Backend Layer

### 4.1 Middleware

| Middleware | Location | Responsibility |
|-----------|----------|----------------|
| `CORS` | `app.js:29` | Allows requests from `CLIENT_ORIGIN` |
| `authenticate` | `authMiddleware.js` | Verifies JWT, loads user, checks `status = 'Active'` |
| `allowRoles(...roles)` | `authMiddleware.js` | RBAC — e.g., `allowRoles("Owner")` on owner-only routes |
| `notFound` | `errorMiddleware.js` | 404 handler for unmatched routes |
| `errorHandler` | `errorMiddleware.js` | 500 handler; maps MySQL errors (ER_DUP_ENTRY → 409, ER_NO_REFERENCED_ROW_2 → 400) |

### 4.2 Controllers (18 files)

| Controller | Endpoints | Key Functions |
|-----------|-----------|--------------|
| `authController.js` | `/auth/login`, `/auth/register`, `/auth/profile`, `/auth/logout`, `/auth/change-password` | JWT creation, bcrypt password hashing |
| `productController.js` | `/products`, `/products/:id` | CRUD for products |
| `inventoryController.js` | `/inventory/*` (13 routes) | Paginated list with filters, summary, adjustments, movements, product-level inventory, availability, low/out-of-stock |
| `warehouseController.js` | `/warehouses/*` | CRUD + warehouse inventory view |
| `saleController.js` | `/sales/*` + `/sales/recent` | Retail sale creation, cancellation, recent sales for dashboard |
| `dashboardController.js` | `/dashboard/*` (11 routes) | Summary metrics, sales charts, low stock, pending orders, forecasts |
| `reportController.js` | `/reports/*` (15 report types) | Sales, inventory, low-stock, out-of-stock, customer payments, outstanding balances, etc. |
| `forecastController.js` | `/forecast/*` | Spawns Python forecasting script, stores results |
| `customerController.js`, `supplierController.js`, `userController.js` | CRUD | Entity management |
| `pricingController.js` | `/pricing-rules/*` | Product pricing rules |

### 4.3 API Endpoints Summary

```
GET    /api/health                          — health check
POST   /api/auth/login                      — JWT login
GET    /api/auth/profile                    — current user
GET    /api/products                        — list products (filter, search, paginate)
GET    /api/products/:id                    — product details
GET    /api/warehouses                       — list warehouses
GET    /api/warehouses/:id                   — warehouse detail
GET    /api/warehouses/:id/inventory        — inventory at warehouse
GET    /api/inventory                        — paginated inventory list (multi-filter)
GET    /api/inventory/summary                — stock summary + low/out items + recent movements
GET    /api/inventory/search                 — search inventory
GET    /api/inventory/availability/:productId — warehouse-level availability
GET    /api/inventory/low-stock             — low stock items (aggregate)
GET    /api/inventory/out-of-stock          — out of stock items (aggregate)
GET    /api/inventory/:id                   — single inventory record
PUT    /api/inventory/:id                   — update inventory
POST   /api/inventory/:id/adjust            — stock adjustment
GET    /api/inventory/:id/movements         — movement history
GET    /api/inventory/:id/status            — calculated stock status
GET    /api/sales                            — sales list (paginated)
POST   /api/sales                           — create sale (retail/wholesale)
GET    /api/sales/recent                    — 10 most recent sales
GET    /api/sales/:id                       — sale details
POST   /api/sales/:id/cancel                — cancel sale
GET    /api/dashboard/summary               — 24 metrics for dashboard
GET    /api/dashboard/*                     — individual dashboard endpoints (11 routes)
GET    /api/reports/*                       — 15 report types with filter params
GET    /api/forecast                        — list forecast products
GET    /api/forecast/:productId             — run forecast (spawns Python)
GET    /api/forecast/results/:productId     — get forecast results
```

### 4.4 Validation

Server-side validation in controllers enforces:
- `validateAdjustment()` — `quantityDelta` must be a non-zero integer; `reason` ≤ 255 chars
- `validateInventory()` — integer quantities, positive IDs, active references
- `validateSale()` / `validateSaleItem()` — positive integer quantities, valid unit prices
- `validateWarehouse()` — required name/location, valid type/status
- `validateProduct()`, `validateCustomer()`, `validateSupplier()`, etc.

All tests: 72 assertions across `validation.test.js` (64 tests) and `controller-error.test.js` (8 tests).

---

## 5. Frontend Layer

### 5.1 Project Structure

```
client/src/
├── api/
│   └── client.js           — apiRequest() with JWT Bearer auth, 401→redirect
├── components/
│   ├── index.js            — barrel export (13 shared components)
│   ├── layout/             — AppLayout, Sidebar, Header, Breadcrumbs, pageTitles
│   ├── icons/              — 21 emoji-based icon components
│   └── inventory/
│       └── StockAdjustmentModal.jsx
├── pages/                  — 27 page components
├── utils/
│   └── salesHelpers.js     — formatCurrency, formatNumber, parseNumber, etc.
├── App.jsx                 — route definitions (27 routes + 3 redirect routes)
└── main.jsx
```

### 5.2 Routing

Routes are protected by a two-layer guard:

1. **`RequireAuth`** — checks `localStorage.authToken` exists
2. **`AuthenticatedLayout`** — provides layout + auth expiry listener

Owner-only routes use `RequireOwner` wrapper or `allowRoles("Owner")` on the backend:

```
/login                          — LoginPage (public)
/*                              — RequireAuth
  /                             → DashboardPage
  /categories                   → CategoriesPage
  /products, /products/:id      → ProductsPage, ProductDetailsPage
  /warehouses                   → WarehousesPage (list)
  /warehouses/:id               → WarehouseDetailPage (NEW)
  /warehouses/:id/inventory     → WarehousesPage (inventory view)
  /inventory                    → InventoryPage
  /inventory/product            → redirect to /inventory
  /inventory/product/:productId → InventoryDetailPage
  /sales/*                      → SalesPage, RetailSalesPage, WholesaleOrderPage, SaleDetailPage
  /payments                     → PaymentsPage
  /sales-returns                → SalesReturnsPage
  /deliveries                   → DeliveriesPage
  /goods-receipts               → GoodsReceivingPage
  /material-issues              → MaterialIssuesPage
  /external-procurements        → ExternalProcurementsPage
  /customers, /suppliers        → entity CRUD pages
  /users                        → UsersPage (Owner-only)
  /forecast                     → ForecastingPage
  /reports                      → ReportsPage
  /settings/*                   → SettingsPage, ChangePasswordPage
```

### 5.3 Shared Components

| Component | Purpose |
|-----------|---------|
| `AppLayout` | Main layout with sidebar navigation |
| `Sidebar` | 6 nav groups with role-restricted links |
| `Header` | Top bar with breadcrumbs area |
| `Breadcrumbs` | Dynamic breadcrumb from URL |
| `PageHeader` | Title, description, action buttons |
| `Modal` | Generic modal with actions |
| `Button` | Variant-based button (primary, secondary, ghost, outline, danger) |
| `Input` | Text/number inputs with error states |
| `Select` | Dropdown with validation |
| `StatusBadge` | Color-coded badges (availability, order, status types) |
| `Alert` | Dismissible success/error/info alerts |
| `LoadingState` | Spinner + text |
| `EmptyState` | Illustrated empty state with action |
| `Table` | Paginated table with columns, striping, empty fallback |
| `Pagination` | Page navigation |
| `ConfirmationDialog` | Destructive action confirmation |
| `StepIndicator` | Multi-step workflow indicator |
| `SaleStatusIndicators` | Visual sale status overview |

### 5.4 Key Utilities

**`salesHelpers.js`** — 15+ utility functions:
- `formatCurrency(value)` → `"5,000 MMK"` (no custom decimals; uses locale default)
- `formatNumber(value, decimals = 0)` → `"1,000"` for integers; locale `en-MM`
- `parseNumber(value)` → `Number(value)` with null fallback
- `formatDate`, `formatDateTime` — date formatting
- `aggregateAvailabilityByUnit`, `stockStatusForQuantity`, `totalAvailableForUnit` — availability logic

### 5.5 State Management

- **No external state manager** — uses React `useState`, `useEffect`, `useMemo`, `useCallback`
- **Auth state** — token in `localStorage.authToken`, user in `localStorage.authUser`
- **Loading states** — each page manages its own `useState` for loading flags; `check_loading.js` verifies `{true}`/`{false}` pairing

---

## 6. Key Feature Workflows

### 6.1 Inventory Management

1. **Inventory list** (`InventoryPage`) — paginated table with filters (warehouse, category, product, status, search), summary cards (total records, low stock, out of stock), and "Needs Attention" section
2. **Inventory detail** (`InventoryDetailPage`) — per-product warehouse breakdown showing quantity, reorder level, aggregate stock status per row, total aggregation with unit-incompatibility detection
3. **Stock adjustment** (`StockAdjustmentModal`) — Owner-only modal that computes `quantityDelta = newQty - currentQty`, validates integer input, and records the movement with reason
4. **Warehouse inventory** (`WarehousesPage` at `/warehouses/:id/inventory`) — inventory for a specific warehouse
5. **Warehouse detail** (`WarehouseDetailPage` at `/warehouses/:id`) — warehouse info, stock summary table, links to inventory view

### 6.2 Sales (Retail & Wholesale)

1. **Dashboard** (`DashboardPage`) — summary cards, sales chart, low stock alerts, recent movements
2. **Sales list** (`SalesPage`) — paginated, fetches `/dashboard/summary` + `/sales/recent` via `Promise.all`
3. **Retail sales** (`RetailSalesPage`) — product search with real-time availability, quantity validation against stock, step={1} integer inputs
4. **Wholesale orders** (`WholesaleOrderPage`) — multi-line order entry with stock availability check, aggregate total calculation
5. **Sale detail** (`SaleDetailPage`) — full sale view with items, payments, deliveries, returns, fulfilment tracking
6. **Sales list** (`RetailSalesListPage`) — history of completed sales

### 6.3 Forecasting

- **Frontend** (`ForecastingPage`) — selects product + period, runs forecast via API, displays model comparison (MAE, RMSE)
- **Backend** (`forecastController.js`) — spawns `forecasting/scripts/run_forecast.py` which computes 4 models:
  - Moving Average
  - Weighted Moving Average
  - Linear Regression
  - Random Forest
- Results stored in `forecast` table, retrievable via `/api/forecast/results/:productId`

### 6.4 Reporting

15 report types accessible via `/reports` with filter parameters (startDate, endDate, customerId, status, search):

| Report | Source Data |
|--------|-------------|
| Sales | `sale` + `sale_item` + `customer` |
| Product Sales | Aggregated by product |
| Retail/Wholesale Sales | Split by `saleType` |
| Inventory Stock | Current stock levels |
| Warehouse Stock | Per-warehouse inventory |
| Low Stock | Aggregate-based (total ≤ max reorder level) |
| Out of Stock | Aggregate-based (total = 0) |
| Customer Payments | Payment history |
| Outstanding Balances | Customer balance rollups |
| Goods Receiving | `goods_receipt` + `goods_receipt_item` |
| Sales Returns | Return history |
| Deliveries | Delivery status tracking |
| Material Issues | Credit/issue tracking |
| External Procurements | Supplier orders |
| Forecast Results | `forecast` table with model metrics |

---

## 7. Authentication & Authorization

### JWT Flow

1. User logs in via `LoginPage` → `POST /auth/login` with username + password
2. Server verifies bcrypt hash, loads user from MySQL, creates JWT with `{ userId, username, role }` and 20-hour expiry
3. Client stores `token` in `localStorage.authToken` and `user` in `localStorage.authUser`
4. `apiRequest()` attaches `Authorization: Bearer <token>` to every API call
5. `authenticate` middleware verifies JWT on every protected route
6. `allowRoles("Owner")` guards Owner-only routes (e.g., `/users`, inventory adjustments)

### Session Recovery

When a token expires (401) or is revoked (403):
1. `apiRequest` clears localStorage and dispatches `auth:expired` custom event
2. `AuthenticatedLayout` listener calls `navigate("/login", { replace: true })` — SPA navigation
3. User lands on login page with no hard page reload

### Role-Based Access

| Role | Capabilities |
|------|-------------|
| **Owner** | All pages; can adjust inventory, manage users, view all reports |
| **Staff** | Dashboard, inventory, sales, customers, suppliers; cannot adjust stock, manage users |

---

## 8. Development Workflow

### Commands

```bash
# Server
cd server
node server.js                           # Start Express server (port 5000)
node --test validation.test.js controller-error.test.js  # 72 tests
npx eslint server/                       # Lint server code

# Client
cd client
npm run dev                              # Vite dev server (port 5173, proxies to :5000)
npm run build                            # Production build
npm run lint                             # ESLint
npm run check                            # setLoading(true)/setLoading(false) pairing verification
```

### Quality Gates

- **Client lint**: 0 errors (ESLint)
- **Server lint**: 0 errors (ESLint)
- **Tests**: 72/72 pass
- **Build**: succeeds (81 modules transformed)
- **Loading pairing**: 17/17 pages pass `check_loading.js`

### Database Migration

Migrations run idempotently via:
```sql
SET @sql = (
  SELECT IF(COUNT(*) = 0, 'ALTER TABLE ...', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '...' AND COLUMN_NAME = '...'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
```

---

## 9. HCI / UX Design

The system follows a principled HCI approach:

### Navigation Model
```
Warehouses → Warehouse Detail → Inventory at Location
```
Each level provides clear context: the Warehouse Detail page shows warehouse info + stock summary with a "View Inventory" action.

### Consistency
- All pages use `PageHeader` (title + description)
- Shared component barrel ensures visual consistency
- Action buttons follow consistent variant patterns

### Feedback
- Loading states with spinners
- Error alerts with dismiss
- Success messages for CRUD operations
- Real-time validation in forms

### Discoverability
- Sidebar with 6 clearly labeled navigation groups
- Breadcrumbs showing path
- Tooltips on icon buttons
- Color-coded StatusBadge for stock status (green = available, yellow = low, red = out of stock)

---

## 10. Security Considerations

- **JWT secret**: 64-character hex string, validated at startup (≥32 chars, not a placeholder)
- **Password hashing**: bcrypt with 12 rounds
- **Input validation**: All API endpoints validate input server-side
- **SQL injection**: Parameterized queries throughout (using `?` placeholders)
- **CORS**: Restricted to `CLIENT_ORIGIN` (localhost:5173 in dev)
- **Error handling**: Generic error messages in production (stack traces logged server-side only)
- **Account provisioning**: Owner accounts are provisioned via `npm run seed:owner` inside `server/` using `SEED_OWNER_USERNAME` and `SEED_OWNER_PASSWORD` from `server/.env` (`002_sample_users.sql` is deprecated)

---

## 11. System Characteristics

| Characteristic | Value |
|---------------|-------|
| Response locale | en-MM |
| Currency display | MMK suffix (e.g., "5,000 MMK") |
| Quantity format | Integer, no decimals (e.g., "1,000") |
| Number format | `Intl.NumberFormat("en-MM")` |
| Token expiry | 20 hours |
| Page size | Configurable: 10, 25, 50, 100 |
| Total pages | 27 client pages + 22 server route files + 18 controllers + 13 shared components + 21 icons |
| Database tables | 7 core (001) + additional (sales, customers, etc.) |
| Migration files | 6 idempotent SQL files |
