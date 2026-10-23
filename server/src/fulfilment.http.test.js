import "dotenv/config";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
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
        "sales_return_idempotency", "payment_idempotency", "receipt_allocation", "checkout_idempotency", "payment_allocation", "material_issue_item", "material_issue", "goods_receipt",
        "external_procurement", "delivery", "sales_return_item", "sales_return", "payment",
        "sale_fulfilment_allocation", "sale_item", "sale", "inventory_movement", "inventory",
        "supplier", "customer", "warehouse", "pricing_rule", "product_unit", "product", "category", "user",
      ];
      try {
        await connection.query("DROP TRIGGER IF EXISTS fail_transfer_destination_update");
        await connection.query("DROP TRIGGER IF EXISTS fail_receipt_allocation_insert");
        await connection.query("DROP TRIGGER IF EXISTS fail_payment_allocation_insert");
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
      await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Piece', 'Count', 'Variable', TRUE, 'Active')");
      if (secondProduct) {
        await pool.execute("INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (1, 'Second Pipe', 'Active', 1)");
        await pool.execute("INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (2, 'Piece', 'Count', 'Variable', TRUE, 'Active')");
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
      return { saleType: "Retail", customerId: null, discount: 0, items, ...overrides };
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

    it("rejects manipulated staff prices and caps owner discounts at the merchandise subtotal", async () => {
      await createTransactionFixture({ quantities: [10] });
      await pool.execute("INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, status) VALUES (1, 1, NULL, 'Fixed', 10, 'Active')");
      const payload = { saleType: "Retail", customerId: null, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 2, unitPrice: 1 }] };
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
        saleType: "Retail", customerId: null, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 12 }],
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
