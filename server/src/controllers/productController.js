import pool from "../config/db.js";
import { AGG_JOIN, AGG_STOCK_STATUS } from "../utils/inventorySql.js";

const validStatuses = ["Active", "Inactive"];
export const MAX_PRODUCT_PAGE_SIZE = 100;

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
    const { categoryId, status } = req.query;
    const search = req.query.search ?? "";
    if (typeof search !== "string") return res.status(400).json({ message: "Search must be a string." });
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
    const paginated = req.query.page !== undefined || req.query.pageSize !== undefined;
    let pagination;
    let pageValues = [];
    if (paginated) {
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PRODUCT_PAGE_SIZE) {
        return res.status(400).json({ message: `Page must be positive and pageSize must be between 1 and ${MAX_PRODUCT_PAGE_SIZE}.` });
      }
      const [[count]] = await pool.execute(
        `SELECT COUNT(*) AS totalItems FROM product p JOIN category c ON c.categoryId = p.categoryId ${where}`,
        values,
      );
      const totalItems = Number(count.totalItems);
      pagination = { currentPage: page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize), maximumPageSize: MAX_PRODUCT_PAGE_SIZE };
      pageValues = [pageSize, (page - 1) * pageSize];
    }
    const [products] = await pool.execute(
      `SELECT p.productId, p.productName, p.categoryId, c.categoryName, p.description, p.status, p.createdAt, p.updatedAt, p.updatedBy
       FROM product p JOIN category c ON c.categoryId = p.categoryId ${where} ORDER BY p.productName, p.productId
       ${paginated ? "LIMIT ? OFFSET ?" : ""}`,
      [...values, ...pageValues],
    );
    const response = { products, ...(pagination ? { pagination } : {}) };
    if (req.query.includeDetails === "true" && products.length) {
      const productIds = products.map((product) => product.productId);
      const placeholders = productIds.map(() => "?").join(", ");
      const [units] = await pool.execute(
        `SELECT productUnitId, productId, unitName, unitType, conversionType, conversionFactor,
                isPurchaseUnit, isSalesUnit, status
           FROM product_unit WHERE status = 'Active' AND productId IN (${placeholders}) ORDER BY unitName`,
        productIds,
      );
      const [pricingRules] = await pool.execute(
        `SELECT pr.pricingRuleId, pr.productId, pr.productUnitId, pu.unitName AS salesUnit,
                pr.pricingMethod, pr.fixedPrice, pr.markupValue, pr.status, pr.customerId
           FROM pricing_rule pr JOIN product_unit pu ON pu.productUnitId = pr.productUnitId
          WHERE pr.status = 'Active' AND pr.productId IN (${placeholders})
          ORDER BY pr.pricingMethod, pu.unitName`,
        productIds,
      );
      const [stockRows] = await pool.execute(
        `SELECT i.productId, w.warehouseId, w.warehouseName, w.location, w.warehouseType,
                pu.unitName AS unit, i.quantity, i.reorderLevel, ${AGG_STOCK_STATUS}
           FROM inventory i JOIN warehouse w ON w.warehouseId = i.warehouseId
           JOIN product_unit pu ON pu.productUnitId = i.productUnitId
           ${AGG_JOIN}
          WHERE i.productId IN (${placeholders})
          ORDER BY i.productId, w.warehouseName, pu.unitName`,
        productIds,
      );
      response.unitsByProduct = Object.fromEntries(productIds.map((id) => [id, []]));
      response.pricingByProduct = Object.fromEntries(productIds.map((id) => [id, []]));
      response.availabilityByProduct = Object.fromEntries(productIds.map((id) => [id, {
        product: { productId: id, productName: products.find((product) => product.productId === id)?.productName },
        warehouses: [],
        totalAvailableQuantity: 0,
        totalUnit: null,
      }]));
      for (const unit of units) response.unitsByProduct[unit.productId].push(unit);
      for (const rule of pricingRules) response.pricingByProduct[rule.productId].push(rule);
      for (const row of stockRows) response.availabilityByProduct[row.productId].warehouses.push(row);
      for (const id of productIds) {
        const items = response.availabilityByProduct[id].warehouses;
        const unit = items[0]?.unit || null;
        if (items.every((item) => item.unit === unit)) {
          response.availabilityByProduct[id].totalUnit = unit;
          response.availabilityByProduct[id].totalAvailableQuantity = items.reduce((sum, item) => sum + Number(item.quantity), 0);
        }
      }
    }
    return res.json(response);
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
