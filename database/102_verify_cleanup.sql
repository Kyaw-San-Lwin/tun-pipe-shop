-- 102: Verify cleanup — check for remaining future-dated records and orphaned records
-- Run after 101_cleanup_future_dates.sql to verify data integrity.

USE tun_pipe_shop;
SET @cutoff = '2026-10-12 23:59:59';

-- === 1. Verify no future-dated records remain ===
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

-- external_procurement verification (dynamic — uses detected date column)
SELECT COLUMN_NAME INTO @ep_date_col
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'external_procurement'
  AND COLUMN_NAME IN ('requestDate', 'createdAt')
ORDER BY CASE COLUMN_NAME WHEN 'requestDate' THEN 1 WHEN 'createdAt' THEN 2 ELSE 9 END
LIMIT 1;

SET @verify_sql = IF(@ep_date_col IS NOT NULL,
  CONCAT('SELECT ''external_procurement'' AS table_name, COUNT(*) AS remaining_future_records FROM external_procurement WHERE ', @ep_date_col, ' > ?'),
  'SELECT ''external_procurement'' AS table_name, -1 AS remaining_future_records (no_date_column_detected)'
);
PREPARE verify_stmt FROM @verify_sql;
EXECUTE verify_stmt USING @cutoff;
DEALLOCATE PREPARE verify_stmt;

-- === 2. Check for orphaned records (child referencing deleted parent) ===
SELECT 'sale_item' AS orphaned_table, COUNT(*) AS orphan_count
FROM sale_item si LEFT JOIN sale s ON s.saleId = si.saleId WHERE s.saleId IS NULL
UNION ALL
SELECT 'sale_fulfilment_allocation', COUNT(*)
FROM sale_fulfilment_allocation fa LEFT JOIN sale s ON s.saleId = fa.saleId WHERE s.saleId IS NULL
UNION ALL
SELECT 'payment_allocation_payment', COUNT(*)
FROM payment_allocation pa LEFT JOIN payment p ON p.paymentId = pa.paymentId WHERE p.paymentId IS NULL
UNION ALL
SELECT 'payment_allocation_sale', COUNT(*)
FROM payment_allocation pa LEFT JOIN sale s ON s.saleId = pa.saleId WHERE s.saleId IS NULL
UNION ALL
SELECT 'sales_return_item', COUNT(*)
FROM sales_return_item sri LEFT JOIN sales_return sr ON sr.returnId = sri.returnId WHERE sr.returnId IS NULL
UNION ALL
SELECT 'material_issue_item', COUNT(*)
FROM material_issue_item mii LEFT JOIN material_issue mi ON mi.issueId = mii.issueId WHERE mi.issueId IS NULL;

-- === 3. Extended future-dated record verification ===
-- inventory_movement
SELECT 'inventory_movement' AS table_name, COUNT(*) AS remaining_future_records
FROM inventory_movement WHERE createdAt > @cutoff;

-- external_procurement full verification
SET @ep_verify_sql = IF(@ep_date_col IS NOT NULL,
  CONCAT('SELECT ''external_procurement'' AS table_name, COUNT(*) AS remaining_future_records FROM external_procurement WHERE ', @ep_date_col, ' > ?'),
  'SELECT ''external_procurement'' AS table_name, 0 AS remaining_future_records FROM external_procurement LIMIT 0'
);
PREPARE ep_verify_stmt FROM @ep_verify_sql;
EXECUTE ep_verify_stmt USING @cutoff;
DEALLOCATE PREPARE ep_verify_stmt;

-- === 4. Additional orphaned records checks ===
-- Check for sale_item referencing non-existent products
SELECT 'sale_item_product' AS orphaned_table, COUNT(*) AS orphan_count
FROM sale_item si LEFT JOIN product p ON p.productId = si.productId WHERE p.productId IS NULL;

-- Check for payment_allocation referencing non-existent sales
SELECT 'payment_allocation_sale_ref' AS orphaned_table, COUNT(*) AS orphan_count
FROM payment_allocation pa LEFT JOIN sale s ON s.saleId = pa.saleId WHERE s.saleId IS NULL;

-- Check for delivery referencing non-existent sales
SELECT 'delivery_sale' AS orphaned_table, COUNT(*) AS orphan_count
FROM delivery d LEFT JOIN sale s ON s.saleId = d.saleId WHERE s.saleId IS NULL;

-- Check for sales_return referencing non-existent sales
SELECT 'sales_return_sale' AS orphaned_table, COUNT(*) AS orphan_count
FROM sales_return sr LEFT JOIN sale s ON s.saleId = sr.saleId WHERE s.saleId IS NULL;

-- Check for goods_receipt referencing non-existent products
SELECT 'goods_receipt_product' AS orphaned_table, COUNT(*) AS orphan_count
FROM goods_receipt gr LEFT JOIN product p ON p.productId = gr.productId WHERE p.productId IS NULL;

-- Check for material_issue_item referencing non-existent products
SELECT 'material_issue_item_product' AS orphaned_table, COUNT(*) AS orphan_count
FROM material_issue_item mii LEFT JOIN product p ON p.productId = mii.productId WHERE p.productId IS NULL;
