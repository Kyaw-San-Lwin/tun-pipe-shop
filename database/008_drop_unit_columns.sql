-- 008: Drop redundant unit columns

-- With productUnitId now the authoritative foreign key on every transactional
-- table, the free-text `unit` / `purchaseUnit` columns are redundant.
-- This migration drops them. Idempotent: each drop is guarded by an
-- information_schema check.

USE tun_pipe_shop;

-- === inventory.unit ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === inventory_movement.unit ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory_movement DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === sale_item.unit ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE sale_item DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === sales_return_item.unit ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE sales_return_item DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === material_issue_item.unit ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE material_issue_item DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === goods_receipt.purchaseUnit and unit (if exists) ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE goods_receipt DROP COLUMN purchaseUnit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'purchaseUnit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE goods_receipt DROP COLUMN unit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
