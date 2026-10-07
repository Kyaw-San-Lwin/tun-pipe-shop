import pool from "../config/db.js";
import { addStock, deductStock } from "../services/stockService.js";

const validStatuses = ["Pending", "Issued", "Returned", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateMaterialIssue(data) {
  if (!positiveId(data.customerId)) return "A valid customer is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Pending, Issued, Returned, or Cancelled.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "At least one material item is required.";
  return null;
}

export function validateMaterialIssueItem(item) {
  const productId = positiveId(item.productId);
  if (!productId) return "A valid product is required.";
  const issuedQuantity = Number(item.issuedQuantity);
  if (!Number.isFinite(issuedQuantity) || issuedQuantity < 0) return "Issued quantity must be zero or greater.";
  if (!Number.isInteger(issuedQuantity)) return "Issued quantity must be a whole number.";
  if (!positiveId(item.productUnitId)) return "A unit is required.";
  return null;
}

export async function listMaterialIssues(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("mi.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ?)");
      values.push(`%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [issues] = await pool.execute(
      `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
              mi.balance, u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       ${where}
       ORDER BY mi.issueDate DESC, mi.issueId DESC`,
      values,
    );
    return res.json({ issues });
  } catch (error) {
    return next(error);
  }
}

export async function getMaterialIssue(req, res, next) {
  try {
    const [issues] = await pool.execute(
      `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
              mi.balance, u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       WHERE mi.issueId = ?`,
      [req.params.id],
    );
    if (!issues[0]) return res.status(404).json({ message: "Material issue not found." });
    const [items] = await pool.execute(
      `SELECT mii.issueItemId, mii.issueId, mii.productId, p.productName,
              mii.issuedQuantity, mii.returnedQuantity, mii.balanceQuantity,
              pu.unitName AS unit, mii.productUnitId
       FROM material_issue_item mii
       JOIN product p ON p.productId = mii.productId
       JOIN product_unit pu ON pu.productUnitId = mii.productUnitId
       WHERE mii.issueId = ?
       ORDER BY mii.issueItemId`,
      [req.params.id],
    );
    return res.json({ issue: { ...issues[0], items } });
  } catch (error) {
    return next(error);
  }
}

export async function createMaterialIssue(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateMaterialIssue(data);
    if (message) return res.status(400).json({ message });

    for (const item of data.items) {
      const itemError = validateMaterialIssueItem(item);
      if (itemError) return res.status(400).json({ message: itemError });
    }

    await connection.beginTransaction();
    const [customerCheck] = await connection.execute(
      "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
      [data.customerId],
    );
    if (!customerCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected customer is not active." });
    }

    const issueDate = data.issueDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await connection.execute(
      `INSERT INTO material_issue (customerId, issueDate, status, balance, createdBy)
       VALUES (?, ?, ?, ?, ?)`,
      [data.customerId, issueDate, data.status || "Pending", 0, req.user.userId],
    );
    const issueId = result.insertId;

    let totalBalance = 0;
    for (const item of data.items) {
      const productId = Number(item.productId);
      const productUnitId = Number(item.productUnitId);
      const issuedQty = Number(item.issuedQuantity);
      const returnedQty = Number(item.returnedQuantity) || 0;
      const balanceQty = issuedQty - returnedQty;
      totalBalance += balanceQty;

      await connection.execute(
        `INSERT INTO material_issue_item
         (issueId, productId, productUnitId, issuedQuantity, returnedQuantity, balanceQuantity)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [issueId, productId, productUnitId, issuedQty, returnedQty, balanceQty],
      );
    }

    await connection.execute(
      "UPDATE material_issue SET balance = ? WHERE issueId = ?",
      [totalBalance, issueId],
    );

    await connection.commit();
    const [issue] = await pool.execute(
      `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
              mi.balance, u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       WHERE mi.issueId = ?`,
      [issueId],
    );
    return res.status(201).json({ issue: issue[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateMaterialIssueStatus(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) {
      await connection.release();
      return res.status(400).json({ message: "Status must be Pending, Issued, Returned, or Cancelled." });
    }

    const [issues] = await connection.execute(
      "SELECT issueId, status FROM material_issue WHERE issueId = ? FOR UPDATE",
      [req.params.id],
    );
    if (!issues[0]) {
      return res.status(404).json({ message: "Material issue not found." });
    }

    const currentStatus = issues[0].status;
    if (currentStatus === status) {
      return res.status(400).json({ message: `Issue is already ${status}.` });
    }

    const [items] = await connection.execute(
      `SELECT issueItemId, productId, productUnitId, issuedQuantity, returnedQuantity
       FROM material_issue_item
       WHERE issueId = ?`,
      [req.params.id],
    );

    await connection.beginTransaction();

    if (status === "Issued" && currentStatus === "Pending") {
      for (const item of items) {
        const netQty = Number(item.issuedQuantity) - Number(item.returnedQuantity);
        if (netQty > 0) {
          await deductStock(connection, {
            productId: item.productId,
            productUnitId: item.productUnitId,
            quantity: netQty,
            movementType: "Adjustment",
            reason: `Material Issue #${req.params.id}`,
            createdBy: req.user.userId,
          });
        }
      }
    } else if (
      status === "Returned" &&
      (currentStatus === "Issued" || currentStatus === "Partially Returned")
    ) {
      for (const item of items) {
        const netQty = Number(item.issuedQuantity) - Number(item.returnedQuantity);
        if (netQty > 0) {
          await addStock(connection, {
            productId: item.productId,
            productUnitId: item.productUnitId,
            warehouseId: item.warehouseId || 1,
            quantity: netQty,
            movementType: "Return",
            reason: `Return from material issue #${req.params.id}`,
            createdBy: req.user.userId,
          });
        }
      }
    } else if (status === "Cancelled" && currentStatus === "Issued") {
      for (const item of items) {
        const netQty = Number(item.issuedQuantity) - Number(item.returnedQuantity);
        if (netQty > 0) {
          await addStock(connection, {
            productId: item.productId,
            productUnitId: item.productUnitId,
            warehouseId: item.warehouseId || 1,
            quantity: netQty,
            movementType: "Correction",
            reason: `Restoration from cancelled material issue #${req.params.id}`,
            createdBy: req.user.userId,
          });
        }
      }
    }

    await connection.execute(
      "UPDATE material_issue SET status = ? WHERE issueId = ?",
      [status, req.params.id],
    );
    await connection.commit();

    const [updatedIssue] = await pool.execute(
      `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status, mi.balance,
              u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       WHERE mi.issueId = ?`,
      [req.params.id],
    );
    return res.json({ issue: updatedIssue[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
