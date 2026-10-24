-- Product-specific inventory policy. Existing products remain explicitly
-- unconfigured; no legacy balances or unit definitions are reclassified.
ALTER TABLE product
  ADD COLUMN inventoryTrackingStatus ENUM('Unconfigured', 'Tracked', 'Untracked')
    NOT NULL DEFAULT 'Unconfigured' AFTER status,
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER inventoryTrackingStatus,
  ADD KEY idx_product_inventory_unit (inventoryUnitId),
  ADD CONSTRAINT fk_product_inventory_unit
    FOREIGN KEY (inventoryUnitId) REFERENCES product_unit(productUnitId);

-- New, explicit conversion semantics: inventory units represented by one unit
-- of this transaction unit. NULL means there is no verified conversion.
ALTER TABLE product_unit
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER conversionFactor,
  MODIFY COLUMN totalReorderLevel INT UNSIGNED NULL DEFAULT NULL,
  MODIFY COLUMN mainShopReorderLevel INT UNSIGNED NULL DEFAULT NULL,
  ADD CONSTRAINT chk_product_unit_inventory_conversion
    CHECK (inventoryUnitsPerUnit IS NULL OR inventoryUnitsPerUnit > 0);

ALTER TABLE inventory
  MODIFY COLUMN reorderLevel INT UNSIGNED NULL DEFAULT NULL;

-- Snapshots preserve the stock unit and conversion used when a transaction
-- affected inventory. NULL on historical rows means legacy unit behavior.
ALTER TABLE sale_item
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER productUnitId,
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
  ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit,
  ADD COLUMN inventoryQuantity DECIMAL(16,3) NULL AFTER inventoryUnitsPerUnit;

ALTER TABLE goods_receipt
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER productUnitId,
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
  ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit;

ALTER TABLE material_issue_item
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER productUnitId,
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
  ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit,
  ADD COLUMN inventoryQuantity DECIMAL(16,3) NULL AFTER inventoryTrackingStatus;

ALTER TABLE material_issue_transaction
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER itemId,
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
  ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit,
  ADD COLUMN inventoryQuantity DECIMAL(16,3) NULL AFTER inventoryUnitsPerUnit;

ALTER TABLE sales_return_item
  ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER productUnitId,
  ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
  ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit,
  ADD COLUMN inventoryQuantity DECIMAL(16,3) NULL AFTER inventoryUnitsPerUnit;

-- Historical movements were recorded in the transaction unit directly. Mark
-- that fact as a legacy snapshot; do not convert their quantities.
UPDATE sale_item
   SET inventoryUnitId = productUnitId,
       inventoryUnitsPerUnit = 1,
       inventoryTrackingStatus = 'Unconfigured',
       inventoryQuantity = quantity
 WHERE inventoryUnitId IS NULL;

UPDATE goods_receipt
   SET inventoryUnitId = productUnitId,
       inventoryUnitsPerUnit = 1,
       inventoryTrackingStatus = 'Unconfigured'
 WHERE inventoryUnitId IS NULL;

UPDATE material_issue_item
   SET inventoryUnitId = productUnitId,
       inventoryUnitsPerUnit = 1,
       inventoryTrackingStatus = 'Unconfigured',
       inventoryQuantity = issuedQuantity
 WHERE inventoryUnitId IS NULL;

UPDATE material_issue_transaction mit
  JOIN material_issue_item mii ON mii.itemId = mit.itemId
   SET mit.inventoryUnitId = mii.productUnitId,
       mit.inventoryUnitsPerUnit = 1,
       mit.inventoryTrackingStatus = 'Unconfigured',
       mit.inventoryQuantity = mit.quantity
 WHERE mit.inventoryUnitId IS NULL;

UPDATE sales_return_item
   SET inventoryUnitId = productUnitId,
       inventoryUnitsPerUnit = 1,
       inventoryTrackingStatus = 'Unconfigured',
       inventoryQuantity = quantity
 WHERE inventoryUnitId IS NULL;
