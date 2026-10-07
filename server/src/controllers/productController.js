import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];

function validateProduct(data) {
  if (!data.productName?.trim()) return "Product name is required.";
  if (!Number.isInteger(Number(data.categoryId)) || Number(data.categoryId) <= 0) return "A valid category is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

async function verifyCategory(connection, categoryId) {
  const [categories] = await connection.execute("SELECT categoryId FROM category WHERE categoryId = ? AND status = 'Active'", [categoryId]);
  return categories[0];
}

export async function listProducts(req, res, next) {
  try {
    const { search = "", categoryId, status } = req.query;
    if (status && !validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
    const conditions = [];
    const values = [];
    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (categoryId !== undefined && categoryId !== "") {
      const parsedCategoryId = Number(categoryId);
      if (!Number.isInteger(parsedCategoryId) || parsedCategoryId <= 0) return res.status(400).json({ message: "Invalid category filter." });
      conditions.push("p.categoryId = ?");
      values.push(parsedCategoryId);
    }
    if (status) {
      conditions.push("p.status = ?");
      values.push(status);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [products] = await pool.execute(
      `SELECT p.productId, p.productName, p.categoryId, c.categoryName, p.description, p.status, p.createdAt, p.updatedAt, p.updatedBy
       FROM product p JOIN category c ON c.categoryId = p.categoryId ${where} ORDER BY p.productName`,
      values,
    );
    return res.json({ products });
  } catch (error) {
    return next(error);
  }
}

export async function getProduct(req, res, next) {
  try {
    const [products] = await pool.execute(
      "SELECT p.productId, p.productName, p.categoryId, c.categoryName, p.description, p.status, p.createdAt, p.updatedAt, p.updatedBy FROM product p JOIN category c ON c.categoryId = p.categoryId WHERE p.productId = ?",
      [req.params.id],
    );
    if (!products[0]) return res.status(404).json({ message: "Product not found." });
    return res.json({ product: products[0] });
  } catch (error) {
    return next(error);
  }
}

export async function createProduct(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { productName, categoryId, description = null, status = "Active" } = req.body;
    const errorMessage = validateProduct({ productName, categoryId, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    if (!(await verifyCategory(connection, categoryId))) return res.status(400).json({ message: "The selected category is not active." });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO product (productName, categoryId, description, status, updatedBy) VALUES (?, ?, ?, ?, ?)",
      [productName.trim(), categoryId, description?.trim() || null, status, req.user.userId],
    );
    await connection.commit();
    const [products] = await connection.execute(
      "SELECT p.productId, p.productName, p.categoryId, c.categoryName, p.description, p.status, p.createdAt, p.updatedAt, p.updatedBy FROM product p JOIN category c ON c.categoryId = p.categoryId WHERE p.productId = ?",
      [result.insertId],
    );
    return res.status(201).json({ product: products[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateProduct(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { productName, categoryId, description = null, status = "Active" } = req.body;
    const errorMessage = validateProduct({ productName, categoryId, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    if (!(await verifyCategory(connection, categoryId))) return res.status(400).json({ message: "The selected category is not active." });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE product SET productName = ?, categoryId = ?, description = ?, status = ?, updatedBy = ? WHERE productId = ?",
      [productName.trim(), categoryId, description?.trim() || null, status, req.user.userId, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Product not found." });
    await connection.commit();
    return getProduct(req, res, next);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateProductStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE product SET status = ?, updatedBy = ? WHERE productId = ?", [status, req.user.userId, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Product not found." });
    return res.json({ message: "Product status updated." });
  } catch (error) {
    return next(error);
  }
}