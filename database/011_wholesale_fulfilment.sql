-- Timebox 5: Wholesale order fulfilment separation
-- Adds fulfilmentStatus to sale so order status, payment status, and delivery status
-- can be tracked independently. Stock is no longer deducted at sale creation time;
-- it is deducted when fulfilment is committed.
-- Idempotent: each change is guarded by an information_schema check.

USE tun_pipe_shop;

-- 1) sale.fulfilmentStatus: Pending / PartiallyFulfilled / Fulfilled
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN fulfilmentStatus ENUM(''Pending'', ''PartiallyFulfilled'', ''Fulfilled'') NOT NULL DEFAULT ''Pending''',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'fulfilmentStatus'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2) sale.fulfilledAt: when fulfilment was completed
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN fulfilledAt DATETIME NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'fulfilledAt'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3) sale.fulfilledBy: user who fulfilled the order
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN fulfilledBy INT UNSIGNED NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'fulfilledBy'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4) FK for fulfilledBy
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD CONSTRAINT fk_sale_fulfilled_by FOREIGN KEY (fulfilledBy) REFERENCES `user`(userId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND CONSTRAINT_NAME = 'fk_sale_fulfilled_by'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5) Index for filtering by fulfilment status
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_sale_fulfilment_status ON sale(fulfilmentStatus)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND INDEX_NAME = 'idx_sale_fulfilment_status'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 6) Backfill existing completed sales as Fulfilled (they were created with stock deducted)
UPDATE sale SET fulfilmentStatus = 'Fulfilled', fulfilledAt = saleDate WHERE status = 'Completed' AND saleType = 'Wholesale';