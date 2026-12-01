import "dotenv/config";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

const TEST_DB_NAME = "tun_pipe_shop_test";
const TEST_JWT_SECRET = "forecast-http-integration-test-secret-32chars";
const ALL_MODELS = [
  "Moving Average",
  "Weighted Moving Average",
  "Linear Regression",
  "Random Forest",
];

// 1. Pin DB_NAME and JWT_SECRET BEFORE importing db.js or app.js.
process.env.DB_NAME = TEST_DB_NAME;
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.NODE_ENV = "test";

const { default: pool } = await import("./config/db.js");
const { default: app } = await import("./app.js");

const TRACKED_TABLES = [
  "user",
  "category",
  "product",
  "product_unit",
  "sale",
  "sale_item",
  "forecast",
];

async function assertTestDatabase(connectionOrPool) {
  const [[row]] = await connectionOrPool.query("SELECT DATABASE() AS dbName");
  if (!row || row.dbName !== TEST_DB_NAME) {
    throw new Error(`SAFETY ABORT: Expected database '${TEST_DB_NAME}', got '${row?.dbName}'.`);
  }
  return row.dbName;
}

async function snapshotCounts() {
  const counts = {};
  for (const table of TRACKED_TABLES) {
    const [[row]] = await pool.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
    counts[table] = Number(row.cnt);
  }
  return counts;
}

async function snapshotExistingIds() {
  const [users] = await pool.query("SELECT userId FROM `user`");
  const [categories] = await pool.query("SELECT categoryId FROM category");
  const [products] = await pool.query("SELECT productId FROM product");
  const [units] = await pool.query("SELECT productUnitId FROM product_unit");
  const [sales] = await pool.query("SELECT saleId FROM sale");
  return {
    userIds: users.map((r) => r.userId),
    categoryIds: categories.map((r) => r.categoryId),
    productIds: products.map((r) => r.productId),
    productUnitIds: units.map((r) => r.productUnitId),
    saleIds: sales.map((r) => r.saleId),
  };
}

async function apiFetch(baseUrl, path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, body: json };
}

describe("Forecasting HTTP + Python + MySQL real integration (tun_pipe_shop_test)", { concurrency: false }, () => {
  const runId = `forecast-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const created = {
    userIds: [],
    categoryIds: [],
    productIds: [],
    productUnitIds: [],
    saleIds: [],
  };

  let server;
  let baseUrl;
  let baselineCounts;
  let baselineIds;
  let ownerId;
  let staffId;
  let ownerToken;
  let staffToken;
  let mainProductId;
  let mainUnitId;
  let lowDataProductId;
  let lowDataUnitId;

  before(async () => {
    const dbName = await assertTestDatabase(pool);
    console.log(`[Phase D] Verified active database: ${dbName}`);

    baselineCounts = await snapshotCounts();
    baselineIds = await snapshotExistingIds();
    console.log("[Phase D] Baseline row counts:", JSON.stringify(baselineCounts));

    await new Promise((resolve, reject) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const addr = server.address();
    assert.notEqual(addr.port, 5000, "Test server must not bind port 5000.");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    console.log(`[Phase D] Ephemeral test server listening at ${baseUrl}`);

    // Insert temporary Owner and Staff users
    const [ownerRes] = await pool.execute(
      "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, 'test-hash', 'Owner', 'Active')",
      [`owner-${runId}`],
    );
    ownerId = ownerRes.insertId;
    created.userIds.push(ownerId);

    const [staffRes] = await pool.execute(
      "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, 'test-hash', 'Staff', 'Active')",
      [`staff-${runId}`],
    );
    staffId = staffRes.insertId;
    created.userIds.push(staffId);

    ownerToken = jwt.sign({ userId: ownerId }, TEST_JWT_SECRET, { expiresIn: "1h" });
    staffToken = jwt.sign({ userId: staffId }, TEST_JWT_SECRET, { expiresIn: "1h" });

    // Insert temporary Category
    const [catRes] = await pool.execute(
      "INSERT INTO category (categoryName, status) VALUES (?, 'Active')",
      [`Forecast Cat ${runId}`],
    );
    const categoryId = catRes.insertId;
    created.categoryIds.push(categoryId);

    // Insert main test Product + Product Unit (12 months of Completed sales)
    const [mainProdRes] = await pool.execute(
      "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
      [categoryId, `Forecast Pipe ${runId}`, ownerId],
    );
    mainProductId = mainProdRes.insertId;
    created.productIds.push(mainProductId);

    const [mainUnitRes] = await pool.execute(
      "INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (?, 'Piece', 'Count', 'Variable', TRUE, 'Active')",
      [mainProductId],
    );
    mainUnitId = mainUnitRes.insertId;
    created.productUnitIds.push(mainUnitId);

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
    for (const [saleDate, qty] of monthlySales) {
      const totalAmount = qty * 100;
      const [saleRes] = await pool.execute(
        "INSERT INTO sale (userId, saleType, saleDate, totalAmount, status, fulfilmentStatus) VALUES (?, 'Retail', ?, ?, 'Completed', 'Fulfilled')",
        [ownerId, saleDate, totalAmount],
      );
      const saleId = saleRes.insertId;
      created.saleIds.push(saleId);
      await pool.execute(
        "INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, ?, ?, ?, 100, ?)",
        [saleId, mainProductId, mainUnitId, qty, totalAmount],
      );
    }

    // Insert insufficient-data test Product + Product Unit (2 months < 4 required)
    const [lowProdRes] = await pool.execute(
      "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
      [categoryId, `Forecast LowData ${runId}`, ownerId],
    );
    lowDataProductId = lowProdRes.insertId;
    created.productIds.push(lowDataProductId);

    const [lowUnitRes] = await pool.execute(
      "INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (?, 'Piece', 'Count', 'Variable', TRUE, 'Active')",
      [lowDataProductId],
    );
    lowDataUnitId = lowUnitRes.insertId;
    created.productUnitIds.push(lowDataUnitId);

    for (const [saleDate, qty] of [["2026-09-15 10:00:00", 10], ["2026-10-15 10:00:00", 14]]) {
      const totalAmount = qty * 100;
      const [saleRes] = await pool.execute(
        "INSERT INTO sale (userId, saleType, saleDate, totalAmount, status, fulfilmentStatus) VALUES (?, 'Retail', ?, ?, 'Completed', 'Fulfilled')",
        [ownerId, saleDate, totalAmount],
      );
      const saleId = saleRes.insertId;
      created.saleIds.push(saleId);
      await pool.execute(
        "INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, ?, ?, ?, 100, ?)",
        [saleId, lowDataProductId, lowDataUnitId, qty, totalAmount],
      );
    }
  });

  after(async () => {
    try {
      await assertTestDatabase(pool);
      // Reverse FK cleanup of ONLY tracked IDs created by this test run
      if (created.productIds.length > 0) {
        const ph = created.productIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM forecast WHERE productId IN (${ph})`, created.productIds);
      }
      if (created.saleIds.length > 0) {
        const ph = created.saleIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM sale_item WHERE saleId IN (${ph})`, created.saleIds);
        await pool.execute(`DELETE FROM sale WHERE saleId IN (${ph})`, created.saleIds);
      }
      if (created.productUnitIds.length > 0) {
        const ph = created.productUnitIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM product_unit WHERE productUnitId IN (${ph})`, created.productUnitIds);
      }
      if (created.productIds.length > 0) {
        const ph = created.productIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM product WHERE productId IN (${ph})`, created.productIds);
      }
      if (created.categoryIds.length > 0) {
        const ph = created.categoryIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM category WHERE categoryId IN (${ph})`, created.categoryIds);
      }
      if (created.userIds.length > 0) {
        const ph = created.userIds.map(() => "?").join(",");
        await pool.execute(`DELETE FROM \`user\` WHERE userId IN (${ph})`, created.userIds);
      }

      // Verify all tracked test IDs are absent
      if (created.productIds.length > 0) {
        const ph = created.productIds.map(() => "?").join(",");
        const [[remProd]] = await pool.execute(`SELECT COUNT(*) AS cnt FROM product WHERE productId IN (${ph})`, created.productIds);
        assert.equal(Number(remProd.cnt), 0, "Test product IDs must be completely deleted.");
      }
      if (created.userIds.length > 0) {
        const ph = created.userIds.map(() => "?").join(",");
        const [[remUser]] = await pool.execute(`SELECT COUNT(*) AS cnt FROM \`user\` WHERE userId IN (${ph})`, created.userIds);
        assert.equal(Number(remUser.cnt), 0, "Test user IDs must be completely deleted.");
      }

      // Verify pre-existing fixture IDs still exist
      for (const [table, col, ids] of [
        ["user", "userId", baselineIds.userIds],
        ["category", "categoryId", baselineIds.categoryIds],
        ["product", "productId", baselineIds.productIds],
        ["product_unit", "productUnitId", baselineIds.productUnitIds],
        ["sale", "saleId", baselineIds.saleIds],
      ]) {
        if (ids.length > 0) {
          const ph = ids.map(() => "?").join(",");
          const [[row]] = await pool.execute(`SELECT COUNT(*) AS cnt FROM \`${table}\` WHERE \`${col}\` IN (${ph})`, ids);
          assert.equal(Number(row.cnt), ids.length, `Pre-existing rows in ${table} must be preserved.`);
        }
      }

      // Verify final row counts match baseline
      const finalCounts = await snapshotCounts();
      console.log("[Phase D] Final row counts after cleanup:", JSON.stringify(finalCounts));
      assert.deepEqual(finalCounts, baselineCounts, "Final row counts must match baseline counts.");
    } finally {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      await pool.end();
    }
  });

  it("Test D: enforces authentication (401) and Owner-only role authorization (403)", async () => {
    const noAuthProducts = await apiFetch(baseUrl, "/api/forecast/products");
    assert.equal(noAuthProducts.status, 401);

    const noAuthRun = await apiFetch(baseUrl, "/api/forecast/run", {
      method: "POST",
      body: { productId: mainProductId, productUnitId: mainUnitId, forecastPeriod: "2026-11" },
    });
    assert.equal(noAuthRun.status, 401);

    const staffRun = await apiFetch(baseUrl, "/api/forecast/run", {
      method: "POST",
      token: staffToken,
      body: { productId: mainProductId, productUnitId: mainUnitId, forecastPeriod: "2026-11" },
    });
    assert.equal(staffRun.status, 403);
  });

  it("Test A: GET /api/forecast/products and /api/forecast/products/:productId return tagged product and 12-month history", async () => {
    const listRes = await apiFetch(baseUrl, `/api/forecast/products?search=${encodeURIComponent(runId)}`, {
      token: ownerToken,
    });
    assert.equal(listRes.status, 200);
    const mainProduct = listRes.body.products.find((p) => p.productId === mainProductId);
    assert.ok(mainProduct, "Tagged main test product must appear in /api/forecast/products");
    assert.equal(mainProduct.units[0].productUnitId, mainUnitId);
    assert.equal(mainProduct.units[0].monthsOfData, 12);

    const histRes = await apiFetch(
      baseUrl,
      `/api/forecast/products/${mainProductId}?productUnitId=${mainUnitId}`,
      { token: ownerToken },
    );
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.product.productId, mainProductId);
    assert.equal(histRes.body.product.unit, "Piece");
    assert.equal(histRes.body.dataPoints, 12);
    assert.equal(histRes.body.historicalData.length, 12);
  });

  it("Test B & E: POST /api/forecast/run executes Python subprocess, persists 4 models in MySQL, and GET endpoints retrieve them", async () => {
    const runRes = await apiFetch(baseUrl, "/api/forecast/run", {
      method: "POST",
      token: ownerToken,
      body: {
        productId: mainProductId,
        productUnitId: mainUnitId,
        forecastPeriod: "2026-11",
        models: ALL_MODELS,
      },
    });
    assert.equal(runRes.status, 201);
    assert.equal(runRes.body.success, true);
    assert.equal(runRes.body.productId, mainProductId);
    assert.equal(runRes.body.productUnitId, mainUnitId);
    assert.equal(runRes.body.results.length, 4);

    for (const item of runRes.body.results) {
      assert.equal(item.forecastStatus, "Completed");
      assert.ok(Number.isFinite(item.predictedValue) && item.predictedValue >= 0);
      assert.ok(Number.isFinite(item.mae) && item.mae >= 0);
      assert.ok(Number.isFinite(item.rmse) && item.rmse >= 0);
    }

    // Test E: Direct MySQL persistence verification in tun_pipe_shop_test
    const [dbRows] = await pool.execute(
      `SELECT productId, productUnitId, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy
         FROM forecast
        WHERE productId = ? AND productUnitId = ? AND forecastPeriod = ?
        ORDER BY modelName ASC`,
      [mainProductId, mainUnitId, "2026-11"],
    );
    assert.equal(dbRows.length, 4);
    assert.deepEqual(
      dbRows.map((r) => r.modelName).sort(),
      [...ALL_MODELS].sort(),
    );
    for (const row of dbRows) {
      assert.equal(row.forecastStatus, "Completed");
      assert.equal(row.generatedBy, ownerId);
    }

    // Retrieve via GET /api/forecast/results and /api/forecast/compare/:productId
    const resultsRes = await apiFetch(baseUrl, "/api/forecast/results?page=1&pageSize=25", {
      token: ownerToken,
    });
    assert.equal(resultsRes.status, 200);
    const matchingResults = resultsRes.body.forecasts.filter((f) => f.productId === mainProductId);
    assert.equal(matchingResults.length, 4);

    const compareRes = await apiFetch(
      baseUrl,
      `/api/forecast/compare/${mainProductId}?productUnitId=${mainUnitId}&period=2026-11`,
      { token: ownerToken },
    );
    assert.equal(compareRes.status, 200);
    assert.equal(compareRes.body.comparison, true);
    assert.equal(compareRes.body.forecasts.length, 4);
  });

  it("Test C: POST /api/forecast/run returns 422 Insufficient Data and persists no rows when < 4 months exist", async () => {
    const lowRes = await apiFetch(baseUrl, "/api/forecast/run", {
      method: "POST",
      token: ownerToken,
      body: {
        productId: lowDataProductId,
        productUnitId: lowDataUnitId,
        forecastPeriod: "2026-11",
        models: ["Moving Average", "Linear Regression"],
      },
    });
    assert.equal(lowRes.status, 422);
    assert.equal(lowRes.body.success, false);
    assert.equal(lowRes.body.forecastStatus, "Insufficient Data");

    const [[countRow]] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM forecast WHERE productId = ?",
      [lowDataProductId],
    );
    assert.equal(Number(countRow.cnt), 0, "No forecast rows should be persisted for Insufficient Data.");
  });
});
