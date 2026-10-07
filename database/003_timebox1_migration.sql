USE tun_pipe_shop;

UPDATE inventory SET quantity = 0 WHERE quantity < 0;
UPDATE inventory SET reorderLevel = 0 WHERE reorderLevel IS NULL OR reorderLevel < 0;
UPDATE inventory i
JOIN product_unit pu ON pu.productId = i.productId AND pu.unitName = i.unit
SET pu.status = 'Active';

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND COLUMN_NAME = 'createdAt'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND COLUMN_NAME = 'updatedAt'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD COLUMN productUnitId INT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'productUnitId'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

UPDATE inventory i
JOIN product_unit pu ON pu.productId = i.productId AND pu.unitName = i.unit
SET i.productUnitId = pu.productUnitId
WHERE i.productUnitId IS NULL;

UPDATE inventory i
JOIN (
  SELECT productId, unitName, MIN(productUnitId) AS keepProductUnitId
  FROM product_unit
  GROUP BY productId, unitName
  HAVING COUNT(*) > 1
) duplicates
JOIN product_unit duplicateUnit
  ON duplicateUnit.productId = duplicates.productId
  AND duplicateUnit.unitName = duplicates.unitName
  AND duplicateUnit.productUnitId <> duplicates.keepProductUnitId
SET i.productUnitId = duplicates.keepProductUnitId
WHERE i.productUnitId = duplicateUnit.productUnitId;

DELETE pu
FROM product_unit pu
JOIN (
  SELECT productId, unitName, MIN(productUnitId) AS keepProductUnitId
  FROM product_unit
  GROUP BY productId, unitName
  HAVING COUNT(*) > 1
) duplicates
  ON duplicates.productId = pu.productId
  AND duplicates.unitName = pu.unitName
WHERE pu.productUnitId <> duplicates.keepProductUnitId;

INSERT INTO product_unit
  (productId, unitName, unitType, conversionType, conversionFactor, isPurchaseUnit, isSalesUnit, status)
SELECT DISTINCT
  i.productId,
  i.unit,
  'Legacy',
  'Variable',
  NULL,
  0,
  1,
  'Active'
FROM inventory i
LEFT JOIN product_unit pu
  ON pu.productId = i.productId AND pu.unitName = i.unit
WHERE pu.productUnitId IS NULL;

UPDATE inventory i
JOIN product_unit pu ON pu.productId = i.productId AND pu.unitName = i.unit
SET i.productUnitId = pu.productUnitId
WHERE i.productUnitId IS NULL;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory MODIFY COLUMN productUnitId INT NOT NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'productUnitId' AND IS_NULLABLE = 'YES'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
     'ALTER TABLE inventory MODIFY COLUMN reorderLevel INT UNSIGNED NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'reorderLevel' AND IS_NULLABLE = 'YES'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE product_unit ADD CONSTRAINT uq_product_unit_name UNIQUE (productId, unitName)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_unit' AND CONSTRAINT_NAME = 'uq_product_unit_name'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP FOREIGN KEY fk_inventory_product',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'fk_inventory_product'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP INDEX uq_inventory_product_warehouse_unit',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory'
    AND INDEX_NAME = 'uq_inventory_product_warehouse_unit' AND COLUMN_NAME = 'unit'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT fk_inventory_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'fk_inventory_product_unit'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT uq_inventory_product_warehouse_unit UNIQUE (productId, warehouseId, productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'uq_inventory_product_warehouse_unit'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT fk_inventory_product FOREIGN KEY (productId) REFERENCES product(productId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'fk_inventory_product'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) > 0,
    'ALTER TABLE inventory DROP INDEX idx_inventory_warehouse_status',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND INDEX_NAME = 'idx_inventory_warehouse_status'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

-- stockStatus is now computed in SQL queries (aggregate across warehouses), not stored as a column.
-- Drop the generated column if it still exists from a pre-migration schema.

SET @sql = (
  SELECT IF(COUNT(*) = 1 AND MAX(EXTRA) LIKE '%GENERATED%',
    'ALTER TABLE inventory DROP COLUMN stockStatus',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'stockStatus'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT chk_inventory_quantity_nonnegative CHECK (quantity >= 0)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'chk_inventory_quantity_nonnegative'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory ADD CONSTRAINT chk_inventory_reorder_level_nonnegative CHECK (reorderLevel >= 0)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND CONSTRAINT_NAME = 'chk_inventory_reorder_level_nonnegative'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

CREATE TABLE IF NOT EXISTS inventory_movement (
  movementId INT AUTO_INCREMENT PRIMARY KEY,
  inventoryId INT NOT NULL,
  productId INT NOT NULL,
  warehouseId INT NOT NULL,
  productUnitId INT NOT NULL,
   quantityDelta INT NOT NULL,
   quantityAfter INT UNSIGNED NOT NULL,
  unit VARCHAR(50) NOT NULL,
  movementType ENUM('Initial Stock', 'Purchase', 'Sale', 'Adjustment', 'Transfer In', 'Transfer Out', 'Return', 'Correction') NOT NULL,
  reason VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  createdBy INT NULL,
  CONSTRAINT fk_inventory_movement_inventory
    FOREIGN KEY (inventoryId) REFERENCES inventory(inventoryId),
  CONSTRAINT fk_inventory_movement_product
    FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_inventory_movement_warehouse
    FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_inventory_movement_product_unit
    FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_inventory_movement_created_by
    FOREIGN KEY (createdBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory_movement ADD CONSTRAINT fk_inventory_movement_inventory FOREIGN KEY (inventoryId) REFERENCES inventory(inventoryId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND CONSTRAINT_NAME = 'fk_inventory_movement_inventory'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory_movement ADD CONSTRAINT fk_inventory_movement_product FOREIGN KEY (productId) REFERENCES product(productId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND CONSTRAINT_NAME = 'fk_inventory_movement_product'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory_movement ADD CONSTRAINT fk_inventory_movement_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND CONSTRAINT_NAME = 'fk_inventory_movement_warehouse'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory_movement ADD CONSTRAINT fk_inventory_movement_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND CONSTRAINT_NAME = 'fk_inventory_movement_product_unit'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE inventory_movement ADD CONSTRAINT fk_inventory_movement_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId)',
    'SELECT 1')
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND CONSTRAINT_NAME = 'fk_inventory_movement_created_by'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

-- stockStatus is now computed dynamically in queries, no stored index needed.
-- (Previously: idx_inventory_warehouse_status on (warehouseId, stockStatus))

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_inventory_product ON inventory(productId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND INDEX_NAME = 'idx_inventory_product'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_inventory_movement_inventory_created ON inventory_movement(inventoryId, createdAt)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND INDEX_NAME = 'idx_inventory_movement_inventory_created'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_inventory_movement_product_created ON inventory_movement(productId, createdAt)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_movement' AND INDEX_NAME = 'idx_inventory_movement_product_created'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
