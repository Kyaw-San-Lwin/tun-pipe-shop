import pool from "../config/db.js";

const validProcurementTypes = ["Customer Order", "Stock Replenishment"];
const validStatuses = ["Requested", "Approved", "Rejected", "Fulfilled", "Cancelled"];
const statusTransitions = {
  Requested: ["Approved", "Rejected", "Cancelled"],
  Approved: ["Fulfilled", "Cancelled"],
  Rejected: [],
  Fulfilled: [],
  Cancelled: [],
};

export function procurementStatusTransitions(status) {
  return statusTransitions[status] || [];
}

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateExternalProcurement(data) {
  if (data.customerId !== undefined && data.customerId !== null && data.customerId !== "" && !positiveId(data.customerId)) return "A valid customer is required.";
  if (data.productId !== undefined && data.productId !== null && data.productId !== "" && !positiveId(data.productId)) return "A valid product is required.";
  const quantity = Number(data.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than zero.";
  if (!Number.isInteger(quantity)) return "Quantity must be a whole number.";
  if (!data.procurementType?.trim()) return "A procurement type is required.";
  if (!validProcurementTypes.includes(data.procurementType)) return "Procurement type must be Customer Order or Stock Replenishment.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Requested, Approved, Rejected, Fulfilled, or Cancelled.";
  return null;
}

export async function listExternalProcurements(req, res, next) {
  try {
    const { status, procurementType, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("ep.status = ?");
      values.push(status);
    }
    if (procurementType) {
      if (!validProcurementTypes.includes(procurementType)) return res.status(400).json({ message: "Invalid procurement type filter." });
      conditions.push("ep.procurementType = ?");
      values.push(procurementType);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [procurements] = await pool.execute(
      `SELECT ep.procurementId, ep.customerId, c.customerName, ep.productId, p.productName,
              ep.procurementType, ep.quantity, ep.externalSource, ep.purchaseCost, ep.sellingPrice,
              ep.requestDate, ep.status, ep.createdBy, u.username AS createdByName
       FROM external_procurement ep
       JOIN user u ON u.userId = ep.createdBy
       LEFT JOIN customer c ON c.customerId = ep.customerId
       LEFT JOIN product p ON p.productId = ep.productId
       ${where}
       ORDER BY ep.requestDate DESC, ep.procurementId DESC`,
      values,
    );
    return res.json({ procurements });
  } catch (error) {
    return next(error);
  }
}

export async function getExternalProcurement(req, res, next) {
  try {
    const [procurements] = await pool.execute(
      `SELECT ep.procurementId, ep.customerId, c.customerName, ep.productId, p.productName,
              ep.procurementType, ep.quantity, ep.externalSource, ep.purchaseCost, ep.sellingPrice,
              ep.requestDate, ep.status, ep.createdBy, u.username AS createdByName
       FROM external_procurement ep
       JOIN user u ON u.userId = ep.createdBy
       LEFT JOIN customer c ON c.customerId = ep.customerId
       LEFT JOIN product p ON p.productId = ep.productId
       WHERE ep.procurementId = ?`,
      [req.params.id],
    );
    if (!procurements[0]) return res.status(404).json({ message: "External procurement not found." });
    return res.json({ procurement: procurements[0] });
  } catch (error) {
    return next(error);
  }
}

export async function updateExternalProcurementStatus(req, res, next) {
  const { status } = req.body || {};
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ message: "Choose a valid external procurement status." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[procurement]] = await connection.execute(
      "SELECT procurementId, status FROM external_procurement WHERE procurementId = ? FOR UPDATE",
      [req.params.id],
    );
    if (!procurement) {
      await connection.rollback();
      return res.status(404).json({ message: "External procurement not found." });
    }
    const allowedStatuses = procurementStatusTransitions(procurement.status);
    if (!allowedStatuses.includes(status)) {
      await connection.rollback();
      return res.status(409).json({
        message: `Cannot change procurement status from ${procurement.status} to ${status}.`,
      });
    }
    await connection.execute(
      "UPDATE external_procurement SET status = ? WHERE procurementId = ?",
      [status, procurement.procurementId],
    );
    await connection.commit();
    return res.json({ procurementId: Number(procurement.procurementId), status });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function createExternalProcurement(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateExternalProcurement(data);
    if (message) return res.status(400).json({ message });

    await connection.beginTransaction();

    if (data.customerId) {
      const [customerCheck] = await connection.execute(
        "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
        [data.customerId],
      );
      if (!customerCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected customer is not active." });
      }
    }

    if (data.productId) {
      const [productCheck] = await connection.execute(
        "SELECT productId FROM product WHERE productId = ? AND status = 'Active'",
        [data.productId],
      );
      if (!productCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected product is not active." });
      }
    }

    const requestDate = data.requestDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await connection.execute(
      `INSERT INTO external_procurement
        (customerId, productId, procurementType, quantity, externalSource, purchaseCost, sellingPrice, requestDate, status, createdBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.customerId || null,
        data.productId || null,
        data.procurementType.trim(),
        Number(data.quantity),
        data.externalSource || null,
        data.purchaseCost ? Number(data.purchaseCost) : null,
        data.sellingPrice ? Number(data.sellingPrice) : null,
        requestDate,
        data.status || "Requested",
        req.user.userId,
      ],
    );
    await connection.commit();

    return res.status(201).json({ procurementId: result.insertId, ...data });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validProcurementTypes, validStatuses };
