const { test, expect } = require("@playwright/test");

test("return form starts with no assumed quantity and shows the original price and correct subtotal", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({ userId: 5, username: "staff", role: "Staff" }));
  });

  await page.route("**/api/auth/profile", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ user: { userId: 5, username: "staff", role: "Staff" } }),
  }));
  await page.route("**/api/products?status=Active", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ products: [{ productId: 2, productName: "PVC Pipe 2 inch" }] }),
  }));
  await page.route("**/api/sales?status=Completed", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ sales: [{ saleId: 42, saleDate: "2026-10-22", customerName: "Test Customer", totalAmount: 2000, saleType: "Retail" }] }),
  }));
  await page.route("**/api/sales-returns**", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ returns: [] }),
  }));
  await page.route("**/api/sales/42", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ sale: {
      saleId: 42,
      saleDate: "2026-10-22",
      customerName: "Test Customer",
      totalAmount: 2000,
      items: [{ saleItemId: 77, productId: 2, productUnitId: 8, productName: "PVC Pipe 2 inch", unit: "piece", quantity: 4, unitPrice: 500 }],
    } }),
  }));

  await page.goto("/sales-returns");
  await page.getByRole("button", { name: "Select Sale for Return" }).click();
  await page.getByRole("button", { name: "Select" }).click();

  const quantity = page.getByLabel("Return quantity for PVC Pipe 2 inch (piece)");
  await expect(quantity).toHaveValue("");
  await expect(quantity).toHaveAttribute("max", "4");
  await expect(page.getByText("500 MMK", { exact: true })).toBeVisible();
  await expect(page.getByText("This records returned stock; it does not issue a refund or customer credit.")).toBeVisible();

  await quantity.fill("2");
  await expect(page.getByText("1,000 MMK", { exact: true })).toBeVisible();
});
