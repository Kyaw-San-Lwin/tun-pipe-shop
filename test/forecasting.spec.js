// forecasting.spec.js — Phase C Playwright tests for ForecastingPage
// All API calls are intercepted with page.route(); no real backend or DB is used.
// POST /api/forecast/run is NEVER sent to the real server — always intercepted.

const { test, expect } = require("@playwright/test");

// ---------------------------------------------------------------------------
// Mock fixture data
// ---------------------------------------------------------------------------

const MOCK_PRODUCTS = {
  products: [
    {
      productId: 1,
      productName: "PVC Pressure Pipe",
      categoryId: 1,
      categoryName: "Pipes",
      units: [
        { productUnitId: 10, unit: "Piece", monthsOfData: 12, totalQuantity: 240 },
      ],
      monthsOfData: 12,
      totalQuantity: 240,
    },
  ],
};

const MOCK_HISTORY = {
  product: {
    productId: 1,
    productName: "PVC Pressure Pipe",
    productUnitId: 10,
    unit: "Piece",
  },
  historicalData: [
    { month: "2026-01", quantity: 15, unit: "Piece" },
    { month: "2026-02", quantity: 20, unit: "Piece" },
    { month: "2026-03", quantity: 18, unit: "Piece" },
    { month: "2026-04", quantity: 22, unit: "Piece" },
    { month: "2026-05", quantity: 19, unit: "Piece" },
    { month: "2026-06", quantity: 25, unit: "Piece" },
    { month: "2026-07", quantity: 21, unit: "Piece" },
    { month: "2026-08", quantity: 23, unit: "Piece" },
    { month: "2026-09", quantity: 20, unit: "Piece" },
    { month: "2026-10", quantity: 24, unit: "Piece" },
    { month: "2026-11", quantity: 22, unit: "Piece" },
    { month: "2026-12", quantity: 11, unit: "Piece" },
  ],
  dataPoints: 12,
};

const MOCK_FORECAST_RUN = {
  success: true,
  productId: 1,
  productUnitId: 10,
  forecastPeriod: "2026-12",
  forecastDate: "2026-11-30",
  results: [
    { modelName: "Moving Average",           predictedValue: 22.5, mae: 3.2, rmse: 4.1, forecastStatus: "Completed" },
    { modelName: "Weighted Moving Average",  predictedValue: 24.0, mae: 2.8, rmse: 3.6, forecastStatus: "Completed" },
    { modelName: "Linear Regression",        predictedValue: 26.0, mae: 2.1, rmse: 2.9, forecastStatus: "Completed" },
    { modelName: "Random Forest",            predictedValue: 23.5, mae: 2.5, rmse: 3.2, forecastStatus: "Completed" },
  ],
};

const MOCK_RESULTS = {
  forecasts: [
    {
      forecastId: 1,
      productId: 1,
      productUnitId: 10,
      unit: "Piece",
      productName: "PVC Pressure Pipe",
      forecastDate: "2026-11-30",
      forecastPeriod: "2026-12",
      modelName: "Moving Average",
      predictedValue: "22.500",
      mae: "3.200",
      rmse: "4.100",
      forecastStatus: "Completed",
    },
  ],
  pagination: { currentPage: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
};

const MOCK_RESULTS_EMPTY = {
  forecasts: [],
  pagination: { currentPage: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
};

const MOCK_COMPARISON = {
  forecasts: [
    {
      forecastId: 1,
      productId: 1,
      productUnitId: 10,
      unit: "Piece",
      productName: "PVC Pressure Pipe",
      forecastDate: "2026-11-30",
      forecastPeriod: "2026-12",
      modelName: "Linear Regression",
      predictedValue: "26.000",
      mae: "2.100",
      rmse: "2.900",
      forecastStatus: "Completed",
    },
    {
      forecastId: 2,
      productId: 1,
      productUnitId: 10,
      unit: "Piece",
      productName: "PVC Pressure Pipe",
      forecastDate: "2026-11-30",
      forecastPeriod: "2026-12",
      modelName: "Moving Average",
      predictedValue: "22.500",
      mae: "3.200",
      rmse: "4.100",
      forecastStatus: "Completed",
    },
    {
      forecastId: 3,
      productId: 1,
      productUnitId: 10,
      unit: "Piece",
      productName: "PVC Pressure Pipe",
      forecastDate: "2026-11-30",
      forecastPeriod: "2026-12",
      modelName: "Weighted Moving Average",
      predictedValue: "24.000",
      mae: "2.800",
      rmse: "3.600",
      forecastStatus: "Completed",
    },
    {
      forecastId: 4,
      productId: 1,
      productUnitId: 10,
      unit: "Piece",
      productName: "PVC Pressure Pipe",
      forecastDate: "2026-11-30",
      forecastPeriod: "2026-12",
      modelName: "Random Forest",
      predictedValue: "23.500",
      mae: "2.500",
      rmse: "3.200",
      forecastStatus: "Completed",
    },
  ],
  comparison: true,
  pagination: { currentPage: 1, pageSize: 25, totalItems: 4, totalPages: 1 },
};

// ---------------------------------------------------------------------------
// Helper: sign in as a given role and stub auth + dashboard APIs
// ---------------------------------------------------------------------------

async function signInAs(page, role) {
  await page.addInitScript((currentRole) => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem(
      "authUser",
      JSON.stringify({ userId: 1, username: currentRole.toLowerCase(), role: currentRole })
    );
  }, role);

  await page.route("**/api/auth/profile", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ user: { userId: 1, username: role.toLowerCase(), role } }),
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

// ---------------------------------------------------------------------------
// Helper: stub forecast products and results on a page
// ---------------------------------------------------------------------------

async function routeForecastBase(page, productsBody = MOCK_PRODUCTS, resultsBody = MOCK_RESULTS) {
  await page.route("**/api/forecast/products**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(productsBody),
    });
  });
  await page.route("**/api/forecast/results**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(resultsBody),
    });
  });
}

// ---------------------------------------------------------------------------
// P1 — Owner can access the Forecasting page
// ---------------------------------------------------------------------------

test("P1: Owner can access the Forecasting page", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  await page.goto("/forecasting");
  await expect(page).toHaveURL(/\/forecasting$/);
  await expect(page.getByRole("heading", { name: "Forecasting", exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------
// P2 — Staff cannot access the Owner-only Forecasting page
// ---------------------------------------------------------------------------

test("P2: Staff cannot access Owner-only Forecasting page", async ({ page }) => {
  await signInAs(page, "Staff");

  // Stub products and results so that if the page somehow renders it doesn't hang
  await routeForecastBase(page);

  await page.goto("/forecasting");

  // RequireOwner redirects Staff away — expect URL to change away from /forecasting
  await expect(page).not.toHaveURL(/\/forecasting$/);

  // The Forecasting heading must NOT be visible
  await expect(page.getByRole("heading", { name: "Forecasting" })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// P3 — Product list renders correctly with mocked API responses
// ---------------------------------------------------------------------------

test("P3: Product and unit list render correctly using mocked API", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  await page.goto("/forecasting");

  // Product name appears in the products table (may also appear in forecast results table, use first())
  await expect(page.getByRole("cell", { name: "PVC Pressure Pipe" }).first()).toBeVisible();

  // Category appears
  await expect(page.getByRole("cell", { name: "Pipes" }).first()).toBeVisible();

  // Historical data column: "Piece: 12 month(s)"
  await expect(page.getByText("Piece: 12 month(s)")).toBeVisible();

  // Forecast results section: product name and model appear
  await expect(page.getByRole("cell", { name: "Moving Average" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// P4 — Selecting a product shows historical sales modal with chart
// ---------------------------------------------------------------------------

test("P4: View Historical Sales Data modal shows chart and table rows", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  await page.route("**/api/forecast/products/1**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(MOCK_HISTORY),
    });
  });

  await page.goto("/forecasting");

  // Click the "View Historical Sales Data" button for the first product row
  await page.getByRole("button", { name: "View Historical Sales Data" }).first().click();

  // Modal title
  await expect(
    page.getByRole("heading", { name: "Historical Sales Data: PVC Pressure Pipe" })
  ).toBeVisible();

  // Canvas chart element exists
  await expect(page.locator('canvas[aria-label="Historical sales quantity chart"]')).toBeVisible();

  // Table rows: at least the first month row appears
  await expect(page.getByRole("cell", { name: "2026-01" })).toBeVisible();

  // Data-point count message
  await expect(page.getByText("12 monthly data point(s)")).toBeVisible();
});

// ---------------------------------------------------------------------------
// P5 — Submitting a forecast displays success message (POST intercepted)
// ---------------------------------------------------------------------------

test("P5: Submitting forecast form shows success message (POST intercepted)", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  // Intercept the POST — NEVER forward to the real server
  await page.route("**/api/forecast/run", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(MOCK_FORECAST_RUN),
      });
    } else {
      await route.continue();
    }
  });

  await page.goto("/forecasting");

  // Open the ForecastModal for the product
  await page.getByRole("button", { name: "Run Forecast" }).first().click();

  // Modal title should be visible
  await expect(
    page.getByRole("heading", { name: "Generate Forecast for PVC Pressure Pipe" })
  ).toBeVisible();

  // Submit the form (uses the form's submit button, not the table row button)
  await page.getByRole("button", { name: "Run Forecast" }).last().click();

  // Success alert contains the product name
  await expect(
    page.getByText("Forecast generated successfully for PVC Pressure Pipe")
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// P6 — Model comparison modal shows all 4 models and best-model alert
// ---------------------------------------------------------------------------

test("P6: Model comparison shows all 4 models and best model alert", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  await page.route("**/api/forecast/compare/1**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(MOCK_COMPARISON),
    });
  });

  await page.goto("/forecasting");

  // Click Compare Models for the first product row
  await page.getByRole("button", { name: "Compare Models" }).first().click();

  // Modal title — wait for it to appear before querying cells
  const comparisonHeading = page.getByRole("heading", {
    name: "Comparative Forecast Results: PVC Pressure Pipe",
  });
  await expect(comparisonHeading).toBeVisible();

  // All 4 model names are displayed inside the modal table (scope to dialog to avoid strict-mode clash)
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("cell", { name: /Linear Regression/ })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "Moving Average", exact: true })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "Weighted Moving Average", exact: true })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "Random Forest", exact: true })).toBeVisible();

  // Best model alert (Linear Regression has lowest MAE = 2.1)
  await expect(dialog.getByText("Best model (lowest MAE):")).toBeVisible();
  await expect(dialog.getByText(/Linear Regression with forecasted sales/)).toBeVisible();
});

// ---------------------------------------------------------------------------
// P7 — Empty states display appropriate messages
// ---------------------------------------------------------------------------

test("P7: Empty product and results states show appropriate messages", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page, { products: [] }, MOCK_RESULTS_EMPTY);

  await page.goto("/forecasting");

  // Empty state for products
  await expect(page.getByText("No products found")).toBeVisible();

  // Empty state for forecast results
  await expect(page.getByText("No forecast results available")).toBeVisible();
});

// ---------------------------------------------------------------------------
// P8 — API error on products endpoint shows an error Alert
// ---------------------------------------------------------------------------

test("P8: API error on products endpoint shows error alert", async ({ page }) => {
  await signInAs(page, "Owner");

  // Return HTTP 500 for the products endpoint
  await page.route("**/api/forecast/products**", async (route) => {
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Internal Server Error" }),
    });
  });

  // Stub results so the second request doesn't also fail noisily
  await page.route("**/api/forecast/results**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(MOCK_RESULTS_EMPTY),
    });
  });

  await page.goto("/forecasting");

  // The page must show an error alert — the alert component renders with role="alert" or type="error"
  // ForecastingPage renders <Alert type="error"> when setError() is called
  await expect(page.locator('[role="alert"]')).toBeVisible();

  // Page must not crash — the heading should still be present (use exact to avoid strict-mode violation)
  await expect(page.getByRole("heading", { name: "Forecasting", exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------
// P9 — "Generating forecast..." button text shown while request is in flight
// ---------------------------------------------------------------------------

test("P9: Run Forecast button shows Generating forecast... while submitting", async ({ page }) => {
  await signInAs(page, "Owner");
  await routeForecastBase(page);

  // Use a promise + resolve pattern to control when the POST response is released
  let releasePost;
  const holdPost = new Promise((resolve) => {
    releasePost = resolve;
  });

  await page.route("**/api/forecast/run", async (route) => {
    if (route.request().method() === "POST") {
      await holdPost; // block until we release
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(MOCK_FORECAST_RUN),
      });
    } else {
      await route.continue();
    }
  });

  await page.goto("/forecasting");

  // Open modal
  await page.getByRole("button", { name: "Run Forecast" }).first().click();
  await expect(
    page.getByRole("heading", { name: "Generate Forecast for PVC Pressure Pipe" })
  ).toBeVisible();

  // Click submit (last button = form submit inside modal)
  await page.getByRole("button", { name: "Run Forecast" }).last().click();

  // While the POST is held, the button should read "Generating forecast..."
  await expect(page.getByRole("button", { name: "Generating forecast..." })).toBeVisible();

  // The submit button should be disabled while submitting
  await expect(page.getByRole("button", { name: "Generating forecast..." })).toBeDisabled();

  // Now release the POST response
  releasePost();

  // After the response arrives the success alert shows
  await expect(
    page.getByText("Forecast generated successfully for PVC Pressure Pipe")
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// P10 — Search input filters the product list
// ---------------------------------------------------------------------------

test("P10: Search input filters products list", async ({ page }) => {
  const twoProducts = {
    products: [
      {
        productId: 1,
        productName: "PVC Pressure Pipe",
        categoryId: 1,
        categoryName: "Pipes",
        units: [{ productUnitId: 10, unit: "Piece", monthsOfData: 12, totalQuantity: 240 }],
        monthsOfData: 12,
        totalQuantity: 240,
      },
      {
        productId: 2,
        productName: "GI Elbow Fitting",
        categoryId: 2,
        categoryName: "Fittings",
        units: [{ productUnitId: 20, unit: "Piece", monthsOfData: 6, totalQuantity: 120 }],
        monthsOfData: 6,
        totalQuantity: 120,
      },
    ],
  };

  await signInAs(page, "Owner");
  await routeForecastBase(page, twoProducts, MOCK_RESULTS_EMPTY);

  await page.goto("/forecasting");

  // Both products are initially visible
  await expect(page.getByRole("cell", { name: "PVC Pressure Pipe" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "GI Elbow Fitting" })).toBeVisible();

  // Type in the search box
  await page.locator("#forecast-search").fill("PVC");

  // Only the PVC pipe should remain visible; GI Elbow should be filtered out
  await expect(page.getByRole("cell", { name: "PVC Pressure Pipe" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "GI Elbow Fitting" })).toHaveCount(0);
});
