import pool from "../config/db.js";
import { addStock, deductStock, resolveInventoryQuantity } from "../services/stockService.js";
import { getOutstandingBalance } from "../services/customerAccountService.js";
import { hashLogicalRequest, isValidIdempotencyKey } from "../utils/idempotency.js";

const validSaleTypes = ["Retail", "Wholesale"];
const validStatuses = ["Draft", "Completed", "Cancelled"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0
    ? Number(value)
    : null;
}

function optionalText(value) {
  return typeof value === "string" ? value.trim() || null : null;
}

export function validateSale(data) {
  if (
    data.customerId !== undefined &&
    data.customerId !== null &&
    data.customerId !== "" &&
    !positiveId(data.customerId)
  )
    return "A valid customer is required.";
  if (!validSaleTypes.includes(data.saleType))
    return "Sale type must be Retail or Wholesale.";
  if (data.status && !validStatuses.includes(data.status))
    return "Status must be Draft, Completed, or Cancelled.";
  if (!Array.isArray(data.items) || data.items.length === 0)
    return "At least one product line is required.";
  const discount = Number(data.discount);
  if (Number.isNaN(discount) || discount < 0)
    return "Discount must be zero or greater.";
  if (data.payment) {
    if (!data.payment || typeof data.payment !== "object" || Array.isArray(data.payment))
      return "Payment details must be an object.";
    const paymentAmount = Number(data.payment.amount);
    if (Number.isNaN(paymentAmount) || paymentAmount < 0)
      return "Payment amount must be zero or greater.";
    if (
      !["Cash", "Bank Transfer", "Cheque", "Other"].includes(
        data.payment.paymentMethod,
      )
    )
      return "Payment method must be Cash, Bank Transfer, Cheque, or Other.";
  }
  if ((data.status || "Completed") === "Completed" && data.saleType === "Retail"
    && saleTotal(data.items, data.discount) > 0
    && (!data.payment || !(Number(data.payment.amount) > 0))) {
    return "A completed retail sale requires full payment at checkout.";
  }
  return null;
}

export function validateSaleItem(item, allowDecimal = false) {
  const productId = positiveId(item.productId);
  if (!productId) return "A valid product is required.";
  const quantity = Number(item.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0)
    return "Quantity must be greater than zero.";
  if (!allowDecimal && !Number.isInteger(quantity)) return "Quantity must be a whole number.";
  if (allowDecimal && Math.abs(quantity - Math.round(quantity * 1000) / 1000) > 1e-9)
    return "Quantity can have at most three decimal places.";
  if (!positiveId(item.productUnitId)) return "A valid unit is required.";
  const unitPrice = Number(item.unitPrice);
  if (!Number.isFinite(unitPrice) || unitPrice < 0)
    return "Unit price must be zero or greater.";
  return null;
}

export function saleTotal(items, discount) {
  const itemsTotal = items.reduce(
    (sum, item) => sum + Number(item.quantity) * Number(item.unitPrice),
    0,
  );
  const discountValue = Number(discount);
  const discountNumber = Number.isFinite(discountValue) ? discountValue : 0;
  return Math.max(0, itemsTotal - discountNumber);
}

function sameMoney(left, right) {
  return Math.round(Number(left) * 100) === Math.round(Number(right) * 100);
}

async function applyAuthoritativePrices(connection, items, saleType, customerId, role) {
  const unitIds = [...new Set(items.map((item) => Number(item.productUnitId)))];
  const placeholders = unitIds.map(() => "?").join(",");
  const [rows] = await connection.execute(
    `SELECT pu.productUnitId, pu.productId, pu.status AS unitStatus, pu.isSalesUnit,
            p.status AS productStatus, pr.pricingMethod, pr.fixedPrice,
            pr.customerId, pr.status AS ruleStatus
       FROM product_unit pu
       JOIN product p ON p.productId = pu.productId
       LEFT JOIN pricing_rule pr ON pr.productUnitId = pu.productUnitId AND pr.status = 'Active'
      WHERE pu.productUnitId IN (${placeholders})
      ORDER BY pr.customerId IS NOT NULL, pr.pricingRuleId
      `,
    unitIds,
  );
  const byUnit = new Map();
  for (const row of rows) {
    const list = byUnit.get(Number(row.productUnitId)) || [];
    list.push(row);
    byUnit.set(Number(row.productUnitId), list);
  }

  let subtotal = 0;
  const pricedItems = items.map((item) => {
    const unitId = Number(item.productUnitId);
    const unitRows = byUnit.get(unitId) || [];
    const matchingUnit = unitRows.find((row) => Number(row.productId) === Number(item.productId));
    if (!matchingUnit || matchingUnit.unitStatus !== "Active" || !matchingUnit.isSalesUnit || matchingUnit.productStatus !== "Active") {
      throw Object.assign(new Error("A selected product or sales unit is not active."), { statusCode: 400 });
    }
    const rules = unitRows.filter((row) => Number(row.productId) === Number(item.productId) && row.ruleStatus === "Active");
    const applicable = (method) => {
      const customerRule = customerId
        ? rules.find((rule) => rule.pricingMethod === method && Number(rule.customerId) === Number(customerId))
        : undefined;
      return customerRule || rules.find((rule) => rule.pricingMethod === method && rule.customerId == null);
    };
    let rule = saleType === "Wholesale" ? applicable("WholesaleFixed") : applicable("Fixed");
    if (!rule && saleType === "Wholesale") rule = applicable("Fixed");
    if (!rule && saleType === "Retail") rule = applicable("WholesaleFixed");
    const authoritativePrice = rule ? Number(rule.fixedPrice) : null;
    const requestedPrice = Number(item.unitPrice);
    if (authoritativePrice === null && role !== "Owner") {
      throw Object.assign(new Error("No applicable price is configured for this product and customer."), { statusCode: 400 });
    }
    if (authoritativePrice !== null && !sameMoney(requestedPrice, authoritativePrice) && role !== "Owner") {
      throw Object.assign(new Error("Only an Owner may override the configured product price."), { statusCode: 403 });
    }
    const unitPrice = role === "Owner" && authoritativePrice !== null && !sameMoney(requestedPrice, authoritativePrice)
      ? requestedPrice
      : authoritativePrice ?? requestedPrice;
    subtotal += Number(item.quantity) * unitPrice;
    return { ...item, unitPrice };
  });
  return { items: pricedItems, subtotal };
}

export function normalizeSaleIdempotencyPayload(data) {
  const customerContact = data.customerContact || {};
  return {
    customerId: data.customerId ? Number(data.customerId) : null,
    customerContact: {
      name: optionalText(customerContact.name),
      address: optionalText(customerContact.address),
      phone: optionalText(customerContact.phone),
    },
    notes: optionalText(data.notes),
    saleType: data.saleType,
    saleDate: data.saleDate || null,
    status: data.status || "Completed",
    discount: Number.isFinite(Number(data.discount)) ? Number(data.discount) : 0,
    items: data.items.map((item) => ({
      productId: Number(item.productId),
      productUnitId: Number(item.productUnitId),
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      actualLength: item.actualLength ? Number(item.actualLength) : null,
    })),
    payment: data.payment ? {
      amount: Number(data.payment.amount),
      paymentMethod: data.payment.paymentMethod,
      referenceNo: data.payment.referenceNo || null,
      paymentDate: data.payment.paymentDate || null,
    } : null,
  };
}

export async function listSales(req, res, next) {
  try {
    const { status, saleType, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status))
        return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("s.status = ?");
      values.push(status);
    }
    if (saleType) {
      if (!validSaleTypes.includes(saleType))
        return res.status(400).json({ message: "Invalid sale type filter." });
      conditions.push("s.saleType = ?");
      values.push(saleType);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const paginated = req.query.page !== undefined || req.query.pageSize !== undefined;
    let pagination;
    let pageValues = [];
    if (paginated) {
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        return res.status(400).json({ message: "Page must be positive and pageSize must be between 1 and 100." });
      }
      const [[count]] = await pool.execute(
        `SELECT COUNT(*) AS totalItems FROM sale s JOIN user u ON u.userId = s.userId LEFT JOIN customer c ON c.customerId = s.customerId ${where}`,
        values,
      );
      const totalItems = Number(count.totalItems);
      pagination = { currentPage: page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
      pageValues = [pageSize, (page - 1) * pageSize];
    }
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName, s.customerPhoneSnapshot AS customerPhone, s.customerAddressSnapshot AS customerAddress, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status, s.fulfilmentStatus,
              s.previousOutstanding, s.amountDue, s.paymentAtVoucher, s.balanceAfter,
              COALESCE(allocations.paid, 0) AS paymentApplied
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       LEFT JOIN (
         SELECT saleId, COALESCE(SUM(amount), 0) AS paid
         FROM payment_allocation
         GROUP BY saleId
       ) allocations ON allocations.saleId = s.saleId
       ${where}
       ORDER BY s.saleDate DESC, s.saleId DESC
       ${paginated ? "LIMIT ? OFFSET ?" : ""}`,
      [...values, ...pageValues],
    );
    return res.json({ sales, ...(pagination ? { pagination } : {}) });
  } catch (error) {
    return next(error);
  }
}

export async function getSale(req, res, next) {
  try {
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName, s.customerPhoneSnapshot AS customerPhone, s.customerAddressSnapshot AS customerAddress, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status, s.fulfilmentStatus, s.fulfilledAt,
              s.previousOutstanding, s.amountDue, s.paymentAtVoucher, s.balanceAfter
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE s.saleId = ?`,
      [req.params.id],
    );
    if (!sales[0]) return res.status(404).json({ message: "Sale not found." });
    const [items] = await pool.execute(
      `SELECT si.saleItemId, si.saleId, si.productId, p.productName,
              si.quantity, pu.unitName AS unit, pu.productUnitId AS productUnitId, si.unitPrice, si.subtotal, si.actualLength, si.fulfilledQuantity
       FROM sale_item si
       JOIN product p ON p.productId = si.productId
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId
       WHERE si.saleId = ?
       ORDER BY si.saleItemId`,
      [req.params.id],
    );
    return res.json({ sale: { ...sales[0], items } });
  } catch (error) {
    return next(error);
  }
}

export async function createSale(req, res, next) {

  // Collect any non‑fatal stock‑shortage warnings for wholesale orders

  let connection;
  try {
    const data = {
      ...req.body,
      customerId: req.body.customerId || null,
      discount: req.body.discount,
    };
    const message = validateSale(data);
    if (message) return res.status(400).json({ message });

    for (const item of data.items) {
      const itemError = validateSaleItem(item, data.saleType === "Retail");
      if (itemError) return res.status(400).json({ message: itemError });
    }

    const idempotencyKey = req.get("Idempotency-Key");
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return res.status(400).json({
        message: "A valid Idempotency-Key header is required (8 to 128 letters, digits, dots, underscores, colons, or hyphens).",
      });
    }
    const requestHash = hashLogicalRequest(normalizeSaleIdempotencyPayload(data));

    const saleType = data.saleType || "Retail";
    const status = data.status || "Completed";
    const customerId = data.customerId ? Number(data.customerId) : null;
    const saleDate =
      data.saleDate || new Date().toISOString().slice(0, 19).replace("T", " ");
    const customerContact = data.customerContact || {};
    if (data.customerContact !== undefined && (
      !customerContact || typeof customerContact !== "object" || Array.isArray(customerContact)
    )) {
      return res.status(400).json({ message: "Customer details must be an object." });
    }
    const customerName = optionalText(customerContact.name);
    const customerPhone = optionalText(customerContact.phone);
    const customerAddress = optionalText(customerContact.address);
    if ((customerName?.length || 0) > 200 || (customerPhone?.length || 0) > 30 || (customerAddress?.length || 0) > 500) {
      return res.status(400).json({ message: "Customer name, phone, or address is too long." });
    }
    connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
      await connection.execute(
        `INSERT INTO checkout_idempotency (userId, idempotencyKey, requestHash)
         VALUES (?, ?, ?)`,
        [req.user.userId, idempotencyKey, requestHash],
      );
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      const [[previous]] = await connection.execute(
        `SELECT requestHash, responseStatus, responseBody
           FROM checkout_idempotency
          WHERE userId = ? AND idempotencyKey = ?`,
        [req.user.userId, idempotencyKey],
      );
      if (!previous) throw error;
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({
          message: "This Idempotency-Key was already used with a different checkout request.",
        });
      }
      if (!previous.responseStatus || !previous.responseBody) {
        return res.status(503).json({
          message: "The earlier checkout result is not available yet. Retry with the same Idempotency-Key.",
        });
      }
      const responseBody = typeof previous.responseBody === "string"
        ? JSON.parse(previous.responseBody)
        : previous.responseBody;
      res.set("Idempotency-Replayed", "true");
      return res.status(Number(previous.responseStatus)).json(responseBody);
    }

    const pricing = await applyAuthoritativePrices(connection, data.items, saleType, customerId, req.user.role);
    const discount = Number.isFinite(Number(data.discount))
      ? Number(data.discount)
      : 0;
    if (discount > 0 && req.user.role !== "Owner") {
      await connection.rollback();
      return res.status(403).json({ message: "Only an Owner may apply a manual sale discount." });
    }
    if (discount > pricing.subtotal) {
      await connection.rollback();
      return res.status(400).json({ message: "Discount cannot exceed the merchandise subtotal." });
    }
    data.items = pricing.items;
    const totalAmount = saleTotal(data.items, discount);

    let previousOutstanding = 0;
    let amountDue = totalAmount;
    let paymentAtVoucher = 0;
    let balanceAfter = totalAmount;

    if (saleType === "Retail" && status === "Completed") {
      if ((totalAmount > 0 && !data.payment)
        || (data.payment && !sameMoney(data.payment.amount, totalAmount))) {
        await connection.rollback();
        return res.status(400).json({ message: "Retail checkout payment must equal the final sale total." });
      }
      paymentAtVoucher = totalAmount;
      balanceAfter = 0;
    }

    if (saleType === "Wholesale" && customerId && status === "Completed") {
      const [customerRow] = await connection.execute(
        "SELECT customerName FROM customer WHERE customerId = ? AND status = 'Active'",
        [customerId],
      );
      if (!customerRow[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected customer is not active." });
      }
      previousOutstanding = await getOutstandingBalance(customerId, connection);
      amountDue = previousOutstanding + totalAmount;

      const payment = data.payment;
      if (payment && Number(payment.amount) > 0) {
        const paymentAmount = Number(payment.amount);
        if (paymentAmount > amountDue) {
          await connection.rollback();
          return res.status(400).json({
            message: "Payment cannot be greater than the amount due.",
          });
        }
        paymentAtVoucher = paymentAmount;
      }
      balanceAfter = amountDue - paymentAtVoucher;
    }

    // Wholesale orders are created as unfulfilled by default.
    // Stock is NOT deducted here; it is committed when the order is fulfilled.
    const fulfilmentStatus = saleType === "Wholesale"
      ? "Pending"
      : status === "Completed" ? "Fulfilled" : "Pending";
    const fulfilledAt = fulfilmentStatus === "Fulfilled"
      ? new Date().toISOString().slice(0, 19).replace("T", " ")
      : null;
    const fulfilledBy = fulfilmentStatus === "Fulfilled" ? req.user.userId : null;

    const [saleResult] = await connection.execute(
      `INSERT INTO sale (customerId, customerNameSnapshot, customerPhoneSnapshot, customerAddressSnapshot, userId, saleType, saleDate, totalAmount, discount, status, previousOutstanding, amountDue, paymentAtVoucher, balanceAfter, fulfilmentStatus, fulfilledAt, fulfilledBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customerId,
        customerName,
        customerPhone,
        customerAddress,
        req.user.userId,
        saleType,
        saleDate,
        totalAmount,
        discount,
        status,
        previousOutstanding,
        amountDue,
        paymentAtVoucher,
        balanceAfter,
        fulfilmentStatus,
        fulfilledAt,
        fulfilledBy,
      ],
    );
    const saleId = saleResult.insertId;

    for (const item of data.items) {
      const productId = Number(item.productId);
      const quantity = Number(item.quantity);
      const productUnitId = Number(item.productUnitId);
      const unitPrice = Number(item.unitPrice);
      const subtotal = quantity * unitPrice;
      const actualLength = item.actualLength ? Number(item.actualLength) : null;
      const stockSnapshot = await resolveInventoryQuantity(connection, {
        productId, productUnitId, quantity,
      });

      await connection.execute(
        `INSERT INTO sale_item
          (saleId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, inventoryQuantity,
           quantity, unitPrice, subtotal, actualLength)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saleId,
          productId,
          productUnitId,
          stockSnapshot.inventoryUnitId,
          stockSnapshot.inventoryUnitsPerUnit,
          stockSnapshot.trackingStatus,
          stockSnapshot.inventoryQuantity,
          quantity,
          unitPrice,
          subtotal,
          actualLength,
        ],
      );

      if (saleType === "Retail" && status === "Completed") {
        await deductStock(connection, {
          productId,
          productUnitId,
          quantity,
          movementType: "Sale",
          reason: `Sale #${saleId}`,
          createdBy: req.user.userId,
          allowDecimal: saleType === "Retail",
          allowUntracked: true,
          inventoryUnitId: stockSnapshot.inventoryUnitId,
          inventoryUnitsPerUnit: stockSnapshot.inventoryUnitsPerUnit,
          inventoryQuantity: stockSnapshot.inventoryQuantity,
          inventoryTrackingStatus: stockSnapshot.trackingStatus,
        });
      }
    }

    let paymentId = null;
    if (status === "Completed" && data.payment && paymentAtVoucher > 0
      && (saleType === "Retail" || (saleType === "Wholesale" && customerId))) {
      const paymentDate = data.payment.paymentDate || saleDate;
      const [paymentResult] = await connection.execute(
        `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          req.user.userId,
          paymentDate,
          paymentAtVoucher,
          data.payment.paymentMethod,
          data.payment.referenceNo || null,
          "Completed",
        ],
      );
      paymentId = paymentResult.insertId;

      await connection.execute(
        `INSERT INTO payment_allocation (paymentId, saleId, amount, createdBy)
         VALUES (?, ?, ?, ?)`,
        [paymentId, saleId, paymentAtVoucher, req.user.userId],
      );
    }

    const responseBody = {
      saleId,
      saleDate,
      totalAmount,
      discount,
      status,
      saleType,
      previousOutstanding,
      amountDue,
      paymentAtVoucher,
      balanceAfter,
      paymentId,
      fulfilmentStatus,
    };
    await connection.execute(
      `UPDATE checkout_idempotency
          SET responseStatus = 201, responseBody = ?
        WHERE userId = ? AND idempotencyKey = ? AND requestHash = ?`,
      [JSON.stringify(responseBody), req.user.userId, idempotencyKey, requestHash],
    );
    await connection.commit();
    return res.status(201).json(responseBody);
  } catch (error) {
    if (connection) await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "Checkout was rolled back because of database contention. Retry with the same Idempotency-Key.";
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
}

export function buildSaleMovementReasonPatterns(saleId) {
  const id = Number(saleId);
  if (!Number.isInteger(id) || id <= 0) return [];
  return [
    `Sale #${id}`,
    `Fulfilment for sale #${id}`,
    `Fulfilment for WS-${id}`,
    `Fulfilment for RS-${id}`,
  ];
}

export function matchesSaleMovementReason(reason, saleId) {
  if (!reason) return false;
  const patterns = buildSaleMovementReasonPatterns(saleId);
  if (patterns.length === 0) return false;
  const id = Number(saleId);
  const exact = [
    `Sale #${id}`,
    `Fulfilment for sale #${id}`,
  ];
  if (exact.includes(reason)) return true;
  return (
    reason.startsWith(`Fulfilment for WS-${id}`) ||
    reason.startsWith(`Fulfilment for RS-${id}`)
  );
}

export async function cancelSale(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [sales] = await connection.execute(
      "SELECT saleId, status FROM sale WHERE saleId = ? FOR UPDATE",
      [req.params.id],
    );
    if (!sales[0]) {
      await connection.rollback();
      return res.status(404).json({ message: "Sale not found." });
    }
    if (sales[0].status === "Cancelled") {
      await connection.rollback();
      return res
        .status(400)
        .json({ message: "This sale is already cancelled." });
    }

    const saleId = req.params.id;
    const patterns = buildSaleMovementReasonPatterns(saleId);
    const [movements] = await connection.execute(
      `SELECT m.movementId, m.inventoryId, m.productId, m.warehouseId, m.productUnitId, m.quantityDelta
       FROM inventory_movement m
       WHERE m.movementType = 'Sale'
         AND (
              m.reason = ?
            OR m.reason = ?
            OR m.reason LIKE ?
            OR m.reason LIKE ?
         )`,
      [
        patterns[0],
        patterns[1],
        `${patterns[2]}%`,
        `${patterns[3]}%`,
      ],
    );

    for (const movement of movements) {
      const restoredQty = Math.abs(Number(movement.quantityDelta));
      await addStock(connection, {
        productId: movement.productId,
        productUnitId: movement.productUnitId,
        warehouseId: movement.warehouseId,
        quantity: restoredQty,
        movementType: "Correction",
        reason: `Return from cancelled sale #${saleId}`,
        createdBy: req.user.userId,
        allowDecimal: true,
      });
    }

    await connection.execute(
      "DELETE FROM sale_fulfilment_allocation WHERE saleId = ?",
      [saleId],
    );

    await connection.execute(
      "UPDATE sale_item SET fulfilledQuantity = 0 WHERE saleId = ?",
      [saleId],
    );

    await connection.execute(
      "UPDATE sale SET status = 'Cancelled', fulfilmentStatus = 'Pending', fulfilledAt = NULL, fulfilledBy = NULL WHERE saleId = ?",
      [saleId],
    );
    await connection.commit();
    return res.json({
      message: "Sale cancelled. Stock has been restored.",
      stockRestored: movements.length,
      paymentsPreserved: true,
      fulfilmentReverted: true,
    });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function getRecentSales(req, res, next) {
  try {
    const [sales] = await pool.execute(
      `SELECT s.saleId, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ORDER BY s.saleDate DESC, s.saleId DESC
       LIMIT 10`,
    );
    return res.json({ sales });
  } catch (error) {
    return next(error);
  }
}

export { validSaleTypes, validStatuses };
