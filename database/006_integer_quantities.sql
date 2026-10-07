-- 006: Integer quantities + aggregate stock status

-- All quantity columns (inventory.quantity, inventory.reorderLevel,
-- inventory_movement.quantityDelta, inventory_movement.quantityAfter) are
-- converted from DECIMAL to INT so that stock is tracked in whole units.
-- Idempotent: each change is guarded by an information_schema check.

-- Also drops the generated stockStatus column from inventory; stock status
-- is now computed dynamically in SQL queries based on total quantity across
-- all warehouses for the same product+unit.

USE tun_pipe_shop;

-- 0) inventory.stockStatus : drop generated column (replaced by dynamic computation)
--    Must drop the FK that depends on idx_inventory_warehouse_status first.
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP FOREIGN KEY fk_inventory_warehouse',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'fk_inventory_warehouse'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 0b) Drop the old index that referenced the stockStatus column (or warehouseId)
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP INDEX idx_inventory_warehouse_status',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND INDEX_NAME = 'idx_inventory_warehouse_status'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 0c) Drop the generated stockStatus column itself
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP COLUMN stockStatus',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'stockStatus'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 0d) Round fractional quantities down before INT conversion (FLOOR avoids inflating stock)
UPDATE inventory SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE inventory SET reorderLevel = FLOOR(reorderLevel) WHERE reorderLevel != FLOOR(reorderLevel);
UPDATE inventory_movement SET quantityDelta = FLOOR(quantityDelta) WHERE quantityDelta != FLOOR(quantityDelta);
UPDATE inventory_movement SET quantityAfter = FLOOR(quantityAfter) WHERE quantityAfter != FLOOR(quantityAfter);

-- 1) inventory.quantity : DECIMAL -> INT UNSIGNED
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE inventory MODIFY COLUMN quantity INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2) inventory.reorderLevel : DECIMAL -> INT UNSIGNED
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE inventory MODIFY COLUMN reorderLevel INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'reorderLevel'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3) inventory_movement.quantityDelta : DECIMAL -> INT
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE inventory_movement MODIFY COLUMN quantityDelta INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND COLUMN_NAME = 'quantityDelta'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4) inventory_movement.quantityAfter : DECIMAL -> INT UNSIGNED
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE inventory_movement MODIFY COLUMN quantityAfter INT UNSIGNED NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND COLUMN_NAME = 'quantityAfter'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5) Re-add the warehouse FK (MySQL auto-creates the supporting index)
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT fk_inventory_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'fk_inventory_warehouse'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
