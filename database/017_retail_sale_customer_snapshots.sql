-- Adds optional contact snapshots to each sale without creating customer records.
-- Run against the intended database after reviewing it. No existing data is changed.
-- The columns are nullable so historical and walk-in sales remain valid.

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN customerNameSnapshot VARCHAR(200) NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerNameSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN customerPhoneSnapshot VARCHAR(30) NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerPhoneSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN customerAddressSnapshot VARCHAR(500) NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'customerAddressSnapshot'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
