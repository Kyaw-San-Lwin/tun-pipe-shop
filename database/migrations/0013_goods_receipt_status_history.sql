-- Preserve every cargo transit and physical receiving status transition.
CREATE TABLE goods_receipt_status_history (
  statusHistoryId BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  batchId INT UNSIGNED NOT NULL,
  fromStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
  toStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
  changedBy INT UNSIGNED NOT NULL,
  changedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  transportationDate DATETIME NULL,
  shopArrivalDate DATETIME NULL,
  receivedQuantities JSON NULL,
  CONSTRAINT fk_goods_receipt_status_history_batch FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId) ON DELETE CASCADE,
  CONSTRAINT fk_goods_receipt_status_history_user FOREIGN KEY (changedBy) REFERENCES `user`(userId),
  KEY idx_goods_receipt_status_history_batch_date (batchId, changedAt, statusHistoryId)
) ENGINE=InnoDB;
