import pool from "../config/db.js";

const validPaymentMethods = ["Cash", "Bank Transfer", "Cheque", "Other"];
const validStatuses = ["Pending", "Completed", "Failed", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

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
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [payments] = await pool.execute(
      `SELECT p.paymentId, p.customerId, c.customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       JOIN customer c ON c.customerId = p.customerId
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
      `SELECT p.paymentId, p.customerId, c.customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       JOIN customer c ON c.customerId = p.customerId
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
    return res.json({ payment: payments[0], allocations });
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
    const [customerCheck] = await connection.execute(
      "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
      [data.customerId],
    );
    if (!customerCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected customer is not active." });
    }

    const paymentDate = data.paymentDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await connection.execute(
      `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.customerId, req.user.userId, paymentDate, Number(data.amount), data.paymentMethod, data.referenceNo || null, data.status || "Completed"],
    );
    const paymentId = result.insertId;

    if (data.saleId && positiveId(data.saleId)) {
      const [saleCheck] = await connection.execute(
        "SELECT saleId, totalAmount FROM sale WHERE saleId = ? AND customerId = ? AND saleType = 'Wholesale' AND status = 'Completed'",
        [data.saleId, data.customerId],
      );
      if (saleCheck[0]) {
        const existingAllocations = await connection.execute(
          "SELECT COALESCE(SUM(amount), 0) AS paid FROM payment_allocation WHERE saleId = ?",
          [data.saleId],
        );
        const paid = Number(existingAllocations[0][0]?.paid || 0);
        const outstanding = Number(saleCheck[0].totalAmount) - paid;
        const allocAmount = Math.min(Number(data.amount), outstanding);
        if (allocAmount > 0) {
          await connection.execute(
            "INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy) VALUES (?, ?, ?, ?)",
            [paymentId, data.saleId, allocAmount, req.user.userId],
          );
        }
      }
    }

    await connection.commit();

    const [payment] = await pool.execute(
      `SELECT p.paymentId, p.customerId, c.customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       JOIN customer c ON c.customerId = p.customerId
       JOIN user u ON u.userId = p.userId
       WHERE p.paymentId = ?`,
      [paymentId],
    );
    const [allocations] = await pool.execute(
      `SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt
       FROM payment_allocation pa
       WHERE pa.paymentId = ?`,
      [paymentId],
    );
    return res.status(201).json({ payment: payment[0], allocations });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export { validPaymentMethods, validStatuses };
