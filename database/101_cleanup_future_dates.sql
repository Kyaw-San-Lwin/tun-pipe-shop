-- 101: Clean up records with dates after 2026-10-12
-- Deletes all business records whose date columns fall after October 12, 2026.
-- Run: mysql -h <host> -u root -p tun_pipe_shop < database/101_cleanup_future_dates.sql

USE tun_pipe_shop;

SET @cutoff = '2026-10-12 23:59:59';
SET SQL_SAFE_UPDATES = 0;
SET FOREIGN_KEY_CHECKS = 0;

-- === Child tables first ===

-- sale_fulfilment_allocation → sale
DELETE FROM sale_fulfilment_allocation WHERE allocatedAt > @cutoff;
DELETE FROM sale_fulfilment_allocation
WHERE saleId IN (SELECT saleId FROM sale WHERE saleDate > @cutoff OR (fulfilledAt IS NOT NULL AND fulfilledAt > @cutoff));

-- payment_allocation → payment
DELETE FROM payment_allocation WHERE allocatedAt > @cutoff;
DELETE FROM payment_allocation
WHERE paymentId IN (SELECT paymentId FROM payment WHERE paymentDate > @cutoff);

-- sales_return_item → sales_return
DELETE FROM sales_return_item
WHERE returnId IN (SELECT returnId FROM sales_return WHERE returnDate > @cutoff);

-- sale_item → sale
DELETE FROM sale_item
WHERE saleId IN (SELECT saleId FROM sale WHERE saleDate > @cutoff OR (fulfilledAt IS NOT NULL AND fulfilledAt > @cutoff));

-- material_issue_item → material_issue
DELETE FROM material_issue_item
WHERE issueId IN (SELECT issueId FROM material_issue WHERE issueDate > @cutoff);

-- inventory_movement
DELETE FROM inventory_movement WHERE createdAt > @cutoff;

-- === Parent tables ===

-- payment
DELETE FROM payment WHERE paymentDate > @cutoff;

-- delivery (check both deliveryDate and deliverBy)
DELETE FROM delivery WHERE deliveryDate > @cutoff OR (deliverBy IS NOT NULL AND deliverBy > @cutoff);

-- sales_return
DELETE FROM sales_return WHERE returnDate > @cutoff;

-- forecast (DATE type column)
DELETE FROM forecast WHERE forecastDate > '2026-10-12';

-- external_procurement: dynamically detect which date column exists
-- Production may use 'requestDate' or 'createdAt' depending on schema version
SELECT COLUMN_NAME INTO @ep_date_col
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'external_procurement'
  AND COLUMN_NAME IN ('requestDate', 'createdAt', 'receivedDate')
ORDER BY CASE COLUMN_NAME
  WHEN 'requestDate' THEN 1
  WHEN 'createdAt' THEN 2
  WHEN 'receivedDate' THEN 3
  ELSE 9
END
LIMIT 1;

SET @sql = IF(@ep_date_col IS NOT NULL,
  CONCAT('DELETE FROM external_procurement WHERE ', @ep_date_col, ' > @cutoff'),
  'DELETE FROM external_procurement WHERE procurementId IN (SELECT procurementId FROM external_procurement WHERE FALSE)'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- material_issue
DELETE FROM material_issue WHERE issueDate > @cutoff;

-- goods_receipt
DELETE FROM goods_receipt WHERE receivedDate > @cutoff;

-- sale (last — child records already removed)
DELETE FROM sale WHERE saleDate > @cutoff OR (fulfilledAt IS NOT NULL AND fulfilledAt > @cutoff);

SET FOREIGN_KEY_CHECKS = 1;

-- === Verification: report remaining future-dated records (should all be 0) ===
SELECT 'sale' AS table_name, COUNT(*) AS remaining_future_records
FROM sale WHERE saleDate > @cutoff OR (fulfilledAt IS NOT NULL AND fulfilledAt > @cutoff)
UNION ALL
SELECT 'payment', COUNT(*) FROM payment WHERE paymentDate > @cutoff
UNION ALL
SELECT 'delivery', COUNT(*) FROM delivery WHERE deliveryDate > @cutoff OR (deliverBy IS NOT NULL AND deliverBy > @cutoff)
UNION ALL
SELECT 'sales_return', COUNT(*) FROM sales_return WHERE returnDate > @cutoff
UNION ALL
SELECT 'goods_receipt', COUNT(*) FROM goods_receipt WHERE receivedDate > @cutoff
UNION ALL
SELECT 'material_issue', COUNT(*) FROM material_issue WHERE issueDate > @cutoff
UNION ALL
SELECT 'forecast', COUNT(*) FROM forecast WHERE forecastDate > '2026-10-12'
UNION ALL
SELECT 'sale_fulfilment_allocation', COUNT(*) FROM sale_fulfilment_allocation WHERE allocatedAt > @cutoff
UNION ALL
SELECT 'payment_allocation', COUNT(*) FROM payment_allocation WHERE allocatedAt > @cutoff;

-- external_procurement verification (dynamic — uses the detected date column)
SET @verify_sql = IF(@ep_date_col IS NOT NULL,
  CONCAT('SELECT ''external_procurement'' AS table_name, COUNT(*) AS remaining_future_records FROM external_procurement WHERE ', @ep_date_col, ' > ?'),
  'SELECT ''external_procurement'' AS table_name, 0 AS remaining_future_records FROM external_procurement LIMIT 0'
);
PREPARE verify_stmt FROM @verify_sql;
EXECUTE verify_stmt USING @cutoff;
DEALLOCATE PREPARE verify_stmt;
