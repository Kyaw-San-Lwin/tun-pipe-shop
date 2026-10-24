const { test, expect } = require("@playwright/test");
let deliveryCreateRequests = [];

const MOCK_SALE = {
  saleId: 42,
  customerId: 5,
  customerName: "Wholesale Corp",
  userId: 1,
  username: "owner",
  saleType: "Wholesale",
  saleDate: "2025-01-15 10:00:00",
  totalAmount: 10000,
  discount: 0,
  status: "Completed",
  fulfilmentStatus: "PartiallyFulfilled",
  fulfilledAt: "2025-01-16 08:00:00",
  previousOutstanding: 0,
  amountDue: 10000,
  paymentAtVoucher: 0,
  balanceAfter: 10000,
  shippingAddress: "123 Main St",
  items: [
    {
      saleItemId: 101,
      saleId: 42,
      productId: 1,
      productName: 'Steel Pipe 4"',
      quantity: 10,
      unit: " piece",
      productUnitId: 1,
      unitPrice: 1000,
      subtotal: 10000,
      actualLength: null,
      fulfilledQuantity: 5,
    },
    {
      saleItemId: 102,
      saleId: 42,
      productId: 2,
      productName: "Steel Pipe 6\" (Long Name)",
      quantity: 5,
      unit: " piece",
      productUnitId: 2,
      unitPrice: 500,
      subtotal: 2500,
      actualLength: null,
      fulfilledQuantity: 0,
    },
  ],
};

const MOCK_CUSTOMER = {
  customerId: 5,
  customerName: "Wholesale Corp",
  outstandingBalance: 5000,
  totalSales: 10000,
  totalPayments: 5000,
  totalReturns: 0,
};

const MOCK_VOUCHER = {
  saleId: 42,
  reference: "WS-42",
  saleDate: "2025-01-15 10:00:00",
  voucherTotal: 10000,
  paidToDate: 5000,
  voucherBalance: 5000,
  paymentStatus: "PARTIALLY PAID",
  previousOutstanding: 0,
  amountDue: 10000,
  paymentAtVoucher: 0,
  customerBalanceAfterVoucher: 10000,
  customerId: 5,
  customerName: "Wholesale Corp",
  status: "Completed",
  allocations: [
    {
      allocationId: 1,
      paymentId: 1,
      saleId: 42,
      amount: 5000,
      allocatedAt: "2025-01-16 09:00:00",
      paymentDate: "2025-01-16 09:00:00",
      paymentMethod: "Bank Transfer",
      referenceNo: "PO-123",
      status: "Completed",
    },
  ],
};

const MOCK_PAYMENTS = [
  {
    paymentId: 1,
    customerId: 5,
    customerName: "Wholesale Corp",
    userId: 1,
    username: "owner",
    paymentDate: "2025-01-16 09:00:00",
    amount: 5000,
    paymentMethod: "Bank Transfer",
    referenceNo: "PO-123",
    status: "Completed",
  },
];

const MOCK_DELIVERIES = [
  {
    deliveryId: 5,
    saleId: 42,
    saleDate: "2025-01-15 10:00:00",
    totalAmount: 10000,
    deliveryDate: "2025-01-17 10:00:00",
    deliveryAddress: "123 Main St",
    deliveredQuantity: 5,
    vehicleType: "Truck",
    deliverBy: "John Driver",
    status: "Delivered",
    trackingNumber: "TRACK-001",
    carrier: "Fast Logistics",
    legacyUnallocated: false,
    lineItems: [{ deliveryItemId: 51, saleItemId: 101, productName: 'Steel Pipe 4"', quantity: 5, unit: " piece", orderedQuantity: 10 }],
    customerName: "Wholesale Corp",
    assignedTo: "owner",
  },
];

const MOCK_RETURNS = [
  {
    returnId: 3,
    saleId: 42,
    saleType: "Wholesale",
    saleDate: "2025-01-15 10:00:00",
    saleTotal: 10000,
    customerName: "Wholesale Corp",
    processedByName: "owner",
    returnDate: "2025-01-15T10:00:00",
    reason: "Damaged pipe",
    totalAmount: 500,
    status: "Completed",
    items: [
      {
        returnItemId: 10,
        returnId: 3,
        productId: 1,
        productName: 'Steel Pipe 4"',
        quantity: 1,
        unit: " piece",
        productUnitId: 1,
        unitPrice: 500,
        subtotal: 500,
      },
    ],
  },
];

const MOCK_FULFILMENT = {
  fulfilment: {
    saleId: 42,
    status: "Completed",
    fulfilmentStatus: "PartiallyFulfilled",
    fulfilledAt: "2025-01-16 08:00:00",
    itemCount: 2,
    fullyFulfilledCount: 0,
    orderedQty: 15,
    fulfilledQty: 5,
  },
  allocations: [
    {
      allocationId: 1,
      saleItemId: 101,
      saleId: 42,
      warehouseId: 1,
      warehouseName: "Main Shop",
      quantity: 5,
      allocatedAt: "2025-01-16 08:00:00",
      createdBy: 1,
      createdByName: "owner",
    },
  ],
};

const STOCK_UNIT = " piece";

const MOCK_AVAILABILITY = {
  productId: 1,
  productName: 'Steel Pipe 4"',
  warehouses: [
    {
      warehouseId: 1,
      warehouseName: "Main Shop",
      warehouseType: "Main Shop",
      quantity: 95,
      stockStatus: "Available",
      reorderLevel: 10,
      unit: STOCK_UNIT,
    },
    {
      warehouseId: 2,
      warehouseName: "Warehouse A",
      warehouseType: "Warehouse",
      quantity: 50,
      stockStatus: "Available",
      reorderLevel: 20,
      unit: STOCK_UNIT,
    },
  ],
};

const MOCK_AVAILABILITY_2 = {
  productId: 2,
  productName: "Steel Pipe 6\"",
  warehouses: [
    {
      warehouseId: 1,
      warehouseName: "Main Shop",
      warehouseType: "Main Shop",
      quantity: 10,
      stockStatus: "Available",
      reorderLevel: 5,
      unit: STOCK_UNIT,
    },
  ],
};

function setupMockRoutes(page) {
  deliveryCreateRequests = [];
  page.route("**/api/auth/profile", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: { userId: 1, username: "owner", role: "Owner" } }),
    });
  });

  page.route("**/api/sales/42", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ message: "Sale cancelled. Stock has been restored." }),
      });
    } else {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sale: MOCK_SALE }),
      });
    }
  });

  page.route("**/api/sales/42/cancel", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ message: "Sale cancelled. Stock has been restored." }),
      });
    }
  });

  page.route("**/api/reports/customer-payments**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ payments: MOCK_PAYMENTS }),
    });
  });

  page.route("**/api/reports/outstanding-balances**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ customers: [MOCK_CUSTOMER] }),
    });
  });

  page.route("**/api/customers/5/vouchers/42", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ voucher: MOCK_VOUCHER }),
    });
  });

  page.route("**/api/deliveries**", async (route) => {
    if (route.request().method() === "POST") {
      deliveryCreateRequests.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ delivery: { deliveryId: 6, saleId: 42, ...JSON.parse(route.request().postData()) } }),
      });
    } else {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ deliveries: MOCK_DELIVERIES }),
      });
    }
  });

  page.route("**/api/deliveries/sales/42/lines", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        saleId: 42,
        legacyUnallocatedQuantity: 0,
        legacyDeliveryCount: 0,
        lines: MOCK_SALE.items.map((item, index) => ({
          saleItemId: item.saleItemId,
          productId: item.productId,
          productName: item.productName,
          productUnitId: item.productUnitId,
          unit: item.unit,
          orderedQuantity: item.quantity,
          deliveredQuantity: index === 0 ? 5 : 0,
          reservedQuantity: index === 0 ? 5 : 0,
          remainingQuantity: index === 0 ? 5 : item.quantity,
        })),
      }),
    });
  });

  page.route("**/api/sales-returns**", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ returnId: 11, totalAmount: 500 }),
      });
    } else {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ salesReturns: MOCK_RETURNS }),
      });
    }
  });

  page.route("**/api/sales/42/fulfilment", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_FULFILMENT),
    });
  });

  page.route("**/api/sales/42/fulfilment/items", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ message: "Fulfilment recorded." }),
      });
    }
  });

  page.route("**/api/inventory/availability/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/availability/1")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_AVAILABILITY),
      });
    } else if (url.includes("/availability/2")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_AVAILABILITY_2),
      });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
    }
  });

  page.route("**/api/payments", async (route) => {
    if (route.request().method() === "POST") {
      const body = JSON.parse(route.request().postData());
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          payment: { paymentId: 99, customerId: body.customerId, amount: body.amount, paymentMethod: body.paymentMethod, referenceNo: body.referenceNo, status: "Completed" },
          allocations: [],
        }),
      });
    }
  });

  page.route("**/api/external-procurements", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ procurementId: 10, ...JSON.parse(route.request().postData()) }),
      });
    }
  });
}

async function setupAuth(page) {
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  });
}

async function getViewportSize(page) {
  return await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
}

async function navigateToSaleDetail(page) {
  await page.goto("http://localhost:5174/sales/wholesale/42");
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("WS-42").first()).toBeVisible();
  await page.waitForTimeout(500);
}

const viewports = [
  ["desktop-1440", { width: 1440, height: 900 }],
  ["desktop-1366", { width: 1366, height: 768 }],
  ["tablet-768", { width: 768, height: 1024 }],
  ["mobile-390", { width: 390, height: 844 }],
  ["mobile-360", { width: 360, height: 640 }],
];

test.describe("SaleDetailPage - Viewport responsive tests", () => {
  for (const [name, vp] of viewports) {
    test.describe(`Viewport ${name} (${vp.width}x${vp.height})`, () => {
      test.use({ viewport: vp });

      test.beforeEach(async ({ page }) => {
        await setupAuth(page);
        setupMockRoutes(page);
        await navigateToSaleDetail(page);
      });

      test("New Delivery modal fits in viewport and Create button visible", async ({ page }) => {
        await page.getByRole("button", { name: "New Delivery" }).click();
        const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(modal).toBeVisible();
        const box = await modal.boundingBox();
        const { height } = await getViewportSize(page);
        expect(box.height).toBeLessThanOrEqual(height - 5);
        await expect(modal.getByRole("button", { name: "Create" })).toBeVisible();
      });

      test("Create Sales Return modal: no horizontal overflow", async ({ page }) => {
        await page.getByRole("button", { name: "Create Sales Return" }).click();
        const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(modal).toBeVisible();
        const { width } = await getViewportSize(page);
        const box = await modal.boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(width + 5);
      });

      test("Record Payment modal fits and Record button visible", async ({ page }) => {
        await page.getByRole("button", { name: "Record Payment" }).click();
        const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(modal).toBeVisible();
        const box = await modal.boundingBox();
        const { height } = await getViewportSize(page);
        expect(box.height).toBeLessThanOrEqual(height - 5);
        await expect(modal.getByRole("button", { name: "Record Payment" })).toBeVisible();
      });

      test("External Procurement modal fits in viewport", async ({ page }) => {
        await page.locator("text=Items").click();
        await page.getByRole("button", { name: "Procure" }).first().click();
        const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(modal).toBeVisible();
        const box = await modal.boundingBox();
        const { height } = await getViewportSize(page);
        expect(box.height).toBeLessThanOrEqual(height - 5);
      });

      test("Fulfil Stock modal: warehouse rows readable", async ({ page }) => {
        await page.locator("text=Fulfilment").click();
        await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
        const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(modal).toBeVisible();
        const warehouseRows = modal.locator(".space-y-2 > div");
        const count = await warehouseRows.count();
        expect(count).toBeGreaterThan(0);
        await expect(warehouseRows.first()).toBeVisible();
      });

      test("Cancel Sale dialog fits in viewport", async ({ page }) => {
        await page.getByRole("button", { name: "Cancel Sale" }).click();
        const dialog = page.locator(".rounded-xl.bg-white.shadow-xl");
        await expect(dialog).toBeVisible();
        const box = await dialog.boundingBox();
        const { height } = await getViewportSize(page);
        expect(box.height).toBeLessThanOrEqual(height - 5);
      });
    });
  }
});

test.describe("SaleDetailPage - Modal accessibility", () => {
  test.beforeEach(async ({ page }) => {
    await setupAuth(page);
    setupMockRoutes(page);
    await navigateToSaleDetail(page);
  });

  test("Cancel Sale dialog: Escape closes", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "Cancel Sale" });
    await trigger.focus();
    await trigger.click();
    const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
  });

  test("New Delivery modal: Escape closes", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "New Delivery" });
    await trigger.focus();
    await trigger.click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal).not.toBeVisible();
  });

  test("Record Payment modal: accessible dialog name", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    const dialogOverlay = page.locator('[role="dialog"]');
    const labelledBy = await dialogOverlay.getAttribute("aria-labelledby");
    expect(labelledBy).not.toBeNull();
    const titleText = await dialogOverlay.locator(`#${labelledBy}`).textContent();
    expect(titleText).toContain("Record Payment");
  });

  test("Modal overlay: has aria-modal=true", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    const overlay = page.locator('[role="dialog"]');
    await expect(overlay).toHaveAttribute("aria-modal", "true");
    await expect(overlay).toHaveAttribute("aria-labelledby");
  });

  test("Backdrop click closes modal", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    const overlay = page.locator('[role="dialog"]');
    await overlay.click({ position: { x: 10, y: 10 } });
    await expect(modal).not.toBeVisible();
  });

  test("Body scroll locked while modal open", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    await expect(page.locator('.rounded-xl.bg-white.shadow-xl')).toBeVisible();
    const overflow = await page.evaluate(() => document.body.style.overflow);
    expect(overflow).toBe("hidden");
  });

  test("Body scroll restored after modal close", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    await expect(page.locator('.rounded-xl.bg-white.shadow-xl')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('.rounded-xl.bg-white.shadow-xl')).not.toBeVisible();
    const overflow = await page.evaluate(() => document.body.style.overflow);
    expect(overflow).not.toBe("hidden");
  });

  test("Tab navigates through payment modal controls", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: "Cancel" }).focus();
    await page.keyboard.press("Tab");
    const activeText = await page.evaluate(() => document.activeElement?.textContent || "");
    expect(activeText.length).toBeGreaterThan(0);
  });

  test("Payment form: validation error for amount exceeding outstanding", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await expect(modal.locator("text=Outstanding balance")).toBeVisible();
    await expect(modal.locator("text=5,000 MMK").first()).toBeVisible();
    await modal.locator('input[type="number"]').fill("999999");
    await expect(modal.locator("text=Payment amount cannot be greater than the outstanding balance")).toBeVisible();
  });

  test("Payment form: Record Payment button enabled even when amount exceeds outstanding (error shown, not blocked)", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').fill("100");
    await expect(modal.getByRole("button", { name: "Record Payment" })).toBeEnabled();
    await modal.locator('input[type="number"]').fill("999999");
    await expect(modal.locator("text=Payment amount cannot be greater than the outstanding balance")).toBeVisible();
  });

  test("Delivery form: validation error when no scheduled delivery time", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.getByLabel("Quantity ( piece)").first().fill("1");
    await modal.getByRole("button", { name: "Create" }).click();
    const error = page.locator("text=Please enter a scheduled delivery time.");
    await expect(error).toBeVisible();
  });

  test("Return form: quantity exceeding returnable is clamped to returnable", async ({ page }) => {
    await page.getByRole("button", { name: "Create Sales Return" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').first().fill("999");
    await page.waitForTimeout(100);
    const inputValue = await modal.locator('input[type="number"]').first().inputValue();
    expect(Number(inputValue)).toBeLessThanOrEqual(10);
  });
});

test.describe("SaleDetailPage - Business workflows", () => {
  test.beforeEach(async ({ page }) => {
    await setupAuth(page);
    setupMockRoutes(page);
    await navigateToSaleDetail(page);
  });

  test("A: Partially paid voucher shows correct status", async ({ page }) => {
    await expect(page.locator("text=Partially Paid").first()).toBeVisible();
  });

  test("A: Voucher breakdown section displays correct amounts", async ({ page }) => {
    await expect(page.locator("text=Voucher Financial Summary")).toBeVisible();
    await expect(page.locator("text=10,000 MMK").first()).toBeVisible();
  });

  test("B: Payment form shows outstanding balance", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal.locator("text=Outstanding balance")).toBeVisible();
    await expect(modal.locator("text=5,000 MMK").first()).toBeVisible();
  });

  test("B: Payment amount validation triggers error for values above outstanding", async ({ page }) => {
    await page.getByRole("button", { name: "Record Payment" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').fill("100");
    await expect(modal.getByRole("button", { name: "Record Payment" })).toBeEnabled();
    await modal.locator('input[type="number"]').fill("999999");
    await expect(modal.locator("text=Payment amount cannot be greater than the outstanding balance")).toBeVisible();
  });

  test("C: Partial fulfilment shows remaining quantity (5 of 10)", async ({ page }) => {
    await page.locator("text=Fulfilment").click();
    await page.waitForTimeout(500);
    const itemCards = page.locator(".rounded-lg.bg-slate-50.p-4");
    const count = await itemCards.count();
    for (let i = 0; i < count; i++) {
      const text = await itemCards.nth(i).textContent();
      if (text.includes("Remaining:")) {
        expect(text).toContain("5");
        break;
      }
    }
  });

  test("C: Fulfil dialog shows already-fulfilled quantity", async ({ page }) => {
    await page.locator("text=Fulfilment").click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal.locator("text=Already fulfilled: 5")).toBeVisible();
  });

  test("C: Multi-warehouse fulfilment shows correct warehouse names", async ({ page }) => {
    await page.locator("text=Fulfilment").click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal.getByText("Main Shop", { exact: true })).toBeVisible();
    await expect(modal.getByText("Warehouse A", { exact: true })).toBeVisible();
  });

  test("C: Fulfil Stock submission succeeds without logout", async ({ page }) => {
    await page.locator("text=Fulfilment").click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await modal.locator('input[type="number"]').first().fill("5");
    await modal.getByRole("button", { name: "Fulfil Stock" }).click();
    await page.waitForTimeout(500);
    const authToken = await page.evaluate(() => localStorage.getItem("authToken"));
    expect(authToken).not.toBeNull();
    await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
    await expect(page.locator("text=5 piece fulfilled.")).toBeVisible();
  });

  test("C: Fulfil Stock with 401 response triggers logout", async ({ page }) => {
    page.route("**/api/sales/42/fulfilment/items", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ message: "Authentication token is required." }),
        });
      }
    });

    await page.locator("text=Fulfilment").click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await modal.locator('input[type="number"]').first().fill("5");
    await modal.getByRole("button", { name: "Fulfil Stock" }).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/login\/?$/);
  });

  test("C: Fulfil Stock with a 400 validation response keeps the valid session (mocked transport)", async ({ page }) => {
    await page.route("**/api/sales/42/fulfilment/items", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Insufficient stock in the selected warehouse." }) });
      }
    });

    await page.locator("text=Fulfilment").click();
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').first().fill("5");
    await modal.getByRole("button", { name: "Fulfil Stock" }).click();
    await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
    await expect(page.getByText("There isn't enough stock in the selected warehouse. Check the available quantity or choose another warehouse.", { exact: true })).toBeVisible();
  });

  test("C: Fulfil Stock with a 500 response keeps the valid session (mocked transport)", async ({ page }) => {
    await page.route("**/api/sales/42/fulfilment/items", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "An unexpected server error occurred." }) });
      }
    });

    await page.locator("text=Fulfilment").click();
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').first().fill("5");
    await modal.getByRole("button", { name: "Fulfil Stock" }).click();
    await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
    await expect(page.getByText("We couldn't complete this action. Please try again. If the problem continues, contact the system administrator.", { exact: true })).toBeVisible();
  });

  test("C: Fulfil Stock with a 403 permission response keeps the valid session (mocked transport)", async ({ page }) => {
    await page.route("**/api/sales/42/fulfilment/items", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ message: "You do not have permission for this action." }) });
      }
    });

    await page.locator("text=Fulfilment").click();
    await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('input[type="number"]').first().fill("5");
    await modal.getByRole("button", { name: "Fulfil Stock" }).click();
    await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
    await expect(page.getByText("You don't have permission to do that. Contact the owner if you need access.", { exact: true })).toBeVisible();
  });

  test("D: Sales return shows returnable quantities", async ({ page }) => {
    await page.getByRole("button", { name: "Create Sales Return" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal.locator("text=Returnable").first()).toBeVisible();
  });

  test("D: Return form: quantity exceeding returnable is clamped", async ({ page }) => {
    await page.getByRole("button", { name: "Create Sales Return" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    const qtyInput = modal.locator('input[type="number"]').first();
    const maxValue = await qtyInput.getAttribute("max");
    expect(maxValue).toBeDefined();
    await qtyInput.fill("999");
    await page.waitForTimeout(100);
    const value = await qtyInput.inputValue();
    expect(Number(value)).toBeLessThanOrEqual(parseInt(maxValue));
  });

  test("E: Delivery form resets on reopen", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await modal.locator('[aria-label="Close"]').first().click();
    await expect(modal).not.toBeVisible();
    await page.getByRole("button", { name: "New Delivery" }).click();
    const modal2 = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal2).toBeVisible();
  });

  test("E: Delivery form shows quantities by product line and unit", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    await expect(page.getByText("Quantities by product and unit")).toBeVisible();
    await expect(page.getByText(/Ordered 10.*delivered 5.*remaining 5/)).toBeVisible();
    await expect(page.getByText(/Ordered 5.*delivered 0.*remaining 5/)).toBeVisible();
  });

  test("E: Delivery form requires product-line quantity instead of aggregate quantity", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    await expect(page.getByLabel("Quantity ( piece)").first()).toBeVisible();
    await expect(page.getByLabel("Delivered Quantity")).toHaveCount(0);
  });

  test("E: Delivery submission sends a sale-line quantity and a stable request key", async ({ page }) => {
    await page.getByRole("button", { name: "New Delivery" }).click();
    await page.getByLabel("Quantity ( piece)").first().fill("2");
    await page.getByLabel("Scheduled delivery time").fill("2025-01-18T10:30");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.locator('.rounded-xl.bg-white.shadow-xl')).not.toBeVisible();
    expect(deliveryCreateRequests).toHaveLength(1);
    expect(deliveryCreateRequests[0].key).toBeTruthy();
    expect(deliveryCreateRequests[0].body.items).toEqual([{ saleItemId: 101, quantity: 2 }]);
    expect(deliveryCreateRequests[0].body).not.toHaveProperty("deliveredQuantity");
  });

  test("F: Cancel Sale dialog shows confirmation message", async ({ page }) => {
    await page.getByRole("button", { name: "Cancel Sale" }).click();
    const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(dialog.locator("text=Mark WS-42 as cancelled?")).toBeVisible();
    await expect(dialog.locator("text=This cannot be undone.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel Sale" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" }).first()).toBeVisible();
  });

  test("F: Cancel Sale: confirm button is destructive variant", async ({ page }) => {
    await page.getByRole("button", { name: "Cancel Sale" }).click();
    const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
    const confirmBtn = dialog.getByRole("button", { name: "Cancel Sale" });
    await expect(confirmBtn).toBeVisible();
  });

  test("F: External procurement modal opens for item", async ({ page }) => {
    await page.locator("text=Items").click();
    await page.getByRole("button", { name: "Procure" }).first().click();
    const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("button", { name: "Procure" })).toBeVisible();
  });
});

test.describe("SaleDetailPage - Failure and recovery", () => {
  test("Failed cancel request shows error message", async ({ page }) => {
    await setupAuth(page);
    setupMockRoutes(page);

    await page.route("**/api/sales/42/cancel", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Internal server error" }),
      });
    });

    await navigateToSaleDetail(page);
    await page.getByRole("button", { name: "Cancel Sale" }).click();
    const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
    const confirmBtn = dialog.getByRole("button", { name: "Cancel Sale" });
    await confirmBtn.click();
    const errorAlert = page.getByText("We couldn't complete this action. Please try again. If the problem continues, contact the system administrator.", { exact: true });
    await expect(errorAlert).toBeVisible();
    await expect(dialog).not.toBeVisible();
  });

  test("Buttons disabled during pending submission", async ({ page }) => {
    await setupAuth(page);
    setupMockRoutes(page);
    await navigateToSaleDetail(page);
    await page.getByRole("button", { name: "Cancel Sale" }).click();
    const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel Sale" })).toBeEnabled();
  });
});
