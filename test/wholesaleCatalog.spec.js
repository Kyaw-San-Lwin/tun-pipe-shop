const { test, expect } = require("@playwright/test");

const product = { productId: 1, productName: "PVC Pipe 2 inch", status: "Active" };
const unit = { productUnitId: 11, productId: 1, unitName: "Piece", unitType: "Count", conversionType: "Variable", isSalesUnit: true, status: "Active" };
const pricing = [
  { productId: 1, productUnitId: 11, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: 100, customerId: null, status: "Active" },
  { productId: 1, productUnitId: 11, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: 80, customerId: 1, status: "Active" },
  { productId: 1, productUnitId: 11, salesUnit: "Piece", pricingMethod: "WholesaleFixed", fixedPrice: 70, customerId: 2, status: "Active" },
];
const availability = {
  product: { productId: 1, productName: product.productName },
  warehouses: [
    { warehouseId: 1, warehouseName: "Shop", location: "Shop", warehouseType: "Main Shop", unit: "Piece", quantity: 10, reorderLevel: 0, stockStatus: "Available" },
    { warehouseId: 2, warehouseName: "Storage", location: "Store", warehouseType: "External Storage", unit: "Piece", quantity: 12, reorderLevel: 0, stockStatus: "Available" },
  ],
  totalAvailableQuantity: 22,
  totalUnit: "Piece",
};

async function signIn(page) {
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "wholesale-catalog-test");
    localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  });
}

function catalogResponse(page) {
  return {
    products: page === 2 ? [{ ...product, productId: 2, productName: "PVC Pipe 3 inch" }] : [product],
    pagination: { currentPage: page, pageSize: 25, totalItems: 51, totalPages: 3, maximumPageSize: 100 },
    unitsByProduct: { 1: [unit], 2: [{ ...unit, productId: 2, productUnitId: 22 }] },
    pricingByProduct: { 1: pricing, 2: pricing.map((rule) => ({ ...rule, productId: 2, productUnitId: 22 })) },
    availabilityByProduct: { 1: availability, 2: { ...availability, product: { productId: 2, productName: "PVC Pipe 3 inch" } } },
  };
}

test("wholesale catalogue is paginated, searches server-side, reprices on customer switch, and preserves order payload", async ({ page }) => {
  await signIn(page);
  const productRequests = [];
  const individualDetailRequests = [];
  let submittedOrder;

  await page.route((requestUrl) => new URL(requestUrl).pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/auth/profile") {
      return route.fulfill({ json: { user: { userId: 1, username: "owner", role: "Owner" } } });
    }
    if (url.pathname === "/api/customers") {
      return route.fulfill({ json: { customers: [
        { customerId: 1, customerName: "Wholesale A", customerType: "Wholesale", status: "Active" },
        { customerId: 2, customerName: "Wholesale B", customerType: "Wholesale", status: "Active" },
      ] } });
    }
    if (url.pathname === "/api/warehouses") return route.fulfill({ json: { warehouses: [{ warehouseId: 1, warehouseName: "Shop" }] } });
    if (url.pathname === "/api/reports/outstanding-balances") return route.fulfill({ json: { customers: [] } });
    if (url.pathname === "/api/products") {
      productRequests.push(url.searchParams);
      const currentPage = Number(url.searchParams.get("page") || 1);
      return route.fulfill({ json: catalogResponse(currentPage) });
    }
    if (/^\/api\/products\/\d+\/(units|pricing)$/.test(url.pathname) || /^\/api\/inventory\/availability\//.test(url.pathname)) {
      individualDetailRequests.push(url.pathname);
      return route.fulfill({ json: {} });
    }
    if (url.pathname === "/api/sales" && request.method() === "POST") {
      submittedOrder = request.postDataJSON();
      return route.fulfill({ status: 201, json: { saleId: 123, saleType: "Wholesale" } });
    }
    return route.fulfill({ status: 200, json: {} });
  });

  await page.goto("/sales/wholesale/new");
  await page.getByLabel("Customer").selectOption("1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect.poll(() => productRequests.length).toBeGreaterThan(0);
  expect(productRequests[0].get("pageSize")).toBe("25");
  expect(productRequests[0].get("includeDetails")).toBe("true");

  await page.getByRole("button", { name: "Next page" }).click();
  await expect.poll(() => productRequests.at(-1)?.get("page")).toBe("2");
  await page.getByLabel("Search products").fill("PVC Pipe");
  await expect.poll(() => productRequests.at(-1)?.get("search")).toBe("PVC Pipe");
  await expect.poll(() => productRequests.at(-1)?.get("page")).toBe("1");
  expect(individualDetailRequests).toEqual([]);

  await page.getByLabel("Product", { exact: true }).selectOption("1");
  await expect(page.getByText(/Wholesale price:/)).toContainText("80 MMK");
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Add Line" }).click();
  await expect(page.getByRole("cell", { name: "PVC Pipe 2 inch" })).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByLabel("Customer").selectOption("2");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("cell", { name: "70 MMK" })).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Place Order" }).last().click();
  await page.getByRole("button", { name: "Place Order" }).last().click();
  await expect.poll(() => submittedOrder?.customerId).toBe("2");
  expect(submittedOrder.saleType).toBe("Wholesale");
  expect(submittedOrder.items).toEqual([{ productId: 1, productUnitId: 11, quantity: 3, unitPrice: 70 }]);
  expect(submittedOrder.payment).toBeNull();
});

test("wholesale product search handles empty and error responses", async ({ page }) => {
  await signIn(page);
  await page.route((requestUrl) => new URL(requestUrl).pathname.startsWith("/api/"), async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/profile") return route.fulfill({ json: { user: { userId: 1, username: "owner", role: "Owner" } } });
    if (url.pathname === "/api/customers") return route.fulfill({ json: { customers: [
      { customerId: 1, customerName: "Wholesale A", customerType: "Wholesale", status: "Active" },
    ] } });
    if (url.pathname === "/api/warehouses") return route.fulfill({ json: { warehouses: [] } });
    if (url.pathname === "/api/products") {
      if (url.searchParams.get("search") === "error") return route.fulfill({ status: 500, json: { message: "Catalogue request failed" } });
      return route.fulfill({ json: { products: [], pagination: { currentPage: 1, pageSize: 25, totalItems: 0, totalPages: 0 } } });
    }
    return route.fulfill({ status: 200, json: {} });
  });

  await page.goto("/sales/wholesale/new");
  await page.getByLabel("Customer").selectOption("1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("No active products are available.")).toBeVisible();
  await page.getByLabel("Search products").fill("error");
  await expect(page.getByText(/Catalogue request failed|We couldn't complete this action/)).toBeVisible();
});
