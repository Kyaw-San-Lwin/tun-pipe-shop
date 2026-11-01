import "dotenv/config";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mysql from "mysql2/promise";
import { TEST_DB_NAME } from "./scripts/setupTestDb.js";

const TEST_JWT_SECRET = "fulfilment-http-test-secret-that-is-at-least-32-characters";

async function testDatabaseAvailable() {
  try {
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: TEST_DB_NAME,
    });
    const [[identity]] = await connection.query("SELECT DATABASE() AS selectedDatabase");
    if (identity.selectedDatabase !== TEST_DB_NAME) throw new Error("Connected to an unexpected database.");
    await connection.end();
    return true;
  } catch {
    return false;
  }
}

const databaseAvailable = await testDatabaseAvailable();

if (!databaseAvailable) {
  it.skip("fulfilment HTTP integration requires tun_pipe_shop_test", () => {});
} else {
  process.env.DB_NAME = TEST_DB_NAME;
  process.env.JWT_SECRET = TEST_JWT_SECRET;

  const { default: app } = await import("./app.js");
  const { default: applicationPool } = await import("./config/db.js");

  describe("fulfilment HTTP integration (real test database)", () => {
    let pool;
    let server;
    let baseUrl;

    async function resetDatabase() {
      const connection = await pool.getConnection();
      const tables = [
        "sales_return_idempotency", "material_issue_payment_allocation", "material_issue_transaction", "goods_receipt_idempotency", "payment_idempotency", "receipt_allocation", "checkout_idempotency", "payment_allocation", "material_issue_item", "material_issue", "goods_receipt", "goods_receipt_batch",
        "external_procurement", "delivery_idempotency", "delivery_item", "delivery", "sales_return_item", "sales_return", "payment",
        "sale_fulfilment_allocation", "sale_item", "sale", "inventory_movement", "inventory",
        "supplier", "customer", "warehouse", "pricing_rule", "product_unit", "product", "category", "user",
      ];
      try {
        const [[identity]] = await connection.query("SELECT DATABASE() AS selectedDatabase");
        if (identity.selectedDatabase !== TEST_DB_NAME) throw new Error("Refusing test cleanup outside tun_pipe_shop_test.");
        await connection.query("DROP TRIGGER IF EXISTS fail_transfer_destination_update");
        await connection.query("DROP TRIGGER IF EXISTS fail_receipt_allocation_insert");
        await connection.query("DROP TRIGGER IF EXISTS fail_goods_receipt_insert");
        await connection.query("DROP TRIGGER IF EXISTS fail_delivery_item_insert");
        await connection.query("DROP TRIGGER IF EXISTS fail_payment_allocation_insert");
        await connection.query("DROP TRIGGER IF EXISTS fail_material_issue_consume_insert");
        await connection.query("SET FOREIGN_KEY_CHECKS = 0");
        for (const table of tables) await connection.query(`TRUNCATE TABLE \`${table}\``);
        await connection.query("SET FOREIGN_KEY_CHECKS = 1");
      } finally {
        connection.release();
      }
    }

    async function createFixture({ inventoryQuantity = 10, saleQuantity = 10 } = {}) {
      await resetDatabase();
      await pool.execute(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES ('http-owner', 'test-hash', 'Owner', 'Active')",
      );
      await pool.execute("INSERT INTO category (categoryName, status) VALUES ('Pipes', 'Active')");
      await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'Test Pipe', 'Active', 1)");
      await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Piece', 'Count', 'Variable', TRUE, 'Active')");
      await pool.execute("INSERT INTO warehouse (warehouseName, location, warehouseType, status) VALUES ('Main Shop', 'Test location', 'Main Shop', 'Active')");
      await pool.execute("INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy) VALUES (1, 1, 1, ?, 2, 1)", [inventoryQuantity]);
      const [sale] = await pool.execute(
        "INSERT INTO sale (userId, saleType, saleDate, totalAmount, status, fulfilmentStatus) VALUES (1, 'Wholesale', '2026-01-01 00:00:00', 1000, 'Completed', 'Pending')",
      );
      const [saleItem] = await pool.execute(
        "INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, ?, 100, 1000)",
        [sale.insertId, saleQuantity],
      );
      return { saleId: sale.insertId, saleItemId: saleItem.insertId };
    }

    async function createTransactionFixture({ quantities = [3, 8, 0], secondProduct = false } = {}) {
      await resetDatabase();
      await pool.execute(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES ('http-owner', 'test-hash', 'Owner', 'Active')",
      );
      await pool.execute(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES ('http-staff', 'test-hash', 'Staff', 'Active')",
      );
      await pool.execute("INSERT INTO category (categoryName, status) VALUES ('Pipes', 'Active')");
      await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'Test Pipe', 'Active', 1)");
      await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, isPurchaseUnit, status) VALUES (1, 'Piece', 'Count', 'Variable', TRUE, TRUE, 'Active')");
      if (secondProduct) {
        await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'Second Pipe', 'Active', 1)");
        await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, isPurchaseUnit, status) VALUES (2, 'Piece', 'Count', 'Variable', TRUE, TRUE, 'Active')");
      }
      for (let index = 0; index < quantities.length; index += 1) {
        await pool.execute(
          "INSERT INTO warehouse (warehouseName, location, warehouseType, status) VALUES (?, 'Test location', ?, 'Active')",
          [`Warehouse ${index + 1}`, index === 0 ? "Main Shop" : "External Storage"],
        );
        await pool.execute(
          "INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy) VALUES (1, ?, 1, ?, 0, 1)",
          [index + 1, quantities[index]],
        );
      }
      if (secondProduct) {
        await pool.execute(
          "INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy) VALUES (2, 1, 2, 0, 0, 1)",
        );
      }
      await pool.execute("INSERT INTO customer (customerName, customerType, status) VALUES ('Wholesale Customer', 'Wholesale', 'Active')");
      await pool.execute("INSERT INTO customer (customerName, customerType, status) VALUES ('Second Wholesale Customer', 'Wholesale', 'Active')");
      return { warehouseIds: quantities.map((_, index) => index + 1) };
    }

    function ownerToken() {
      return jwt.sign({ userId: 1, username: "http-owner", role: "Owner" }, TEST_JWT_SECRET, { expiresIn: "5m" });
    }

    function staffToken() {
      return jwt.sign({ userId: 2, username: "http-staff", role: "Staff" }, TEST_JWT_SECRET, { expiresIn: "5m" });
    }

    async function postJson(path, token, body, key) {
      return fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify(body),
      });
    }

    async function requestJson(path, token, method, body) {
      return fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    }

    const receiptMetadata = {
      cargoGateName: "Main Shop Gate",
      cargoArrivalDate: "2026-10-30",
      transportationMethod: "Shop Own Vehicle",
    };
    const receiptPayload = {
      ...receiptMetadata,
      supplierId: 1, productId: 1, productUnitId: 1, quantity: 5, unitCost: 10,
    };

    async function createReceipt(payload = receiptPayload, key = "goods-receipt-create-01") {
      return postJson("/api/goods-receipts", ownerToken(), payload, key);
    }

    it("creates and reads one atomic multi-product receiving batch with calculated totals", async () => {
      await createTransactionFixture({ quantities: [10], secondProduct: true });
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const payload = {
        ...receiptMetadata,
        supplierId: 1,
        receivedDate: "2026-10-30",
        notes: "Morning delivery",
        items: [
          { productId: 1, productUnitId: 1, quantity: 4, unitCost: 2.25 },
          { productId: 2, productUnitId: 2, quantity: 3, unitCost: 10 },
        ],
      };
      const response = await createReceipt(payload, "goods-receipt-multi-01");
      assert.equal(response.status, 201);
      const body = await response.json();
      assert.equal(body.receipts.length, 2);
      assert.equal(body.batch.totalProducts, 2);
      assert.equal(Number(body.batch.grandTotal), 39);
      assert.equal(body.batch.notes, "Morning delivery");
      assert.equal(body.batch.receiptReference, `GR-${String(body.batch.batchId).padStart(6, "0")}`);
      const replay = await createReceipt(payload, "goods-receipt-multi-01");
      assert.equal(replay.status, 201);
      assert.equal(replay.headers.get("Idempotency-Replayed"), "true");
      assert.deepEqual(await replay.json(), body);

      const [[stored]] = await pool.execute(
        `SELECT COUNT(*) AS lineCount, COUNT(DISTINCT batchId) AS batchCount,
                SUM(expectedQuantity * unitCost) AS total
           FROM goods_receipt WHERE batchId = ?`,
        [body.batch.batchId],
      );
      assert.deepEqual([Number(stored.lineCount), Number(stored.batchCount), Number(stored.total)], [2, 1, 39]);
      const [[inventory]] = await pool.execute("SELECT SUM(quantity) AS quantity FROM inventory WHERE warehouseId = 1");
      assert.equal(Number(inventory.quantity), 10, "receiving remains pending until allocation");

      const list = await fetch(`${baseUrl}/api/goods-receipts`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const listBody = await list.json();
      assert.equal(listBody.batches.length, 1);
      assert.equal(listBody.batches[0].lines.length, 2);
      assert.equal(Number(listBody.batches[0].grandTotal), 39);
      const detail = await fetch(`${baseUrl}/api/goods-receipts/${body.receipt.receiptId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const detailBody = await detail.json();
      assert.equal(detail.status, 200);
      assert.equal(detailBody.lines.length, 2);
      assert.equal(Number(detailBody.batch.grandTotal), 39);
      const report = await fetch(`${baseUrl}/api/reports/goods-receiving`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const reportBody = await report.json();
      const reportLines = reportBody.receipts.filter((line) => Number(line.receiptGroupId) === Number(body.batch.batchId));
      assert.equal(report.status, 200);
      assert.equal(reportLines.length, 2);
      assert.deepEqual(reportLines.map((line) => Number(line.lineSubtotal)).sort((left, right) => left - right), [0, 0]);
      assert.ok(reportLines.every((line) => line.receiptReference === body.batch.receiptReference));

      const inTransit = await fetch(`${baseUrl}/api/goods-receipts/${body.receipts[0].receiptId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}` },
        body: JSON.stringify({ status: "In Transit" }),
      });
      assert.equal(inTransit.status, 200);
      const confirmed = await fetch(`${baseUrl}/api/goods-receipts/${body.receipts[0].receiptId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}` },
        body: JSON.stringify({
          status: "Received",
          shopArrivalDate: "2026-10-30",
          items: body.receipts.map((receipt) => ({ receiptId: receipt.receiptId, receivedQuantity: receipt.expectedQuantity })),
        }),
      });
      assert.equal(confirmed.status, 200);

      const firstAllocation = await postJson(`/api/goods-receipts/${body.receipts[0].receiptId}/allocate`, ownerToken(), {
        productId: 1, quantity: 4, destinationType: "Warehouse", warehouseId: 1,
      }, "goods-receipt-multi-alloc-01");
      const secondAllocation = await postJson(`/api/goods-receipts/${body.receipts[1].receiptId}/allocate`, ownerToken(), {
        productId: 2, quantity: 3, destinationType: "Warehouse", warehouseId: 1,
      }, "goods-receipt-multi-alloc-02");
      assert.equal(firstAllocation.status, 201);
      assert.equal(secondAllocation.status, 201);
      const [[stock]] = await pool.execute(
        "SELECT (SELECT quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 1) AS firstProduct, (SELECT quantity FROM inventory WHERE productId = 2 AND productUnitId = 2 AND warehouseId = 1) AS secondProduct",
      );
      assert.deepEqual([Number(stock.firstProduct), Number(stock.secondProduct)], [14, 3]);
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement WHERE reason LIKE 'Allocated from receipt #%'");
      assert.equal(Number(movementCount.count), 2);
    });

    it("merges repeated equal-cost product units and preserves separate cost lots", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const response = await createReceipt({
        ...receiptMetadata,
        supplierId: 1,
        items: [
          { productId: 1, productUnitId: 1, quantity: 1, unitCost: 10 },
          { productId: 1, productUnitId: 1, quantity: 2, unitCost: 10 },
          { productId: 1, productUnitId: 1, quantity: 1, unitCost: 11 },
        ],
      }, "goods-receipt-repeat-01");
      assert.equal(response.status, 201);
      const { batch } = await response.json();
      assert.equal(batch.totalProducts, 2);
      const [lines] = await pool.execute("SELECT expectedQuantity AS quantity, unitCost FROM goods_receipt WHERE batchId = ? ORDER BY unitCost", [batch.batchId]);
      assert.deepEqual(lines.map((line) => [Number(line.quantity), Number(line.unitCost)]), [[3, 10], [1, 11]]);
    });

    it("rolls back the entire batch and idempotency record when one line insert fails", async () => {
      await createTransactionFixture({ secondProduct: true });
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      await pool.query(`CREATE TRIGGER fail_second_goods_receipt_line BEFORE INSERT ON goods_receipt FOR EACH ROW
        BEGIN IF NEW.productId = 2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced second line failure'; END IF; END`);
      let response;
      try {
        response = await createReceipt({
          ...receiptMetadata,
          supplierId: 1,
          items: [
            { productId: 1, productUnitId: 1, quantity: 2, unitCost: 10 },
            { productId: 2, productUnitId: 2, quantity: 1, unitCost: 5 },
          ],
        }, "goods-receipt-fail-second-01");
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_second_goods_receipt_line");
      }
      assert.equal(response.status, 500);
      const [[state]] = await pool.execute(
        "SELECT (SELECT COUNT(*) FROM goods_receipt) AS receipts, (SELECT COUNT(*) FROM goods_receipt_batch) AS batches, (SELECT COUNT(*) FROM goods_receipt_idempotency) AS requests",
      );
      assert.deepEqual([Number(state.receipts), Number(state.batches), Number(state.requests)], [0, 0, 0]);
    });

    it("rejects fractional quantities, invalid purchase units, invalid dates, and client-set receipt status", async () => {
      await createTransactionFixture({ secondProduct: true });
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const invalidPayloads = [
        { ...receiptPayload, quantity: 1.5 },
        { ...receiptPayload, productUnitId: 2 },
        { ...receiptPayload, receivedDate: "2026-02-30" },
        { ...receiptPayload, status: "Allocated" },
        { ...receiptPayload, unitCost: 1.001 },
      ];
      for (const [index, payload] of invalidPayloads.entries()) {
        const response = await createReceipt(payload, `goods-receipt-invalid-${index}`);
        assert.equal(response.status, 400);
      }
      const [[state]] = await pool.execute("SELECT COUNT(*) AS count FROM goods_receipt_batch");
      assert.equal(Number(state.count), 0);
    });

    it("creates goods receipt once and replays the original response after a lost client response", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const first = await createReceipt();
      const original = await first.json();
      assert.strictEqual(first.status, 201);
      const replay = await createReceipt();
      assert.strictEqual(replay.status, 201);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      assert.deepStrictEqual(await replay.json(), original);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM goods_receipt) AS receipts, (SELECT COUNT(*) FROM goods_receipt_idempotency) AS requests");
      assert.deepStrictEqual([Number(state.receipts), Number(state.requests)], [1, 1]);
    });

    it("rejects a goods receipt idempotency key reused with a changed payload", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      assert.strictEqual((await createReceipt()).status, 201);
      const conflict = await createReceipt({ ...receiptPayload, quantity: 6 });
      assert.strictEqual(conflict.status, 409);
      assert.match((await conflict.json()).message, /different goods receipt request/i);
      const [[count]] = await pool.execute("SELECT COUNT(*) AS count FROM goods_receipt");
      assert.strictEqual(Number(count.count), 1);
    });

    it("serializes concurrent goods receipt requests with the same key", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const responses = await Promise.all([createReceipt(), createReceipt()]);
      assert.deepStrictEqual(responses.map((response) => response.status), [201, 201]);
      const bodies = await Promise.all(responses.map((response) => response.json()));
      assert.strictEqual(bodies[0].receipt.receiptId, bodies[1].receipt.receiptId);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM goods_receipt) AS receipts, (SELECT COUNT(*) FROM goods_receipt_idempotency) AS requests");
      assert.deepStrictEqual([Number(state.receipts), Number(state.requests)], [1, 1]);
    });

    it("rolls back the idempotency claim on receipt insert failure and allows retry with the same key", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      await pool.query(`CREATE TRIGGER fail_goods_receipt_insert
        BEFORE INSERT ON goods_receipt FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated receipt insert failure'`);
      let failed;
      try {
        failed = await createReceipt();
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_goods_receipt_insert");
      }
      assert.strictEqual(failed.status, 500);
      const [[rolledBack]] = await pool.execute("SELECT (SELECT COUNT(*) FROM goods_receipt) AS receipts, (SELECT COUNT(*) FROM goods_receipt_idempotency) AS requests");
      assert.deepStrictEqual([Number(rolledBack.receipts), Number(rolledBack.requests)], [0, 0]);
      const retry = await createReceipt();
      assert.strictEqual(retry.status, 201);
    });

    it("allows allocation after idempotent goods receipt creation and keeps legacy receipts readable", async () => {
      await createTransactionFixture({ quantities: [0] });
      await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const legacy = await pool.execute("INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy) VALUES (1, 1, 1, 2, 10, '2026-10-01 10:00:00', 'Received', 1)");
      const response = await createReceipt({ ...receiptPayload, quantity: 5 }, "goods-receipt-create-02");
      assert.strictEqual(response.status, 201);
      const created = (await response.json()).receipt;
        const inTransit = await fetch(`${baseUrl}/api/goods-receipts/${created.receiptId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}` },
          body: JSON.stringify({ status: "In Transit" }),
        });
        assert.strictEqual(inTransit.status, 200);
        const confirmed = await fetch(`${baseUrl}/api/goods-receipts/${created.receiptId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}` },
          body: JSON.stringify({
            status: "Received",
            shopArrivalDate: "2026-10-30",
            items: [{ receiptId: created.receiptId, receivedQuantity: 5 }],
          }),
        });
        assert.strictEqual(confirmed.status, 200);
      const allocation = await postJson(`/api/goods-receipts/${created.receiptId}/allocate`, ownerToken(), {
        productId: 1, quantity: 2, destinationType: "Warehouse", warehouseId: 1,
      }, "receipt-after-create-01");
      assert.strictEqual(allocation.status, 201);
      const readLegacy = await fetch(`${baseUrl}/api/goods-receipts/${legacy[0].insertId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      assert.strictEqual(readLegacy.status, 200);
      const [[legacyKey]] = await pool.execute("SELECT COUNT(*) AS count FROM goods_receipt_idempotency WHERE receiptId = ?", [legacy[0].insertId]);
      assert.strictEqual(Number(legacyKey.count), 0);
    });

    async function createDeliveryOrder({ mixedUnits = false, pieceQuantity = 5, boxQuantity = 2 } = {}) {
      await createTransactionFixture({ quantities: [0] });
      let boxUnitId = null;
      if (mixedUnits) {
        const [box] = await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Box', 'Pack', 'Variable', TRUE, 'Active')");
        boxUnitId = box.insertId;
      }
      const [sale] = await pool.execute(
        "INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, status) VALUES (1, 1, 'Wholesale', '2026-10-03 10:00:00', 100, 'Completed')",
      );
      const [piece] = await pool.execute(
        "INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, ?, 10, 50)",
        [sale.insertId, pieceQuantity],
      );
      let boxSaleItemId = null;
      if (mixedUnits) {
        const [box] = await pool.execute(
          "INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, ?, ?, 25, 50)",
          [sale.insertId, boxUnitId, boxQuantity],
        );
        boxSaleItemId = box.insertId;
      }
      return { saleId: sale.insertId, pieceSaleItemId: piece.insertId, boxSaleItemId };
    }

    function deliveryPayload(order, items, extra = {}) {
      return {
        saleId: order.saleId,
        deliveryAddress: "Test delivery address",
        items,
        ...extra,
      };
    }

    it("stores mixed-unit delivery quantities against their sale lines with ordered snapshots", async () => {
      const order = await createDeliveryOrder({ mixedUnits: true });
      const response = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [
        { saleItemId: order.pieceSaleItemId, quantity: 1.5 },
        { saleItemId: order.boxSaleItemId, quantity: 0.5 },
      ], { status: "Delivered", deliverBy: "2026-10-03T12:30" }), "delivery-mixed-unit-01");
      assert.strictEqual(response.status, 201);
      const body = await response.json();
      assert.deepStrictEqual(body.delivery.lineItems.map((item) => [item.saleItemId, item.unit, Number(item.orderedQuantity), Number(item.quantity)]), [
        [order.pieceSaleItemId, "Piece", 5, 1.5], [order.boxSaleItemId, "Box", 2, 0.5],
      ]);
      assert.strictEqual(Number(body.delivery.deliveredQuantity), 2);
      assert.ok(body.delivery.deliverBy);
    });

    it("supports partial multi-shipment delivery and calculates line remaining quantities", async () => {
      const order = await createDeliveryOrder({ mixedUnits: true });
      const first = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [
        { saleItemId: order.pieceSaleItemId, quantity: 2 },
        { saleItemId: order.boxSaleItemId, quantity: 1 },
      ]), "delivery-partial-ship-01");
      assert.strictEqual(first.status, 201);
      const second = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [
        { saleItemId: order.pieceSaleItemId, quantity: 3 },
        { saleItemId: order.boxSaleItemId, quantity: 1 },
      ], { status: "Delivered" }), "delivery-partial-ship-02");
      assert.strictEqual(second.status, 201);
      const tooMany = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [
        { saleItemId: order.pieceSaleItemId, quantity: 0.001 },
      ]), "delivery-partial-ship-03");
      assert.strictEqual(tooMany.status, 409);
      const summary = await (await fetch(`${baseUrl}/api/deliveries/sales/${order.saleId}/lines`, { headers: { Authorization: `Bearer ${ownerToken()}` } })).json();
      assert.deepStrictEqual(summary.lines.map((line) => [line.unit, Number(line.orderedQuantity), Number(line.deliveredQuantity), Number(line.reservedQuantity), Number(line.remainingQuantity)]), [
        ["Piece", 5, 3, 5, 0], ["Box", 2, 1, 2, 0],
      ]);
      assert.strictEqual(summary.deliveryStatus, "Partially Delivered");
    });

    it("prevents concurrent shipments from over-reserving a sale line", async () => {
      const order = await createDeliveryOrder({ pieceQuantity: 5 });
      const responses = await Promise.all([
        postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 4 }]), "delivery-race-0001"),
        postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 4 }]), "delivery-race-0002"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status).sort(), [201, 409]);
      const [[state]] = await pool.execute("SELECT COUNT(DISTINCT d.deliveryId) AS deliveries, SUM(di.quantity) AS reserved FROM delivery_item di JOIN delivery d ON d.deliveryId = di.deliveryId WHERE di.saleId = ?", [order.saleId]);
      assert.deepStrictEqual([Number(state.deliveries), Number(state.reserved)], [1, 4]);
    });

    it("replays duplicate delivery requests and rejects changed payloads under the same key", async () => {
      const order = await createDeliveryOrder();
      const payload = deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 2 }]);
      const responses = await Promise.all([
        postJson("/api/deliveries", ownerToken(), payload, "delivery-replay-0001"),
        postJson("/api/deliveries", ownerToken(), payload, "delivery-replay-0001"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status), [201, 201]);
      const bodies = await Promise.all(responses.map((response) => response.json()));
      assert.strictEqual(bodies[0].delivery.deliveryId, bodies[1].delivery.deliveryId);
      assert.ok(responses.some((response) => response.headers.get("Idempotency-Replayed") === "true"));
      const conflict = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 3 }]), "delivery-replay-0001");
      assert.strictEqual(conflict.status, 409);
      const [[counts]] = await pool.execute("SELECT (SELECT COUNT(*) FROM delivery WHERE saleId = ?) AS deliveries, (SELECT COUNT(*) FROM delivery_idempotency WHERE saleId = ?) AS requests", [order.saleId, order.saleId]);
      assert.deepStrictEqual([Number(counts.deliveries), Number(counts.requests)], [1, 1]);
    });

    it("keeps legacy aggregate deliveries unallocated and blocks unsafe line-level delivery", async () => {
      const order = await createDeliveryOrder({ mixedUnits: true });
      const [legacy] = await pool.execute("INSERT INTO delivery (saleId, deliveryDate, deliveryAddress, deliveredQuantity, status) VALUES (?, '2025-02-02 10:00:00', 'Old address', 3, 'Delivered')", [order.saleId]);
      const summary = await (await fetch(`${baseUrl}/api/deliveries/sales/${order.saleId}/lines`, { headers: { Authorization: `Bearer ${ownerToken()}` } })).json();
      assert.strictEqual(summary.legacyUnallocatedQuantity, 3);
      assert.strictEqual(summary.legacyDeliveryCount, 1);
      const read = await fetch(`${baseUrl}/api/deliveries/${legacy.insertId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const legacyView = (await read.json()).delivery;
      assert.strictEqual(legacyView.legacyUnallocated, true);
      assert.deepStrictEqual(legacyView.lineItems, []);
      const blocked = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 1 }]), "delivery-legacy-block-01");
      assert.strictEqual(blocked.status, 409);
      const [[preserved]] = await pool.execute("SELECT deliveredQuantity, status FROM delivery WHERE deliveryId = ?", [legacy.insertId]);
      assert.deepStrictEqual([Number(preserved.deliveredQuantity), preserved.status], [3, "Delivered"]);
      const [[lineCount]] = await pool.execute("SELECT COUNT(*) AS count FROM delivery_item WHERE saleId = ?", [order.saleId]);
      assert.strictEqual(Number(lineCount.count), 0);
    });

    it("rolls back delivery header, lines, and idempotency claim on a line insert failure", async () => {
      const order = await createDeliveryOrder();
      await pool.query(`CREATE TRIGGER fail_delivery_item_insert
        BEFORE INSERT ON delivery_item FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated delivery item failure'`);
      let failed;
      try {
        failed = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 2 }]), "delivery-rollback-01");
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_delivery_item_insert");
      }
      assert.strictEqual(failed.status, 500);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM delivery WHERE saleId = ?) AS deliveries, (SELECT COUNT(*) FROM delivery_item WHERE saleId = ?) AS items, (SELECT COUNT(*) FROM delivery_idempotency WHERE saleId = ?) AS requests", [order.saleId, order.saleId, order.saleId]);
      assert.deepStrictEqual([Number(state.deliveries), Number(state.items), Number(state.requests)], [0, 0, 0]);
      const retry = await postJson("/api/deliveries", ownerToken(), deliveryPayload(order, [{ saleItemId: order.pieceSaleItemId, quantity: 2 }]), "delivery-rollback-01");
      assert.strictEqual(retry.status, 201);
    });

    async function postFulfilment(saleId, token, body) {
      return fetch(`${baseUrl}/api/sales/${saleId}/fulfilment/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    }

    async function postSale(token, key, body) {
      return fetch(`${baseUrl}/api/sales`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify(body),
      });
    }

    async function postTransfer(token, body) {
      return fetch(`${baseUrl}/api/inventory/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    }

    async function getProducts(token, query = "") {
      return fetch(`${baseUrl}/api/products${query}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    }

    async function getSalesReport(token, query = "") {
      return fetch(`${baseUrl}/api/reports/sales${query}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    }

    function retailPayload(items, overrides = {}) {
      const discount = Number(overrides.discount || 0);
      const payment = overrides.payment || {
        amount: Number((items.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0) - discount).toFixed(2)),
        paymentMethod: "Cash",
      };
      return { saleType: "Retail", customerId: null, discount: 0, items, ...overrides, payment };
    }

    function item(productId, productUnitId, quantity, unitPrice = 10) {
      return { productId, productUnitId, quantity, unitPrice };
    }

    before(async () => {
      pool = mysql.createPool({
        host: process.env.DB_HOST || "localhost",
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: TEST_DB_NAME,
        timezone: "+00:00",
      });
      const [[applicationDatabase]] = await applicationPool.query("SELECT DATABASE() AS selectedDatabase");
      assert.strictEqual(applicationDatabase.selectedDatabase, TEST_DB_NAME, "HTTP integration services must use the disposable database");
      await new Promise((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) {
        server.closeAllConnections?.();
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      }
      if (pool) await pool.end();
      await applicationPool.end();
    });

    it("requires authorization for product search", async () => {
      const response = await getProducts(null, "?search=Pipe&page=1&pageSize=25");
      assert.strictEqual(response.status, 401);
    });

    it("rejects duplicate product units on create and update", async () => {
      await createTransactionFixture({ quantities: [10] });
      const createResponse = await postJson("/api/products/1/units", ownerToken(), {
        unitName: " Piece ",
        unitType: "Count",
        conversionType: "Variable",
        isSalesUnit: true,
      });
      assert.strictEqual(createResponse.status, 409);
      assert.match((await createResponse.json()).message, /already has a unit/i);

      const [secondUnit] = await pool.execute(
        "INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Box', 'Pack', 'Variable', TRUE, 'Active')",
      );
      const updateResponse = await requestJson(`/api/products/units/${secondUnit.insertId}`, ownerToken(), "PUT", {
        unitName: "Piece",
        unitType: "Count",
        conversionType: "Variable",
        isSalesUnit: true,
      });
      assert.strictEqual(updateResponse.status, 409);
      assert.match((await updateResponse.json()).message, /already has a unit/i);
      const [[storedUnit]] = await pool.execute("SELECT unitName FROM product_unit WHERE productUnitId = ?", [secondUnit.insertId]);
      assert.strictEqual(storedUnit.unitName, "Box");
    });

    it("rejects duplicate pricing rules on create and update", async () => {
      await createTransactionFixture({ quantities: [10] });
      await pool.execute(
        "INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'Fixed', 10, 'Active')",
      );
      const createResponse = await postJson("/api/products/1/pricing", ownerToken(), {
        productUnitId: 1,
        pricingMethod: "Fixed",
        fixedPrice: 12,
      });
      assert.strictEqual(createResponse.status, 409);
      assert.match((await createResponse.json()).message, /pricing rule already exists/i);

      const [secondUnit] = await pool.execute(
        "INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Box', 'Pack', 'Variable', TRUE, 'Active')",
      );
      const [secondRule] = await pool.execute(
        "INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, ?, NULL, 'Fixed', 20, 'Active')",
        [secondUnit.insertId],
      );
      const updateResponse = await requestJson(`/api/pricing-rules/${secondRule.insertId}`, ownerToken(), "PUT", {
        productUnitId: 1,
        pricingMethod: "Fixed",
        fixedPrice: 20,
      });
      assert.strictEqual(updateResponse.status, 409);
      assert.match((await updateResponse.json()).message, /pricing rule already exists/i);
      const [[storedRule]] = await pool.execute("SELECT productUnitId FROM pricing_rule WHERE pricingRuleId = ?", [secondRule.insertId]);
      assert.strictEqual(Number(storedRule.productUnitId), Number(secondUnit.insertId));
    });

    it("rejects manipulated staff prices and caps owner discounts at the merchandise subtotal", async () => {
      await createTransactionFixture({ quantities: [10] });
      await pool.execute("INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'Fixed', 10, 'Active')");
      const payload = { saleType: "Retail", customerId: null, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 1 }], payment: { amount: 2, paymentMethod: "Cash" } };
      const staffResponse = await postSale(staffToken(), "price-staff-0001", payload);
      assert.strictEqual(staffResponse.status, 403);
      const [[staffState]] = await pool.execute("SELECT (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1) AS stock, (SELECT COUNT(*) FROM sale) AS sales");
      assert.strictEqual(Number(staffState.stock), 10);
      assert.strictEqual(Number(staffState.sales), 0);

      const ownerResponse = await postSale(ownerToken(), "price-owner-0001", payload);
      assert.strictEqual(ownerResponse.status, 201);
      const [[itemRow]] = await pool.execute("SELECT unitPrice, subtotal FROM sale_item WHERE saleId = 1");
      assert.strictEqual(Number(itemRow.unitPrice), 1, "Owner manual override is permitted by policy");
      assert.strictEqual(Number(itemRow.subtotal), 2);
      const invalidDiscount = await postSale(ownerToken(), "price-owner-0002", { ...payload, discount: 20.01, items: [{ ...payload.items[0], unitPrice: 10 }] });
      assert.strictEqual(invalidDiscount.status, 400);
      const [[saleCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      assert.strictEqual(Number(saleCount.count), 1);
    });

    it("uses the selected customer's wholesale price and rejects staff price and discount overrides", async () => {
      await createTransactionFixture({ quantities: [10] });
      await pool.execute("INSERT INTO customer (customerName, customerType, status) VALUES ('Other Wholesale Customer', 'Wholesale', 'Active')");
      await pool.execute("INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'WholesaleFixed', 100, 'Active'), (1, 1, 1, 'WholesaleFixed', 80, 'Active'), (1, 1, 2, 'WholesaleFixed', 70, 'Active')");
      const correct = await postSale(staffToken(), "wholesale-price-001", {
        saleType: "Wholesale", customerId: 1, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 80 }],
      });
      assert.strictEqual(correct.status, 201);
      const [[saved]] = await pool.execute("SELECT unitPrice FROM sale_item WHERE saleId = 1");
      assert.strictEqual(Number(saved.unitPrice), 80);
      const generalPrice = await postSale(staffToken(), "wholesale-price-002", {
        saleType: "Wholesale", customerId: 1, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 }],
      });
      assert.strictEqual(generalPrice.status, 403, "customer-specific rule takes precedence over the general price");
      const discount = await postSale(staffToken(), "wholesale-price-003", {
        saleType: "Wholesale", customerId: 1, discount: 1, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 80 }],
      });
      assert.strictEqual(discount.status, 403, "Staff cannot apply a manual discount");
    });

    it("preserves the catalogue's retail fallback to a general wholesale fixed price", async () => {
      await createTransactionFixture({ quantities: [2] });
      await pool.execute("INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'WholesaleFixed', 12, 'Active')");
      const response = await postSale(staffToken(), "retail-price-fallback-1", {
        saleType: "Retail", customerId: null, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 12 }], payment: { amount: 12, paymentMethod: "Cash" },
      });
      assert.strictEqual(response.status, 201);
      const [[saved]] = await pool.execute("SELECT unitPrice FROM sale_item WHERE saleId = 1");
      assert.strictEqual(Number(saved.unitPrice), 12);
    });

    it("validates sales-return ownership, trusted price, cumulative quantity, and rollback", async () => {
      await createTransactionFixture({ quantities: [2], secondProduct: true });
      const [sale] = await pool.execute("INSERT INTO sale (userId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 'Retail', '2026-10-01 10:00:00', 200, 0, 'Completed', 'Fulfilled')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 2, 100, 200)", [sale.insertId]);
      const wrongProduct = await postJson("/api/sales-returns", ownerToken(), { saleId: sale.insertId, items: [{ productId: 2, productUnitId: 2, quantity: 1, unitPrice: 1 }] }, "return-wrong-product-1");
      assert.strictEqual(wrongProduct.status, 400);
      const wrongPrice = await postJson("/api/sales-returns", ownerToken(), { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 1 }] }, "return-wrong-price-1");
      assert.strictEqual(wrongPrice.status, 400);
      const validBody = { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 100 }] };
      const valid = await postJson("/api/sales-returns", ownerToken(), validBody, "return-valid-key-1");
      assert.strictEqual(valid.status, 201);
      const repeated = await postJson("/api/sales-returns", ownerToken(), { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 0.1, unitPrice: 100 }] }, "return-valid-key-2");
      assert.strictEqual(repeated.status, 400);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM sales_return) AS returnsCount, (SELECT COUNT(*) FROM inventory_movement WHERE movementType = 'Return') AS movementCount, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock");
      assert.deepStrictEqual([Number(state.returnsCount), Number(state.movementCount), Number(state.stock)], [1, 1, 4]);
    });

    it("serializes concurrent returns to keep cumulative returned quantity within quantity sold", async () => {
      await createTransactionFixture({ quantities: [0] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 'Retail', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Fulfilled')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 1, 100, 100)", [sale.insertId]);
      const body = { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 }] };
      const responses = await Promise.all([
        postJson("/api/sales-returns", ownerToken(), body, "return-race-key-1"),
        postJson("/api/sales-returns", ownerToken(), body, "return-race-key-2"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status).sort(), [201, 400]);
      const [[state]] = await pool.execute("SELECT SUM(sri.quantity) AS returned, (SELECT COUNT(*) FROM inventory_movement WHERE movementType = 'Return') AS movements FROM sales_return_item sri JOIN sales_return sr ON sr.returnId = sri.returnId WHERE sr.saleId = ?", [sale.insertId]);
      assert.strictEqual(Number(state.returned), 1);
      assert.strictEqual(Number(state.movements), 1);
    });

    it("replays identical sales returns, rejects a changed payload, and permits distinct partial returns", async () => {
      await createTransactionFixture({ quantities: [0] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 'Retail', '2026-10-01 10:00:00', 300, 0, 'Completed', 'Fulfilled')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 3, 100, 300)", [sale.insertId]);
      const firstPart = { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 }] };
      const first = await postJson("/api/sales-returns", ownerToken(), firstPart, "return-part-key-1");
      const replay = await postJson("/api/sales-returns", ownerToken(), firstPart, "return-part-key-1");
      assert.strictEqual(first.status, 201);
      assert.strictEqual(replay.status, 201);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      assert.deepStrictEqual(await replay.json(), await first.json());
      const conflict = await postJson("/api/sales-returns", ownerToken(), { ...firstPart, items: [{ ...firstPart.items[0], quantity: 2 }] }, "return-part-key-1");
      assert.strictEqual(conflict.status, 409);
      const second = await postJson("/api/sales-returns", ownerToken(), firstPart, "return-part-key-2");
      assert.strictEqual(second.status, 201);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM sales_return) AS returnsCount, (SELECT COUNT(*) FROM inventory_movement WHERE movementType = 'Return') AS movementCount, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock");
      assert.deepStrictEqual([Number(state.returnsCount), Number(state.movementCount), Number(state.stock)], [2, 2, 2]);
    });

    it("serializes concurrent identical return keys into one return and one stock restoration", async () => {
      await createTransactionFixture({ quantities: [0] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 'Retail', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Fulfilled')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 1, 100, 100)", [sale.insertId]);
      const body = { saleId: sale.insertId, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 }] };
      const responses = await Promise.all([
        postJson("/api/sales-returns", ownerToken(), body, "return-concurrent-key-1"),
        postJson("/api/sales-returns", ownerToken(), body, "return-concurrent-key-1"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status), [201, 201]);
      assert.strictEqual(responses.filter((response) => response.headers.get("Idempotency-Replayed") === "true").length, 1);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM sales_return) AS returnsCount, (SELECT COUNT(*) FROM inventory_movement WHERE movementType = 'Return') AS movements, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock");
      assert.deepStrictEqual([Number(state.returnsCount), Number(state.movements), Number(state.stock)], [1, 1, 1]);
    });

    it("rolls back all return and inventory writes when a later stock update fails", async () => {
      await createTransactionFixture({ quantities: [5], secondProduct: true });
      const [sale] = await pool.execute("INSERT INTO sale (userId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 'Retail', '2026-10-01 10:00:00', 200, 0, 'Completed', 'Fulfilled')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 1, 100, 100), (?, 2, 2, 1, 100, 100)", [sale.insertId, sale.insertId]);
      const response = await postJson("/api/sales-returns", ownerToken(), {
        saleId: sale.insertId,
        items: [
          { productId: 1, productUnitId: 1, quantity: 1, unitPrice: 100 },
          { productId: 2, productUnitId: 2, quantity: 1, unitPrice: 100, warehouseId: 999 },
        ],
      }, "return-rollback-key-1");
      assert.strictEqual(response.status, 400);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM sales_return) AS returnsCount, (SELECT COUNT(*) FROM sales_return_item) AS itemsCount, (SELECT COUNT(*) FROM inventory_movement WHERE movementType = 'Return') AS movements, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock, (SELECT COUNT(*) FROM sales_return_idempotency) AS idempotencyRecords");
      assert.deepStrictEqual([Number(state.returnsCount), Number(state.itemsCount), Number(state.movements), Number(state.stock), Number(state.idempotencyRecords)], [0, 0, 0, 5, 0]);
    });

    it("prevents voucher over-allocation and replays a duplicate account-payment request", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [sales] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 1, 'Wholesale', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Pending'), (1, 1, 'Wholesale', '2026-10-02 10:00:00', 100, 0, 'Completed', 'Pending')");
      const firstSaleId = sales.insertId;
      const secondSaleId = firstSaleId + 1;
      const over = await postJson("/api/customers/1/payments", ownerToken(), { amount: 50, paymentMethod: "Cash", allocations: [{ saleId: firstSaleId, amount: 50.01 }] }, "account-payment-over-1");
      assert.strictEqual(over.status, 400);
      const payload = { amount: 80, paymentMethod: "Cash", allocations: [{ saleId: firstSaleId, amount: 50 }, { saleId: secondSaleId, amount: 30 }] };
      const [first, replay] = await Promise.all([
        postJson("/api/customers/1/payments", ownerToken(), payload, "account-payment-retry-1"),
        postJson("/api/customers/1/payments", ownerToken(), payload, "account-payment-retry-1"),
      ]);
      assert.strictEqual(first.status, 201);
      assert.strictEqual(replay.status, 201);
      const replayed = first.headers.get("Idempotency-Replayed") === "true" || replay.headers.get("Idempotency-Replayed") === "true";
      assert.strictEqual(replayed, true, "one concurrent retry should replay the committed payment");
      const changed = await postJson("/api/customers/1/payments", ownerToken(), { amount: 40, paymentMethod: "Cash", allocations: [{ saleId: firstSaleId, amount: 40 }] }, "account-payment-retry-1");
      assert.strictEqual(changed.status, 409);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM payment) AS payments, (SELECT COALESCE(SUM(amount),0) FROM payment_allocation) AS allocated");
      assert.deepStrictEqual([Number(state.payments), Number(state.allocated)], [1, 80]);
    });

    it("serializes concurrent account allocations for the same voucher", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 1, 'Wholesale', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Pending')");
      const body = { amount: 70, paymentMethod: "Cash", allocations: [{ saleId: sale.insertId, amount: 70 }] };
      const responses = await Promise.all([
        postJson("/api/customers/1/payments", ownerToken(), body, "account-payment-race-1"),
        postJson("/api/customers/1/payments", ownerToken(), body, "account-payment-race-2"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status).sort(), [201, 400]);
      const [[state]] = await pool.execute("SELECT COUNT(*) AS allocationCount, COALESCE(SUM(amount),0) AS amount FROM payment_allocation WHERE saleId = ?", [sale.insertId]);
      assert.deepStrictEqual([Number(state.allocationCount), Number(state.amount)], [1, 70]);
    });

    it("records partial sale payments against the selected voucher and enforces request idempotency", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 1, 'Wholesale', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Pending')");
      const payload = { customerId: 1, saleId: sale.insertId, amount: 25, paymentMethod: "Cash" };
      const first = await postJson("/api/payments", ownerToken(), payload, "sale-payment-retry-01");
      const replay = await postJson("/api/payments", ownerToken(), payload, "sale-payment-retry-01");
      assert.strictEqual(first.status, 201);
      assert.strictEqual(replay.status, 201);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      const excessive = await postJson("/api/payments", ownerToken(), { ...payload, amount: 76 }, "sale-payment-over-01");
      assert.strictEqual(excessive.status, 400);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM payment) AS payments, (SELECT COALESCE(SUM(amount),0) FROM payment_allocation WHERE saleId = ?) AS allocated", [sale.insertId]);
      assert.deepStrictEqual([Number(state.payments), Number(state.allocated)], [1, 25]);
    });

    it("rolls back a payment, allocation, and idempotency claim when allocation recording fails", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [sale] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, discount, status, fulfilmentStatus) VALUES (1, 1, 'Wholesale', '2026-10-01 10:00:00', 100, 0, 'Completed', 'Pending')");
      await pool.query(`CREATE TRIGGER fail_payment_allocation_insert
        BEFORE INSERT ON payment_allocation FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated payment allocation failure'`);
      let failed;
      try {
        failed = await postJson("/api/payments", ownerToken(), {
          customerId: 1, saleId: sale.insertId, amount: 25, paymentMethod: "Cash",
        }, "payment-rollback-0001");
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_payment_allocation_insert");
      }
      assert.strictEqual(failed.status, 500);
      const [[rolledBack]] = await pool.execute("SELECT (SELECT COUNT(*) FROM payment) AS payments, (SELECT COUNT(*) FROM payment_allocation) AS allocations, (SELECT COUNT(*) FROM payment_idempotency) AS requests");
      assert.deepStrictEqual([Number(rolledBack.payments), Number(rolledBack.allocations), Number(rolledBack.requests)], [0, 0, 0]);

      const retry = await postJson("/api/payments", ownerToken(), {
        customerId: 1, saleId: sale.insertId, amount: 25, paymentMethod: "Cash",
      }, "payment-rollback-0001");
      assert.strictEqual(retry.status, 201, "the rolled-back key can safely be retried");
    });

    it("limits receipt allocations, commits stock with allocation, and replays duplicates", async () => {
      await createTransactionFixture({ quantities: [2] });
      const [supplier] = await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const [receipt] = await pool.execute("INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy) VALUES (?, 1, 1, 5, 10, '2026-10-01 10:00:00', 'Received', 1)", [supplier.insertId]);
      const body = { productId: 1, quantity: 3, destinationType: "Warehouse", warehouseId: 1 };
      const first = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), body, "receipt-allocate-001");
      const replay = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), body, "receipt-allocate-001");
      assert.strictEqual(first.status, 201);
      assert.strictEqual(replay.status, 201);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      const excessive = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), { ...body, quantity: 3 }, "receipt-allocate-002");
      assert.strictEqual(excessive.status, 400);
      const [[state]] = await pool.execute("SELECT (SELECT SUM(quantity) FROM receipt_allocation WHERE receiptId = ?) AS allocated, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock", [receipt.insertId]);
      assert.deepStrictEqual([Number(state.allocated), Number(state.stock)], [3, 5]);
    });

    it("rejects inactive destinations without leaving a transaction open", async () => {
      await createTransactionFixture({ quantities: [0] });
      const [supplier] = await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const [receipt] = await pool.execute(
        "INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy) VALUES (?, 1, 1, 5, 10, '2026-10-01 10:00:00', 'Received', 1)",
        [supplier.insertId],
      );
      const invalid = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), {
        productId: 1, quantity: 1, destinationType: "Warehouse", warehouseId: 999,
      }, "receipt-invalid-destination-01");
      assert.equal(invalid.status, 400);
      const valid = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), {
        productId: 1, quantity: 1, destinationType: "Warehouse", warehouseId: 1,
      }, "receipt-valid-destination-01");
      assert.equal(valid.status, 201);
      const [[state]] = await pool.execute(
        "SELECT (SELECT COUNT(*) FROM receipt_allocation WHERE receiptId = ?) AS allocations, (SELECT quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 1) AS stock",
        [receipt.insertId],
      );
      assert.deepEqual([Number(state.allocations), Number(state.stock)], [1, 1]);
    });

    it("serializes concurrent receipt allocations and rejects allocations on cancelled receipts", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [supplier] = await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const [receipt] = await pool.execute("INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy) VALUES (?, 1, 1, 5, 10, '2026-10-01 10:00:00', 'Received', 1)", [supplier.insertId]);
      const body = { productId: 1, quantity: 3, destinationType: "Warehouse", warehouseId: 1 };
      const responses = await Promise.all([
        postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), body, "receipt-race-0001"),
        postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), body, "receipt-race-0002"),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status).sort(), [201, 400]);
      const [[allocated]] = await pool.execute("SELECT COALESCE(SUM(quantity),0) AS quantity FROM receipt_allocation WHERE receiptId = ?", [receipt.insertId]);
      assert.strictEqual(Number(allocated.quantity), 3);

      await pool.execute("UPDATE goods_receipt SET status = 'Cancelled' WHERE receiptId = ?", [receipt.insertId]);
      const cancelled = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), { ...body, quantity: 1 }, "receipt-cancelled-1");
      assert.strictEqual(cancelled.status, 400);
      const [[stock]] = await pool.execute("SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1");
      assert.strictEqual(Number(stock.quantity), 4);
    });

    it("rolls back receipt stock and movement changes when allocation recording fails", async () => {
      await createTransactionFixture({ quantities: [1] });
      const [supplier] = await pool.execute("INSERT INTO supplier (supplierName, status) VALUES ('Test Supplier', 'Active')");
      const [receipt] = await pool.execute("INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy) VALUES (?, 1, 1, 5, 10, '2026-10-01 10:00:00', 'Received', 1)", [supplier.insertId]);
      await pool.query(`CREATE TRIGGER fail_receipt_allocation_insert
        BEFORE INSERT ON receipt_allocation FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated allocation insert failure'`);
      let response;
      try {
        response = await postJson(`/api/goods-receipts/${receipt.insertId}/allocate`, ownerToken(), {
          productId: 1, quantity: 2, destinationType: "Warehouse", warehouseId: 1,
        }, "receipt-rollback-01");
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_receipt_allocation_insert");
      }
      assert.strictEqual(response.status, 500);
      const [[state]] = await pool.execute("SELECT (SELECT SUM(quantity) FROM receipt_allocation WHERE receiptId = ?) AS allocated, (SELECT COUNT(*) FROM inventory_movement WHERE movementType IN ('Purchase','Transfer In')) AS movements, (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock", [receipt.insertId]);
      assert.deepStrictEqual([Number(state.allocated || 0), Number(state.movements), Number(state.stock)], [0, 0, 1]);
    });

    it("enforces Owner authorization on report, forecast, goods-receipt, and procurement routes", async () => {
      await createTransactionFixture({ quantities: [1] });
      const paths = ["/api/reports/sales", "/api/forecast/products", "/api/goods-receipts", "/api/external-procurements"];
      for (const path of paths) {
        const staff = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${staffToken()}` } });
        assert.strictEqual(staff.status, 403, `${path} rejects Staff`);
        const owner = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
        assert.strictEqual(owner.status, 200, `${path} allows Owner`);
      }
      const deniedReceiptWrite = await postJson("/api/goods-receipts", staffToken(), {
        supplierId: 1, productId: 1, productUnitId: 1, quantity: 1, unitCost: 10,
      });
      const deniedProcurementWrite = await postJson("/api/external-procurements", staffToken(), {});
      const deniedForecastWrite = await postJson("/api/forecast/run", staffToken(), {});
      assert.deepStrictEqual([deniedReceiptWrite.status, deniedProcurementWrite.status, deniedForecastWrite.status], [403, 403, 403]);
      const [[state]] = await pool.execute("SELECT (SELECT COUNT(*) FROM goods_receipt) AS receipts, (SELECT COUNT(*) FROM external_procurement) AS procurements");
      assert.deepStrictEqual([Number(state.receipts), Number(state.procurements)], [0, 0]);
    });

    it("keeps forecast history and model comparisons separated by product unit", async () => {
      await createTransactionFixture();
      await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Box', 'Pack', 'Variable', TRUE, 'Active')");
      const [firstSale] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, status) VALUES (1, 1, 'Wholesale', '2026-01-04 10:00:00', 80, 'Completed')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 2, 10, 20), (?, 1, 2, 6, 10, 60)", [firstSale.insertId, firstSale.insertId]);
      const [secondSale] = await pool.execute("INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, status) VALUES (1, 1, 'Wholesale', '2026-02-04 10:00:00', 30, 'Completed')");
      await pool.execute("INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 3, 10, 30)", [secondSale.insertId]);

      const products = await fetch(`${baseUrl}/api/forecast/products`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const forecastProduct = (await products.json()).products.find((product) => product.productId === 1);
      assert.deepStrictEqual(forecastProduct.units.map((unit) => [unit.unit, Number(unit.totalQuantity)]), [["Piece", 5], ["Box", 6]]);

      const boxHistory = await fetch(`${baseUrl}/api/forecast/products/1?productUnitId=2`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const boxData = await boxHistory.json();
      assert.strictEqual(boxHistory.status, 200);
      assert.strictEqual(boxData.product.unit, "Box");
      assert.deepStrictEqual(boxData.historicalData.map((row) => [row.month, Number(row.quantity), row.unit]), [["2026-01", 6, "Box"]]);
      const missingUnit = await fetch(`${baseUrl}/api/forecast/products/1`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      assert.strictEqual(missingUnit.status, 400);
    });

    it("paginates sales while keeping filtered totals and chart aggregates across the full range", async () => {
      await createTransactionFixture();
      await pool.execute(
        "INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, status) VALUES (1, 1, 'Wholesale', '2026-01-02 10:00:00', 200, 'Completed'), (1, 1, 'Wholesale', '2026-01-02 11:00:00', 300, 'Completed')",
      );
      const query = "?startDate=2026-01-02&endDate=2026-01-02&saleType=Wholesale&search=http&page=1&pageSize=1";
      const firstResponse = await getSalesReport(ownerToken(), query);
      assert.strictEqual(firstResponse.status, 200);
      const first = await firstResponse.json();
      assert.strictEqual(first.sales.length, 1);
      assert.strictEqual(Number(first.sales[0].totalAmount), 300);
      assert.deepStrictEqual(first.summary, { totalCount: 2, totalAmount: 500 });
      assert.deepStrictEqual(first.pagination, { currentPage: 1, pageSize: 1, totalItems: 2, totalPages: 2, maximumPageSize: 100 });
      assert.strictEqual(first.dailyTotals.length, 1);
      assert.strictEqual(Number(first.dailyTotals[0].totalAmount), 500);

      const secondResponse = await getSalesReport(ownerToken(), `${query.replace("page=1", "page=2")}`);
      const second = await secondResponse.json();
      assert.strictEqual(second.sales.length, 1);
      assert.strictEqual(Number(second.sales[0].totalAmount), 200);
      assert.strictEqual(second.summary.totalAmount, 500);
    });

    it("keeps legacy complete sales response and rejects invalid pagination", async () => {
      await createTransactionFixture();
      await pool.execute(
        "INSERT INTO sale (userId, customerId, saleType, saleDate, totalAmount, status) VALUES (1, 1, 'Wholesale', '2026-01-02 10:00:00', 200, 'Completed'), (1, 1, 'Wholesale', '2026-01-02 11:00:00', 300, 'Completed')",
      );
      const legacyResponse = await getSalesReport(ownerToken(), "?saleType=Wholesale");
      const legacy = await legacyResponse.json();
      assert.strictEqual(legacy.sales.length, 2);
      assert.strictEqual(legacy.summary.totalCount, 2);
      assert.strictEqual(Object.hasOwn(legacy, "pagination"), false);

      const invalidResponse = await getSalesReport(ownerToken(), "?page=1&pageSize=101");
      assert.strictEqual(invalidResponse.status, 400);
      assert.match((await invalidResponse.json()).message, /between 1 and 100/);
      assert.strictEqual((await getSalesReport(null)).status, 401);
    });

    it("searches active products on the server and returns paginated catalog details", async () => {
      await createTransactionFixture({ secondProduct: true });
      await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'PVC Pipe 2 inch', 'Active', 1)");
      await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'Inactive Pipe', 'Inactive', 1)");

      const response = await getProducts(ownerToken(), "?status=Active&search=Pipe&page=1&pageSize=1&includeDetails=true");
      assert.strictEqual(response.status, 200);
      const data = await response.json();
      assert.strictEqual(data.pagination.totalItems, 3);
      assert.strictEqual(data.pagination.currentPage, 1);
      assert.strictEqual(data.pagination.pageSize, 1);
      assert.strictEqual(data.pagination.maximumPageSize, 100);
      assert.strictEqual(data.products.length, 1);
      assert.strictEqual(data.products[0].productName, "PVC Pipe 2 inch");
      assert.deepStrictEqual(data.unitsByProduct[data.products[0].productId], []);
      assert.deepStrictEqual(data.pricingByProduct[data.products[0].productId], []);
      assert.deepStrictEqual(data.availabilityByProduct[data.products[0].productId].warehouses, []);

      await pool.execute("INSERT INTO customer (customerName, customerType, status) VALUES ('Second Wholesale Customer', 'Wholesale', 'Active')");
      await pool.execute(
        "INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'WholesaleFixed', 100, 'Active'), (1, 1, 1, 'WholesaleFixed', 80, 'Active'), (1, 1, 2, 'WholesaleFixed', 70, 'Active')",
      );
      const detailResponse = await getProducts(ownerToken(), "?status=Active&search=Test%20Pipe&page=1&pageSize=25&includeDetails=true");
      const detailData = await detailResponse.json();
      const productId = detailData.products[0].productId;
      assert.strictEqual(detailData.products.length, 1);
      assert.strictEqual(detailData.unitsByProduct[productId][0].unitName, "Piece");
      assert.strictEqual(detailData.availabilityByProduct[productId].warehouses.length, 3);
      assert.deepStrictEqual(
        detailData.pricingByProduct[productId].map((rule) => String(rule.customerId)).sort(),
        ["1", "2", "null"],
      );
      assert.strictEqual(
        detailData.availabilityByProduct[productId].warehouses.reduce((sum, row) => sum + Number(row.quantity), 0),
        11,
      );

      const emptySearchFirstPage = await getProducts(ownerToken(), "?status=Active&search=&page=1&pageSize=2");
      const emptySearchFirstData = await emptySearchFirstPage.json();
      assert.deepStrictEqual(emptySearchFirstData.products.map((product) => product.productName), ["PVC Pipe 2 inch", "Second Pipe"]);
      assert.strictEqual(emptySearchFirstData.pagination.totalItems, 3);
      const emptySearchLastPage = await getProducts(ownerToken(), "?status=Active&search=&page=2&pageSize=2");
      const emptySearchLastData = await emptySearchLastPage.json();
      assert.deepStrictEqual(emptySearchLastData.products.map((product) => product.productName), ["Test Pipe"]);
    });

    it("rejects a product page size above the documented maximum", async () => {
      const response = await getProducts(ownerToken(), "?page=1&pageSize=101");
      assert.strictEqual(response.status, 400);
      assert.match((await response.json()).message, /between 1 and 100/);
    });

    it("returns empty search results and metadata for an out-of-range page", async () => {
      await createTransactionFixture();
      const emptyResponse = await getProducts(ownerToken(), "?search=not-a-real-product&page=1&pageSize=25");
      const emptyData = await emptyResponse.json();
      assert.strictEqual(emptyResponse.status, 200);
      assert.deepStrictEqual(emptyData.products, []);
      assert.strictEqual(emptyData.pagination.totalItems, 0);
      assert.strictEqual(emptyData.pagination.totalPages, 0);

      const outOfRangeResponse = await getProducts(ownerToken(), "?search=Pipe&page=3&pageSize=1");
      const outOfRangeData = await outOfRangeResponse.json();
      assert.strictEqual(outOfRangeResponse.status, 200);
      assert.deepStrictEqual(outOfRangeData.products, []);
      assert.strictEqual(outOfRangeData.pagination.currentPage, 3);
      assert.strictEqual(outOfRangeData.pagination.totalPages, 1);
    });

    async function createMaterialIssueFixture() {
      await createTransactionFixture({ quantities: [5, 10, 0] });
      await pool.execute(
        "INSERT INTO pricing_rule (productId, productUnitId, pricingMethod, fixedPrice, status) VALUES (1, 1, 'WholesaleFixed', 10, 'Active')",
      );
    }

    it("allows Owners to reset another user's password and rejects Staff, self, and invalid resets", async () => {
      await createTransactionFixture();
      const shortPassword = await requestJson("/api/users/2/password", ownerToken(), "PATCH", { password: "short" });
      assert.strictEqual(shortPassword.status, 400);
      const selfReset = await requestJson("/api/users/1/password", ownerToken(), "PATCH", { password: "new-owner-password" });
      assert.strictEqual(selfReset.status, 409);
      const staffReset = await requestJson("/api/users/2/password", staffToken(), "PATCH", { password: "new-staff-password" });
      assert.strictEqual(staffReset.status, 403);
      const missingUser = await requestJson("/api/users/999/password", ownerToken(), "PATCH", { password: "new-staff-password" });
      assert.strictEqual(missingUser.status, 404);

      const reset = await requestJson("/api/users/2/password", ownerToken(), "PATCH", { password: "new-staff-password" });
      assert.strictEqual(reset.status, 200);
      const resetBody = await reset.json();
      assert.equal(Object.hasOwn(resetBody, "passwordHash"), false);
      const [[user]] = await pool.execute("SELECT passwordHash FROM `user` WHERE userId = 2");
      assert.strictEqual(await bcrypt.compare("new-staff-password", user.passwordHash), true);
      const login = await postJson("/api/auth/login", null, { username: "http-staff", password: "new-staff-password" });
      assert.strictEqual(login.status, 200);
      assert.strictEqual((await login.json()).user.userId, 2);
    });

    async function createMaterialIssue() {
      return postJson("/api/material-issues", ownerToken(), {
        customerId: 1,
        items: [{ productId: 1, productUnitId: 1, warehouseId: 1, issuedQuantity: 3, unitPrice: 10 }],
      }, "material-create-001");
    }

    it("records warehouse-specific material issue, collection, return, and partial payment balances atomically", async () => {
      await createMaterialIssueFixture();
      const unauthorized = await fetch(`${baseUrl}/api/material-issues`);
      assert.strictEqual(unauthorized.status, 401);
      const invalidLine = await postJson("/api/material-issues", ownerToken(), {
        customerId: 1, items: [{ productId: 1, productUnitId: 1, issuedQuantity: 3 }],
      }, "material-invalid-01");
      assert.strictEqual(invalidLine.status, 400);
      const created = await createMaterialIssue();
      assert.strictEqual(created.status, 201);
      const issue = (await created.json()).issue;
      const createReplay = await createMaterialIssue();
      assert.strictEqual(createReplay.status, 201);
      assert.strictEqual(createReplay.headers.get("Idempotency-Replayed"), "true");
      const [[issueCount]] = await pool.execute("SELECT COUNT(*) AS count FROM material_issue");
      assert.strictEqual(Number(issueCount.count), 1);
      assert.strictEqual(issue.status, "Pending");
      assert.strictEqual(Number(issue.items[0].unitPrice), 10);
      assert.strictEqual(Number(issue.items[0].warehouseId), 1);

      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-confirm-001" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      const repeatConfirm = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-confirm-001" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(repeatConfirm.status, 200);
      assert.strictEqual(repeatConfirm.headers.get("Idempotency-Replayed"), "true");

      const collectBody = { quantity: 2, warehouseId: 2 };
      const collectPath = `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/collections`;
      const collectionReplies = await Promise.all([
        postJson(collectPath, ownerToken(), collectBody, "material-collect-01"),
        postJson(collectPath, ownerToken(), collectBody, "material-collect-01"),
      ]);
      assert.deepStrictEqual(collectionReplies.map((response) => response.status), [200, 200]);
      const conflictingCollection = await postJson(collectPath, ownerToken(), { ...collectBody, quantity: 1 }, "material-collect-01");
      assert.strictEqual(conflictingCollection.status, 409);

      const returnPath = `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`;
      const returned = await postJson(returnPath, ownerToken(), { quantity: 1, warehouseId: 3 }, "material-return-01");
      assert.strictEqual(returned.status, 200);
      const payment = await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 15, paymentMethod: "Cash" }, "material-payment-01");
      assert.strictEqual(payment.status, 201);
      const paymentReplay = await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 15, paymentMethod: "Cash" }, "material-payment-01");
      assert.strictEqual(paymentReplay.status, 201);
      assert.strictEqual(paymentReplay.headers.get("Idempotency-Replayed"), "true");

      const overReturn = await postJson(returnPath, ownerToken(), { quantity: 20, warehouseId: 3 }, "material-return-over-1");
      assert.strictEqual(overReturn.status, 400);
      const details = await (await fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } })).json();
      assert.strictEqual(Number(details.issue.outstandingQuantity), 4);
      assert.strictEqual(Number(details.issue.balance), 25);
      assert.strictEqual(details.issue.status, "Partially Returned");

      const [inventory] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 ORDER BY warehouseId");
      assert.deepStrictEqual(inventory.map((row) => Number(row.quantity)), [2, 8, 1]);
      const [movements] = await pool.execute("SELECT warehouseId, movementType, quantityDelta FROM inventory_movement ORDER BY movementId");
      assert.deepStrictEqual(movements.map((row) => [Number(row.warehouseId), row.movementType, Number(row.quantityDelta)]), [
        [1, "Adjustment", -3], [2, "Adjustment", -2], [3, "Return", 1],
      ]);
    });

    it("allows Staff to use the material issue lifecycle while preventing customer changes", async () => {
      await createMaterialIssueFixture();
      const list = await fetch(`${baseUrl}/api/material-issues`, { headers: { Authorization: `Bearer ${staffToken()}` } });
      assert.strictEqual(list.status, 200);
      const preview = await fetch(`${baseUrl}/api/material-issues/price-preview?productId=1&productUnitId=1&customerId=1`, {
        headers: { Authorization: `Bearer ${ownerToken()}` },
      });
      assert.strictEqual(preview.status, 200);

      const createdResponse = await postJson("/api/material-issues", staffToken(), {
        customerId: 1,
        items: [{ productId: 1, productUnitId: 1, warehouseId: 1, issuedQuantity: 3, unitPrice: 10 }],
      }, "material-staff-create-01");
      assert.strictEqual(createdResponse.status, 201);
      const issue = (await createdResponse.json()).issue;

      for (const token of [staffToken(), ownerToken()]) {
        const changed = await requestJson(`/api/material-issues/${issue.issueId}`, token, "PUT", { customerId: 2 });
        assert.strictEqual(changed.status, 409);
      }
      const [[association]] = await pool.execute("SELECT customerId FROM material_issue WHERE issueId = ?", [issue.issueId]);
      assert.strictEqual(Number(association.customerId), 1);

      const details = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, { headers: { Authorization: `Bearer ${staffToken()}` } });
      assert.strictEqual(details.status, 200);
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${staffToken()}`, "Idempotency-Key": "material-staff-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      const collectPath = `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/collections`;
      assert.strictEqual((await postJson(collectPath, staffToken(), { quantity: 1, warehouseId: 2 }, "material-staff-collect-01")).status, 200);
      const returnPath = `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`;
      assert.strictEqual((await postJson(returnPath, staffToken(), { quantity: 1, warehouseId: 3 }, "material-staff-return-01")).status, 200);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/payments`, staffToken(),
        { amount: 10, paymentMethod: "Cash" }, "material-staff-payment-01")).status, 201);

      const pending = await postJson("/api/material-issues", staffToken(), {
        customerId: 1,
        items: [{ productId: 1, productUnitId: 1, warehouseId: 1, issuedQuantity: 1, unitPrice: 10 }],
      }, "material-staff-cancel-create-01");
      const pendingIssue = (await pending.json()).issue;
      const cancelled = await fetch(`${baseUrl}/api/material-issues/${pendingIssue.issueId}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${staffToken()}`, "Idempotency-Key": "material-staff-cancel-01" },
      });
      assert.strictEqual(cancelled.status, 200);
    });

    it("rejects additional collections that exceed warehouse stock without partial stock changes", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-collection-stock-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);

      const collectPath = `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/collections`;
      const response = await postJson(collectPath, ownerToken(), { quantity: 11, warehouseId: 2 }, "material-collection-stock-short-01");
      assert.strictEqual(response.status, 400);
      const body = await response.json();
      assert.strictEqual(body.code, "INSUFFICIENT_STOCK");
      const [[state]] = await pool.execute(
        `SELECT (SELECT quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 2) AS warehouseQuantity,
                (SELECT COUNT(*) FROM material_issue_transaction WHERE itemId = ?) AS transactions`,
        [issue.items[0].itemId],
      );
      assert.deepStrictEqual([Number(state.warehouseQuantity), Number(state.transactions)], [10, 1]);
    });

    it("completes collected and partially returned materials as consumed without changing stock or finance", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-consume-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      const itemId = issue.items[0].itemId;
      const collectPath = `/api/material-issues/${issue.issueId}/items/${itemId}/collections`;
      assert.strictEqual((await postJson(collectPath, ownerToken(), { quantity: 2, warehouseId: 2 }, "material-consume-collect-01")).status, 200);
      const returnPath = `/api/material-issues/${issue.issueId}/items/${itemId}/returns`;
      assert.strictEqual((await postJson(returnPath, ownerToken(), { quantity: 1, warehouseId: 3 }, "material-consume-return-01")).status, 200);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 10, paymentMethod: "Cash" }, "material-consume-payment-01")).status, 201);

      const [inventoryBefore] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 ORDER BY warehouseId");
      const [[movementCountBefore]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      const completedResponse = await postJson(`/api/material-issues/${issue.issueId}/complete`, staffToken(), {}, "material-consume-complete-01");
      assert.strictEqual(completedResponse.status, 200);
      const { issue: completed, consumedQuantity } = await completedResponse.json();
      assert.strictEqual(completed.status, "Completed");
      assert.strictEqual(completed.completionAvailable, true);
      assert.strictEqual(Number(consumedQuantity), 4);
      assert.ok(completed.completedAt);
      assert.strictEqual(Number(completed.completedBy), 2);
      assert.strictEqual(completed.completedByName, "http-staff");
      assert.strictEqual(Number(completed.outstandingQuantity), 0);
      assert.strictEqual(Number(completed.balance), 30);
      assert.strictEqual(Number(completed.paidAmount), 10);
      assert.strictEqual(Number(completed.outstandingAmount), 30);
      assert.deepStrictEqual([
        Number(completed.items[0].issuedQuantity),
        Number(completed.items[0].returnedQuantity),
        Number(completed.items[0].consumedQuantity),
        Number(completed.items[0].balanceQuantity),
      ], [5, 1, 4, 0]);

      const [consumeRows] = await pool.execute(
        "SELECT quantity, sourceTransactionId FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Consume' ORDER BY transactionId",
        [itemId],
      );
      assert.deepStrictEqual(consumeRows.map((row) => Number(row.quantity)), [2, 2]);
      assert.ok(consumeRows.every((row) => row.sourceTransactionId != null));
      const [inventoryAfter] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 ORDER BY warehouseId");
      const [[movementCountAfter]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual(inventoryAfter.map((row) => Number(row.quantity)), inventoryBefore.map((row) => Number(row.quantity)));
      assert.strictEqual(Number(movementCountAfter.count), Number(movementCountBefore.count));
      const paidAfterCompletion = await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 5, paymentMethod: "Cash" }, "material-consume-post-completion-payment-01");
      assert.strictEqual(paidAfterCompletion.status, 201);
      const postPaymentDetails = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      const { issue: afterPayment } = await postPaymentDetails.json();
      assert.strictEqual(afterPayment.status, "Completed");
      assert.strictEqual(Number(afterPayment.balance), 25);
      const replay = await postJson(`/api/material-issues/${issue.issueId}/complete`, staffToken(), {}, "material-consume-complete-01");
      assert.strictEqual(replay.status, 200);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      const conflict = await postJson(`/api/material-issues/${issue.issueId}/complete`, staffToken(), {}, "material-consume-complete-again-01");
      assert.strictEqual(conflict.status, 409);
      const [[finalCounts]] = await pool.execute(
        "SELECT COUNT(*) AS consumes FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Consume'",
        [itemId],
      );
      assert.strictEqual(Number(finalCounts.consumes), 2);
    });

    it("preserves excess payment and customer credit state when completing an issue", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-consume-excess-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 30, paymentMethod: "Cash" }, "material-consume-excess-payment-01")).status, 201);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`, ownerToken(),
        { quantity: 1, warehouseId: 3 }, "material-consume-excess-return-01")).status, 200);
      const response = await postJson(`/api/material-issues/${issue.issueId}/complete`, ownerToken(), {}, "material-consume-excess-complete-01");
      assert.strictEqual(response.status, 200);
      const { issue: completed } = await response.json();
      assert.strictEqual(completed.status, "Completed");
      assert.strictEqual(Number(completed.balance), -10);
      assert.strictEqual(Number(completed.excessPayment), 10);
      assert.strictEqual(completed.requiresOwnerResolution, true);
      const [[finance]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM payment) AS payments,
                (SELECT COALESCE(SUM(amount), 0) FROM material_issue_payment_allocation WHERE issueId = ?) AS allocations,
                (SELECT COUNT(*) FROM payment_allocation) AS customerCredits`, [issue.issueId],
      );
      assert.deepStrictEqual([Number(finance.payments), Number(finance.allocations), Number(finance.customerCredits)], [1, 30, 0]);

      const laterPayment = await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 5, paymentMethod: "Cash" }, "material-consume-later-payment-01");
      assert.strictEqual(laterPayment.status, 400);
      const issueAfterPaymentAttempt = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, { headers: { Authorization: `Bearer ${ownerToken()}` } });
      assert.strictEqual((await issueAfterPaymentAttempt.json()).issue.status, "Completed");
    });

    it("rejects completing a fully Returned issue without changing its return history", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-consume-returned-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`, ownerToken(),
        { quantity: 3, warehouseId: 3 }, "material-consume-returned-return-01")).status, 200);
      const rejected = await postJson(`/api/material-issues/${issue.issueId}/complete`, ownerToken(), {}, "material-consume-returned-complete-01");
      assert.strictEqual(rejected.status, 409);
      const [[state]] = await pool.execute(
        `SELECT mi.status,
                (SELECT COUNT(*) FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Return') AS returnsCount,
                (SELECT COUNT(*) FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Consume') AS consumesCount
           FROM material_issue mi WHERE mi.issueId = ?`,
        [issue.items[0].itemId, issue.items[0].itemId, issue.issueId],
      );
      assert.deepStrictEqual([state.status, Number(state.returnsCount), Number(state.consumesCount)], ["Returned", 1, 0]);
    });

    it("serializes concurrent completion requests and replays one consumed result", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-consume-race-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      const complete = () => postJson(`/api/material-issues/${issue.issueId}/complete`, ownerToken(), {}, "material-consume-race-01");
      const [first, second] = await Promise.all([complete(), complete()]);
      assert.deepStrictEqual([first.status, second.status], [200, 200]);
      assert.ok([first.headers.get("Idempotency-Replayed"), second.headers.get("Idempotency-Replayed")].includes("true"));
      const [[counts]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Consume') AS consumeCount,
                (SELECT COUNT(*) FROM inventory_movement) AS movementCount,
                (SELECT status FROM material_issue WHERE issueId = ?) AS status`,
        [issue.items[0].itemId, issue.issueId],
      );
      assert.deepStrictEqual([Number(counts.consumeCount), Number(counts.movementCount), counts.status], [1, 1, "Completed"]);
    });

    it("rolls back completion metadata and consumed ledger entries after a database failure", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-consume-failure-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      await pool.query(`CREATE TRIGGER fail_material_issue_consume_insert BEFORE INSERT ON material_issue_transaction FOR EACH ROW
        BEGIN IF NEW.transactionType = 'Consume' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated consume failure'; END IF; END`);
      try {
        const failed = await postJson(`/api/material-issues/${issue.issueId}/complete`, ownerToken(), {}, "material-consume-failure-01");
        assert.strictEqual(failed.status, 500);
        const [[state]] = await pool.execute(
          `SELECT mi.status,mi.balance,mi.outstandingQuantity,mi.completedAt,mi.completedBy,
                  mii.balanceQuantity,
                  (SELECT COUNT(*) FROM material_issue_transaction WHERE itemId = mii.itemId AND transactionType = 'Consume') AS consumes
             FROM material_issue mi JOIN material_issue_item mii ON mii.issueId = mi.issueId WHERE mi.issueId = ?`,
          [issue.issueId],
        );
        assert.deepStrictEqual([state.status, Number(state.balance), Number(state.outstandingQuantity), state.completedAt, state.completedBy, Number(state.balanceQuantity), Number(state.consumes)],
          ["Issued", 30, 3, null, null, 3, 0]);
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_material_issue_consume_insert");
      }
    });

    it("flags excess after returns without refunding or crediting the payment", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-overpay-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      const payment = await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 20, paymentMethod: "Cash" }, "material-overpay-payment-01");
      assert.strictEqual(payment.status, 201);
      const returned = await postJson(`/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`, ownerToken(),
        { quantity: 3, warehouseId: 3 }, "material-overpay-return-01");
      assert.strictEqual(returned.status, 200);
      const { issue: details } = await returned.json();
      assert.strictEqual(Number(details.amountPayable), 0);
      assert.strictEqual(Number(details.paidAmount), 20);
      assert.strictEqual(Number(details.outstandingAmount), 0);
      assert.strictEqual(Number(details.excessPayment), 20);
      assert.strictEqual(details.requiresOwnerResolution, true);
      assert.strictEqual(Number(details.balance), -20);
      const [[records]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM payment) AS payments,
                (SELECT COUNT(*) FROM material_issue_payment_allocation WHERE issueId = ?) AS allocations,
                (SELECT COUNT(*) FROM payment_allocation) AS customerCredits,
                (SELECT amount FROM payment LIMIT 1) AS paymentAmount`, [issue.issueId],
      );
      assert.deepStrictEqual([Number(records.payments), Number(records.allocations), Number(records.customerCredits), Number(records.paymentAmount)], [1, 1, 0, 20]);
    });

    it("rejects payments above the current outstanding balance without creating payment records", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-payment-limit-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);

      const paymentPath = `/api/material-issues/${issue.issueId}/payments`;
      const excessive = await postJson(paymentPath, ownerToken(), { amount: 31, paymentMethod: "Cash" }, "material-payment-limit-over-01");
      assert.strictEqual(excessive.status, 400);
      assert.match((await excessive.json()).message, /exceeds.*outstanding balance/i);
      const [[empty]] = await pool.execute("SELECT COUNT(*) AS count FROM payment");
      assert.strictEqual(Number(empty.count), 0);

      const accepted = await postJson(paymentPath, ownerToken(), { amount: 20, paymentMethod: "Cash" }, "material-payment-limit-valid-01");
      assert.strictEqual(accepted.status, 201);
      const staleRetry = await postJson(paymentPath, ownerToken(), { amount: 20, paymentMethod: "Cash" }, "material-payment-limit-stale-01");
      assert.strictEqual(staleRetry.status, 400);
      assert.match((await staleRetry.json()).message, /exceeds.*outstanding balance/i);
      const [[finalState]] = await pool.execute("SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount FROM payment");
      assert.deepStrictEqual([Number(finalState.count), Number(finalState.amount)], [1, 20]);
    });

    it("does not flag an excess when returns leave a positive amount payable", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-balance-confirm-01" },
        body: JSON.stringify({ status: "Issued" }),
      });
      assert.strictEqual(confirmed.status, 200);
      assert.strictEqual((await postJson(`/api/material-issues/${issue.issueId}/payments`, ownerToken(),
        { amount: 10, paymentMethod: "Cash" }, "material-balance-payment-01")).status, 201);
      const returned = await postJson(`/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`, ownerToken(),
        { quantity: 1, warehouseId: 3 }, "material-balance-return-01");
      assert.strictEqual(returned.status, 200);
      const { issue: details } = await returned.json();
      assert.strictEqual(Number(details.amountPayable), 20);
      assert.strictEqual(Number(details.paidAmount), 10);
      assert.strictEqual(Number(details.outstandingAmount), 10);
      assert.strictEqual(Number(details.excessPayment), 0);
      assert.strictEqual(details.requiresOwnerResolution, false);
    });

    it("deletes only untouched Pending issues and preserves any issue with linked activity", async () => {
      await createMaterialIssueFixture();
      const untouched = (await (await createMaterialIssue()).json()).issue;
      const untouchedDelete = await fetch(`${baseUrl}/api/material-issues/${untouched.issueId}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-delete-untouched-01" },
      });
      assert.strictEqual(untouchedDelete.status, 200);
      const [[deletedCounts]] = await pool.execute(
        "SELECT (SELECT COUNT(*) FROM material_issue WHERE issueId = ?) AS issues, (SELECT COUNT(*) FROM material_issue_item WHERE issueId = ?) AS lineCount",
        [untouched.issueId, untouched.issueId],
      );
      assert.deepStrictEqual([Number(deletedCounts.issues), Number(deletedCounts.lineCount)], [0, 0]);

      for (const activity of ["movement", "issue-ledger", "collection-ledger", "return-ledger", "payment"]) {
        await createMaterialIssueFixture();
        const issue = (await (await createMaterialIssue()).json()).issue;
        const itemId = issue.items[0].itemId;
        if (activity === "movement") {
          const [[inventory]] = await pool.execute("SELECT inventoryId, quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 1");
          const quantityAfter = Number(inventory.quantity) - 1;
          await pool.execute("UPDATE inventory SET quantity = ? WHERE inventoryId = ?", [quantityAfter, inventory.inventoryId]);
          await pool.execute(
            `INSERT INTO inventory_movement
             (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdBy)
             VALUES (?, 1, 1, 1, -1, ?, 'Adjustment', ?, 1)`,
            [inventory.inventoryId, quantityAfter, `Material Issue #${issue.issueId}`],
          );
        } else if (activity.endsWith("ledger")) {
          const transactionType = activity === "issue-ledger" ? "Issue"
            : activity === "collection-ledger" ? "Collection" : "Return";
          await pool.execute(
            "INSERT INTO material_issue_transaction (itemId, warehouseId, transactionType, quantity, unitPrice, createdBy) VALUES (?, 1, ?, 1, 10, 1)",
            [itemId, transactionType],
          );
        } else {
          const [createdPayment] = await pool.execute(
            "INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status) VALUES (1, 1, NOW(), 5, 'Cash', 'Completed')",
          );
          await pool.execute(
            "INSERT INTO material_issue_payment_allocation (issueId, paymentId, amount, createdBy) VALUES (?, ?, 5, 1)",
            [issue.issueId, createdPayment.insertId],
          );
        }

        const blocked = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, {
          method: "DELETE", headers: { Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": `material-delete-${activity}-01` },
        });
        assert.strictEqual(blocked.status, 409, `${activity} should block deletion`);
        const [[preserved]] = await pool.execute(
          `SELECT (SELECT COUNT(*) FROM material_issue WHERE issueId = ?) AS issues,
                  (SELECT COUNT(*) FROM material_issue_item WHERE issueId = ?) AS lineCount`,
          [issue.issueId, issue.issueId],
        );
        assert.deepStrictEqual([Number(preserved.issues), Number(preserved.lineCount)], [1, 1]);
      }
    });

    it("serializes cancellation against confirmation without deleting issued history", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      const replies = await Promise.all([
        fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-race-confirm-01" },
          body: JSON.stringify({ status: "Issued" }),
        }),
        fetch(`${baseUrl}/api/material-issues/${issue.issueId}`, {
          method: "DELETE", headers: { Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-race-delete-01" },
        }),
      ]);
      const statuses = replies.map((response) => response.status);
      assert.ok((statuses[0] === 200 && statuses[1] === 409) || (statuses[0] === 404 && statuses[1] === 200));
      const [[result]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM material_issue WHERE issueId = ?) AS issues,
                (SELECT COUNT(*) FROM material_issue_transaction mit JOIN material_issue_item mii ON mii.itemId = mit.itemId WHERE mii.issueId = ?) AS transactions,
                (SELECT COUNT(*) FROM inventory_movement WHERE reason = CONCAT('Material Issue #', ?)) AS movements`,
        [issue.issueId, issue.issueId, issue.issueId],
      );
      if (statuses[1] === 200) assert.deepStrictEqual([Number(result.issues), Number(result.transactions), Number(result.movements)], [0, 0, 0]);
      else assert.deepStrictEqual([Number(result.issues), Number(result.transactions), Number(result.movements)], [1, 1, 1]);
    });

    it("rolls back material issue stock when ledger recording fails", async () => {
      await createMaterialIssueFixture();
      const issue = (await (await createMaterialIssue()).json()).issue;
      await pool.query(`CREATE TRIGGER fail_material_issue_ledger
        BEFORE INSERT ON material_issue_transaction FOR EACH ROW
        BEGIN
          IF NEW.transactionType = 'Issue' THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated material issue ledger failure';
          END IF;
        END`);
      let response;
      try {
        response = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": "material-confirm-fail-01" },
          body: JSON.stringify({ status: "Issued" }),
        });
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_material_issue_ledger");
      }
      assert.strictEqual(response.status, 500);
      const [[state]] = await pool.execute(
        `SELECT mi.status, i.quantity,
                (SELECT COUNT(*) FROM inventory_movement) AS movements,
                (SELECT COUNT(*) FROM material_issue_transaction) AS ledger
           FROM material_issue mi JOIN inventory i ON i.productId = 1 AND i.productUnitId = 1 AND i.warehouseId = 1
          WHERE mi.issueId = ?`, [issue.issueId],
      );
      assert.deepStrictEqual([state.status, Number(state.quantity), Number(state.movements), Number(state.ledger)], ["Pending", 5, 0, 0]);
    });

    it("preserves concurrent returns from separate issues into the same warehouse", async () => {
      await createMaterialIssueFixture();
      async function issueOne(key) {
        const response = await postJson("/api/material-issues", ownerToken(), {
          customerId: 1, items: [{ productId: 1, productUnitId: 1, warehouseId: 1, issuedQuantity: 1, unitPrice: 10 }],
        }, key);
        assert.strictEqual(response.status, 201);
        const { issue } = await response.json();
        const confirmed = await fetch(`${baseUrl}/api/material-issues/${issue.issueId}/status`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken()}`, "Idempotency-Key": `material-confirm-${key}` },
          body: JSON.stringify({ status: "Issued" }),
        });
        assert.strictEqual(confirmed.status, 200);
        return issue;
      }
      const [first, second] = await Promise.all([issueOne("material-create-a01"), issueOne("material-create-b01")]);
      const replies = await Promise.all([first, second].map((issue, index) => postJson(
        `/api/material-issues/${issue.issueId}/items/${issue.items[0].itemId}/returns`, ownerToken(),
        { quantity: 1, warehouseId: 3 }, `material-concurrent-return-${index + 1}`,
      )));
      assert.deepStrictEqual(replies.map((response) => response.status), [200, 200]);
      const [[destination]] = await pool.execute("SELECT quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 3");
      assert.strictEqual(Number(destination.quantity), 2);
      const [[returns]] = await pool.execute("SELECT COUNT(*) AS count, SUM(quantityDelta) AS quantity FROM inventory_movement WHERE warehouseId = 3 AND movementType = 'Return'");
      assert.deepStrictEqual([Number(returns.count), Number(returns.quantity)], [2, 2]);
    });

    it("returns 200 for a valid authenticated fulfilment and commits every record", async () => {
      const { saleId, saleItemId } = await createFixture();
      const response = await postFulfilment(saleId, ownerToken(), {
        saleItemId, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 10,
      });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        message: "Fulfilment recorded.", saleItemId, fulfilledQuantity: 10,
        fulfilmentStatus: "Fulfilled", saleId,
      });

      const [[inventory]] = await pool.execute("SELECT quantity FROM inventory WHERE inventoryId = 1");
      const [[item]] = await pool.execute("SELECT fulfilledQuantity FROM sale_item WHERE saleItemId = ?", [saleItemId]);
      const [[sale]] = await pool.execute("SELECT fulfilmentStatus, fulfilledBy FROM sale WHERE saleId = ?", [saleId]);
      const [[allocations]] = await pool.execute("SELECT COUNT(*) AS count FROM sale_fulfilment_allocation WHERE saleId = ?", [saleId]);
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement WHERE movementType = 'Sale'");
      assert.strictEqual(Number(inventory.quantity), 0);
      assert.strictEqual(item.fulfilledQuantity, 10);
      assert.deepStrictEqual(sale, { fulfilmentStatus: "Fulfilled", fulfilledBy: 1 });
      assert.strictEqual(allocations.count, 1);
      assert.strictEqual(movements.count, 1);
    });

    it("returns 400 for insufficient stock and rolls back all fulfilment writes", async () => {
      const { saleId, saleItemId } = await createFixture({ inventoryQuantity: 5, saleQuantity: 10 });
      const response = await postFulfilment(saleId, ownerToken(), {
        saleItemId, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 10,
      });

      assert.strictEqual(response.status, 400);
      assert.match((await response.json()).message, /Insufficient stock/);
      const [[inventory]] = await pool.execute("SELECT quantity FROM inventory WHERE inventoryId = 1");
      const [[item]] = await pool.execute("SELECT fulfilledQuantity FROM sale_item WHERE saleItemId = ?", [saleItemId]);
      const [[allocations]] = await pool.execute("SELECT COUNT(*) AS count FROM sale_fulfilment_allocation WHERE saleId = ?", [saleId]);
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.strictEqual(Number(inventory.quantity), 5);
      assert.strictEqual(item.fulfilledQuantity, 0);
      assert.strictEqual(allocations.count, 0);
      assert.strictEqual(movements.count, 0);
    });

    it("returns 401 when the request has no token", async () => {
      const { saleId, saleItemId } = await createFixture();
      const response = await postFulfilment(saleId, null, {
        saleItemId, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 1,
      });
      assert.strictEqual(response.status, 401);
      assert.deepStrictEqual(await response.json(), { message: "Authentication token is required." });
    });

    it("deducts retail stock by product unit and warehouse and records matching movements", async () => {
      await createTransactionFixture({ quantities: [3, 8, 0] });
      const response = await postSale(ownerToken(), "retail-success-001", retailPayload([item(1, 1, 7)]));
      assert.strictEqual(response.status, 201);
      const body = await response.json();
      const [inventory] = await pool.execute("SELECT warehouseId, productUnitId, quantity FROM inventory WHERE productId = 1 ORDER BY warehouseId");
      const [movements] = await pool.execute("SELECT warehouseId, productUnitId, quantityDelta, quantityAfter, movementType FROM inventory_movement ORDER BY movementId");
      assert.deepStrictEqual(inventory.map((row) => [row.warehouseId, row.productUnitId, Number(row.quantity)]), [[1, 1, 0], [2, 1, 4], [3, 1, 0]]);
      assert.deepStrictEqual(movements.map((row) => [row.warehouseId, row.productUnitId, Number(row.quantityDelta), Number(row.quantityAfter), row.movementType]), [[1, 1, -3, 0, "Sale"], [2, 1, -4, 4, "Sale"]]);
      const [[saleCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sale WHERE saleId = ?", [body.saleId]);
      const [[itemCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sale_item WHERE saleId = ?", [body.saleId]);
      assert.strictEqual(saleCount.count, 1);
      assert.strictEqual(itemCount.count, 1);
    });

    it("rejects retail sales with insufficient stock without partial writes", async () => {
      await createTransactionFixture({ quantities: [2, 2, 0] });
      const response = await postSale(ownerToken(), "retail-short-0001", retailPayload([item(1, 1, 5)]));
      assert.strictEqual(response.status, 400);
      const [[sales]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[items]] = await pool.execute("SELECT COUNT(*) AS count FROM sale_item");
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      const [[keys]] = await pool.execute("SELECT COUNT(*) AS count FROM checkout_idempotency");
      const [[stock]] = await pool.execute("SELECT SUM(quantity) AS quantity FROM inventory WHERE productId = 1 AND productUnitId = 1");
      assert.deepStrictEqual([sales.count, items.count, movements.count, keys.count, Number(stock.quantity)], [0, 0, 0, 0, 4]);
    });

    it("rolls back earlier line deductions when a later line fails", async () => {
      await createTransactionFixture({ quantities: [5, 0, 0], secondProduct: true });
      const response = await postSale(ownerToken(), "retail-rollback-001", retailPayload([item(1, 1, 2), item(2, 2, 1)]));
      assert.strictEqual(response.status, 400);
      const [[saleCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[itemCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sale_item");
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      const [[keyCount]] = await pool.execute("SELECT COUNT(*) AS count FROM checkout_idempotency");
      const [[stock]] = await pool.execute("SELECT quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 1");
      assert.deepStrictEqual([saleCount.count, itemCount.count, movementCount.count, keyCount.count, Number(stock.quantity)], [0, 0, 0, 0, 5]);
    });

    it("keeps wholesale stock in the fulfilment flow", async () => {
      await createTransactionFixture({ quantities: [8, 0, 0] });
      const response = await postSale(ownerToken(), "wholesale-separate-01", retailPayload([item(1, 1, 5)], { saleType: "Wholesale", customerId: 1, payment: { amount: 5, paymentMethod: "Cash" } }));
      assert.strictEqual(response.status, 201);
      const sale = await response.json();
      const [[inventoryBefore]] = await pool.execute("SELECT quantity FROM inventory WHERE warehouseId = 1 AND productId = 1 AND productUnitId = 1");
      const [[saleRow]] = await pool.execute("SELECT fulfilmentStatus FROM sale WHERE saleId = ?", [sale.saleId]);
      const [[paymentCount]] = await pool.execute("SELECT COUNT(*) AS count FROM payment WHERE customerId = 1");
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual([Number(inventoryBefore.quantity), saleRow.fulfilmentStatus, paymentCount.count, movementCount.count], [8, "Pending", 1, 0]);

      const [[saleItem]] = await pool.execute("SELECT saleItemId FROM sale_item WHERE saleId = ?", [sale.saleId]);
      const fulfilmentResponse = await postFulfilment(sale.saleId, ownerToken(), {
        saleItemId: saleItem.saleItemId, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 5,
      });
      assert.strictEqual(fulfilmentResponse.status, 200);
      const [[inventoryAfter]] = await pool.execute("SELECT quantity FROM inventory WHERE warehouseId = 1 AND productId = 1 AND productUnitId = 1");
      assert.strictEqual(Number(inventoryAfter.quantity), 3);
    });

    it("replays a committed checkout after a simulated lost response without duplication", async () => {
      await createTransactionFixture({ quantities: [6, 0, 0] });
      const key = "retail-replay-0001";
      const payload = retailPayload([item(1, 1, 2)]);
      const firstResponse = await postSale(ownerToken(), key, payload);
      const first = await firstResponse.json(); // The caller can lose this body after commit.
      const retryResponse = await postSale(ownerToken(), key, payload);
      const retry = await retryResponse.json();
      const [[sales]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.strictEqual(retryResponse.status, 201);
      assert.strictEqual(retryResponse.headers.get("Idempotency-Replayed"), "true");
      assert.strictEqual(retry.saleId, first.saleId);
      assert.deepStrictEqual([sales.count, movements.count], [1, 1]);
    });

    it("commits retail sale, full payment allocation, and stock movement once on idempotent retry", async () => {
      await createTransactionFixture({ quantities: [6, 0, 0] });
      const key = "retail-paid-replay-01";
      const payload = retailPayload([item(1, 1, 2, 10)], { customerContact: { name: "Walk-in E2E" } });
      const first = await postSale(ownerToken(), key, payload);
      const firstBody = await first.json();
      const replay = await postSale(ownerToken(), key, payload);
      const replayBody = await replay.json();
      const [[state]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM sale) AS sales,
                (SELECT COUNT(*) FROM payment) AS payments,
                (SELECT COUNT(*) FROM payment_allocation) AS allocations,
                (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock,
                (SELECT customerId FROM payment LIMIT 1) AS paymentCustomerId,
                (SELECT SUM(amount) FROM payment_allocation) AS allocated`,
      );
      assert.deepStrictEqual([first.status, replay.status], [201, 201]);
      assert.strictEqual(replay.headers.get("Idempotency-Replayed"), "true");
      assert.strictEqual(firstBody.saleId, replayBody.saleId);
      assert.strictEqual(firstBody.paymentId, replayBody.paymentId);
      assert.deepStrictEqual([Number(state.sales), Number(state.payments), Number(state.allocations), Number(state.stock), state.paymentCustomerId, Number(state.allocated)], [1, 1, 1, 4, null, 20]);
    });

    it("rolls back retail sale, stock, payment, allocation, and retry claim when payment allocation fails", async () => {
      await createTransactionFixture({ quantities: [6, 0, 0] });
      await pool.query(`CREATE TRIGGER fail_retail_payment_allocation
        BEFORE INSERT ON payment_allocation FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated retail payment allocation failure'`);
      let failed;
      const payload = retailPayload([item(1, 1, 2, 10)]);
      try {
        failed = await postSale(ownerToken(), "retail-pay-rollback-01", payload);
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_retail_payment_allocation");
      }
      assert.strictEqual(failed.status, 500);
      const [[state]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM sale) AS sales,
                (SELECT COUNT(*) FROM payment) AS payments,
                (SELECT COUNT(*) FROM payment_allocation) AS allocations,
                (SELECT COUNT(*) FROM inventory_movement) AS movements,
                (SELECT COUNT(*) FROM checkout_idempotency) AS checkoutKeys,
                (SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1 AND productUnitId = 1) AS stock`,
      );
      assert.deepStrictEqual([Number(state.sales), Number(state.payments), Number(state.allocations), Number(state.movements), Number(state.checkoutKeys), Number(state.stock)], [0, 0, 0, 0, 0, 6]);
      const retry = await postSale(ownerToken(), "retail-pay-rollback-01", payload);
      assert.strictEqual(retry.status, 201, "retry can use the same key after the failed transaction was rolled back");
    });

    it("serializes concurrent duplicate checkout requests to one sale", async () => {
      await createTransactionFixture({ quantities: [6, 0, 0] });
      const key = "retail-concurrent-01";
      const payload = retailPayload([item(1, 1, 2)]);
      const responses = await Promise.all([
        postSale(ownerToken(), key, payload),
        postSale(ownerToken(), key, payload),
      ]);
      const bodies = await Promise.all(responses.map((response) => response.json()));
      const [[sales]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual(responses.map((response) => response.status), [201, 201]);
      assert.strictEqual(bodies[0].saleId, bodies[1].saleId);
      assert.deepStrictEqual([sales.count, movements.count], [1, 1]);
    });

    it("rejects a different checkout payload under a reused key", async () => {
      await createTransactionFixture({ quantities: [8, 0, 0] });
      const key = "retail-payload-001";
      const first = await postSale(ownerToken(), key, retailPayload([item(1, 1, 2)]));
      assert.strictEqual(first.status, 201);
      const changed = await postSale(ownerToken(), key, retailPayload([item(1, 1, 3)]));
      assert.strictEqual(changed.status, 409);
      const [[sales]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual([sales.count, movements.count], [1, 1]);
    });

    it("allows a failed checkout key to be safely retried after stock is replenished", async () => {
      await createTransactionFixture({ quantities: [1, 0, 0] });
      const key = "retail-failed-retry1";
      const payload = retailPayload([item(1, 1, 2)]);
      const failed = await postSale(ownerToken(), key, payload);
      assert.strictEqual(failed.status, 400);
      await pool.execute("UPDATE inventory SET quantity = 5 WHERE productId = 1 AND productUnitId = 1 AND warehouseId = 1");
      const retried = await postSale(ownerToken(), key, payload);
      assert.strictEqual(retried.status, 201);
      const [[sales]] = await pool.execute("SELECT COUNT(*) AS count FROM sale");
      const [[movements]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual([sales.count, movements.count], [1, 1]);
    });

    it("rejects transfers competing for the same source quantity without losing stock", async () => {
      await createTransactionFixture({ quantities: [10, 0, 0] });
      const token = ownerToken();
      const responses = await Promise.all([
        postTransfer(token, { productId: 1, productUnitId: 1, fromWarehouseId: 1, toWarehouseId: 2, quantity: 7 }),
        postTransfer(token, { productId: 1, productUnitId: 1, fromWarehouseId: 1, toWarehouseId: 3, quantity: 7 }),
      ]);
      assert.deepStrictEqual(responses.map((response) => response.status).sort(), [201, 400]);
      const [rows] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 ORDER BY warehouseId");
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual(rows.map((row) => Number(row.quantity)).sort((a, b) => a - b), [0, 3, 7]);
      assert.strictEqual(rows.reduce((sum, row) => sum + Number(row.quantity), 0), 10);
      assert.strictEqual(movementCount.count, 2);
      assert.ok(rows.every((row) => Number(row.quantity) >= 0));
    });

    it("preserves both quantities when concurrent transfers add to the same destination", async () => {
      await createTransactionFixture({ quantities: [5, 6, 0] });
      const token = ownerToken();
      const responses = await Promise.all([
        postTransfer(token, { productId: 1, productUnitId: 1, fromWarehouseId: 1, toWarehouseId: 3, quantity: 4 }),
        postTransfer(token, { productId: 1, productUnitId: 1, fromWarehouseId: 2, toWarehouseId: 3, quantity: 4 }),
      ]);
      const outcomes = await Promise.all(responses.map(async (response) => ({
        status: response.status,
        body: await response.json(),
      })));
      assert.deepStrictEqual(outcomes.map((outcome) => outcome.status), [201, 201], JSON.stringify(outcomes));
      const [rows] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 ORDER BY warehouseId");
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual(rows.map((row) => Number(row.quantity)), [1, 2, 8]);
      assert.strictEqual(rows.reduce((sum, row) => sum + Number(row.quantity), 0), 11);
      assert.strictEqual(movementCount.count, 4);
    });

    it("rolls back the source update and movement when a destination update fails", async () => {
      await createTransactionFixture({ quantities: [5, 4, 0] });
      await pool.query(`CREATE TRIGGER fail_transfer_destination_update
        BEFORE UPDATE ON inventory FOR EACH ROW
        BEGIN
          IF NEW.warehouseId = 2 AND NEW.quantity <> OLD.quantity THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Simulated destination update failure';
          END IF;
        END`);
      let response;
      try {
        response = await postTransfer(ownerToken(), {
          productId: 1, productUnitId: 1, fromWarehouseId: 1, toWarehouseId: 2, quantity: 1,
        });
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS fail_transfer_destination_update");
      }
      assert.notStrictEqual(response.status, 201);
      const [rows] = await pool.execute("SELECT warehouseId, quantity FROM inventory WHERE productId = 1 AND productUnitId = 1 ORDER BY warehouseId");
      const [[movementCount]] = await pool.execute("SELECT COUNT(*) AS count FROM inventory_movement");
      assert.deepStrictEqual(rows.map((row) => Number(row.quantity)), [5, 4, 0]);
      assert.strictEqual(movementCount.count, 0);
    });
  });
}
