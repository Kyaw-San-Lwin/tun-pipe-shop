import { describe, it } from "node:test";
import assert from "node:assert";
import { getOutstandingBalance, getCustomerSummary, getPurchaseHistory, getPaymentHistory, getAccountStatement, getOutstandingVouchers, getVoucherPaymentBreakdown } from "./services/customerAccountService.js";

describe("getOutstandingBalance", () => {
  it("returns 0 for invalid customerId", async () => {
    const result = await getOutstandingBalance(null);
    assert.strictEqual(result, 0);
  });

  it("returns 0 for non-positive customerId", async () => {
    const result = await getOutstandingBalance(0);
    assert.strictEqual(result, 0);
  });
});

describe("getCustomerSummary", () => {
  it("returns null for invalid customerId", async () => {
    const result = await getCustomerSummary(null);
    assert.strictEqual(result, null);
  });

  it("returns null for non-positive customerId", async () => {
    const result = await getCustomerSummary(0);
    assert.strictEqual(result, null);
  });
});

describe("getPurchaseHistory", () => {
  it("returns empty result for invalid customerId", async () => {
    const result = await getPurchaseHistory(null);
    assert.deepStrictEqual(result.purchases, []);
    assert.strictEqual(result.pagination.totalItems, 0);
  });
});

describe("getPaymentHistory", () => {
  it("returns empty result for invalid customerId", async () => {
    const result = await getPaymentHistory(null);
    assert.deepStrictEqual(result.payments, []);
    assert.strictEqual(result.pagination.totalItems, 0);
  });
});

describe("getAccountStatement", () => {
  it("returns empty result for invalid customerId", async () => {
    const result = await getAccountStatement(null);
    assert.deepStrictEqual(result.statement, []);
    assert.strictEqual(result.pagination.totalItems, 0);
  });
});

describe("getOutstandingVouchers", () => {
  it("returns empty array for invalid customerId", async () => {
    const result = await getOutstandingVouchers(null);
    assert.deepStrictEqual(result, []);
  });
});

describe("getVoucherPaymentBreakdown", () => {
  it("returns null for invalid saleId", async () => {
    const result = await getVoucherPaymentBreakdown(null);
    assert.strictEqual(result, null);
  });

  it("returns null for non-positive saleId", async () => {
    const result = await getVoucherPaymentBreakdown(0);
    assert.strictEqual(result, null);
  });
});
