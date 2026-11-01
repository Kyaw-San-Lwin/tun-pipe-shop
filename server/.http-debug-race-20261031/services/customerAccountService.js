import pool from "../config/db.js";

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export async function getOutstandingBalance(customerId, connection) {
  const id = positiveId(customerId);
  if (!id) return 0;

  const db = connection || pool;
  const lockClause = connection ? " FOR UPDATE" : "";
  const [[row]] = await db.execute(
    `SELECT 
       COALESCE(sales.total, 0) AS salesTotal,
       COALESCE(payments.total, 0) AS paymentsTotal,
       COALESCE(returns.total, 0) AS returnsTotal
     FROM customer c
     LEFT JOIN (
        SELECT customerId, COALESCE(SUM(totalAmount), 0) AS total
        FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed'
        GROUP BY customerId
      ) sales ON sales.customerId = c.customerId
 LEFT JOIN (
        SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS total
        FROM payment p
        WHERE p.status = 'Completed'
          AND NOT EXISTS (SELECT 1 FROM material_issue_payment_allocation mipa WHERE mipa.paymentId = p.paymentId)
        GROUP BY p.customerId
      ) payments ON payments.customerId = c.customerId
     LEFT JOIN (
        SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS total
        FROM sales_return sr
        JOIN sale s ON s.saleId = sr.saleId
        WHERE sr.status = 'Completed'
        GROUP BY s.customerId
      ) returns ON returns.customerId = c.customerId
     WHERE c.customerId = ?${lockClause}`,
    [id],
  );

  if (!row) return 0;
  return Number(row.salesTotal) - Number(row.paymentsTotal) - Number(row.returnsTotal);
}

export async function getCustomerSummary(customerId) {
  const id = positiveId(customerId);
  if (!id) return null;

  const [[customer]] = await pool.execute(
    "SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt FROM customer WHERE customerId = ?",
    [id],
  );
  if (!customer) return null;

  const outstanding = await getOutstandingBalance(id);

  const [[lastPurchase]] = await pool.execute(
    `SELECT MAX(s.saleDate) AS lastPurchaseDate
     FROM sale s
     WHERE s.customerId = ? AND s.saleType = 'Wholesale' AND s.status = 'Completed'`,
    [id],
  );

  const [[lastPayment]] = await pool.execute(
    `SELECT MAX(p.paymentDate) AS lastPaymentDate
     FROM payment p
     WHERE p.customerId = ? AND p.status = 'Completed'`,
    [id],
  );

  const [[recentPurchase]] = await pool.execute(
    `SELECT COALESCE(SUM(s.totalAmount), 0) AS total
     FROM sale s
     WHERE s.customerId = ? AND s.saleType = 'Wholesale' AND s.status = 'Completed'
       AND s.saleDate >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    [id],
  );

  const [[recentPayment]] = await pool.execute(
    `SELECT COALESCE(SUM(p.amount), 0) AS total
     FROM payment p
     WHERE p.customerId = ? AND p.status = 'Completed'
       AND p.paymentDate >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    [id],
  );

  return {
    customerId: customer.customerId,
    customerName: customer.customerName,
    phone: customer.phone,
    deliveryAddress: customer.deliveryAddress,
     customerType: customer.customerType,
     status: customer.status,
    createdAt: customer.createdAt,
    customerOutstandingBalance: outstanding,
    lastPurchaseDate: lastPurchase?.lastPurchaseDate || null,
    lastPaymentDate: lastPayment?.lastPaymentDate || null,
    recentPurchaseTotal: Number(recentPurchase?.total || 0),
    recentPaymentTotal: Number(recentPayment?.total || 0),
  };
}

export async function getPurchaseHistory(customerId, { limit = 25, offset = 0, startDate, endDate, status } = {}) {
  const id = positiveId(customerId);
  if (!id) return { purchases: [], pagination: { currentPage: 1, pageSize: limit, totalItems: 0, totalPages: 0 } };

  const conditions = ["s.customerId = ?", "s.saleType = 'Wholesale'"];
  const values = [id];

  if (startDate) {
    conditions.push("DATE(s.saleDate) >= ?");
    values.push(startDate);
  }
  if (endDate) {
    conditions.push("DATE(s.saleDate) <= ?");
    values.push(endDate);
  }
  if (status) {
    if (!["Completed", "Cancelled", "Draft"].includes(status)) throw new Error("Invalid status filter.");
    conditions.push("s.status = ?");
    values.push(status);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;

  const [[countResult]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM sale s ${where}`,
    values,
  );

  const totalItems = Number(countResult.total);
  const totalPages = Math.ceil(totalItems / limit);
  const currentPage = Math.floor(offset / limit) + 1;

  const [purchases] = await pool.execute(
    `SELECT s.saleId, s.saleDate, s.totalAmount, s.status, s.previousOutstanding, s.amountDue, s.paymentAtVoucher, s.balanceAfter,
            COALESCE(allocations.paid, 0) AS paymentApplied,
            c.customerName
     FROM sale s
     LEFT JOIN customer c ON c.customerId = s.customerId
     LEFT JOIN (
       SELECT saleId, COALESCE(SUM(amount), 0) AS paid
       FROM payment_allocation
       GROUP BY saleId
     ) allocations ON allocations.saleId = s.saleId
     ${where}
     ORDER BY s.saleDate DESC, s.saleId DESC
     LIMIT ? OFFSET ?`,
    [...values, limit, offset],
  );

  const formatted = purchases.map((p) => {
    const voucherTotal = Number(p.totalAmount);
    const paidToDate = Number(p.paymentApplied || 0);
    const voucherBalance = Number((voucherTotal - paidToDate).toFixed(2));
    return {
      saleId: p.saleId,
      reference: `WS-${p.saleId}`,
      saleDate: p.saleDate,
      voucherTotal,
      paidToDate,
      voucherBalance,
      paymentStatus: p.status === "Cancelled" ? "Cancelled" : computePaymentStatus(voucherTotal, paidToDate),
      // Historical customer-level snapshot at voucher creation time
      previousOutstanding: Number(p.previousOutstanding || 0),
      amountDue: Number(p.amountDue || 0),
      paymentAtVoucher: Number(p.paymentAtVoucher || 0),
      customerBalanceAfterVoucher: Number(p.balanceAfter || 0),
      customerName: p.customerName,
      status: p.status,
    };
  });

  return {
    purchases: formatted,
    pagination: { currentPage, pageSize: limit, totalItems, totalPages },
  };
}

export async function getPaymentHistory(customerId, { limit = 25, offset = 0, startDate, endDate, paymentMethod } = {}) {
  const id = positiveId(customerId);
  if (!id) return { payments: [], pagination: { currentPage: 1, pageSize: limit, totalItems: 0, totalPages: 0 } };

  const conditions = ["p.customerId = ?"];
  const values = [id];

  if (startDate) {
    conditions.push("DATE(p.paymentDate) >= ?");
    values.push(startDate);
  }
  if (endDate) {
    conditions.push("DATE(p.paymentDate) <= ?");
    values.push(endDate);
  }
  if (paymentMethod) {
    conditions.push("p.paymentMethod = ?");
    values.push(paymentMethod);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;

  const [[countResult]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM payment p ${where}`,
    values,
  );

  const totalItems = Number(countResult.total);
  const totalPages = Math.ceil(totalItems / limit);
  const currentPage = Math.floor(offset / limit) + 1;

  const [payments] = await pool.execute(
    `SELECT p.paymentId, p.paymentDate, p.amount, p.paymentMethod, p.referenceNo, p.status,
            u.username AS createdByName,
            COUNT(DISTINCT pa.allocationId) AS voucherCount,
            COUNT(DISTINCT mipa.issueId) AS materialIssueCount
     FROM payment p
     LEFT JOIN user u ON u.userId = p.userId
     LEFT JOIN payment_allocation pa ON pa.paymentId = p.paymentId
     LEFT JOIN material_issue_payment_allocation mipa ON mipa.paymentId = p.paymentId
     ${where}
     GROUP BY p.paymentId
     ORDER BY p.paymentDate DESC, p.paymentId DESC
     LIMIT ? OFFSET ?`,
    [...values, limit, offset],
  );

  const formatted = payments.map((p) => ({
    ...p,
    reference: `PAY-${p.paymentId}`,
    appliedTo: p.materialIssueCount > 0
      ? `Applied to ${p.materialIssueCount} material issue${p.materialIssueCount !== 1 ? "s" : ""}`
      : p.voucherCount > 0 ? `Applied to ${p.voucherCount} voucher${p.voucherCount !== 1 ? "s" : ""}` : "Not allocated",
  }));

  return {
    payments: formatted,
    pagination: { currentPage, pageSize: limit, totalItems, totalPages },
  };
}

export async function getPaymentAllocations(paymentId) {
  const id = positiveId(paymentId);
  if (!id) return [];

  const [allocations] = await pool.execute(
    `SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt,
            s.saleDate, s.totalAmount AS saleTotal, s.status AS saleStatus
     FROM payment_allocation pa
     JOIN sale s ON s.saleId = pa.saleId
     WHERE pa.paymentId = ?
     ORDER BY s.saleDate ASC, s.saleId ASC`,
    [id],
  );

  return allocations.map((a) => ({
    ...a,
    reference: `WS-${a.saleId}`,
  }));
}

export async function getOutstandingVouchers(customerId) {
  const id = positiveId(customerId);
  if (!id) return [];

  const [vouchers] = await pool.execute(
    `SELECT s.saleId, s.saleDate, s.totalAmount,
            COALESCE(allocations.paid, 0) AS paid,
            COALESCE(returns.returned, 0) AS returned,
            s.totalAmount - COALESCE(allocations.paid, 0) - COALESCE(returns.returned, 0) AS outstanding,
            s.status
     FROM sale s
     LEFT JOIN (
       SELECT saleId, COALESCE(SUM(amount), 0) AS paid
       FROM payment_allocation
       GROUP BY saleId
     ) allocations ON allocations.saleId = s.saleId
     LEFT JOIN (
       SELECT sr.saleId, COALESCE(SUM(sr.totalAmount), 0) AS returned
       FROM sales_return sr WHERE sr.status = 'Completed' GROUP BY sr.saleId
     ) returns ON returns.saleId = s.saleId
     WHERE s.customerId = ? AND s.saleType = 'Wholesale' AND s.status = 'Completed'
       AND s.totalAmount > COALESCE(allocations.paid, 0) + COALESCE(returns.returned, 0)
     ORDER BY s.saleDate ASC, s.saleId ASC`,
    [id],
  );

  return vouchers.map((v) => {
    const voucherTotal = Number(v.totalAmount);
    const paidToDate = Number(v.paid || 0);
    const voucherBalance = Number((voucherTotal - paidToDate - Number(v.returned || 0)).toFixed(2));
    return {
      saleId: v.saleId,
      reference: `WS-${v.saleId}`,
      saleDate: v.saleDate,
      voucherTotal,
      paidToDate,
      voucherBalance,
      status: v.status,
    };
  });
}

export async function getAccountStatement(customerId, { limit = 50, offset = 0, startDate, endDate, type } = {}) {
  const id = positiveId(customerId);
  if (!id) return { statement: [], pagination: { currentPage: 1, pageSize: limit, totalItems: 0, totalPages: 0 } };

  const events = [];

  const saleConditions = ["s.customerId = ?", "s.saleType = 'Wholesale'"];
  const saleValues = [id];
  if (startDate) { saleConditions.push("DATE(s.saleDate) >= ?"); saleValues.push(startDate); }
  if (endDate) { saleConditions.push("DATE(s.saleDate) <= ?"); saleValues.push(endDate); }
  if (!type || type === "voucher") {
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.saleDate, s.totalAmount, s.status, 'voucher' AS eventType
       FROM sale s
       WHERE ${saleConditions.join(" AND ")}`,
      saleValues,
    );
    events.push(...sales.map((s) => ({ ...s, reference: `WS-${s.saleId}` })));
  }

  const paymentConditions = ["p.customerId = ?"];
  const paymentValues = [id];
  if (startDate) { paymentConditions.push("DATE(p.paymentDate) >= ?"); paymentValues.push(startDate); }
  if (endDate) { paymentConditions.push("DATE(p.paymentDate) <= ?"); paymentValues.push(endDate); }
  if (!type || type === "payment") {
    const [payments] = await pool.execute(
      `SELECT p.paymentId, p.paymentDate, p.amount, p.status, 'payment' AS eventType
       FROM payment p
       WHERE ${paymentConditions.join(" AND ")}
         AND NOT EXISTS (SELECT 1 FROM material_issue_payment_allocation mipa WHERE mipa.paymentId = p.paymentId)`,
      paymentValues,
    );
    events.push(...payments.map((p) => ({ ...p, reference: `PAY-${p.paymentId}` })));
  }

  const returnConditions = ["s.customerId = ?"];
  const returnValues = [id];
  if (startDate) { returnConditions.push("DATE(sr.returnDate) >= ?"); returnValues.push(startDate); }
  if (endDate) { returnConditions.push("DATE(sr.returnDate) <= ?"); returnValues.push(endDate); }
  if (!type || type === "return") {
    const [returns] = await pool.execute(
      `SELECT sr.returnId, sr.returnDate, sr.totalAmount, sr.status, 'return' AS eventType
       FROM sales_return sr
       JOIN sale s ON s.saleId = sr.saleId
       WHERE ${returnConditions.join(" AND ")}`,
      returnValues,
    );
    events.push(...returns.map((r) => ({ ...r, reference: `RTN-${r.returnId}` })));
  }

  events.sort((a, b) => {
    const dateA = new Date(a.saleDate || a.paymentDate || a.returnDate);
    const dateB = new Date(b.saleDate || b.paymentDate || b.returnDate);
    if (dateA.getTime() !== dateB.getTime()) return dateA.getTime() - dateB.getTime();
    return (a.saleId || a.paymentId || a.returnId) - (b.saleId || b.paymentId || b.returnId);
  });

  let runningBalance = 0;
  const statement = events.map((event) => {
    let amount = 0;
    let label = "";
    if ( event.eventType === "voucher") {
      amount = Number(event.totalAmount);
      label = `Voucher ${event.reference}`;
      runningBalance += amount;
    } else if ( event.eventType === "payment") {
      amount = -Number(event.amount);
      label = `Payment ${event.reference}`;
      runningBalance += amount;
    } else if ( event.eventType === "return") {
      amount = -Number(event.totalAmount);
      label = `Return ${event.reference}`;
      runningBalance += amount;
    }
    return {
      date: event.saleDate || event.paymentDate || event.returnDate,
      type: event.eventType,
      label,
      reference: event.reference,
      amount: Number(amount.toFixed(2)),
      balance: Number(runningBalance.toFixed(2)),
      status: event.status,
    };
  });

  statement.reverse();

  const totalItems = statement.length;
  const totalPages = Math.ceil(totalItems / limit);
  const currentPage = Math.floor(offset / limit) + 1;
  const paginated = statement.slice(offset, offset + limit);

  return {
    statement: paginated.map((row) => ({
      date: row.date,
      type: row.type,
      reference: row.reference,
      label: row.label,
      amount: row.amount,
      balance: row.balance,
      status: row.status,
    })),
    pagination: { currentPage, pageSize: limit, totalItems, totalPages },
  };
}

export async function getVoucherPaymentBreakdown(saleId) {
  const id = positiveId(saleId);
  if (!id) return null;

  const [saleRows] = await pool.execute(
    "SELECT s.saleId, s.saleDate, s.totalAmount, s.previousOutstanding, s.amountDue, s.paymentAtVoucher, s.balanceAfter, s.status, s.customerId, c.customerName FROM sale s LEFT JOIN customer c ON c.customerId = s.customerId WHERE s.saleId = ?",
    [id],
  );
  const sale = saleRows[0];
  if (!sale) return null;

  const [allocations] = await pool.execute(
    `SELECT pa.allocationId, pa.amount, pa.allocatedAt, p.paymentId, p.paymentDate, p.paymentMethod, p.referenceNo, p.status
     FROM payment_allocation pa
     JOIN payment p ON p.paymentId = pa.paymentId
     WHERE pa.saleId = ?
     ORDER BY p.paymentDate ASC, p.paymentId ASC`,
    [id],
  );

  const totalAllocated = allocations.reduce((sum, a) => sum + Number(a.amount), 0);
  const voucherTotal = Number(sale.totalAmount);
  const paidToDate = totalAllocated;
  const voucherBalance = Number((voucherTotal - paidToDate).toFixed(2));

  return {
    saleId: sale.saleId,
    reference: `WS-${sale.saleId}`,
    saleDate: sale.saleDate,
    voucherTotal,
    paidToDate,
    voucherBalance,
    paymentStatus: sale.status === "Cancelled" ? "Cancelled" : computePaymentStatus(voucherTotal, paidToDate),
    // Historical customer-level snapshot at voucher creation time
    previousOutstanding: Number(sale.previousOutstanding || 0),
    amountDue: Number(sale.amountDue || 0),
    paymentAtVoucher: Number(sale.paymentAtVoucher || 0),
    customerBalanceAfterVoucher: Number(sale.balanceAfter || 0),
    customerId: sale.customerId,
    customerName: sale.customerName,
    status: sale.status,
    allocations: allocations.map((a) => ({
      ...a,
      reference: `PAY-${a.paymentId}`,
      amount: Number(a.amount),
    })),
  };
}

export function computePaymentStatus(total, paid) {
  const sales = Number(total) || 0;
  const payments = Number(paid) || 0;
  const balance = sales - payments;
  if (!sales && !payments) return "UNPAID";
  if (balance <= 0) return "PAID";
  if (payments > 0) return "PARTIALLY PAID";
  return "UNPAID";
}

export async function getAllOutstandingBalances({ search = "" } = {}) {
  const conditions = [];
  const values = [];
  if (search.trim()) {
    conditions.push("c.customerName LIKE ?");
    values.push(`%${search.trim()}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const queryBalances = (excludeMaterialIssuePayments) => pool.execute(
    `SELECT c.customerId, c.customerName, c.customerType,
             COALESCE(sales.totalSales, 0) AS totalSales,
             COALESCE(payments.totalPayments, 0) AS totalPayments,
             COALESCE(returns.totalReturns, 0) AS totalReturns,
             (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance
      FROM customer c
      LEFT JOIN (
        SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales
        FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed'
        GROUP BY customerId
      ) sales ON sales.customerId = c.customerId
      LEFT JOIN (
        SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments
        FROM payment p
        WHERE p.status = 'Completed'
          ${excludeMaterialIssuePayments ? "AND NOT EXISTS (SELECT 1 FROM material_issue_payment_allocation mipa WHERE mipa.paymentId = p.paymentId)" : ""}
        GROUP BY p.customerId
      ) payments ON payments.customerId = c.customerId
      LEFT JOIN (
        SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns
        FROM sales_return sr
        JOIN sale s ON s.saleId = sr.saleId
        WHERE sr.status = 'Completed'
        GROUP BY s.customerId
      ) returns ON returns.customerId = c.customerId
      ${where}
      ORDER BY outstandingBalance DESC, c.customerName`,
    values,
  );

  let rows;
  try {
    [rows] = await queryBalances(true);
  } catch (error) {
    // Older installed schemas may not yet have the issue-payment allocation table.
    // Without that table, payment rows cannot be allocated to material issues.
    if (error.code !== "ER_NO_SUCH_TABLE" || !String(error.message).includes("material_issue_payment_allocation")) {
      throw error;
    }
    [rows] = await queryBalances(false);
  }
  return rows.map((r) => ({
    ...r,
    totalSales: Number(r.totalSales),
    totalPayments: Number(r.totalPayments),
    totalReturns: Number(r.totalReturns),
    outstandingBalance: Number(r.outstandingBalance),
  }));
}
