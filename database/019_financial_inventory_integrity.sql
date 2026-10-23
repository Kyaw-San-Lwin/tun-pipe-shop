-- Additive migration for receipt allocations and retry-safe account payments.
-- Apply only after confirming the target application database and backing it up.
-- Precondition: supplier and goods_receipt must already exist with the columns
-- used by the current goods-receipt controller. The tracked canonical setup
-- does not create those operational tables, so verify the target schema first.

CREATE TABLE IF NOT EXISTS receipt_allocation (
  allocationId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  receiptId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  destinationType VARCHAR(20) NOT NULL,
  warehouseId INT UNSIGNED NULL,
  customerId INT UNSIGNED NULL,
  quantity INT UNSIGNED NOT NULL,
  allocatedDate DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  allocatedBy INT UNSIGNED NULL,
  requestKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  CONSTRAINT fk_receipt_allocation_receipt FOREIGN KEY (receiptId) REFERENCES goods_receipt(receiptId),
  CONSTRAINT fk_receipt_allocation_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_receipt_allocation_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_receipt_allocation_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT fk_receipt_allocation_user FOREIGN KEY (allocatedBy) REFERENCES `user`(userId),
  CONSTRAINT chk_receipt_allocation_quantity_positive CHECK (quantity > 0),
  UNIQUE KEY uq_receipt_allocation_request (receiptId, requestKey),
  KEY idx_receipt_allocation_receipt (receiptId)
) ENGINE=InnoDB;

-- Existing installations may already have the receipt allocation table. Add
-- the retry columns and unique request index without replacing existing data.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE receipt_allocation ADD COLUMN requestKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'receipt_allocation' AND COLUMN_NAME = 'requestKey'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE receipt_allocation ADD COLUMN requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'receipt_allocation' AND COLUMN_NAME = 'requestHash'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE UNIQUE INDEX uq_receipt_allocation_request ON receipt_allocation(receiptId, requestKey)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'receipt_allocation' AND INDEX_NAME = 'uq_receipt_allocation_request'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS payment_idempotency (
  paymentRequestId BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  userId INT UNSIGNED NOT NULL,
  requestScope VARCHAR(100) NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_idempotency_user FOREIGN KEY (userId) REFERENCES `user`(userId),
  UNIQUE KEY uq_payment_idempotency_user_scope_key (userId, requestScope, idempotencyKey)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales_return_idempotency (
  returnRequestId BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  userId INT UNSIGNED NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sales_return_idempotency_user FOREIGN KEY (userId) REFERENCES `user`(userId),
  UNIQUE KEY uq_sales_return_idempotency_user_key (userId, idempotencyKey)
) ENGINE=InnoDB;
