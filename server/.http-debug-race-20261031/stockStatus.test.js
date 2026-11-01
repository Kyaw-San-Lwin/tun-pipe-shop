import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateTwoLevelStatus } from "../src/utils/inventorySql.js";

describe("calculateTwoLevelStatus", () => {
  it("SCENARIO 1: Total OK + Main Shop OK -> Normal", () => {
    const result = calculateTwoLevelStatus(100, 50, 20, 10, 80);
    assert.strictEqual(result.totalStatus, "Total Stock OK");
    assert.strictEqual(result.mainShopStatus, "Main Shop OK");
    assert.strictEqual(result.combinedStatus, "Normal");
  });

  it("SCENARIO 2: Total OK + Main Shop needs replenish -> Replenish Main Shop", () => {
    const result = calculateTwoLevelStatus(85, 50, 5, 10, 80);
    assert.strictEqual(result.totalStatus, "Total Stock OK");
    assert.strictEqual(result.mainShopStatus, "Replenish Main Shop");
    assert.strictEqual(result.combinedStatus, "Replenish Main Shop");
  });

  it("SCENARIO 3: Low total + Main Shop needs replenish -> Low Total + Replenish", () => {
    const result = calculateTwoLevelStatus(25, 30, 5, 10, 20);
    assert.strictEqual(result.totalStatus, "Low Total Stock");
    assert.strictEqual(result.mainShopStatus, "Replenish Main Shop");
    assert.strictEqual(result.combinedStatus, "Low Total Stock + Replenish Main Shop");
  });

  it("SCENARIO 4: Low total + Main Shop OK -> Low Total Stock", () => {
    const result = calculateTwoLevelStatus(25, 30, 25, 10, 0);
    assert.strictEqual(result.totalStatus, "Low Total Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop OK");
    assert.strictEqual(result.combinedStatus, "Low Total Stock");
  });

  it("SCENARIO 5: Out of stock (all zero)", () => {
    const result = calculateTwoLevelStatus(0, 30, 0, 10, 0);
    assert.strictEqual(result.totalStatus, "Out of Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop Out");
    assert.strictEqual(result.combinedStatus, "Out of Stock");
  });

  it("SCENARIO 6: Main Shop low with no warehouse stock -> Main Shop Low No Warehouse Stock", () => {
    const result = calculateTwoLevelStatus(5, 30, 5, 10, 0);
    assert.strictEqual(result.totalStatus, "Low Total Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop Low No Warehouse Stock");
    assert.strictEqual(result.combinedStatus, "Low Total Stock + Main Shop Low");
  });

  it("Main Shop exactly at reorder level triggers replenish (when warehouse has stock)", () => {
    const result = calculateTwoLevelStatus(100, 50, 10, 10, 90);
    assert.strictEqual(result.mainShopStatus, "Replenish Main Shop");
    assert.strictEqual(result.combinedStatus, "Replenish Main Shop");
  });

  it("Main Shop below reorder level with zero warehouse stock -> Main Shop Low", () => {
    const result = calculateTwoLevelStatus(5, 50, 2, 10, 0);
    assert.strictEqual(result.totalStatus, "Low Total Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop Low");
    assert.strictEqual(result.combinedStatus, "Low Total Stock + Main Shop Low");
  });

  it("Total exactly at reorder level -> Low Total Stock", () => {
    const result = calculateTwoLevelStatus(50, 50, 50, 10, 0);
    assert.strictEqual(result.totalStatus, "Low Total Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop OK");
    assert.strictEqual(result.combinedStatus, "Low Total Stock");
  });

  it("Handles null/undefined inputs gracefully", () => {
    const result = calculateTwoLevelStatus(null, null, null, null, null);
    assert.strictEqual(result.totalStatus, "Out of Stock");
    assert.strictEqual(result.mainShopStatus, "Main Shop Out");
    assert.strictEqual(result.combinedStatus, "Out of Stock");
  });

  it("Handles string number inputs", () => {
    const result = calculateTwoLevelStatus("80", "50", "25", "20", "55");
    assert.strictEqual(result.totalStatus, "Total Stock OK");
    assert.strictEqual(result.mainShopStatus, "Main Shop OK");
    assert.strictEqual(result.combinedStatus, "Normal");
  });

  it("High total stock, main shop at 0, warehouse has stock -> Main Shop Out", () => {
    const result = calculateTwoLevelStatus(100, 50, 0, 10, 100);
    assert.strictEqual(result.totalStatus, "Total Stock OK");
    assert.strictEqual(result.mainShopStatus, "Main Shop Out");
    assert.strictEqual(result.combinedStatus, "Replenish Main Shop");
  });

  it("Zero reorder levels with positive stock -> all OK", () => {
    const result = calculateTwoLevelStatus(100, 0, 50, 0, 50);
    assert.strictEqual(result.totalStatus, "Total Stock OK");
    assert.strictEqual(result.mainShopStatus, "Main Shop OK");
    assert.strictEqual(result.combinedStatus, "Normal");
  });

  it("Main Shop out with warehouse stock available -> combined shows Replenish", () => {
    const result = calculateTwoLevelStatus(30, 10, 0, 10, 30);
    assert.strictEqual(result.combinedStatus, "Replenish Main Shop");
  });

  it("Both low with warehouse stock -> Low Total + Replenish", () => {
    const result = calculateTwoLevelStatus(20, 30, 5, 10, 15);
    assert.strictEqual(result.combinedStatus, "Low Total Stock + Replenish Main Shop");
  });
});
