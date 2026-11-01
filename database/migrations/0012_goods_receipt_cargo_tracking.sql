-- Track supplier cargo arrival, transport to the shop, and actual shop receipt.
-- Existing batches remain confirmed receipts; no historical stock or quantities change.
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
  ADD COLUMN confirmedBy INT UNSIGNED NULL AFTER receivingStatus,
  ADD COLUMN confirmedAt DATETIME NULL AFTER confirmedBy,
  ADD CONSTRAINT fk_goods_receipt_batch_confirmed_by FOREIGN KEY (confirmedBy) REFERENCES `user`(userId),
  ADD KEY idx_goods_receipt_batch_status_date (receivingStatus, cargoArrivalDate);

ALTER TABLE goods_receipt
  ADD COLUMN expectedQuantity INT UNSIGNED NULL AFTER quantity,
  ADD COLUMN lineNotes VARCHAR(500) NULL AFTER expectedQuantity;

UPDATE goods_receipt SET expectedQuantity = quantity WHERE expectedQuantity IS NULL;
