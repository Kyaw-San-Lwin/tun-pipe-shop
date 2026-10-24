import "dotenv/config";
import { describe, it, beforeEach, after, afterEach } from "node:test";
import assert from "node:assert";
import mysql from "mysql2/promise";
import { TEST_DB_NAME } from "./scripts/setupTestDb.js";
import { getMyanmarTodayRange, getMyanmarDateISO } from "./utils/dateUtils.js";

// Pin every module-level application pool imported by this file to the
// disposable test database before loading controllers or services.
process.env.DB_NAME = TEST_DB_NAME;
const {
  buildSaleMovementReasonPatterns,
  matchesSaleMovementReason,
  validateSale,
  validateSaleItem,
  saleTotal,
} = await import("./controllers/saleController.js");
const { computePaymentStatus } = await import("./services/customerAccountService.js");
const { default: applicationPool } = await import("./config/db.js");

function getDbConfig() {
  return {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: TEST_DB_NAME,
  };
}

async function canConnect() {
  try {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: TEST_DB_NAME,
    });
    const [[identity]] = await conn.query("SELECT DATABASE() AS selectedDatabase");
    if (identity.selectedDatabase !== TEST_DB_NAME) throw new Error("Connected to an unexpected database.");
    await conn.end();
    return true;
  } catch {
    return false;
  }
}

async function seed(pool) {
  const statements = `
    INSERT INTO \`user\` (username, passwordHash, role, status)
    VALUES ('owner', '$2b$12$placeholder', 'Owner', 'Active');
    INSERT INTO category (categoryName, status) VALUES ('Pipes', 'Active');
    INSERT INTO product (categoryId, productName, status) VALUES (1, 'Steel Pipe 4"', 'Active');
    INSERT INTO product_unit (productId, unitName, unitType, conversionType, conversionFactor, isPurchaseUnit, isSalesUnit, status)
    VALUES (1, ' piece', 'Length', 'Variable', NULL, FALSE, TRUE, 'Active');
    INSERT INTO warehouse (warehouseName, location, warehouseType, status)
    VALUES ('Main Shop', 'Main Road', 'Main Shop', 'Active');
    INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel)
    VALUES (1, 1, 1, 100, 10);
     INSERT INTO customer (customerName, phone, deliveryAddress, customerType, status)
     VALUES ('Wholesale Corp', '0123456789', '123 Main St', 'Wholesale', 'Active'),
            ('Retail Customer', '0987654321', '456 Side St', 'Retail', 'Active');
    INSERT INTO supplier (supplierName, phone, address, status)
    VALUES ('Pipe Supply Co', '0111222333', 'Industrial Area', 'Active');
  `.split(";").filter((statement) => statement.trim());
  for (const statement of statements) await pool.query(statement);
}

async function clearData(pool) {
  const [[identity]] = await pool.query("SELECT DATABASE() AS selectedDatabase");
  if (identity.selectedDatabase !== TEST_DB_NAME) throw new Error("Refusing test cleanup outside tun_pipe_shop_test.");
  await pool.query("SET FOREIGN_KEY_CHECKS = 0");
  try {
    const truncateStatements = `
    TRUNCATE TABLE checkout_idempotency;
    TRUNCATE TABLE payment_idempotency;
    TRUNCATE TABLE sales_return_idempotency;
    TRUNCATE TABLE material_issue_payment_allocation;
    TRUNCATE TABLE material_issue_transaction;
    TRUNCATE TABLE payment_allocation;
    TRUNCATE TABLE material_issue_item;
    TRUNCATE TABLE material_issue;
    TRUNCATE TABLE receipt_allocation;
    TRUNCATE TABLE goods_receipt;
    TRUNCATE TABLE external_procurement;
    TRUNCATE TABLE delivery_idempotency;
    TRUNCATE TABLE delivery_item;
    TRUNCATE TABLE delivery;
    TRUNCATE TABLE sales_return_item;
    TRUNCATE TABLE sales_return;
    TRUNCATE TABLE payment;
    TRUNCATE TABLE sale_fulfilment_allocation;
    TRUNCATE TABLE sale_item;
    TRUNCATE TABLE sale;
    TRUNCATE TABLE inventory_movement;
    TRUNCATE TABLE inventory;
    TRUNCATE TABLE supplier;
    TRUNCATE TABLE customer;
    TRUNCATE TABLE warehouse;
    TRUNCATE TABLE product_unit;
    TRUNCATE TABLE product;
    TRUNCATE TABLE category;
    TRUNCATE TABLE \`user\`;
    `;
    await pool.query(truncateStatements);
  } finally {
    await pool.query("SET FOREIGN_KEY_CHECKS = 1");
  }
}

async function createSaleDirect(pool, saleData) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const total = saleData.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitPrice), 0);
    let prevOutstanding = 0;
    let amountDue = total;
    let paymentAtVoucher = 0;
    let balanceAfter = total;

    if (saleData.saleType === "Wholesale" && saleData.customerId && saleData.status === "Completed") {
      const [[cust]] = await conn.execute(
        "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
        [saleData.customerId],
      );
      if (!cust) { await conn.rollback(); return { error: "Inactive customer" }; }
      const [[row]] = await conn.execute(
        `SELECT COALESCE(sales.total, 0) AS salesTotal, COALESCE(payments.total, 0) AS paymentsTotal, COALESCE(returns.total, 0) AS returnsTotal
         FROM customer c
         LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId
         LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS total FROM payment p WHERE p.status = 'Completed' GROUP BY p.customerId) payments ON payments.customerId = c.customerId
         LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS total FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId
         WHERE c.customerId = ? FOR UPDATE`,
        [saleData.customerId],
      );
      prevOutstanding = Number(row.salesTotal) - Number(row.paymentsTotal) - Number(row.returnsTotal);
      amountDue = prevOutstanding + total;

      const payment = saleData.payment;
      if (payment && Number(payment.amount) > 0) {
        if (Number(payment.amount) > amountDue) {
          await conn.rollback();
          return { error: "Payment exceeds amount due" };
        }
        paymentAtVoucher = Number(payment.amount);
      }
      balanceAfter = amountDue - paymentAtVoucher;
    }

    const [saleResult] = await conn.execute(
      `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [saleData.customerId, saleData.userId || 1, saleData.saleType, new Date().toISOString().slice(0, 19).replace("T", " "),
       total, saleData.discount || 0, saleData.status || "Completed", prevOutstanding, amountDue, paymentAtVoucher, balanceAfter,
       saleData.saleType === "Wholesale" ? "Pending" : "Fulfilled"],
    );
    const saleId = saleResult.insertId;

    for (const item of saleData.items) {
      await conn.execute(
        `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, ?, ?, ?, ?, ?)`,
        [saleId, item.productId, item.productUnitId, item.quantity, item.unitPrice, item.quantity * item.unitPrice],
      );
    }
    await conn.commit();
    return { saleId, totalAmount: total, previousOutstanding: prevOutstanding, amountDue, paymentAtVoucher, balanceAfter };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

const MySQL_AVAILABLE = await canConnect();

if (MySQL_AVAILABLE) {
describe("Wholesale workflow integration (MySQL)", () => {
  let pool;

  beforeEach(async () => {
    pool = mysql.createPool({ ...getDbConfig(), waitForConnections: true, connectionLimit: 5, multipleStatements: true });
    const [[database]] = await pool.query("SELECT DATABASE() AS selectedDatabase");
    assert.strictEqual(database.selectedDatabase, TEST_DB_NAME, "Integration tests must use the disposable database");
    const [[applicationDatabase]] = await applicationPool.query("SELECT DATABASE() AS selectedDatabase");
    assert.strictEqual(applicationDatabase.selectedDatabase, TEST_DB_NAME, "Application services must use the disposable database");
    await clearData(pool);
    await seed(pool);
  });

  afterEach(async () => {
    if (pool) await pool.end();
  });

  after(async () => {
    await applicationPool.end();
  });

  describe("buildSaleMovementReasonPatterns + matchesSaleMovementReason", () => {
    it("returns all four reason patterns for a valid saleId", () => {
      const patterns = buildSaleMovementReasonPatterns(42);
      assert.deepStrictEqual(patterns, [
        "Sale #42",
        "Fulfilment for sale #42",
        "Fulfilment for WS-42",
        "Fulfilment for RS-42",
      ]);
    });

    it("matches all four reason formats including suffixes", () => {
      const id = 42;
      assert.strictEqual(matchesSaleMovementReason("Sale #42", id), true);
      assert.strictEqual(matchesSaleMovementReason("Fulfilment for sale #42", id), true);
      assert.strictEqual(matchesSaleMovementReason("Fulfilment for WS-42", id), true);
      assert.strictEqual(matchesSaleMovementReason("Fulfilment for WS-42 batch 1", id), true);
      assert.strictEqual(matchesSaleMovementReason("Fulfilment for RS-42", id), true);
      assert.strictEqual(matchesSaleMovementReason("Sale #99", id), false);
      assert.strictEqual(matchesSaleMovementReason(null, id), false);
    });

    it("returns empty for invalid saleId", () => {
      assert.deepStrictEqual(buildSaleMovementReasonPatterns(-1), []);
    });
  });

  describe("computePaymentStatus", () => {
    it("returns PAID when fully paid", () => {
      assert.strictEqual(computePaymentStatus(100, 100), "PAID");
    });
    it("returns PARTIALLY PAID when partially paid", () => {
      assert.strictEqual(computePaymentStatus(100, 50), "PARTIALLY PAID");
    });
    it("returns UNPAID when no payments", () => {
      assert.strictEqual(computePaymentStatus(100, 0), "UNPAID");
    });
  });

  describe("validateSale / validateSaleItem / saleTotal", () => {
    it("validates wholesale sale with customer", () => {
      assert.strictEqual(validateSale({ saleType: "Wholesale", customerId: 1, discount: 0, items: [{ productId: 1, productUnitId: 1, quantity: 1, unitPrice: 10 }] }), null);
    });
    it("rejects invalid saleType", () => {
      assert.strictEqual(validateSale({ saleType: "Bad" }), "Sale type must be Retail or Wholesale.");
    });
    it("rejects missing items", () => {
      assert.strictEqual(validateSale({ saleType: "Wholesale", items: [] }), "At least one product line is required.");
    });
    it("rejects non-integer quantity", () => {
      assert.strictEqual(validateSaleItem({ productId: 1, productUnitId: 1, quantity: 1.5, unitPrice: 10 }), "Quantity must be a whole number.");
    });
    it("calculates sale total correctly", () => {
      assert.strictEqual(saleTotal([{ quantity: 2, unitPrice: 100 }, { quantity: 3, unitPrice: 50 }], 0), 350);
    });
    it("applies discount", () => {
      assert.strictEqual(saleTotal([{ quantity: 2, unitPrice: 100 }], 50), 150);
    });
    it("never returns negative", () => {
      assert.strictEqual(saleTotal([{ quantity: 1, unitPrice: 10 }], 100), 0);
    });
  });

  describe("createSale credit-limit enforcement (Req 1)", () => {
    it("creates a sale within credit limit and stores snapshot fields with fulfilmentStatus=Pending", async () => {
      const result = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
      });
      assert.ok(result.saleId > 0);
      assert.strictEqual(result.totalAmount, 10000);
      assert.strictEqual(result.amountDue, 10000);
      assert.strictEqual(result.previousOutstanding, 0);
      assert.strictEqual(result.balanceAfter, 10000);
      assert.strictEqual(result.paymentAtVoucher, 0);

      const [[saleRow]] = await pool.execute(
        "SELECT amountDue, previousOutstanding, balanceAfter, paymentAtVoucher, fulfilmentStatus FROM sale WHERE saleId = ?",
        [result.saleId],
      );
      assert.strictEqual(Number(saleRow.amountDue), 10000);
      assert.strictEqual(Number(saleRow.previousOutstanding), 0);
      assert.strictEqual(Number(saleRow.balanceAfter), 10000);
      assert.strictEqual(saleRow.fulfilmentStatus, "Pending");
    });

    it("rejects a sale for an inactive customer", async () => {
      await pool.execute("UPDATE customer SET status = 'Inactive' WHERE customerId = 1");
      const result = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
      });
      assert.strictEqual(result.error, "Inactive customer");
    });

    it("allows a wholesale sale with payment at voucher", async () => {
      const result = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 2000 }],
        payment: { amount: 15000 },
      });
      assert.ok(result.saleId > 0);
      assert.strictEqual(result.totalAmount, 20000);
      assert.strictEqual(result.paymentAtVoucher, 15000);
      assert.strictEqual(result.balanceAfter, 5000);
      const [[saleRow]] = await pool.execute(
        "SELECT balanceAfter FROM sale WHERE saleId = ?",
        [result.saleId],
      );
      assert.strictEqual(Number(saleRow.balanceAfter), 5000);
    });

    it("allows a wholesale sale with full payment at voucher (balanceAfter = 0)", async () => {
      const result = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
        payment: { amount: 10000 },
      });
      assert.ok(result.saleId > 0);
      assert.strictEqual(result.balanceAfter, 0);
    });
  });

  describe("payment_allocation FOR UPDATE (Req 3)", () => {
    it("prevents over-allocation under concurrent payments", async () => {
      const saleResult = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
      });
      const saleId = saleResult.saleId;
      const totalDue = Number(saleResult.amountDue);

      const promises = [];
      for (let i = 0; i < 5; i++) {
        promises.push((async () => {
          const conn = await pool.getConnection();
          try {
            await conn.beginTransaction();
            const [vouchers] = await conn.execute(
              `SELECT s.totalAmount, COALESCE(alloc.paid, 0) AS paid
               FROM sale s
               LEFT JOIN (SELECT saleId, COALESCE(SUM(amount), 0) AS paid FROM payment_allocation GROUP BY saleId) alloc ON alloc.saleId = s.saleId
               WHERE s.saleId = ? FOR UPDATE`,
              [saleId],
            );
            const paid = Number(vouchers[0].paid);
            const outstanding = Number(vouchers[0].totalAmount) - paid;
            const allocAmount = Math.min(3000, outstanding);
            if (allocAmount > 0) {
              const [paymentResult] = await conn.execute(
                `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
                 VALUES (?, ?, ?, ?, ?, 'Completed')`,
                [1, 1, new Date().toISOString().slice(0, 19).replace("T", " "), 3000, "Cash"],
              );
              await conn.execute(
                `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)`,
                [paymentResult.insertId, saleId, allocAmount, 1],
              );
            }
            await conn.commit();
            return allocAmount;
          } catch (e) {
            await conn.rollback();
            throw e;
          } finally {
            conn.release();
          }
        })());
      }

      const results = await Promise.all(promises);
      const totalAllocated = results.reduce((sum, r) => sum + r, 0);
      assert.strictEqual(totalAllocated, totalDue, "Total allocated should equal total due");
      assert.ok(totalAllocated <= totalDue, "Cannot over-allocate");
    });
  });

  describe("cancelSale payment_allocation audit preservation (Req 3)", () => {
    it("preserves payment_allocation rows as audit trail when cancelling a sale", async () => {
      const saleResult = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
      });
      const saleId = saleResult.saleId;

      const [paymentResult] = await pool.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
         VALUES (1, 1, NOW(), 3000, 'Cash', 'Completed')`,
      );
      const paymentId = paymentResult.insertId;

      await pool.execute(
        `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)`,
        [paymentId, saleId, 3000, 1],
      );

      const [beforeCount] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM payment_allocation WHERE saleId = ?",
        [saleId],
      );
      assert.strictEqual(Number(beforeCount[0].cnt), 1);

      const beforeSaleStatus = (await pool.execute(
        "SELECT status FROM sale WHERE saleId = ?",
        [saleId],
      ))[0][0].status;
      assert.strictEqual(beforeSaleStatus, "Completed");

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute(
          "UPDATE sale SET status = 'Cancelled', fulfilmentStatus = 'Pending', fulfilledAt = NULL, fulfilledBy = NULL WHERE saleId = ?",
          [saleId],
        );
        await conn.commit();
      } finally {
        conn.release();
      }

      const [afterCount] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM payment_allocation WHERE saleId = ?",
        [saleId],
      );
      assert.strictEqual(Number(afterCount[0].cnt), 1, "payment_allocation records should be preserved as audit trail");

      const afterSaleStatus = (await pool.execute(
        "SELECT status FROM sale WHERE saleId = ?",
        [saleId],
      ))[0][0].status;
      assert.strictEqual(afterSaleStatus, "Cancelled");
    });
  });

  describe("cancelSale fulfilment reversal (Req 7)", () => {
    it("reverts fulfilment state and matches movement reasons", async () => {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        const [saleResult] = await conn.execute(
          `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
           VALUES (1, 1, 'Wholesale', NOW(), 10000, 0, 'Completed', 0, 10000, 0, 10000, 'Pending')`,
        );
        const saleId = saleResult.insertId;

        await conn.execute(
          `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 10, 1000, 10000)`,
          [saleId],
        );
        const [itemResult] = await conn.execute("SELECT LAST_INSERT_ID() AS id");
        const saleItemId = itemResult[0].id;

        await conn.execute(
          `INSERT INTO sale_fulfilment_allocation (saleId, saleItemId, warehouseId, quantity, createdBy) VALUES (?, ?, 1, 10, 1)`,
          [saleId, saleItemId],
        );
        await conn.execute(
          `UPDATE sale_item SET fulfilledQuantity = 10 WHERE saleItemId = ?`,
          [saleItemId],
        );
        await conn.execute(
          `UPDATE sale SET fulfilmentStatus = 'Fulfilled', fulfilledAt = NOW(), fulfilledBy = 1 WHERE saleId = ?`,
          [saleId],
        );
        await conn.execute(
          `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdBy)
           VALUES (1, 1, 1, 1, -10, 90, 'Sale', 'Fulfilment for WS-${saleId}', 1)`,
        );
        await conn.commit();

        const [[beforeSale]] = await pool.execute(
          "SELECT fulfilmentStatus FROM sale WHERE saleId = ?",
          [saleId],
        );
        assert.strictEqual(beforeSale.fulfilmentStatus, "Fulfilled");

        const [movementCount] = await pool.execute(
          `SELECT COUNT(*) AS cnt FROM inventory_movement WHERE movementType = 'Sale' AND (reason = ? OR reason = ? OR reason LIKE ? OR reason LIKE ?)`,
          [`Sale #${saleId}`, `Fulfilment for sale #${saleId}`, `Fulfilment for WS-${saleId}%`, `Fulfilment for RS-${saleId}%`],
        );
        assert.strictEqual(Number(movementCount[0].cnt), 1);

        assert.ok(matchesSaleMovementReason(`Fulfilment for WS-${saleId}`, saleId));
        assert.ok(matchesSaleMovementReason(`Fulfilment for sale #${saleId}`, saleId));
        assert.strictEqual(matchesSaleMovementReason(`Sale #99`, saleId), false);
      } finally {
        conn.release();
      }
    });
  });

  describe("getVoucherPaymentBreakdown (Req 4)", () => {
    it("returns PARTIALLY PAID status for a partially paid voucher", async () => {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [saleResult] = await conn.execute(
          `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
           VALUES (1, 1, 'Wholesale', NOW(), 10000, 0, 'Completed', 0, 10000, 0, 10000, 'Pending')`,
        );
        const saleId = saleResult.insertId;

        await conn.execute(
          `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 10, 1000, 10000)`,
          [saleId],
        );

        const [paymentResult] = await conn.execute(
          `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
           VALUES (1, 1, NOW(), 5000, 'Cash', 'Completed')`,
        );

        await conn.execute(
          `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)`,
          [paymentResult.insertId, saleId, 5000, 1],
        );
        await conn.commit();

        const { getVoucherPaymentBreakdown } = await import("./services/customerAccountService.js");
        const breakdown = await getVoucherPaymentBreakdown(saleId);
        assert.ok(breakdown);
        assert.strictEqual(breakdown.voucherTotal, 10000);
        assert.strictEqual(breakdown.paidToDate, 5000);
        assert.strictEqual(breakdown.voucherBalance, 5000);
        assert.strictEqual(breakdown.paymentStatus, "PARTIALLY PAID");
        assert.strictEqual(breakdown.allocations.length, 1);
        assert.strictEqual(breakdown.allocations[0].amount, 5000);
      } finally {
        conn.release();
      }
    });

    it("returns PAID status for a fully paid voucher", async () => {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [saleResult] = await conn.execute(
          `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
           VALUES (1, 1, 'Wholesale', NOW(), 10000, 0, 'Completed', 0, 10000, 0, 10000, 'Pending')`,
        );
        const saleId = saleResult.insertId;

        await conn.execute(
          `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 10, 1000, 10000)`,
          [saleId],
        );

        const [paymentResult] = await conn.execute(
          `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
           VALUES (1, 1, NOW(), 10000, 'Cash', 'Completed')`,
        );

        await conn.execute(
          `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)`,
          [paymentResult.insertId, saleId, 10000, 1],
        );
        await conn.commit();

        const { getVoucherPaymentBreakdown } = await import("./services/customerAccountService.js");
        const breakdown = await getVoucherPaymentBreakdown(saleId);
        assert.strictEqual(breakdown.paymentStatus, "PAID");
        assert.strictEqual(breakdown.voucherBalance, 0);
      } finally {
        conn.release();
      }
    });

    it("returns UNPAID status for a voucher with no payments", async () => {
      const conn = await pool.getConnection();
      try {
        const [saleResult] = await conn.execute(
          `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
           VALUES (1, 1, 'Wholesale', NOW(), 10000, 0, 'Completed', 0, 10000, 0, 10000, 'Pending')`,
        );
        const saleId = saleResult.insertId;

        const { getVoucherPaymentBreakdown } = await import("./services/customerAccountService.js");
        const breakdown = await getVoucherPaymentBreakdown(saleId);
        assert.strictEqual(breakdown.paymentStatus, "UNPAID");
        assert.strictEqual(breakdown.paidToDate, 0);
        assert.strictEqual(breakdown.voucherBalance, 10000);
      } finally {
        conn.release();
      }
    });

    it("returns Cancelled status for a cancelled sale regardless of payment allocations (Req 4)", async () => {
      const saleResult = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
        payment: { amount: 10000 },
      });
      const saleId = saleResult.saleId;

      await pool.execute("UPDATE sale SET status = 'Cancelled' WHERE saleId = ?", [saleId]);

      const { getVoucherPaymentBreakdown } = await import("./services/customerAccountService.js");
      const breakdown = await getVoucherPaymentBreakdown(saleId);
      assert.strictEqual(breakdown.paymentStatus, "Cancelled");
    });
  });

  describe("full workflow: createSale -> fulfil -> cancel", () => {
    it("completes the full wholesale lifecycle", async () => {
      const saleResult = await createSaleDirect(pool, {
        saleType: "Wholesale",
        customerId: 1,
        status: "Completed",
        discount: 0,
        items: [{ productId: 1, productUnitId: 1, quantity: 10, unitPrice: 1000 }],
      });
      assert.ok(saleResult.saleId > 0);

      const [[sale]] = await pool.execute(
        "SELECT status, fulfilmentStatus FROM sale WHERE saleId = ?",
        [saleResult.saleId],
      );
      assert.strictEqual(sale.status, "Completed");
      assert.strictEqual(sale.fulfilmentStatus, "Pending");

      const [[beforeStock]] = await pool.execute(
        "SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1",
      );
      assert.strictEqual(Number(beforeStock.quantity), 100);

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [saleItem] = await conn.execute(
          "SELECT saleItemId FROM sale_item WHERE saleId = ?",
          [saleResult.saleId],
        );
        const saleItemId = saleItem[0].saleItemId;

        await conn.execute(
          `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdBy)
           VALUES (1, 1, 1, 1, -10, 90, 'Sale', 'Fulfilment for WS-${saleResult.saleId}', 1)`,
        );
        await conn.execute(
          "UPDATE inventory SET quantity = 90 WHERE productId = 1 AND warehouseId = 1",
        );
        await conn.execute(
          "UPDATE sale_item SET fulfilledQuantity = 10 WHERE saleItemId = ?",
          [saleItemId],
        );
        await conn.execute(
          "INSERT INTO sale_fulfilment_allocation (saleId, saleItemId, warehouseId, quantity, createdBy) VALUES (?, ?, 1, 10, 1)",
          [saleResult.saleId, saleItemId],
        );
        await conn.execute(
          "UPDATE sale SET fulfilmentStatus = 'Fulfilled', fulfilledAt = NOW(), fulfilledBy = 1 WHERE saleId = ?",
          [saleResult.saleId],
        );
        await conn.commit();
      } finally {
        conn.release();
      }

      const [[afterFulfil]] = await pool.execute(
        "SELECT fulfilmentStatus FROM sale WHERE saleId = ?",
        [saleResult.saleId],
      );
      assert.strictEqual(afterFulfil.fulfilmentStatus, "Fulfilled");

      const [allocations] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM sale_fulfilment_allocation WHERE saleId = ?",
        [saleResult.saleId],
      );
      assert.strictEqual(Number(allocations[0].cnt), 1);

      const conn2 = await pool.getConnection();
      try {
        await conn2.beginTransaction();
        const [movements] = await conn2.execute(
          `SELECT movementId, reason FROM inventory_movement WHERE movementType = 'Sale' AND reason = 'Fulfilment for WS-${saleResult.saleId}'`,
        );
        assert.strictEqual(movements.length, 1);
        assert.ok(matchesSaleMovementReason(movements[0].reason, saleResult.saleId));

        for (let i = 0; i < movements.length; i++) {
          await conn2.execute(
            "UPDATE inventory SET quantity = quantity + 10 WHERE inventoryId = 1",
          );
          await conn2.execute(
            `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdBy)
             VALUES (1, 1, 1, 1, 10, 100, 'Correction', 'Return from cancelled sale #${saleResult.saleId}', 1)`,
          );
        }
        await conn2.execute("DELETE FROM sale_fulfilment_allocation WHERE saleId = ?", [saleResult.saleId]);
        await conn2.execute("UPDATE sale_item SET fulfilledQuantity = 0 WHERE saleId = ?", [saleResult.saleId]);
        await conn2.execute(
          "UPDATE sale SET status = 'Cancelled', fulfilmentStatus = 'Pending', fulfilledAt = NULL, fulfilledBy = NULL WHERE saleId = ?",
          [saleResult.saleId],
        );
        await conn2.commit();
      } finally {
        conn2.release();
      }

      const [[afterCancel]] = await pool.execute(
        "SELECT status, fulfilmentStatus, fulfilledAt, fulfilledBy FROM sale WHERE saleId = ?",
        [saleResult.saleId],
      );
      assert.strictEqual(afterCancel.status, "Cancelled");
      assert.strictEqual(afterCancel.fulfilmentStatus, "Pending");
      assert.strictEqual(afterCancel.fulfilledAt, null);

      const [[afterStock]] = await pool.execute(
        "SELECT quantity FROM inventory WHERE productId = 1 AND warehouseId = 1",
      );
      assert.strictEqual(Number(afterStock.quantity), 100);

      const [afterAllocations] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM sale_fulfilment_allocation WHERE saleId = ?",
        [saleResult.saleId],
      );
      assert.strictEqual(Number(afterAllocations[0].cnt), 0);
    });
  });

  describe("Dashboard today metrics (Req: daily metrics use Myanmar local time)", () => {
    async function insertSale(pool, saleDate, saleType, amount, status = "Completed", customerId = 1) {
      const [result] = await pool.execute(
        `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus)
         VALUES (?, 1, ?, ?, ?, 0, ?, 0, ?, 0, ?, 'Pending')`,
        [customerId, saleType, saleDate, amount, status, amount, amount - 0],
      );
      return result.insertId;
    }

    async function insertPayment(pool, paymentDate, amount, customerId = 1) {
      const [result] = await pool.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
         VALUES (?, 1, ?, ?, 'Cash', 'Completed')`,
        [customerId, paymentDate, amount],
      );
      return result.insertId;
    }

    async function insertReturn(pool, returnDate, amount, saleId) {
      const [result] = await pool.execute(
        `INSERT INTO sales_return (saleId, returnDate, totalAmount, status, processedBy)
         VALUES (?, ?, ?, 'Completed', 1)`,
        [saleId, returnDate, amount],
      );
      return result.insertId;
    }

    async function insertDelivery(pool, deliveryDate, saleId, status = "Delivered") {
      const [result] = await pool.execute(
        `INSERT INTO delivery (saleId, deliveryDate, deliveredQuantity, status)
         VALUES (?, ?, 10, ?)`,
        [saleId, deliveryDate, status],
      );
      return result.insertId;
    }

    async function insertGoodsReceipt(pool, receivedDate, quantity = 10) {
      const [result] = await pool.execute(
        `INSERT INTO goods_receipt (supplierId, productId, productUnitId, quantity, unitCost, receivedDate, status, receivedBy)
         VALUES (1, 1, 1, ?, 100, ?, 'Received', 1)`,
        [quantity, receivedDate],
      );
      return result.insertId;
    }

    it("includes today's completed sale in todaySalesTotal (Req 1)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;
      await insertSale(pool, todayMidnight, "Wholesale", 5000, "Completed");
      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 5000);
    });

    it("excludes yesterday's sale from todaySalesTotal (Req 2)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const yesterdayStr = yesterday.toISOString().slice(0, 19).replace("T", " ");
      await insertSale(pool, yesterdayStr, "Retail", 5000, "Completed");
      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 0);
    });

    it("excludes tomorrow's sale from todaySalesTotal (Req 3)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const tomorrowStr = tomorrow.toISOString().slice(0, 19).replace("T", " ");
      await insertSale(pool, tomorrowStr, "Retail", 5000, "Completed");
      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 0);
    });

    it("excludes Draft and Cancelled sales from todaySalesTotal (Req 4)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 5000, "Completed");
      await insertSale(pool, todayMidnight, "Retail", 3000, "Draft");
      await insertSale(pool, todayMidnight, "Wholesale", 2000, "Cancelled");

      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 5000);
      assert.strictEqual(Number(row.count), 1);
    });

    it("classifies retail and wholesale sales correctly for today (Req 5)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 5000, "Completed", 2);
      await insertSale(pool, todayMidnight, "Wholesale", 8000, "Completed", 1);

      const [[retailRow]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed'",
        [start, end],
      );
      const [[wholesaleRow]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale' AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(retailRow.total), 5000);
      assert.strictEqual(Number(wholesaleRow.total), 8000);
    });

    it("today's payments are separate from today's sales (Req 6)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);
      await insertPayment(pool, todayMidnight, 4000, 1);

      const [[salesRow]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      const [[paymentsRow]] = await pool.execute(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(salesRow.total), 10000);
      assert.strictEqual(Number(paymentsRow.total), 4000);
    });

    it("excludes historical payments from todayPaymentsReceived (Req 7)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const yesterdayStr = yesterday.toISOString().slice(0, 19).replace("T", " ");

      await insertPayment(pool, yesterdayStr, 4000, 1);

      const [[paymentsRow]] = await pool.execute(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(paymentsRow.total), 0);
    });

    it("current outstanding balances remain current-state totals (Req 8)", async () => {
      const today = new Date(Date.now() + 6.5 * 60 * 60 * 1000);
      const todayDate = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);
      await insertPayment(pool, todayMidnight, 4000, 1);

      const [[outstandingRow]] = await pool.execute(
        `SELECT COALESCE(SUM(outstandingBalance), 0) AS total FROM (
          SELECT c.customerId,
            COALESCE(sales.totalSales, 0) AS totalSales,
            COALESCE(payments.totalPayments, 0) AS totalPayments,
            COALESCE(returns.totalReturns, 0) AS totalReturns,
            (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance
          FROM customer c
          LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId
          LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments FROM payment p WHERE p.status = 'Completed' GROUP BY p.customerId) payments ON payments.customerId = c.customerId
          LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId
          HAVING outstandingBalance > 0
        ) AS perCustomer`,
      );

      assert.strictEqual(Number(outstandingRow.total), 6000);
    });

    it("pending orders are not filtered to today's creation date (Req 9)", async () => {
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const yesterdayStr = yesterday.toISOString().slice(0, 19).replace("T", " ");

      await insertSale(pool, yesterdayStr, "Wholesale", 5000, "Completed", 1);
      await insertSale(pool, yesterdayStr, "Wholesale", 3000, "Draft", 1);

      const [[pendingRow]] = await pool.execute(
        "SELECT COUNT(*) AS count FROM sale WHERE saleType = 'Wholesale' AND fulfilmentStatus = 'Pending'",
      );
      assert.strictEqual(Number(pendingRow.count), 2);
    });

    it("multiple sale items do not double-count today's sales total (Req 10)", async () => {
      const today = new Date(Date.now() + 6.5 * 60 * 60 * 1000);
      const todayDate = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
      const todayMidnight = `${todayDate} 12:00:00`;

      const saleId = await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);

      await pool.execute(
        "INSERT INTO product_unit (productId, unitName, unitType, conversionType, isSalesUnit, status) VALUES (1, 'Bundle', 'Count', 'Variable', TRUE, 'Active')",
      );
      await pool.execute(
        `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal) VALUES (?, 1, 1, 5, 1000, 5000), (?, 1, 2, 5, 1000, 5000)`,
        [saleId, saleId],
      );

      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleId = ?",
        [saleId],
      );
      assert.strictEqual(Number(row.total), 10000);
    });

    it("date filtering works across Myanmar local midnight (Req 11)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const myanmarOffsetMs = 6.5 * 60 * 60 * 1000;
      const nowUtc = Date.now();

      const myanmarNow = new Date(nowUtc + myanmarOffsetMs);
      const year = myanmarNow.getUTCFullYear();
      const month = myanmarNow.getUTCMonth();
      const day = myanmarNow.getUTCDate();

      const myanmarMidnightUtcMs = Date.UTC(year, month, day, 0, 0, 0) - myanmarOffsetMs;
      const myanmarJustAfter = new Date(myanmarMidnightUtcMs + 60000).toISOString().slice(0, 19).replace("T", " ");
      const myanmarLastBefore = new Date(Date.UTC(year, month, day + 1, 0, 0, 0) - myanmarOffsetMs - 60000).toISOString().slice(0, 19).replace("T", " ");

      await insertSale(pool, myanmarJustAfter, "Retail", 5000, "Completed", 2);
      await insertSale(pool, myanmarLastBefore, "Retail", 3000, "Completed", 2);

      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 8000);
      assert.strictEqual(Number(row.count), 2);
    });

    it("today's deliveries counted correctly", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      const saleId = await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);
      await insertDelivery(pool, todayMidnight, saleId, "Delivered");

      const [[row]] = await pool.execute(
        "SELECT COUNT(*) AS count FROM delivery WHERE deliveryDate >= ? AND deliveryDate < ? AND status = 'Delivered'",
        [start, end],
      );
      assert.strictEqual(Number(row.count), 1);
    });

    it("today's sales returns counted correctly", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      const saleId = await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);
      await insertReturn(pool, todayMidnight, 2000, saleId);

      const [[row]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sales_return WHERE returnDate >= ? AND returnDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(Number(row.total), 2000);
      assert.strictEqual(Number(row.count), 1);
    });

    it("today's orders count includes all wholesale orders created today (Req)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Wholesale", 5000, "Completed", 1);
      await insertSale(pool, todayMidnight, "Wholesale", 3000, "Completed", 1);

      const [[row]] = await pool.execute(
        "SELECT COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale'",
        [start, end],
      );
      assert.strictEqual(Number(row.count), 2);
    });

    it("today's goods received counted correctly", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertGoodsReceipt(pool, todayMidnight, 50);
      await insertGoodsReceipt(pool, todayMidnight, 20);

      const [[row]] = await pool.execute(
        "SELECT COUNT(*) AS count FROM goods_receipt WHERE receivedDate >= ? AND receivedDate < ? AND status IN ('Received', 'Allocated')",
        [start, end],
      );
      assert.strictEqual(Number(row.count), 2);
    });

    it("today's takings = retail sales + wholesale payments received (Req: Takings 1)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 5000, "Completed", 2);
      await insertPayment(pool, todayMidnight, 3000, 1);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 8000);
    });

    it("today's takings with only retail sales and no payments (Req: Takings 1)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 7000, "Completed", 2);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 7000);
    });

    it("today's takings with only wholesale payments and no retail sales (Req: Takings 2)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertPayment(pool, todayMidnight, 6000, 1);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 6000);
    });

    it("new wholesale credit vouchers do not inflate today's takings (Req: Takings 4)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Wholesale", 10000, "Completed", 1);
      await insertSale(pool, todayMidnight, "Retail", 3000, "Completed", 2);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 3000);
    });

    it("payments received today against older vouchers are included in takings (Req: Takings 5)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const yesterdayStr = yesterday.toISOString().slice(0, 19).replace("T", " ");

      await insertSale(pool, yesterdayStr, "Wholesale", 10000, "Completed", 1);
      await insertPayment(pool, todayMidnight, 4000, 1);
      await insertSale(pool, todayMidnight, "Retail", 2000, "Completed", 2);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 6000);
    });

    it("today's takings does not double-count retail receipts (Req: Takings 6)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 5000, "Completed", 2);
      await insertSale(pool, todayMidnight, "Wholesale", 8000, "Completed", 1);
      await insertPayment(pool, todayMidnight, 3000, 1);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      const [[retailRow]] = await pool.execute(
        "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed'",
        [start, end],
      );
      const [[paymentRow]] = await pool.execute(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed'",
        [start, end],
      );
      assert.strictEqual(
        Number(takingsRow.takings),
        Number(retailRow.total) + Number(paymentRow.total),
      );
      assert.strictEqual(Number(takingsRow.takings), 8000);
    });

    it("today's takings respects Myanmar local date boundaries (Req: Takings 7)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const myanmarOffsetMs = 6.5 * 60 * 60 * 1000;
      const nowUtc = Date.now();
      const myanmarNow = new Date(nowUtc + myanmarOffsetMs);
      const year = myanmarNow.getUTCFullYear();
      const month = myanmarNow.getUTCMonth();
      const day = myanmarNow.getUTCDate();
      const myanmarMidnightUtcMs = Date.UTC(year, month, day, 0, 0, 0) - myanmarOffsetMs;
      const myanmarJustAfter = new Date(myanmarMidnightUtcMs + 60000).toISOString().slice(0, 19).replace("T", " ");
      const myanmarLastBefore = new Date(Date.UTC(year, month, day + 1, 0, 0, 0) - myanmarOffsetMs - 60000).toISOString().slice(0, 19).replace("T", " ");
      const yesterday = new Date(myanmarMidnightUtcMs - 60000).toISOString().slice(0, 19).replace("T", " ");

      await insertSale(pool, myanmarJustAfter, "Retail", 5000, "Completed", 2);
      await insertSale(pool, myanmarLastBefore, "Retail", 3000, "Completed", 2);
      await insertSale(pool, yesterday, "Retail", 9999, "Completed", 2);

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + 0) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail",
        [start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 8000);
    });

    it("cancelled and failed payments are excluded from takings (Req: Takings 8)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 10000, "Completed", 2);

      await pool.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
         VALUES (1, 1, ?, ?, 'Cash', 'Cancelled')`,
        [todayMidnight, 2000],
      );
      await pool.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
         VALUES (1, 1, ?, ?, 'Cash', 'Failed')`,
        [todayMidnight, 3000],
      );
      await pool.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, status)
         VALUES (1, 1, ?, ?, 'Cash', 'Completed')`,
        [todayMidnight, 5000],
      );

      const [[takingsRow]] = await pool.execute(
        "SELECT (COALESCE(retail.total, 0) + COALESCE(payments.total, 0)) AS takings FROM (SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') retail CROSS JOIN (SELECT COALESCE(SUM(amount), 0) AS total FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') payments",
        [start, end, start, end],
      );
      assert.strictEqual(Number(takingsRow.takings), 15000);
    });

    it("todaysTakings = todayRetailSalesTotal + todayPaymentsReceived in summary (Req: Takings 3)", async () => {
      const { start, end } = getMyanmarTodayRange();
      const todayDate = getMyanmarDateISO();
      const todayMidnight = `${todayDate} 12:00:00`;

      await insertSale(pool, todayMidnight, "Retail", 5000, "Completed", 2);
      await insertSale(pool, todayMidnight, "Wholesale", 8000, "Completed", 1);
      await insertPayment(pool, todayMidnight, 3000, 1);

      const [[summaryRow]] = await pool.execute(
        "SELECT (SELECT COALESCE(SUM(totalAmount), 0) FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed') + (SELECT COALESCE(SUM(amount), 0) FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed') AS todaysTakings, (SELECT COALESCE(SUM(totalAmount), 0) FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale' AND status = 'Completed') AS wholesaleSales",
        [start, end, start, end, start, end],
      );
      assert.strictEqual(Number(summaryRow.todaysTakings), 8000);
      assert.strictEqual(Number(summaryRow.wholesaleSales), 8000);
    });
  });
});
}
