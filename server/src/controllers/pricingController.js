import pool from "../config/db.js";

const validPricingMethods = ["Fixed", "WholesaleFixed", "Markup"];
const validStatuses = ["Active", "Inactive"];

export function validatePricingRule(data) {
  if (!Number.isInteger(Number(data.productId)) || Number(data.productId) <= 0) return "A valid product is required.";
  if (!Number.isInteger(Number(data.productUnitId)) || Number(data.productUnitId) <= 0) return "A valid sales unit is required.";
  if (!validPricingMethods.includes(data.pricingMethod)) return "Pricing method must be Fixed, WholesaleFixed, or Markup.";
  if (data.customerId !== undefined && data.customerId !== null && data.customerId !== "" && !Number.isInteger(Number(data.customerId))) return "A valid customer is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

async function verifyProduct(connection, productId) {
  const [products] = await connection.execute(
    "SELECT productId FROM product WHERE productId = ? AND status = 'Active'",
    [productId],
  );
  return products[0];
}

async function verifyUnit(connection, productId, productUnitId) {
  const [units] = await connection.execute(
    "SELECT productUnitId, unitName FROM product_unit WHERE productUnitId = ? AND productId = ? AND isSalesUnit = 1 AND status = 'Active'",
    [productUnitId, productId],
  );
  return units[0];
}

async function findPricingRule(id, connection = pool) {
  const [rules] = await connection.execute(
    `SELECT pr.pricingRuleId, pr.productId, pr.productUnitId, pu.unitName AS salesUnit,
            pr.pricingMethod, pr.fixedPrice, pr.markupValue, pr.status, pr.customerId
     FROM pricing_rule pr
     JOIN product_unit pu ON pu.productUnitId = pr.productUnitId
     WHERE pr.pricingRuleId = ?`,
    [id],
  );
  return rules[0];
}

async function findDuplicatePricingRule(connection, data, customerId, excludeRuleId = null) {
  const exclusion = excludeRuleId === null ? "" : "AND pricingRuleId <> ?";
  const values = [data.productId, Number(data.productUnitId), data.pricingMethod, customerId];
  if (excludeRuleId !== null) values.push(excludeRuleId);
  const [rules] = await connection.execute(
    `SELECT pricingRuleId FROM pricing_rule
     WHERE productId = ? AND productUnitId = ? AND pricingMethod = ? AND customerId <=> ?
     ${exclusion}
     LIMIT 1`,
    values,
  );
  return rules[0];
}

function validatePrice(data) {
  const fixedPrice = Number(data.fixedPrice);
  const markupValue = Number(data.markupValue);
  if (data.pricingMethod === "Fixed" || data.pricingMethod === "WholesaleFixed") {
    if (Number.isNaN(fixedPrice) || fixedPrice < 0) return "Fixed price must be zero or greater.";
  }
  if (data.pricingMethod === "Markup") {
    if (Number.isNaN(markupValue) || markupValue < 0) return "Markup value must be zero or greater.";
  }
  return null;
}

function buildPriceValues(data) {
  const fixedPrice = data.pricingMethod === "Fixed" || data.pricingMethod === "WholesaleFixed"
    ? Number(data.fixedPrice)
    : null;
  const markupValue = data.pricingMethod === "Markup"
    ? Number(data.markupValue)
    : null;
  return { fixedPrice, markupValue };
}

export async function listPricingRules(req, res, next) {
  try {
    const { status } = req.query;
    const conditions = [];
    const values = [Number(req.params.productId)];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid status filter." });
    }
    if (status) {
      conditions.push("pr.status = ?");
      values.push(status);
    }
    const where = conditions.length ? `AND ${conditions.join(" AND ")}` : "";
    const [rules] = await pool.execute(
      `SELECT pr.pricingRuleId, pr.productId, pr.productUnitId, pu.unitName AS salesUnit,
              pr.pricingMethod, pr.fixedPrice, pr.markupValue, pr.status, pr.customerId
       FROM pricing_rule pr
       JOIN product_unit pu ON pu.productUnitId = pr.productUnitId
       WHERE pr.productId = ? ${where}
       ORDER BY pr.pricingMethod, pu.unitName`,
      values,
    );
    return res.json({ pricingRules: rules });
  } catch (error) {
    return next(error);
  }
}

export async function createPricingRule(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, productId: Number(req.params.productId), status: req.body.status || "Active" };
    const message = validatePricingRule(data);
    if (message) return res.status(400).json({ message });

    if (!(await verifyProduct(connection, data.productId))) {
      return res.status(400).json({ message: "The selected product is not active." });
    }
    if (!(await verifyUnit(connection, data.productId, Number(data.productUnitId)))) {
      return res.status(400).json({ message: "The selected sales unit is not active for this product." });
    }

    const priceMessage = validatePrice(data);
    if (priceMessage) return res.status(400).json({ message: priceMessage });

    const { fixedPrice, markupValue } = buildPriceValues(data);
    const customerId = data.customerId ? Number(data.customerId) : null;

    await connection.beginTransaction();
    const [units] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productUnitId = ? AND productId = ? AND isSalesUnit = 1 AND status = 'Active' FOR UPDATE",
      [Number(data.productUnitId), data.productId],
    );
    if (!units.length) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected sales unit is not active for this product." });
    }
    if (await findDuplicatePricingRule(connection, data, customerId)) {
      await connection.rollback();
      return res.status(409).json({ message: "A pricing rule already exists for this sales unit, method, and customer." });
    }
    const [result] = await connection.execute(
      `INSERT INTO pricing_rule (productId, productUnitId, customerId, pricingMethod, fixedPrice, markupValue, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.productId, Number(data.productUnitId), customerId, data.pricingMethod, fixedPrice, markupValue, data.status],
    );
    await connection.commit();
    const pricingRule = await findPricingRule(result.insertId, connection);
    return res.status(201).json({ pricingRule });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "A pricing rule already exists for this sales unit and customer." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updatePricingRule(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const existing = await findPricingRule(req.params.id, connection);
    if (!existing) return res.status(404).json({ message: "Pricing rule not found." });

    const data = { ...req.body, productId: existing.productId, status: req.body.status || "Active" };
    const message = validatePricingRule(data);
    if (message) return res.status(400).json({ message });

    if (!(await verifyProduct(connection, data.productId))) {
      return res.status(400).json({ message: "The selected product is not active." });
    }
    if (!(await verifyUnit(connection, data.productId, Number(data.productUnitId)))) {
      return res.status(400).json({ message: "The selected sales unit is not active for this product." });
    }

    const priceMessage = validatePrice(data);
    if (priceMessage) return res.status(400).json({ message: priceMessage });

    const { fixedPrice, markupValue } = buildPriceValues(data);
    const customerId = data.customerId ? Number(data.customerId) : null;

    await connection.beginTransaction();
    const [units] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productUnitId = ? AND productId = ? AND isSalesUnit = 1 AND status = 'Active' FOR UPDATE",
      [Number(data.productUnitId), data.productId],
    );
    if (!units.length) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected sales unit is not active for this product." });
    }
    if (await findDuplicatePricingRule(connection, data, customerId, Number(req.params.id))) {
      await connection.rollback();
      return res.status(409).json({ message: "A pricing rule already exists for this sales unit, method, and customer." });
    }
    await connection.execute(
      `UPDATE pricing_rule SET productUnitId = ?, customerId = ?, pricingMethod = ?, fixedPrice = ?, markupValue = ?, status = ?
       WHERE pricingRuleId = ?`,
      [Number(data.productUnitId), customerId, data.pricingMethod, fixedPrice, markupValue, data.status, req.params.id],
    );
    await connection.commit();
    const pricingRule = await findPricingRule(req.params.id, connection);
    return res.json({ pricingRule });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "A pricing rule already exists for this sales unit and customer." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function deletePricingRule(req, res, next) {
  try {
    const pricingRuleId = Number(req.params.id);
    if (!Number.isInteger(pricingRuleId) || pricingRuleId <= 0) {
      return res.status(400).json({ message: "Invalid pricing rule identifier." });
    }
    const [result] = await pool.execute(
      "DELETE FROM pricing_rule WHERE pricingRuleId = ?",
      [pricingRuleId],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Pricing rule not found." });
    return res.json({ message: "Pricing rule deleted." });
  } catch (error) {
    return next(error);
  }
}

export async function updatePricingRuleStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute(
      "UPDATE pricing_rule SET status = ? WHERE pricingRuleId = ?",
      [status, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Pricing rule not found." });
    return res.json({ message: "Pricing rule status updated." });
  } catch (error) {
    return next(error);
  }
}
