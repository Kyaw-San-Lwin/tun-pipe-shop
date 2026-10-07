import pool from "../config/db.js";
import { addStock, deductStock } from "../services/stockService.js";
import { getOutstandingBalance } from "../services/customerAccountService.js";

const validSaleTypes = ["Retail", "Wholesale"];
const validStatuses = ["Draft", "Completed", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateSale(data) {
  if (data.customerId !== undefined && data.customerId !== null && data.customerId !== "" && !positiveId(data.customerId)) return "A valid customer is required.";
  if (!validSaleTypes.includes(data.saleType)) return "Sale type must be Retail or Wholesale.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Draft, Completed, or Cancelled.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "At least one product line is required.";
  const discount = Number(data.discount);
  if (Number.isNaN(discount) || discount < 0) return "Discount must be zero or greater.";
  if (data.payment) {
    const paymentAmount = Number(data.payment.amount);
    if (Number.isNaN(paymentAmount) || paymentAmount < 0) return "Payment amount must be zero or greater.";
    if (!["Cash", "Bank Transfer", "Cheque", "Other"].includes(data.payment.paymentMethod)) return "Payment method must be Cash, Bank Transfer, Cheque, or Other.";
  }
  return null;
}

export function validateSaleItem(item) {
  const productId = positiveId(item.productId);
  if (!productId) return "A valid product is required.";
  const quantity = Number(item.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than zero.";
  if (!Number.isInteger(quantity)) return "Quantity must be a whole number.";
  if (!positiveId(item.productUnitId)) return "A valid unit is required.";
  const unitPrice = Number(item.unitPrice);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return "Unit price must be zero or greater.";
  return null;
}

export function saleTotal(items, discount) {
  const itemsTotal = items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitPrice), 0);
  const discountValue = Number(discount);
  const discountNumber = Number.isFinite(discountValue) ? discountValue : 0;
  return Math.max(0, itemsTotal - discountNumber);
}

export async function listSales(req, res, next) {
  try {
    const { status, saleType, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("s.status = ?");
      values.push(status);
    }
    if (saleType) {
      if (!validSaleTypes.includes(saleType)) return res.status(400).json({ message: "Invalid sale type filter." });
      conditions.push("s.saleType = ?");
      values.push(saleType);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, c.customerName, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY s.saleDate DESC, s.saleId DESC`,
      values,
    );
    return res.json({ sales });
  } catch (error) {
    return next(error);
  }
}

export async function getSale(req, res, next) {
  try {
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, c.customerName, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE s.saleId = ?`,
      [req.params.id],
    );
    if (!sales[0]) return res.status(404).json({ message: "Sale not found." });
    const [items] = await pool.execute(
      `SELECT si.saleItemId, si.saleId, si.productId, p.productName,
              si.quantity, pu.unitName AS unit, pu.productUnitId AS productUnitId, si.unitPrice, si.subtotal, si.actualLength
       FROM sale_item si
       JOIN product p ON p.productId = si.productId
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId
       WHERE si.saleId = ?
       ORDER BY si.saleItemId`,
      [req.params.id],
    );
    return res.json({ sale: { ...sales[0], items } });
  } catch (error) {
    return next(error);
  }
}

export async function createSale(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, customerId: req.body.customerId || null, discount: req.body.discount };
    const message = validateSale(data);
    if (message) return res.status(400).json({ message });

    for (const item of data.items) {
      const itemError = validateSaleItem(item);
      if (itemError) return res.status(400).json({ message: itemError });
    }

    const saleType = data.saleType || "Retail";
    const status = data.status || "Completed";
    const customerId = data.customerId ? Number(data.customerId) : null;
    const saleDate = data.saleDate || new Date().toISOString().slice(0, 19).replace('T', ' ');

    await connection.beginTransaction();

    const discount = Number.isFinite(Number(data.discount)) ? Number(data.discount) : 0;
    const totalAmount = saleTotal(data.items, discount);

    let previousOutstanding = 0;
    let amountDue = totalAmount;
    let paymentAtVoucher = 0;
    let balanceAfter = totalAmount;

    if (saleType === "Wholesale" && customerId && status === "Completed") {
      previousOutstanding = await getOutstandingBalance(customerId);
      amountDue = previousOutstanding + totalAmount;
      const payment = data.payment;
      if (payment && Number(payment.amount) > 0) {
        if (Number(payment.amount) > amountDue) {
          await connection.rollback();
          return res.status(400).json({ message: "Payment cannot be greater than the amount due." });
        }
        paymentAtVoucher = Number(payment.amount);
        balanceAfter = amountDue - paymentAtVoucher;
      } else {
        balanceAfter = amountDue;
      }
    }

    const [saleResult] = await connection.execute(
      `INSERT INTO sale (customerId, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [customerId, req.user.userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter],
    );
    const saleId = saleResult.insertId;

    for (const item of data.items) {
      const productId = Number(item.productId);
      const quantity = Number(item.quantity);
      const productUnitId = Number(item.productUnitId);
      const unitPrice = Number(item.unitPrice);
      const subtotal = quantity * unitPrice;
      const actualLength = item.actualLength ? Number(item.actualLength) : null;

      if (status === "Completed") {
        await deductStock(connection, {
          productId,
          productUnitId,
          quantity,
          movementType: "Sale",
          reason: `Sale #${saleId}`,
          createdBy: req.user.userId,
        });
      }

      await connection.execute(
        `INSERT INTO sale_item (saleId, productId, productUnitId, quantity, unitPrice, subtotal, actualLength)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [saleId, productId, productUnitId, quantity, unitPrice, subtotal, actualLength],
      );
    }

    let paymentId = null;
    if (saleType === "Wholesale" && customerId && status === "Completed" && data.payment && Number(data.payment.amount) > 0) {
      const paymentDate = data.payment.paymentDate || saleDate;
      const [paymentResult] = await connection.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [customerId, req.user.userId, paymentDate, paymentAtVoucher, data.payment.paymentMethod, data.payment.referenceNo || null, "Completed"],
      );
      paymentId = paymentResult.insertId;

      await connection.execute(
        `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy)
         VALUES (?, ?, ?, ?)`,
        [paymentId, saleId, paymentAtVoucher, req.user.userId],
      );
    }

    await connection.commit();
    return res.status(201).json({ saleId, saleDate, totalAmount, discount, status, saleType, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, paymentId });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function cancelSale(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const [sales] = await connection.execute(
      "SELECT saleId, status FROM sale WHERE saleId = ? FOR UPDATE",
      [req.params.id],
    );
    if (!sales[0]) return res.status(404).json({ message: "Sale not found." });
    if (sales[0].status === "Cancelled") return res.status(400).json({ message: "This sale is already cancelled." });

    const [movements] = await connection.execute(
      `SELECT m.movementId, m.inventoryId, m.productId, m.warehouseId, m.productUnitId, m.quantityDelta
       FROM inventory_movement m
       WHERE m.movementType = 'Sale' AND m.reason = ?`,
      [`Sale #${req.params.id}`],
    );

    await connection.beginTransaction();

    for (const movement of movements) {
      const restoredQty = Math.abs(Number(movement.quantityDelta));
      await addStock(connection, {
        productId: movement.productId,
        productUnitId: movement.productUnitId,
        warehouseId: movement.warehouseId,
        quantity: restoredQty,
        movementType: "Correction",
        reason: `Return from cancelled sale #${req.params.id}`,
        createdBy: req.user.userId,
      });
    }

    await connection.execute("UPDATE sale SET status = 'Cancelled' WHERE saleId = ?", [req.params.id]);
    await connection.commit();
    return res.json({ message: "Sale cancelled. Stock has been restored." });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function getRecentSales(req, res, next) {
  try {
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, c.customerName, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ORDER BY s.saleDate DESC, s.saleId DESC
       LIMIT 10`,
    );
    return res.json({ sales });
  } catch (error) {
    return next(error);
  }
}

export { validSaleTypes, validStatuses };
