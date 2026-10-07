-- 009: ProductUnit Pricing Refactor

-- Replaces pricing_rule.salesUnit (free-text VARCHAR(50)) with pricing_rule.productUnitId
-- (FK → product_unit.productUnitId), making ProductUnit the single authoritative source of
-- unit identity across the entire application — pricing, inventory, and sales.
-- Idempotent: each step is guarded by an information_schema check.

USE tun_pipe_shop;

-- === step 1: Add productUnitId column to pricing_rule ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE pricing_rule ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 2: Data migration — resolve salesUnit → productUnitId via join ===
UPDATE pricing_rule pr
JOIN product_unit pu
  ON pu.productId = pr.productId
  AND pu.unitName = pr.salesUnit
  AND pu.status = 'Active'
SET pr.productUnitId = pu.productUnitId
WHERE pr.productUnitId IS NULL;

-- === step 3: Make productUnitId NOT NULL ===
SET @sql = (
  SELECT IF(IS_NULLABLE = 'YES',
    'ALTER TABLE pricing_rule MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 4: Add FK constraint to product_unit ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE pricing_rule ADD CONSTRAINT fk_pricing_rule_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND CONSTRAINT_NAME = 'fk_pricing_rule_product_unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 5: Drop FK fk_pricing_rule_product (uses the unique index as supporting index) ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE pricing_rule DROP FOREIGN KEY fk_pricing_rule_product',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND CONSTRAINT_NAME = 'fk_pricing_rule_product'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 6: Drop the old unique index on (productId, salesUnit, customerId) ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE pricing_rule DROP INDEX uq_pricing_rule_product_unit_customer',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND INDEX_NAME = 'uq_pricing_rule_product_unit_customer'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 7: Create new unique index on (productId, productUnitId, customerId) ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE UNIQUE INDEX uq_pricing_rule_product_unit_customer ON pricing_rule(productId, productUnitId, customerId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND INDEX_NAME = 'uq_pricing_rule_product_unit_customer'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 8: Re-add FK to product ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE pricing_rule ADD CONSTRAINT fk_pricing_rule_product FOREIGN KEY (productId) REFERENCES product(productId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND CONSTRAINT_NAME = 'fk_pricing_rule_product'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 9: Drop the redundant salesUnit column ===
SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE pricing_rule DROP COLUMN salesUnit',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pricing_rule' AND COLUMN_NAME = 'salesUnit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
