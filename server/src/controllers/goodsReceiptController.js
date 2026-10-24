import pool from "../config/db.js";
import { addStock, resolveInventoryQuantity } from "../services/stockService.js";
import { hashLogicalRequest, isValidIdempotencyKey } from "../utils/idempotency.js";

const validStatuses = ["Received", "Allocated", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateGoodsReceipt(data) {
  if (!positiveId(data.supplierId)) return "A valid supplier is required.";
  if (!positiveId(data.productId)) return "A valid product is required.";
  const quantity = Number(data.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than zero.";
  if (!Number.isInteger(quantity)) return "Quantity must be a whole number.";
  if (!positiveId(data.productUnitId)) return "A purchase unit is required.";
  const unitCost = Number(data.unitCost);
  if (!Number.isFinite(unitCost) || unitCost < 0) return "Unit cost must be zero or greater.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Received, Allocated, or Cancelled.";
  return null;
}

export async function listGoodsReceipts(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("gr.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(s.supplierName LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [receipts] = await pool.execute(
      `SELECT gr.receiptId, gr.supplierId, s.supplierName, gr.productId, p.productName,
              gr.quantity, pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost, gr.receivedDate, gr.status,
              gr.receivedBy, u.username AS receivedByName
       FROM goods_receipt gr
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       ${where}
       ORDER BY gr.receivedDate DESC, gr.receiptId DESC`,
      values,
    );
    return res.json({ receipts });
  } catch (error) {
    return next(error);
  }
}

export async function getGoodsReceipt(req, res, next) {
  try {
    const [receipts] = await pool.execute(
      `SELECT gr.receiptId, gr.supplierId, s.supplierName, gr.productId, p.productName,
              gr.quantity, pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost, gr.receivedDate, gr.status,
              gr.receivedBy, u.username AS receivedByName, gr.productUnitId
       FROM goods_receipt gr
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       WHERE gr.receiptId = ?`,
      [req.params.id],
    );
    if (!receipts[0]) return res.status(404).json({ message: "Goods receipt not found." });
    const [allocations] = await pool.execute(
      `SELECT ra.allocationId, ra.productId, p.productName, ra.destinationType,
              ra.warehouseId, w.warehouseName, ra.customerId, c.customerName,
              ra.quantity, ra.allocatedDate
       FROM receipt_allocation ra
       JOIN product p ON p.productId = ra.productId
       LEFT JOIN warehouse w ON w.warehouseId = ra.warehouseId
       LEFT JOIN customer c ON c.customerId = ra.customerId
       WHERE ra.receiptId = ?
       ORDER BY ra.allocatedDate DESC`,
      [req.params.id],
    );
    return res.json({ receipt: { ...receipts[0], allocations } });
  } catch (error) {
    return next(error);
  }
}

export async function createGoodsReceipt(req, res, next) {
  const idempotencyKey = req.get("Idempotency-Key");
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
  }
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateGoodsReceipt(data);
    if (message) return res.status(400).json({ message });

    const normalizedRequest = {
      supplierId: Number(data.supplierId),
      productId: Number(data.productId),
      quantity: Number(data.quantity),
      productUnitId: Number(data.productUnitId),
      purchaseWeight: data.purchaseWeight == null || data.purchaseWeight === "" ? null : Number(data.purchaseWeight),
      unitCost: Number(data.unitCost),
      receivedDate: data.receivedDate || null,
      status: data.status || "Received",
      notes: data.notes?.trim() || null,
    };
    const requestHash = hashLogicalRequest(normalizedRequest);

    await connection.beginTransaction();

    try {
      await connection.execute(
        `INSERT INTO goods_receipt_idempotency (userId, idempotencyKey, requestHash)
         VALUES (?, ?, ?)`,
        [req.user.userId, idempotencyKey, requestHash],
      );
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      const [[previous]] = await connection.execute(
        `SELECT requestHash, responseStatus, responseBody
           FROM goods_receipt_idempotency WHERE userId = ? AND idempotencyKey = ?`,
        [req.user.userId, idempotencyKey],
      );
      if (!previous) throw error;
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different goods receipt request." });
      }
      if (!previous.responseStatus || !previous.responseBody) {
        return res.status(503).json({ message: "The original goods receipt result is not available yet. Retry with the same Idempotency-Key." });
      }
      const responseBody = typeof previous.responseBody === "string"
        ? JSON.parse(previous.responseBody)
        : previous.responseBody;
      res.set("Idempotency-Replayed", "true");
      return res.status(Number(previous.responseStatus)).json(responseBody);
    }

    const [supplierCheck] = await connection.execute(
      "SELECT supplierId FROM supplier WHERE supplierId = ? AND status = 'Active'",
      [data.supplierId],
    );
    if (!supplierCheck[0]) {
      return res.status(400).json({ message: "The selected supplier is not active." });
    }

    const [productCheck] = await connection.execute(
      "SELECT productId FROM product WHERE productId = ? AND status = 'Active'",
      [data.productId],
    );
    if (!productCheck[0]) {
      return res.status(400).json({ message: "The selected product is not active." });
    }

    const [unitCheck] = await connection.execute(
      "SELECT productUnitId, unitName FROM product_unit WHERE productUnitId = ? AND productId = ? AND isPurchaseUnit = 1 AND status = 'Active'",
      [Number(data.productUnitId), data.productId],
    );
    if (!unitCheck[0]) {
      return res.status(400).json({ message: "The selected unit is not configured as a purchase unit for this product." });
    }

    const stockSnapshot = await resolveInventoryQuantity(connection, {
      productId: Number(data.productId),
      productUnitId: Number(data.productUnitId),
      quantity: Number(data.quantity),
    });

    const receivedDate = data.receivedDate || new Date().toISOString().slice(0, 19).replace('T', ' ');

    const [result] = await connection.execute(
      `INSERT INTO goods_receipt
        (supplierId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus,
         quantity, purchaseWeight, unitCost, receivedDate, status, receivedBy, updatedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.supplierId, data.productId, Number(data.productUnitId),
        stockSnapshot.inventoryUnitId, stockSnapshot.inventoryUnitsPerUnit, stockSnapshot.trackingStatus, Number(data.quantity),
        data.purchaseWeight ? Number(data.purchaseWeight) : null,
        Number(data.unitCost), receivedDate, data.status || "Received", req.user.userId, req.user.userId,
      ],
    );

    const [receipt] = await connection.execute(
      `SELECT gr.receiptId, gr.supplierId, s.supplierName, gr.productId, p.productName,
              gr.quantity, pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost, gr.receivedDate, gr.status
       FROM goods_receipt gr
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       WHERE gr.receiptId = ?`,
      [result.insertId],
    );
    const responseBody = { receipt: receipt[0] };
    await connection.execute(
      `UPDATE goods_receipt_idempotency
          SET receiptId = ?, responseStatus = 201, responseBody = ?
        WHERE userId = ? AND idempotencyKey = ? AND requestHash = ?`,
      [result.insertId, JSON.stringify(responseBody), req.user.userId, idempotencyKey, requestHash],
    );
    await connection.commit();
    return res.status(201).json(responseBody);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function createReceiptAllocation(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const receiptId = positiveId(req.params.id);
    if (!receiptId) return res.status(400).json({ message: "Invalid receipt identifier." });

    const data = req.body;
    if (!positiveId(data.productId)) return res.status(400).json({ message: "A valid product is required." });
    const quantity = Number(data.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) return res.status(400).json({ message: "Quantity must be greater than zero." });
    if (!data.destinationType?.trim()) return res.status(400).json({ message: "A destination type is required." });

    await connection.beginTransaction();
    const [receivers] = await connection.execute(
      "SELECT receiptId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, quantity, status FROM goods_receipt WHERE receiptId = ? FOR UPDATE",
      [receiptId],
    );
    if (!receivers[0]) {
      await connection.rollback();
      return res.status(404).json({ message: "Goods receipt not found." });
    }
    const receipt = receivers[0];
    const key = req.get("Idempotency-Key");
    if (!isValidIdempotencyKey(key)) {
      await connection.rollback();
      return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
    }
    const requestHash = hashLogicalRequest({ receiptId, ...data });
    const [[previous]] = await connection.execute(
      "SELECT allocationId, productId, destinationType, quantity, requestHash FROM receipt_allocation WHERE receiptId = ? AND requestKey = ? FOR UPDATE",
      [receiptId, key],
    );
    if (previous) {
      await connection.rollback();
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different receipt allocation." });
      }
      res.set("Idempotency-Replayed", "true");
      return res.status(201).json({ allocationId: previous.allocationId, receiptId, productId: previous.productId, destinationType: previous.destinationType, quantity: Number(previous.quantity) });
    }
    if (receipt.status !== "Received") {
      await connection.rollback();
      return res.status(400).json({ message: "Only receipts in Received status can be allocated." });
    }
    const productId = Number(data.productId);
    if (productId !== Number(receipt.productId)) {
      await connection.rollback();
      return res.status(400).json({ message: "Product does not match the receipt." });
    }
    const [[allocated]] = await connection.execute(
      "SELECT COALESCE(SUM(quantity), 0) AS allocated FROM receipt_allocation WHERE receiptId = ?",
      [receiptId],
    );
    const remaining = Number(receipt.quantity) - Number(allocated.allocated);
    if (quantity > remaining) {
      await connection.rollback();
      return res.status(400).json({ message: "Allocation quantity exceeds the remaining receipt quantity." });
    }

    if (data.destinationType === "Warehouse" || data.destinationType === "WAREHOUSE") {
      if (receipt.inventoryTrackingStatus === "Untracked") {
        await connection.rollback();
        return res.status(409).json({ message: "This receipt belongs to an untracked product and cannot be added to warehouse inventory." });
      }
      if (!positiveId(data.warehouseId)) return res.status(400).json({ message: "A valid warehouse is required." });
      const [whCheck] = await connection.execute(
        "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'",
        [data.warehouseId],
      );
      if (!whCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected warehouse is not active." });
      }

      const [existingInv] = await connection.execute(
        "SELECT inventoryId FROM inventory WHERE productId = ? AND warehouseId = ? AND productUnitId = ?",
        [productId, data.warehouseId, receipt.productUnitId],
      );

      const movementType = existingInv[0] ? "Transfer In" : "Purchase";

      await addStock(connection, {
        productId: productId,
        productUnitId: receipt.productUnitId,
        warehouseId: data.warehouseId,
        quantity,
        inventoryUnitId: receipt.inventoryUnitId,
        inventoryUnitsPerUnit: receipt.inventoryUnitsPerUnit,
        inventoryTrackingStatus: receipt.inventoryTrackingStatus,
        inventoryQuantity: Number(quantity) * Number(receipt.inventoryUnitsPerUnit || 1),
        movementType,
        reason: `Allocated from receipt #${receiptId}`,
        createdBy: req.user.userId,
      });
    } else if (data.destinationType === "Customer" || data.destinationType === "CUSTOMER") {
      if (!positiveId(data.customerId)) return res.status(400).json({ message: "A valid customer is required." });
      const [cusCheck] = await connection.execute(
        "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
        [data.customerId],
      );
      if (!cusCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected customer is not active." });
      }
    } else {
      await connection.rollback();
      return res.status(400).json({ message: "Destination type must be Warehouse or Customer." });
    }

    const [result] = await connection.execute(
      `INSERT INTO receipt_allocation
        (receiptId, productId, destinationType, warehouseId, customerId, quantity, allocatedDate, allocatedBy, requestKey, requestHash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [receiptId, productId, data.destinationType, data.warehouseId || null, data.customerId || null, quantity, new Date().toISOString().slice(0, 19).replace('T', ' '), req.user.userId, key, requestHash],
    );

    const fullyAllocated = quantity === remaining;
    if (fullyAllocated) await connection.execute("UPDATE goods_receipt SET status = 'Allocated', updatedBy = ? WHERE receiptId = ?", [req.user.userId, receiptId]);
    await connection.commit();
    return res.status(201).json({ allocationId: result.insertId, receiptId, productId, destinationType: data.destinationType, quantity });
  } catch (error) {
    await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The receipt allocation was rolled back because of database contention. Retry with the same Idempotency-Key.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
