-- 014: Index for sale-cancellation movement lookup
-- cancelSale queries inventory_movement by (movementType, reason) to find
-- movements to reverse. Without an index this scans the full table on every
-- cancellation. Idempotent: guarded by an information_schema check.

USE tun_pipe_shop;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_inventory_movement_sale_reason ON inventory_movement(movementType, reason)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()()
    AND TABLE_NAME = 'inventory_movement'
    AND INDEX_NAME = 'idx_inventory_movement_sale_reason'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
