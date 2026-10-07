import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];
const validConversionTypes = ["Fixed", "Variable"];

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
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  const totalReorder = Number(data.totalReorderLevel ?? 0);
  if (!Number.isFinite(totalReorder) || totalReorder < 0 || !Number.isInteger(totalReorder)) return "Total reorder level must be a non-negative integer.";
  const mainShopReorder = Number(data.mainShopReorderLevel ?? 0);
  if (!Number.isFinite(mainShopReorder) || mainShopReorder < 0 || !Number.isInteger(mainShopReorder)) return "Main shop reorder level must be a non-negative integer.";
  return null;
}

async function findUnit(id) {
  const [units] = await pool.execute(
    "SELECT productUnitId, productId, unitName, unitType, conversionType, conversionFactor, isPurchaseUnit, isSalesUnit, totalReorderLevel, mainShopReorderLevel, status, createdAt, updatedAt FROM product_unit WHERE productUnitId = ?",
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
    const [units] = await pool.execute(
      `SELECT productUnitId, productId, unitName, unitType, conversionType, conversionFactor, isPurchaseUnit, isSalesUnit, totalReorderLevel, mainShopReorderLevel, status, createdAt, updatedAt FROM product_unit ${where} ORDER BY unitName`,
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
    const isPurchaseUnit = parseBoolean(data.isPurchaseUnit);
    const isSalesUnit = parseBoolean(data.isSalesUnit);
    const [result] = await connection.execute(
      `INSERT INTO product_unit
        (productId, unitName, unitType, conversionType, conversionFactor, isPurchaseUnit, isSalesUnit, totalReorderLevel, mainShopReorderLevel, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.params.productId,
        data.unitName.trim(),
        data.unitType.trim(),
        data.conversionType,
        data.conversionType === "Fixed" ? Number(data.conversionFactor) : null,
        isPurchaseUnit,
        isSalesUnit,
        Number(data.totalReorderLevel) || 0,
        Number(data.mainShopReorderLevel) || 0,
        data.status,
      ],
    );
    await connection.commit();
    return res.status(201).json({ unit: await findUnit(result.insertId) });
  } catch (error) {
    await connection.rollback();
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
    const isPurchaseUnit = parseBoolean(data.isPurchaseUnit);
    const isSalesUnit = parseBoolean(data.isSalesUnit);
    const [result] = await connection.execute(
      `UPDATE product_unit
       SET unitName = ?, unitType = ?, conversionType = ?, conversionFactor = ?, isPurchaseUnit = ?, isSalesUnit = ?, totalReorderLevel = ?, mainShopReorderLevel = ?, status = ?
       WHERE productUnitId = ?`,
      [
        data.unitName.trim(),
        data.unitType.trim(),
        data.conversionType,
        data.conversionType === "Fixed" ? Number(data.conversionFactor) : null,
        isPurchaseUnit,
        isSalesUnit,
        Number(data.totalReorderLevel) || 0,
        Number(data.mainShopReorderLevel) || 0,
        data.status,
        req.params.id,
      ],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Product unit not found." });
    return res.json({ unit: await findUnit(req.params.id) });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateProductUnitStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE product_unit SET status = ? WHERE productUnitId = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Product unit not found." });
    return res.json({ message: "Product unit status updated." });
  } catch (error) {
    return next(error);
  }
}