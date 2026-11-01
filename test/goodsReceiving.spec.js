const { test, expect } = require("@playwright/test");

test("Goods Receiving adds multiple product lines, merges duplicate lines, calculates totals, and submits one batch", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "goods-receiving-ui-test");
    localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  });

  let savedPayload;
  let savedBatch;
  const products = [
    { productId: 1, productName: "Test Pipe" },
    { productId: 2, productName: "Test Elbow" },
  ];
  const units = {
    1: [{ productUnitId: 11, unitName: "Piece", isPurchaseUnit: true }],
    2: [{ productUnitId: 22, unitName: "Box", isPurchaseUnit: true }],
  };

  await page.route((url) => new URL(url).pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/auth/profile") return route.fulfill({ json: { user: { userId: 1, username: "owner", role: "Owner" } } });
    if (url.pathname === "/api/suppliers") return route.fulfill({ json: { suppliers: [{ supplierId: 3, supplierName: "Test Supplier" }] } });
    if (url.pathname === "/api/products") return route.fulfill({ json: { products } });
    const unitMatch = url.pathname.match(/^\/api\/products\/(\d+)\/units$/);
    if (unitMatch) return route.fulfill({ json: { units: units[unitMatch[1]] || [] } });
    if (url.pathname === "/api/warehouses") return route.fulfill({ json: { warehouses: [{ warehouseId: 1, warehouseName: "Main Shop" }] } });
    if (url.pathname === "/api/goods-receipts" && request.method() === "GET") {
      return route.fulfill({ json: savedBatch ? { receipts: savedBatch.lines, batches: [savedBatch] } : { receipts: [], batches: [] } });
    }
    if (url.pathname === "/api/goods-receipts" && request.method() === "POST") {
      savedPayload = request.postDataJSON();
      const lines = savedPayload.items.map((item, index) => ({
        receiptId: index + 1,
        productName: products.find((product) => product.productId === item.productId).productName,
        quantity: 0,
        expectedQuantity: item.quantity,
        purchaseUnit: units[item.productId][0].unitName,
        unitCost: item.unitCost,
        lineSubtotal: 0,
        expectedLineSubtotal: item.quantity * item.unitCost,
        lineNotes: item.lineNotes,
        status: "Received",
        allocations: [],
      }));
      savedBatch = {
        batchId: 1,
        receiptReference: "GR-000001",
        supplierName: "Test Supplier",
        receivedDate: `${savedPayload.receivedDate}T00:00:00.000Z`,
        receivedByName: "owner",
        totalProducts: lines.length,
        grandTotal: lines.reduce((sum, line) => sum + line.lineSubtotal, 0),
        status: "Awaiting Collection",
        receivingStatus: "Awaiting Collection",
        cargoGateName: savedPayload.cargoGateName,
        cargoArrivalDate: savedPayload.cargoArrivalDate,
        transportationMethod: savedPayload.transportationMethod,
        lines,
      };
      return route.fulfill({ status: 201, json: { receipt: lines[0], batch: savedBatch, receipts: lines } });
    }
    if (/^\/api\/goods-receipts\/\d+\/status$/.test(url.pathname) && request.method() === "PATCH") {
      const update = request.postDataJSON();
      savedBatch.receivingStatus = update.status;
      savedBatch.status = update.status;
      if (update.status === "Received" || update.status === "Partially Received") {
        savedBatch.shopArrivalDate = update.shopArrivalDate;
        for (const received of update.items) {
          const line = savedBatch.lines.find((item) => item.receiptId === received.receiptId);
          line.quantity = received.receivedQuantity;
          line.lineSubtotal = received.receivedQuantity * line.unitCost;
        }
      }
      return route.fulfill({ json: { batchId: savedBatch.batchId, receivingStatus: update.status } });
    }
    if (/^\/api\/goods-receipts\/\d+$/.test(url.pathname) && request.method() === "GET") {
      return route.fulfill({ json: { receipt: savedBatch.lines[0], batch: savedBatch, lines: savedBatch.lines } });
    }
    return route.fulfill({ status: 404, json: { message: `Unexpected request: ${url.pathname}` } });
  });

  await page.goto("/goods-receiving");
  await expect(page.getByRole("heading", { name: "Goods Receiving" })).toBeVisible();
  await page.getByRole("button", { name: /Receive Goods/ }).click();
  await page.getByLabel("Select Supplier").selectOption("3");
  await page.getByLabel("Cargo Gate Name").fill("Cargo Gate 1");
  await page.getByLabel("Transportation Method").selectOption("Cargo Gate Service");
  await expect(page.getByLabel("Vehicle Information (optional)")).toHaveCount(0);

  await page.getByLabel("Search Products").fill("Pipe");
  await page.getByLabel("Product", { exact: true }).selectOption("1");
  await page.getByLabel("Purchase Unit").first().selectOption("11");
  await page.getByLabel("Expected Quantity").first().fill("2");
  await page.getByLabel("Unit Cost (MMK)").first().fill("2.25");
  await page.getByRole("button", { name: "Add Product" }).click();
  await page.getByLabel("Expected Quantity").first().fill("2");
  await page.getByLabel("Unit Cost (MMK)").first().fill("2.25");
  await page.getByRole("button", { name: "Add Product" }).click();

  await page.getByLabel("Search Products").fill("");
  await page.getByLabel("Product", { exact: true }).selectOption("2");
  await page.getByLabel("Purchase Unit").first().selectOption("22");
  await page.getByLabel("Expected Quantity").first().fill("3");
  await page.getByLabel("Unit Cost (MMK)").first().fill("10");
  await page.getByRole("button", { name: "Add Product" }).click();

  await expect(page.getByText("Product Lines (2)")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).last().click();
  await expect(page.getByText("Product Lines (1)")).toBeVisible();
  await page.getByLabel("Expected Quantity").first().fill("3");
  await page.getByLabel("Unit Cost (MMK)").first().fill("10");
  await page.getByRole("button", { name: "Add Product" }).click();
  await expect(page.getByText("Product Lines (2)")).toBeVisible();
  await expect(page.getByText("Grand Total: 39.00 MMK")).toBeVisible();
  await page.getByRole("button", { name: "Save Cargo Receipt" }).click();

  await expect(page.getByText("Cargo receipt GR-000001 saved. Status: Awaiting Collection.")).toBeVisible();
  const savedRow = page.getByRole("row").filter({ hasText: "GR-000001" });
  await expect(savedRow).toContainText("Test Pipe, Test Elbow");
  await savedRow.getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("heading", { name: "Goods Receipt GR-000001" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Test Pipe" }).last()).toContainText("9.00 MMK");
  await expect(page.getByRole("row").filter({ hasText: "Test Elbow" }).last()).toContainText("30.00 MMK");
  await page.getByRole("button", { name: "Mark In Transit" }).click();
  await expect(page.getByText("Confirm Goods at Shop")).toBeVisible();
  await page.getByLabel("Receiving Status").selectOption("Received");
  await page.getByRole("button", { name: "Save Shop Receiving Confirmation" }).click();
  await expect(page.getByText("Receiving status updated to Received.")).toBeVisible();
  expect(savedPayload.items).toEqual([
    { productId: 1, productUnitId: 11, quantity: 4, unitCost: 2.25, lineNotes: null },
    { productId: 2, productUnitId: 22, quantity: 3, unitCost: 10, lineNotes: null },
  ]);
});
