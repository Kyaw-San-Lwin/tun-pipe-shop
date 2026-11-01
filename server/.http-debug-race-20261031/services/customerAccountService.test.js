import assert from "node:assert/strict";
import test from "node:test";
import pool from "../config/db.js";
import { getAllOutstandingBalances } from "./customerAccountService.js";

test("outstanding balances work on schemas without the material-issue allocation table", async () => {
  const originalExecute = pool.execute;
  const statements = [];
  pool.execute = async (sql) => {
    statements.push(sql);
    if (statements.length === 1) {
      const error = new Error("Table 'tun_pipe_shop.material_issue_payment_allocation' doesn't exist");
      error.code = "ER_NO_SUCH_TABLE";
      throw error;
    }
    return [[{
      customerId: 7,
      customerName: "Test Customer",
      customerType: "Wholesale",
      totalSales: "1000.00",
      totalPayments: "250.00",
      totalReturns: "0.00",
      outstandingBalance: "750.00",
    }], []];
  };

  try {
    const customers = await getAllOutstandingBalances();
    assert.equal(statements.length, 2);
    assert.match(statements[0], /material_issue_payment_allocation/);
    assert.doesNotMatch(statements[1], /material_issue_payment_allocation/);
    assert.equal(customers[0].outstandingBalance, 750);
  } finally {
    pool.execute = originalExecute;
  }
});
