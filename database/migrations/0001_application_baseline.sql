-- Canonical fresh-install schema reconciled from the reviewed test bootstrap and tracked migration requirements.;

-- MySQL 8.0+. Execute only after explicitly selecting the intended database. No CREATE DATABASE or USE.;

SET NAMES utf8mb4;;

CREATE TABLE IF NOT EXISTS `user` (
  userId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  role ENUM('Owner', 'Staff') NOT NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_user_username UNIQUE (username)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS category (
  categoryId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  categoryName VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_category_name UNIQUE (categoryName)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product (
  productId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  categoryId INT UNSIGNED NOT NULL,
  productName VARCHAR(200) NOT NULL,
  description VARCHAR(500) NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updatedBy INT UNSIGNED NULL,
  CONSTRAINT fk_product_category FOREIGN KEY (categoryId) REFERENCES category(categoryId),
  CONSTRAINT fk_product_updated_by FOREIGN KEY (updatedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_unit (
  productUnitId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  unitName VARCHAR(50) NOT NULL,
  unitType VARCHAR(50) NOT NULL,
  conversionType ENUM('Fixed', 'Variable') NOT NULL,
  conversionFactor DECIMAL(12,4) NULL,
  isPurchaseUnit BOOLEAN NOT NULL DEFAULT FALSE,
  isSalesUnit BOOLEAN NOT NULL DEFAULT FALSE,
  totalReorderLevel INT UNSIGNED NOT NULL DEFAULT 0,
  mainShopReorderLevel INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_product_unit_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT uq_product_unit_name UNIQUE (productId, unitName),
  CONSTRAINT chk_pu_total_reorder_nonnegative CHECK (totalReorderLevel >= 0),
  CONSTRAINT chk_pu_mainshop_reorder_nonnegative CHECK (mainShopReorderLevel >= 0),
  CONSTRAINT chk_product_unit_conversion CHECK (
    (conversionType = 'Fixed' AND conversionFactor > 0)
    OR conversionType = 'Variable'
  )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS warehouse (
  warehouseId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  warehouseName VARCHAR(150) NOT NULL,
  location VARCHAR(255) NOT NULL,
  description VARCHAR(500) NULL,
  warehouseType ENUM('Main Shop', 'External Storage') NOT NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_warehouse_name UNIQUE (warehouseName)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customer (
  customerId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customerName VARCHAR(200) NOT NULL,
  phone VARCHAR(30) NULL,
  deliveryAddress VARCHAR(500) NULL,
  customerType ENUM('Retail', 'Wholesale') NOT NULL DEFAULT 'Retail',
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory (
  inventoryId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  warehouseId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  quantity DECIMAL(13,3) UNSIGNED NOT NULL DEFAULT 0,
  reorderLevel INT UNSIGNED NOT NULL DEFAULT 0,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updatedBy INT UNSIGNED NULL,
  CONSTRAINT fk_inventory_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_inventory_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_inventory_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_inventory_updated_by FOREIGN KEY (updatedBy) REFERENCES `user`(userId),
  CONSTRAINT uq_inventory_product_warehouse_unit UNIQUE (productId, warehouseId, productUnitId),
  CONSTRAINT chk_inventory_quantity_nonnegative CHECK (quantity >= 0),
  CONSTRAINT chk_inventory_reorder_level_nonnegative CHECK (reorderLevel >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_movement (
  movementId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  inventoryId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  warehouseId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  quantityDelta DECIMAL(13,3) NOT NULL,
  quantityAfter DECIMAL(13,3) UNSIGNED NOT NULL,
  movementType ENUM('Initial Stock', 'Purchase', 'Sale', 'Adjustment', 'Transfer In', 'Transfer Out', 'Return', 'Correction') NOT NULL,
  reason VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  createdBy INT UNSIGNED NULL,
  CONSTRAINT fk_inventory_movement_inventory FOREIGN KEY (inventoryId) REFERENCES inventory(inventoryId),
  CONSTRAINT fk_inventory_movement_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_inventory_movement_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_inventory_movement_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_inventory_movement_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale (
  saleId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customerId INT UNSIGNED NULL,
  customerNameSnapshot VARCHAR(200) NULL,
  customerPhoneSnapshot VARCHAR(30) NULL,
  customerAddressSnapshot VARCHAR(500) NULL,
  userId INT UNSIGNED NOT NULL,
  saleType ENUM('Retail', 'Wholesale') NOT NULL DEFAULT 'Retail',
  saleDate DATETIME NOT NULL,
  totalAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
  discount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('Draft', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Draft',
  notes TEXT NULL,
  previousOutstanding DECIMAL(12,2) NOT NULL DEFAULT 0,
  amountDue DECIMAL(12,2) NOT NULL DEFAULT 0,
  paymentAtVoucher DECIMAL(12,2) NOT NULL DEFAULT 0,
  balanceAfter DECIMAL(12,2) NOT NULL DEFAULT 0,
  fulfilmentStatus ENUM('Pending', 'PartiallyFulfilled', 'Fulfilled') NOT NULL DEFAULT 'Pending',
  fulfilledAt DATETIME NULL,
  fulfilledBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sale_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT fk_sale_user FOREIGN KEY (userId) REFERENCES `user`(userId),
  CONSTRAINT fk_sale_fulfilled_by FOREIGN KEY (fulfilledBy) REFERENCES `user`(userId),
  CONSTRAINT chk_sale_discount_nonnegative CHECK (discount >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale_item (
  saleItemId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  saleId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  quantity DECIMAL(13,3) NOT NULL,
  unitPrice DECIMAL(12,2) NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  actualLength DECIMAL(12,2) NULL,
  fulfilledQuantity INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_sale_item_sale FOREIGN KEY (saleId) REFERENCES sale(saleId) ON DELETE CASCADE,
  CONSTRAINT fk_sale_item_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_sale_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT uq_sale_item_sale_product UNIQUE (saleId, productId, productUnitId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale_fulfilment_allocation (
  allocationId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  saleId INT UNSIGNED NOT NULL,
  saleItemId INT UNSIGNED NOT NULL,
  warehouseId INT UNSIGNED NOT NULL,
  quantity INT NOT NULL,
  allocatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  createdBy INT UNSIGNED NULL,
  CONSTRAINT fk_sfa_sale FOREIGN KEY (saleId) REFERENCES sale(saleId) ON DELETE CASCADE,
  CONSTRAINT fk_sfa_sale_item FOREIGN KEY (saleItemId) REFERENCES sale_item(saleItemId) ON DELETE CASCADE,
  CONSTRAINT fk_sfa_warehouse FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_sfa_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId),
  CONSTRAINT chk_sfa_quantity_positive CHECK (quantity > 0),
  CONSTRAINT uq_sfa_item_warehouse UNIQUE (saleItemId, warehouseId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payment (
  paymentId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customerId INT UNSIGNED NOT NULL,
  userId INT UNSIGNED NOT NULL,
  paymentDate DATETIME NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  paymentMethod VARCHAR(50) NOT NULL,
  referenceNo VARCHAR(255) NULL,
  status ENUM('Completed', 'Pending', 'Failed', 'Cancelled') NOT NULL DEFAULT 'Completed',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT fk_payment_user FOREIGN KEY (userId) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payment_allocation (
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
 ) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS checkout_idempotency (
  userId INT UNSIGNED NOT NULL,
  idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  responseStatus SMALLINT UNSIGNED NULL,
  responseBody JSON NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userId, idempotencyKey),
  CONSTRAINT fk_checkout_idempotency_user FOREIGN KEY (userId) REFERENCES `user`(userId) ON DELETE CASCADE
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS supplier (
  supplierId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  supplierName VARCHAR(200) NOT NULL,
  phone VARCHAR(30) NULL,
  address VARCHAR(500) NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  updatedBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_supplier_updated_by FOREIGN KEY (updatedBy) REFERENCES `user`(userId)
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

CREATE TABLE IF NOT EXISTS sales_return (
  returnId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  saleId INT UNSIGNED NOT NULL,
  returnDate DATETIME NOT NULL,
  totalAmount DECIMAL(12,2) NOT NULL DEFAULT 0,
  reason TEXT NULL,
  status ENUM('Draft', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Draft',
  processedBy INT UNSIGNED NOT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sales_return_sale FOREIGN KEY (saleId) REFERENCES sale(saleId),
  CONSTRAINT fk_sales_return_processed_by FOREIGN KEY (processedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales_return_item (
  returnItemId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  returnId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  quantity DECIMAL(13,3) NOT NULL,
  unitPrice DECIMAL(12,2) NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  actualLength DECIMAL(12,2) NULL,
  CONSTRAINT fk_sales_return_item_return FOREIGN KEY (returnId) REFERENCES sales_return(returnId) ON DELETE CASCADE,
  CONSTRAINT fk_sri_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_sri_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery (
  deliveryId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  saleId INT UNSIGNED NOT NULL,
  deliveryDate DATETIME NOT NULL,
  deliveryAddress VARCHAR(500) NULL,
  deliveredQuantity INT UNSIGNED NOT NULL DEFAULT 0,
  vehicleType VARCHAR(100) NULL,
  deliverBy DATETIME NULL,
  status ENUM('Pending', 'In Transit', 'Delivered', 'Failed') NOT NULL DEFAULT 'Pending',
  assignedTo INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_delivery_sale FOREIGN KEY (saleId) REFERENCES sale(saleId),
  CONSTRAINT fk_delivery_assigned_to FOREIGN KEY (assignedTo) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS goods_receipt (
  receiptId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  supplierId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  quantity INT NOT NULL,
  purchaseWeight DECIMAL(12,2) NULL,
  unitCost DECIMAL(12,2) NOT NULL,
  receivedDate DATETIME NOT NULL,
  status ENUM('Received', 'Allocated', 'Cancelled') NOT NULL DEFAULT 'Received',
  receivedBy INT UNSIGNED NOT NULL,
  updatedBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_goods_receipt_supplier FOREIGN KEY (supplierId) REFERENCES supplier(supplierId),
  CONSTRAINT fk_goods_receipt_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_goods_receipt_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_goods_receipt_received_by FOREIGN KEY (receivedBy) REFERENCES `user`(userId),
  CONSTRAINT fk_goods_receipt_updated_by FOREIGN KEY (updatedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS external_procurement (
  procurementId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customerId INT UNSIGNED,
  productId INT UNSIGNED NOT NULL,
  procurementType ENUM('Customer Order', 'Stock Replenishment') NOT NULL,
  quantity INT NOT NULL,
  externalSource VARCHAR(100),
  purchaseCost DECIMAL(12,2),
  sellingPrice DECIMAL(12,2),
  requestDate DATETIME NOT NULL,
  status ENUM('Requested', 'Approved', 'Rejected', 'Fulfilled', 'Cancelled') NOT NULL DEFAULT 'Requested',
  createdBy INT UNSIGNED,
  CONSTRAINT fk_external_procurement_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT fk_external_procurement_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_external_procurement_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId),
  CONSTRAINT chk_external_procurement_quantity_positive CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS material_issue (
  issueId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customerId INT UNSIGNED NOT NULL,
  issueDate DATETIME NOT NULL,
  status ENUM('Pending', 'Issued', 'Partially Returned', 'Returned') NOT NULL DEFAULT 'Pending',
  balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  createdBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_material_issue_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT fk_material_issue_created_by FOREIGN KEY (createdBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS material_issue_item (
  itemId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  issueId INT UNSIGNED NOT NULL,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  issuedQuantity INT NOT NULL,
  returnedQuantity INT NOT NULL DEFAULT 0,
  balanceQuantity INT NOT NULL,
  unit VARCHAR(50) NOT NULL,
  unitPrice DECIMAL(12,2) NOT NULL,
  CONSTRAINT fk_mii_issue FOREIGN KEY (issueId) REFERENCES material_issue(issueId) ON DELETE CASCADE,
  CONSTRAINT fk_mii_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_mii_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pricing_rule (
  pricingRuleId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  customerId INT UNSIGNED NULL,
  pricingMethod ENUM('Fixed', 'WholesaleFixed', 'Markup') NOT NULL,
  fixedPrice DECIMAL(12,2) NULL,
  markupValue DECIMAL(12,2) NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  CONSTRAINT fk_test_pricing_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_test_pricing_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_pricing_rule_customer FOREIGN KEY (customerId) REFERENCES customer(customerId),
  CONSTRAINT uq_test_pricing_product_unit_customer UNIQUE (productId, productUnitId, customerId)
) ENGINE=InnoDB;

CREATE INDEX idx_inventory_product ON inventory(productId);

CREATE INDEX idx_inventory_movement_inventory_created ON inventory_movement(inventoryId, createdAt);

CREATE INDEX idx_inventory_movement_product_created ON inventory_movement(productId, createdAt);

CREATE INDEX idx_sale_fulfilment_status ON sale(fulfilmentStatus);

CREATE INDEX idx_sfa_sale ON sale_fulfilment_allocation(saleId);

CREATE INDEX idx_sfa_warehouse ON sale_fulfilment_allocation(warehouseId);

CREATE INDEX idx_payment_allocation_payment ON payment_allocation(paymentId);

CREATE INDEX idx_payment_allocation_sale ON payment_allocation(saleId);

CREATE INDEX idx_inventory_movement_sale_reason ON inventory_movement(movementType, reason);

CREATE INDEX idx_pricing_rule_customer ON pricing_rule(customerId);

CREATE UNIQUE INDEX uq_payment_allocation_payment_sale ON payment_allocation(paymentId, saleId);

CREATE VIEW v_inventory_overview AS
SELECT pu.productUnitId, p.productId, p.productName, p.categoryId, c.categoryName,
       pu.unitName AS unit, pu.unitType,
       COALESCE(SUM(CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END), 0) AS mainShopStock,
       COALESCE(SUM(CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END), 0) AS warehouseStock,
       COALESCE(SUM(i.quantity), 0) AS totalStock,
       pu.totalReorderLevel, pu.mainShopReorderLevel, MAX(i.updatedAt) AS updatedAt,
       CASE WHEN COALESCE(SUM(i.quantity), 0) = 0 THEN 'Out of Stock'
            WHEN COALESCE(SUM(i.quantity), 0) <= pu.totalReorderLevel THEN 'Low Total Stock'
            ELSE 'Total Stock OK' END AS totalStatus,
       CASE WHEN COALESCE(SUM(CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END), 0) = 0 THEN 'Main Shop Out'
            WHEN COALESCE(SUM(CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END), 0) <= pu.mainShopReorderLevel
             AND COALESCE(SUM(CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END), 0) > 0 THEN 'Replenish Main Shop'
            WHEN COALESCE(SUM(CASE WHEN w.warehouseType = 'Main Shop' THEN i.quantity ELSE 0 END), 0) <= pu.mainShopReorderLevel
             AND COALESCE(SUM(CASE WHEN w.warehouseType = 'External Storage' THEN i.quantity ELSE 0 END), 0) = 0 THEN 'Main Shop Low No Warehouse Stock'
            ELSE 'Main Shop OK' END AS mainShopStatus
FROM product_unit pu
JOIN product p ON p.productId = pu.productId AND p.status = 'Active'
LEFT JOIN category c ON c.categoryId = p.categoryId
LEFT JOIN inventory i ON i.productUnitId = pu.productUnitId
LEFT JOIN warehouse w ON w.warehouseId = i.warehouseId
WHERE pu.status = 'Active'
GROUP BY pu.productUnitId, p.productId, p.productName, p.categoryId, c.categoryName,
         pu.unitName, pu.unitType, pu.totalReorderLevel, pu.mainShopReorderLevel;

