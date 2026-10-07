-- 100: Wholesale Customer Account, Payment Allocation, and Voucher Financial Snapshots
-- Adds payment allocation (one payment -> multiple vouchers) and voucher snapshot fields
-- for historical reproducibility of the wholesale document.
-- Idempotent: each step is guarded by an information_schema check.

USE tun_pipe_shop;

-- === step 1: sale snapshot fields ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN previousOutstanding DECIMAL(12,2) NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'previousOutstanding'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN amountDue DECIMAL(12,2) NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'amountDue'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN paymentAtVoucher DECIMAL(12,2) NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'paymentAtVoucher'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE sale ADD COLUMN balanceAfter DECIMAL(12,2) NOT NULL DEFAULT 0',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sale' AND COLUMN_NAME = 'balanceAfter'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- === step 2: payment_allocation table ===
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE TABLE payment_allocation (
      allocationId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      paymentId INT UNSIGNED NOT NULL,
      saleId INT UNSIGNED NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      allocatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      createdBy INT UNSIGNED NULL,
      CONSTRAINT fk_payment_allocation_payment FOREIGN KEY (paymentId) REFERENCES payment(paymentId) ON DELETE CASCADE,
      CONSTRAINT fk_payment_allocation_sale FOREIGN KEY (saleId) REFERENCES sale(saleId) ON DELETE CASCADE,
      CONSTRAINT fk_payment_allocation_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId),
      CONSTRAINT chk_payment_allocation_amount_positive CHECK (amount > 0)
    ) ENGINE=InnoDB',
    'SELECT 1')
  FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_allocation'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_payment_allocation_payment ON payment_allocation(paymentId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_allocation' AND INDEX_NAME = 'idx_payment_allocation_payment'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE INDEX idx_payment_allocation_sale ON payment_allocation(saleId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_allocation' AND INDEX_NAME = 'idx_payment_allocation_sale'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'CREATE UNIQUE INDEX uq_payment_allocation_payment_sale ON payment_allocation(paymentId, saleId)',
    'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_allocation' AND INDEX_NAME = 'uq_payment_allocation_payment_sale'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
