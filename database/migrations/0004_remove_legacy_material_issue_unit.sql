-- Canonical baseline still includes the pre-product_unit text snapshot column.
-- Application reads resolve the name through product_unit; drop the duplicate.
-- This is a one-way schema cleanup, with no business data lost because productUnitId
-- references the normalized unit row.
SET @migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_item' AND COLUMN_NAME = 'unit'),
  'ALTER TABLE material_issue_item DROP COLUMN unit', 'SELECT 1'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
