import pool from "../config/db.js";
import { hashLogicalRequest, isValidIdempotencyKey } from "../utils/idempotency.js";

const validStatuses = ["Pending", "In Transit", "Delivered", "Failed"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function normalizeDelivery(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { error: "A delivery request is required." };
  if (!positiveId(data.saleId)) return { error: "A valid sale is required." };
  if (typeof data.deliveryAddress !== "string" || !data.deliveryAddress.trim()) return { error: "A delivery address is required." };
  if (!Array.isArray(data.items) || data.items.length === 0) {
    return { error: "Add a delivered quantity for at least one sale line." };
  }
  if (data.status && !validStatuses.includes(data.status)) {
    return { error: "Status must be Pending, In Transit, Delivered, or Failed." };
  }
  if ((data.deliveryAddress || "").length > 500 || (data.vehicleType || "").length > 100 || (data.carrier || "").length > 255 || (data.trackingNumber || "").length > 255) {
    return { error: "Delivery address, vehicle, carrier, or tracking number is too long." };
  }
  const seen = new Set();
  const items = [];
  for (const item of data.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "Each delivery line must include a sale line and quantity." };
    const saleItemId = positiveId(item.saleItemId);
    const quantity = Number(item.quantity);
    if (!saleItemId) return { error: "A valid sale line is required for each delivery quantity." };
    if (!Number.isFinite(quantity) || quantity <= 0 || Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-7) {
      return { error: "Each delivered quantity must be positive and use no more than three decimal places." };
    }
    if (seen.has(saleItemId)) return { error: "Each sale line can appear only once in a shipment." };
    seen.add(saleItemId);
    if (item.packagingDetails != null && typeof item.packagingDetails !== "string") {
      return { error: "Packaging details must be text." };
    }
    const packagingDetails = typeof item.packagingDetails === "string" ? item.packagingDetails.trim() || null : null;
    if (packagingDetails && packagingDetails.length > 255) {
      return { error: "Packaging details must be 255 characters or fewer." };
    }
    items.push({ saleItemId, quantity, packagingDetails });
  }
  items.sort((left, right) => left.saleItemId - right.saleItemId);
  return {
    value: {
      saleId: Number(data.saleId),
      deliveryAddress: data.deliveryAddress.trim(),
      deliveryDate: typeof data.deliveryDate === "string" ? data.deliveryDate.trim().replace("T", " ") || null : null,
      status: data.status || "Pending",
      vehicleType: typeof data.vehicleType === "string" ? data.vehicleType.trim() || null : null,
      deliverBy: typeof data.deliverBy === "string" ? data.deliverBy.trim().replace("T", " ") || null : null,
      carrier: typeof data.carrier === "string" ? data.carrier.trim() || null : null,
      trackingNumber: typeof data.trackingNumber === "string" ? data.trackingNumber.trim() || null : null,
      items,
    },
  };
}

export function validateDelivery(data) {
  return normalizeDelivery(data).error || null;
}

async function deliveryLines(connection, deliveryIds) {
  if (deliveryIds.length === 0) return [];
  const placeholders = deliveryIds.map(() => "?").join(", ");
  const [items] = await connection.execute(
    `SELECT di.deliveryId, di.deliveryItemId, di.saleId, di.saleItemId,
            di.productId, p.productName, di.productUnitId, pu.unitName AS unit,
            di.orderedQuantity, di.quantity, di.packagingDetails, di.createdAt
       FROM delivery_item di
       JOIN product p ON p.productId = di.productId
       JOIN product_unit pu ON pu.productUnitId = di.productUnitId
      WHERE di.deliveryId IN (${placeholders})
      ORDER BY di.deliveryId, di.deliveryItemId`,
    deliveryIds,
  );
  const byDelivery = new Map(deliveryIds.map((id) => [Number(id), []]));
  for (const item of items) byDelivery.get(Number(item.deliveryId)).push(item);
  return byDelivery;
}

function isMissingDeliveryLineSchema(error) {
  const message = String(error?.message || "");
  return (error?.code === "ER_NO_SUCH_TABLE" && message.includes("delivery_item"))
    || (error?.code === "ER_BAD_FIELD_ERROR" && /carrier|trackingNumber/.test(message));
}

function isMissingDeliveryItemTable(error) {
  return error?.code === "ER_NO_SUCH_TABLE"
    && String(error?.message || "").includes("delivery_item");
}

function emptyDeliveryLines(deliveries) {
  return new Map(deliveries.map((delivery) => [Number(delivery.deliveryId), []]));
}

async function legacyDeliveryLinesIfUnavailable(connection, deliveries) {
  try {
    return await deliveryLines(connection, deliveries.map((delivery) => delivery.deliveryId));
  } catch (error) {
    if (!isMissingDeliveryLineSchema(error)) throw error;
    // Legacy aggregate deliveries have no safe product/unit allocation to return.
    return emptyDeliveryLines(deliveries);
  }
}

function attachLegacyFlag(deliveries, linesByDelivery) {
  return deliveries.map((delivery) => {
    const lineItems = linesByDelivery.get(Number(delivery.deliveryId)) || [];
    return {
      ...delivery,
      lineItems,
      legacyUnallocated: lineItems.length === 0 && Number(delivery.deliveredQuantity) > 0,
    };
  });
}

export async function listDeliveries(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const saleId = req.query.saleId ? positiveId(req.query.saleId) : null;
    if (req.query.saleId && !saleId) return res.status(400).json({ message: "Invalid sale identifier." });
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("d.status = ?");
      values.push(status);
    }
    if (saleId) {
      conditions.push("d.saleId = ?");
      values.push(saleId);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    let deliveries;
    try {
      [deliveries] = await pool.execute(
        `SELECT d.deliveryId, d.saleId, s.saleDate, c.customerName, s.totalAmount,
                d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
                d.deliverBy, d.carrier, d.trackingNumber, d.status
         FROM delivery d
         JOIN sale s ON s.saleId = d.saleId
         JOIN user u ON u.userId = s.userId
         LEFT JOIN customer c ON c.customerId = s.customerId
         ${where}
         ORDER BY d.deliveryDate DESC, d.deliveryId DESC`,
        values,
      );
    } catch (error) {
      if (!isMissingDeliveryLineSchema(error)) throw error;
      [deliveries] = await pool.execute(
        `SELECT d.deliveryId, d.saleId, s.saleDate, c.customerName, s.totalAmount,
                d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
                d.deliverBy, NULL AS carrier, NULL AS trackingNumber, d.status
         FROM delivery d
         JOIN sale s ON s.saleId = d.saleId
         JOIN user u ON u.userId = s.userId
         LEFT JOIN customer c ON c.customerId = s.customerId
         ${where}
         ORDER BY d.deliveryDate DESC, d.deliveryId DESC`,
        values,
      );
    }
    const linesByDelivery = await legacyDeliveryLinesIfUnavailable(pool, deliveries);
    return res.json({ deliveries: attachLegacyFlag(deliveries, linesByDelivery) });
  } catch (error) {
    return next(error);
  }
}

export async function getDelivery(req, res, next) {
  try {
    let deliveries;
    try {
      [deliveries] = await pool.execute(
        `SELECT d.deliveryId, d.saleId, s.saleDate, s.totalAmount, c.customerName,
                d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
                d.deliverBy, d.carrier, d.trackingNumber, d.status
         FROM delivery d
         JOIN sale s ON s.saleId = d.saleId
         LEFT JOIN customer c ON c.customerId = s.customerId
         WHERE d.deliveryId = ?`,
        [req.params.id],
      );
    } catch (error) {
      if (!isMissingDeliveryLineSchema(error)) throw error;
      [deliveries] = await pool.execute(
        `SELECT d.deliveryId, d.saleId, s.saleDate, s.totalAmount, c.customerName,
                d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
                d.deliverBy, NULL AS carrier, NULL AS trackingNumber, d.status
         FROM delivery d
         JOIN sale s ON s.saleId = d.saleId
         LEFT JOIN customer c ON c.customerId = s.customerId
         WHERE d.deliveryId = ?`,
        [req.params.id],
      );
    }
    if (!deliveries[0]) return res.status(404).json({ message: "Delivery not found." });
    const linesByDelivery = await legacyDeliveryLinesIfUnavailable(pool, deliveries);
    return res.json({ delivery: attachLegacyFlag(deliveries, linesByDelivery)[0] });
  } catch (error) {
    return next(error);
  }
}

export async function getSaleDeliveryLines(req, res, next) {
  try {
    const saleId = positiveId(req.params.saleId);
    if (!saleId) return res.status(400).json({ message: "Invalid sale identifier." });
    const [[sale]] = await pool.execute("SELECT saleId FROM sale WHERE saleId = ?", [saleId]);
    if (!sale) return res.status(404).json({ message: "Sale not found." });
    let lines;
    try {
      [lines] = await pool.execute(
        `SELECT si.saleItemId, si.productId, p.productName, si.productUnitId,
                pu.unitName AS unit, si.quantity AS orderedQuantity,
                COALESCE(SUM(CASE WHEN d.status = 'Delivered' THEN di.quantity ELSE 0 END), 0) AS deliveredQuantity,
                COALESCE(SUM(CASE WHEN d.status <> 'Failed' THEN di.quantity ELSE 0 END), 0) AS reservedQuantity
           FROM sale_item si
           JOIN product p ON p.productId = si.productId
           JOIN product_unit pu ON pu.productUnitId = si.productUnitId
           LEFT JOIN delivery_item di ON di.saleItemId = si.saleItemId
           LEFT JOIN delivery d ON d.deliveryId = di.deliveryId
          WHERE si.saleId = ?
          GROUP BY si.saleItemId, si.productId, p.productName, si.productUnitId, pu.unitName, si.quantity
          ORDER BY si.saleItemId`,
        [saleId],
      );
    } catch (error) {
      if (isMissingDeliveryItemTable(error)) {
        return res.status(503).json({
          message: "Line-level delivery tracking is not installed on this database. Ask an administrator to apply tracked migration 0007 before creating deliveries.",
        });
      }
      throw error;
    }
    const [[legacy]] = await pool.execute(
      `SELECT COALESCE(SUM(d.deliveredQuantity), 0) AS legacyUnallocatedQuantity,
              COUNT(*) AS legacyDeliveryCount
         FROM delivery d
         LEFT JOIN delivery_item di ON di.deliveryId = d.deliveryId
        WHERE d.saleId = ? AND di.deliveryItemId IS NULL AND d.deliveredQuantity > 0`,
      [saleId],
    );
    const [shipmentStatuses] = await pool.execute("SELECT DISTINCT status FROM delivery WHERE saleId = ?", [saleId]);
    let deliveryStatus = "Not Assigned";
    if (Number(legacy.legacyUnallocatedQuantity) > 0) {
      deliveryStatus = "Legacy deliveries unallocated";
    } else if (lines.length > 0 && lines.every((line) => Number(line.deliveredQuantity) >= Number(line.orderedQuantity))) {
      deliveryStatus = "Delivered";
    } else if (lines.some((line) => Number(line.deliveredQuantity) > 0)) {
      deliveryStatus = "Partially Delivered";
    } else if (shipmentStatuses.some((row) => row.status === "In Transit")) {
      deliveryStatus = "In Transit";
    } else if (shipmentStatuses.some((row) => row.status === "Pending")) {
      deliveryStatus = "Pending";
    } else if (shipmentStatuses.some((row) => row.status === "Failed")) {
      deliveryStatus = "Failed";
    }
    return res.json({
      saleId,
      deliveryStatus,
      legacyUnallocatedQuantity: Number(legacy.legacyUnallocatedQuantity),
      legacyDeliveryCount: Number(legacy.legacyDeliveryCount),
      lines: lines.map((line) => ({
        ...line,
        orderedQuantity: Number(line.orderedQuantity),
        deliveredQuantity: Number(line.deliveredQuantity),
        reservedQuantity: Number(line.reservedQuantity),
        remainingQuantity: Math.max(0, Number(line.orderedQuantity) - Number(line.reservedQuantity)),
      })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function createDelivery(req, res, next) {
  const parsed = normalizeDelivery(req.body);
  if (parsed.error) return res.status(400).json({ message: parsed.error });
  const idempotencyKey = req.get("Idempotency-Key");
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
  }
  const data = parsed.value;
  const requestHash = hashLogicalRequest(data);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[sale]] = await connection.execute("SELECT saleId FROM sale WHERE saleId = ? FOR UPDATE", [data.saleId]);
    if (!sale) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected sale does not exist." });
    }

    try {
      await connection.execute(
        "INSERT INTO delivery_idempotency (userId, idempotencyKey, requestHash, saleId) VALUES (?, ?, ?, ?)",
        [req.user.userId, idempotencyKey, requestHash, data.saleId],
      );
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      const [[previous]] = await connection.execute(
        "SELECT requestHash, responseStatus, responseBody FROM delivery_idempotency WHERE userId = ? AND idempotencyKey = ?",
        [req.user.userId, idempotencyKey],
      );
      if (!previous) throw error;
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different delivery request." });
      }
      if (!previous.responseStatus || !previous.responseBody) {
        return res.status(503).json({ message: "The original delivery result is not available yet. Retry with the same Idempotency-Key." });
      }
      const body = typeof previous.responseBody === "string" ? JSON.parse(previous.responseBody) : previous.responseBody;
      res.set("Idempotency-Replayed", "true");
      return res.status(Number(previous.responseStatus)).json(body);
    }

    const [saleLines] = await connection.execute(
      `SELECT si.saleItemId, si.productId, si.productUnitId, si.quantity,
              p.productName, pu.unitName AS unit
         FROM sale_item si
         JOIN product p ON p.productId = si.productId
         JOIN product_unit pu ON pu.productUnitId = si.productUnitId
        WHERE si.saleId = ? ORDER BY si.saleItemId FOR UPDATE`,
      [data.saleId],
    );
    const saleLinesById = new Map(saleLines.map((line) => [Number(line.saleItemId), line]));
    const [[legacy]] = await connection.execute(
      `SELECT COALESCE(SUM(d.deliveredQuantity), 0) AS legacyQuantity
         FROM delivery d
         LEFT JOIN delivery_item di ON di.deliveryId = d.deliveryId
        WHERE d.saleId = ? AND di.deliveryItemId IS NULL AND d.deliveredQuantity > 0`,
      [data.saleId],
    );
    if (Number(legacy.legacyQuantity) > 0) {
      await connection.rollback();
      return res.status(409).json({ message: "This order has unallocated legacy delivery quantities. Reconcile its historical deliveries before creating line-level deliveries." });
    }

    const [reservations] = await connection.execute(
      `SELECT di.saleItemId, COALESCE(SUM(CASE WHEN d.status <> 'Failed' THEN di.quantity ELSE 0 END), 0) AS reservedQuantity
         FROM delivery_item di JOIN delivery d ON d.deliveryId = di.deliveryId
        WHERE di.saleId = ? GROUP BY di.saleItemId`,
      [data.saleId],
    );
    const reservedByLine = new Map(reservations.map((line) => [Number(line.saleItemId), Number(line.reservedQuantity)]));
    let aggregateQuantity = 0;
    const preparedItems = [];
    for (const item of data.items) {
      const line = saleLinesById.get(item.saleItemId);
      if (!line) {
        await connection.rollback();
        return res.status(400).json({ message: "A delivery item does not belong to this sale." });
      }
      const ordered = Number(line.quantity);
      const reserved = reservedByLine.get(item.saleItemId) || 0;
      const claimed = reserved + (data.status === "Failed" ? 0 : item.quantity);
      if (item.quantity > ordered + 1e-8 || claimed > ordered + 1e-8) {
        await connection.rollback();
        return res.status(409).json({ message: `Delivery quantity exceeds the remaining ${line.unit} quantity for ${line.productName}.` });
      }
      aggregateQuantity += item.quantity;
      preparedItems.push({ ...item, line, orderedQuantity: ordered });
    }

    const deliveryDate = data.deliveryDate || new Date().toISOString().slice(0, 19).replace("T", " ");
    const [result] = await connection.execute(
      `INSERT INTO delivery (saleId, deliveryDate, deliveryAddress, deliveredQuantity, status, vehicleType, deliverBy, carrier, trackingNumber)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.saleId, deliveryDate, data.deliveryAddress, aggregateQuantity, data.status, data.vehicleType, data.deliverBy, data.carrier, data.trackingNumber],
    );
    for (const item of preparedItems) {
      await connection.execute(
        `INSERT INTO delivery_item (deliveryId, saleId, saleItemId, productId, productUnitId, orderedQuantity, quantity, packagingDetails)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [result.insertId, data.saleId, item.saleItemId, item.line.productId, item.line.productUnitId, item.orderedQuantity, item.quantity, item.packagingDetails],
      );
    }
    const [deliveries] = await connection.execute(
      `SELECT d.deliveryId, d.saleId, s.saleDate, s.totalAmount, c.customerName,
              d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
              d.deliverBy, d.carrier, d.trackingNumber, d.status
         FROM delivery d JOIN sale s ON s.saleId = d.saleId
         LEFT JOIN customer c ON c.customerId = s.customerId WHERE d.deliveryId = ?`,
      [result.insertId],
    );
    const linesByDelivery = await deliveryLines(connection, [result.insertId]);
    const body = { delivery: attachLegacyFlag(deliveries, linesByDelivery)[0] };
    await connection.execute(
      `UPDATE delivery_idempotency SET deliveryId = ?, responseStatus = 201, responseBody = ?
        WHERE userId = ? AND idempotencyKey = ? AND requestHash = ?`,
      [result.insertId, JSON.stringify(body), req.user.userId, idempotencyKey, requestHash],
    );
    await connection.commit();
    return res.status(201).json(body);
  } catch (error) {
    await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The delivery was rolled back because of database contention. Retry with the same Idempotency-Key.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateDeliveryStatus(req, res, next) {
  const { status } = req.body;
  if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Pending, In Transit, Delivered, or Failed." });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[reference]] = await connection.execute("SELECT saleId FROM delivery WHERE deliveryId = ?", [req.params.id]);
    if (!reference) {
      await connection.rollback();
      return res.status(404).json({ message: "Delivery not found." });
    }
    await connection.execute("SELECT saleId FROM sale WHERE saleId = ? FOR UPDATE", [reference.saleId]);
    const [[delivery]] = await connection.execute("SELECT deliveryId, saleId, status FROM delivery WHERE deliveryId = ? FOR UPDATE", [req.params.id]);
    const [items] = await connection.execute("SELECT saleItemId, quantity FROM delivery_item WHERE deliveryId = ?", [req.params.id]);
    if (status !== "Failed" && delivery.status === "Failed") {
      for (const item of items) {
        const [[line]] = await connection.execute("SELECT quantity FROM sale_item WHERE saleItemId = ?", [item.saleItemId]);
        const [[reserved]] = await connection.execute(
          `SELECT COALESCE(SUM(di.quantity), 0) AS quantity
             FROM delivery_item di JOIN delivery d ON d.deliveryId = di.deliveryId
            WHERE di.saleItemId = ? AND di.deliveryId <> ? AND d.status <> 'Failed'`,
          [item.saleItemId, req.params.id],
        );
        if (Number(reserved.quantity) + Number(item.quantity) > Number(line.quantity) + 1e-8) {
          await connection.rollback();
          return res.status(409).json({ message: "This status would over-reserve a sale line. Refresh the order delivery details." });
        }
      }
    }
    await connection.execute("UPDATE delivery SET status = ? WHERE deliveryId = ?", [status, req.params.id]);
    await connection.commit();
    return res.json({ message: "Delivery status updated." });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
