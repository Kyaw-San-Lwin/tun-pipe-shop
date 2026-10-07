## Objective
- Complete Timebox-1 (system foundation & master data) by implementing Customer Management and Supplier Management, then proceed to Timebox-2 (core operational transactions) including Sales, Goods Receiving, Payments, Sales Returns, Delivery, Material Issues, and External Procurement

## Important Details
- Backend: Express.js in `server/`, MySQL via `mysql2` pool, JWT auth (bcryptjs)
- Frontend: React + Vite + Tailwind CSS in `client/`
- Database: `tun_pipe_shop` MySQL with all transaction tables pre-created
- Sample data: 16 products, 16 customers, 5 suppliers, 10 warehouses, 7 users — login: `owner`/`TunPipe@2026`

## Work State
### Completed
- **Timebox-1 (foundational):** User management, Categories, Products (+product units), Warehouses, Inventory (movements/adjustments/stock status), Pricing Management
- **Backend Timebox-2:** All 6 transaction modules with controllers, routes, validation, and DB error handling
  - Sale controller with stock deduction and cancel-with-restoration
  - Goods receipt with allocation to warehouses/customers
  - Payment CRUD (Cash/Bank Transfer/Cheque/Other)
  - Sales return with inventory restoration
  - Delivery tracking with status transitions
  - Material issue with balance tracking
  - External procurement with Customer Order/Stock Replenishment
- **Frontend Timebox-2:** All pages implemented
  - SalesPage (retail/wholesale with pricing integration)
  - GoodsReceivingPage (receipt + allocation)
  - PaymentsPage (record/track payments)
  - SalesReturnsPage (select sale → return items with pricing)
  - DeliveriesPage (select sale → create delivery + update status)
  - MaterialIssuesPage (issue materials to customers)
  - ExternalProcurementsPage (customer orders + stock replenishment)
- **Tests:** 61 unit tests passing
- **Lint:** ESLint clean on both server and client

### Active
- None — all work complete

### Blocked
- None