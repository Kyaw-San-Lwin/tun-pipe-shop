import pool from "../config/db.js";
import { claimPaymentRequest, storePaymentResponse } from "../utils/paymentRequest.js";

const validPaymentMethods = ["Cash", "Bank Transfer", "Cheque", "Other"];
const validStatuses = ["Pending", "Completed", "Failed", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

const paymentCustomerName = `COALESCE(c.customerName,
  (SELECT NULLIF(s.customerNameSnapshot, '')
     FROM payment_allocation pa JOIN sale s ON s.saleId = pa.saleId
    WHERE pa.paymentId = p.paymentId ORDER BY pa.allocationId LIMIT 1),
  'Walk-in customer')`;

export function validatePayment(data) {
  if (!positiveId(data.customerId)) return "A valid customer is required.";
  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "Payment amount must be greater than zero.";
  if (!validPaymentMethods.includes(data.paymentMethod)) return "Payment method must be Cash, Bank Transfer, Cheque, or Other.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Pending, Completed, Failed, or Cancelled.";
  return null;
}

export async function listPayments(req, res, next) {
  try {
    const { status, method, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("p.status = ?");
      values.push(status);
    }
    if (method) {
      if (!validPaymentMethods.includes(method)) return res.status(400).json({ message: "Invalid payment method filter." });
      conditions.push("p.paymentMethod = ?");
      values.push(method);
    }
    if (search.trim()) {
      conditions.push(`(${paymentCustomerName} LIKE ? OR u.username LIKE ? OR p.referenceNo LIKE ?)`);
      values.push(`%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [payments] = await pool.execute(
      `SELECT p.paymentId, p.customerId, ${paymentCustomerName} AS customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       JOIN user u ON u.userId = p.userId
       ${where}
       ORDER BY p.paymentDate DESC, p.paymentId DESC`,
      values,
    );
    return res.json({ payments });
  } catch (error) {
    return next(error);
  }
}

export async function getPayment(req, res, next) {
  try {
    const [payments] = await pool.execute(
      `SELECT p.paymentId, p.customerId, ${paymentCustomerName} AS customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       JOIN user u ON u.userId = p.userId
       WHERE p.paymentId = ?`,
      [req.params.id],
    );
    if (!payments[0]) return res.status(404).json({ message: "Payment not found." });
    const [allocations] = await pool.execute(
      `SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt
       FROM payment_allocation pa
       WHERE pa.paymentId = ?`,
      [req.params.id],
    );
    const [materialIssueAllocations] = await pool.execute(
      `SELECT mipa.allocationId, mipa.paymentId, mipa.issueId, mipa.amount, mipa.allocatedAt
         FROM material_issue_payment_allocation mipa WHERE mipa.paymentId = ?`,
      [req.params.id],
    );
    return res.json({ payment: payments[0], allocations, materialIssueAllocations });
  } catch (error) {
    return next(error);
  }
}

export async function createPayment(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validatePayment(data);
    if (message) return res.status(400).json({ message });

    await connection.beginTransaction();
    const key = req.get("Idempotency-Key");
    const scope = "payment-create";
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId,
      scope,
      key,
      payload: data,
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      await connection.rollback();
      res.set("Idempotency-Replayed", "true");
      return res.status(claim.status).json(claim.body);
    }
    const [customerCheck] = await connection.execute(
      "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
      [data.customerId],
    );
    if (!customerCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected customer is not active." });
    }

    const saleId = data.saleId ? positiveId(data.saleId) : null;
    if (data.status !== "Failed" && data.status !== "Cancelled" && !saleId) {
      await connection.rollback();
      return res.status(400).json({ message: "A sale is required to record a completed customer payment." });
    }

    const paymentDate = data.paymentDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await connection.execute(
      `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.customerId, req.user.userId, paymentDate, Number(data.amount), data.paymentMethod, data.referenceNo || null, data.status || "Completed"],
    );
    const paymentId = result.insertId;

    if (saleId && (data.status || "Completed") === "Completed") {
      if (!saleId) {
        await connection.rollback();
        return res.status(400).json({ message: "A valid wholesale voucher is required." });
      }
      const [saleCheck] = await connection.execute(
        "SELECT saleId, saleType, totalAmount FROM sale WHERE saleId = ? AND customerId = ? AND saleType IN ('Retail', 'Wholesale') AND status = 'Completed' FOR UPDATE",
        [saleId, data.customerId],
      );
      if (!saleCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected completed sale does not belong to this customer." });
      }
      const [priorAllocations] = await connection.execute(
        "SELECT amount FROM payment_allocation WHERE saleId = ? FOR UPDATE",
        [saleId],
      );
      const [priorReturns] = await connection.execute(
        "SELECT totalAmount AS amount FROM sales_return WHERE saleId = ? AND status = 'Completed' FOR UPDATE",
        [saleId],
      );
      const outstanding = Number(saleCheck[0].totalAmount)
        - priorAllocations.reduce((sum, row) => sum + Number(row.amount), 0)
        - priorReturns.reduce((sum, row) => sum + Number(row.amount), 0);
      if (Number(data.amount) > outstanding + 0.001) {
        await connection.rollback();
        return res.status(400).json({ message: "Payment exceeds the selected sale's outstanding balance." });
      }
      await connection.execute(
        "INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)",
        [paymentId, saleId, Number(data.amount), req.user.userId],
      );
    }
    const [payment] = await connection.execute(
      `SELECT p.paymentId, p.customerId, ${paymentCustomerName} AS customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       JOIN user u ON u.userId = p.userId
       WHERE p.paymentId = ?`,
      [paymentId],
    );
    const [allocations] = await connection.execute(
      `SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt
       FROM payment_allocation pa
       WHERE pa.paymentId = ?`,
      [paymentId],
    );
    const body = { payment: payment[0], allocations };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope, key, requestHash: claim.requestHash, status: 201, body,
    });
    await connection.commit();
    return res.status(201).json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validPaymentMethods, validStatuses };
