import "dotenv/config";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mysql from "mysql2/promise";

const TEST_DB_NAME = "tun_pipe_shop_http_regression_20261031_sandbox";
const TEST_JWT_SECRET = "report-financial-test-secret-that-is-at-least-32-characters";
const enabled = process.env.RUN_REPORT_FINANCIAL_TESTS === "true";
const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);

if (!enabled) {
  it.skip("financial report reconciliation requires RUN_REPORT_FINANCIAL_TESTS=true", () => {});
} else {
  process.env.DB_NAME = TEST_DB_NAME;
  process.env.JWT_SECRET = TEST_JWT_SECRET;

  const { default: app } = await import("./app.js");
  const { default: applicationPool } = await import("./config/db.js");
  let connection;
  let server;
  let baseUrl;
  let fixture;
  let fixtureCommitted = false;

  async function verifyTestDatabase() {
    const host = process.env.DB_HOST || "localhost";
    assert.ok(allowedHosts.has(host), `Refusing database access through non-local host: ${host}`);
    const [[identity]] = await connection.query(
      "SELECT DATABASE() AS databaseName, @@hostname AS hostName",
    );
    assert.strictEqual(identity.databaseName, TEST_DB_NAME, "Refusing to use a non-test database");
    const [[appIdentity]] = await applicationPool.query("SELECT DATABASE() AS databaseName");
    assert.strictEqual(appIdentity.databaseName, TEST_DB_NAME, "Application pool is not using the test database");
    return identity;
  }

  function remember(table, id) {
    fixture.ids[table].push(Number(id));
    return Number(id);
  }

  async function insertOne(sql, values, table) {
    const [result] = await connection.execute(sql, values);
    return remember(table, result.insertId);
  }

  async function seedFixture() {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    fixture = {
      prefix: `audit-rpt-${suffix}`,
      ids: {
        users: [], categories: [], products: [], units: [], warehouses: [], customers: [],
        inventories: [], movements: [], sales: [], saleItems: [], payments: [], allocations: [],
        returns: [], returnItems: [],
      },
      names: {},
    };
    const { ids, prefix, names } = fixture;

    await connection.beginTransaction();
    try {
      names.owner = `${prefix}-owner`;
      names.staff = `${prefix}-staff`;
      ids.owner = await insertOne(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, 'test-only-invalid-hash', 'Owner', 'Active')",
        [names.owner], "users",
      );
      ids.staff = await insertOne(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, 'test-only-invalid-hash', 'Staff', 'Active')",
        [names.staff], "users",
      );

      ids.category = await insertOne(
        "INSERT INTO category (categoryName, status) VALUES (?, 'Active')",
        [`${prefix}-category`], "categories",
      );
      names.productA = `${prefix}-Pipe-A`;
      names.productB = `${prefix}-Pipe-B`;
      names.productC = `${prefix}-Pipe-C`;
      ids.productA = await insertOne(
        "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
        [ids.category, names.productA, ids.owner], "products",
      );
      ids.productB = await insertOne(
        "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
        [ids.category, names.productB, ids.owner], "products",
      );
      ids.productC = await insertOne(
        "INSERT INTO product (categoryId, productName, status, updatedBy) VALUES (?, ?, 'Active', ?)",
        [ids.category, names.productC, ids.owner], "products",
      );

      async function addUnit(productId, unitName, conversionType = "Variable", factor = null) {
        return insertOne(
          `INSERT INTO product_unit
             (productId, unitName, unitType, conversionType, conversionFactor, isSalesUnit, isPurchaseUnit, status)
           VALUES (?, ?, ?, ?, ?, TRUE, TRUE, 'Active')`,
          [productId, unitName, unitName === "Box" ? "Pack" : "Count", conversionType, factor],
          "units",
        );
      }
      ids.unitAPiece = await addUnit(ids.productA, "Piece");
      ids.unitBPiece = await addUnit(ids.productB, "Piece");
      ids.unitBBox = await addUnit(ids.productB, "Box", "Fixed", 10);
      ids.unitCPiece = await addUnit(ids.productC, "Piece");

      names.mainWarehouse = `${prefix}-Main Shop`;
      names.externalWarehouse = `${prefix}-External Storage`;
      ids.mainWarehouse = await insertOne(
        "INSERT INTO warehouse (warehouseName, location, warehouseType, status) VALUES (?, ?, 'Main Shop', 'Active')",
        [names.mainWarehouse, `${prefix} test location`], "warehouses",
      );
      ids.externalWarehouse = await insertOne(
        "INSERT INTO warehouse (warehouseName, location, warehouseType, status) VALUES (?, ?, 'External Storage', 'Active')",
        [names.externalWarehouse, `${prefix} test location`], "warehouses",
      );

      names.retailCustomer = `${prefix}-Retail Customer`;
      names.wholesaleCustomer = `${prefix}-Wholesale Customer`;
      ids.retailCustomer = await insertOne(
        "INSERT INTO customer (customerName, customerType, status) VALUES (?, 'Retail', 'Active')",
        [names.retailCustomer], "customers",
      );
      ids.wholesaleCustomer = await insertOne(
        "INSERT INTO customer (customerName, customerType, status) VALUES (?, 'Wholesale', 'Active')",
        [names.wholesaleCustomer], "customers",
      );

      async function addSale({ customerId, saleType, totalAmount, discount }) {
        return insertOne(
          `INSERT INTO sale
             (customerId, customerNameSnapshot, userId, saleType, saleDate, totalAmount, discount, status)
           VALUES (?, ?, ?, ?, '2026-02-10 10:00:00', ?, ?, 'Completed')`,
          [customerId, customerId === ids.retailCustomer ? names.retailCustomer : names.wholesaleCustomer,
            ids.owner, saleType, totalAmount, discount],
          "sales",
        );
      }
      async function addSaleItem(saleId, productId, productUnitId, quantity, unitPrice) {
        return insertOne(
          `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [saleId, productId, productUnitId, quantity, unitPrice, Number((quantity * unitPrice).toFixed(2))],
          "saleItems",
        );
      }

      ids.retailSale = await addSale({ customerId: ids.retailCustomer, saleType: "Retail", totalAmount: 1200, discount: 100 });
      await addSaleItem(ids.retailSale, ids.productA, ids.unitAPiece, 2, 500); // 1,000 gross
      await addSaleItem(ids.retailSale, ids.productB, ids.unitBPiece, 3, 100); // 300 gross

      ids.wholesaleSaleA = await addSale({ customerId: ids.wholesaleCustomer, saleType: "Wholesale", totalAmount: 2000, discount: 400 });
      await addSaleItem(ids.wholesaleSaleA, ids.productA, ids.unitAPiece, 4, 500); // 2,000 gross
      await addSaleItem(ids.wholesaleSaleA, ids.productB, ids.unitBPiece, 1, 400); // 400 gross

      ids.wholesaleSaleB = await addSale({ customerId: ids.wholesaleCustomer, saleType: "Wholesale", totalAmount: 1000, discount: 400 });
      await addSaleItem(ids.wholesaleSaleB, ids.productA, ids.unitAPiece, 1, 500); // 500 gross
      await addSaleItem(ids.wholesaleSaleB, ids.productB, ids.unitBBox, 2, 450); // 900 gross

      async function addPayment(amount, status, referenceNo) {
        return insertOne(
          `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
           VALUES (?, ?, '2026-02-20 12:00:00', ?, 'Cash', ?, ?)`,
          [ids.wholesaleCustomer, ids.owner, amount, `${prefix}-${referenceNo}`, status],
          "payments",
        );
      }
      ids.paymentSplit = await addPayment(600, "Completed", "split-payment");
      ids.paymentSecond = await addPayment(300, "Completed", "second-payment");
      ids.paymentFailed = await addPayment(600, "Failed", "failed-payment");
      ids.paymentCancelled = await addPayment(500, "Cancelled", "cancelled-payment");

      async function allocate(paymentId, saleId, amount) {
        return insertOne(
          "INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)",
          [paymentId, saleId, amount, ids.owner], "allocations",
        );
      }
      await allocate(ids.paymentSplit, ids.wholesaleSaleA, 400);
      await allocate(ids.paymentSplit, ids.wholesaleSaleB, 200);
      await allocate(ids.paymentSecond, ids.wholesaleSaleB, 300);

      ids.return = await insertOne(
        `INSERT INTO sales_return (saleId, returnDate, reason, totalAmount, status, processedBy)
         VALUES (?, '2026-02-15 14:00:00', ?, 900, 'Completed', ?)`,
        [ids.wholesaleSaleA, `${prefix} partial return`, ids.owner], "returns",
      );
      async function addReturnItem(productId, productUnitId, unitPrice) {
        return insertOne(
          `INSERT INTO sales_return_item (returnId, productId, productUnitId, quantity, unitPrice, subtotal)
           VALUES (?, ?, ?, 1, ?, ?)`,
          [ids.return, productId, productUnitId, unitPrice, unitPrice], "returnItems",
        );
      }
      await addReturnItem(ids.productA, ids.unitAPiece, 500);
      await addReturnItem(ids.productB, ids.unitBPiece, 400);

      async function addInventory(productId, productUnitId, warehouseId, quantity, reorderLevel) {
        return insertOne(
          `INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [productId, warehouseId, productUnitId, quantity, reorderLevel, ids.owner], "inventories",
        );
      }
      ids.inventoryAPieceMain = await addInventory(ids.productA, ids.unitAPiece, ids.mainWarehouse, 9, 12);
      await addInventory(ids.productA, ids.unitAPiece, ids.externalWarehouse, 9, 2);
      await addInventory(ids.productB, ids.unitBPiece, ids.mainWarehouse, 17, 10);
      await addInventory(ids.productB, ids.unitBPiece, ids.externalWarehouse, 5, 4);
      await addInventory(ids.productB, ids.unitBBox, ids.mainWarehouse, 10, 8);
      await addInventory(ids.productC, ids.unitCPiece, ids.mainWarehouse, 0, 3);
      await addInventory(ids.productC, ids.unitCPiece, ids.externalWarehouse, 0, 2);

      async function addMovement(inventoryId, productId, productUnitId, warehouseId, quantityDelta, quantityAfter, movementType, createdAt) {
        return insertOne(
          `INSERT INTO inventory_movement
             (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdAt, createdBy)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter,
            movementType, `${prefix} audit fixture`, createdAt, ids.owner], "movements",
        );
      }
      await addMovement(ids.inventoryAPieceMain, ids.productA, ids.unitAPiece, ids.mainWarehouse, 12, 12, "Initial Stock", "2025-12-31 10:00:00");
      await addMovement(ids.inventoryAPieceMain, ids.productA, ids.unitAPiece, ids.mainWarehouse, 3, 15, "Purchase", "2026-01-10 10:00:00");
      await addMovement(ids.inventoryAPieceMain, ids.productA, ids.unitAPiece, ids.mainWarehouse, -7, 8, "Sale", "2026-02-10 11:00:00");
      await addMovement(ids.inventoryAPieceMain, ids.productA, ids.unitAPiece, ids.mainWarehouse, 1, 9, "Return", "2026-02-15 14:05:00");
      const inventoryBPieceMain = ids.inventories[2];
      await addMovement(inventoryBPieceMain, ids.productB, ids.unitBPiece, ids.mainWarehouse, 20, 20, "Initial Stock", "2025-12-31 10:00:00");
      await addMovement(inventoryBPieceMain, ids.productB, ids.unitBPiece, ids.mainWarehouse, -4, 16, "Sale", "2026-02-10 11:00:00");
      await addMovement(inventoryBPieceMain, ids.productB, ids.unitBPiece, ids.mainWarehouse, 1, 17, "Return", "2026-02-15 14:05:00");
      const inventoryBBoxMain = ids.inventories[4];
      await addMovement(inventoryBBoxMain, ids.productB, ids.unitBBox, ids.mainWarehouse, 12, 12, "Initial Stock", "2025-12-31 10:00:00");
      await addMovement(inventoryBBoxMain, ids.productB, ids.unitBBox, ids.mainWarehouse, -2, 10, "Sale", "2026-02-10 11:00:00");

      await connection.commit();
      fixtureCommitted = true;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }

  async function deleteCreatedRows(table, values) {
    if (!values.length) return;
    const idColumns = {
      sales_return_item: "returnItemId",
      sales_return: "returnId",
      payment_allocation: "allocationId",
      payment: "paymentId",
      sale_item: "saleItemId",
      sale: "saleId",
      inventory_movement: "movementId",
      inventory: "inventoryId",
      product_unit: "productUnitId",
      product: "productId",
      customer: "customerId",
      warehouse: "warehouseId",
      category: "categoryId",
      user: "userId",
    };
    const idColumn = idColumns[table];
    assert.ok(idColumn, `Refusing cleanup of unknown fixture table: ${table}`);
    const placeholders = values.map(() => "?").join(",");
    await connection.execute(`DELETE FROM \`${table}\` WHERE \`${idColumn}\` IN (${placeholders})`, values);
  }

  async function cleanupFixture() {
    if (!fixtureCommitted || !fixture) return;
    await verifyTestDatabase();
    const { ids } = fixture;
    await connection.beginTransaction();
    try {
      await deleteCreatedRows("sales_return_item", ids.returnItems);
      await deleteCreatedRows("sales_return", ids.returns);
      await deleteCreatedRows("payment_allocation", ids.allocations);
      await deleteCreatedRows("payment", ids.payments);
      await deleteCreatedRows("sale_item", ids.saleItems);
      await deleteCreatedRows("sale", ids.sales);
      await deleteCreatedRows("inventory_movement", ids.movements);
      await deleteCreatedRows("inventory", ids.inventories);
      await deleteCreatedRows("product_unit", ids.units);
      await deleteCreatedRows("product", ids.products);
      await deleteCreatedRows("customer", ids.customers);
      await deleteCreatedRows("warehouse", ids.warehouses);
      await deleteCreatedRows("category", ids.categories);
      await deleteCreatedRows("user", ids.users);
      await connection.commit();
      fixtureCommitted = false;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }

  function token(userId) {
    return jwt.sign({ userId }, TEST_JWT_SECRET, { expiresIn: "5m" });
  }

  async function getReport(path, userId = fixture.ids.owner) {
    const headers = userId === null ? {} : { Authorization: `Bearer ${token(userId)}` };
    return fetch(`${baseUrl}/api/reports/${path}`, { headers });
  }

  async function responseBody(response) {
    return response.json();
  }

  describe("report financial reconciliation (isolated tun_pipe_shop_http_regression_20261031_sandbox fixtures)", () => {
    before(async () => {
      const host = process.env.DB_HOST || "localhost";
      assert.ok(allowedHosts.has(host), `Refusing non-local DB host ${host}`);
      connection = await mysql.createConnection({
        host,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: TEST_DB_NAME,
      });
      await verifyTestDatabase();
      await seedFixture();
      server = app.listen(0, "127.0.0.1");
      await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      try {
        await cleanupFixture();
      } finally {
        if (connection) await connection.end();
        await applicationPool.end();
      }
    });

    it("reconciles Sales Summary with Retail plus Wholesale totals, independent of pagination", async () => {
      const query = new URLSearchParams({
        startDate: "2026-02-01", endDate: "2026-02-28", search: fixture.prefix,
        page: "1", pageSize: "1",
      });
      const firstResponse = await getReport(`sales?${query}`);
      assert.strictEqual(firstResponse.status, 200);
      const first = await responseBody(firstResponse);
      assert.strictEqual(first.sales.length, 1);
      assert.deepStrictEqual(first.summary, { totalCount: 3, totalAmount: 4200 });
      assert.strictEqual(first.pagination.totalItems, 3);
      assert.strictEqual(first.pagination.totalPages, 3);
      assert.strictEqual(Number(first.dailyTotals[0].totalAmount), 4200);

      query.set("page", "2");
      const second = await responseBody(await getReport(`sales?${query}`));
      assert.strictEqual(second.sales.length, 1);
      assert.deepStrictEqual(second.summary, first.summary);
      assert.strictEqual(second.pagination.totalItems, first.pagination.totalItems);
    });

    it("reconciles Retail and Wholesale voucher totals, discounts, allocations, and returns", async () => {
      const common = new URLSearchParams({
        startDate: "2026-02-01", endDate: "2026-02-28", search: fixture.prefix, status: "Completed",
      });
      const retail = await responseBody(await getReport(`retail-sales?${common}`));
      assert.strictEqual(retail.sales.length, 1);
      assert.strictEqual(Number(retail.sales[0].totalAmount), 1200);
      assert.strictEqual(Number(retail.sales[0].discount), 100);
      assert.strictEqual(retail.summary.totalAmount, 1200);

      const wholesale = await responseBody(await getReport(`wholesale-sales?${common}`));
      assert.strictEqual(wholesale.sales.length, 2);
      assert.strictEqual(wholesale.summary.totalAmount, 3000);
      const saleA = wholesale.sales.find((row) => Number(row.saleId) === fixture.ids.wholesaleSaleA);
      const saleB = wholesale.sales.find((row) => Number(row.saleId) === fixture.ids.wholesaleSaleB);
      assert.deepStrictEqual(
        [Number(saleA.totalAmount), Number(saleA.totalPaid), Number(saleA.outstandingBalance)],
        [2000, 400, 700],
      );
      assert.deepStrictEqual(
        [Number(saleB.totalAmount), Number(saleB.totalPaid), Number(saleB.outstandingBalance)],
        [1000, 500, 500],
      );
    });

    it("counts one split payment once and excludes failed/cancelled payments from collections", async () => {
      const query = new URLSearchParams({
        startDate: "2026-02-01", endDate: "2026-02-28", search: fixture.prefix,
      });
      const data = await responseBody(await getReport(`customer-payments?${query}`));
      assert.strictEqual(data.payments.length, 4);
      assert.strictEqual(data.summary.totalCount, 4);
      assert.strictEqual(data.summary.totalAmount, 900);
      assert.strictEqual(data.dailyTotals.length, 1);
      assert.strictEqual(data.dailyTotals[0].totalAmount, 900);
      assert.deepStrictEqual(
        data.payments.reduce((totals, payment) => {
          totals[payment.status] = (totals[payment.status] || 0) + Number(payment.amount);
          return totals;
        }, {}),
        { Completed: 900, Failed: 600, Cancelled: 500 },
      );

      const failedOnly = await responseBody(await getReport(`customer-payments?${new URLSearchParams({ ...Object.fromEntries(query), status: "Failed" })}`));
      assert.strictEqual(failedOnly.payments.length, 1);
      assert.strictEqual(failedOnly.summary.totalAmount, 0);
      assert.deepStrictEqual(failedOnly.dailyTotals, []);
    });

    it("reconciles customer outstanding balances with wholesale sales, completed payments, and returns", async () => {
      const query = new URLSearchParams({ search: fixture.prefix });
      const data = await responseBody(await getReport(`outstanding-balances?${query}`));
      const wholesaleCustomer = data.customers.find((row) => Number(row.customerId) === fixture.ids.wholesaleCustomer);
      assert.ok(wholesaleCustomer);
      assert.deepStrictEqual(
        [Number(wholesaleCustomer.totalSales), Number(wholesaleCustomer.totalPayments), Number(wholesaleCustomer.totalReturns), Number(wholesaleCustomer.outstandingBalance)],
        [3000, 900, 900, 1200],
      );
      assert.strictEqual(data.customers.some((row) => Number(row.customerId) === fixture.ids.retailCustomer), false);
    });

    it("reconciles return item lines to the header total without repeating the header amount", async () => {
      const query = new URLSearchParams({
        startDate: "2026-02-01", endDate: "2026-02-28", search: fixture.prefix, status: "Completed",
      });
      const data = await responseBody(await getReport(`sales-returns?${query}`));
      assert.strictEqual(data.returns.length, 2);
      assert.deepStrictEqual(data.returns.map((row) => Number(row.totalAmount)).sort((a, b) => a - b), [400, 500]);
      assert.strictEqual(data.returns.reduce((sum, row) => sum + Number(row.totalAmount), 0), 900);
    });

    it("keeps Product Sales values separated by unit and labels them as gross line value", async () => {
      const query = new URLSearchParams({
        startDate: "2026-02-01", endDate: "2026-02-28", search: fixture.prefix,
      });
      const data = await responseBody(await getReport(`product-sales?${query}`));
      assert.strictEqual(data.summary.productCount, 2);
      assert.strictEqual(data.summary.totalValue, 5100);
      assert.strictEqual(Object.hasOwn(data.summary, "totalQuantity"), false);
      assert.deepStrictEqual(
        data.products.map((row) => [row.productName, row.unit, Number(row.totalQuantity), Number(row.totalValue)]),
        [
          [fixture.names.productA, "Piece", 7, 3500],
          [fixture.names.productB, "Box", 2, 900],
          [fixture.names.productB, "Piece", 4, 700],
        ].sort((left, right) => right[3] - left[3]),
      );
    });

    it("reconciles inventory rows and preserves the existing cross-warehouse stock status rule", async () => {
      const inventoryParams = new URLSearchParams({ productId: fixture.ids.productA, warehouseId: fixture.ids.mainWarehouse });
      const inventory = await responseBody(await getReport(`inventory?${inventoryParams}`));
      assert.strictEqual(inventory.inventory.length, 1);
      assert.strictEqual(Number(inventory.inventory[0].quantity), 9);
      // The shared inventory SQL calculates status from 9 + 9 across both warehouses (18 > max reorder 12).
      assert.strictEqual(inventory.inventory[0].stockStatus, "Available");

      const low = await responseBody(await getReport(`low-stock?${inventoryParams}`));
      assert.strictEqual(low.lowStock.length, 0);
      const warehouseStock = await responseBody(await getReport("warehouse-stock"));
      const fixtureRows = warehouseStock.stock.filter((row) => [fixture.ids.productA, fixture.ids.productB, fixture.ids.productC].includes(Number(row.productId)));
      assert.strictEqual(fixtureRows.length, 5);
      const outParams = new URLSearchParams({ productId: fixture.ids.productC, warehouseId: fixture.ids.mainWarehouse });
      const out = await responseBody(await getReport(`out-of-stock?${outParams}`));
      assert.strictEqual(out.outOfStock.length, 1);
      assert.strictEqual(out.summary.itemCount, 1);
    });

    it("reconciles movement date ranges, type totals, and current inventory balances", async () => {
      const allParams = new URLSearchParams({ startDate: "2026-01-01", endDate: "2026-02-28", search: fixture.prefix, limit: "100", offset: "0" });
      const data = await responseBody(await getReport(`stock-movements?${allParams}`));
      assert.strictEqual(data.movements.length, 6);
      assert.strictEqual(data.pagination.totalItems, 6);
      assert.deepStrictEqual(
        Object.fromEntries(data.movementTypeTotals.map((row) => [row.movementType, row.movementCount])),
        { Purchase: 1, Return: 2, Sale: 3 },
      );

      const oneDay = new URLSearchParams({
        startDate: "2026-01-10", endDate: "2026-01-10", productId: fixture.ids.productA, limit: "25", offset: "0",
      });
      const daily = await responseBody(await getReport(`stock-movements?${oneDay}`));
      assert.strictEqual(daily.movements.length, 1);
      assert.strictEqual(daily.movements[0].movementType, "Purchase");

      const inventory = await responseBody(await getReport(`inventory?${new URLSearchParams({ productId: fixture.ids.productA, warehouseId: fixture.ids.mainWarehouse })}`));
      assert.strictEqual(Number(inventory.inventory[0].quantity), 9);
      assert.strictEqual(Number(data.movements.find((row) => row.movementType === "Return" && Number(row.productId) === fixture.ids.productA).quantityAfter), 9);
    });

    it("enforces Owner access and rejects unauthorized or invalid-date requests", async () => {
      assert.strictEqual((await getReport("sales", fixture.ids.staff)).status, 403);
      assert.strictEqual((await getReport("sales", null)).status, 401);
      assert.strictEqual((await getReport("sales?startDate=2026-02-30")).status, 400);
    });

    it("resolves customer and product names through their existing searchable list APIs", async () => {
      const headers = { Authorization: `Bearer ${token(fixture.ids.owner)}` };
      const customerParams = new URLSearchParams({ search: fixture.prefix, page: "1", pageSize: "100" });
      const customersResponse = await fetch(`${baseUrl}/api/customers?${customerParams}`, { headers });
      assert.strictEqual(customersResponse.status, 200);
      const customers = await responseBody(customersResponse);
      assert.ok(customers.customers.some((row) => Number(row.customerId) === fixture.ids.wholesaleCustomer && row.customerName === fixture.names.wholesaleCustomer));
      assert.strictEqual(customers.pagination.totalItems, 2);

      const productParams = new URLSearchParams({ search: `${fixture.prefix}-Pipe`, page: "1", pageSize: "100" });
      const productsResponse = await fetch(`${baseUrl}/api/products?${productParams}`, { headers });
      assert.strictEqual(productsResponse.status, 200);
      const products = await responseBody(productsResponse);
      assert.strictEqual(products.pagination.totalItems, 3);
      assert.ok(products.products.some((row) => Number(row.productId) === fixture.ids.productA && row.productName === fixture.names.productA));

      const warehousesResponse = await fetch(`${baseUrl}/api/warehouses`, { headers });
      assert.strictEqual(warehousesResponse.status, 200);
      const warehouses = await responseBody(warehousesResponse);
      assert.ok(warehouses.warehouses.some((row) => Number(row.warehouseId) === fixture.ids.mainWarehouse && row.warehouseName === fixture.names.mainWarehouse));

      const categoriesResponse = await fetch(`${baseUrl}/api/categories`, { headers });
      assert.strictEqual(categoriesResponse.status, 200);
      const categories = await responseBody(categoriesResponse);
      assert.ok(categories.categories.some((row) => Number(row.categoryId) === fixture.ids.category && row.categoryName === `${fixture.prefix}-category`));
    });

    it("serves all dashboard chart datasets at the aggregate dashboard endpoint", async () => {
      const headers = { Authorization: `Bearer ${token(fixture.ids.owner)}` };
      const response = await fetch(`${baseUrl}/api/dashboard?month-limit=12&product-limit=10`, { headers });
      assert.strictEqual(response.status, 200);
      const dashboard = await responseBody(response);
      assert.ok(dashboard.stockByStatus.some((row) => Number(row.itemCount) > 0));
      assert.ok(dashboard.stockByWarehouse.some((row) => Number(row.inventoryRecords) > 0));
      assert.ok(dashboard.monthlySales.some((row) => String(row.month).startsWith("2026-02")));
      assert.ok(dashboard.topProducts.some((row) => Number(row.productId) === fixture.ids.productA && Number(row.totalValue) > 0));
    });
  });

}
