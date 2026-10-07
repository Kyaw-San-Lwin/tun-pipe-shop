import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];
const validCustomerTypes = ["Retail", "Wholesale"];

export function validateCustomer(data) {
  if (!data.customerName?.trim()) return "Customer name is required.";
  if (!data.phone?.trim()) return "Phone number is required.";
  if (data.customerType && !validCustomerTypes.includes(data.customerType)) return "Customer type must be Retail or Wholesale.";
  if (data.creditLimit !== undefined && data.creditLimit !== null && data.creditLimit !== "" && Number(data.creditLimit) < 0) return "Credit limit cannot be negative.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

export async function listCustomers(req, res, next) {
  try {
    const { status, customerType, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("status = ?");
      values.push(status);
    }
    if (customerType) {
      if (!validCustomerTypes.includes(customerType)) return res.status(400).json({ message: "Invalid customer type filter." });
      conditions.push("customerType = ?");
      values.push(customerType);
    }
    if (search.trim()) {
      conditions.push("(customerName LIKE ? OR phone LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [customers] = await pool.execute(
      `SELECT customerId, customerName, phone, deliveryAddress, customerType, creditLimit, status, createdAt, updatedAt, updatedBy
       FROM customer ${where} ORDER BY customerName`,
      values,
    );
    return res.json({ customers });
  } catch (error) {
    return next(error);
  }
}

export async function getCustomer(req, res, next) {
  try {
    const [customers] = await pool.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, creditLimit, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
      [req.params.id],
    );
    if (!customers[0]) return res.status(404).json({ message: "Customer not found." });
    return res.json({ customer: customers[0] });
  } catch (error) {
    return next(error);
  }
}

export async function createCustomer(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { customerName, phone, deliveryAddress = null, customerType = "Retail", creditLimit = null, status = "Active" } = req.body;
    const errorMessage = validateCustomer({ customerName, phone, deliveryAddress, customerType, creditLimit, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO customer (customerName, phone, deliveryAddress, customerType, creditLimit, status, updatedBy) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [customerName.trim(), phone.trim(), deliveryAddress?.trim() || null, customerType, creditLimit !== null && creditLimit !== "" ? Number(creditLimit) : null, status, req.user.userId],
    );
    await connection.commit();
    const [customers] = await connection.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, creditLimit, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
      [result.insertId],
    );
    return res.status(201).json({ customer: customers[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateCustomer(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { customerName, phone, deliveryAddress = null, customerType = "Retail", creditLimit = null, status = "Active" } = req.body;
    const errorMessage = validateCustomer({ customerName, phone, deliveryAddress, customerType, creditLimit, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE customer SET customerName = ?, phone = ?, deliveryAddress = ?, customerType = ?, creditLimit = ?, status = ?, updatedBy = ? WHERE customerId = ?",
      [customerName.trim(), phone.trim(), deliveryAddress?.trim() || null, customerType, creditLimit !== null && creditLimit !== "" ? Number(creditLimit) : null, status, req.user.userId, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Customer not found." });
    await connection.commit();
    const [customers] = await connection.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, creditLimit, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
      [req.params.id],
    );
    return res.json({ customer: customers[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateCustomerStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE customer SET status = ?, updatedBy = ? WHERE customerId = ?", [status, req.user.userId, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Customer not found." });
    return res.json({ message: "Customer status updated." });
  } catch (error) {
    return next(error);
  }
}
