-- 015: Remove creditLimit column from customer
-- Tun Pipe Shop no longer uses credit limits; wholesale sales are
-- created on credit and tracked via the customer-account balance.
-- Idempotent: only drops the column when it still exists.

USE tun_pipe_shop;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE customer DROP COLUMN creditLimit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'customer'
    AND COLUMN_NAME = 'creditLimit'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
