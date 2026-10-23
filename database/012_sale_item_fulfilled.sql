-- Add fulfilledQuantity to sale_item for partial fulfilment tracking
USE tun_pipe_shop;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale_item ADD COLUMN fulfilledQuantity INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'fulfilledQuantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Backfill existing completed sales
UPDATE sale_item si
JOIN sale s ON s.saleId = si.saleId
SET si.fulfilledQuantity = si.quantity
WHERE s.status = 'Completed' AND s.saleType = 'Wholesale';