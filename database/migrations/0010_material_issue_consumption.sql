-- Keep Returned and Consumed as distinct outcomes. Consumption is recorded in
-- the append-only issue ledger and does not create an inventory movement.
ALTER TABLE material_issue
  MODIFY COLUMN status VARCHAR(20) NOT NULL DEFAULT 'Pending';

ALTER TABLE material_issue_transaction
  MODIFY COLUMN transactionType ENUM('Issue', 'Collection', 'Return', 'Consume') NOT NULL;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue' AND COLUMN_NAME = 'completedAt'),
  'SELECT 1', 'ALTER TABLE material_issue ADD COLUMN completedAt DATETIME NULL AFTER updatedAt'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue' AND COLUMN_NAME = 'completedBy'),
  'SELECT 1', 'ALTER TABLE material_issue ADD COLUMN completedBy INT UNSIGNED NULL AFTER completedAt'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_material_issue_completed_by'),
  'SELECT 1', 'ALTER TABLE material_issue ADD CONSTRAINT fk_material_issue_completed_by FOREIGN KEY (completedBy) REFERENCES `user`(userId)'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
