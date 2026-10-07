import pool from "../config/db.js";
import { addStock } from "../services/stockService.js";

const validStatuses = ["Draft", "Completed", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateSalesReturn(data) {
  if (!positiveId(data.saleId)) return "A valid sale is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Draft, Completed, or Cancelled.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "At least one return item is required.";
  return null;
}

export function validateSalesReturnItem(item) {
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

export async function listSalesReturns(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("sr.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(s.customerId IS NOT NULL AND c.customerName LIKE ?)");
      values.push(`%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [returns] = await pool.execute(
      `SELECT sr.returnId, sr.saleId, s.saleDate, c.customerName, u.username AS processedByName,
              sr.returnDate, sr.reason, sr.totalAmount, sr.status
       FROM sales_return sr
       JOIN sale s ON s.saleId = sr.saleId
       JOIN user u ON u.userId = sr.processedBy
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY sr.returnDate DESC, sr.returnId DESC`,
      values,
    );
    return res.json({ returns });
  } catch (error) {
    return next(error);
  }
}

export async function getSalesReturn(req, res, next) {
  try {
    const [returns] = await pool.execute(
      `SELECT sr.returnId, sr.saleId, s.saleType, s.saleDate, s.totalAmount AS saleTotal,
              c.customerName, s.userId, u.username AS processedByName,
              sr.returnDate, sr.reason, sr.totalAmount, sr.status
       FROM sales_return sr
       JOIN sale s ON s.saleId = sr.saleId
       JOIN user u ON u.userId = sr.processedBy
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE sr.returnId = ?`,
      [req.params.id],
    );
    if (!returns[0]) return res.status(404).json({ message: "Sales return not found." });
    const [items] = await pool.execute(
      `SELECT sri.returnItemId, sri.returnId, sri.productId, p.productName,
              sri.quantity, pu.unitName AS unit, pu.productUnitId AS productUnitId, sri.unitPrice, sri.subtotal
       FROM sales_return_item sri
       JOIN product p ON p.productId = sri.productId
       JOIN product_unit pu ON pu.productUnitId = sri.productUnitId
       WHERE sri.returnId = ?
       ORDER BY sri.returnItemId`,
      [req.params.id],
    );
    return res.json({ return: { ...returns[0], items } });
  } catch (error) {
    return next(error);
  }
}

export async function createSalesReturn(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateSalesReturn(data);
    if (message) return res.status(400).json({ message });

    for (const item of data.items) {
      const itemError = validateSalesReturnItem(item);
      if (itemError) return res.status(400).json({ message: itemError });
    }

    const [saleCheck] = await connection.execute(
      "SELECT saleId, status FROM sale WHERE saleId = ?",
      [data.saleId],
    );
    if (!saleCheck[0]) return res.status(400).json({ message: "The selected sale does not exist." });

    await connection.beginTransaction();

    const totalAmount = data.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitPrice), 0);

    const [result] = await connection.execute(
      `INSERT INTO sales_return (saleId, returnDate, reason, totalAmount, status, processedBy)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.saleId, data.returnDate || new Date().toISOString().slice(0, 19).replace('T', ' '), data.reason || null, totalAmount, data.status || "Completed", req.user.userId],
    );

    const returnId = result.insertId;

    for (const item of data.items) {
      const productId = Number(item.productId);
      const productUnitId = Number(item.productUnitId);
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unitPrice);
      const subtotal = quantity * unitPrice;

      if (data.status === "Completed" || !data.status) {
        let warehouseId = item.warehouseId ? Number(item.warehouseId) : null;

        if (!warehouseId) {
          const [existingInv] = await connection.execute(
            `SELECT i.warehouseId FROM inventory i
              WHERE i.productId = ? AND i.productUnitId = ? AND i.quantity > 0
              ORDER BY i.warehouseId LIMIT 1`,
            [productId, productUnitId],
          );
          if (existingInv[0]) {
            warehouseId = existingInv[0].warehouseId;
          }
        }

        if (!warehouseId) {
          const [[anyWh]] = await connection.execute(
            "SELECT warehouseId FROM warehouse WHERE status = 'Active' ORDER BY warehouseId LIMIT 1",
          );
          warehouseId = anyWh.warehouseId;
        }

        await addStock(connection, {
          productId,
          productUnitId,
          warehouseId,
          quantity,
          movementType: "Return",
          reason: `Return from sale #${data.saleId}`,
          createdBy: req.user.userId,
        });
      }

      await connection.execute(
        `INSERT INTO sales_return_item (returnId, productId, productUnitId, quantity, unitPrice, subtotal)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [returnId, productId, productUnitId, quantity, unitPrice, subtotal],
      );
    }

    await connection.commit();
    return res.status(201).json({ returnId, totalAmount });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
