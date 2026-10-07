-- 007: ProductUnit on transaction tables + integer quantities

-- Adds productUnitId to all transaction tables that currently reference units via
-- free-text columns. Also converts all quantity columns to INT so stock is tracked
-- in whole units. Idempotent: each step is guarded by an information_schema check.

USE tun_pipe_shop;

-- === step 0: round fractional quantities down before INT conversion ===
UPDATE sale_item SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE sales_return_item SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE material_issue_item SET issuedQuantity = FLOOR(issuedQuantity) WHERE issuedQuantity != FLOOR(issuedQuantity);
UPDATE material_issue_item SET returnedQuantity = FLOOR(returnedQuantity) WHERE returnedQuantity != FLOOR(returnedQuantity);
UPDATE material_issue_item SET balanceQuantity = FLOOR(balanceQuantity) WHERE balanceQuantity != FLOOR(balanceQuantity);
UPDATE goods_receipt SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE receipt_allocation SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE external_procurement SET quantity = FLOOR(quantity) WHERE quantity != FLOOR(quantity);
UPDATE delivery SET deliveredQuantity = FLOOR(deliveredQuantity) WHERE deliveredQuantity != FLOOR(deliveredQuantity);

-- === step 1: sale_item — add productUnitId, convert quantity to INT ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale_item ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE sale_item MODIFY COLUMN quantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Link existing sale_item records to productUnitId via product_unit join on unit name
UPDATE sale_item si
JOIN product_unit pu ON pu.productId = si.productId AND pu.unitName = si.unit
SET si.productUnitId = pu.productUnitId
WHERE si.productUnitId IS NULL;

SET @sql = (
  SELECT IF(IS_NULLABLE = 'YES',
    'ALTER TABLE sale_item MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK constraint
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale_item ADD CONSTRAINT fk_sale_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale_item' AND CONSTRAINT_NAME = 'fk_sale_item_product_unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 2: sales_return_item — add productUnitId, convert quantity to INT ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sales_return_item ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE sales_return_item MODIFY COLUMN quantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE sales_return_item sri
JOIN product_unit pu ON pu.productId = sri.productId AND pu.unitName = sri.unit
SET sri.productUnitId = pu.productUnitId
WHERE sri.productUnitId IS NULL;

SET @sql = (
  SELECT IF(IS_NULLABLE = 'YES',
    'ALTER TABLE sales_return_item MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sales_return_item ADD CONSTRAINT fk_sales_return_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_return_item' AND CONSTRAINT_NAME = 'fk_sales_return_item_product_unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 3: material_issue_item — add productUnitId, convert quantities to INT ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE material_issue_item ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE material_issue_item MODIFY COLUMN issuedQuantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'issuedQuantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE material_issue_item MODIFY COLUMN returnedQuantity INT NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'returnedQuantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE material_issue_item MODIFY COLUMN balanceQuantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'balanceQuantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE material_issue_item mii
JOIN product_unit pu ON pu.productId = mii.productId AND pu.unitName = mii.unit
SET mii.productUnitId = pu.productUnitId
WHERE mii.productUnitId IS NULL;

SET @sql = (
  SELECT IF(IS_NULLABLE = 'YES',
    'ALTER TABLE material_issue_item MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE material_issue_item ADD CONSTRAINT fk_material_issue_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND CONSTRAINT_NAME = 'fk_material_issue_item_product_unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 4: goods_receipt — add productUnitId, convert quantity to INT ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE goods_receipt ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE goods_receipt MODIFY COLUMN quantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE goods_receipt gr
JOIN product_unit pu ON pu.productId = gr.productId AND pu.unitName = gr.purchaseUnit
SET gr.productUnitId = pu.productUnitId
WHERE gr.productUnitId IS NULL;

SET @sql = (
  SELECT IF(IS_NULLABLE = 'YES',
    'ALTER TABLE goods_receipt MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE goods_receipt ADD CONSTRAINT fk_goods_receipt_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt' AND CONSTRAINT_NAME = 'fk_goods_receipt_product_unit'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 5: receipt_allocation — convert quantity to INT ===
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE receipt_allocation MODIFY COLUMN quantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'receipt_allocation' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 6: external_procurement — convert quantity to INT ===
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE external_procurement MODIFY COLUMN quantity INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'external_procurement' AND COLUMN_NAME = 'quantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 7: delivery — convert deliveredQuantity to INT ===
SET @sql = (
  SELECT IF(COLUMN_TYPE LIKE 'decimal%' OR COLUMN_TYPE LIKE 'float%' OR COLUMN_TYPE LIKE 'double%',
    'ALTER TABLE delivery MODIFY COLUMN deliveredQuantity INT NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery' AND COLUMN_NAME = 'deliveredQuantity'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Add CHECK constraint for non-negative delivery quantity
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE delivery ADD CONSTRAINT chk_delivery_quantity_nonnegative CHECK (deliveredQuantity >= 0)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery' AND CONSTRAINT_NAME = 'chk_delivery_quantity_nonnegative'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
