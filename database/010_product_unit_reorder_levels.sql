-- 010: Add two-level reorder levels to product_unit
-- Adds totalReorderLevel and mainShopReorderLevel to product_unit table.
-- These are product-level thresholds (not per-warehouse quantities).
-- totalReorderLevel: threshold for total stock across all warehouses
-- mainShopReorderLevel: threshold for main shop stock specifically
-- Idempotent: each step is guarded by an information_schema check.

USE tun_pipe_shop;

-- === step 1: Add totalReorderLevel to product_unit ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD COLUMN totalReorderLevel INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND COLUMN_NAME = 'totalReorderLevel'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 2: Add mainShopReorderLevel to product_unit ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD COLUMN mainShopReorderLevel INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND COLUMN_NAME = 'mainShopReorderLevel'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 3: Populate totalReorderLevel and mainShopReorderLevel from existing inventory.reorderLevel ===
-- Use the MAX of reorderLevel across all inventory rows for this product+unit
UPDATE product_unit pu
JOIN (
  SELECT productUnitId, MAX(reorderLevel) AS maxReorder
  FROM inventory
  GROUP BY productUnitId
) i ON i.productUnitId = pu.productUnitId
SET pu.totalReorderLevel = maxReorder
WHERE pu.totalReorderLevel = 0;

-- Set mainShopReorderLevel to the same initial value (owner can adjust later)
UPDATE product_unit pu
JOIN (
  SELECT productUnitId, MAX(reorderLevel) AS maxReorder
  FROM inventory
  GROUP BY productUnitId
) i ON i.productUnitId = pu.productUnitId
SET pu.mainShopReorderLevel = maxReorder
WHERE pu.mainShopReorderLevel = 0;

-- === step 4: Add CHECK constraints ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD CONSTRAINT chk_pu_total_reorder_nonnegative CHECK (totalReorderLevel >= 0)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND CONSTRAINT_NAME = 'chk_pu_total_reorder_nonnegative'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD CONSTRAINT chk_pu_mainshop_reorder_nonnegative CHECK (mainShopReorderLevel >= 0)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND CONSTRAINT_NAME = 'chk_pu_mainshop_reorder_nonnegative'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 5: Add helper view for inventory overview (one row per product+unit) ===
-- Drop existing view if it exists, then recreate
DROP VIEW IF EXISTS v_inventory_overview;

CREATE VIEW v_inventory_overview AS
SELECT
  pu.productUnitId,
  p.productId,
  p.productName,
  p.categoryId,
  c.categoryName,
  pu.unitName AS unit,
  pu.unitType,
  -- Total stock across all warehouses
  COALESCE(SUM(
    CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END
  ), 0) AS mainShopStock,
  COALESCE(SUM(
    CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END
  ), 0) AS warehouseStock,
  COALESCE(SUM(i.quantity), 0) AS totalStock,
  -- Reorder levels from product_unit
  pu.totalReorderLevel,
  pu.mainShopReorderLevel,
  -- Latest update timestamp
  MAX(i.updatedAt) AS updatedAt,
  -- Stock status computed via CASE
  CASE
    WHEN COALESCE(SUM(i.quantity), 0) = 0 THEN 'Out of Stock'
    WHEN COALESCE(SUM(i.quantity), 0) <= pu.totalReorderLevel THEN 'Low Total Stock'
    ELSE 'Total Stock OK'
  END AS totalStatus,
  CASE
    WHEN COALESCE(SUM(
      CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END
    ), 0) = 0 THEN 'Main Shop Out'
    WHEN COALESCE(SUM(
      CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END
    ), 0) <= pu.mainShopReorderLevel
     AND COALESCE(SUM(
       CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END
     ), 0) > 0 THEN 'Replenish Main Shop'
    WHEN COALESCE(SUM(
      CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END
    ), 0) <= pu.mainShopReorderLevel
     AND COALESCE(SUM(
       CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END
     ), 0) = 0 THEN 'Main Shop Low No Warehouse Stock'
    ELSE 'Main Shop OK'
  END AS mainShopStatus
FROM product_unit pu
JOIN product p ON p.productId = pu.productId AND p.status = 'Active'
LEFT JOIN category c ON c.categoryId = p.categoryId
LEFT JOIN inventory i ON i.productUnitId = pu.productUnitId
LEFT JOIN warehouse w ON w.warehouseId = i.warehouseId
WHERE pu.status = 'Active'
GROUP BY pu.productUnitId, p.productId, p.productName, p.categoryId, c.categoryName,
         pu.unitName, pu.unitType, pu.totalReorderLevel, pu.mainShopReorderLevel
