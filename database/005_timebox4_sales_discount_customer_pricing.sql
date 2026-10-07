-- Timebox 4: Sales discount + customer-specific pricing
-- Adds a sale-level discount (so prices need not be altered to record a reduction)
-- and an optional customer-specific pricing rule on pricing_rule.
-- Idempotent: each change is guarded by an information_schema check.

USE tun_pipe_shop;

-- 1) sale.discount : amount subtracted from the itemised total (MMK)
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN discount DECIMAL(12,2) NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'discount'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

ALTER TABLE sale MODIFY COLUMN discount DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE sale ADD CONSTRAINT chk_sale_discount_nonnegative CHECK (discount >= 0);

-- 2) pricing_rule.customerId : NULL = general rule, non-NULL = customer-specific
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE pricing_rule ADD COLUMN customerId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND COLUMN_NAME = 'customerId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3) FK to customer (only when the column exists and the FK does not yet)
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE pricing_rule ADD CONSTRAINT fk_pricing_rule_customer FOREIGN KEY (customerId) REFERENCES customer(customerId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule'
    AND CONSTRAINT_NAME = 'fk_pricing_rule_customer'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4) Unique (productId, salesUnit, customerId) so a customer has at most one rule
--    per product+unit. NULLs are distinct in MySQL UNIQUE indexes, so multiple
--    general (customerId IS NULL) rules remain allowed (existing behaviour).
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE UNIQUE INDEX uq_pricing_rule_product_unit_customer ON pricing_rule(productId, salesUnit, customerId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule'
    AND INDEX_NAME = 'uq_pricing_rule_product_unit_customer'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5) Index to accelerate customer-specific price lookups
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_pricing_rule_customer ON pricing_rule(customerId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule'
    AND INDEX_NAME = 'idx_pricing_rule_customer'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
