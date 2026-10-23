# Rollback plan for migration 018

The migration widens quantity columns from integers to `DECIMAL(13,3)`. Existing whole-number values remain unchanged.

Before rolling back, back up the database and run this preflight in the target database:

```sql
SELECT 'inventory.quantity' AS column_name, COUNT(*) AS fractional_rows FROM inventory WHERE quantity != FLOOR(quantity)
UNION ALL SELECT 'inventory_movement.quantityDelta', COUNT(*) FROM inventory_movement WHERE quantityDelta != FLOOR(quantityDelta)
UNION ALL SELECT 'inventory_movement.quantityAfter', COUNT(*) FROM inventory_movement WHERE quantityAfter != FLOOR(quantityAfter)
UNION ALL SELECT 'sale_item.quantity', COUNT(*) FROM sale_item WHERE quantity != FLOOR(quantity)
UNION ALL SELECT 'sales_return_item.quantity', COUNT(*) FROM sales_return_item WHERE quantity != FLOOR(quantity);
```

Only continue if every `fractional_rows` count is zero. Then run:

```sql
ALTER TABLE sales_return_item MODIFY COLUMN quantity INT NOT NULL;
ALTER TABLE sale_item MODIFY COLUMN quantity INT NOT NULL;
ALTER TABLE inventory_movement MODIFY COLUMN quantityAfter INT UNSIGNED NOT NULL;
ALTER TABLE inventory_movement MODIFY COLUMN quantityDelta INT NOT NULL;
ALTER TABLE inventory MODIFY COLUMN quantity INT UNSIGNED NOT NULL DEFAULT 0;
```

If any fractional rows exist, this rollback would lose quantity data. Keep the DECIMAL schema and reconcile the affected sales and stock first.
