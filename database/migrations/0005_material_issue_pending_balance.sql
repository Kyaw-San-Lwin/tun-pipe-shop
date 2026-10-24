-- Pending lines have not been handed to the customer yet, so neither outstanding
-- quantity nor its monetary amount is due. Preserve the planned issuedQuantity.
UPDATE material_issue_item mii
JOIN material_issue mi ON mi.issueId = mii.issueId
SET mii.balanceQuantity = 0
WHERE mi.status = 'Pending';

UPDATE material_issue
SET outstandingQuantity = 0, balance = 0
WHERE status = 'Pending';
