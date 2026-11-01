import "dotenv/config";
import { after, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import mysql from "mysql2/promise";
import { TEST_DB_NAME } from "./scripts/setupTestDb.js";

async function hasCargoSchema() {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: TEST_DB_NAME,
    });
    const [[identity]] = await connection.query("SELECT DATABASE() AS databaseName");
    if (identity.databaseName !== TEST_DB_NAME) throw new Error("Refusing to test against a non-test database.");
    const [columns] = await connection.execute(
      `SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND
          ((TABLE_NAME = 'goods_receipt_batch' AND COLUMN_NAME = 'receivingStatus')
           OR (TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'expectedQuantity'))`,
    );
    const [[historyTable]] = await connection.execute(
      `SELECT COUNT(*) AS count FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt_status_history'`,
    );
    return columns.length === 2 && Number(historyTable.count) === 1;
  } catch (error) {
    if (/Refusing to test/.test(error.message)) throw error;
    return false;
  } finally {
    if (connection) await connection.end();
  }
}

const cargoSchemaAvailable = await hasCargoSchema();

if (!cargoSchemaAvailable) {
  it.skip("cargo receiving HTTP integration requires migration 0012 on tun_pipe_shop_test", () => {});
} else {
  process.env.DB_NAME = TEST_DB_NAME;
  process.env.JWT_SECRET = "cargo-receiving-integration-secret-at-least-32-chars";
  const { default: app } = await import("./app.js");
  const { default: pool } = await import("./config/db.js");
  let server;
  let connection;
  let fixture = null;
  let origin;
  let token;

  async function request(path, { method = "GET", body, key } = {}) {
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (key) headers["Idempotency-Key"] = key;
    const response = await fetch(`${origin}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = {};
    try {
      json = await response.json();
    } catch {
      // Preserve status assertions if an error handler returns a non-JSON body.
    }
    return { response, json };
  }

  async function cleanupFixture() {
    if (!connection || !fixture) return;
    const receiptIds = fixture.receiptIds || [];
    if (receiptIds.length) {
      const placeholders = receiptIds.map(() => "?").join(", ");
      await connection.execute(`DELETE FROM receipt_allocation WHERE receiptId IN (${placeholders})`, receiptIds);
      await connection.execute(
        "DELETE FROM goods_receipt_idempotency WHERE userId = ? AND idempotencyKey = ?",
        [fixture.userId, fixture.idempotencyKey],
      );
      await connection.execute(`DELETE FROM goods_receipt WHERE receiptId IN (${placeholders})`, receiptIds);
    }
    if (fixture.batchId) {
      await connection.execute("DELETE FROM goods_receipt_status_history WHERE batchId = ?", [fixture.batchId]);
      await connection.execute("DELETE FROM goods_receipt_batch WHERE batchId = ?", [fixture.batchId]);
    }
    if (fixture.productIds.length) {
      const placeholders = fixture.productIds.map(() => "?").join(", ");
      await connection.execute(`DELETE FROM inventory_movement WHERE productId IN (${placeholders})`, fixture.productIds);
      await connection.execute(`DELETE FROM inventory WHERE productId IN (${placeholders})`, fixture.productIds);
      await connection.execute(`DELETE FROM product_unit WHERE productId IN (${placeholders})`, fixture.productIds);
      await connection.execute(`DELETE FROM product WHERE productId IN (${placeholders})`, fixture.productIds);
    }
    if (fixture.supplierId) await connection.execute("DELETE FROM supplier WHERE supplierId = ?", [fixture.supplierId]);
    if (fixture.warehouseIds.length) {
      const placeholders = fixture.warehouseIds.map(() => "?").join(", ");
      await connection.execute(`DELETE FROM warehouse WHERE warehouseId IN (${placeholders})`, fixture.warehouseIds);
    }
    if (fixture.categoryId) await connection.execute("DELETE FROM category WHERE categoryId = ?", [fixture.categoryId]);
    if (fixture.userId) await connection.execute("DELETE FROM `user` WHERE userId = ?", [fixture.userId]);
    fixture = null;
  }

  after(async () => {
    await cleanupFixture();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (connection) await connection.end();
    await pool.end();
  });

  it("tracks cargo transit and partial receipt before warehouse stock allocation", async () => {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: TEST_DB_NAME,
    });
    const [[identity]] = await connection.query("SELECT DATABASE() AS databaseName");
    assert.equal(identity.databaseName, TEST_DB_NAME);

    const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
    fixture = { userId: null, supplierId: null, categoryId: null, productIds: [], unitIds: [], warehouseIds: [], batchId: null, receiptIds: [], idempotencyKey: `cargo-it-${suffix}` };
    const [user] = await connection.execute(
      "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, 'integration-only', 'Owner', 'Active')",
      [`cargo-it-${suffix}`],
    );
    fixture.userId = user.insertId;
    const [supplier] = await connection.execute(
      "INSERT INTO supplier (supplierName, status, updatedBy) VALUES (?, 'Active', ?)",
      [`Cargo IT Supplier ${suffix}`, fixture.userId],
    );
    fixture.supplierId = supplier.insertId;
    const [category] = await connection.execute(
      "INSERT INTO category (categoryName, status) VALUES (?, 'Active')",
      [`Cargo IT Category ${suffix}`],
    );
    fixture.categoryId = category.insertId;
    for (let index = 0; index < 2; index += 1) {
      const [product] = await connection.execute(
        "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
        [fixture.categoryId, `Cargo IT Product ${suffix}-${index}`, fixture.userId],
      );
      fixture.productIds.push(product.insertId);
      const [unit] = await connection.execute(
        `INSERT INTO product_unit
          (productId, unitName, unitType, conversionType, isPurchaseUnit, isSalesUnit, status)
         VALUES (?, 'Piece', 'Count', 'Variable', TRUE, TRUE, 'Active')`,
        [product.insertId],
      );
      fixture.unitIds.push(unit.insertId);
    }
      // Earlier suites may have reused auto-increment IDs after truncation.
      // Remove any orphaned movement rows for these freshly created fixture products.
      await connection.execute(
        `DELETE FROM inventory_movement WHERE productId IN (${fixture.productIds.map(() => "?").join(", ")})`,
        fixture.productIds,
      );
    for (let index = 0; index < 2; index += 1) {
      const [warehouse] = await connection.execute(
        `INSERT INTO warehouse (warehouseName, location, warehouseType, status)
         VALUES (?, 'Cargo receiving integration fixture', 'External Storage', 'Active')`,
        [`Cargo IT Warehouse ${suffix}-${index}`],
      );
      fixture.warehouseIds.push(warehouse.insertId);
    }

    token = jwt.sign({ userId: fixture.userId }, process.env.JWT_SECRET, { expiresIn: "5m" });
    server = app.listen(0);
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    origin = `http://127.0.0.1:${server.address().port}`;

    const created = await request("/api/goods-receipts", {
      method: "POST",
      key: fixture.idempotencyKey,
      body: {
        supplierId: fixture.supplierId,
        receivedDate: "2026-10-30",
        cargoGateName: "Cargo Gate 2",
        cargoArrivalDate: "2026-10-30",
        transportationMethod: "Cargo Gate Service",
        transportationCost: 1250.5,
        items: [
          { productId: fixture.productIds[0], productUnitId: fixture.unitIds[0], quantity: 10, unitCost: 100, lineNotes: "Fragile stock" },
          { productId: fixture.productIds[1], productUnitId: fixture.unitIds[1], quantity: 5, unitCost: 50 },
        ],
      },
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.json));
    fixture.batchId = created.json.batch.batchId;
    fixture.receiptIds = created.json.receipts.map((line) => line.receiptId);
    assert.equal(created.json.batch.receivingStatus, "Awaiting Collection");

    const stockQuery = "SELECT COALESCE(SUM(quantity), 0) AS quantity FROM inventory WHERE productId IN (?, ?)";
    let [[stock]] = await connection.execute(stockQuery, fixture.productIds);
    assert.equal(Number(stock.quantity), 0, "cargo at the gate must not be warehouse stock");

    const tooEarly = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/allocate`, {
      method: "POST",
      key: `early-${suffix}`,
      body: { productId: fixture.productIds[0], quantity: 1, destinationType: "Warehouse", warehouseId: fixture.warehouseIds[0] },
    });
    assert.equal(tooEarly.response.status, 409);

    const transit = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/status`, { method: "PATCH", body: { status: "In Transit" } });
    assert.equal(transit.response.status, 200, JSON.stringify(transit.json));
    const partialBody = {
      status: "Partially Received",
      shopArrivalDate: "2026-10-30",
      items: [
        { receiptId: fixture.receiptIds[0], receivedQuantity: 4 },
        { receiptId: fixture.receiptIds[1], receivedQuantity: 0 },
      ],
    };
    const partial = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/status`, { method: "PATCH", body: partialBody });
    assert.equal(partial.response.status, 200, JSON.stringify(partial.json));
    const overReceived = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/status`, {
      method: "PATCH",
      body: { ...partialBody, items: [{ receiptId: fixture.receiptIds[0], receivedQuantity: 11 }, { receiptId: fixture.receiptIds[1], receivedQuantity: 0 }] },
    });
    assert.equal(overReceived.response.status, 400);
    [[stock]] = await connection.execute(stockQuery, fixture.productIds);
    assert.equal(Number(stock.quantity), 0, "partial shop receipt must not change stock");

    const completed = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/status`, {
      method: "PATCH",
      body: {
        status: "Received",
        shopArrivalDate: "2026-10-30",
        items: [
          { receiptId: fixture.receiptIds[0], receivedQuantity: 10 },
          { receiptId: fixture.receiptIds[1], receivedQuantity: 5 },
        ],
      },
    });
    assert.equal(completed.response.status, 200, JSON.stringify(completed.json));
    const detail = await request(`/api/goods-receipts/${fixture.receiptIds[0]}`);
    assert.equal(detail.response.status, 200);
    assert.equal(detail.json.batch.statusHistory.length, 3);
    assert.deepEqual(detail.json.batch.statusHistory.map((entry) => entry.toStatus), ["In Transit", "Partially Received", "Received"]);
    [[stock]] = await connection.execute(stockQuery, fixture.productIds);
    assert.equal(Number(stock.quantity), 0, "shop confirmation itself must not add warehouse stock");

    const firstAllocation = {
      productId: fixture.productIds[0], quantity: 4, destinationType: "Warehouse", warehouseId: fixture.warehouseIds[0],
    };
    const first = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/allocate`, {
      method: "POST", key: `alloc-a-${suffix}`, body: firstAllocation,
    });
    assert.equal(first.response.status, 201, JSON.stringify(first.json));
    const replay = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/allocate`, {
      method: "POST", key: `alloc-a-${suffix}`, body: firstAllocation,
    });
    assert.equal(replay.response.status, 201);
    assert.equal(replay.response.headers.get("Idempotency-Replayed"), "true");
    const second = await request(`/api/goods-receipts/${fixture.receiptIds[0]}/allocate`, {
      method: "POST", key: `alloc-b-${suffix}`,
      body: { ...firstAllocation, quantity: 6, warehouseId: fixture.warehouseIds[1] },
    });
    assert.equal(second.response.status, 201, JSON.stringify(second.json));
    const third = await request(`/api/goods-receipts/${fixture.receiptIds[1]}/allocate`, {
      method: "POST", key: `alloc-c-${suffix}`,
      body: { productId: fixture.productIds[1], quantity: 5, destinationType: "Warehouse", warehouseId: fixture.warehouseIds[1] },
    });
    assert.equal(third.response.status, 201, JSON.stringify(third.json));

    [[stock]] = await connection.execute(stockQuery, fixture.productIds);
    assert.equal(Number(stock.quantity), 15);
    const [[movementTotals]] = await connection.execute(
      `SELECT COUNT(*) AS movementCount, COALESCE(SUM(quantityDelta), 0) AS quantity
         FROM inventory_movement
        WHERE productId IN (?, ?) AND createdBy = ? AND reason LIKE 'Allocated from receipt #%'
      `,
      [...fixture.productIds, fixture.userId],
    );
    assert.equal(Number(movementTotals.movementCount), 3);
    assert.equal(Number(movementTotals.quantity), 15);

    const [stockReport, receivingReport] = await Promise.all([
      request("/api/reports/warehouse-stock"),
      request(`/api/reports/goods-receiving?search=${encodeURIComponent(`Cargo IT Product ${suffix}-0`)}`),
    ]);
    assert.equal(stockReport.response.status, 200);
    assert.equal(receivingReport.response.status, 200);
    assert.equal(receivingReport.json.receipts.find((line) => Number(line.receiptId) === Number(fixture.receiptIds[0])).quantity, 10);
    assert.equal(stockReport.json.stock.filter((row) => fixture.productIds.includes(Number(row.productId))).reduce((sum, row) => sum + Number(row.quantity), 0), 15);
  });
}
