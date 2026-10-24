import { useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { filterNavigationByRole } from "../../utils/navigationUtils";
import ConfirmationDialog from "../ConfirmationDialog";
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
  ProfileIcon,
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

export default function Sidebar({ user, collapsed = false, onNavigate, onLogout }) {
  const role = user?.role;
  const location = useLocation();
  const [expandedGroups, setExpandedGroups] = useState({});
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const visibleGroups = useMemo(() => filterNavigationByRole(navigationGroups, role), [role]);
  const activeGroup = visibleGroups.find((group) => group.items.some((item) => (
    item.path === "/" ? location.pathname === "/" : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
  )));

  return (
    <>
    <aside
      className={`
        ${collapsed ? "w-16" : "w-48"}
        sticky top-0 flex h-screen shrink-0 flex-col bg-slate-900 text-white transition-all duration-300
      `}
    >
      <div className="flex h-16 items-center justify-between px-4">
        {!collapsed && <h1 className="text-xl font-bold">Tun Pipe Shop</h1>}
        {collapsed && <h1 className="text-lg font-bold">TPS</h1>}
      </div>

      <nav className="min-h-0 flex-1 space-y-2 overflow-y-auto py-3" aria-label="Primary navigation">
        {visibleGroups.map((group) => {
          const visibleItems = group.items;
          if (visibleItems.length === 0) return null;
          const isDashboardGroup = visibleItems.length === 1 && visibleItems[0].path === "/";
          const isExpanded = expandedGroups[group.label] ?? activeGroup?.label === group.label;
          const GroupIcon = visibleItems[0].icon;

          return (
            <div key={group.label} className="px-2">
              {isDashboardGroup ? (
                <ul className="space-y-1">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          end
                          onClick={onNavigate}
                          aria-label={item.label}
                          title={collapsed ? item.label : undefined}
                          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${isActive ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}
                        >
                          <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true"><Icon /></span>
                          {!collapsed && <span>{item.label}</span>}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((current) => ({ ...current, [group.label]: !current[group.label] }))}
                    aria-expanded={isExpanded}
                    aria-label={collapsed ? group.label : undefined}
                    title={collapsed ? group.label : undefined}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide transition-colors ${activeGroup?.label === group.label ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-white"} ${collapsed ? "justify-center" : "justify-between"}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      {collapsed && <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true"><GroupIcon /></span>}
                      {!collapsed && <span>{group.label}</span>}
                    </span>
                    {!collapsed && <span aria-hidden="true" className={`transition-transform ${isExpanded ? "rotate-180" : ""}`}>⌄</span>}
                  </button>
                  {isExpanded && (
                    <ul className="mt-1 space-y-1">
                      {visibleItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.path}>
                            <NavLink
                              to={item.path}
                              end={item.path === "/"}
                              onClick={onNavigate}
                              aria-label={item.label}
                              title={collapsed ? item.label : undefined}
                              className={({ isActive }) => `
                                flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium
                                transition-colors duration-200
                                ${isActive ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}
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
                  )}
                </>
              )}
            </div>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-slate-700 p-2">
        <NavLink
          to="/profile"
          onClick={onNavigate}
          aria-label="My Profile"
          title={collapsed ? "My Profile" : undefined}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${isActive ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"} ${collapsed ? "justify-center" : ""}`}
        >
          <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true"><ProfileIcon className="h-5 w-5" /></span>
          {!collapsed && <span>My Profile</span>}
        </NavLink>
        <button
          type="button"
          onClick={() => setConfirmSignOut(true)}
          aria-label="Sign out"
          title={collapsed ? "Sign out" : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-rose-200 transition-colors hover:bg-rose-950/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 ${collapsed ? "justify-center" : ""}`}
        >
          <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true"><LogoutIcon /></span>
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </aside>
    <ConfirmationDialog
      isOpen={confirmSignOut}
      onClose={() => setConfirmSignOut(false)}
      onConfirm={() => { setConfirmSignOut(false); onLogout?.(); }}
      title="Sign out?"
      message="You will need to sign in again to continue."
      confirmLabel="Sign out"
      destructive
    />
    </>
  );
}
