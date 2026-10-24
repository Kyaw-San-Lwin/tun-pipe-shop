import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];
const validConversionTypes = ["Fixed", "Variable"];

async function productUnitSelect(connection = pool) {
  const [[column]] = await connection.execute(
    `SELECT COUNT(*) AS present FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit'
        AND COLUMN_NAME = 'inventoryUnitsPerUnit'`,
  );
  return `productUnitId, productId, unitName, unitType, conversionType, conversionFactor,
          ${Number(column.present) ? "inventoryUnitsPerUnit" : "NULL AS inventoryUnitsPerUnit"},
          isPurchaseUnit, isSalesUnit, totalReorderLevel, mainShopReorderLevel, status, createdAt, updatedAt`;
}

function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  return value === "true" || value === "1" || value === true;
}

export function validateUnit(data) {
  if (!data.unitName?.trim()) return "Unit name is required.";
  if (!data.unitType?.trim()) return "Unit type is required.";
  if (!validConversionTypes.includes(data.conversionType)) return "Conversion type must be Fixed or Variable.";
  if (data.conversionType === "Fixed") {
    const conversionFactor = Number(data.conversionFactor);
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) return "A fixed conversion factor must be greater than zero.";
  }
  if (data.inventoryUnitsPerUnit !== undefined && data.inventoryUnitsPerUnit !== null && data.inventoryUnitsPerUnit !== "") {
    const inventoryUnitsPerUnit = Number(data.inventoryUnitsPerUnit);
    if (!Number.isFinite(inventoryUnitsPerUnit) || inventoryUnitsPerUnit <= 0 || Math.round(inventoryUnitsPerUnit * 1e6) !== inventoryUnitsPerUnit * 1e6) {
      return "Inventory conversion must be a positive number with at most six decimal places.";
    }
  }
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  for (const [label, value] of [["Total reorder level", data.totalReorderLevel], ["Main shop reorder level", data.mainShopReorderLevel]]) {
    if (value === undefined || value === null || value === "") continue;
    const threshold = Number(value);
    if (!Number.isFinite(threshold) || threshold < 0 || !Number.isInteger(threshold)) return `${label} must be a non-negative integer or left blank.`;
  }
  return null;
}

async function findUnit(id) {
  const select = await productUnitSelect();
  const [units] = await pool.execute(
    `SELECT ${select} FROM product_unit WHERE productUnitId = ?`,
    [id],
  );
  return units[0];
}

async function verifyProduct(connection, productId) {
  const [products] = await connection.execute("SELECT productId FROM product WHERE productId = ? AND status = 'Active'", [productId]);
  return products[0];
}

export async function listProductUnits(req, res, next) {
  try {
    const { status } = req.query;
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid status filter." });
    }
    if (!(await verifyProduct(pool, req.params.productId))) {
      return res.status(404).json({ message: "Product not found." });
    }
    const conditions = ["productId = ?"];
    const values = [req.params.productId];
    if (status) {
      conditions.push("status = ?");
      values.push(status);
    }
    const where = `WHERE ${conditions.join(" AND ")}`;
    const select = await productUnitSelect();
    const [units] = await pool.execute(
      `SELECT ${select} FROM product_unit ${where} ORDER BY unitName`,
      values,
    );
    return res.json({ units });
  } catch (error) {
    return next(error);
  }
}

export async function createProductUnit(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, status: req.body.status || "Active" };
    const message = validateUnit(data);
    if (message) return res.status(400).json({ message });
    if (!(await verifyProduct(connection, req.params.productId))) {
      return res.status(400).json({ message: "The selected product is not active." });
    }
    await connection.beginTransaction();
    const [duplicates] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productId = ? AND unitName = ? LIMIT 1",
      [req.params.productId, data.unitName.trim()],
    );
    if (duplicates.length) {
      await connection.rollback();
      return res.status(409).json({ message: "This product already has a unit with that name." });
    }
    const isPurchaseUnit = parseBoolean(data.isPurchaseUnit);
    const isSalesUnit = parseBoolean(data.isSalesUnit);
    const [result] = await connection.execute(
      `INSERT INTO product_unit
        (productId, unitName, unitType, conversionType, conversionFactor, inventoryUnitsPerUnit, isPurchaseUnit, isSalesUnit, totalReorderLevel, mainShopReorderLevel, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.params.productId,
        data.unitName.trim(),
        data.unitType.trim(),
        data.conversionType,
        data.conversionType === "Fixed" ? Number(data.conversionFactor) : null,
        data.inventoryUnitsPerUnit === "" || data.inventoryUnitsPerUnit == null ? null : Number(data.inventoryUnitsPerUnit),
        isPurchaseUnit,
        isSalesUnit,
        data.totalReorderLevel === "" || data.totalReorderLevel == null ? null : Number(data.totalReorderLevel),
        data.mainShopReorderLevel === "" || data.mainShopReorderLevel == null ? null : Number(data.mainShopReorderLevel),
        data.status,
      ],
    );
    await connection.commit();
    return res.status(201).json({ unit: await findUnit(result.insertId) });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "This product already has a unit with that name." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateProductUnit(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, status: req.body.status || "Active" };
    const message = validateUnit(data);
    if (message) return res.status(400).json({ message });
    const existing = await findUnit(req.params.id);
    if (!existing) return res.status(404).json({ message: "Product unit not found." });
    if (!(await verifyProduct(connection, existing.productId))) {
      return res.status(400).json({ message: "The associated product is not active." });
    }
    await connection.beginTransaction();
    await connection.execute("SELECT productId FROM product WHERE productId = ? FOR UPDATE", [existing.productId]);
    const [duplicates] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productId = ? AND unitName = ? AND productUnitId <> ? LIMIT 1",
      [existing.productId, data.unitName.trim(), req.params.id],
    );
    if (duplicates.length) {
      await connection.rollback();
      return res.status(409).json({ message: "This product already has a unit with that name." });
    }
    const isPurchaseUnit = parseBoolean(data.isPurchaseUnit);
    const isSalesUnit = parseBoolean(data.isSalesUnit);
    const [result] = await connection.execute(
      `UPDATE product_unit
       SET unitName = ?, unitType = ?, conversionType = ?, conversionFactor = ?, inventoryUnitsPerUnit = ?, isPurchaseUnit = ?, isSalesUnit = ?, totalReorderLevel = ?, mainShopReorderLevel = ?, status = ?
       WHERE productUnitId = ?`,
      [
        data.unitName.trim(),
        data.unitType.trim(),
        data.conversionType,
        data.conversionType === "Fixed" ? Number(data.conversionFactor) : null,
        data.inventoryUnitsPerUnit === "" || data.inventoryUnitsPerUnit == null ? null : Number(data.inventoryUnitsPerUnit),
        isPurchaseUnit,
        isSalesUnit,
        data.totalReorderLevel === "" || data.totalReorderLevel == null ? null : Number(data.totalReorderLevel),
        data.mainShopReorderLevel === "" || data.mainShopReorderLevel == null ? null : Number(data.mainShopReorderLevel),
        data.status,
        req.params.id,
      ],
    );
    const [[tracking]] = await connection.execute("SELECT inventoryTrackingStatus, inventoryUnitId FROM product WHERE productId = ?", [existing.productId]);
    if (tracking?.inventoryTrackingStatus === "Tracked" && Number(tracking.inventoryUnitId) === Number(req.params.id)
      && Number(data.inventoryUnitsPerUnit ?? 1) !== 1) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected inventory unit must have a conversion factor of exactly 1." });
    }
    if (!result.affectedRows) {
      await connection.rollback();
      return res.status(404).json({ message: "Product unit not found." });
    }
    await connection.commit();
    return res.json({ unit: await findUnit(req.params.id) });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "This product already has a unit with that name." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function deleteProductUnit(req, res, next) {
  const productUnitId = Number(req.params.id);
  if (!Number.isInteger(productUnitId) || productUnitId <= 0) {
    return res.status(400).json({ message: "Invalid product unit identifier." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [units] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productUnitId = ? FOR UPDATE",
      [productUnitId],
    );
    if (!units.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Product unit not found." });
    }

    await connection.execute("DELETE FROM product_unit WHERE productUnitId = ?", [productUnitId]);
    await connection.commit();
    return res.json({ message: "Product unit deleted." });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_ROW_IS_REFERENCED_2" || error.errno === 1451) {
      return res.status(409).json({
        message: "This unit is referenced by a pricing rule, stock, or transaction record and cannot be deleted. Remove unused pricing rules first, or deactivate the unit to preserve its history.",
      });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateProductUnitStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    if (status === "Inactive") {
      const [[selected]] = await pool.execute("SELECT productId FROM product WHERE inventoryTrackingStatus = 'Tracked' AND inventoryUnitId = ?", [req.params.id]);
      if (selected) return res.status(409).json({ message: "This unit is the product's inventory-tracking unit. Select another inventory unit before deactivating it." });
    }
    const [result] = await pool.execute("UPDATE product_unit SET status = ? WHERE productUnitId = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Product unit not found." });
    return res.json({ message: "Product unit status updated." });
  } catch (error) {
    return next(error);
  }
}
