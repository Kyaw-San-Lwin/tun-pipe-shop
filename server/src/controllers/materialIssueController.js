import pool from "../config/db.js";
import { addStock, deductStock, resolveInventoryQuantity } from "../services/stockService.js";
import { claimPaymentRequest, storePaymentResponse } from "../utils/paymentRequest.js";

const validStatuses = ["Pending", "Issued", "Partially Returned", "Returned", "Completed"];
const validPaymentMethods = ["Cash", "Bank Transfer", "Cheque", "Other"];

const legacyIssueColumns = {
  material_issue: ["issueId", "customerId", "issueDate", "status", "balance", "createdBy"],
  material_issue_item: ["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"],
};
// Modern item-level columns present in the application baseline (0001) and all later schemas.
const modernItemColumns = {
  material_issue: ["issueId", "customerId", "issueDate", "status", "balance", "createdBy"],
  material_issue_item: ["itemId", "issueId", "productId", "productUnitId", "warehouseId", "issuedQuantity", "returnedQuantity", "balanceQuantity", "unitPrice"],
};
// Full current schema also has outstandingQuantity on the header row and the ledger tables.
const currentIssueColumns = {
  material_issue: ["issueId", "customerId", "issueDate", "status", "balance", "outstandingQuantity", "createdBy"],
  material_issue_item: ["itemId", "issueId", "productId", "productUnitId", "warehouseId", "issuedQuantity", "returnedQuantity", "balanceQuantity", "unitPrice"],
};

export async function inspectMaterialIssueCompatibility(connection) {
  const [rows] = await connection.execute(
    `SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN
        ('material_issue', 'material_issue_item', 'material_issue_transaction', 'material_issue_payment_allocation')`,
  );
  const columns = new Map();
  for (const row of rows) {
    if (!columns.has(row.TABLE_NAME)) columns.set(row.TABLE_NAME, new Set());
    columns.get(row.TABLE_NAME).add(row.COLUMN_NAME);
  }
  const has = (profile) => Object.entries(profile).every(([table, required]) =>
    required.every((column) => columns.get(table)?.has(column)));
  const hasLedger = columns.has("material_issue_transaction") || columns.has("material_issue_payment_allocation");
  const hasOutstandingQty = columns.get("material_issue")?.has("outstandingQuantity");
  // Fully migrated: modern columns + outstandingQuantity + ledger tables.
  if (has(currentIssueColumns) && hasLedger) return "current";
  // Application baseline (migration 0001) without the ledger migration (0003) yet applied:
  // modern item columns present but outstandingQuantity and ledger are absent.
  // Creation and listing are safe; confirm/collect/return require the ledger.
  if (has(modernItemColumns) && !hasOutstandingQty && !hasLedger) return "baseline";
  // Strict legacy fixture DB: only the original legacy columns, nothing modern.
  if (has(legacyIssueColumns)
    && !columns.get("material_issue")?.has("outstandingQuantity")
    && !columns.get("material_issue_item")?.has("itemId")
    && !columns.get("material_issue_item")?.has("warehouseId")
    && !columns.get("material_issue_item")?.has("unitPrice")
    && !hasLedger) return "legacy-read-only";
  return "unsupported";
}

// Require at least the modern baseline schema (creation and listing).
async function requireModernIssueSchema(connection) {
  const profile = await inspectMaterialIssueCompatibility(connection);
  if (profile === "legacy-read-only" || profile === "unsupported") {
    throw Object.assign(new Error(profile === "legacy-read-only"
      ? "This historical material issue uses the legacy schema and is read-only. Warehouse, price, and stock history are unavailable, so it cannot be changed safely."
      : "Material issue schema is incomplete or unsupported. No changes were made."), { statusCode: 409 });
  }
}

// Require the fully migrated schema with ledger tables (confirm/collect/return/payment).
async function requireCurrentIssueSchema(connection) {
  const profile = await inspectMaterialIssueCompatibility(connection);
  if (profile !== "current") {
    throw Object.assign(new Error(profile === "legacy-read-only"
      ? "This historical material issue uses the legacy schema and is read-only. Warehouse, price, and stock history are unavailable, so it cannot be changed safely."
      : "The material issue ledger migration has not been applied yet. Run the database migration (0003) to enable stock confirmation and payment tracking."), { statusCode: 409 });
  }
}

async function supportsConsumption(connection) {
  const [columns] = await connection.execute(
    `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND ((TABLE_NAME = 'material_issue' AND COLUMN_NAME IN ('completedAt', 'completedBy'))
          OR (TABLE_NAME = 'material_issue_transaction' AND COLUMN_NAME = 'transactionType'))`,
  );
  const headerColumns = new Set(columns.filter((column) => column.TABLE_NAME === "material_issue").map((column) => column.COLUMN_NAME));
  const transactionType = columns.find((column) => column.TABLE_NAME === "material_issue_transaction" && column.COLUMN_NAME === "transactionType");
  return headerColumns.has("completedAt") && headerColumns.has("completedBy")
    && Boolean(transactionType?.COLUMN_TYPE.includes("'Consume'"));
}

async function requireConsumptionSchema(connection) {
  if (!(await supportsConsumption(connection))) {
    throw Object.assign(new Error("Complete/Consume requires database migration 0010. No changes were made."), { statusCode: 409 });
  }
}

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function quantityValue(value) {
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

export function validateMaterialIssue(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "A valid material issue request is required.";
  if (!positiveId(data.customerId)) return "A valid customer is required.";
  if (data.status && data.status !== "Pending") return "New material issues must start as Pending.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "At least one material item is required.";
  return null;
}

export function validateMaterialIssueItem(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return "A valid material issue line is required.";
  if (!positiveId(item.productId)) return "A valid product is required.";
  if (!positiveId(item.productUnitId)) return "A unit is required.";
  if (!positiveId(item.warehouseId)) return "A source warehouse is required for every issue line.";
  if (!quantityValue(item.issuedQuantity)) return "Issued quantity must be a positive whole number.";
  if (Number(item.returnedQuantity || 0) !== 0) return "Returns must be recorded after the issue is confirmed.";
  return null;
}

function requestPayload(req, extra = {}) {
  return { ...req.body, ...extra };
}

async function resolveIssuePrice(connection, { customerId, customerType, productId, productUnitId, requestedPrice, role }) {
  const [rows] = await connection.execute(
    `SELECT pu.productUnitId, pu.productId, pu.isSalesUnit, pu.status AS unitStatus,
            p.status AS productStatus, pr.pricingMethod, pr.fixedPrice,
            pr.customerId AS ruleCustomerId
       FROM product_unit pu
       JOIN product p ON p.productId = pu.productId
       LEFT JOIN pricing_rule pr ON pr.productUnitId = pu.productUnitId AND pr.status = 'Active'
      WHERE pu.productUnitId = ? AND pu.productId = ?
      ORDER BY pr.customerId IS NOT NULL, pr.pricingRuleId`,
    [productUnitId, productId],
  );
  if (!rows.length || rows[0].unitStatus !== "Active" || rows[0].productStatus !== "Active" || !rows[0].isSalesUnit) {
    throw Object.assign(new Error("The selected product and sales unit must be active and belong together."), { statusCode: 400 });
  }
  const method = customerType === "Wholesale" ? "WholesaleFixed" : "Fixed";
  const rules = rows.filter((row) => row.pricingMethod);
  const applicable = (name) => rules.find((row) => row.pricingMethod === name && Number(row.ruleCustomerId) === Number(customerId))
    || rules.find((row) => row.pricingMethod === name && row.ruleCustomerId == null);
  const rule = applicable(method) || applicable(method === "Fixed" ? "WholesaleFixed" : "Fixed");
  const configuredPrice = rule ? Number(rule.fixedPrice) : null;
  const suppliedPrice = Number(requestedPrice);
  if (configuredPrice === null && (role !== "Owner" || !Number.isFinite(suppliedPrice) || suppliedPrice < 0)) {
    throw Object.assign(new Error("No applicable price is configured for this customer and product unit."), { statusCode: 400 });
  }
  if (configuredPrice !== null && role !== "Owner" && Number.isFinite(suppliedPrice)
      && Math.round(suppliedPrice * 100) !== Math.round(configuredPrice * 100)) {
    throw Object.assign(new Error("Only an Owner may override the configured material price."), { statusCode: 403 });
  }
  return role === "Owner" && Number.isFinite(suppliedPrice) && suppliedPrice >= 0
    ? suppliedPrice
    : configuredPrice;
}

async function getIssue(connection, issueId, lock = false) {
  const [rows] = await connection.execute(
    `SELECT issueId, customerId, status FROM material_issue WHERE issueId = ?${lock ? " FOR UPDATE" : ""}`,
    [issueId],
  );
  return rows[0];
}

async function hasTransactionInventorySnapshots(connection) {
  const [columns] = await connection.execute(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_transaction'
        AND COLUMN_NAME IN ('inventoryUnitId', 'inventoryUnitsPerUnit', 'inventoryTrackingStatus', 'inventoryQuantity')`,
  );
  return columns.length === 4;
}

export function buildMaterialIssueTransactionInsert(transaction, hasInventorySnapshots) {
  const columns = ["itemId"];
  const values = [transaction.itemId];
  if (hasInventorySnapshots) {
    columns.push("inventoryUnitId", "inventoryUnitsPerUnit", "inventoryTrackingStatus", "inventoryQuantity");
    values.push(transaction.inventoryUnitId, transaction.inventoryUnitsPerUnit,
      transaction.inventoryTrackingStatus, transaction.inventoryQuantity);
  }
  columns.push("warehouseId", "transactionType", "quantity", "unitPrice");
  values.push(transaction.warehouseId, transaction.transactionType, transaction.quantity, transaction.unitPrice);
  if (transaction.sourceTransactionId != null) {
    columns.push("sourceTransactionId");
    values.push(transaction.sourceTransactionId);
  }
  columns.push("createdBy");
  values.push(transaction.createdBy);
  return {
    sql: `INSERT INTO material_issue_transaction (${columns.join(", ")}) VALUES (${values.map(() => "?").join(", ")})`,
    values,
  };
}

async function recordIssueTransaction(connection, transaction, hasInventorySnapshots) {
  const insert = buildMaterialIssueTransactionInsert(transaction, hasInventorySnapshots);
  await connection.execute(insert.sql, insert.values);
}

async function recalculateIssue(connection, issueId, requestedStatus, { hasOutstandingQty = true, hasLedger = true } = {}) {
  const [[quantity]] = await connection.execute(
    "SELECT COALESCE(SUM(balanceQuantity), 0) AS outstandingQuantity FROM material_issue_item WHERE issueId = ?",
    [issueId],
  );
  // For Pending issues, no transactions exist yet — derive gross from item lines directly.
  // For confirmed issues, use the ledger (transactions) which captures actual quantities and prices.
  let grossAmount;
  if (requestedStatus === "Pending" || !hasLedger) {
    const [[pendingGross]] = await connection.execute(
      "SELECT COALESCE(SUM(issuedQuantity * unitPrice), 0) AS grossAmount FROM material_issue_item WHERE issueId = ?",
      [issueId],
    );
    grossAmount = Number(pendingGross.grossAmount);
  } else {
    const [[ledgerGross]] = await connection.execute(
      `SELECT COALESCE(SUM(CASE
                WHEN mit.transactionType = 'Return' THEN -mit.quantity * mit.unitPrice
                WHEN mit.transactionType = 'Consume' THEN 0
                ELSE mit.quantity * mit.unitPrice END), 0) AS grossAmount
         FROM material_issue_transaction mit JOIN material_issue_item mii ON mii.itemId = mit.itemId
        WHERE mii.issueId = ?`,
      [issueId],
    );
    grossAmount = Number(ledgerGross.grossAmount);
  }
  const paidAmount = hasLedger
    ? await connection.execute(
        "SELECT COALESCE(SUM(amount), 0) AS amount FROM material_issue_payment_allocation WHERE issueId = ?",
        [issueId],
      ).then(([[row]]) => Number(row.amount))
    : 0;
  let status = requestedStatus;
  if (requestedStatus === "Completed") {
    status = "Completed";
  } else if (requestedStatus !== "Pending" && hasLedger) {
    if (Number(quantity.outstandingQuantity) === 0) status = "Returned";
    else {
      const [[returned]] = await connection.execute(
        `SELECT COUNT(*) AS count FROM material_issue_transaction mit
          JOIN material_issue_item mii ON mii.itemId = mit.itemId
         WHERE mii.issueId = ? AND mit.transactionType = 'Return'`, [issueId],
      );
      status = Number(returned.count) > 0 ? "Partially Returned" : "Issued";
    }
  }
  if (hasOutstandingQty) {
    await connection.execute(
      "UPDATE material_issue SET outstandingQuantity = ?, balance = ?, status = ? WHERE issueId = ?",
      [Number(quantity.outstandingQuantity), grossAmount - paidAmount, status, issueId],
    );
  } else {
    await connection.execute(
      "UPDATE material_issue SET balance = ?, status = ? WHERE issueId = ?",
      [grossAmount - paidAmount, status, issueId],
    );
  }
  return status;
}

async function loadIssue(connection, issueId) {
  const completionAvailable = await supportsConsumption(connection);
  const [completionColumns] = await connection.execute(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue'
        AND COLUMN_NAME IN ('completedAt', 'completedBy')`,
  );
  const hasCompletionMetadata = completionColumns.length === 2;
  const [issues] = await connection.execute(
    `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
            mi.outstandingQuantity, mi.balance, u.username AS createdByName,
            ${hasCompletionMetadata ? "mi.completedAt, mi.completedBy, completedUser.username AS completedByName" : "NULL AS completedAt, NULL AS completedBy, NULL AS completedByName"}
       FROM material_issue mi JOIN customer c ON c.customerId = mi.customerId
       LEFT JOIN user u ON u.userId = mi.createdBy
       ${hasCompletionMetadata ? "LEFT JOIN user completedUser ON completedUser.userId = mi.completedBy" : ""}
      WHERE mi.issueId = ?`, [issueId],
  );
  if (!issues[0]) return null;
  const [[paidTotals]] = await connection.execute(
    "SELECT COALESCE(SUM(amount), 0) AS paidAmount FROM material_issue_payment_allocation WHERE issueId = ?",
    [issueId],
  );
  const paidAmount = Number(paidTotals.paidAmount);
  const balance = Number(issues[0].balance);
  const amountPayable = Math.max(0, Number((paidAmount + balance).toFixed(2)));
  const outstandingAmount = Math.max(0, Number(balance.toFixed(2)));
  const excessPayment = Math.max(0, Number((-balance).toFixed(2)));
  const [items] = await connection.execute(
    `SELECT mii.itemId, mii.issueId, mii.productId, p.productName, mii.warehouseId,
            w.warehouseName, mii.issuedQuantity, mii.returnedQuantity, mii.balanceQuantity,
            mii.unitPrice, pu.unitName AS unit, mii.productUnitId
       FROM material_issue_item mii JOIN product p ON p.productId = mii.productId
       JOIN product_unit pu ON pu.productUnitId = mii.productUnitId
       LEFT JOIN warehouse w ON w.warehouseId = mii.warehouseId
      WHERE mii.issueId = ? ORDER BY mii.itemId`, [issueId],
  );
  const [payments] = await connection.execute(
    `SELECT mipa.paymentId, mipa.amount, p.paymentDate, p.paymentMethod, p.referenceNo
       FROM material_issue_payment_allocation mipa JOIN payment p ON p.paymentId = mipa.paymentId
      WHERE mipa.issueId = ? ORDER BY p.paymentDate, mipa.paymentId`, [issueId],
  );
  const [transactions] = await connection.execute(
    `SELECT mit.transactionId, mit.itemId, mit.transactionType, mit.quantity, mit.unitPrice, mit.createdAt,
            w.warehouseName, u.username AS createdByName
       FROM material_issue_transaction mit
       LEFT JOIN warehouse w ON w.warehouseId = mit.warehouseId
       LEFT JOIN user u ON u.userId = mit.createdBy
      WHERE mit.itemId IN (SELECT itemId FROM material_issue_item WHERE issueId = ?)
      ORDER BY mit.createdAt, mit.transactionId`, [issueId],
  );
  const consumedByItem = new Map();
  for (const transaction of transactions) {
    if (transaction.transactionType === "Consume") {
      consumedByItem.set(transaction.itemId, (consumedByItem.get(transaction.itemId) || 0) + Number(transaction.quantity));
    }
  }
  return {
    ...issues[0],
    amountPayable,
    paidAmount,
    outstandingAmount,
    excessPayment,
    requiresOwnerResolution: excessPayment > 0,
    completionAvailable,
    items: items.map((item) => ({ ...item, consumedQuantity: consumedByItem.get(item.itemId) || 0 })),
    payments,
    transactions,
  };
}

async function loadLegacyIssue(connection, issueId) {
  const [issues] = await connection.execute(
    `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
            (SELECT SUM(mii.balanceQuantity) FROM material_issue_item mii WHERE mii.issueId = mi.issueId) AS outstandingQuantity,
            mi.balance, u.username AS createdByName
       FROM material_issue mi JOIN customer c ON c.customerId = mi.customerId
       LEFT JOIN user u ON u.userId = mi.createdBy WHERE mi.issueId = ?`, [issueId],
  );
  if (!issues[0]) return null;
  const [rows] = await connection.execute(
    `SELECT mii.issueItemId AS itemId, mii.issueItemId AS legacyLineId, mii.issueId,
            mii.productId, p.productName, mii.productUnitId, pu.unitName AS unit,
            mii.issuedQuantity, mii.returnedQuantity, mii.balanceQuantity
       FROM material_issue_item mii JOIN product p ON p.productId = mii.productId
       JOIN product_unit pu ON pu.productUnitId = mii.productUnitId
      WHERE mii.issueId = ? ORDER BY mii.issueItemId`, [issueId],
  );
  const items = rows.map((item) => ({ ...item, warehouseId: null, warehouseName: null, unitPrice: null }));
  return { ...issues[0], items, payments: null, dataCompleteness: "legacy-read-only" };
}

export async function listMaterialIssues(req, res, next) {
  try {
    const profile = await inspectMaterialIssueCompatibility(pool);
    if (profile === "unsupported") return res.status(503).json({ message: "Material issue schema is incomplete or unsupported." });
    const { status, search = "", dateFrom, dateTo, sortBy = "issueDate", sortDir = "desc" } = req.query;
    if (typeof search !== "string") return res.status(400).json({ message: "Search must be a string." });
    if (status && !validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
    if (dateFrom && isNaN(Date.parse(dateFrom))) return res.status(400).json({ message: "Invalid dateFrom value." });
    if (dateTo && isNaN(Date.parse(dateTo))) return res.status(400).json({ message: "Invalid dateTo value." });
    if (dateFrom && dateTo && new Date(dateFrom) > new Date(dateTo)) {
      return res.status(400).json({ message: "dateFrom must not be after dateTo." });
    }
    const allowedSortColumns = ["issueDate", "customerName", "status", "balance"];
    const allowedSortDirections = ["asc", "desc"];
    if (!allowedSortColumns.includes(sortBy)) return res.status(400).json({ message: "Invalid sortBy value." });
    if (!allowedSortDirections.includes(sortDir)) return res.status(400).json({ message: "Invalid sortDir value." });
    const conditions = [];
    const values = [];
    if (status) { conditions.push("mi.status = ?"); values.push(status); }
    if (search.trim()) { conditions.push("c.customerName LIKE ?"); values.push(`%${search.trim()}%`); }
    if (dateFrom) { conditions.push("DATE(mi.issueDate) >= ?"); values.push(dateFrom); }
    if (dateTo) { conditions.push("DATE(mi.issueDate) <= ?"); values.push(dateTo); }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const orderByColumnMap = { issueDate: "mi.issueDate", customerName: "c.customerName", status: "mi.status", balance: "mi.balance" };
    const orderBy = `ORDER BY ${orderByColumnMap[sortBy]} ${sortDir}, mi.issueId DESC`;
    if (profile === "legacy-read-only") {
      const legacyConditions = [];
      const legacyValues = [];
      if (status) { legacyConditions.push("mi.status = ?"); legacyValues.push(status); }
      if (search.trim()) { legacyConditions.push("c.customerName LIKE ?"); legacyValues.push(`%${search.trim()}%`); }
      if (dateFrom) { legacyConditions.push("DATE(mi.issueDate) >= ?"); legacyValues.push(dateFrom); }
      if (dateTo) { legacyConditions.push("DATE(mi.issueDate) <= ?"); legacyValues.push(dateTo); }
      const legacyWhere = legacyConditions.length ? `WHERE ${legacyConditions.join(" AND ")}` : "";
      const [issues] = await pool.execute(
        `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
                (SELECT SUM(mii.balanceQuantity) FROM material_issue_item mii WHERE mii.issueId = mi.issueId) AS outstandingQuantity,
                mi.balance, GREATEST(0, -mi.balance) AS excessPayment,
                u.username AS createdByName, 'legacy-read-only' AS dataCompleteness
           FROM material_issue mi JOIN customer c ON c.customerId = mi.customerId
           LEFT JOIN user u ON u.userId = mi.createdBy ${legacyWhere} ${orderBy}`, legacyValues,
      );
      return res.json({ issues });
    }
    let issues;
    try {
      [issues] = await pool.execute(
        `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
                mi.outstandingQuantity, mi.balance, GREATEST(0, -mi.balance) AS excessPayment,
                u.username AS createdByName
         FROM material_issue mi JOIN customer c ON c.customerId = mi.customerId
           LEFT JOIN user u ON u.userId = mi.createdBy ${where} ${orderBy}`, values,
      );
    } catch (error) {
      if (error.code !== "ER_BAD_FIELD_ERROR" || !String(error.message).includes("outstandingQuantity")) {
        throw error;
      }
      // Before the ledger migration, quantity is stored on issue lines only.
      [issues] = await pool.execute(
        `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
                COALESCE(SUM(mii.balanceQuantity), 0) AS outstandingQuantity,
                mi.balance, GREATEST(0, -mi.balance) AS excessPayment, u.username AS createdByName
         FROM material_issue mi
         JOIN customer c ON c.customerId = mi.customerId
         LEFT JOIN user u ON u.userId = mi.createdBy
         LEFT JOIN material_issue_item mii ON mii.issueId = mi.issueId
         ${where}
         GROUP BY mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status, mi.balance, u.username
         ${orderBy}`, values,
      );
    }
    return res.json({ issues });
  } catch (error) { return next(error); }
}

export async function getMaterialIssue(req, res, next) {
  try {
    const profile = await inspectMaterialIssueCompatibility(pool);
    if (profile === "unsupported") return res.status(503).json({ message: "Material issue schema is incomplete or unsupported." });
    const issue = profile === "legacy-read-only"
      ? await loadLegacyIssue(pool, req.params.id)
      : await loadIssue(pool, req.params.id);
    if (!issue) return res.status(404).json({ message: "Material issue not found." });
    return res.json({ issue });
  } catch (error) { return next(error); }
}

export async function createMaterialIssue(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const profile = await inspectMaterialIssueCompatibility(connection);
    if (profile === "legacy-read-only" || profile === "unsupported") {
      throw Object.assign(new Error(profile === "legacy-read-only"
        ? "This historical material issue uses the legacy schema and is read-only. Warehouse, price, and stock history are unavailable, so it cannot be changed safely."
        : "Material issue schema is incomplete or unsupported. No changes were made."), { statusCode: 409 });
    }
    const data = req.body;
    const message = validateMaterialIssue(data);
    if (message) return res.status(400).json({ message });
    for (const item of data.items) {
      const itemError = validateMaterialIssueItem(item);
      if (itemError) return res.status(400).json({ message: itemError });
    }

    await connection.beginTransaction();
    const key = req.get("Idempotency-Key");
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope: "material-issue-create", key, payload: requestPayload(req),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      await connection.rollback();
      res.set("Idempotency-Replayed", "true");
      return res.status(claim.status).json(claim.body);
    }
    const [[customer]] = await connection.execute(
      "SELECT customerId, customerType FROM customer WHERE customerId = ? AND status = 'Active' FOR UPDATE",
      [data.customerId],
    );
    if (!customer) { await connection.rollback(); return res.status(400).json({ message: "The selected customer is not active." }); }

    const issueDate = data.issueDate || new Date().toISOString().slice(0, 19).replace("T", " ");
    const [created] = await connection.execute(
      `INSERT INTO material_issue (customerId, issueDate, status, balance, outstandingQuantity, createdBy)
       VALUES (?, ?, 'Pending', 0, 0, ?)`, [data.customerId, issueDate, req.user.userId],
    );
    const issueId = created.insertId;
    for (const item of data.items) {
      const productId = Number(item.productId);
      const productUnitId = Number(item.productUnitId);
      const stockSnapshot = await resolveInventoryQuantity(connection, {
        productId, productUnitId, quantity: Number(item.issuedQuantity),
      });
      const price = await resolveIssuePrice(connection, {
        customerId: data.customerId, customerType: customer.customerType,
        productId: Number(item.productId), productUnitId: Number(item.productUnitId),
        requestedPrice: item.unitPrice, role: req.user.role,
      });
      const [[warehouse]] = await connection.execute(
        "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active' FOR UPDATE",
        [item.warehouseId],
      );
      if (!warehouse) throw Object.assign(new Error("The selected source warehouse is not active."), { statusCode: 400 });
      await connection.execute(
        `INSERT INTO material_issue_item
         (issueId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit,
          inventoryTrackingStatus, inventoryQuantity, warehouseId, issuedQuantity, returnedQuantity, balanceQuantity, unitPrice)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
        [issueId, productId, productUnitId, stockSnapshot.inventoryUnitId,
          stockSnapshot.inventoryUnitsPerUnit, stockSnapshot.trackingStatus, stockSnapshot.inventoryQuantity,
          item.warehouseId, item.issuedQuantity, price],
      );
    }
    const hasCurrentSchema = profile === "current";
    await recalculateIssue(connection, issueId, "Pending", {
      hasOutstandingQty: hasCurrentSchema,
      hasLedger: hasCurrentSchema,
    });
    const body = { issue: await loadIssue(connection, issueId) };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope: "material-issue-create", key,
      requestHash: claim.requestHash, status: 201, body,
    });
    await connection.commit();
    return res.status(201).json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export async function updateMaterialIssueStatus(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await requireCurrentIssueSchema(connection);
    const requestedStatus = req.body?.status ?? "Issued";
    if (requestedStatus !== "Issued") return res.status(400).json({ message: "Only Pending issues can be confirmed as Issued. Use the return endpoint to close an issue." });
    await connection.beginTransaction();
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) { await connection.rollback(); return res.status(404).json({ message: "Material issue not found." }); }
    const key = req.get("Idempotency-Key");
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope: `material-issue-confirm:${req.params.id}`, key,
      payload: requestPayload(req, { issueId: Number(req.params.id) }),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      res.set("Idempotency-Replayed", "true");
      await connection.rollback();
      return res.status(claim.status).json(claim.body);
    }
    if (issue.status !== "Pending") { await connection.rollback(); return res.status(409).json({ message: `Cannot issue a material issue in ${issue.status} status.` }); }
    const [items] = await connection.execute(
      "SELECT itemId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, inventoryQuantity, warehouseId, issuedQuantity, unitPrice FROM material_issue_item WHERE issueId = ? ORDER BY itemId FOR UPDATE",
      [req.params.id],
    );
    const hasInventorySnapshots = await hasTransactionInventorySnapshots(connection);
    for (const item of items) {
      if (!item.warehouseId) throw Object.assign(new Error("This legacy issue has no warehouse attribution and cannot be safely issued."), { statusCode: 409 });
      const [[warehouse]] = await connection.execute(
        "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active' FOR UPDATE", [item.warehouseId],
      );
      if (!warehouse) throw Object.assign(new Error("The source warehouse is no longer active."), { statusCode: 409 });
      await deductStock(connection, {
        productId: item.productId, productUnitId: item.productUnitId, targetWarehouseId: item.warehouseId,
        quantity: item.issuedQuantity, movementType: "Adjustment", reason: `Material Issue #${req.params.id}`,
        createdBy: req.user.userId,
        inventoryUnitId: item.inventoryUnitId,
        inventoryUnitsPerUnit: item.inventoryUnitsPerUnit,
        inventoryTrackingStatus: item.inventoryTrackingStatus,
        inventoryQuantity: item.inventoryQuantity,
      });
      await recordIssueTransaction(connection, {
        itemId: item.itemId, warehouseId: item.warehouseId, transactionType: "Issue",
        quantity: item.issuedQuantity, unitPrice: item.unitPrice, createdBy: req.user.userId,
        inventoryUnitId: item.inventoryUnitId, inventoryUnitsPerUnit: item.inventoryUnitsPerUnit,
        inventoryTrackingStatus: item.inventoryTrackingStatus, inventoryQuantity: item.inventoryQuantity,
      }, hasInventorySnapshots);
      await connection.execute("UPDATE material_issue_item SET balanceQuantity = issuedQuantity WHERE itemId = ?", [item.itemId]);
    }
    await recalculateIssue(connection, req.params.id, "Issued", { hasOutstandingQty: true, hasLedger: true });
    const body = { issue: await loadIssue(connection, req.params.id) };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope: `material-issue-confirm:${req.params.id}`, key,
      requestHash: claim.requestHash, status: 200, body,
    });
    await connection.commit();
    return res.json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export async function completeMaterialIssue(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await requireCurrentIssueSchema(connection);
    await requireConsumptionSchema(connection);
    await connection.beginTransaction();
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) { await connection.rollback(); return res.status(404).json({ message: "Material issue not found." }); }
    const key = req.get("Idempotency-Key");
    const scope = `material-issue-complete:${issue.issueId}`;
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope, key,
      payload: requestPayload(req, { issueId: Number(issue.issueId) }),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      res.set("Idempotency-Replayed", "true");
      await connection.rollback();
      return res.status(claim.status).json(claim.body);
    }
    if (!["Issued", "Partially Returned"].includes(issue.status)) {
      await connection.rollback();
      return res.status(409).json({ message: `Only open Issued or Partially Returned issues can be completed. This issue is ${issue.status}.` });
    }

    const [items] = await connection.execute(
      "SELECT itemId, balanceQuantity FROM material_issue_item WHERE issueId = ? ORDER BY itemId FOR UPDATE",
      [issue.issueId],
    );
    const [lots] = await connection.execute(
      `SELECT original.transactionId, original.itemId, original.warehouseId, original.quantity,
              original.unitPrice, original.inventoryUnitId, original.inventoryUnitsPerUnit,
              original.inventoryTrackingStatus, original.inventoryQuantity,
              COALESCE(SUM(returned.quantity), 0) AS returnedQuantity
         FROM material_issue_transaction original
         JOIN material_issue_item mii ON mii.itemId = original.itemId
         LEFT JOIN material_issue_transaction returned
           ON returned.sourceTransactionId = original.transactionId AND returned.transactionType = 'Return'
        WHERE mii.issueId = ? AND original.transactionType IN ('Issue', 'Collection')
        GROUP BY original.transactionId, original.itemId, original.warehouseId, original.quantity,
                 original.unitPrice, original.inventoryUnitId, original.inventoryUnitsPerUnit,
                 original.inventoryTrackingStatus, original.inventoryQuantity
        ORDER BY original.itemId, original.transactionId`,
      [issue.issueId],
    );
    if (!items.length || !lots.length) {
      await connection.rollback();
      return res.status(409).json({ message: "This issue has no verifiable issued-material history and cannot be completed safely." });
    }
    const outstandingByItem = new Map(items.map((item) => [Number(item.itemId), 0]));
    const consumableLots = [];
    for (const lot of lots) {
      const quantity = Number(lot.quantity);
      const returnedQuantity = Number(lot.returnedQuantity);
      const remaining = Number((quantity - returnedQuantity).toFixed(3));
      if (remaining < -0.001) {
        await connection.rollback();
        return res.status(409).json({ message: "Return history exceeds the issued quantity. Reconcile this issue before completing it." });
      }
      if (remaining > 0.001) {
        const itemId = Number(lot.itemId);
        outstandingByItem.set(itemId, (outstandingByItem.get(itemId) || 0) + remaining);
        consumableLots.push({ ...lot, remaining });
      }
    }
    for (const item of items) {
      const calculatedOutstanding = outstandingByItem.get(Number(item.itemId)) || 0;
      if (Math.abs(calculatedOutstanding - Number(item.balanceQuantity)) > 0.001) {
        await connection.rollback();
        return res.status(409).json({ message: "The issue quantity does not match its transaction history. Reconcile this issue before completing it." });
      }
    }
    const totalConsumed = consumableLots.reduce((sum, lot) => sum + lot.remaining, 0);
    if (!totalConsumed) {
      await connection.rollback();
      return res.status(409).json({ message: "There are no outstanding materials to consume. Fully returned issues are already closed." });
    }

    const hasInventorySnapshots = await hasTransactionInventorySnapshots(connection);
    for (const lot of consumableLots) {
      const quantity = Number(lot.quantity);
      await recordIssueTransaction(connection, {
        itemId: lot.itemId,
        warehouseId: lot.warehouseId,
        transactionType: "Consume",
        quantity: lot.remaining,
        unitPrice: lot.unitPrice,
        sourceTransactionId: lot.transactionId,
        createdBy: req.user.userId,
        inventoryUnitId: lot.inventoryUnitId,
        inventoryUnitsPerUnit: lot.inventoryUnitsPerUnit,
        inventoryTrackingStatus: lot.inventoryTrackingStatus,
        inventoryQuantity: lot.inventoryQuantity == null || quantity <= 0
          ? null
          : Math.round((Number(lot.inventoryQuantity) / quantity) * lot.remaining * 1000) / 1000,
      }, hasInventorySnapshots);
    }
    await connection.execute(
      "UPDATE material_issue_item SET balanceQuantity = 0 WHERE issueId = ?",
      [issue.issueId],
    );
    await connection.execute(
      "UPDATE material_issue SET status = 'Completed', outstandingQuantity = 0, completedAt = CURRENT_TIMESTAMP, completedBy = ? WHERE issueId = ?",
      [req.user.userId, issue.issueId],
    );
    const body = { issue: await loadIssue(connection, issue.issueId), consumedQuantity: totalConsumed };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope, key, requestHash: claim.requestHash, status: 200, body,
    });
    await connection.commit();
    return res.json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

async function changeIssueQuantity(req, res, next, transactionType) {
  const connection = await pool.getConnection();
  try {
    await requireCurrentIssueSchema(connection);
    const quantity = quantityValue(req.body?.quantity);
    const warehouseId = positiveId(req.body?.warehouseId);
    if (!quantity || !warehouseId) return res.status(400).json({ message: "A positive whole quantity and warehouse are required." });
    await connection.beginTransaction();
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) { await connection.rollback(); return res.status(404).json({ message: "Material issue not found." }); }
    if (!["Issued", "Partially Returned"].includes(issue.status)) {
      await connection.rollback();
      return res.status(409).json({ message: `Cannot record ${transactionType.toLowerCase()} for an issue in ${issue.status} status.` });
    }
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope: `material-issue-${transactionType.toLowerCase()}:${req.params.id}:${req.params.itemId}`,
      key: req.get("Idempotency-Key"), payload: requestPayload(req, { issueId: Number(req.params.id), itemId: Number(req.params.itemId) }),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      res.set("Idempotency-Replayed", "true");
      await connection.rollback();
      return res.status(claim.status).json(claim.body);
    }
    const [[item]] = await connection.execute(
      `SELECT itemId, issueId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit,
              inventoryTrackingStatus, inventoryQuantity, issuedQuantity, returnedQuantity, balanceQuantity
         FROM material_issue_item WHERE itemId = ? AND issueId = ? FOR UPDATE`, [req.params.itemId, req.params.id],
    );
    if (!item) { await connection.rollback(); return res.status(404).json({ message: "Material issue line not found." }); }
    const [[customer]] = await connection.execute("SELECT customerType FROM customer WHERE customerId = ?", [issue.customerId]);
    const hasInventorySnapshots = await hasTransactionInventorySnapshots(connection);
    const [[origin]] = await connection.execute(
      "SELECT transactionId FROM material_issue_transaction WHERE itemId = ? AND transactionType = 'Issue' LIMIT 1",
      [item.itemId],
    );
    if (!origin) {
      await connection.rollback();
      return res.status(409).json({ message: "This legacy issue has no stock ledger and cannot be safely adjusted. Reconcile its warehouse and stock history first." });
    }

    if (transactionType === "Collection") {
      const price = await resolveIssuePrice(connection, {
        customerId: issue.customerId, customerType: customer.customerType, productId: item.productId,
        productUnitId: item.productUnitId, requestedPrice: req.body?.unitPrice, role: req.user.role,
      });
      await deductStock(connection, {
        productId: item.productId, productUnitId: item.productUnitId, targetWarehouseId: warehouseId,
        quantity, movementType: "Adjustment", reason: `Additional collection for material issue #${issue.issueId}`,
        createdBy: req.user.userId,
        inventoryUnitId: item.inventoryUnitId,
        inventoryUnitsPerUnit: item.inventoryUnitsPerUnit,
        inventoryTrackingStatus: item.inventoryTrackingStatus,
        inventoryQuantity: Math.round(quantity * Number(item.inventoryUnitsPerUnit || 1) * 1000) / 1000,
      });
      await connection.execute(
        "UPDATE material_issue_item SET issuedQuantity = issuedQuantity + ?, balanceQuantity = balanceQuantity + ? WHERE itemId = ?",
        [quantity, quantity, item.itemId],
      );
      await recordIssueTransaction(connection, {
        itemId: item.itemId, warehouseId, transactionType: "Collection", quantity,
        unitPrice: price, createdBy: req.user.userId, inventoryUnitId: item.inventoryUnitId,
        inventoryUnitsPerUnit: item.inventoryUnitsPerUnit, inventoryTrackingStatus: item.inventoryTrackingStatus,
        inventoryQuantity: Math.round(quantity * Number(item.inventoryUnitsPerUnit || 1) * 1000) / 1000,
      }, hasInventorySnapshots);
    } else {
      if (quantity > Number(item.balanceQuantity)) { await connection.rollback(); return res.status(400).json({ message: "Return quantity exceeds the outstanding quantity." }); }
      const snapshotSelect = hasInventorySnapshots
        ? `original.inventoryUnitId, original.inventoryUnitsPerUnit, original.inventoryTrackingStatus, original.inventoryQuantity`
        : `mii.inventoryUnitId, mii.inventoryUnitsPerUnit, mii.inventoryTrackingStatus,
           CASE WHEN mii.inventoryQuantity IS NULL THEN NULL
                ELSE ROUND(original.quantity * mii.inventoryUnitsPerUnit, 3) END AS inventoryQuantity`;
      const snapshotGroup = hasInventorySnapshots
        ? `original.inventoryUnitId, original.inventoryUnitsPerUnit, original.inventoryTrackingStatus, original.inventoryQuantity`
        : `mii.inventoryUnitId, mii.inventoryUnitsPerUnit, mii.inventoryTrackingStatus, mii.inventoryQuantity`;
      const [lots] = await connection.execute(
        `SELECT original.transactionId, original.quantity, original.unitPrice,
                ${snapshotSelect},
                COALESCE(SUM(returned.quantity), 0) AS returnedQuantity
           FROM material_issue_transaction original
           JOIN material_issue_item mii ON mii.itemId = original.itemId
           LEFT JOIN material_issue_transaction returned ON returned.sourceTransactionId = original.transactionId
          WHERE original.itemId = ? AND original.transactionType IN ('Issue', 'Collection')
          GROUP BY original.transactionId, original.quantity, original.unitPrice, ${snapshotGroup}
          ORDER BY original.transactionId FOR UPDATE`, [item.itemId],
      );
      let remaining = quantity;
      for (const lot of lots) {
        if (remaining <= 0) break;
        const lotAvailable = Number(lot.quantity) - Number(lot.returnedQuantity);
        const returnQty = Math.min(remaining, lotAvailable);
        if (returnQty <= 0) continue;
        await addStock(connection, {
          productId: item.productId, productUnitId: item.productUnitId, warehouseId,
          quantity: returnQty, movementType: "Return", reason: `Return to warehouse ${warehouseId} for material issue #${issue.issueId}`,
          createdBy: req.user.userId,
          inventoryUnitId: lot.inventoryUnitId,
          inventoryUnitsPerUnit: lot.inventoryUnitsPerUnit,
          inventoryTrackingStatus: lot.inventoryTrackingStatus,
          inventoryQuantity: lot.inventoryQuantity == null ? returnQty
            : Math.round((Number(lot.inventoryQuantity) / Number(lot.quantity)) * returnQty * 1000) / 1000,
        });
        await recordIssueTransaction(connection, {
          itemId: item.itemId, warehouseId, transactionType: "Return", quantity: returnQty,
          unitPrice: lot.unitPrice, sourceTransactionId: lot.transactionId, createdBy: req.user.userId,
          inventoryUnitId: lot.inventoryUnitId, inventoryUnitsPerUnit: lot.inventoryUnitsPerUnit,
          inventoryTrackingStatus: lot.inventoryTrackingStatus,
          inventoryQuantity: lot.inventoryQuantity == null ? returnQty
            : Math.round((Number(lot.inventoryQuantity) / Number(lot.quantity)) * returnQty * 1000) / 1000,
        }, hasInventorySnapshots);
        remaining -= returnQty;
      }
      if (remaining > 0) throw Object.assign(new Error("Return quantity exceeds the unreturned issued and collected quantity."), { statusCode: 409 });
      await connection.execute(
        "UPDATE material_issue_item SET returnedQuantity = returnedQuantity + ?, balanceQuantity = balanceQuantity - ? WHERE itemId = ?",
        [quantity, quantity, item.itemId],
      );
    }
    const currentStatus = await recalculateIssue(connection, issue.issueId, issue.status, { hasOutstandingQty: true, hasLedger: true });
    const body = { issue: await loadIssue(connection, issue.issueId), status: currentStatus };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope: `material-issue-${transactionType.toLowerCase()}:${req.params.id}:${req.params.itemId}`,
      key: req.get("Idempotency-Key"), requestHash: claim.requestHash, status: 200, body,
    });
    await connection.commit();
    return res.json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export function collectMaterialIssueItem(req, res, next) {
  return changeIssueQuantity(req, res, next, "Collection");
}

export function returnMaterialIssueItem(req, res, next) {
  return changeIssueQuantity(req, res, next, "Return");
}

export async function createMaterialIssuePayment(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await requireCurrentIssueSchema(connection);
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !validPaymentMethods.includes(req.body?.paymentMethod)) {
      return res.status(400).json({ message: "A positive amount and valid payment method are required." });
    }
    await connection.beginTransaction();
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) { await connection.rollback(); return res.status(404).json({ message: "Material issue not found." }); }
    const scope = `material-issue-payment:${issue.issueId}`;
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope, key: req.get("Idempotency-Key"),
      payload: requestPayload(req, { issueId: Number(issue.issueId) }),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) { res.set("Idempotency-Replayed", "true"); await connection.rollback(); return res.status(claim.status).json(claim.body); }
    if (["Pending", "Returned"].includes(issue.status)) {
      await connection.rollback();
      return res.status(409).json({ message: "Payments can only be recorded for an issued material issue with an outstanding balance." });
    }
    const [[customer]] = await connection.execute("SELECT customerId FROM customer WHERE customerId = ? FOR UPDATE", [issue.customerId]);
    const [[totals]] = await connection.execute(
      "SELECT balance FROM material_issue WHERE issueId = ?", [issue.issueId],
    );
    const outstanding = Number(totals.balance);
    if (amount > outstanding + 0.001) { await connection.rollback(); return res.status(400).json({ message: "Payment exceeds the material issue's outstanding balance." }); }
    const [result] = await connection.execute(
      `INSERT INTO payment (customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Completed')`,
      [customer.customerId, req.user.userId, req.body?.paymentDate || new Date().toISOString().slice(0, 19).replace("T", " "), amount, req.body?.paymentMethod, req.body?.referenceNo || null],
    );
    await connection.execute(
      "INSERT INTO material_issue_payment_allocation (issueId, paymentId, amount, createdBy) VALUES (?, ?, ?, ?)",
      [issue.issueId, result.insertId, amount, req.user.userId],
    );
    await recalculateIssue(connection, issue.issueId, issue.status, { hasOutstandingQty: true, hasLedger: true });
    const body = { issue: await loadIssue(connection, issue.issueId), paymentId: result.insertId, allocatedAmount: amount };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope, key: req.get("Idempotency-Key"), requestHash: claim.requestHash, status: 201, body,
    });
    await connection.commit();
    return res.status(201).json(body);
  } catch (error) { await connection.rollback(); return next(error); }
  finally { connection.release(); }
}

export async function getIssuePricePreview(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { productId, productUnitId, customerId } = req.query;
    if (!positiveId(productId) || !positiveId(productUnitId) || !positiveId(customerId)) {
      return res.status(400).json({ message: "productId, productUnitId, and customerId are required." });
    }
    const [[customer]] = await connection.execute(
      "SELECT customerId, customerType FROM customer WHERE customerId = ? AND status = 'Active'",
      [customerId],
    );
    if (!customer) return res.status(404).json({ message: "Customer not found or inactive." });
    let price;
    try {
      price = await resolveIssuePrice(connection, {
        customerId: Number(customerId), customerType: customer.customerType,
        productId: Number(productId), productUnitId: Number(productUnitId),
        requestedPrice: null, role: req.user.role,
      });
    } catch (error) {
      if (error.statusCode === 400 && error.message === "No applicable price is configured for this customer and product unit.") {
        return res.status(400).json({
          code: "NO_PRICING_RULE",
          message: "No applicable pricing rule is configured for this customer and product unit.",
        });
      }
      throw error;
    }
    return res.json({ unitPrice: price });
  } catch (error) {
    return next(error);
  } finally { connection.release(); }
}

export async function updateMaterialIssue(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await requireModernIssueSchema(connection);
    const data = req.body;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return res.status(400).json({ message: "A valid request body is required." });
    }
    if (!positiveId(data.customerId)) {
      return res.status(400).json({ message: "A valid customer is required." });
    }
    await connection.beginTransaction();
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) { await connection.rollback(); return res.status(404).json({ message: "Material issue not found." }); }
    if (issue.status !== "Pending") {
      await connection.rollback();
      return res.status(409).json({ message: `Only Pending issues can be edited. This issue is ${issue.status}.` });
    }
    if (Number(data.customerId) !== Number(issue.customerId)) {
      await connection.rollback();
      return res.status(409).json({ message: "The customer for a material issue cannot be changed after it is created." });
    }
    await connection.commit();
    return res.json({ issue: await loadIssue(connection, req.params.id) });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export async function cancelMaterialIssue(req, res, next) {
  const connection = await pool.getConnection();
  try {
    await requireModernIssueSchema(connection);
    await connection.beginTransaction();
    const key = req.get("Idempotency-Key");
    const issue = await getIssue(connection, req.params.id, true);
    if (!issue) {
      const claim = await claimPaymentRequest(connection, {
        userId: req.user.userId, scope: `material-issue-cancel:${req.params.id}`, key,
        payload: requestPayload(req, { issueId: Number(req.params.id) }),
      });
      if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
      if (claim.replay) {
        res.set("Idempotency-Replayed", "true");
        await connection.rollback();
        return res.status(claim.status).json(claim.body);
      }
      await connection.rollback();
      return res.status(404).json({ message: "Material issue not found." });
    }
    const claim = await claimPaymentRequest(connection, {
      userId: req.user.userId, scope: `material-issue-cancel:${req.params.id}`, key,
      payload: requestPayload(req, { issueId: Number(req.params.id) }),
    });
    if (claim.error) { await connection.rollback(); return res.status(claim.error.status).json({ message: claim.error.message }); }
    if (claim.replay) {
      res.set("Idempotency-Replayed", "true");
      await connection.rollback();
      return res.status(claim.status).json(claim.body);
    }
    if (issue.status !== "Pending") {
      await connection.rollback();
      return res.status(409).json({
        message: `Only Pending issues can be cancelled. Confirmed issues (${issue.status}) require stock reversal first.`,
      });
    }
    const [linkedTables] = await connection.execute(
      `SELECT TABLE_NAME FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ('material_issue_transaction', 'material_issue_payment_allocation', 'payment_idempotency', 'inventory_movement')`,
    );
    const availableTables = new Set(linkedTables.map((row) => row.TABLE_NAME));
    if (!availableTables.has("inventory_movement")) {
      await connection.rollback();
      return res.status(409).json({ message: "Stock history is unavailable, so this issue cannot be safely deleted." });
    }
    await connection.execute(
      "SELECT itemId FROM material_issue_item WHERE issueId = ? ORDER BY itemId FOR UPDATE",
      [req.params.id],
    );
    let hasStockOrFinancialActivity = false;
    if (availableTables.has("material_issue_transaction")) {
      const [transactions] = await connection.execute(
        `SELECT mit.transactionId FROM material_issue_transaction mit
          JOIN material_issue_item mii ON mii.itemId = mit.itemId
         WHERE mii.issueId = ? FOR UPDATE`, [req.params.id],
      );
      hasStockOrFinancialActivity ||= transactions.length > 0;
    }
    if (availableTables.has("material_issue_payment_allocation")) {
      const [allocations] = await connection.execute(
        "SELECT allocationId FROM material_issue_payment_allocation WHERE issueId = ? FOR UPDATE",
        [req.params.id],
      );
      hasStockOrFinancialActivity ||= allocations.length > 0;
    }
    if (availableTables.has("payment_idempotency")) {
      const [paymentRequests] = await connection.execute(
        "SELECT paymentRequestId FROM payment_idempotency WHERE requestScope = ? FOR UPDATE",
        [`material-issue-payment:${req.params.id}`],
      );
      hasStockOrFinancialActivity ||= paymentRequests.length > 0;
    }
    const [movements] = await connection.execute(
      `SELECT movementId FROM inventory_movement
        WHERE reason = CONCAT('Material Issue #', ?)
           OR reason = CONCAT('Additional collection for material issue #', ?)
           OR reason LIKE CONCAT('Return to warehouse % for material issue #', ?)
        FOR UPDATE`, [req.params.id, req.params.id, req.params.id],
    );
    hasStockOrFinancialActivity ||= movements.length > 0;
    if (hasStockOrFinancialActivity) {
      await connection.rollback();
      return res.status(409).json({
        message: "This Pending issue has related stock or financial activity and cannot be deleted. Its history has been preserved.",
      });
    }
    await connection.execute("DELETE FROM material_issue_item WHERE issueId = ?", [req.params.id]);
    await connection.execute("DELETE FROM material_issue WHERE issueId = ?", [req.params.id]);
    const body = { message: "Material issue cancelled.", cancelledIssueId: Number(req.params.id) };
    await storePaymentResponse(connection, {
      userId: req.user.userId, scope: `material-issue-cancel:${req.params.id}`, key,
      requestHash: claim.requestHash, status: 200, body,
    });
    await connection.commit();
    return res.json(body);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export { validStatuses, resolveIssuePrice };
