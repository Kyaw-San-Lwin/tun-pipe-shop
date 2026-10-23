-- Rollback for 017_retail_sale_customer_snapshots.sql.
-- WARNING: dropping these columns permanently removes saved retail contact snapshots.
-- Export or otherwise preserve those values before running this rollback.

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE sale DROP COLUMN customerAddressSnapshot',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerAddressSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE sale DROP COLUMN customerPhoneSnapshot',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerPhoneSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE sale DROP COLUMN customerNameSnapshot',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerNameSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
