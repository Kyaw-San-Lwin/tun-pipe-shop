-- Checkout replay records are committed in the same transaction as each sale,
-- its payments, and its inventory movements. Run with the intended database
-- selected; this script does not issue USE against a database implicitly.
CREATE TABLE IF NOT EXISTS checkout_idempotency (
  userId INT NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userId, idempotencyKey),
  CONSTRAINT fk_checkout_idempotency_user
    FOREIGN KEY (userId) REFERENCES `user`(userId) ON DELETE CASCADE
) ENGINE=InnoDB;
