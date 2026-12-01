# Web-Based Retail & Wholesale Management System with Comparative Sales Forecasting for Tun Pipe Shop

A full-stack web application built for **Tun Pipe Shop** (Hinthada) to manage multi-location pipe inventory, retail and wholesale sales, procurement, deliveries, customer accounts, and comparative monthly demand forecasting.

---

## 1. Project Overview

Tun Pipe Shop operates a main retail shop alongside multiple external storage warehouses, handling both walk-in retail transactions and contract wholesale orders. This system digitizes end-to-end store operations—from product catalog and multi-warehouse stock tracking to sales, payments, returns, deliveries, material issues, and external procurement—while providing a Python-powered comparative sales forecasting module to support inventory planning.

---

## 2. Project Objectives

- Centralize product, category, customer, supplier, and multi-warehouse inventory management.
- Support distinct workflows for **Retail Sales** (immediate walk-in checkout) and **Wholesale Orders** (credit/partial payments, fulfilment allocation, and line-level delivery tracking).
- Enforce inventory and financial integrity using database transactions, idempotency keys, and unit-conversion tracking.
- Provide role-based access control separating **Owner** administrative/analytical capabilities from **Staff** day-to-day operations.
- Compare multiple statistical and machine learning forecasting models on historical monthly sales data using chronological hold-out validation (MAE and RMSE).

---

## 3. Main Implemented Features

### Core Operations & Master Data
- **Authentication & User Management:** JWT-based login, active-user verification, profile self-service, and Owner-managed user accounts with `Owner` and `Staff` roles.
- **Catalog & Pricing:** Categories, products, product units (with inventory unit conversion factors and tracking policies), and retail/wholesale/customer-specific pricing rules.
- **Multi-Location Inventory:** Stock tracking across the main shop and external warehouses, aggregate cross-warehouse stock status (`In Stock`, `Low Stock`, `Out of Stock`), manual stock adjustments, and inter-warehouse stock transfers.

### Transactions & Logistics
- **Retail Sales:** Walk-in POS-style checkout with cart management, fractional retail quantity support, idempotent submission, and integrated payment recording.
- **Wholesale Orders & Fulfilment:** Order creation, customer-specific pricing, warehouse fulfilment allocation, and order cancellation with stock restoration.
- **Payments & Customer Accounts:** Cash, Bank Transfer, Cheque, and Other payment recording, payment allocation against wholesale invoices, and customer ledger/balance tracking.
- **Goods Receiving:** Batch and single-line goods receiving from suppliers, cargo/transit status tracking with audit history, and warehouse/customer allocation.
- **Deliveries:** Line-level delivery tracking with packaging notes and status transitions.
- **Sales Returns:** Itemized return processing with inventory restoration.
- **Material Issues:** Issuing materials to customers, return tracking, and consumption ledger closure.
- **External Procurement:** Managing customer-order and stock-replenishment procurements.

### Analytics & Forecasting
- **Dashboard & Reports:** Operational KPIs and financial/inventory/sales reporting views with Chart.js visualizations.
- **Comparative Sales Forecasting:** Monthly demand forecasting per product and product unit, comparing four models with MAE/RMSE accuracy metrics and historical trend charts.

---

## 4. User Roles and Permissions

| Capability / Module | Owner | Staff |
|---|---|---|
| Dashboard & Profile (`/`, `/profile`) | Yes | Yes |
| Categories, Products, Product Search, Customers, Suppliers | Yes | Yes |
| Pricing Rules (create / edit / delete / status) | Yes | No |
| Warehouses & Inventory (view, adjust, transfer) | Yes | Yes |
| Retail Sales & Wholesale Orders | Yes | Yes |
| Payments, Sales Returns, Deliveries, Material Issues | Yes | Yes |
| Goods Receiving (`/goods-receiving`) | Yes | No |
| External Procurements (`/external-procurements`) | Yes | No |
| User Management (`/users`) | Yes | No |
| Comparative Sales Forecasting (`/forecasting`) | Yes | No |
| Business Reports (`/reports`) | Yes | No |

Permissions are enforced both in the React router (`RequireOwner`, `RequireMaterialIssueAccess`) and on the Express backend via `authenticate` and `allowRoles(...)` middleware.

---

## 5. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8, Tailwind CSS 4, React Router DOM 7, Chart.js 4 |
| **Backend** | Node.js (ES Modules), Express 5, `mysql2`, `jsonwebtoken`, `bcryptjs`, `cors`, `morgan`, `dotenv` |
| **Database** | MySQL 8.0 (InnoDB, versioned SQL migrations) |
| **Forecasting** | Python 3, `pandas`, `numpy`, `scikit-learn`, `pymysql` |
| **Testing & Linting** | Node.js built-in test runner (`node --test`), Python `unittest`, Playwright, ESLint |

---

## 6. System Architecture

```text
┌───────────────────────────────┐
│   React + Vite Frontend       │  Port 5173 (dev)
│   (client/)                   │  Proxies /api/* → 127.0.0.1:5000
└──────────────┬────────────────┘
               │ HTTP / JSON (Bearer JWT)
               ▼
┌───────────────────────────────┐
│   Express 5 REST API          │  Port 5000
│   (server/src/)               │  JWT auth, role guards, transactions
└──────┬────────────────┬───────┘
       │ mysql2 pool    │ child_process.spawn()
       ▼                ▼
┌─────────────┐  ┌──────────────────────────────────┐
│ MySQL 8.0   │  │ Python Forecasting CLI           │
│ Database    │◄─┤ forecasting/scripts/run_forecast.py
└─────────────┘  │ (pandas, numpy, scikit-learn)    │
                 └──────────────────────────────────┘
```

When an Owner triggers a forecast via `POST /api/forecast/run`, the Express controller spawns `forecasting/scripts/run_forecast.py` (preferring `forecasting/.venv` if present, or `PYTHON_CMD` / system Python), which queries completed sales from MySQL, runs the selected models, and returns JSON results that the backend validates and persists.

---

## 7. Project Folder Structure

```text
tun-pipe-shop/
├── .github/workflows/          # CI schema check workflow
├── client/                     # React + Vite + Tailwind CSS frontend
│   ├── public/                 # Static icons
│   ├── src/                    # Pages, components, hooks, API client, utils
│   ├── test/                   # Frontend unit tests
│   ├── check_loading.js        # Verifies setLoading(true)/setLoading(false) pairing
│   └── vite.config.js          # Vite dev server & /api proxy config
├── database/                   # Canonical migrations (0001..0015), legacy scripts, docs
│   ├── fixtures/               # Legacy schema test fixture template
│   ├── migrations/             # Ordered reproducible SQL migrations + baseline JSON
│   └── upgrade-plans/          # Forward-only legacy upgrade proposals
├── docs/                       # Audit reports, browser evidence, design & HCI docs
├── forecasting/                # Python comparative sales forecasting module
│   ├── scripts/run_forecast.py # CLI entry point invoked by Express
│   ├── services/               # Data prep, 4 forecasting models, MAE/RMSE evaluation
│   ├── tests/                  # Python unittest suite
│   └── requirements.txt        # Python dependencies
├── scripts/                    # Canonical schema generator for CI
├── server/                     # Node.js + Express backend
│   ├── src/
│   │   ├── config/             # MySQL connection pool
│   │   ├── controllers/        # Route handlers & controller unit tests
│   │   ├── middleware/         # JWT auth, role checks, error handling
│   │   ├── routes/             # Express route definitions
│   │   ├── scripts/            # Migration runner, owner seeding, test DB reset
│   │   ├── services/           # Stock, fulfilment, customer account services
│   │   └── utils/              # Date, idempotency, SQL helpers
│   └── verify-*-readonly.mjs   # Read-only schema verification scripts
├── test/                       # Playwright UI (mocked) & E2E (live) test specs
├── playwright.config.js        # Playwright config for mocked UI tests
├── playwright.e2e.config.js    # Playwright config for live forecasting E2E tests
└── package.json                # Root devDependency (@playwright/test)
```

---

## 8. Prerequisites

- **Node.js** `^20.19.0` or `>=22.12.0` (required by Vite 8.3.0; Node.js 22 LTS recommended) and **npm**
- **MySQL Server** (8.0+ recommended)
- **Python 3** (with `venv` and `pip`)
- **Git**

---

## 9. Installation Instructions

Run the following commands starting from your parent workspace folder:

```bash
# 1. Clone repository and enter the project root
git clone https://github.com/Kyaw-San-Lwin/tun-pipe-shop.git
cd tun-pipe-shop

# 2. From the project root: install root devDependencies (Playwright)
npm install

# 3. Install backend dependencies
cd server
npm install

# 4. Install frontend dependencies and return to project root
cd ../client
npm install
cd ..
```

---

## 10. Python Forecasting Setup

From the project root (`tun-pipe-shop/`), create a virtual environment inside `forecasting/.venv` and install the pinned dependencies:

```bash
cd forecasting
python -m venv .venv
```

Activate the virtual environment, install packages, and return to the project root:

**Windows (PowerShell):**
```powershell
# Run inside forecasting/
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd ..
```

**macOS / Linux / Git Bash:**
```bash
# Run inside forecasting/
source .venv/bin/activate   # On Windows Git Bash: source .venv/Scripts/activate
pip install -r requirements.txt
cd ..
```

The backend automatically detects `forecasting/.venv` if it exists; otherwise you can set `PYTHON_CMD` in `server/.env`.

---

## 11. MySQL Database Setup

1. Create a target MySQL database (e.g., `tun_pipe_shop` for local development or `tun_pipe_shop_test` for testing):
   ```sql
   CREATE DATABASE IF NOT EXISTS tun_pipe_shop CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Configure `server/.env` with your MySQL connection details (see Section 12).
3. From the project root (`tun-pipe-shop/`), run the canonical migration runner:
   ```bash
   cd server
   npm run db:migrate -- --database tun_pipe_shop
   ```
   This applies `database/migrations/0001_application_baseline.sql` through `0015_retail_checkout_payment.sql` in order and records checksums in `schema_migrations`.
4. Still inside `server/`, seed an initial Owner account using the credentials configured in `server/.env` (`SEED_OWNER_USERNAME` and `SEED_OWNER_PASSWORD`), then return to the project root:
   ```bash
   npm run seed:owner
   cd ..
   ```

> **WARNING – Destructive Test Database Reset:**
> From `server/`, `npm run db:test:reset` **drops and recreates** the `tun_pipe_shop_test` database and re-applies all migrations. It must **only** target the disposable `tun_pipe_shop_test` database and must **never** be run against a production database or any database containing real business data.

---

## 12. Environment Variable Configuration

Never commit real `.env` files. Create local `.env` files from the provided `.env.example` templates.

### Backend (`server/.env`)
Copy `server/.env.example` to `server/.env` and update the values:

| Variable | Description | Default / Example |
|---|---|---|
| `PORT` | Express API port | `5000` |
| `CLIENT_ORIGIN` | Allowed CORS origin(s) | `http://localhost:5173` |
| `DB_HOST` | MySQL host | `localhost` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_NAME` | MySQL database name | `tun_pipe_shop` |
| `DB_USER` | MySQL username | `root` |
| `DB_PASSWORD` | MySQL password | *(set your local password)* |
| `JWT_SECRET` | Unique secret (32+ chars required in production) | *(generate a strong random string)* |
| `JWT_EXPIRES_IN` | JWT token lifetime | `8h` |
| `SEED_OWNER_USERNAME` | Initial owner username for `seed:owner` | `owner` |
| `SEED_OWNER_PASSWORD` | Initial owner password (8+ chars) | *(set a secure password)* |
| `PYTHON_CMD` | *(Optional)* Override Python executable path | Auto-detects `forecasting/.venv` |
| `FORECAST_TIMEOUT_MS` | *(Optional)* Python forecast timeout in ms | `30000` |

### Frontend (`client/.env`)
Copy `client/.env.example` to `client/.env` if you need to override the API URL:

| Variable | Description | Example |
|---|---|---|
| `VITE_API_URL` | Base API URL for `apiRequest()` | `http://localhost:5000/api` |

When running `npm run dev` in `client/`, Vite proxies `/api` requests to `http://127.0.0.1:5000` automatically.

### Python Forecasting (`forecasting/`)
`forecast_service.py` reads `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and optional `MA_WINDOW_SIZE` (default `3`) from environment variables. When invoked by the Express backend, it inherits the server's environment variables automatically. When running `run_forecast.py` standalone from a terminal, ensure those variables are exported in your shell.

---

## 13. Running the Application

Start the backend and frontend in separate terminals, each beginning from the project root (`tun-pipe-shop/`):

**Terminal 1 – Backend API (port 5000):**
```bash
cd server
npm run dev
```
Or for non-watch startup: `npm start`.

**Terminal 2 – Frontend Dev Server (port 5173):**
```bash
cd client
npm run dev
```

Open `http://localhost:5173` in your browser. To build the frontend for production (from the project root):
```bash
cd client
npm run build
cd ..
```

---

## 14. Automated Testing & Linting

Unless noted otherwise, start each command sequence from the project root (`tun-pipe-shop/`).

### Backend Unit & Integration Tests
```bash
cd server
npm test
cd ..
```
Runs `node --test --test-concurrency=1` across controller, service, validation, middleware, and MySQL integration tests. Integration tests target `tun_pipe_shop_test` (ensure `DB_*` variables and `tun_pipe_shop_test` are configured before running DB-backed tests).

### Frontend Unit Tests, Checks & Linting
```bash
# Run from the project root (quotes ensure PowerShell and Git Bash compatibility)
node --test "client/test/*.test.js" "client/src/**/*.test.js"

# Verify setLoading(true)/setLoading(false) pairing across pages
node client/check_loading.js

# Lint client source
cd client
npm run lint
cd ..
```

### Backend Linting
```bash
cd server
npm run lint
cd ..
```

### Python Forecasting Unit Tests
Run from the project root using the virtual environment Python (or after activating `.venv`):

**Windows (PowerShell):**
```powershell
cd forecasting
.\.venv\Scripts\python.exe -m unittest discover -s tests
cd ..
```

**macOS / Linux / Git Bash:**
```bash
cd forecasting
.venv/bin/python -m unittest discover -s tests   # On Windows Git Bash: .venv/Scripts/python.exe -m unittest discover -s tests
cd ..
```

### Playwright UI Tests (Mocked API)
Uses `playwright.config.js` (port `5174`). All API requests are intercepted with `page.route()`, so no running backend or database is required—start the Vite dev server on port 5174 in one terminal and run Playwright from the project root in a second terminal:
```bash
# Terminal 1 (from project root)
cd client
npm run dev -- --port 5174

# Terminal 2 (from project root)
npx playwright test
```

### Playwright Live End-to-End Tests (Forecasting)
Uses `playwright.e2e.config.js` (`test/forecasting.e2e.spec.mjs`). Run from the project root; this suite spawns the real Express server, Vite dev server (port `5174`), and Python forecasting scripts against the disposable `tun_pipe_shop_test` database:
```bash
# From project root
npx playwright test --config=playwright.e2e.config.js
```

---

## 15. Forecasting Models and Comparison Functionality

The forecasting module (`forecasting/services/forecast_service.py`) aggregates completed `sale_item` quantities by calendar month (`YYYY-MM`), fills missing intermediate months with `0`, and evaluates models using **walk-forward chronological hold-out validation** (`TRAIN_SPLIT = 0.7`) on **MAE** (Mean Absolute Error) and **RMSE** (Root Mean Squared Error). Results are ranked by lowest MAE.

| Model | Minimum Monthly Data Points | Implementation Details |
|---|---|---|
| **Moving Average** | 4 | Mean of the last `MA_WINDOW_SIZE` (default `3`) months |
| **Weighted Moving Average** | 4 | Weighted average of the last 3 months using weights `[0.1, 0.3, 0.6]` |
| **Linear Regression** | 6 | `scikit-learn` `LinearRegression` using time index, lag-1, lag-3, 3-month rolling mean, and month-of-year (`i % 12`) |
| **Random Forest** | 8 | `scikit-learn` `RandomForestRegressor(n_estimators=100, random_state=42)` with the same 5 engineered features |

If a product unit has fewer than 4 monthly periods, forecasting returns `Insufficient Data`. Models requiring 6 or 8 months are individually marked `Insufficient Data` when total history falls below their threshold.

---

## 16. Security Considerations

- **JWT Authentication:** Tokens are signed with `JWT_SECRET` and verified on every protected API request; user `Active` status is re-checked in MySQL. In `NODE_ENV=development` or `test`, `server.js` generates an ephemeral fallback secret if `JWT_SECRET` is missing or uses a known placeholder; in production, startup fails if `JWT_SECRET` is unset.
- **Password Hashing:** User passwords are hashed with `bcryptjs` (cost factor 12).
- **Parameterized Queries:** Database queries use `mysql2` and `pymysql` parameterized placeholders to prevent SQL injection.
- **Idempotency & Transactions:** Checkout, payment, return, and goods-receipt workflows use database transactions and idempotency keys to prevent duplicate financial/stock mutations.
- **Secret Hygiene:** `.env` files are gitignored; always use unique `JWT_SECRET` and `DB_PASSWORD` values locally and never commit real credentials.

---

## 17. Known Limitations

- **Local Deployment Focus:** The system is configured for local/on-premise execution (`localhost` MySQL, Vite dev server, local Python `.venv`) and is not deployed to a cloud production environment.
- **Forecasting Data Horizon:** Monthly aggregation requires at least 4–8 months of completed sales per product unit for all four models to produce valid comparisons.
- **Legacy Database Adoption:** Existing pre-migration databases without a `schema_migrations` table require a reviewed upgrade path rather than automatic migration (see `database/MIGRATIONS.md`).

---

## 18. Future Improvements

- Automated scheduled retraining/forecast generation and low-stock reorder alerts.
- Exportable PDF/Excel invoices, delivery notes, and management reports.
- Multi-branch / cloud deployment configuration with HTTPS reverse-proxy setup.
- Additional forecasting models (e.g., Exponential Smoothing / SARIMA) for seasonal pipe demand.

---

## 19. Academic Project Information

- **Project Title:** Web-Based Retail & Wholesale Management System with Comparative Sales Forecasting for Tun Pipe Shop
- **Project Type:** Final Year Project (FYP)
- **Target Business:** Tun Pipe Shop (Hinthada)
