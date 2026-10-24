const { test, expect } = require("@playwright/test");

async function signInAs(page, role) {
  await page.addInitScript((currentRole) => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({
      userId: 1,
      username: currentRole.toLowerCase(),
      role: currentRole,
    }));
  }, role);

  await page.route("**/api/auth/profile", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        user: { userId: 1, username: role.toLowerCase(), role },
      }),
    });
  });

  await page.route("**/api/dashboard**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        summary: {
          lowStockItems: 0,
          outOfStockItems: 0,
          todaysTakings: 0,
          todayRetailSalesTotal: 0,
          todayPaymentsReceived: 0,
          todayWholesaleSalesTotal: 0,
          todayOrdersCount: 0,
          todayDeliveriesCount: 0,
          todaySalesReturnsTotal: 0,
          todayGoodsReceivedCount: 0,
          pendingOrders: 0,
          outstandingBalance: 0,
          pendingDeliveries: 0,
          openMaterialIssues: 0,
          pendingProcurement: 0,
          replenishmentNeeded: 0,
        },
        stockByStatus: [],
        stockByWarehouse: [],
      }),
    });
  });
}

test("Owner can see and open Reports", async ({ page }) => {
  await signInAs(page, "Owner");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Reports" })).toBeVisible();

  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
});

test("Staff cannot see Reports or access its protected route", async ({ page }) => {
  await signInAs(page, "Staff");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);

  await page.goto("/reports");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
});

test("small-screen sidebar keeps item names available and closes after navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, "Staff");

  await page.goto("/");
  const productsLink = page.getByRole("link", { name: "Products" });
  await expect(productsLink).toBeVisible();
  await productsLink.click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.locator("aside")).toHaveClass(/w-16/);
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
});
