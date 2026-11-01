import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MOVEMENT_TYPES,
  validateMovementType,
  findInventoryRecord,
  getOrCreateInventoryRecord,
  createMovement,
  addStock,
  deductStock,
  adjustStock,
  transferStock,
  getTotalStock,
  getMaxReorderLevel,
  reconcileStock,
  getAllWarehouseReconciliation,
  resolveInventoryQuantity,
} from "../src/services/stockService.js";

function makeMockConnection(config = {}) {
  const {
    selectResult = null,
    movementResult = { insertId: 1 },
    updateResult = { affectedRows: 1 },
    totalResult = 0,
    maxReorderResult = 0,
    warehouseRows = [],
    calculatedQty = 0,
    shouldError = false,
    error = new Error("DB error"),
  } = config;

  const calls = [];

  const connection = {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (shouldError) throw error;

      if (sql.includes("INSERT INTO inventory_movement")) {
        return [movementResult];
      }
      if (sql.includes("INSERT INTO inventory")) {
        return [movementResult];
      }
      if (sql.includes("UPDATE inventory")) {
        return [updateResult];
      }
      if (sql.includes("AS total FROM inventory")) {
        return [[{ total: totalResult }]];
      }
      if (sql.includes("maxLevel")) {
        return [[{ maxLevel: maxReorderResult }]];
      }
      if (sql.includes("FROM warehouse w")) {
        return [warehouseRows];
      }
      if (sql.includes("calculatedQty") && sql.includes("inventory_movement")) {
        return [[{ calculatedQty: calculatedQty ?? 0 }]];
      }
      if (selectResult !== null) {
        return [selectResult];
      }
      return [[]];
    },
    getCalls: () => calls,
    clearCalls: () => {
      calls.length = 0;
    },
  };
  return connection;
}

function makeStatefulMockConnection(config = {}) {
  const calls = [];
  const state = {
    records: config.initialRecords || [],
    movements: [],
    inserts: [],
  };

  const connection = {
    execute: async (sql, params) => {
      calls.push({ sql, params });

      if (sql.includes("INSERT INTO inventory_movement")) {
        const movement = {
          movementId: state.movements.length + 1,
          inventoryId: params[0],
          productId: params[1],
          warehouseId: params[2],
          productUnitId: params[3],
          quantityDelta: params[4],
          quantityAfter: params[5],
          movementType: params[6],
          reason: params[7],
          createdBy: params[8],
        };
        state.movements.push(movement);
        return [{ insertId: movement.movementId }];
      }

      if (sql.includes("INSERT INTO inventory") && sql.includes("ON DUPLICATE KEY UPDATE")) {
        let record = state.records.find((r) => r.productId === params[0] && r.productUnitId === params[2] && r.warehouseId === params[1]);
        if (!record) {
          record = { inventoryId: state.records.length + 100, productId: params[0], warehouseId: params[1], productUnitId: params[2], quantity: 0, reorderLevel: 0, updatedBy: params[3] };
          state.records.push(record);
          state.inserts.push({ sql, params });
        }
        return [{ insertId: record.inventoryId }];
      }

      if (sql.includes("INSERT INTO inventory")) {
        const newRecord = {
          inventoryId: state.records.length + 100,
          productId: params[0],
          warehouseId: params[1],
          productUnitId: params[2],
          quantity: 0,
          reorderLevel: 0,
          updatedBy: params[3],
        };
        state.records.push(newRecord);
        state.inserts.push({ sql, params });
        return [{ insertId: newRecord.inventoryId }];
      }

      if (sql.includes("UPDATE inventory SET quantity")) {
        const targetId = params[2] !== undefined ? params[2] : params[1];
        const record = state.records.find((r) => r.inventoryId === targetId);
        if (record) {
          record.quantity = params[0];
          record.updatedBy = params[1];
        }
        return [{ affectedRows: 1 }];
      }

      if (sql.includes("SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId")) {
        const [productId, productUnitId, warehouseId] = params || [];
        const record = state.records.find(
          (r) => r.productId === productId && r.productUnitId === productUnitId && r.warehouseId === warehouseId,
        );
        return record ? [[record]] : [[]];
      }

      if (sql.includes("FROM inventory WHERE productId") && sql.includes("FOR UPDATE")) {
        const [productId, productUnitId, warehouseId] = params || [];
        const record = state.records.find((r) => r.productId === productId && r.productUnitId === productUnitId && r.warehouseId === warehouseId);
        return record ? [[record]] : [[]];
      }

      if (sql.includes("SELECT inventoryId FROM inventory WHERE productId")) {
        return [state.records.filter((r) => r.productId === params[0] && r.productUnitId === params[1] && r.warehouseId === params[2])];
      }

      if (sql.includes("FROM warehouse w")) {
        return [state.records];
      }

      if (sql.includes("AS total FROM inventory")) {
        const total = state.records
          .filter(
            (r) =>
              (params[0] === undefined || r.productId === params[0]) &&
              (params[1] === undefined || r.productUnitId === params[1]),
          )
          .reduce((sum, r) => sum + Number(r.quantity || 0), 0);
        return [[{ total }]];
      }

      if (sql.includes("maxLevel")) {
        return [[{ maxLevel: 0 }]];
      }

      if (sql.includes("calculatedQty") && sql.includes("inventory_movement")) {
        return [[{ calculatedQty: 0 }]];
      }

      if (sql.includes("SELECT i.inventoryId, i.quantity, i.warehouseId FROM inventory i WHERE i.productId") && sql.includes("FOR UPDATE")) {
        const [productId, productUnitId, warehouseId] = params;
        return [
          state.records
            .filter((r) => r.productId === productId && r.productUnitId === productUnitId && r.warehouseId === warehouseId && Number(r.quantity) > 0)
            .sort((a, b) => a.warehouseId - b.warehouseId),
        ];
      }

      if (sql.includes("SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId, i.quantity, pu.unitName")) {
        return state.records.filter((r) => r.inventoryId === params[0]);
      }

      return [[]];
    },
    getCalls: () => calls,
    clearCalls: () => {
      calls.length = 0;
    },
    getState: () => state,
  };
  return connection;
}

describe("resolveInventoryQuantity", () => {
  function policyConnection(policy) {
    return { execute: async () => [[policy]] };
  }

  it("uses the selected inventory unit as factor one", async () => {
    const snapshot = await resolveInventoryQuantity(policyConnection({
      inventoryTrackingStatus: "Tracked", inventoryUnitId: 10, inventoryUnitsPerUnit: null,
    }), { productId: 2, productUnitId: 10, quantity: 3 });
    assert.deepEqual(snapshot, {
      trackingStatus: "Tracked", inventoryUnitId: 10, inventoryUnitsPerUnit: 1, inventoryQuantity: 3,
    });
  });

  it("converts using the explicit product-specific factor", async () => {
    const snapshot = await resolveInventoryQuantity(policyConnection({
      inventoryTrackingStatus: "Tracked", inventoryUnitId: 10, inventoryUnitsPerUnit: 120,
    }), { productId: 2, productUnitId: 11, quantity: 0.5 });
    assert.equal(snapshot.inventoryUnitId, 10);
    assert.equal(snapshot.inventoryUnitsPerUnit, 120);
    assert.equal(snapshot.inventoryQuantity, 60);
  });

  it("rejects cross-unit stock changes without a verified conversion", async () => {
    await assert.rejects(
      resolveInventoryQuantity(policyConnection({
        inventoryTrackingStatus: "Tracked", inventoryUnitId: 10, inventoryUnitsPerUnit: null,
      }), { productId: 2, productUnitId: 11, quantity: 1 }),
      /No verified conversion/,
    );
  });

  it("does not resolve or create stock for an explicitly untracked product", async () => {
    const snapshot = await resolveInventoryQuantity(policyConnection({
      inventoryTrackingStatus: "Untracked", inventoryUnitId: null, inventoryUnitsPerUnit: null,
    }), { productId: 2, productUnitId: 11, quantity: 4 });
    assert.deepEqual(snapshot, {
      trackingStatus: "Untracked", inventoryUnitId: null, inventoryUnitsPerUnit: null, inventoryQuantity: null,
    });
  });

  it("rejects conversions that exceed inventory precision instead of rounding", async () => {
    await assert.rejects(
      resolveInventoryQuantity(policyConnection({
        inventoryTrackingStatus: "Tracked", inventoryUnitId: 10, inventoryUnitsPerUnit: 0.333333,
      }), { productId: 2, productUnitId: 11, quantity: 1 }),
      /0.001-unit precision/,
    );
  });

  it("preserves legacy same-unit behavior for unconfigured products", async () => {
    const snapshot = await resolveInventoryQuantity(policyConnection({
      inventoryTrackingStatus: "Unconfigured", inventoryUnitId: null, inventoryUnitsPerUnit: null,
    }), { productId: 2, productUnitId: 11, quantity: 1.5 });
    assert.equal(snapshot.trackingStatus, "Unconfigured");
    assert.equal(snapshot.inventoryUnitId, 11);
    assert.equal(snapshot.inventoryQuantity, 1.5);
  });
});

describe("validateMovementType", () => {
  it("accepts all valid movement types", () => {
    for (const type of MOVEMENT_TYPES) {
      assert.strictEqual(validateMovementType(type), true);
    }
  });

  it("rejects invalid movement types", () => {
    assert.strictEqual(validateMovementType("Invalid"), false);
    assert.strictEqual(validateMovementType("sale"), false);
    assert.strictEqual(validateMovementType(""), false);
    assert.strictEqual(validateMovementType(null), false);
  });
});

describe("MOVEMENT_TYPES export", () => {
  it("contains all 8 expected movement types", () => {
    assert.strictEqual(MOVEMENT_TYPES.length, 8);
    assert.ok(MOVEMENT_TYPES.includes("Initial Stock"));
    assert.ok(MOVEMENT_TYPES.includes("Purchase"));
    assert.ok(MOVEMENT_TYPES.includes("Sale"));
    assert.ok(MOVEMENT_TYPES.includes("Adjustment"));
    assert.ok(MOVEMENT_TYPES.includes("Transfer In"));
    assert.ok(MOVEMENT_TYPES.includes("Transfer Out"));
    assert.ok(MOVEMENT_TYPES.includes("Return"));
    assert.ok(MOVEMENT_TYPES.includes("Correction"));
  });
});

describe("findInventoryRecord", () => {
  it("returns inventory record when found", async () => {
    const mockRecord = { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 100, reorderLevel: 50, unit: "PCS" };
    const conn = makeMockConnection({ selectResult: [mockRecord] });
    const result = await findInventoryRecord(conn, 1, 1, 1);
    assert.deepStrictEqual(result, mockRecord);
  });

  it("returns null when no record found", async () => {
    const conn = makeMockConnection({ selectResult: [] });
    const result = await findInventoryRecord(conn, 1, 1, 1);
    assert.strictEqual(result, null);
  });

  it("passes correct parameters to query", async () => {
    const conn = makeMockConnection({ selectResult: [] });
    await findInventoryRecord(conn, 10, 20, 30);
    const call = conn.getCalls()[0];
    assert.strictEqual(call.params[0], 10);
    assert.strictEqual(call.params[1], 20);
    assert.strictEqual(call.params[2], 30);
  });
});

describe("getOrCreateInventoryRecord", () => {
  it("returns existing record when found without creating new", async () => {
    const mockRecord = { inventoryId: 5, productId: 1, productUnitId: 1, warehouseId: 2, quantity: 50 };
    const conn = makeMockConnection({ selectResult: [mockRecord] });
    const result = await getOrCreateInventoryRecord(conn, 1, 1, 2, 99);
    assert.strictEqual(result.inventoryId, 5);
    const insertCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory"));
    assert.strictEqual(insertCall, undefined);
  });

  it("creates new record when not found, then returns it", async () => {
    const conn = makeStatefulMockConnection({ initialRecords: [] });
    const result = await getOrCreateInventoryRecord(conn, 1, 1, 2, 99);
    assert.ok(conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory")));
    assert.ok(result.inventoryId);
    assert.strictEqual(result.quantity, 0);
  });
});

describe("createMovement", () => {
  it("inserts movement with correct fields", async () => {
    const conn = makeMockConnection();
    await createMovement(conn, {
      inventoryId: 1,
      productId: 2,
      warehouseId: 3,
      productUnitId: 4,
      quantityDelta: 10,
      quantityAfter: 110,
      movementType: "Purchase",
      reason: "Test receipt",
      createdBy: 5,
    });
    const calls = conn.getCalls();
    const insertCall = calls.find((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.ok(insertCall);
    assert.strictEqual(insertCall.params[0], 1);
    assert.strictEqual(insertCall.params[1], 2);
    assert.strictEqual(insertCall.params[2], 3);
    assert.strictEqual(insertCall.params[3], 4);
    assert.strictEqual(insertCall.params[4], 10);
    assert.strictEqual(insertCall.params[5], 110);
    assert.strictEqual(insertCall.params[6], "Purchase");
    assert.strictEqual(insertCall.params[7], "Test receipt");
    assert.strictEqual(insertCall.params[8], 5);
  });

  it("truncates empty reason to null", async () => {
    const conn = makeMockConnection();
    await createMovement(conn, {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantityDelta: 5,
      quantityAfter: 5,
      movementType: "Adjustment",
      reason: "   ",
      createdBy: 1,
    });
    const call = conn.getCalls()[0];
    assert.strictEqual(call.params[7], null);
  });

  it("rejects invalid movement type", async () => {
    const conn = makeMockConnection();
    await assert.rejects(
      () =>
        createMovement(conn, {
          inventoryId: 1,
          productId: 1,
          warehouseId: 1,
          productUnitId: 1,
          quantityDelta: 5,
          quantityAfter: 5,
          movementType: "Bogus",
          reason: "",
          createdBy: 1,
        }),
      /Invalid movement type: Bogus/,
    );
  });

  it("handles null reason", async () => {
    const conn = makeMockConnection();
    await createMovement(conn, {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantityDelta: 5,
      quantityAfter: 5,
      movementType: "Adjustment",
      reason: null,
      createdBy: 1,
    });
    const call = conn.getCalls()[0];
    assert.strictEqual(call.params[7], null);
  });

  it("handles undefined reason", async () => {
    const conn = makeMockConnection();
    await createMovement(conn, {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantityDelta: 5,
      quantityAfter: 5,
      movementType: "Adjustment",
      createdBy: 1,
    });
    const call = conn.getCalls()[0];
    assert.strictEqual(call.params[7], null);
  });
});

describe("addStock", () => {
  it("adds quantity to existing inventory record", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [{ inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 10, reorderLevel: 5 }],
    });
    const result = await addStock(conn, {
      productId: 1,
      productUnitId: 1,
      warehouseId: 1,
      quantity: 5,
      movementType: "Purchase",
      reason: "Receipt",
      createdBy: 1,
    });
    assert.strictEqual(result.quantity, 15);
    const updateCall = conn.getCalls().find((c) => c.sql.includes("UPDATE inventory SET quantity"));
    assert.ok(updateCall);
    assert.strictEqual(updateCall.params[0], 15);
    assert.ok(conn.getCalls().some((call) => call.sql.includes("ON DUPLICATE KEY UPDATE")));
    assert.ok(conn.getCalls().some((call) => call.sql.includes("FOR UPDATE") && call.sql.includes("FROM inventory WHERE productId")));
  });

  it("creates new inventory when none exists", async () => {
    const conn = makeStatefulMockConnection({ initialRecords: [] });
    const result = await addStock(conn, {
      productId: 1,
      productUnitId: 1,
      warehouseId: 1,
      quantity: 10,
      movementType: "Initial Stock",
      reason: "Initial",
      createdBy: 1,
    });
    const insertCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory"));
    assert.ok(insertCall);
    assert.strictEqual(result.quantity, 10);
  });

  it("rejects zero quantity", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [{ inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 10, reorderLevel: 5 }],
    });
    await assert.rejects(
      addStock(conn, {
        productId: 1,
        productUnitId: 1,
        warehouseId: 1,
        quantity: 0,
        movementType: "Purchase",
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects negative quantity", async () => {
    const conn = makeStatefulMockConnection({ initialRecords: [] });
    await assert.rejects(
      addStock(conn, {
        productId: 1,
        productUnitId: 1,
        warehouseId: 1,
        quantity: -5,
        movementType: "Purchase",
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects non-integer quantity", async () => {
    const conn = makeStatefulMockConnection({ initialRecords: [] });
    await assert.rejects(
      addStock(conn, {
        productId: 1,
        productUnitId: 1,
        warehouseId: 1,
        quantity: 1.5,
        movementType: "Purchase",
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("creates movement record with correct quantityAfter", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [{ inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 20, reorderLevel: 5 }],
    });
    await addStock(conn, {
      productId: 1,
      productUnitId: 1,
      warehouseId: 1,
      quantity: 7,
      movementType: "Purchase",
      reason: "Receipt",
      createdBy: 1,
    });
    const movementCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.ok(movementCall);
    assert.strictEqual(movementCall.params[4], 7);
    assert.strictEqual(movementCall.params[5], 27);
  });

  it("defaults to Purchase movementType when not specified", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [{ inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 0, reorderLevel: 5 }],
    });
    await addStock(conn, {
      productId: 1,
      productUnitId: 1,
      warehouseId: 1,
      quantity: 5,
      createdBy: 1,
    });
    const movementCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.strictEqual(movementCall.params[6], "Purchase");
  });

  it("uses null createdBy when not provided", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [{ inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 0, reorderLevel: 5 }],
    });
    await addStock(conn, {
      productId: 1,
      productUnitId: 1,
      warehouseId: 1,
      quantity: 5,
      movementType: "Purchase",
      reason: "test",
    });
    const movementCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.strictEqual(movementCall.params[8], null);
  });
});

describe("deductStock", () => {
  function makeDeductMock(records) {
    const calls = [];
    const conn = {
      execute: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes("INSERT INTO inventory_movement")) return [{ insertId: calls.length }];
        if (sql.includes("UPDATE inventory SET quantity")) return [{ affectedRows: 1 }];
        if (sql.includes("SELECT i.inventoryId, i.quantity") && sql.includes("FOR UPDATE")) {
          return [records || []];
        }
        return [[]];
      },
      getCalls: () => calls,
      clearCalls: () => {
        calls.length = 0;
      },
    };
    return conn;
  }

  it("deducts from a single warehouse when targetWarehouseId provided", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 50 },
    ];
    const conn = makeDeductMock(records);
    const result = await deductStock(conn, {
      productId: 1,
      productUnitId: 1,
      quantity: 20,
      movementType: "Sale",
      reason: "Sale #1",
      createdBy: 1,
      targetWarehouseId: 10,
    });
    assert.strictEqual(result.totalDeducted, 20);
    assert.strictEqual(result.movements[0].quantityDelta, -20);
    assert.strictEqual(result.movements[0].quantityAfter, 30);
  });

  it("throws stockError when insufficient stock in target warehouse", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 10 },
    ];
    const conn = makeDeductMock(records);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 20,
        movementType: "Sale",
        reason: "Sale #1",
        createdBy: 1,
        targetWarehouseId: 10,
      }),
      /Insufficient stock/,
    );
  });

  it("throws stockError with correct statusCode on insufficient stock", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 5 },
    ];
    const conn = makeDeductMock(records);
    try {
      await deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 100,
        movementType: "Sale",
        reason: "Sale #2",
        createdBy: 1,
        targetWarehouseId: 10,
      });
      assert.fail("Should have thrown");
    } catch (error) {
      assert.strictEqual(error.statusCode, 400);
      assert.strictEqual(error.stockError, true);
    }
  });

  it("deducts FIFO across multiple warehouses when no target specified", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 30 },
      { inventoryId: 2, productId: 1, productUnitId: 1, warehouseId: 20, quantity: 40 },
    ];
    const conn = makeDeductMock(records);
    const result = await deductStock(conn, {
      productId: 1,
      productUnitId: 1,
      quantity: 50,
      movementType: "Sale",
      reason: "Sale #3",
      createdBy: 1,
    });
    assert.strictEqual(result.totalDeducted, 50);
    assert.strictEqual(result.movements.length, 2);
    assert.strictEqual(result.movements[0].quantityDelta, -30);
    assert.strictEqual(result.movements[0].quantityAfter, 0);
    assert.strictEqual(result.movements[1].quantityDelta, -20);
    assert.strictEqual(result.movements[1].quantityAfter, 20);
  });

  it("rejects zero quantity", async () => {
    const conn = makeDeductMock([]);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 0,
        movementType: "Sale",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects negative quantity", async () => {
    const conn = makeDeductMock([]);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: -5,
        movementType: "Sale",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects non-integer quantity", async () => {
    const conn = makeDeductMock([]);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 1.5,
        movementType: "Sale",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects invalid movement type", async () => {
    const conn = makeDeductMock([]);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 5,
        movementType: "Transfer",
        createdBy: 1,
      }),
      /Invalid movement type/,
    );
  });

  it("throws when no stock available at all", async () => {
    const conn = makeDeductMock([]);
    await assert.rejects(
      deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 10,
        movementType: "Sale",
        createdBy: 1,
      }),
      /Insufficient stock/,
    );
  });

  it("skips zero-quantity records and deducts from next", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 0 },
      { inventoryId: 2, productId: 1, productUnitId: 1, warehouseId: 20, quantity: 30 },
    ];
    const conn = makeDeductMock(records);
    const result = await deductStock(conn, {
      productId: 1,
      productUnitId: 1,
      quantity: 10,
      movementType: "Sale",
      createdBy: 1,
    });
    assert.strictEqual(result.totalDeducted, 10);
    assert.strictEqual(result.movements.length, 1);
    assert.strictEqual(result.movements[0].inventoryId, 2);
    assert.strictEqual(result.movements[0].quantityAfter, 20);
  });

  it("deducts exact amount when requesting full stock", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 15 },
    ];
    const conn = makeDeductMock(records);
    const result = await deductStock(conn, {
      productId: 1,
      productUnitId: 1,
      quantity: 15,
      movementType: "Sale",
      reason: "Full stock",
      createdBy: 1,
      targetWarehouseId: 10,
    });
    assert.strictEqual(result.movements[0].quantityAfter, 0);
    assert.strictEqual(result.totalDeducted, 15);
  });

  it("creates stockError with descriptive message about available amount", async () => {
    const records = [
      { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 8 },
    ];
    const conn = makeDeductMock(records);
    try {
      await deductStock(conn, {
        productId: 1,
        productUnitId: 1,
        quantity: 20,
        movementType: "Sale",
        reason: "test",
        createdBy: 1,
        targetWarehouseId: 10,
      });
      assert.fail("Should have thrown");
    } catch (error) {
      assert.match(error.message, /Insufficient stock.*Requested: 20.*Available: 8/);
    }
  });
});

describe("adjustStock", () => {
  function makeAdjustMock(record) {
    const calls = [];
    const conn = {
      execute: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes("INSERT INTO inventory_movement")) return [{ insertId: calls.length }];
        if (sql.includes("UPDATE inventory SET quantity")) return [{ affectedRows: 1 }];
        if (sql.includes("SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId, i.quantity, pu.unitName")) {
          return record ? [[record]] : [[]];
        }
        return [[]];
      },
      getCalls: () => calls,
      clearCalls: () => {
        calls.length = 0;
      },
    };
    return conn;
  }

  it("applies positive delta and creates movement", async () => {
    const mockRecord = {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantity: 50,
      unit: "PCS",
    };
    const conn = makeAdjustMock(mockRecord);
    const result = await adjustStock(conn, {
      inventoryId: 1,
      quantityDelta: 25,
      movementType: "Adjustment",
      reason: "Stocktake",
      createdBy: 1,
    });
    assert.strictEqual(result.quantity, 75);
  });

  it("applies negative delta and creates movement", async () => {
    const mockRecord = {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantity: 50,
      unit: "PCS",
    };
    const conn = makeAdjustMock(mockRecord);
    const result = await adjustStock(conn, {
      inventoryId: 1,
      quantityDelta: -20,
      movementType: "Adjustment",
      reason: "Damaged goods",
      createdBy: 1,
    });
    assert.strictEqual(result.quantity, 30);
  });

  it("throws stockError when result would be negative", async () => {
    const mockRecord = {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantity: 10,
      unit: "PCS",
    };
    const conn = makeAdjustMock(mockRecord);
    await assert.rejects(
      adjustStock(conn, {
        inventoryId: 1,
        quantityDelta: -15,
        movementType: "Adjustment",
        reason: "Too much",
        createdBy: 1,
      }),
      /Stock movement would reduce quantity below zero/,
    );
  });

  it("throws when inventory record not found", async () => {
    const conn = makeAdjustMock(null);
    await assert.rejects(
      adjustStock(conn, {
        inventoryId: 999,
        quantityDelta: 5,
        movementType: "Adjustment",
        reason: "test",
        createdBy: 1,
      }),
      /Inventory record not found/,
    );
  });

  it("rejects zero quantityDelta", async () => {
    const conn = makeAdjustMock({ inventoryId: 1, quantity: 10 });
    await assert.rejects(
      adjustStock(conn, {
        inventoryId: 1,
        quantityDelta: 0,
        movementType: "Adjustment",
        reason: "test",
        createdBy: 1,
      }),
      /Quantity delta must be a non-zero integer/,
    );
  });

  it("defaults to Correction movementType when not specified", async () => {
    const mockRecord = {
      inventoryId: 1,
      productId: 1,
      warehouseId: 1,
      productUnitId: 1,
      quantity: 10,
      unit: "PCS",
    };
    const conn = makeAdjustMock(mockRecord);
    await adjustStock(conn, {
      inventoryId: 1,
      quantityDelta: 5,
      reason: "test",
      createdBy: 1,
    });
    const movementCall = conn.getCalls().find((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.strictEqual(movementCall.params[6], "Correction");
  });

  it("rejects invalid movement type", async () => {
    const conn = makeAdjustMock({ inventoryId: 1, quantity: 10 });
    await assert.rejects(
      adjustStock(conn, {
        inventoryId: 1,
        quantityDelta: 5,
        movementType: "Transfer",
        reason: "test",
        createdBy: 1,
      }),
      /Invalid movement type/,
    );
  });
});

describe("transferStock", () => {
  function makeTransferMock(config = {}) {
    const {
      fromRecord = { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 100, reorderLevel: 5 },
      toRecord = { inventoryId: 2, productId: 1, productUnitId: 1, warehouseId: 20, quantity: 30, reorderLevel: 5 },
    } = config;

    const calls = [];
    const conn = {
      execute: async (sql, params) => {
        calls.push({ sql, params });

        if (sql.includes("INSERT INTO inventory_movement")) {
          return [{ insertId: calls.length }];
        }
        if (sql.includes("INSERT INTO inventory (productId, warehouseId, productUnitId")) {
          return [{ affectedRows: 0 }];
        }
        if (sql.includes("UPDATE inventory SET quantity")) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes("SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId")) {
          const warehouseId = params[2];
          if (warehouseId === 10) return [[fromRecord]];
          if (warehouseId === 20) return [[toRecord]];
          return [[]];
        }
        if (sql.includes("SELECT inventoryId FROM inventory WHERE productId")) {
          const warehouseId = params[2];
          if (warehouseId === 10) return [[fromRecord]];
          if (warehouseId === 20) return [[toRecord]];
          return [[]];
        }
        if (sql.includes("SELECT i.inventoryId, i.quantity") && sql.includes("FOR UPDATE")) {
          return [[fromRecord]];
        }
        if (sql.includes("SELECT inventoryId, productId, warehouseId, productUnitId, quantity, reorderLevel") && sql.includes("FOR UPDATE")) {
          return [[fromRecord, toRecord]];
        }
        return [[]];
      },
      getCalls: () => calls,
      clearCalls: () => {
        calls.length = 0;
      },
    };
    return conn;
  }

  it("rejects same source and destination warehouse", async () => {
    const conn = makeTransferMock();
    await assert.rejects(
      transferStock(conn, {
        productId: 1,
        productUnitId: 1,
        fromWarehouseId: 10,
        toWarehouseId: 10,
        quantity: 5,
        reason: "test",
        createdBy: 1,
      }),
      /Source and destination warehouses must differ/,
    );
  });

  it("throws when source warehouse has insufficient stock", async () => {
    const conn = makeTransferMock({
      fromRecord: { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 10, reorderLevel: 5 },
    });
    await assert.rejects(
      transferStock(conn, {
        productId: 1,
        productUnitId: 1,
        fromWarehouseId: 10,
        toWarehouseId: 20,
        quantity: 50,
        reason: "test",
        createdBy: 1,
      }),
      /Insufficient stock in source warehouse/,
    );
  });

  it("rejects zero quantity", async () => {
    const conn = makeTransferMock();
    await assert.rejects(
      transferStock(conn, {
        productId: 1,
        productUnitId: 1,
        fromWarehouseId: 10,
        toWarehouseId: 20,
        quantity: 0,
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects negative quantity", async () => {
    const conn = makeTransferMock();
    await assert.rejects(
      transferStock(conn, {
        productId: 1,
        productUnitId: 1,
        fromWarehouseId: 10,
        toWarehouseId: 20,
        quantity: -5,
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("rejects non-integer quantity", async () => {
    const conn = makeTransferMock();
    await assert.rejects(
      transferStock(conn, {
        productId: 1,
        productUnitId: 1,
        fromWarehouseId: 10,
        toWarehouseId: 20,
        quantity: 1.5,
        reason: "test",
        createdBy: 1,
      }),
      /Quantity must be a positive integer/,
    );
  });

  it("successfully transfers reducing from and increasing to", async () => {
    const conn = makeTransferMock();
    const result = await transferStock(conn, {
      productId: 1,
      productUnitId: 1,
      fromWarehouseId: 10,
      toWarehouseId: 20,
      quantity: 40,
      reason: "Stock redistribution",
      createdBy: 1,
    });
    assert.strictEqual(result.from.quantity, 60);
    assert.strictEqual(result.to.quantity, 70);
  });

  it("creates both Transfer Out and Transfer In movements", async () => {
    const conn = makeTransferMock();
    await transferStock(conn, {
      productId: 1,
      productUnitId: 1,
      fromWarehouseId: 10,
      toWarehouseId: 20,
      quantity: 40,
      reason: "test",
      createdBy: 1,
    });
    const movementCalls = conn.getCalls().filter((c) => c.sql.includes("INSERT INTO inventory_movement"));
    assert.strictEqual(movementCalls.length, 2);
    const moveTypes = movementCalls.map((c) => c.params[6]);
    assert.ok(moveTypes.includes("Transfer Out"));
    assert.ok(moveTypes.includes("Transfer In"));
  });

  it("creates and locks transfer rows in a stable warehouse order before updating either quantity", async () => {
    const conn = makeTransferMock();
    await transferStock(conn, {
      productId: 1,
      productUnitId: 1,
      fromWarehouseId: 10,
      toWarehouseId: 20,
      quantity: 5,
      reason: "lock-order test",
      createdBy: 1,
    });
    const calls = conn.getCalls();
    const rowInsertCalls = calls.filter((call) => call.sql.includes("INSERT IGNORE INTO inventory (productId, warehouseId, productUnitId"));
    const lockIndex = calls.findIndex((call) => call.sql.includes("ORDER BY warehouseId") && call.sql.includes("FOR UPDATE"));
    const firstUpdateIndex = calls.findIndex((call) => call.sql.includes("UPDATE inventory SET quantity"));
    assert.deepStrictEqual(rowInsertCalls.map((call) => call.params[1]), [10, 20]);
    assert.ok(rowInsertCalls.every((call) => call.sql.includes("INSERT IGNORE")));
    assert.ok(!calls.some((call) => call.sql.includes("ON DUPLICATE KEY UPDATE")));
    assert.ok(lockIndex > calls.indexOf(rowInsertCalls[1]));
    assert.ok(firstUpdateIndex > lockIndex);
  });
});

describe("getTotalStock", () => {
  it("returns total quantity across all warehouses", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [
        { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 100 },
        { inventoryId: 2, productId: 1, productUnitId: 1, warehouseId: 20, quantity: 50 },
      ],
    });
    const result = await getTotalStock(conn, 1, 1);
    assert.strictEqual(result, 150);
  });

  it("returns 0 when no records exist", async () => {
    const conn = makeStatefulMockConnection({ initialRecords: [] });
    const result = await getTotalStock(conn, 1, 1);
    assert.strictEqual(result, 0);
  });

  it("passes correct product parameters to query", async () => {
    const conn = makeStatefulMockConnection({
      initialRecords: [
        { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 10, quantity: 100 },
      ],
    });
    await getTotalStock(conn, 10, 20);
    const call = conn.getCalls()[0];
    assert.strictEqual(call.params[0], 10);
    assert.strictEqual(call.params[1], 20);
  });
});

describe("getMaxReorderLevel", () => {
  it("returns max reorder level", async () => {
    const conn = makeMockConnection({ maxReorderResult: 25 });
    const result = await getMaxReorderLevel(conn, 1, 1);
    assert.strictEqual(result, 25);
  });

  it("returns 0 when no records exist", async () => {
    const conn = makeMockConnection({ maxReorderResult: null });
    const result = await getMaxReorderLevel(conn, 1, 1);
    assert.strictEqual(result, 0);
  });
});

describe("reconcileStock", () => {
  it("returns reconciled=true when quantities match", async () => {
    const mockRecord = { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 50 };
    const conn = makeMockConnection({
      selectResult: [mockRecord],
      calculatedQty: 50,
    });
    const result = await reconcileStock(conn, 1, 1, 1);
    assert.strictEqual(result.isReconciled, true);
    assert.strictEqual(result.discrepancy, 0);
    assert.strictEqual(result.actualQuantity, 50);
    assert.strictEqual(result.calculatedQuantity, 50);
  });

  it("returns reconciled=false with discrepancy when quantities differ", async () => {
    const mockRecord = { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 45 };
    const conn = makeMockConnection({
      selectResult: [mockRecord],
      calculatedQty: 50,
    });
    const result = await reconcileStock(conn, 1, 1, 1);
    assert.strictEqual(result.isReconciled, false);
    assert.strictEqual(result.discrepancy, -5);
    assert.strictEqual(result.actualQuantity, 45);
    assert.strictEqual(result.calculatedQuantity, 50);
  });

  it("handles null actual quantity as zero when record missing", async () => {
    const conn = makeMockConnection({
      selectResult: [],
      calculatedQty: 30,
    });
    const result = await reconcileStock(conn, 1, 1, 1);
    assert.strictEqual(result.isReconciled, false);
    assert.strictEqual(result.actualQuantity, 0);
    assert.strictEqual(result.calculatedQuantity, 30);
    assert.strictEqual(result.discrepancy, -30);
    assert.strictEqual(result.inventoryId, null);
  });

  it("handles null calculated quantity as zero", async () => {
    const mockRecord = { inventoryId: 1, productId: 1, productUnitId: 1, warehouseId: 1, quantity: 25 };
    const conn = makeMockConnection({
      selectResult: [mockRecord],
      calculatedQty: null,
    });
    const result = await reconcileStock(conn, 1, 1, 1);
    assert.strictEqual(result.calculatedQuantity, 0);
    assert.strictEqual(result.discrepancy, 25);
  });
});

describe("getAllWarehouseReconciliation", () => {
  it("returns reconciliation data for all warehouses", async () => {
    const warehouseRows = [
      { warehouseId: 1, warehouseName: "Main", actualQty: 10, calculatedQty: 10 },
      { warehouseId: 2, warehouseName: "Storage", actualQty: 5, calculatedQty: 8 },
    ];
    const conn = makeMockConnection({ warehouseRows });
    const results = await getAllWarehouseReconciliation(conn, 1, 1);
    assert.strictEqual(results.length, 2);
    assert.strictEqual(results[0].isReconciled, true);
    assert.strictEqual(results[1].isReconciled, false);
    assert.strictEqual(results[1].discrepancy, -3);
  });

  it("marks all-reconciled warehouses as reconciled", async () => {
    const warehouseRows = [
      { warehouseId: 1, warehouseName: "Main", actualQty: 50, calculatedQty: 50 },
      { warehouseId: 2, warehouseName: "Storage", actualQty: 25, calculatedQty: 25 },
    ];
    const conn = makeMockConnection({ warehouseRows });
    const results = await getAllWarehouseReconciliation(conn, 1, 1);
    assert.ok(results.every((r) => r.isReconciled));
  });

  it("returns empty array when no warehouses", async () => {
    const conn = makeMockConnection({ warehouseRows: [] });
    const results = await getAllWarehouseReconciliation(conn, 1, 1);
    assert.deepStrictEqual(results, []);
  });

  it("handles decimal quantities correctly", async () => {
    const warehouseRows = [
      { warehouseId: 1, warehouseName: "Main", actualQty: 15.5, calculatedQty: 15.5 },
    ];
    const conn = makeMockConnection({ warehouseRows });
    const results = await getAllWarehouseReconciliation(conn, 1, 1);
    assert.strictEqual(results[0].isReconciled, true);
  });
});
