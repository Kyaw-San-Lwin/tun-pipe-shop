-- Forward-only: this migration preserves legacy records, adds an append-only
-- material issue ledger and payment allocations, and changes balance to money.
-- DDL is made re-runnable because MySQL commits ALTER/CREATE statements implicitly.

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'forecast' AND COLUMN_NAME = 'productUnitId'),
  'SELECT 1', 'ALTER TABLE forecast ADD COLUMN productUnitId INT UNSIGNED NULL AFTER productId'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_forecast_product_unit'),
  'SELECT 1', 'ALTER TABLE forecast ADD CONSTRAINT fk_forecast_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'forecast' AND INDEX_NAME = 'idx_forecast_product_unit_period'),
  'SELECT 1', 'ALTER TABLE forecast ADD KEY idx_forecast_product_unit_period (productId, productUnitId, forecastPeriod)'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue' AND COLUMN_NAME = 'outstandingQuantity'),
  'SELECT 1', 'ALTER TABLE material_issue ADD COLUMN outstandingQuantity DECIMAL(13,3) NOT NULL DEFAULT 0 AFTER balance'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'warehouseId'),
  'SELECT 1', 'ALTER TABLE material_issue_item ADD COLUMN warehouseId INT UNSIGNED NULL AFTER productUnitId'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_material_issue_item_warehouse'),
  'SELECT 1', 'ALTER TABLE material_issue_item ADD CONSTRAINT fk_material_issue_item_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId)'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

CREATE TABLE IF NOT EXISTS material_issue_transaction (
  transactionId BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  itemId INT UNSIGNED NOT NULL,
  warehouseId INT UNSIGNED NOT NULL,
  transactionType ENUM('Issue', 'Collection', 'Return') NOT NULL,
  quantity DECIMAL(13,3) NOT NULL,
  unitPrice DECIMAL(12,2) NOT NULL,
  sourceTransactionId BIGINT UNSIGNED NULL,
  createdBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mit_item FOREIGN KEY (itemId) REFERENCES material_issue_item(itemId),
  CONSTRAINT fk_mit_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_mit_source FOREIGN KEY (sourceTransactionId) REFERENCES material_issue_transaction(transactionId),
  CONSTRAINT fk_mit_user FOREIGN KEY (createdBy) REFERENCES `user`(userId),
  CONSTRAINT chk_mit_quantity_positive CHECK (quantity > 0),
  KEY idx_mit_item_type (itemId, transactionType, transactionId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS material_issue_payment_allocation (
  allocationId BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  issueId INT UNSIGNED NOT NULL,
  paymentId INT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  createdBy INT UNSIGNED NULL,
  allocatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mipa_issue FOREIGN KEY (issueId) REFERENCES material_issue(issueId),
  CONSTRAINT fk_mipa_payment FOREIGN KEY (paymentId) REFERENCES payment(paymentId),
  CONSTRAINT fk_mipa_user FOREIGN KEY (createdBy) REFERENCES `user`(userId),
  CONSTRAINT chk_mipa_amount_positive CHECK (amount > 0),
  UNIQUE KEY uq_mipa_payment_issue (paymentId, issueId),
  KEY idx_mipa_issue (issueId)
) ENGINE=InnoDB;

-- Existing issue-line unit prices are the available historical price snapshots.
UPDATE material_issue AS mi
LEFT JOIN (
  SELECT issueId,
         COALESCE(SUM(balanceQuantity), 0) AS outstandingQuantity,
         COALESCE(SUM(balanceQuantity * unitPrice), 0) AS outstandingAmount
  FROM material_issue_item
  GROUP BY issueId
) AS aggregates ON aggregates.issueId = mi.issueId
SET mi.outstandingQuantity = COALESCE(aggregates.outstandingQuantity, 0),
    mi.balance = COALESCE(aggregates.outstandingAmount, 0);
