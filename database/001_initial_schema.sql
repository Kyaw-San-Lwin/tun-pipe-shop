-- Tun Pipe Shop: Timebox 1 database schema
-- Run this script in MySQL 8.0+ before starting the API.

CREATE DATABASE IF NOT EXISTS tun_pipe_shop
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE tun_pipe_shop;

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
  productName VARCHAR(200) NOT NULL,
  categoryId INT UNSIGNED NOT NULL,
  description VARCHAR(500) NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updatedBy INT UNSIGNED NULL,
  CONSTRAINT fk_product_category
    FOREIGN KEY (categoryId) REFERENCES category(categoryId),
  CONSTRAINT fk_product_updated_by
    FOREIGN KEY (updatedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE INDEX idx_product_name ON product(productName);
CREATE INDEX idx_product_category_status ON product(categoryId, status);

CREATE TABLE IF NOT EXISTS product_unit (
  productUnitId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  unitName VARCHAR(50) NOT NULL,
  unitType VARCHAR(50) NOT NULL,
  conversionType ENUM('Fixed', 'Variable') NOT NULL,
  conversionFactor DECIMAL(12, 4) NULL,
  isPurchaseUnit BOOLEAN NOT NULL DEFAULT FALSE,
  isSalesUnit BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_product_unit_product
    FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT uq_product_unit_name UNIQUE (productId, unitName),
  CONSTRAINT chk_product_unit_conversion
    CHECK (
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

CREATE TABLE IF NOT EXISTS inventory (
  inventoryId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  warehouseId INT UNSIGNED NOT NULL,
  productUnitId INT UNSIGNED NOT NULL,
  unit VARCHAR(50) NOT NULL,
   quantity INT UNSIGNED NOT NULL DEFAULT 0,
   reorderLevel INT UNSIGNED NOT NULL DEFAULT 0,
   updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updatedBy INT UNSIGNED NULL,
  CONSTRAINT fk_inventory_product
    FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_inventory_warehouse
    FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_inventory_product_unit
    FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_inventory_updated_by
    FOREIGN KEY (updatedBy) REFERENCES `user`(userId),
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
   quantityDelta INT NOT NULL,
   quantityAfter INT UNSIGNED NOT NULL,
  unit VARCHAR(50) NOT NULL,
  movementType ENUM('Initial Stock', 'Purchase', 'Sale', 'Adjustment', 'Transfer In', 'Transfer Out', 'Return', 'Correction') NOT NULL,
  reason VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  createdBy INT UNSIGNED NULL,
  CONSTRAINT fk_inventory_movement_inventory
    FOREIGN KEY (inventoryId) REFERENCES inventory(inventoryId),
  CONSTRAINT fk_inventory_movement_product
    FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_inventory_movement_warehouse
    FOREIGN KEY (warehouseId) REFERENCES warehouse(warehouseId),
  CONSTRAINT fk_inventory_movement_product_unit
    FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
  CONSTRAINT fk_inventory_movement_created_by
    FOREIGN KEY (createdBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE INDEX idx_inventory_product ON inventory(productId);
CREATE INDEX idx_inventory_movement_inventory_created ON inventory_movement(inventoryId, createdAt);
CREATE INDEX idx_inventory_movement_product_created ON inventory_movement(productId, createdAt);
