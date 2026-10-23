-- Timebox 5b: sale_fulfilment_allocation table for multi-warehouse fulfilment tracking
USE tun_pipe_shop;

CREATE TABLE IF NOT EXISTS sale_fulfilment_allocation (
  allocationId INT AUTO_INCREMENT PRIMARY KEY,
  saleId INT NOT NULL,
  saleItemId INT NOT NULL,
  warehouseId INT NOT NULL,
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

CREATE INDEX idx_sfa_sale ON sale_fulfilment_allocation(saleId);
CREATE INDEX idx_sfa_warehouse ON sale_fulfilment_allocation(warehouseId);