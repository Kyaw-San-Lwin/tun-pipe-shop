import pool from "../config/db.js";

const validStatuses = ["Active", "Inactive"];

export function validateCategory(data) {
  if (!data.categoryName?.trim()) return "Category name is required.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Active or Inactive.";
  return null;
}

export async function listCategories(req, res, next) {
  try {
    const { status } = req.query;
    if (status && !validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
    const sql = status ? "SELECT * FROM category WHERE status = ? ORDER BY categoryName" : "SELECT * FROM category ORDER BY categoryName";
    const [categories] = await pool.execute(sql, status ? [status] : []);
    return res.json({ categories });
  } catch (error) { return next(error); }
}

export async function getCategory(req, res, next) {
  try {
    const [categories] = await pool.execute("SELECT * FROM category WHERE categoryId = ?", [req.params.id]);
    if (!categories[0]) return res.status(404).json({ message: "Category not found." });
    return res.json({ category: categories[0] });
  } catch (error) { return next(error); }
}

export async function createCategory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { categoryName, description = null, status = "Active" } = req.body;
    const errorMessage = validateCategory({ categoryName, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO category (categoryName, description, status) VALUES (?, ?, ?)",
      [categoryName.trim(), description?.trim() || null, status],
    );
    await connection.commit();
    const [categories] = await connection.execute("SELECT * FROM category WHERE categoryId = ?", [result.insertId]);
    return res.status(201).json({ category: categories[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateCategory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { categoryName, description = null, status = "Active" } = req.body;
    const errorMessage = validateCategory({ categoryName, status });
    if (errorMessage) return res.status(400).json({ message: errorMessage });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE category SET categoryName = ?, description = ?, status = ? WHERE categoryId = ?",
      [categoryName.trim(), description?.trim() || null, status, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Category not found." });
    await connection.commit();
    const [categories] = await connection.execute("SELECT * FROM category WHERE categoryId = ?", [req.params.id]);
    return res.json({ category: categories[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateCategoryStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE category SET status = ? WHERE categoryId = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "Category not found." });
    return res.json({ message: "Category status updated." });
  } catch (error) { return next(error); }
}