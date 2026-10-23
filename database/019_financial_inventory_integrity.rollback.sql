-- Roll back only after exporting any new receipt allocation/payment retry data.
DROP TABLE IF EXISTS payment_idempotency;
DROP TABLE IF EXISTS sales_return_idempotency;
-- receipt_allocation may predate this migration; preserve its data and schema.
