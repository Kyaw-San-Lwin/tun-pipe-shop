CREATE TABLE goods_receipt_idempotency (
  userId INT UNSIGNED NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receiptId INT UNSIGNED NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userId, idempotencyKey),
  KEY idx_goods_receipt_idempotency_receipt (receiptId),
  CONSTRAINT fk_goods_receipt_idempotency_user FOREIGN KEY (userId) REFERENCES `user`(userId) ON DELETE CASCADE,
  CONSTRAINT fk_goods_receipt_idempotency_receipt FOREIGN KEY (receiptId) REFERENCES goods_receipt(receiptId)
) ENGINE=InnoDB;
