import assert from "node:assert/strict";
import test from "node:test";
import pool from "../config/db.js";
import {
  procurementStatusTransitions,
  updateExternalProcurementStatus,
} from "./externalProcurementController.js";

test("external procurement status transitions follow the approval lifecycle", () => {
  assert.deepEqual(procurementStatusTransitions("Requested"), ["Approved", "Rejected", "Cancelled"]);
  assert.deepEqual(procurementStatusTransitions("Approved"), ["Fulfilled", "Cancelled"]);
  assert.deepEqual(procurementStatusTransitions("Fulfilled"), []);
});

test("external procurement status update locks the row and commits an allowed change", async (t) => {
  const originalGetConnection = pool.getConnection;
  const statements = [];
  const connection = {
    async beginTransaction() { statements.push("BEGIN"); },
    async execute(sql, values) {
      statements.push({ sql, values });
      if (sql.startsWith("SELECT")) return [[{ procurementId: 15, status: "Requested" }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() { statements.push("COMMIT"); },
    async rollback() { statements.push("ROLLBACK"); },
    release() { statements.push("RELEASE"); },
  };
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  let body;
  let statusCode = 200;
  const response = {
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
  };
  await updateExternalProcurementStatus(
    { params: { id: "15" }, body: { status: "Approved" } },
    response,
    (error) => { throw error; },
  );

  assert.equal(statusCode, 200);
  assert.deepEqual(body, { procurementId: 15, status: "Approved" });
  assert.match(statements[1].sql, /FOR UPDATE/);
  assert.deepEqual(statements.at(-2), "COMMIT");
  assert.deepEqual(statements.at(-1), "RELEASE");
});

test("external procurement status update rejects changes from a final status", async (t) => {
  const originalGetConnection = pool.getConnection;
  let updates = 0;
  let rollbacks = 0;
  const connection = {
    async beginTransaction() {},
    async execute(sql) {
      if (sql.startsWith("SELECT")) return [[{ procurementId: 15, status: "Fulfilled" }], []];
      updates += 1;
      return [{ affectedRows: 1 }, []];
    },
    async commit() {},
    async rollback() { rollbacks += 1; },
    release() {},
  };
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  let body;
  let statusCode;
  const response = {
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
  };
  await updateExternalProcurementStatus(
    { params: { id: "15" }, body: { status: "Approved" } },
    response,
    (error) => { throw error; },
  );

  assert.equal(statusCode, 409);
  assert.match(body.message, /Cannot change procurement status/);
  assert.equal(updates, 0);
  assert.equal(rollbacks, 1);
});
