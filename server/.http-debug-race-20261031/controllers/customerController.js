import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];
const validCustomerTypes = ["Retail", "Wholesale"];
const MAX_CUSTOMER_PAGE_SIZE = 100;

export function validateCustomer(data) {
  if (!data.customerName?.trim()) return "Customer name is required.";
  if (!data.phone?.trim()) return "Phone number is required.";
  if (data.customerType && !validCustomerTypes.includes(data.customerType)) return "Customer type must be Retail or Wholesale.";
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
    const paginated = req.query.page !== undefined || req.query.pageSize !== undefined;
    let pagination;
    let pageValues = [];
    if (paginated) {
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_CUSTOMER_PAGE_SIZE) {
        return res.status(400).json({ message: `Page must be positive and pageSize must be between 1 and ${MAX_CUSTOMER_PAGE_SIZE}.` });
      }
      const [[count]] = await pool.execute(
        `SELECT COUNT(*) AS totalItems FROM (
           SELECT customerId,
                  ROW_NUMBER() OVER (
                    PARTITION BY CASE WHEN phone IS NULL OR TRIM(phone) = '' THEN CONCAT('customer:', customerId) ELSE phone END
                    ORDER BY customerId
                  ) AS rn
           FROM customer ${where}
         ) ranked WHERE rn = 1`,
        values,
      );
      const totalItems = Number(count.totalItems);
      pagination = { currentPage: page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize), maximumPageSize: MAX_CUSTOMER_PAGE_SIZE };
      pageValues = [pageSize, (page - 1) * pageSize];
    }
    const [customers] = await pool.execute(
      `SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt, updatedAt
       FROM (
         SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt, updatedAt,
                ROW_NUMBER() OVER (
                  PARTITION BY CASE WHEN phone IS NULL OR TRIM(phone) = '' THEN CONCAT('customer:', customerId) ELSE phone END
                  ORDER BY customerId
                ) AS rn
         FROM customer ${where}
       ) ranked
       WHERE rn = 1
       ORDER BY customerName ${paginated ? "LIMIT ? OFFSET ?" : ""}`,
      [...values, ...pageValues],
    );
    return res.json({ customers, ...(pagination ? { pagination } : {}) });
  } catch (error) {
    return next(error);
  }
}

export async function getCustomer(req, res, next) {
  try {
    const [customers] = await pool.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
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
    const { customerName, phone, deliveryAddress = null, customerType = "Retail", status = "Active" } = req.body;
    const errorMessage = validateCustomer({ customerName, phone, deliveryAddress, customerType, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO customer (customerName, phone, deliveryAddress, customerType, status, updatedBy) VALUES (?, ?, ?, ?, ?, ?)",
      [customerName.trim(), phone.trim(), deliveryAddress?.trim() || null, customerType, status, req.user.userId],
    );
    await connection.commit();
    const [customers] = await connection.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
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
    const { customerName, phone, deliveryAddress = null, customerType = "Retail", status = "Active" } = req.body;
    const errorMessage = validateCustomer({ customerName, phone, deliveryAddress, customerType, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE customer SET customerName = ?, phone = ?, deliveryAddress = ?, customerType = ?, status = ?, updatedBy = ? WHERE customerId = ?",
      [customerName.trim(), phone.trim(), deliveryAddress?.trim() || null, customerType, status, req.user.userId, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Customer not found." });
    await connection.commit();
    const [customers] = await connection.execute(
      "SELECT customerId, customerName, phone, deliveryAddress, customerType, status, createdAt, updatedAt, updatedBy FROM customer WHERE customerId = ?",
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
