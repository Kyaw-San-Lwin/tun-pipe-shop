# Page Design Matrix

This matrix documents the HCI design decisions for every page in the Tun Pipe Shop application, including layout structure, components used, interaction patterns, and known design decisions.

## 1. LoginPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/LoginPage.jsx` |
| **Purpose** | User authentication entry point |
| **Layout** | Centered card: `min-h-screen flex items-center justify-center bg-slate-50` |
| **Components** | Form, Input (email/password), Button (primary submit), Alert (error) |
| **Interaction** | Password visibility toggle (eye icon), submit on Enter, loading state during API call |
| **Notes** | Password toggle uses inline eye-icon button because `Input` component does not support action buttons |

## 2. DashboardPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/DashboardPage.jsx` |
| **Purpose** | High-level business overview for all roles |
| **Layout** | PageHeader + 6 summary cards (3 cols on xl+, 2 on sm) + Operational Alerts + charts (2 cols) |
| **Components** | PageHeader, SummaryCard (inline), Alert, EmptyState, LoadingState, Table |
| **Components Used** | SummaryCard (inline), Alert, EmptyState, LoadingState, Table, Chart.js (stock status, stock by warehouse, sales by month, top products) |
| **Interaction** | Summary cards auto-update from API; alerts show actionable items with recovery guidance |
| **Notes** | 6 key summary cards: Today's Sales, Low/Out of Stock, Pending Deliveries, Total Payments, Open Material Issues, Pending Procurement; charts below for deeper insight |

## 3. ProductsPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/ProductsPage.jsx` |
| **Purpose** | List and manage product catalogue |
| **Layout** | PageHeader (+ Add button) + warning Alert (no categories) + filter bar (search Input + type Select) + Table + ProductModal |
| **Components** | PageHeader, Alert, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | Search filters by name; type filter uses Select; Add/Edit opens modal with shared Input/Select; Delete triggers ConfirmationDialog |
| **Notes** | Warning alert shown when categories list is empty (prerequisite for adding products) |

## 4. CategoriesPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/CategoriesPage.jsx` |
| **Purpose** | Manage product categories |
| **Layout** | PageHeader (+ Add button) + filter bar (search Input) + Table + CategoryModal |
| **Components** | PageHeader, Input, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | Search filters by category name; Add/Edit opens modal; Delete triggers ConfirmationDialog |
| **Notes** | Search functionality added (was previously missing) |

## 5. ProductDetailsPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/ProductDetailsPage.jsx` |
| **Purpose** | Detailed view of a single product with units and pricing |
| **Layout** | PageHeader + summary card + pricing table + units table + UnitModal |
| **Components** | PageHeader, Table, Modal, Input, Select, Button, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | View product details; manage units via modal (Add/Edit/Delete); pricing rules visible per unit |
| **Notes** | Pricing table is read-only (pricing managed via PricingController); units table has inline action buttons |

## 6. ProductSearchPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/ProductSearchPage.jsx` |
| **Purpose** | Product search for sales flow (retail/wholesale) |
| **Layout** | PageHeader + search Input + filter Select + results Table (with availability per warehouse) |
| **Components** | PageHeader, Input, Select, Table, Button, StatusBadge |
| **Interaction** | Search by product name; filter by pricing rule; add to sale from results |
| **Notes** | Availability table shows stock per warehouse with StatusBadge (In Stock / Low Stock / Out of Stock) |

## 7. WarehousesPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/WarehousesPage.jsx` |
| **Purpose** | Manage warehouse storage locations |
| **Layout** | PageHeader (+ Add button) + SummaryCards (Total Locations, Main Shop, External Storage) + filter bar + Table + WarehouseModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog, Alert, SummaryCard (inline) |
| **Interaction** | Search by warehouse name; type filter (Main Shop / External Storage); status filter (Active / Inactive); Add/Edit opens modal |
| **Notes** | Summary cards appear at top showing counts of each warehouse type |

## 8. InventoryPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/InventoryPage.jsx` |
| **Purpose** | Manage stock levels across warehouses |
| **Layout** | PageHeader (+ Adjust Stock button) + filter bar (product, warehouse) + Table + StockAdjustmentModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Filter by product name and warehouse; adjust stock via modal with Input for quantity |
| **Notes** | Stock status badge: In Stock (green), Low Stock (amber), Out of Stock (rose) |

## 9. CustomersPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/CustomersPage.jsx` |
| **Purpose** | Manage customer records (retail and wholesale) |
| **Layout** | PageHeader (+ Add button) + filter bar (search Input + type Select) + Table + CustomerModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | Search by customer name; filter by customer type (Retail/Wholesale); Add/Edit via modal |
| **Notes** | Customer type affects sales flow (wholesale shows pricing tier) |

## 10. SuppliersPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/SuppliersPage.jsx` |
| **Purpose** | Manage supplier records |
| **Layout** | PageHeader (+ Add button) + filter bar (search Input) + Table + SupplierModal |
| **Components** | PageHeader, Input, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | Search by supplier name; Add/Edit via modal with Input/Select |
| **Notes** | Supplier contact info editable in modal |

## 11. UsersPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/UsersPage.jsx` |
| **Purpose** | Manage user accounts (Owner role only) |
| **Layout** | PageHeader (+ Add User button) + Table + UserModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState, ConfirmationDialog |
| **Interaction** | Add/Edit users with role selection (Owner/Staff); password reset; status activation/deactivation |
| **Notes** | Role-based access: Staff users cannot access this page (Redirected via RequireOwner) |

## 12. SalesPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/SalesPage.jsx` |
| **Purpose** | Process retail and wholesale sales |
| **Layout** | PageHeader (tabs for Retail/Wholesale) + sale form (product, customer, items) + payment modal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, LoadingState |
| **Interaction** | Tab switch between Retail/Wholesale; product search/add; customer selection (wholesale); payment modal with method Select |
| **Notes** | "Timebox 2" dev badge removed; Create Sale button moved to PageHeader action slot |

## 13. SalesReturnsPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/SalesReturnsPage.jsx` |
| **Purpose** | Process customer sales returns |
| **Layout** | PageHeader + sale selector (Input) + items table + ReturnModal |
| **Components** | PageHeader, Input, Modal, Table, Button, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Search for an existing sale to return; add return items; process refund |
| **Notes** | Sale selector uses shared Input component; table-level inline controls for quantity remain raw inputs |

## 14. DeliveriesPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/DeliveriesPage.jsx` |
| **Purpose** | Track and manage product deliveries to customers |
| **Layout** | PageHeader + filter bar (search Input + status Select) + Table + DeliveryModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Search by delivery ID or customer; filter by status; update delivery status via modal |
| **Notes** | Sale selector in modal uses shared Input; status badges: Delivered (green), In Transit (cyan), Pending (amber) |

## 15. MaterialIssuesPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/MaterialIssuesPage.jsx` |
| **Purpose** | Track material issues to plumbers (internal lending) |
| **Layout** | PageHeader + filter bar (search Input + status Select) + Table + IssueModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Search by customer name; filter by status; issue/return materials via modal |
| **Notes** | Table-level inline controls for quantity remain raw inputs; customer select uses raw select |

## 16. ExternalProcurementsPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/ExternalProcurementsPage.jsx` |
| **Purpose** | Manage procurement requests from external sources |
| **Layout** | PageHeader + filter bar (search Input + status Select) + Table + ProcurementModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Search by procurement ID; filter by status; approve/request via modal |
| **Notes** | Staff users cannot access page |

## 17. GoodsReceivingPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/GoodsReceivingPage.jsx` |
| **Purpose** | Receive goods from suppliers |
| **Layout** | PageHeader + Table + ReceiveModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Select procurement; verify received quantities; mark as received |
| **Notes** | Staff users cannot access page |

## 18. PaymentsPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/PaymentsPage.jsx` |
| **Purpose** | Manage customer payments |
| **Layout** | PageHeader + filter bar (search Input + method Select) + Table + PaymentModal |
| **Components** | PageHeader, Input, Select, Table, Button, Modal, StatusBadge, LoadingState, EmptyState |
| **Interaction** | Search by customer; filter by payment method/status; record payments via modal |
| **Notes** | Payment status badges: Paid (green), Partially Paid (amber), Outstanding (rose), Failed (rose) |

## 19. ForecastingPage
| Attribute | Detail |
|-----------|--------|
| **File** | `client/src/pages/ForecastingPage.jsx` |
| **Purpose** | Sales forecasting and trend analysis |
| **Layout** | PageHeader + Run Forecast section + forecasts table |
| **Components** | PageHeader, Input, Button, Table, StatusBadge, LoadingState, EmptyState, Alert |
| **Interaction** | Run forecast for selected product/date range; view forecast results in table |
| **Notes** | Staff users cannot access page; forecast data is predictive analytics |
