import pool from "../config/db.js";
import { addStock } from "../services/stockService.js";
import { hashLogicalRequest, isValidIdempotencyKey } from "../utils/idempotency.js";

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

export function validateSalesReturnItem(item, allowDecimal = false) {
  const productId = positiveId(item.productId);
  if (!productId) return "A valid product is required.";
  const quantity = Number(item.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than zero.";
  if (!allowDecimal && !Number.isInteger(quantity)) return "Quantity must be a whole number.";
  if (allowDecimal && Math.abs(quantity - Math.round(quantity * 1000) / 1000) > 1e-9) return "Quantity can have at most three decimal places.";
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
  const idempotencyKey = req.get("Idempotency-Key");
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
  }
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateSalesReturn(data);
    if (message) return res.status(400).json({ message });
    const requestHash = hashLogicalRequest({
      saleId: Number(data.saleId),
      returnDate: data.returnDate || null,
      reason: data.reason?.trim() || null,
      status: data.status || "Completed",
      items: data.items.map((item) => ({
        productId: Number(item.productId),
        productUnitId: Number(item.productUnitId),
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        warehouseId: item.warehouseId ? Number(item.warehouseId) : null,
      })),
    });
    await connection.beginTransaction();
    try {
      await connection.execute(
        `INSERT INTO sales_return_idempotency (userId, idempotencyKey, requestHash)
         VALUES (?, ?, ?)`,
        [req.user.userId, idempotencyKey, requestHash],
      );
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      const [[prior]] = await connection.execute(
        `SELECT requestHash, responseStatus, responseBody
           FROM sales_return_idempotency WHERE userId = ? AND idempotencyKey = ?`,
        [req.user.userId, idempotencyKey],
      );
      if (!prior) throw error;
      if (prior.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different request." });
      }
      if (!prior.responseStatus || !prior.responseBody) {
        return res.status(503).json({ message: "The original return request is still being processed. Retry shortly." });
      }
      res.set("Idempotency-Replayed", "true");
      return res.status(Number(prior.responseStatus)).json(prior.responseBody);
    }
    const [saleCheck] = await connection.execute(
      "SELECT saleId, status, saleType FROM sale WHERE saleId = ? FOR UPDATE",
      [data.saleId],
    );
    if (!saleCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected sale does not exist." });
    }
    if (saleCheck[0].status !== "Completed") {
      await connection.rollback();
      return res.status(400).json({ message: "Only completed sales can be returned." });
    }
    for (const item of data.items) {
      const itemError = validateSalesReturnItem(item, saleCheck[0].saleType === "Retail");
      if (itemError) {
        await connection.rollback();
        return res.status(400).json({ message: itemError });
      }
    }

    const [saleItems] = await connection.execute(
      `SELECT saleItemId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit,
              inventoryTrackingStatus, inventoryQuantity, quantity, unitPrice
         FROM sale_item WHERE saleId = ? ORDER BY saleItemId FOR UPDATE`,
      [data.saleId],
    );
    const [priorReturnItems] = await connection.execute(
      `SELECT sri.productId, sri.productUnitId, sri.quantity
         FROM sales_return sr JOIN sales_return_item sri ON sri.returnId = sr.returnId
        WHERE sr.saleId = ? AND sr.status = 'Completed' FOR UPDATE`,
      [data.saleId],
    );
    const soldByLine = new Map(saleItems.map((line) => [
      `${Number(line.productId)}:${Number(line.productUnitId)}`,
      { ...line, returned: 0 },
    ]));
    for (const prior of priorReturnItems) {
      const line = soldByLine.get(`${Number(prior.productId)}:${Number(prior.productUnitId)}`);
      if (line) line.returned += Number(prior.quantity);
    }
    const normalizedItems = [];
    for (const item of data.items) {
      const key = `${Number(item.productId)}:${Number(item.productUnitId)}`;
      const soldLine = soldByLine.get(key);
      const itemError = soldLine ? null : "Every returned product and unit must belong to the original sale.";
      if (itemError) {
        await connection.rollback();
        return res.status(400).json({ message: itemError });
      }
      const quantity = Number(item.quantity);
      const alreadyRequested = normalizedItems
        .filter((candidate) => candidate.productId === Number(item.productId) && candidate.productUnitId === Number(item.productUnitId))
        .reduce((sum, candidate) => sum + candidate.quantity, 0);
      if (soldLine.returned + alreadyRequested + quantity > Number(soldLine.quantity)) {
        await connection.rollback();
        return res.status(400).json({ message: "Returned quantity cannot exceed the quantity sold less previous completed returns." });
      }
      const unitPrice = Number(soldLine.unitPrice);
      if (Number.isFinite(Number(item.unitPrice)) && Math.round(Number(item.unitPrice) * 100) !== Math.round(unitPrice * 100)) {
        await connection.rollback();
        return res.status(400).json({ message: "Return price must match the original sale price." });
      }
      normalizedItems.push({
        ...item,
        productId: Number(item.productId),
        productUnitId: Number(item.productUnitId),
        quantity,
        unitPrice,
        inventoryUnitId: soldLine.inventoryUnitId,
        inventoryUnitsPerUnit: soldLine.inventoryUnitsPerUnit,
        inventoryTrackingStatus: soldLine.inventoryTrackingStatus,
        inventoryQuantity: soldLine.inventoryQuantity == null
          ? quantity
          : Math.round((Number(soldLine.inventoryQuantity) / Number(soldLine.quantity)) * quantity * 1000) / 1000,
      });
    }
    const totalAmount = normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

    const [result] = await connection.execute(
      `INSERT INTO sales_return (saleId, returnDate, reason, totalAmount, status, processedBy)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.saleId, data.returnDate || new Date().toISOString().slice(0, 19).replace('T', ' '), data.reason || null, totalAmount, data.status || "Completed", req.user.userId],
    );

    const returnId = result.insertId;

    for (const item of normalizedItems) {
      const productId = Number(item.productId);
      const productUnitId = Number(item.productUnitId);
      const quantity = Number(item.quantity);
      const unitPrice = item.unitPrice;
      const subtotal = quantity * unitPrice;

      if ((data.status === "Completed" || !data.status) && item.inventoryTrackingStatus !== "Untracked") {
        const stockUnitId = Number(item.inventoryUnitId) || productUnitId;
        let warehouseId = item.warehouseId ? Number(item.warehouseId) : null;

        if (!warehouseId) {
          const [existingInv] = await connection.execute(
            `SELECT i.warehouseId FROM inventory i
              JOIN warehouse w ON w.warehouseId = i.warehouseId AND w.status = 'Active'
              WHERE i.productId = ? AND i.productUnitId = ? AND i.quantity > 0
              ORDER BY i.warehouseId LIMIT 1`,
            [productId, stockUnitId],
          );
          if (existingInv[0]) {
            warehouseId = existingInv[0].warehouseId;
          }
        }

        if (!warehouseId) {
          const [[anyWh]] = await connection.execute(
            "SELECT warehouseId FROM warehouse WHERE status = 'Active' ORDER BY warehouseId LIMIT 1",
          );
          warehouseId = anyWh?.warehouseId;
        }
        if (!warehouseId) {
          await connection.rollback();
          return res.status(400).json({ message: "No active warehouse is available to receive returned stock." });
        }

        const [activeWarehouse] = await connection.execute(
          "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'",
          [warehouseId],
        );
        if (!activeWarehouse[0]) {
          await connection.rollback();
          return res.status(400).json({ message: "A valid active warehouse is required to receive returned stock." });
        }

        await addStock(connection, {
          productId,
          productUnitId,
          warehouseId,
          quantity,
          inventoryUnitId: item.inventoryUnitId,
          inventoryUnitsPerUnit: item.inventoryUnitsPerUnit,
          inventoryTrackingStatus: item.inventoryTrackingStatus,
          inventoryQuantity: item.inventoryQuantity,
          movementType: "Return",
          reason: `Return from sale #${data.saleId}`,
          createdBy: req.user.userId,
          allowDecimal: saleCheck[0].saleType === "Retail",
        });
      }

      await connection.execute(
        `INSERT INTO sales_return_item
          (returnId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit,
           inventoryTrackingStatus, inventoryQuantity, quantity, unitPrice, subtotal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [returnId, productId, productUnitId, item.inventoryUnitId, item.inventoryUnitsPerUnit,
          item.inventoryTrackingStatus, item.inventoryQuantity, quantity, unitPrice, subtotal],
      );
    }

    const responseBody = { returnId, totalAmount };
    await connection.execute(
      `UPDATE sales_return_idempotency SET responseStatus = 201, responseBody = ?
        WHERE userId = ? AND idempotencyKey = ?`,
      [JSON.stringify(responseBody), req.user.userId, idempotencyKey],
    );
    await connection.commit();
    return res.status(201).json(responseBody);
  } catch (error) {
    await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The return was rolled back because of database contention. Retry the request.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
