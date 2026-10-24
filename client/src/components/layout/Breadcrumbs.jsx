import { NavLink, useLocation } from "react-router-dom";

const routeLabels = {
  "/": "Dashboard",
  "/categories": "Categories",
  "/products": "Products",
  "/product-search": "Product Search",
  "/customers": "Customers",
  "/suppliers": "Suppliers",
  "/warehouses": "Warehouses",
  "/inventory": "Inventory",
  "/inventory/product": "Inventory Detail",
  "/sales": "Sales",
  "/sales/retail": "Retail Sales",
  "/sales/retail/new": "New Retail Sale",
  "/sales/wholesale": "Wholesale Orders",
  "/sales/wholesale/new": "New Wholesale Order",
  "/goods-receiving": "Goods Receiving",
  "/payments": "Payments",
  "/sales-returns": "Sales Returns",
  "/deliveries": "Deliveries",
  "/material-issues": "Material Issues",
  "/external-procurements": "External Procurement",
  "/forecasting": "Forecasting",
  "/reports": "Reports",
  "/users": "Users",
  "/profile": "My Profile",
};

export default function Breadcrumbs() {
  const location = useLocation();
  const { pathname } = location;

  const segments = pathname.split("/").filter(Boolean);

  if (segments.length === 0) {
    return null;
  }

  const breadcrumbs = [];
  let accumulatedPath = "";

  segments.forEach((segment, index) => {
    accumulatedPath += `/${segment}`;
    const isParam = segment.match(/^[0-9]+$/);
    if (isParam && index === segments.length - 1) {
      breadcrumbs.push({
        label: "Details",
        path: null,
        current: true,
      });
      return;
    }

    if (isParam) {
      breadcrumbs.push({
        label: "Warehouse",
        path: accumulatedPath,
      });
      return;
    }

    const label = routeLabels[accumulatedPath] || segment.charAt(0).toUpperCase() + segment.slice(1);

    if (index === segments.length - 1) {
      breadcrumbs.push({ label, path: null, current: true });
    } else {
      breadcrumbs.push({ label, path: accumulatedPath });
    }
  });

  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center overflow-hidden text-sm text-slate-500">
      <ol className="flex min-w-0 items-center whitespace-nowrap">
        {breadcrumbs.map((crumb, index) => (
          <li key={index} className={`flex min-w-0 items-center ${crumb.current ? "max-w-[42vw]" : "max-w-[28vw]"}`}>
            {index > 0 && <span className="mx-2 text-slate-300">/</span>}
            {crumb.current ? (
              <span className="truncate font-medium text-slate-700">{crumb.label}</span>
            ) : (
              <NavLink
                to={crumb.path}
                className="text-slate-500 hover:text-slate-700 hover:underline"
              >
                {crumb.label}
              </NavLink>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
