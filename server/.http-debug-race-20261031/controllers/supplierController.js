import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];

export function validateSupplier(data) {
  if (!data.supplierName?.trim()) return "Supplier name is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

export async function listSuppliers(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(supplierName LIKE ? OR phone LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [suppliers] = await pool.execute(
      `SELECT supplierId, supplierName, phone, address, status, createdAt, updatedAt, updatedBy
       FROM supplier ${where} ORDER BY supplierName`,
      values,
    );
    return res.json({ suppliers });
  } catch (error) {
    return next(error);
  }
}

export async function getSupplier(req, res, next) {
  try {
    const [suppliers] = await pool.execute(
      "SELECT supplierId, supplierName, phone, address, status, createdAt, updatedAt, updatedBy FROM supplier WHERE supplierId = ?",
      [req.params.id],
    );
    if (!suppliers[0]) return res.status(404).json({ message: "Supplier not found." });
    return res.json({ supplier: suppliers[0] });
  } catch (error) {
    return next(error);
  }
}

export async function createSupplier(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { supplierName, phone = null, address = null, status = "Active" } = req.body;
    const errorMessage = validateSupplier({ supplierName, phone, address, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO supplier (supplierName, phone, address, status, updatedBy) VALUES (?, ?, ?, ?, ?)",
      [supplierName.trim(), phone?.trim() || null, address?.trim() || null, status, req.user.userId],
    );
    await connection.commit();
    const [suppliers] = await connection.execute(
      "SELECT supplierId, supplierName, phone, address, status, createdAt, updatedAt, updatedBy FROM supplier WHERE supplierId = ?",
      [result.insertId],
    );
    return res.status(201).json({ supplier: suppliers[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateSupplier(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { supplierName, phone = null, address = null, status = "Active" } = req.body;
    const errorMessage = validateSupplier({ supplierName, phone, address, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE supplier SET supplierName = ?, phone = ?, address = ?, status = ?, updatedBy = ? WHERE supplierId = ?",
      [supplierName.trim(), phone?.trim() || null, address?.trim() || null, status, req.user.userId, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Supplier not found." });
    await connection.commit();
    const [suppliers] = await connection.execute(
      "SELECT supplierId, supplierName, phone, address, status, createdAt, updatedAt, updatedBy FROM supplier WHERE supplierId = ?",
      [req.params.id],
    );
    return res.json({ supplier: suppliers[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateSupplierStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE supplier SET status = ?, updatedBy = ? WHERE supplierId = ?", [status, req.user.userId, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Supplier not found." });
    return res.json({ message: "Supplier status updated." });
  } catch (error) {
    return next(error);
  }
}
