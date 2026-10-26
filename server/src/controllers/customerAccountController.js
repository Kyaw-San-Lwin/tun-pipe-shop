import pool from "../config/db.js";
import { claimPaymentRequest, storePaymentResponse } from "../utils/paymentRequest.js";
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
    const [materialIssueAllocations] = await pool.execute(
      "SELECT allocationId, paymentId, issueId, amount, allocatedAt FROM material_issue_payment_allocation WHERE paymentId = ?",
      [req.params.id],
    );
    return res.json({ payment: payments[0], allocations, materialIssueAllocations });
  } catch (error) {
    return next(error);
  }
}

export async function recordPayment(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const customerId = Number(req.params.id);
    if (!customerId) {
      await connection.rollback();
      return res.status(400).json({ message: "A valid customer is required." });
    }

    const key = req.get("Idempotency-Key");
    const scope = `customer-payment:${customerId}`;
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId,
      scope,
      key,
      payload: { customerId, ...req.body },
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      await connection.rollback();
      res.set("Idempotency-Replayed", "true");
      return res.status(claim.status).json(claim.body);
    }

    const { amount, paymentMethod, referenceNo, paymentDate, allocations } = req.body;

    const paymentAmount = Number(amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      await connection.rollback();
      return res.status(400).json({ message: "Payment amount must be greater than zero." });
    }
    if (!["Cash", "Bank Transfer", "Cheque", "Other"].includes(paymentMethod)) {
      await connection.rollback();
      return res.status(400).json({ message: "Payment method must be Cash, Bank Transfer, Cheque, or Other." });
    }

    const [customerCheck] = await connection.execute(
      "SELECT customerId FROM customer WHERE customerId = ? AND status = 'Active'",
      [customerId],
    );
    if (!customerCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected customer is not active." });
    }

    const currentOutstanding = await getOutstandingBalance(customerId, connection);
    if (paymentAmount > currentOutstanding) {
      await connection.rollback();
      return res.status(400).json({ message: "Payment amount exceeds the customer's current outstanding balance." });
    }

    if (!Array.isArray(allocations) || allocations.length === 0) {
      await connection.rollback();
      return res.status(400).json({ message: "At least one voucher allocation is required." });
    }
    const allocationBySale = new Map();
    for (const alloc of allocations) {
      const saleId = positiveId(alloc.saleId);
      const allocAmount = Number(alloc.amount);
      if (!saleId || !Number.isFinite(allocAmount) || allocAmount <= 0) {
        await connection.rollback();
        return res.status(400).json({ message: "Every voucher allocation must have a valid sale and positive amount." });
      }
      allocationBySale.set(saleId, Number(((allocationBySale.get(saleId) || 0) + allocAmount).toFixed(2)));
    }

    const validatedAllocations = [];
    for (const saleId of [...allocationBySale.keys()].sort((a, b) => a - b)) {
      const [vouchers] = await connection.execute(
        `SELECT saleId, totalAmount FROM sale
          WHERE saleId = ? AND customerId = ? AND saleType = 'Wholesale' AND status = 'Completed'
          FOR UPDATE`,
        [saleId, customerId],
      );
      if (!vouchers[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "An allocation references a voucher that does not belong to this customer." });
      }
      const [priorAllocations] = await connection.execute(
        "SELECT amount FROM payment_allocation WHERE saleId = ? FOR UPDATE",
        [saleId],
      );
      const [priorReturns] = await connection.execute(
        `SELECT sr.totalAmount AS amount FROM sales_return sr
          WHERE sr.saleId = ? AND sr.status = 'Completed' FOR UPDATE`,
        [saleId],
      );
      const paid = priorAllocations.reduce((sum, row) => sum + Number(row.amount), 0);
      const returned = priorReturns.reduce((sum, row) => sum + Number(row.amount), 0);
      const outstanding = Number(vouchers[0].totalAmount) - paid - returned;
      const allocAmount = allocationBySale.get(saleId);
      if (allocAmount > outstanding + 0.001) {
        await connection.rollback();
        return res.status(400).json({ message: "An allocation exceeds that voucher's outstanding balance." });
      }
      validatedAllocations.push({ saleId, amount: allocAmount });
    }
    const totalAllocated = validatedAllocations.reduce((sum, alloc) => sum + alloc.amount, 0);

    if (validatedAllocations.length === 0) {
      await connection.rollback();
      return res.status(400).json({ message: "No valid vouchers to allocate payment to." });
    }

    if (Math.abs(totalAllocated - paymentAmount) > 0.001) {
      await connection.rollback();
      return res.status(400).json({ message: "Payment amount must exactly match voucher allocations. Unallocated credit is not supported." });
    }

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

    const [payment] = await connection.execute(
      `SELECT p.paymentId, p.customerId, c.customerName, p.userId, u.username, p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       JOIN customer c ON c.customerId = p.customerId
       JOIN user u ON u.userId = p.userId
       WHERE p.paymentId = ?`,
      [paymentId],
    );

    const [paymentAllocations] = await connection.execute(
      `SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt,
              s.saleDate, s.totalAmount AS saleTotal, s.status AS saleStatus
       FROM payment_allocation pa
       JOIN sale s ON s.saleId = pa.saleId
       WHERE pa.paymentId = ? ORDER BY s.saleDate, s.saleId`,
      [paymentId],
    );
    const body = {
      payment: payment[0],
      allocations: paymentAllocations.map((row) => ({ ...row, reference: `WS-${row.saleId}` })),
    };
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

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}
