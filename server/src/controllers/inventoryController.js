import pool from "../config/db.js";
import { AGG_JOIN, AGG_STOCK_STATUS, AGG_TOTAL_MATCHES } from "../utils/inventorySql.js";
import {
  adjustStock,
  createMovement,
  getTotalStock,
  getMaxReorderLevel,
  getAllWarehouseReconciliation,
  transferStock,
  validateMovementType,
} from "../services/stockService.js";

const stockStatuses = ["Out of Stock", "Low Stock", "Available"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function nonNegativeInteger(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

export function calculateStockStatus(quantity, reorderLevel) {
  if (Number(quantity) === 0) return "Out of Stock";
  if (Number(quantity) <= Number(reorderLevel)) return "Low Stock";
  return "Available";
}

export function validateAdjustment(data) {
  const quantityDelta = Number(data.quantityDelta);
  if (!Number.isFinite(quantityDelta) || quantityDelta === 0) return "Quantity delta must be a non-zero number.";
  if (!Number.isInteger(quantityDelta)) return "Quantity delta must be a whole number.";
  if (data.reason && data.reason.trim().length > 255) return "Reason must be 255 characters or fewer.";
  if (data.movementType && !validateMovementType(data.movementType)) return "Invalid movement type.";
  return null;
}

export function validateInventory(data) {
  if (!positiveId(data.productId)) return "A valid product is required.";
  if (!positiveId(data.warehouseId)) return "A valid warehouse is required.";
  const productUnitId = positiveId(data.productUnitId);
  const hasProductUnitId = data.productUnitId !== undefined && data.productUnitId !== null && String(data.productUnitId).trim() !== "";
  if (hasProductUnitId && !productUnitId) return "A valid product unit is required.";
  if (!productUnitId && !data.unit?.trim()) return "A product unit is required.";
  const quantity = nonNegativeInteger(data.quantity);
  if (data.quantity === "" || data.quantity === null || data.quantity === undefined || quantity === null) return "Quantity must be zero or greater.";
  if (data.reorderLevel !== "" && data.reorderLevel !== null && data.reorderLevel !== undefined
    && nonNegativeInteger(data.reorderLevel) === null) return "Reorder level must be zero or greater, or left blank.";
  return null;
}

async function findProductUnit(connection, productId, productUnitId, unitName) {
  if (productUnitId) {
    const [units] = await connection.execute(
      "SELECT productUnitId, unitName FROM product_unit WHERE productUnitId = ? AND productId = ? AND status = 'Active'",
      [productUnitId, productId],
    );
    return units[0] || null;
  }

  const [units] = await connection.execute(
    "SELECT productUnitId, unitName FROM product_unit WHERE productId = ? AND unitName = ? AND status = 'Active'",
    [productId, unitName?.trim()],
  );
  return units[0] || null;
}

async function verifyReferences(connection, data) {
  const productId = positiveId(data.productId);
  const warehouseId = positiveId(data.warehouseId);
  if (!productId) return "A valid product is required.";
  if (!warehouseId) return "A valid warehouse is required.";

  const [products] = await connection.execute("SELECT productId FROM product WHERE productId = ? AND status = 'Active'", [productId]);
  if (!products[0]) return "The selected product is not active.";
  const [warehouses] = await connection.execute("SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'", [warehouseId]);
  if (!warehouses[0]) return "The selected warehouse is not active.";

  const productUnitId = positiveId(data.productUnitId);
  const unit = await findProductUnit(connection, productId, productUnitId, data.unit);
  if (!unit) return "The selected unit is not active for this product.";
  return { productId, warehouseId, productUnitId: unit.productUnitId, unit: unit.unitName };
}

async function ensureInventoryUnitPolicy(connection, productId, productUnitId) {
  const [[product]] = await connection.execute(
    "SELECT inventoryTrackingStatus, inventoryUnitId FROM product WHERE productId = ? FOR UPDATE",
    [productId],
  );
  if (product?.inventoryTrackingStatus === "Untracked") return "This product is not configured for inventory tracking.";
  if (product?.inventoryTrackingStatus === "Tracked" && Number(product.inventoryUnitId) !== Number(productUnitId)) {
    return "Use the product's configured inventory-tracking unit for stock records.";
  }
  return null;
}

export async function getCalculatedStatus(req, res, next) {
  try {
    const item = await findInventory(req.params.id);
    if (!item) return res.status(404).json({ message: "Inventory record not found." });
    const totalQty = await getTotalStock(pool, item.productId, item.productUnitId);
    const maxReorder = await getMaxReorderLevel(pool, item.productId, item.productUnitId);
    return res.json({ stockStatus: calculateStockStatus(totalQty, maxReorder) });
  } catch (error) {
    return next(error);
  }
}

export async function findInventory(id, connection = pool) {
  const [items] = await connection.execute(
    `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
            i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
            ${AGG_STOCK_STATUS},
            i.updatedAt, i.updatedBy
     FROM inventory i
     JOIN product p ON p.productId = i.productId
     JOIN warehouse w ON w.warehouseId = i.warehouseId
     JOIN product_unit pu ON pu.productUnitId = i.productUnitId
     ${AGG_JOIN}
     WHERE i.inventoryId = ?`,
    [id],
  );
  return items[0];
}

async function insertMovement(connection, inventory, quantityDelta, movementType, reason, createdBy, quantityAfterOverride) {
  const quantityAfter = quantityAfterOverride ?? Number(inventory.quantity) + Number(quantityDelta);
  await createMovement(connection, {
    inventoryId: inventory.inventoryId,
    productId: inventory.productId,
    warehouseId: inventory.warehouseId,
    productUnitId: inventory.productUnitId,
    quantityDelta,
    quantityAfter,
    movementType,
    reason,
    createdBy,
  });
}

export async function listInventory(req, res, next) {
  try {
    const { search = "", warehouseId, productId, productUnitId, unit, stockStatus, categoryId } = req.query;
    if (stockStatus && !stockStatuses.includes(stockStatus)) return res.status(400).json({ message: "Invalid stock-status filter." });
    const conditions = [];
    const values = [];

    // New policy rows expose only the authoritative inventory unit. Existing
    // products remain visible by actual recorded units until configured.
    conditions.push(`(
      (p.inventoryTrackingStatus = 'Tracked' AND pu.productUnitId = p.inventoryUnitId)
      OR (p.inventoryTrackingStatus = 'Unconfigured' AND EXISTS (
        SELECT 1 FROM inventory legacy_balance WHERE legacy_balance.productUnitId = pu.productUnitId
      ))
    )`);
    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsedWarehouseId = positiveId(warehouseId);
      if (!parsedWarehouseId) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsedWarehouseId);
    }
    if (productId !== undefined && productId !== "") {
      const parsedProductId = positiveId(productId);
      if (!parsedProductId) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("i.productId = ?");
      values.push(parsedProductId);
    }
    if (productUnitId !== undefined && productUnitId !== "") {
      const parsedProductUnitId = positiveId(productUnitId);
      if (!parsedProductUnitId) return res.status(400).json({ message: "Invalid product-unit filter." });
      conditions.push("i.productUnitId = ?");
      values.push(parsedProductUnitId);
    }
    if (unit) {
      conditions.push("pu.unitName = ?");
      values.push(unit);
    }
    if (stockStatus) {
      conditions.push(`(${AGG_TOTAL_MATCHES()})`);
      values.push(stockStatus);
    }
    if (categoryId !== undefined && categoryId !== "") {
      const parsedCategoryId = positiveId(categoryId);
      if (!parsedCategoryId) return res.status(400).json({ message: "Invalid category filter." });
      conditions.push("p.categoryId = ?");
      values.push(parsedCategoryId);
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 25));
    const offset = (page - 1) * limit;
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       ${where}`,
      values,
    );
    const totalItems = Number(countResult.total);
    const totalPages = Math.ceil(totalItems / limit) || 1;
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, p.categoryId, c.categoryName,
               i.warehouseId, w.warehouseName, w.location,
               i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
               ${AGG_STOCK_STATUS},
               i.updatedAt, i.updatedBy
        FROM inventory i
        JOIN product p ON p.productId = i.productId
        JOIN category c ON c.categoryId = p.categoryId
        JOIN warehouse w ON w.warehouseId = i.warehouseId
        JOIN product_unit pu ON pu.productUnitId = i.productUnitId
        ${AGG_JOIN}
        ${where}
        ORDER BY p.productName, w.warehouseName, pu.unitName
        LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );
    return res.json({ inventory: items, pagination: { currentPage: page, pageSize: limit, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function listInventoryOverview(req, res, next) {
  try {
    const { search = "", categoryId, stockStatus, warehouseId, page = "1", limit = "25" } = req.query;
    const [[policyColumn]] = await pool.execute(
      `SELECT COUNT(*) AS columnCount FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product'
          AND COLUMN_NAME IN ('inventoryTrackingStatus', 'inventoryUnitId')`,
    );
    const hasInventoryPolicy = Number(policyColumn.columnCount) === 2;

    const validOverviewStatuses = [
      "Out of Stock",
      "Low Stock",
      "In Stock",
      "Reorder Not Configured",
      "Low Total Stock",
      "Replenish Main Shop",
      "Low Total Stock + Replenish Main Shop",
      "Low Total Stock + Main Shop Low",
      "Main Shop Low",
      "Main Shop Out",
      "Main Shop Low No Warehouse Stock",
      "Total Stock OK",
      "Main Shop OK",
      "Normal",
    ];
    if (stockStatus && !validOverviewStatuses.includes(stockStatus)) {
      return res.status(400).json({ message: "Invalid stock-status filter." });
    }

    const conditions = [];
    const values = [];

    conditions.push("pu.status = 'Active'");
    conditions.push(hasInventoryPolicy
      ? `((p.inventoryTrackingStatus = 'Tracked' AND pu.productUnitId = p.inventoryUnitId)
          OR (p.inventoryTrackingStatus = 'Unconfigured' AND EXISTS (
            SELECT 1 FROM inventory legacy_balance WHERE legacy_balance.productUnitId = pu.productUnitId
          )))`
      : `EXISTS (SELECT 1 FROM inventory legacy_balance WHERE legacy_balance.productUnitId = pu.productUnitId)`);

    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (categoryId !== undefined && categoryId !== "") {
      const parsedCategoryId = positiveId(categoryId);
      if (!parsedCategoryId) return res.status(400).json({ message: "Invalid category filter." });
      conditions.push("p.categoryId = ?");
      values.push(parsedCategoryId);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsedWarehouseId = positiveId(warehouseId);
      if (!parsedWarehouseId) return res.status(400).json({ message: "Invalid warehouse filter." });
      // Match products that have stock records at this location while retaining
      // the all-warehouse totals for each returned product-unit.
      conditions.push(`EXISTS (
        SELECT 1 FROM inventory location_stock
        WHERE location_stock.productUnitId = pu.productUnitId
          AND location_stock.warehouseId = ?
      )`);
      values.push(parsedWarehouseId);
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Math.min(100, Number(limit) || 25));
    const offset = (pageNum - 1) * limitNum;

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const baseSql = `
      SELECT
        p.productId,
        p.productName,
        p.categoryId,
        c.categoryName,
        ${hasInventoryPolicy ? "p.inventoryTrackingStatus" : "'Unconfigured'"} AS inventoryTrackingStatus,
        ${hasInventoryPolicy ? "p.inventoryUnitId" : "NULL"} AS inventoryUnitId,
        pu.productUnitId,
        pu.unitName AS unit,
        pu.unitType,
        agg_total.totalQuantity AS totalStock,
        pu.totalReorderLevel,
        mains.mainShopQuantity AS mainShopStock,
        pu.mainShopReorderLevel,
        wms.warehouseQuantity AS warehouseStock,
        MAX(i.updatedAt) AS updatedAt,
        CASE
          WHEN agg_total.totalQuantity IS NULL THEN 'No Stock Record'
          WHEN COALESCE(agg_total.totalQuantity, 0) = 0 THEN 'Out of Stock'
          WHEN COALESCE(agg_total.totalQuantity, 0) <= pu.totalReorderLevel THEN 'Low Total Stock'
          ELSE 'Total Stock OK'
        END AS totalStatus,
        CASE
          WHEN agg_total.totalQuantity IS NULL THEN 'No Stock Record'
          WHEN mains.mainShopQuantity IS NULL THEN 'Main Shop Not Recorded'
          WHEN COALESCE(mains.mainShopQuantity, 0) = 0 THEN 'Main Shop Out'
          WHEN COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel
           AND COALESCE(wms.warehouseQuantity, 0) > 0 THEN 'Replenish Main Shop'
          WHEN COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel
           AND COALESCE(wms.warehouseQuantity, 0) = 0 THEN 'Main Shop Low No Warehouse Stock'
          ELSE 'Main Shop OK'
        END AS mainShopStatus,
        CASE
          WHEN agg_total.totalQuantity IS NULL THEN 'No Stock Record'
          WHEN COALESCE(agg_total.totalQuantity, 0) = 0 THEN 'Out of Stock'
          WHEN pu.totalReorderLevel IS NULL OR pu.totalReorderLevel <= 0 THEN 'Reorder Not Configured'
          WHEN COALESCE(agg_total.totalQuantity, 0) <= pu.totalReorderLevel
           AND COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel
           AND COALESCE(wms.warehouseQuantity, 0) > 0 THEN 'Low Total Stock + Replenish Main Shop'
          WHEN COALESCE(agg_total.totalQuantity, 0) <= pu.totalReorderLevel
           AND COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel THEN 'Low Total Stock + Main Shop Low'
          WHEN COALESCE(agg_total.totalQuantity, 0) <= pu.totalReorderLevel
           AND COALESCE(mains.mainShopQuantity, 0) > pu.mainShopReorderLevel THEN 'Low Total Stock'
          WHEN COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel
           AND COALESCE(wms.warehouseQuantity, 0) > 0 THEN 'Replenish Main Shop'
          WHEN COALESCE(mains.mainShopQuantity, 0) <= pu.mainShopReorderLevel THEN 'Main Shop Low'
          ELSE 'Normal'
        END AS combinedStatus
      FROM product_unit pu
      JOIN product p ON p.productId = pu.productId AND p.status = 'Active'
      LEFT JOIN category c ON c.categoryId = p.categoryId
      LEFT JOIN inventory i ON i.productUnitId = pu.productUnitId
      LEFT JOIN (
        SELECT productId, productUnitId, SUM(quantity) AS totalQuantity
        FROM inventory GROUP BY productId, productUnitId
      ) agg_total ON agg_total.productId = pu.productId AND agg_total.productUnitId = pu.productUnitId
      LEFT JOIN (
        SELECT iu.productId, iu.productUnitId, SUM(iu.quantity) AS mainShopQuantity
        FROM inventory iu
        JOIN warehouse wu ON wu.warehouseId = iu.warehouseId
        WHERE wu.warehouseType = 'Main Shop'
        GROUP BY iu.productId, iu.productUnitId
      ) mains ON mains.productId = pu.productId AND mains.productUnitId = pu.productUnitId
      LEFT JOIN (
        SELECT iu.productId, iu.productUnitId, SUM(iu.quantity) AS warehouseQuantity
        FROM inventory iu
        JOIN warehouse wu ON wu.warehouseId = iu.warehouseId
        WHERE wu.warehouseType != 'Main Shop'
        GROUP BY iu.productId, iu.productUnitId
      ) wms ON wms.productId = pu.productId AND wms.productUnitId = pu.productUnitId
      ${whereClause}
      GROUP BY pu.productUnitId, p.productId, p.productName, p.categoryId, c.categoryName,
               ${hasInventoryPolicy ? "p.inventoryTrackingStatus, p.inventoryUnitId," : ""}
               pu.unitName, pu.unitType, pu.totalReorderLevel, pu.mainShopReorderLevel,
               agg_total.totalQuantity, mains.mainShopQuantity, wms.warehouseQuantity
    `;

    const productStatusFilter = stockStatus === "Low Stock"
      ? "WHERE totalStatus = 'Low Total Stock'"
      : stockStatus === "In Stock"
        ? "WHERE totalStatus = 'Total Stock OK' AND combinedStatus <> 'Reorder Not Configured'"
        : stockStatus
          ? "WHERE combinedStatus = ?"
          : "";
    const countSql = `
      SELECT COUNT(*) AS total
      FROM (
        SELECT productId
        FROM (${baseSql}) AS unit_rows
        ${productStatusFilter}
        GROUP BY productId
      ) AS counted_products`;
    const usesStatusValue = Boolean(stockStatus) && !["Low Stock", "In Stock"].includes(stockStatus);
    const countValues = usesStatusValue ? [...values, stockStatus] : values;
    const [[countResult]] = await pool.execute(countSql, countValues);
    const totalItems = Number(countResult.total);
    const totalPages = Math.ceil(totalItems / limitNum) || 1;

    const [productRows] = await pool.execute(
      `SELECT productId, MIN(productName) AS productName
       FROM (${baseSql}) AS unit_rows
       ${productStatusFilter}
       GROUP BY productId
       ORDER BY productName, productId
       LIMIT ? OFFSET ?`,
      [...countValues, limitNum, offset],
    );

    let inventory = [];
    if (productRows.length > 0) {
      const productIds = productRows.map((row) => row.productId);
      const placeholders = productIds.map(() => "?").join(", ");
      const [unitRows] = await pool.execute(
        `SELECT * FROM (${baseSql}) AS unit_rows
         WHERE productId IN (${placeholders})
         ORDER BY productName, unit`,
        [...values, ...productIds],
      );

      const productsById = new Map();
      for (const unit of unitRows) {
        let product = productsById.get(unit.productId);
        if (!product) {
          product = {
            productId: unit.productId,
            productName: unit.productName,
            categoryId: unit.categoryId,
            categoryName: unit.categoryName,
            inventoryTrackingStatus: unit.inventoryTrackingStatus,
            inventoryUnitId: unit.inventoryUnitId,
            updatedAt: unit.updatedAt,
            units: [],
          };
          productsById.set(unit.productId, product);
        }
        product.units.push(unit);
        if (unit.updatedAt && (!product.updatedAt || unit.updatedAt > product.updatedAt)) {
          product.updatedAt = unit.updatedAt;
        }
      }
      inventory = productRows
        .map((row) => productsById.get(row.productId))
        .filter(Boolean);
    }

    return res.json({
      inventory,
      pagination: { currentPage: pageNum, pageSize: limitNum, totalItems, totalPages },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getInventorySummary(req, res, next) {
  try {
    const [[policyColumn]] = await pool.execute(
      `SELECT COUNT(*) AS columnCount FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product'
          AND COLUMN_NAME IN ('inventoryTrackingStatus', 'inventoryUnitId')`,
    );
    const hasInventoryPolicy = Number(policyColumn.columnCount) === 2;
    const [[stockRecordsCount]] = await pool.execute("SELECT COUNT(*) AS total FROM inventory");
    const [[warehousesCount]] = await pool.execute("SELECT COUNT(*) AS total FROM warehouse WHERE status = 'Active'");
    const [[productCount]] = await pool.execute("SELECT COUNT(*) AS total FROM product WHERE status = 'Active'");
    const [[unitStatusCounts]] = hasInventoryPolicy
      ? await pool.execute(
        `SELECT COUNT(*) AS totalProductUnits,
              SUM(CASE WHEN stock.totalQuantity = 0 THEN 1 ELSE 0 END) AS outOfStockCount,
              SUM(CASE WHEN stock.totalQuantity > 0
                        AND pu.totalReorderLevel > 0
                        AND stock.totalQuantity <= pu.totalReorderLevel THEN 1 ELSE 0 END) AS lowStockCount,
              SUM(CASE WHEN stock.totalQuantity > 0
                        AND (pu.totalReorderLevel IS NULL OR pu.totalReorderLevel <= 0) THEN 1 ELSE 0 END) AS reorderNotConfiguredCount
       FROM product_unit pu
       JOIN product p ON p.productId = pu.productId AND p.status = 'Active'
       LEFT JOIN (SELECT productUnitId, SUM(quantity) AS totalQuantity FROM inventory GROUP BY productUnitId) stock
         ON stock.productUnitId = pu.productUnitId
       WHERE pu.status = 'Active'
         AND ((p.inventoryTrackingStatus = 'Tracked' AND p.inventoryUnitId = pu.productUnitId)
           OR (p.inventoryTrackingStatus = 'Unconfigured' AND stock.totalQuantity IS NOT NULL))`,
      )
      : await pool.execute(
        `SELECT COUNT(*) AS totalProductUnits,
                SUM(CASE WHEN stock.totalQuantity = 0 THEN 1 ELSE 0 END) AS outOfStockCount,
                SUM(CASE WHEN stock.totalQuantity > 0 AND pu.totalReorderLevel > 0
                          AND stock.totalQuantity <= pu.totalReorderLevel THEN 1 ELSE 0 END) AS lowStockCount,
                SUM(CASE WHEN stock.totalQuantity > 0
                          AND (pu.totalReorderLevel IS NULL OR pu.totalReorderLevel <= 0) THEN 1 ELSE 0 END) AS reorderNotConfiguredCount
         FROM product_unit pu
         JOIN product p ON p.productId = pu.productId AND p.status = 'Active'
         LEFT JOIN (SELECT productUnitId, SUM(quantity) AS totalQuantity FROM inventory GROUP BY productUnitId) stock
           ON stock.productUnitId = pu.productUnitId
         WHERE pu.status = 'Active' AND stock.totalQuantity IS NOT NULL`,
      );
    const [[replenishmentCount]] = await pool.execute(
      "SELECT COUNT(*) AS total FROM v_inventory_overview WHERE mainShopStatus = 'Replenish Main Shop' COLLATE utf8mb4_0900_ai_ci",
    );
    const [[lowStockItems]] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS}, i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE COALESCE(agg.totalQuantity, i.quantity) > 0
         AND COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)
       ORDER BY p.productName, w.warehouseName
       LIMIT 10`,
    );
    const [[outOfStockItems]] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS}, i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE COALESCE(agg.totalQuantity, 0) = 0
       ORDER BY p.productName, w.warehouseName
       LIMIT 10`,
    );
    const [[recentMovements]] = await pool.execute(
      `SELECT m.movementId, i.inventoryId, p.productName, w.warehouseName,
              m.quantityDelta, m.quantityAfter, pu.unitName AS unit, m.movementType, m.reason, m.createdAt,
              u.username AS createdByName
       FROM inventory_movement m
       JOIN inventory i ON i.inventoryId = m.inventoryId
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       JOIN product_unit pu ON pu.productUnitId = m.productUnitId
       LEFT JOIN user u ON u.userId = m.createdBy
       ORDER BY m.createdAt DESC
       LIMIT 10`,
    );
    return res.json({
      summary: {
        totalStockRecords: stockRecordsCount.total,
        totalActiveProducts: productCount.total,
        totalProductUnits: Number(unitStatusCounts.totalProductUnits || 0),
        lowStockCount: Number(unitStatusCounts.lowStockCount || 0),
        outOfStockCount: Number(unitStatusCounts.outOfStockCount || 0),
        reorderNotConfiguredCount: Number(unitStatusCounts.reorderNotConfiguredCount || 0),
        replenishmentNeeded: replenishmentCount.total,
        storageLocations: warehousesCount.total,
      },
      lowStockItems,
      outOfStockItems,
      recentMovements,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getInventory(req, res, next) {
  try {
    const item = await findInventory(req.params.id);
    if (!item) return res.status(404).json({ message: "Inventory record not found." });
    return res.json({ inventory: item });
  } catch (error) {
    return next(error);
  }
}

export async function createInventory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const message = validateInventory(req.body);
    if (message) return res.status(400).json({ message });
    const references = await verifyReferences(connection, req.body);
    if (typeof references === "string") return res.status(400).json({ message: references });
    const quantity = Number(req.body.quantity);
    const reorderLevel = req.body.reorderLevel === "" || req.body.reorderLevel == null ? null : Number(req.body.reorderLevel);
    const movementType = req.body.movementType || "Initial Stock";
    if (!validateMovementType(movementType)) return res.status(400).json({ message: "Invalid movement type." });

    await connection.beginTransaction();

    const policyError = await ensureInventoryUnitPolicy(connection, references.productId, references.productUnitId);
    if (policyError) { await connection.rollback(); return res.status(409).json({ message: policyError }); }

    const [result] = await connection.execute(
      `INSERT INTO inventory
        (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [references.productId, references.warehouseId, references.productUnitId, quantity, reorderLevel, req.user.userId],
    );

    await createMovement(connection, {
      inventoryId: result.insertId,
      productId: references.productId,
      warehouseId: references.warehouseId,
      productUnitId: references.productUnitId,
      quantityDelta: quantity,
      quantityAfter: quantity,
      movementType,
      reason: req.body.reason,
      createdBy: req.user.userId,
    });

    await connection.commit();
    const inventory = await findInventory(result.insertId, connection);
    return res.status(201).json({ inventory });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateInventory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const message = validateInventory(req.body);
    if (message) return res.status(400).json({ message });
    const movementType = req.body.movementType || "Correction";
    if (!validateMovementType(movementType)) return res.status(400).json({ message: "Invalid movement type." });

    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId, pu.unitName AS unit,
              i.quantity, i.reorderLevel
       FROM inventory i
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       WHERE i.inventoryId = ?
       FOR UPDATE`,
      [req.params.id],
    );
    const existing = rows[0];
    if (!existing) {
      await connection.rollback();
      return res.status(404).json({ message: "Inventory record not found." });
    }

    const references = await verifyReferences(connection, req.body);
    if (typeof references === "string") {
      await connection.rollback();
      return res.status(400).json({ message: references });
    }
    const policyError = await ensureInventoryUnitPolicy(connection, references.productId, references.productUnitId);
    if (policyError) { await connection.rollback(); return res.status(409).json({ message: policyError }); }

    const quantity = Number(req.body.quantity);
    const reorderLevel = req.body.reorderLevel === "" || req.body.reorderLevel == null ? null : Number(req.body.reorderLevel);
    const quantityDelta = quantity - Number(existing.quantity);

    await connection.execute(
      `UPDATE inventory
       SET productId = ?, warehouseId = ?, productUnitId = ?, quantity = ?, reorderLevel = ?, updatedBy = ?
       WHERE inventoryId = ?`,
      [references.productId, references.warehouseId, references.productUnitId, quantity, reorderLevel, req.user.userId, req.params.id],
    );
    if (quantityDelta !== 0) {
      await insertMovement(connection, existing, quantityDelta, movementType, req.body.reason, req.user.userId, quantity);
    }
    await connection.commit();
    const inventory = await findInventory(req.params.id, connection);
    return res.json({ inventory });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function adjustInventory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const message = validateAdjustment(req.body);
    if (message) return res.status(400).json({ message });
    const quantityDelta = Number(req.body.quantityDelta);
    const movementType = req.body.movementType || "Adjustment";

    await connection.beginTransaction();
    const result = await adjustStock(connection, {
      inventoryId: Number(req.params.id),
      quantityDelta,
      movementType,
      reason: req.body.reason,
      createdBy: req.user.userId,
    });
    await connection.commit();
    return res.json({ inventory: result, movement: { quantityDelta, quantityAfter: result.quantity, movementType } });
  } catch (error) {
    await connection.rollback();
    if (error.stockError) {
      return res.status(400).json({ message: error.message });
    }
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      return res.status(503).json({ message: "Transfer was rolled back because of database contention. Retry only after checking the current stock levels." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function listInventoryMovements(req, res, next) {
  try {
    const item = await findInventory(req.params.id);
    if (!item) return res.status(404).json({ message: "Inventory record not found." });
    const [items] = await pool.execute(
      `SELECT m.movementId, m.inventoryId, m.productId, p.productName,
              m.warehouseId, w.warehouseName, m.productUnitId, pu.unitName AS unit,
              m.quantityDelta, m.quantityAfter, m.movementType, m.reason,
              m.createdAt, u.username AS createdByName
       FROM inventory_movement m
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       JOIN product_unit pu ON pu.productUnitId = m.productUnitId
       LEFT JOIN user u ON u.userId = m.createdBy
       WHERE m.inventoryId = ?
       ORDER BY m.createdAt DESC, m.movementId DESC`,
      [req.params.id],
    );
    return res.json({ movements: items });
  } catch (error) {
    return next(error);
  }
}

export async function getProductInventory(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });
    const [[policyColumn]] = await pool.execute(
      `SELECT COUNT(*) AS columnCount FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product'
          AND COLUMN_NAME IN ('inventoryTrackingStatus', 'inventoryUnitId')`,
    );
    const hasInventoryPolicy = Number(policyColumn.columnCount) === 2;
    const policySelect = hasInventoryPolicy
      ? "p.inventoryTrackingStatus, p.inventoryUnitId"
      : "'Unconfigured' AS inventoryTrackingStatus, NULL AS inventoryUnitId";
    const policyFilter = hasInventoryPolicy
      ? `AND (p.inventoryTrackingStatus = 'Tracked' AND i.productUnitId = p.inventoryUnitId
          OR p.inventoryTrackingStatus = 'Unconfigured')`
      : "";
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, ${policySelect},
               i.warehouseId, w.warehouseName, w.location,
               i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
               ${AGG_STOCK_STATUS},
               i.updatedAt, i.updatedBy
        FROM inventory i
        JOIN product p ON p.productId = i.productId
        JOIN warehouse w ON w.warehouseId = i.warehouseId
        JOIN product_unit pu ON pu.productUnitId = i.productUnitId
        ${AGG_JOIN}
        WHERE i.productId = ?
          ${policyFilter}
        ORDER BY w.warehouseName, pu.unitName`,
      [productId],
    );
    return res.json({ inventory: items });
  } catch (error) {
    return next(error);
  }
}

export async function listInventoryMovementsByProduct(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    const productUnitId = positiveId(req.query.productUnitId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });

    let where = "WHERE m.productId = ?";
    const values = [productId];

    if (productUnitId) {
      where += " AND m.productUnitId = ?";
      values.push(productUnitId);
    }

    const [items] = await pool.execute(
      `SELECT m.movementId, m.inventoryId, m.productId, p.productName,
              m.warehouseId, w.warehouseName, m.productUnitId, pu.unitName AS unit,
              m.quantityDelta, m.quantityAfter, m.movementType, m.reason,
              m.createdAt, u.username AS createdByName
       FROM inventory_movement m
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       JOIN product_unit pu ON pu.productUnitId = m.productUnitId
       LEFT JOIN user u ON u.userId = m.createdBy
       ${where}
       ORDER BY m.createdAt DESC, m.movementId DESC`,
      values,
    );
    return res.json({ movements: items });
  } catch (error) {
    return next(error);
  }
}

export async function createStockTransfer(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const productId = positiveId(req.body.productId);
    const productUnitId = positiveId(req.body.productUnitId);
    const fromWarehouseId = positiveId(req.body.fromWarehouseId);
    const toWarehouseId = positiveId(req.body.toWarehouseId);
    const quantity = Number(req.body.quantity);

    if (!productId) return res.status(400).json({ message: "A valid product is required." });
    if (!productUnitId) return res.status(400).json({ message: "A valid product unit is required." });
    if (!fromWarehouseId) return res.status(400).json({ message: "A valid source warehouse is required." });
    if (!toWarehouseId) return res.status(400).json({ message: "A valid destination warehouse is required." });
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
      return res.status(400).json({ message: "Quantity must be a positive integer." });
    }
    if (fromWarehouseId === toWarehouseId) {
      return res.status(400).json({ message: "Source and destination warehouses must differ." });
    }

    await connection.beginTransaction();

    const [productCheck] = await connection.execute(
      "SELECT productId FROM product WHERE productId = ? AND status = 'Active'",
      [productId],
    );
    if (!productCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected product is not active." });
    }

    const [unitCheck] = await connection.execute(
      "SELECT productUnitId FROM product_unit WHERE productUnitId = ? AND productId = ? AND status = 'Active'",
      [productUnitId, productId],
    );
    if (!unitCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected unit is not active for this product." });
    }

    const [fromWhCheck] = await connection.execute(
      "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'",
      [fromWarehouseId],
    );
    if (!fromWhCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The source warehouse is not active." });
    }

    const [toWhCheck] = await connection.execute(
      "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'",
      [toWarehouseId],
    );
    if (!toWhCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The destination warehouse is not active." });
    }

    const result = await transferStock(connection, {
      productId,
      productUnitId,
      fromWarehouseId,
      toWarehouseId,
      quantity,
      reason: req.body.reason,
      createdBy: req.user.userId,
    });

    await connection.commit();

    return res.status(201).json({
      message: "Stock transferred successfully.",
      transfer: {
        productId,
        productUnitId,
        fromWarehouseId,
        toWarehouseId,
        quantity,
        from: result.from,
        to: result.to,
      },
    });
  } catch (error) {
    await connection.rollback();
    if (error.stockError) {
      return res.status(400).json({ message: error.message });
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function reconcileInventory(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const productId = positiveId(req.params.productId || req.params.id);
    const productUnitId = positiveId(req.query.productUnitId);

    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });

    await connection.beginTransaction();

    let results;
    if (productUnitId) {
      results = await getAllWarehouseReconciliation(connection, productId, productUnitId);
    } else {
      const [units] = await connection.execute(
        "SELECT productUnitId FROM product_unit WHERE productId = ? AND status = 'Active'",
        [productId],
      );
      results = [];
      for (const unit of units) {
        const unitResults = await getAllWarehouseReconciliation(connection, productId, unit.productUnitId);
        unitResults.forEach((r) => results.push({ ...r, productUnitId: unit.productUnitId }));
      }
    }

    await connection.commit();

    const discrepancies = results.filter((r) => !r.isReconciled);

    return res.json({
      reconciled: results,
      hasDiscrepancies: discrepancies.length > 0,
      discrepancies,
    });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function searchInventory(req, res, next) {
  try {
    const { q = "" } = req.query;
    if (!q.trim()) return res.json({ inventory: [] });
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS},
              i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE p.productName LIKE ? OR p.productId = ?
       ORDER BY p.productName, w.warehouseName, pu.unitName`,
      [`%${q.trim()}%`, q.trim()],
    );
    return res.json({ inventory: items });
  } catch (error) {
    return next(error);
  }
}

export async function getAvailability(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });
    const [products] = await pool.execute(
      "SELECT productId, productName FROM product WHERE productId = ? AND status = 'Active'",
      [productId],
    );
    if (!products[0]) return res.status(404).json({ message: "Product not found." });
    const [items] = await pool.execute(
      `SELECT w.warehouseId, w.warehouseName, w.location, w.warehouseType,
              pu.unitName AS unit,
              i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS}
       FROM inventory i
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE i.productId = ?
       ORDER BY w.warehouseName, pu.unitName`,
      [productId],
    );

    let totalQuantity = 0;
    const baseUnit = items.length > 0 ? items[0].unit : null;
    if (items.every((item) => item.unit === baseUnit)) {
      totalQuantity = items.reduce((sum, item) => sum + Number(item.quantity), 0);
    }

    return res.json({
      product: products[0],
      warehouses: items,
      totalAvailableQuantity: totalQuantity,
      totalUnit: items.every((item) => item.unit === baseUnit) ? baseUnit : null,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getLowStock(req, res, next) {
  try {
    const { warehouseId } = req.query;
    const conditions = [
      "COALESCE(agg.totalQuantity, i.quantity) > 0",
      "COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)",
    ];
    const values = [];
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsedWarehouseId = positiveId(warehouseId);
      if (!parsedWarehouseId) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsedWarehouseId);
    }
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS},
              i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE ${conditions.join(" AND ")}
       ORDER BY p.productName, w.warehouseName, pu.unitName`,
      values,
    );
    return res.json({ lowStock: items });
  } catch (error) {
    return next(error);
  }
}

export async function getOutOfStock(req, res, next) {
  try {
    const { warehouseId } = req.query;
    const conditions = ["COALESCE(agg.totalQuantity, 0) = 0"];
    const values = [];
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsedWarehouseId = positiveId(warehouseId);
      if (!parsedWarehouseId) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsedWarehouseId);
    }
    const [items] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS},
              i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE ${conditions.join(" AND ")}
       ORDER BY p.productName, w.warehouseName, pu.unitName`,
      values,
    );
    return res.json({ outOfStock: items });
  } catch (error) {
    return next(error);
  }
}
