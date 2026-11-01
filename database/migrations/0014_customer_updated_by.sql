-- Preserve last-editor attribution for customer master records.
-- Existing customers receive NULL; no historical updater can be inferred.
ALTER TABLE customer
  ADD COLUMN updatedBy INT UNSIGNED NULL AFTER updatedAt,
  ADD CONSTRAINT fk_customer_updated_by
    FOREIGN KEY (updatedBy) REFERENCES `user`(userId);
