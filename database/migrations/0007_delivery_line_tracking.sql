ALTER TABLE delivery
  MODIFY COLUMN deliveredQuantity DECIMAL(13,3) UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN carrier VARCHAR(255) NULL,
  ADD COLUMN trackingNumber VARCHAR(255) NULL,
  ADD UNIQUE KEY uq_delivery_id_sale (deliveryId, saleId);

ALTER TABLE sale_item
  ADD UNIQUE KEY uq_sale_item_line_identity (saleItemId, saleId, productId, productUnitId);

CREATE TABLE delivery_item (
  deliveryItemId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  deliveryId INT UNSIGNED NOT NULL,
  saleId INT UNSIGNED NOT NULL,
  saleItemId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  orderedQuantity DECIMAL(13,3) UNSIGNED NOT NULL,
  quantity DECIMAL(13,3) UNSIGNED NOT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_delivery_item_delivery FOREIGN KEY (deliveryId, saleId) REFERENCES delivery(deliveryId, saleId) ON DELETE CASCADE,
  CONSTRAINT fk_delivery_item_sale_line FOREIGN KEY (saleItemId, saleId, productId, productUnitId) REFERENCES sale_item(saleItemId, saleId, productId, productUnitId) ON DELETE CASCADE,
  CONSTRAINT fk_delivery_item_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_delivery_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT uq_delivery_item_line UNIQUE (deliveryId, saleItemId),
  CONSTRAINT chk_delivery_item_ordered_quantity CHECK (orderedQuantity > 0),
  CONSTRAINT chk_delivery_item_quantity CHECK (quantity > 0),
  KEY idx_delivery_item_sale_line (saleId, saleItemId, deliveryId)
) ENGINE=InnoDB;

CREATE TABLE delivery_idempotency (
  userId INT UNSIGNED NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  saleId INT UNSIGNED NOT NULL,
  deliveryId INT UNSIGNED NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userId, idempotencyKey),
  KEY idx_delivery_idempotency_delivery (deliveryId),
  CONSTRAINT fk_delivery_idempotency_user FOREIGN KEY (userId) REFERENCES `user`(userId) ON DELETE CASCADE,
  CONSTRAINT fk_delivery_idempotency_sale FOREIGN KEY (saleId) REFERENCES sale(saleId),
  CONSTRAINT fk_delivery_idempotency_delivery FOREIGN KEY (deliveryId) REFERENCES delivery(deliveryId)
) ENGINE=InnoDB;
