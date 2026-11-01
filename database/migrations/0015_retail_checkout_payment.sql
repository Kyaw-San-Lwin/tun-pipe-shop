-- Walk-in retail payments are linked to a sale allocation, not to a customer account.
-- Existing customer payments remain linked through the existing foreign key.
ALTER TABLE payment
  MODIFY COLUMN customerId INT UNSIGNED NULL;
