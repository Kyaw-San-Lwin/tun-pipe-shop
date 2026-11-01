-- Add a shared header for multi-line goods receiving while preserving the
-- existing goods_receipt rows as individually allocatable receipt lines.
CREATE TABLE goods_receipt_batch (
  batchId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  supplierId INT UNSIGNED NOT NULL,
  receivedDate DATETIME NOT NULL,
  notes VARCHAR(500) NULL,
  receivedBy INT UNSIGNED NOT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_goods_receipt_batch_supplier FOREIGN KEY (supplierId) REFERENCES supplier(supplierId),
  CONSTRAINT fk_goods_receipt_batch_received_by FOREIGN KEY (receivedBy) REFERENCES `user`(userId),
  KEY idx_goods_receipt_batch_supplier_date (supplierId, receivedDate)
) ENGINE=InnoDB;

ALTER TABLE goods_receipt
  ADD COLUMN batchId INT UNSIGNED NULL AFTER receiptId,
  ADD KEY idx_goods_receipt_batch (batchId),
  ADD CONSTRAINT fk_goods_receipt_batch FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId);
