const pageTitles = {
  "/": { title: "Dashboard", description: "Business overview and current operational status" },
  "/categories": { title: "Categories", description: "Organise products into categories" },
  "/products": { title: "Products", description: "Manage product information and units" },
  "/product-search": { title: "Product Search", description: "Find products and check availability" },
  "/customers": { title: "Customers", description: "Manage customer information and balances" },
  "/suppliers": { title: "Suppliers", description: "Manage supplier information" },
  "/warehouses": { title: "Warehouses", description: "Manage storage locations" },
  "/warehouses/:id": { title: "Warehouse Detail", description: "View and manage warehouse information" },
  "/warehouses/:id/inventory": { title: "Warehouse Inventory", description: "View stock at this location" },
  "/inventory": { title: "Inventory", description: "View stock across all storage locations" },
  "/inventory/product": { title: "Inventory Detail", description: "View stock by warehouse for a product" },
  "/sales": { title: "Sales", description: "Process retail and wholesale sales, track payments and deliveries" },
  "/payments": { title: "Payments", description: "Track customer payments and balances" },
  "/sales-returns": { title: "Sales Returns", description: "Process customer returns" },
  "/deliveries": { title: "Deliveries", description: "Track and update delivery status" },
  "/material-issues": { title: "Material Issues", description: "Track temporary materials issued to customers" },
  "/external-procurements": { title: "External Procurement", description: "Request materials from external sources" },
  "/forecasting": { title: "Forecasting", description: "Compare sales forecasting models" },
  "/reports": { title: "Reports", description: "Generate reports from sales, inventory and operational records" },
  "/users": { title: "Users", description: "Manage user accounts" },
  "/profile": { title: "My Profile", description: "Update your sign-in details" },
};

function getPageTitle(pathname) {
  const segment = pathname.split("/")[1];
  if (!segment) return pageTitles["/"];
  const base = `/${segment}`;
  return pageTitles[base] || null;
}

export { pageTitles, getPageTitle };
