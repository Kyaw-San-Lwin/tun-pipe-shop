import { NavLink } from "react-router-dom";
import {
  DashboardIcon,
  ProductsIcon,
  CategoriesIcon,
  WarehousesIcon,
  InventoryIcon,
  SearchIcon,
  CustomersIcon,
  SuppliersIcon,
  SalesIcon,
  PaymentsIcon,
  ReturnsIcon,
  DeliveriesIcon,
  MaterialIssuesIcon,
  ProcurementIcon,
  GoodsReceivingIcon,
  ForecastingIcon,
  ReportsIcon,
  UsersIcon,
  LogoutIcon,
} from "../icons";

const navigationGroups = [
  {
    label: "MAIN",
    items: [
      { label: "Dashboard", path: "/", icon: DashboardIcon },
    ],
  },
  {
    label: "PRODUCTS & INVENTORY",
    items: [
      { label: "Products", path: "/products", icon: ProductsIcon },
      { label: "Categories", path: "/categories", icon: CategoriesIcon },
      { label: "Warehouses", path: "/warehouses", icon: WarehousesIcon },
      { label: "Inventory", path: "/inventory", icon: InventoryIcon },
      { label: "Product Search", path: "/product-search", icon: SearchIcon },
    ],
  },
    {
    label: "SALES",
    items: [
      { label: "Sales", path: "/sales", icon: SalesIcon },
      { label: "Retail Sales", path: "/sales/retail", icon: SalesIcon },
      { label: "Wholesale Orders", path: "/sales/wholesale", icon: SalesIcon },
      { label: "Payments", path: "/payments", icon: PaymentsIcon },
      { label: "Sales Returns", path: "/sales-returns", icon: ReturnsIcon },
      { label: "Deliveries", path: "/deliveries", icon: DeliveriesIcon },
    ],
  },
  {
    label: "OPERATIONS",
    items: [
      { label: "Material Issues", path: "/material-issues", icon: MaterialIssuesIcon },
      { label: "External Procurement", path: "/external-procurements", icon: ProcurementIcon },
      { label: "Goods Receiving", path: "/goods-receiving", icon: GoodsReceivingIcon },
    ],
  },
  {
    label: "ANALYTICS",
    items: [
      { label: "Reports", path: "/reports", icon: ReportsIcon },
      { label: "Forecasting", path: "/forecasting", icon: ForecastingIcon },
    ],
  },
  {
    label: "MANAGEMENT",
    items: [
      { label: "Customers", path: "/customers", icon: CustomersIcon },
      { label: "Suppliers", path: "/suppliers", icon: SuppliersIcon },
      { label: "Users", path: "/users", icon: UsersIcon },
    ],
  },
];

const staffRestrictedPaths = new Set(["/users", "/forecasting", "/goods-receiving", "/external-procurements"]);

export default function Sidebar({ user, collapsed = false, onNavigate, onLogout }) {
  const role = user?.role;

  const visibleGroups = navigationGroups.filter((group) => {
    if (group.items.length === 0) return false;
    return group.items.some((item) => {
      if (role !== "Owner" && staffRestrictedPaths.has(item.path)) return false;
      return true;
    });
  }).map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (role !== "Owner" && staffRestrictedPaths.has(item.path)) return false;
      return true;
    }),
  }));

  return (
    <aside
      className={`
        ${collapsed ? "w-16" : "w-64"}
        flex flex-col bg-slate-900 text-white transition-all duration-300
      `}
    >
      <div className="flex h-16 items-center justify-between px-4">
        {!collapsed && <h1 className="text-xl font-bold">Tun Pipe Shop</h1>}
        {collapsed && <h1 className="text-lg font-bold">TPS</h1>}
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto py-4" aria-label="Primary navigation">
        {visibleGroups.map((group) => {
          const visibleItems = group.items;
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.label}>
              {!collapsed && (
                <p className="px-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {group.label}
                </p>
              )}
              <ul className="mt-2 space-y-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        end={item.path === "/"}
                        onClick={onNavigate}
                        className={({ isActive }) => `
                          flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium
                          transition-colors duration-200
                          ${
                            isActive
                              ? "bg-blue-600 text-white"
                              : "text-slate-300 hover:bg-slate-800 hover:text-white"
                          }
                        `}
                      >
                        <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true">
                          <Icon />
                        </span>
                        {!collapsed && <span>{item.label}</span>}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={onLogout}
        className={`
          flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium text-slate-300
          transition-colors hover:bg-slate-800 hover:text-white
          ${collapsed ? "justify-center" : ""}
        `}
      >
        <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true">
          <LogoutIcon />
        </span>
        {!collapsed && <span>Logout</span>}
      </button>
    </aside>
  );
}
