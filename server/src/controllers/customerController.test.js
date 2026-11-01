import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pool from "../config/db.js";
import { listCustomers } from "./customerController.js";

async function invoke(t, query, responses = []) {
  const statements = [];
  t.mock.method(pool, "execute", async (sql, values) => {
    statements.push({ sql: String(sql), values });
    return responses[statements.length - 1] ?? [[]];
  });
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  let nextError;
  await listCustomers({ query }, res, (error) => { nextError = error; });
  if (nextError) throw nextError;
  return { ...result, statements };
}

describe("customer list pagination for entity selectors", () => {
  it("keeps optional legacy list behavior and paginates searched customers when requested", async (t) => {
    const result = await invoke(t, { search: "ABC", page: "2", pageSize: "10" }, [
      [[{ totalItems: 25 }]],
      [[{ customerId: 11, customerName: "ABC Construction" }]],
    ]);

    assert.strictEqual(result.statusCode, 200);
    assert.strictEqual(result.body.pagination.totalItems, 25);
    assert.strictEqual(result.body.pagination.totalPages, 3);
    assert.deepStrictEqual(result.body.customers, [{ customerId: 11, customerName: "ABC Construction" }]);
    assert.match(result.statements[0].sql, /PARTITION BY CASE WHEN phone IS NULL OR TRIM\(phone\) = '' THEN CONCAT\('customer:', customerId\) ELSE phone END/);
    assert.deepStrictEqual(result.statements[0].values, ["%ABC%", "%ABC%"]);
    assert.match(result.statements[1].sql, /ORDER BY customerName LIMIT \? OFFSET \?$/);
    assert.deepStrictEqual(result.statements[1].values, ["%ABC%", "%ABC%", 10, 10]);
  });

  it("rejects invalid page sizes before querying", async (t) => {
    const result = await invoke(t, { page: "1", pageSize: "101" });
    assert.strictEqual(result.statusCode, 400);
    assert.deepStrictEqual(result.statements, []);
  });
});
