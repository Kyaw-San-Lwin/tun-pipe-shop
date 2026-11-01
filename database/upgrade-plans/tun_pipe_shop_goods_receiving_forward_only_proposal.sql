-- REVIEW ONLY — NOT APPROVED FOR EXECUTION.
-- Schema-specific proposal based on a READ ONLY inventory of tun_pipe_shop on 2026-10-31.
-- Never run this file as-is. First capture and restore-test a backup, compare the live
-- schema again, review every preflight assertion, and validate on an isolated clone.
-- This is forward-only. MySQL DDL auto-commits; there is no safe automatic rollback.
-- It intentionally does not create schema_migrations or alter inventory/receipt data.
-- Existing goods_receipt rows are left with batchId NULL and remain legacy single-line
-- receipts. New cargo receipts use the new batch table. No historical transitions are
-- fabricated in goods_receipt_status_history.

-- Observed parent identities in tun_pipe_shop are signed INT (not INT UNSIGNED).
-- New batchId remains INT UNSIGNED, matching the canonical migration relationship
-- from goods_receipt.batchId and the status-history batchId. Foreign-key columns that
-- reference existing signed user/supplier/receipt IDs are signed INT below.

-- PRE-FLIGHT, run manually and stop unless every assertion is reviewed:
--   SELECT DATABASE(); -- must equal tun_pipe_shop only during the approved deployment
--   SELECT COUNT(*) FROM goods_receipt WHERE quantity < 0;
--   SELECT COUNT(*) FROM goods_receipt WHERE receiptId IS NULL;
--   SELECT COUNT(*) FROM goods_receipt r LEFT JOIN supplier s ON s.supplierId=r.supplierId WHERE s.supplierId IS NULL;
--   SELECT COUNT(*) FROM goods_receipt r LEFT JOIN `user` u ON u.userId=r.receivedBy WHERE u.userId IS NULL;
--   Confirm all source and referenced tables use InnoDB and no name below already exists.
--   Confirm no duplicate/invalid indexes or FK constraints will conflict.
--   Confirm DB supports JSON and the MySQL ENUM/DDL syntax in the target server version.

-- 1) Shared header. Existing receipt records are not updated or assigned a new ID.
CREATE TABLE goods_receipt_batch (
  batchId INT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplierId INT NOT NULL,
  receivedDate DATETIME NOT NULL,
  notes VARCHAR(500) NULL,
  receivedBy INT NOT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (batchId),
  KEY idx_goods_receipt_batch_supplier_date (supplierId, receivedDate),
  CONSTRAINT fk_goods_receipt_batch_supplier
    FOREIGN KEY (supplierId) REFERENCES supplier(supplierId),
  CONSTRAINT fk_goods_receipt_batch_received_by
    FOREIGN KEY (receivedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

ALTER TABLE goods_receipt
  ADD COLUMN batchId INT UNSIGNED NULL AFTER receiptId,
  ADD KEY idx_goods_receipt_batch (batchId),
  ADD CONSTRAINT fk_goods_receipt_batch
    FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId);

-- 2) Cargo and shop receipt tracking. Existing batches (if any were created during
-- a controlled rehearsal) default to Received. Existing goods_receipt quantities
-- stay in place; expectedQuantity is populated from the existing quantity.
ALTER TABLE goods_receipt_batch
  ADD COLUMN cargoGateName VARCHAR(150) NULL AFTER supplierId,
  ADD COLUMN cargoGateReference VARCHAR(100) NULL AFTER cargoGateName,
  ADD COLUMN cargoArrivalDate DATETIME NULL AFTER cargoGateReference,
  ADD COLUMN transportationMethod ENUM('Shop Own Vehicle', 'Cargo Gate Service') NULL AFTER cargoArrivalDate,
  ADD COLUMN transportationDate DATETIME NULL AFTER transportationMethod,
  ADD COLUMN transportationCost DECIMAL(12,2) NULL AFTER transportationDate,
  ADD COLUMN vehicleInformation VARCHAR(255) NULL AFTER transportationCost,
  ADD COLUMN transportationNotes VARCHAR(500) NULL AFTER vehicleInformation,
  ADD COLUMN shopArrivalDate DATETIME NULL AFTER transportationNotes,
  ADD COLUMN receivingStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL DEFAULT 'Received' AFTER shopArrivalDate,
  ADD COLUMN confirmedBy INT NULL AFTER receivingStatus,
  ADD COLUMN confirmedAt DATETIME NULL AFTER confirmedBy,
  ADD CONSTRAINT fk_goods_receipt_batch_confirmed_by
    FOREIGN KEY (confirmedBy) REFERENCES `user`(userId),
  ADD KEY idx_goods_receipt_batch_status_date (receivingStatus, cargoArrivalDate);

ALTER TABLE goods_receipt
  ADD COLUMN expectedQuantity INT UNSIGNED NULL AFTER quantity,
  ADD COLUMN lineNotes VARCHAR(500) NULL AFTER expectedQuantity;

UPDATE goods_receipt SET expectedQuantity = quantity WHERE expectedQuantity IS NULL;

-- The inspected receipt_allocation table lacks the request-key columns required by
-- the current allocation endpoint. NULL preserves every existing allocation while
-- allowing a unique idempotency key per receipt for new requests.
ALTER TABLE receipt_allocation
  ADD COLUMN requestKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_receipt_allocation_request (receiptId, requestKey);

-- 3) Status history. changedBy uses signed INT to match the existing user.userId.
CREATE TABLE goods_receipt_status_history (
  statusHistoryId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batchId INT UNSIGNED NOT NULL,
  fromStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
  toStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
  changedBy INT NOT NULL,
  changedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  transportationDate DATETIME NULL,
  shopArrivalDate DATETIME NULL,
  receivedQuantities JSON NULL,
  PRIMARY KEY (statusHistoryId),
  KEY idx_goods_receipt_status_history_batch_date (batchId, changedAt, statusHistoryId),
  CONSTRAINT fk_goods_receipt_status_history_batch
    FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId) ON DELETE CASCADE,
  CONSTRAINT fk_goods_receipt_status_history_user
    FOREIGN KEY (changedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

-- 4) Required by the current POST /api/goods-receipts implementation, but absent
-- in the inspected database. receiptId and userId match the existing signed INT keys.
CREATE TABLE goods_receipt_idempotency (
  userId INT NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receiptId INT NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userId, idempotencyKey),
  KEY idx_goods_receipt_idempotency_receipt (receiptId),
  CONSTRAINT fk_goods_receipt_idempotency_user
    FOREIGN KEY (userId) REFERENCES `user`(userId) ON DELETE CASCADE,
  CONSTRAINT fk_goods_receipt_idempotency_receipt
    FOREIGN KEY (receiptId) REFERENCES goods_receipt(receiptId)
) ENGINE=InnoDB;

-- POST-VALIDATION, run manually and compare with the recorded pre-change snapshot:
--   * goods_receipt row count and receiptId set unchanged
--   * receipt_allocation row count and allocationId set unchanged
--   * quantities and all inventory/inventory_movement values unchanged
--   * expectedQuantity equals the pre-change goods_receipt.quantity for every legacy row
--   * all new FK, index, type, and engine definitions match the approved signed-ID plan
--   * goods_receipt_idempotency has no pre-existing conflicting table
--   * endpoint and report checks pass on a separately restored staging clone
