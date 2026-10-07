import pool from "../config/db.js";
import { AGG_JOIN, AGG_STOCK_STATUS } from "../utils/inventorySql.js";

const validStatuses = ["Active", "Inactive"];
const validTypes = ["Main Shop", "External Storage"];

export function validateWarehouse(data) {
  if (!data.warehouseName?.trim() || !data.location?.trim()) return "Warehouse name and location are required.";
  if (!validTypes.includes(data.warehouseType)) return "Warehouse type must be Main Shop or External Storage.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

export async function listWarehouses(req, res, next) {
  try {
    const { status, warehouseType } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("status = ?");
      values.push(status);
    }
    if (warehouseType) {
      if (!validTypes.includes(warehouseType)) return res.status(400).json({ message: "Invalid warehouse type filter." });
      conditions.push("warehouseType = ?");
      values.push(warehouseType);
    }
    const [warehouses] = await pool.execute(
      `SELECT * FROM warehouse ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""} ORDER BY warehouseName`,
      values,
    );
    return res.json({ warehouses });
  } catch (error) { return next(error); }
}

export async function getWarehouse(req, res, next) {
  try {
    const [warehouses] = await pool.execute("SELECT * FROM warehouse WHERE warehouseId = ?", [req.params.id]);
    if (!warehouses[0]) return res.status(404).json({ message: "Warehouse not found." });
    return res.json({ warehouse: warehouses[0] });
  } catch (error) { return next(error); }
}

export async function createWarehouse(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, status: req.body.status || "Active" };
    const message = validateWarehouse(data);
    if (message) return res.status(400).json({ message });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO warehouse (warehouseName, location, description, warehouseType, status) VALUES (?, ?, ?, ?, ?)",
      [data.warehouseName.trim(), data.location.trim(), data.description?.trim() || null, data.warehouseType, data.status],
    );
    await connection.commit();
    const [warehouses] = await connection.execute("SELECT * FROM warehouse WHERE warehouseId = ?", [result.insertId]);
    return res.status(201).json({ warehouse: warehouses[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateWarehouse(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = { ...req.body, status: req.body.status || "Active" };
    const message = validateWarehouse(data);
    if (message) return res.status(400).json({ message });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE warehouse SET warehouseName = ?, location = ?, description = ?, warehouseType = ?, status = ? WHERE warehouseId = ?",
      [data.warehouseName.trim(), data.location.trim(), data.description?.trim() || null, data.warehouseType, data.status, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Warehouse not found." });
    await connection.commit();
    return getWarehouse(req, res, next);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateWarehouseStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE warehouse SET status = ? WHERE warehouseId = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Warehouse not found." });
    return res.json({ message: "Warehouse status updated." });
  } catch (error) { return next(error); }
}

export async function getWarehouseInventory(req, res, next) {
  try {
    const warehouseId = Number(req.params.id);
    if (!Number.isInteger(warehouseId) || warehouseId <= 0) return res.status(400).json({ message: "Invalid warehouse identifier." });
    const [warehouses] = await pool.execute("SELECT warehouseId, warehouseName, location, description, warehouseType, status FROM warehouse WHERE warehouseId = ?", [warehouseId]);
    if (!warehouses[0]) return res.status(404).json({ message: "Warehouse not found." });
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.productUnitId, pu.unitName AS unit,
              i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS},
              i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE i.warehouseId = ?
       ORDER BY p.productName, pu.unitName`,
      [warehouseId],
    );
    return res.json({ warehouse: warehouses[0], inventory: items });
  } catch (error) { return next(error); }
}