import pool from "../config/db.js";
import {
  getCustomerSummary,
  getPurchaseHistory,
  getPaymentHistory,
  getAccountStatement,
  getPaymentAllocations,
  getOutstandingVouchers,
  getVoucherPaymentBreakdown,
  getOutstandingBalance,
} from "../services/customerAccountService.js";

export async function getCustomerProfile(req, res, next) {
  try {
    const summary = await getCustomerSummary(req.params.id);
    if (!summary) return res.status(404).json({ message: "Customer not found." });
    return res.json({ customer: summary });
  } catch (error) {
    return next(error);
  }
}

export async function getCustomerPurchases(req, res, next) {
  try {
    const { limit = "25", offset = "0", startDate, endDate, status } = req.query;
    const result = await getPurchaseHistory(req.params.id, {
      limit: Number(limit),
      offset: Number(offset),
      startDate: startDate || null,
      endDate: endDate || null,
      status: status || null,
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getCustomerPayments(req, res, next) {
  try {
    const { limit = "25", offset = "0", startDate, endDate, paymentMethod } = req.query;
    const result = await getPaymentHistory(req.params.id, {
      limit: Number(limit),
      offset: Number(offset),
      startDate: startDate || null,
      endDate: endDate || null,
      paymentMethod: paymentMethod || null,
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getCustomerStatement(req, res, next) {
  try {
    const { limit = "50", offset = "0", startDate, endDate, type } = req.query;
    const result = await getAccountStatement(req.params.id, {
      limit: Number(limit),
      offset: Number(offset),
      startDate: startDate || null,
      endDate: endDate || null,
      type: type || null,
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getCustomerOutstandingVouchers(req, res, next) {
  try {
    const vouchers = await getOutstandingVouchers(req.params.id);
    return res.json({ vouchers });
  } catch (error) {
    return next(error);
  }
}

export async function getVoucherDetail(req, res, next) {
  try {
    const detail = await getVoucherPaymentBreakdown(req.params.voucherId);
    if (!detail) return res.status(404).json({ message: "Voucher not found." });
    return res.json({ voucher: detail });
  } catch (error) {
    return next(error);
  }
}

export async function getPaymentDetail(req, res, next) {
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
    const allocations = await getPaymentAllocations(req.params.id);
    return res.json({ payment: payments[0], allocations });
  } catch (error) {
    return next(error);
  }
}

export async function recordPayment(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const customerId = Number(req.params.id);
    if (!customerId) return res.status(400).json({ message: "A valid customer is required." });

    const { amount, paymentMethod, referenceNo, paymentDate, allocations } = req.body;

    const paymentAmount = Number(amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      return res.status(400).json({ message: "Payment amount must be greater than zero." });
    }
    if (!["Cash", "Bank Transfer", "Cheque", "Other"].includes(paymentMethod)) {
      return res.status(400).json({ message: "Payment method must be Cash, Bank Transfer, Cheque, or Other." });
    }

    const [customerCheck] = await connection.execute(
      "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
      [customerId],
    );
    if (!customerCheck[0]) {
      return res.status(400).json({ message: "The selected customer is not active." });
    }

    const currentOutstanding = await getOutstandingBalance(customerId);
    if (paymentAmount > currentOutstanding) {
      return res.status(400).json({ message: "Payment amount exceeds the customer's current outstanding balance." });
    }

    if (!Array.isArray(allocations) || allocations.length === 0) {
      return res.status(400).json({ message: "At least one voucher allocation is required." });
    }

    let totalAllocated = 0;
    const validatedAllocations = [];

    for (const alloc of allocations) {
      const saleId = positiveId(alloc.saleId);
      const allocAmount = Number(alloc.amount);
      if (!saleId) continue;
      if (!Number.isFinite(allocAmount) || allocAmount <= 0) continue;

      const [vouchers] = await connection.execute(
        `SELECT s.saleId, s.totalAmount, s.status, COALESCE(allocations.paid, 0) AS paid
         FROM sale s
         LEFT JOIN (
           SELECT saleId, COALESCE(SUM(amount), 0) AS paid
           FROM payment_allocation
           GROUP BY saleId
         ) allocations ON allocations.saleId = s.saleId
         WHERE s.saleId = ? AND s.customerId = ? AND s.saleType = 'Wholesale' AND s.status = 'Completed'
         FOR UPDATE`,
        [saleId, customerId],
      );

      if (!vouchers[0]) continue;
      const outstanding = Number(vouchers[0].totalAmount) - Number(vouchers[0].paid);
      const capped = Math.min(allocAmount, outstanding);
      if (capped <= 0) continue;

      validatedAllocations.push({ saleId, amount: capped });
      totalAllocated += capped;
    }

    if (validatedAllocations.length === 0) {
      return res.status(400).json({ message: "No valid vouchers to allocate payment to." });
    }

    if (totalAllocated > paymentAmount) {
      return res.status(400).json({ message: "Total allocation exceeds the payment amount." });
    }

    const remaining = paymentAmount - totalAllocated;
    if (remaining > 0.01) {
      const last = validatedAllocations[validatedAllocations.length - 1];
      last.amount = Number((last.amount + remaining).toFixed(2));
      totalAllocated = paymentAmount;
    }

    await connection.beginTransaction();

    const actualPaymentDate = paymentDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [paymentResult] = await connection.execute(
      `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [customerId, req.user.userId, actualPaymentDate, paymentAmount, paymentMethod, referenceNo || null, "Completed"],
    );
    const paymentId = paymentResult.insertId;

    for (const alloc of validatedAllocations) {
      await connection.execute(
        `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy)
         VALUES (?, ?, ?, ?)`,
        [paymentId, alloc.saleId, alloc.amount, req.user.userId],
      );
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

    const paymentAllocations = await getPaymentAllocations(paymentId);
    return res.status(201).json({ payment: payment[0], allocations: paymentAllocations });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}
