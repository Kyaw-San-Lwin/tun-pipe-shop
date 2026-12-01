

import { test, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const SERVER_DIR = path.join(ROOT_DIR, "server");
const CLIENT_DIR = path.join(ROOT_DIR, "client");
const VITE_CLI = path.join(CLIENT_DIR, "node_modules", "vite", "bin", "vite.js");

const requireFromServer = createRequire(path.join(SERVER_DIR, "package.json"));
requireFromServer("dotenv").config({ path: path.join(SERVER_DIR, ".env") });
const bcrypt = requireFromServer("bcryptjs");

const TEST_DB_NAME = "tun_pipe_shop_test";
const TEST_JWT_SECRET = "forecast-phase-e-test-secret-at-least-32-characters";
const FRONTEND_URL = "http://127.0.0.1:5174";

const ALL_MODELS = [
  "Moving Average",
  "Weighted Moving Average",
  "Linear Regression",
  "Random Forest",
];

const TRACKED_TABLES = [
  "user",
  "category",
  "product",
  "product_unit",
  "sale",
  "sale_item",
  "forecast",
];

const runId = `forecast-phase-e-${Date.now()}-${Math.random()
  .toString(36)
  .slice(2, 8)}`;

const created = {
  userIds: [],
  categoryIds: [],
  productIds: [],
  productUnitIds: [],
  saleIds: [],
};

let pool;
let app;
let apiServer;
let viteProcess;
let apiBaseUrl;
let baselineReady = false;
let baselineCounts;
let baselineIds;

let ownerUsername;
let staffUsername;
let testPassword;

let ownerId;
let staffId;
let mainProductId;
let mainUnitId;
let lowDataProductId;
let lowDataUnitId;

const forecastPeriod = new Date().toISOString().slice(0, 7);

test.describe.configure({ mode: "serial" });

async function assertTestDatabase(connectionOrPool) {
  const [[row]] = await connectionOrPool.query(
    "SELECT DATABASE() AS dbName",
  );

  if (!row || row.dbName !== TEST_DB_NAME) {
    throw new Error(
      `SAFETY ABORT: Expected ${TEST_DB_NAME}, received ${row?.dbName}`,
    );
  }

  return row.dbName;
}

async function snapshotCounts() {
  const counts = {};

  for (const table of TRACKED_TABLES) {
    const [[row]] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM \`${table}\``,
    );

    counts[table] = Number(row.cnt);
  }

  return counts;
}

async function snapshotExistingIds() {
  const [users] = await pool.query(
    "SELECT userId FROM `user`",
  );
  const [categories] = await pool.query(
    "SELECT categoryId FROM category",
  );
  const [products] = await pool.query(
    "SELECT productId FROM product",
  );
  const [units] = await pool.query(
    "SELECT productUnitId FROM product_unit",
  );
  const [sales] = await pool.query(
    "SELECT saleId FROM sale",
  );

  return {
    userIds: users.map((row) => row.userId),
    categoryIds: categories.map((row) => row.categoryId),
    productIds: products.map((row) => row.productId),
    productUnitIds: units.map((row) => row.productUnitId),
    saleIds: sales.map((row) => row.saleId),
  };
}

async function insertUser(username, role, passwordHash) {
  const [result] = await pool.execute(
    `INSERT INTO \`user\`
      (username, passwordHash, role, status)
     VALUES (?, ?, ?, 'Active')`,
    [username, passwordHash, role],
  );

  created.userIds.push(result.insertId);
  return result.insertId;
}

async function insertProduct(categoryId, productName, updatedBy) {
  const [result] = await pool.execute(
    `INSERT INTO product
      (categoryId, productName, status, updatedBy)
     VALUES (?, ?, 'Active', ?)`,
    [categoryId, productName, updatedBy],
  );

  created.productIds.push(result.insertId);
  return result.insertId;
}

async function insertProductUnit(productId) {
  const [result] = await pool.execute(
    `INSERT INTO product_unit
      (productId, unitName, unitType, conversionType,
       isSalesUnit, status)
     VALUES (?, 'Piece', 'Count', 'Variable', TRUE, 'Active')`,
    [productId],
  );

  created.productUnitIds.push(result.insertId);
  return result.insertId;
}

async function insertCompletedSale({
  userId,
  productId,
  productUnitId,
  saleDate,
  quantity,
}) {
  const totalAmount = quantity * 100;

  const [saleResult] = await pool.execute(
    `INSERT INTO sale
      (userId, saleType, saleDate, totalAmount, status, fulfilmentStatus)
     VALUES (?, 'Retail', ?, ?, 'Completed', 'Fulfilled')`,
    [userId, saleDate, totalAmount],
  );

  const saleId = saleResult.insertId;
  created.saleIds.push(saleId);

  await pool.execute(
    `INSERT INTO sale_item
      (saleId, productId, productUnitId, quantity, unitPrice, subtotal)
     VALUES (?, ?, ?, ?, 100, ?)`,
    [saleId, productId, productUnitId, quantity, totalAmount],
  );
}

async function seedFixtures() {
  const passwordHash = await bcrypt.hash(testPassword, 12);

  ownerUsername = `owner-${runId}`;
  staffUsername = `staff-${runId}`;

  ownerId = await insertUser(ownerUsername, "Owner", passwordHash);
  staffId = await insertUser(staffUsername, "Staff", passwordHash);

  const [categoryResult] = await pool.execute(
    `INSERT INTO category (categoryName, status)
     VALUES (?, 'Active')`,
    [`Forecast Category ${runId}`],
  );

  const categoryId = categoryResult.insertId;
  created.categoryIds.push(categoryId);

  mainProductId = await insertProduct(
    categoryId,
    `Forecast Main ${runId}`,
    ownerId,
  );

  mainUnitId = await insertProductUnit(mainProductId);

  const monthlySales = [
    ["2025-11-15 10:00:00", 12],
    ["2025-12-15 10:00:00", 18],
    ["2026-01-15 10:00:00", 15],
    ["2026-02-15 10:00:00", 22],
    ["2026-03-15 10:00:00", 19],
    ["2026-04-15 10:00:00", 25],
    ["2026-05-15 10:00:00", 21],
    ["2026-06-15 10:00:00", 27],
    ["2026-07-15 10:00:00", 24],
    ["2026-08-15 10:00:00", 30],
    ["2026-09-15 10:00:00", 26],
    ["2026-10-15 10:00:00", 33],
  ];

  for (const [saleDate, quantity] of monthlySales) {
    await insertCompletedSale({
      userId: ownerId,
      productId: mainProductId,
      productUnitId: mainUnitId,
      saleDate,
      quantity,
    });
  }

  lowDataProductId = await insertProduct(
    categoryId,
    `Forecast LowData ${runId}`,
    ownerId,
  );

  lowDataUnitId = await insertProductUnit(lowDataProductId);

  for (const [saleDate, quantity] of [
    ["2026-09-15 10:00:00", 10],
    ["2026-10-15 10:00:00", 14],
  ]) {
    await insertCompletedSale({
      userId: ownerId,
      productId: lowDataProductId,
      productUnitId: lowDataUnitId,
      saleDate,
      quantity,
    });
  }
}

async function startApiServer() {
  process.env.DB_NAME = TEST_DB_NAME;
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.NODE_ENV = "test";
  process.env.CLIENT_ORIGIN = FRONTEND_URL;

  // Import database and app only after DB_NAME and JWT_SECRET are pinned.
  const dbModule = await import("../server/src/config/db.js");
  pool = dbModule.default;

  const activeDatabase = await assertTestDatabase(pool);
  console.log(`[Phase E] Database verified: ${activeDatabase}`);

  baselineCounts = await snapshotCounts();
  baselineIds = await snapshotExistingIds();
  baselineReady = true;

  console.log("[Phase E] Baseline:", JSON.stringify(baselineCounts));

  const appModule = await import("../server/src/app.js");
  app = appModule.default;

  await new Promise((resolve, reject) => {
    apiServer = app.listen(0, "127.0.0.1", resolve);
    apiServer.once("error", reject);
  });

  const address = apiServer.address();

  assert.ok(address && typeof address === "object");
  assert.notEqual(address.port, 5000);

  apiBaseUrl = `http://127.0.0.1:${address.port}`;

  console.log(`[Phase E] API listening at ${apiBaseUrl}`);

  await seedFixtures();

  console.log("[Phase E] Temporary fixtures created.");
}

async function startVite() {
  viteProcess = spawn(
    process.execPath,
    [
      VITE_CLI,
      "--host",
      "127.0.0.1",
      "--port",
      "5174",
      "--strictPort",
    ],
    {
      cwd: CLIENT_DIR,
      env: {
        ...process.env,
        VITE_API_URL: `${apiBaseUrl}/api`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  viteProcess.stdout.on("data", (data) => {
    process.stdout.write(`[Vite] ${data}`);
  });

  viteProcess.stderr.on("data", (data) => {
    process.stderr.write(`[Vite] ${data}`);
  });

  await waitForFrontend();
}

async function waitForFrontend() {
  const deadline = Date.now() + 60000;

  while (Date.now() < deadline) {
    if (viteProcess.exitCode !== null) {
      throw new Error(
        `Vite exited unexpectedly with code ${viteProcess.exitCode}`,
      );
    }

    try {
      const response = await fetch(`${FRONTEND_URL}/login`);

      if (response.ok) {
        console.log("[Phase E] Vite frontend is ready.");
        return;
      }
    } catch {
      // Vite may still be starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error("Vite frontend did not become ready within 60 seconds.");
}

async function login(page, username) {
  await page.goto("/login");

  await page.locator("#username").fill(username);
  await page.locator("#password").fill(testPassword);

  const loginResponse = page.waitForResponse((response) =>
    response.url().includes("/api/auth/login")
    && response.request().method() === "POST",
  );

  await page.getByRole("button", { name: "Login" }).click();

  const response = await loginResponse;
  expect(response.status()).toBe(200);

  await expect(page).toHaveURL(/\/$/);
}

async function openForecasting(page) {
  await page.goto("/forecasting");
  await expect(
    page.getByRole("heading", { name: "Forecasting", exact: true }),
  ).toBeVisible();
}

async function getProductRow(page, productName) {
  const row = page.getByRole("row").filter({
    hasText: productName,
  }).first();

  await expect(row).toBeVisible();
  return row;
}

async function runForecastFromUi(page, productName, productUnitId) {
  const row = await getProductRow(page, productName);

  await row.getByRole("button", { name: "Run Forecast" }).click();

  await page.locator("#forecast-product-unit").selectOption(
    String(productUnitId),
  );

  await page.locator("#forecast-period").fill(forecastPeriod);

  for (const model of ALL_MODELS) {
    const checkbox = page.locator(
      `[id="model-${model}"]`,
    );

    if (!(await checkbox.isChecked())) {
      await checkbox.check();
    }
  }

  const responsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/forecast/run")
    && response.request().method() === "POST",
    { timeout: 45000 },
  );

  await page.locator(
    'button[type="submit"][form="forecast-form"]',
  ).click();

  return responsePromise;
}

async function cleanupFixtures() {
  if (!pool) return;
  if (!baselineReady || !baselineCounts || !baselineIds) {
    console.warn(
      "[Phase E] Cleanup skipped: database baseline was not successfully verified.",
    );
    return;
  }

  await assertTestDatabase(pool);

  // Delete only IDs created by this Phase E run.
  if (created.productIds.length) {
    const marks = created.productIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM forecast WHERE productId IN (${marks})`,
      created.productIds,
    );
  }

  if (created.saleIds.length) {
    const marks = created.saleIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM sale_item WHERE saleId IN (${marks})`,
      created.saleIds,
    );

    await pool.execute(
      `DELETE FROM sale WHERE saleId IN (${marks})`,
      created.saleIds,
    );
  }

  if (created.productUnitIds.length) {
    const marks = created.productUnitIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM product_unit WHERE productUnitId IN (${marks})`,
      created.productUnitIds,
    );
  }

  if (created.productIds.length) {
    const marks = created.productIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM product WHERE productId IN (${marks})`,
      created.productIds,
    );
  }

  if (created.categoryIds.length) {
    const marks = created.categoryIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM category WHERE categoryId IN (${marks})`,
      created.categoryIds,
    );
  }

  if (created.userIds.length) {
    const marks = created.userIds.map(() => "?").join(",");

    await pool.execute(
      `DELETE FROM \`user\` WHERE userId IN (${marks})`,
      created.userIds,
    );
  }

  // Confirm temporary product and user records are gone.
  for (const [table, column, ids] of [
    ["product", "productId", created.productIds],
    ["user", "userId", created.userIds],
    ["category", "categoryId", created.categoryIds],
    ["product_unit", "productUnitId", created.productUnitIds],
    ["sale", "saleId", created.saleIds],
  ]) {
    if (!ids.length) continue;

    const marks = ids.map(() => "?").join(",");
    const [[row]] = await pool.execute(
      `SELECT COUNT(*) AS cnt FROM \`${table}\`
       WHERE \`${column}\` IN (${marks})`,
      ids,
    );

    assert.equal(
      Number(row.cnt),
      0,
      `Temporary records remain in ${table}.`,
    );
  }

  // Confirm every pre-existing baseline ID remains present.
  for (const [table, column, ids] of [
    ["user", "userId", baselineIds.userIds],
    ["category", "categoryId", baselineIds.categoryIds],
    ["product", "productId", baselineIds.productIds],
    ["product_unit", "productUnitId", baselineIds.productUnitIds],
    ["sale", "saleId", baselineIds.saleIds],
  ]) {
    if (!ids.length) continue;

    const marks = ids.map(() => "?").join(",");
    const [[row]] = await pool.execute(
      `SELECT COUNT(*) AS cnt FROM \`${table}\`
       WHERE \`${column}\` IN (${marks})`,
      ids,
    );

    assert.equal(
      Number(row.cnt),
      ids.length,
      `Pre-existing rows were changed in ${table}.`,
    );
  }

  const finalCounts = await snapshotCounts();

  console.log("[Phase E] Final counts:", JSON.stringify(finalCounts));

  assert.deepEqual(
    finalCounts,
    baselineCounts,
    "Test database row counts did not return to baseline.",
  );
}

test.beforeAll(async () => {
  testPassword = `PhaseE-${Date.now()}-Test!`;
  await startApiServer();
  await startVite();
}, 120000);

test.afterAll(async () => {
  let primaryError = null;
  try {
    await cleanupFixtures();
    console.log("[Phase E] Test data cleanup verified.");
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      if (viteProcess && !viteProcess.killed) {
        viteProcess.kill();
      }
    } catch (error) {
      if (!primaryError) console.error("[Phase E] Failed to stop Vite:", error);
    }

    try {
      if (apiServer) {
        await new Promise((resolve) => apiServer.close(resolve));
      }
    } catch (error) {
      if (!primaryError) console.error("[Phase E] Failed to close API server:", error);
    }

    try {
      if (pool) {
        await pool.end();
      }
    } catch (error) {
      if (!primaryError) console.error("[Phase E] Failed to close DB pool:", error);
    }
  }
}, 120000);

test("E01 - unauthenticated browser is redirected to login", async ({ page }) => {
  await page.goto("/forecasting");

  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("button", { name: "Login" }),
  ).toBeVisible();
});

test("E02 - Staff login cannot access Forecasting page or API", async ({ page }) => {
  await login(page, staffUsername);

  await page.goto("/forecasting");

  await expect(page).toHaveURL(/\/$/);

  const apiResult = await page.evaluate(async (url) => {
    const token = localStorage.getItem("authToken");

    const response = await fetch(`${url}/api/forecast/products`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    return response.status;
  }, apiBaseUrl);

  expect(apiResult).toBe(403);
});

test("E03 - Owner can log in and open the real Forecasting page", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  await expect(
    page.getByText("Products Available for Forecasting"),
  ).toBeVisible();
});

test("E04 - Forecasting page loads both real test products", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  await expect(page.getByText(`Forecast Main ${runId}`)).toBeVisible();
  await expect(page.getByText(`Forecast LowData ${runId}`)).toBeVisible();
});

test("E05 - Owner can view 12 months of actual historical sales", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  const row = await getProductRow(page, `Forecast Main ${runId}`);

  const historyResponse = page.waitForResponse((response) =>
    response.url().includes(
      `/api/forecast/products/${mainProductId}`,
    ),
  );

  await row.getByRole("button", {
    name: "View Historical Sales Data",
  }).click();

  const response = await historyResponse;
  expect(response.status()).toBe(200);

  const body = await response.json();

  expect(body.dataPoints).toBe(12);
  expect(body.historicalData).toHaveLength(12);

  await expect(
    page.getByRole("heading", { name: `Historical Sales Data: Forecast Main ${runId}` }),
  ).toBeVisible();
  await expect(page.getByText("12 monthly data point(s)")).toBeVisible();
});

test("E06 - Owner can run all four models through the browser and persist results", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  const response = await runForecastFromUi(
    page,
    `Forecast Main ${runId}`,
    mainUnitId,
  );

  expect(response.status()).toBe(201);

  const body = await response.json();

  expect(body.success).toBe(true);
  expect(body.results).toHaveLength(4);

  expect(
    body.results.map((item) => item.modelName).sort(),
  ).toEqual([...ALL_MODELS].sort());

  for (const item of body.results) {
    expect(item.forecastStatus).toBe("Completed");
    expect(Number.isFinite(item.predictedValue)).toBe(true);
    expect(Number.isFinite(item.mae)).toBe(true);
    expect(Number.isFinite(item.rmse)).toBe(true);
  }

  const [rows] = await pool.execute(
    `SELECT modelName, forecastStatus, generatedBy
       FROM forecast
      WHERE productId = ?
        AND productUnitId = ?
        AND forecastPeriod = ?`,
    [mainProductId, mainUnitId, forecastPeriod],
  );

  expect(rows).toHaveLength(4);

  for (const row of rows) {
    expect(row.forecastStatus).toBe("Completed");
    expect(Number(row.generatedBy)).toBe(Number(ownerId));
  }

  await expect(
    page.getByText(`Forecast generated successfully for Forecast Main ${runId}`),
  ).toBeVisible();
  await expect(
    page.getByText(`Forecast Main ${runId}`).first(),
  ).toBeVisible();
});

test("E07 - Browser can retrieve and display model comparison", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  const row = await getProductRow(page, `Forecast Main ${runId}`);

  const comparisonResponse = page.waitForResponse((response) =>
    response.url().includes(
      `/api/forecast/compare/${mainProductId}`,
    ),
  );

  await row.getByRole("button", {
    name: "Compare Models",
  }).click();

  const response = await comparisonResponse;
  expect(response.status()).toBe(200);

  const body = await response.json();

  expect(body.comparison).toBe(true);
  expect(body.forecasts).toHaveLength(4);

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: `Comparative Forecast Results: Forecast Main ${runId}` }),
  ).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Moving Average/ }).first()).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Weighted Moving Average/ })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Linear Regression/ })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Random Forest/ })).toBeVisible();
});

test("E08 - Insufficient historical data displays an error and persists no forecast", async ({ page }) => {
  await login(page, ownerUsername);
  await openForecasting(page);

  const response = await runForecastFromUi(
    page,
    `Forecast LowData ${runId}`,
    lowDataUnitId,
  );

  expect(response.status()).toBe(422);

  const body = await response.json();

  expect(body.success).toBe(false);
  expect(body.forecastStatus).toBe("Insufficient Data");

  const [[countRow]] = await pool.execute(
    `SELECT COUNT(*) AS cnt
       FROM forecast
      WHERE productId = ? AND productUnitId = ?`,
    [lowDataProductId, lowDataUnitId],
  );

  expect(Number(countRow.cnt)).toBe(0);

  // The UI must show an error alert rather than silently reporting success.
  await expect(page.locator('[role="alert"]')).toBeVisible();
});
