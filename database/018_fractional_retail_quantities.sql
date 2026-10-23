-- Enables up to three decimal places for retail sale quantities and stock balances.
-- Existing whole-number values are preserved exactly by the DECIMAL widening.
-- Apply to the intended database after reviewing it; this migration does not select a database.

SET @sql = (
  SELECT IF(COLUMN_TYPE NOT LIKE 'decimal(13,3)%',
    'ALTER TABLE inventory MODIFY COLUMN quantity DECIMAL(13,3) UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE NOT LIKE 'decimal(13,3)%',
    'ALTER TABLE inventory_movement MODIFY COLUMN quantityDelta DECIMAL(13,3) NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND COLUMN_NAME = 'quantityDelta'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE NOT LIKE 'decimal(13,3)%',
    'ALTER TABLE inventory_movement MODIFY COLUMN quantityAfter DECIMAL(13,3) UNSIGNED NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND COLUMN_NAME = 'quantityAfter'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE NOT LIKE 'decimal(13,3)%',
    'ALTER TABLE sale_item MODIFY COLUMN quantity DECIMAL(13,3) NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE NOT LIKE 'decimal(13,3)%',
    'ALTER TABLE sales_return_item MODIFY COLUMN quantity DECIMAL(13,3) NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
