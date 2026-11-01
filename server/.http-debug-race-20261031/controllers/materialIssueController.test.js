import test from "node:test";
import assert from "node:assert/strict";
import pool from "../config/db.js";
import { buildMaterialIssueTransactionInsert, createMaterialIssue, getMaterialIssue, inspectMaterialIssueCompatibility, listMaterialIssues, validateMaterialIssue, validateMaterialIssueItem } from "./materialIssueController.js";

test("new material issue validation only permits pending issues with lines", () => {
  assert.match(validateMaterialIssue(null), /valid material issue request/);
  assert.match(validateMaterialIssue([]), /valid material issue request/);
  assert.equal(validateMaterialIssue({ customerId: 1, items: [{ productId: 1 }] }), null);
  assert.match(validateMaterialIssue({ customerId: 1, status: "Issued", items: [{}] }), /start as Pending/);
  assert.match(validateMaterialIssue({ customerId: 1, items: [] }), /At least one/);
});

test("material issue lines require an explicit warehouse and positive whole quantity", () => {
  const valid = { productId: 1, productUnitId: 3, warehouseId: 2, issuedQuantity: 4 };
  assert.equal(validateMaterialIssueItem(valid), null);
  assert.match(validateMaterialIssueItem({ ...valid, warehouseId: null }), /warehouse/);
  assert.match(validateMaterialIssueItem({ ...valid, issuedQuantity: 0 }), /positive whole/);
  assert.match(validateMaterialIssueItem({ ...valid, issuedQuantity: 1.2 }), /positive whole/);
  assert.match(validateMaterialIssueItem({ ...valid, returnedQuantity: 1 }), /after the issue/);
  assert.match(validateMaterialIssueItem(null), /valid material issue line/);
});

test("material issue ledger inserts support both migrated and line-snapshot schemas", () => {
  const transaction = {
    itemId: 12, warehouseId: 3, transactionType: "Issue", quantity: 4, unitPrice: 500,
    createdBy: 1, inventoryUnitId: 8, inventoryUnitsPerUnit: 2,
    inventoryTrackingStatus: "Tracked", inventoryQuantity: 8,
  };
  const current = buildMaterialIssueTransactionInsert(transaction, true);
  assert.match(current.sql, /inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, inventoryQuantity/);
  assert.deepEqual(current.values, [12, 8, 2, "Tracked", 8, 3, "Issue", 4, 500, 1]);

  const lineSnapshotFallback = buildMaterialIssueTransactionInsert(transaction, false);
  assert.doesNotMatch(lineSnapshotFallback.sql, /inventoryUnitId|inventoryQuantity/);
  assert.deepEqual(lineSnapshotFallback.values, [12, 3, "Issue", 4, 500, 1]);
});

test("material issue list supports schemas without the ledger quantity column", async () => {
  const originalExecute = pool.execute;
  const statements = [];
  pool.execute = async (sql) => {
    statements.push(sql);
    if (statements.length === 1) {
      return [[
        ...["issueId", "customerId", "issueDate", "status", "balance", "createdBy"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue", COLUMN_NAME })),
        ...["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue_item", COLUMN_NAME })),
      ], []];
    }
    return [[{
      issueId: 9,
      customerId: 4,
      customerName: "Test Customer",
      outstandingQuantity: "3",
      balance: "1200.00",
      createdByName: "owner",
      dataCompleteness: "legacy-read-only",
    }], []];
  };

  let body;
  let forwardedError;
  try {
    await listMaterialIssues({ query: {} }, { json(value) { body = value; return this; } }, (error) => { forwardedError = error; });
    assert.equal(forwardedError, undefined);
    assert.equal(statements.length, 2);
    assert.match(statements[1], /SUM\(mii\.balanceQuantity\)/);
    assert.equal(body.issues[0].outstandingQuantity, "3");
    assert.equal(body.issues[0].dataCompleteness, "legacy-read-only");
  } finally {
    pool.execute = originalExecute;
  }
});

test("material issue schema adapter distinguishes the verified legacy shape from partial schemas", async () => {
  const legacy = [
    ...["issueId", "customerId", "issueDate", "status", "balance", "createdBy"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue", COLUMN_NAME })),
    ...["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue_item", COLUMN_NAME })),
  ];
  assert.equal(await inspectMaterialIssueCompatibility({ execute: async () => [legacy] }), "legacy-read-only");
  assert.equal(await inspectMaterialIssueCompatibility({ execute: async () => [[...legacy, { TABLE_NAME: "material_issue_item", COLUMN_NAME: "warehouseId" }]] }), "unsupported");
});

test("legacy material issue detail exposes known history and marks missing attribution unavailable", async () => {
  const originalExecute = pool.execute;
  const legacy = [
    ...["issueId", "customerId", "issueDate", "status", "balance", "createdBy"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue", COLUMN_NAME })),
    ...["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue_item", COLUMN_NAME })),
  ];
  pool.execute = async (sql) => {
    if (sql.includes("information_schema.COLUMNS")) return [legacy];
    if (sql.includes("FROM material_issue mi")) return [[{ issueId: 12, customerId: 4, customerName: "Fixture", status: "Issued", balance: "900.00", outstandingQuantity: "2" }]];
    return [[{ itemId: 55, legacyLineId: 55, issueId: 12, productId: 7, productName: "Pipe", productUnitId: 3, unit: "Piece", issuedQuantity: 4, returnedQuantity: 2, balanceQuantity: 2 }]];
  };
  let body;
  try {
    await getMaterialIssue({ params: { id: "12" } }, { json(value) { body = value; return this; } }, (error) => { throw error; });
    assert.equal(body.issue.dataCompleteness, "legacy-read-only");
    assert.equal(body.issue.items[0].warehouseId, null);
    assert.equal(body.issue.items[0].unitPrice, null);
    assert.equal(body.issue.payments, null);
  } finally {
    pool.execute = originalExecute;
  }
});

test("legacy material issue creation is blocked before starting a transaction", async () => {
  const originalGetConnection = pool.getConnection;
  const legacy = [
    ...["issueId", "customerId", "issueDate", "status", "balance", "createdBy"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue", COLUMN_NAME })),
    ...["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"].map((COLUMN_NAME) => ({ TABLE_NAME: "material_issue_item", COLUMN_NAME })),
  ];
  let began = false;
  pool.getConnection = async () => ({
    execute: async () => [legacy],
    beginTransaction: async () => { began = true; },
    rollback: async () => {},
    release() {},
  });
  let forwardedError;
  try {
    await createMaterialIssue({ body: {}, user: { userId: 1 }, get: () => null }, {
      status() { return this; },
      json() { return this; },
    }, (error) => { forwardedError = error; });
    assert.equal(began, false);
    assert.equal(forwardedError.statusCode, 409);
    assert.match(forwardedError.message, /legacy schema and is read-only/);
  } finally {
    pool.getConnection = originalGetConnection;
  }
});
