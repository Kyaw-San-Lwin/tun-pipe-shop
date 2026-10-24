const { test, expect } = require("@playwright/test");

async function useOwner(page) {
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  });
  await page.route("**/api/auth/profile", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ user: { userId: 1, username: "owner", role: "Owner" } }),
  }));
}

test("user creation blocks overlapping submissions and keeps values after failure", async ({ page }) => {
  let release;
  const requests = [];
  await useOwner(page);
  await page.route("**/api/users", async (route) => {
    if (route.request().method() === "POST") {
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) {
        await new Promise((resolve) => { release = resolve; });
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "internal error" }) });
      } else {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ user: { userId: 2 } }) });
      }
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ users: [] }) });
  });

  await page.goto("/users");
  await page.getByRole("button", { name: /create user/i }).click();
  await page.getByLabel("Username").fill("newstaff");
  await page.getByLabel("Password").fill("password123");
  const first = page.getByRole("button", { name: "Save" }).click();
  const saving = page.getByRole("button", { name: "Saving..." });
  await expect(saving).toBeDisabled();
  await page.getByLabel("Password").press("Enter");
  expect(requests).toHaveLength(1);
  release();
  await first;
  await expect(page.getByText(/couldn't complete this action/i)).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveValue("newstaff");
  await expect(page.getByLabel("Password")).toHaveValue("password123");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("User created.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
});

test("product creation blocks overlapping submissions and keeps values after failure", async ({ page }) => {
  let release;
  const requests = [];
  await useOwner(page);
  await page.route("**/api/categories?status=Active", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ categories: [{ categoryId: 3, categoryName: "Pipes" }] }),
  }));
  await page.route("**/api/products**", async (route) => {
    if (route.request().method() === "POST") {
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) {
        await new Promise((resolve) => { release = resolve; });
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "internal error" }) });
      } else {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ product: { productId: 7 } }) });
      }
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ products: [], pagination: { currentPage: 1, totalPages: 1, totalItems: 0, pageSize: 25 } }) });
  });

  await page.goto("/products");
  await page.getByRole("button", { name: /add product/i }).click();
  await page.getByLabel("Product name", { exact: true }).fill("PVC Pipe 2 inch");
  await page.getByLabel("Category").selectOption("3");
  const first = page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Saving..." })).toBeDisabled();
  await page.getByLabel("Product name", { exact: true }).press("Enter");
  expect(requests).toHaveLength(1);
  release();
  await first;
  await expect(page.getByText(/couldn't complete this action/i)).toBeVisible();
  await expect(page.getByLabel("Product name", { exact: true })).toHaveValue("PVC Pipe 2 inch");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Product created successfully.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
});

test("goods receipt creation blocks overlapping submissions and preserves the form after failure", async ({ page }) => {
  let release;
  const requests = [];
  await useOwner(page);
  await page.route("**/api/suppliers?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ suppliers: [{ supplierId: 4, supplierName: "Pipe Supplier" }] }) }));
  await page.route("**/api/products?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ products: [{ productId: 2, productName: "PVC Pipe" }] }) }));
  await page.route("**/api/products/2/units?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ units: [{ productUnitId: 8, unitName: "piece", isPurchaseUnit: 1 }] }) }));
  await page.route("**/api/warehouses?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ warehouses: [{ warehouseId: 6, warehouseName: "Main" }] }) }));
  await page.route("**/api/customers?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ customers: [] }) }));
  await page.route("**/api/goods-receipts**", async (route) => {
    if (route.request().method() === "POST") {
      requests.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() });
      if (requests.length === 1) {
        await new Promise((resolve) => { release = resolve; });
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "internal error" }) });
      } else {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ receipt: { receiptId: 10 } }) });
      }
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ receipts: [] }) });
  });

  await page.goto("/goods-receiving");
  await page.getByRole("button", { name: /receive goods/i }).click();
  await page.getByLabel("Supplier", { exact: true }).selectOption("4");
  await page.getByLabel("Product", { exact: true }).selectOption("2");
  await page.getByLabel("Purchase unit").selectOption("8");
  await page.getByLabel("Quantity").fill("5");
  await page.getByLabel("Unit cost (MMK)").fill("1000");
  const first = page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Receiving..." })).toBeDisabled();
  await page.getByLabel("Quantity").press("Enter");
  expect(requests).toHaveLength(1);
  release();
  await first;
  await expect(page.getByText(/couldn't complete this action/i)).toBeVisible();
  await expect(page.getByLabel("Quantity")).toHaveValue("5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Goods receipt created.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].body).toEqual(requests[1].body);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1].key).toBe(requests[0].key);
});

test("receipt allocation keeps its same idempotency key after failure and blocks overlapping requests", async ({ page }) => {
  let release;
  const requests = [];
  await useOwner(page);
  await page.route("**/api/suppliers?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ suppliers: [] }) }));
  await page.route("**/api/products?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ products: [] }) }));
  await page.route("**/api/warehouses?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ warehouses: [{ warehouseId: 6, warehouseName: "Main" }] }) }));
  await page.route("**/api/customers?status=Active", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ customers: [] }) }));
  await page.route("**/api/goods-receipts**", async (route) => {
    if (route.request().method() === "POST") {
      requests.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() });
      if (requests.length === 1) {
        await new Promise((resolve) => { release = resolve; });
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "internal error" }) });
      } else {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ allocationId: 9 }) });
      }
      return;
    }
    if (route.request().url().endsWith("/5")) {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ receipt: { receiptId: 5, productId: 2, productName: "PVC Pipe", supplierName: "Supplier", quantity: 10, purchaseUnit: "piece", unitCost: 500, status: "Received", allocations: [] } }) });
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ receipts: [{ receiptId: 5, productId: 2, productName: "PVC Pipe", supplierName: "Supplier", quantity: 10, purchaseUnit: "piece", unitCost: 500, status: "Received" }] }) });
  });

  await page.goto("/goods-receiving");
  await page.getByRole("button", { name: "View" }).click();
  await page.getByRole("button", { name: "Allocate" }).click();
  await page.getByRole("combobox").last().selectOption("6");
  await page.getByLabel("Quantity").fill("3");
  const first = page.getByRole("button", { name: "Allocate" }).last().click();
  const allocating = page.getByRole("button", { name: "Allocating..." });
  await expect(allocating).toBeDisabled();
  await page.getByLabel("Quantity").press("Enter");
  expect(requests).toHaveLength(1);
  release();
  await first;
  await expect(page.getByText(/couldn't complete this action/i)).toBeVisible();
  await expect(page.getByLabel("Quantity")).toHaveValue("3");
  await page.getByRole("button", { name: "Allocate" }).last().click();
  await expect(page.getByText("Goods allocated to warehouse.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1].key).toBe(requests[0].key);
  expect(requests[1].body).toEqual(requests[0].body);
});
