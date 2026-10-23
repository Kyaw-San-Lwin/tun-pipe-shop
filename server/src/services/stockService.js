const QUANTITY_SCALE = 1000;

function normalizeQuantity(value) {
  return Math.round((value + Number.EPSILON) * QUANTITY_SCALE) / QUANTITY_SCALE;
}

function hasSupportedPrecision(value) {
  return Math.abs(value - normalizeQuantity(value)) <= 1e-9;
}

function isValidPositiveQuantity(value, allowDecimal) {
  return Number.isFinite(value) && value > 0 && (
    allowDecimal ? hasSupportedPrecision(value) : Number.isInteger(value)
  );
}

export const MOVEMENT_TYPES = [
  "Initial Stock",
  "Purchase",
  "Sale",
  "Adjustment",
  "Transfer In",
  "Transfer Out",
  "Return",
  "Correction",
];

export function validateMovementType(value) {
  return MOVEMENT_TYPES.includes(value);
}

function buildStockError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.stockError = true;
  return error;
}

export async function findInventoryRecord(connection, productId, productUnitId, warehouseId) {
  const [rows] = await connection.execute(
    `SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId,
              i.quantity, i.reorderLevel, i.updatedAt, i.updatedBy
       FROM inventory i
      WHERE i.productId = ? AND i.productUnitId = ? AND i.warehouseId = ?`,
    [productId, productUnitId, warehouseId],
  );
  return rows[0] || null;
}

export async function getOrCreateInventoryRecord(connection, productId, productUnitId, warehouseId, createdBy) {
  let record = await findInventoryRecord(connection, productId, productUnitId, warehouseId);
  if (!record) {
    await connection.execute(
      `INSERT INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy)
        VALUES (?, ?, ?, 0, 0, ?)`,
      [productId, warehouseId, productUnitId, createdBy || null],
    );
    record = await findInventoryRecord(connection, productId, productUnitId, warehouseId);
  }
  return record;
}

export async function createMovement(connection, movementData) {
  const {
    inventoryId,
    productId,
    productUnitId,
    warehouseId,
    quantityDelta,
    movementType,
    reason,
    createdBy,
  } = movementData;

  if (!validateMovementType(movementType)) {
    throw new Error(`Invalid movement type: ${movementType}`);
  }

  await connection.execute(
    `INSERT INTO inventory_movement
      (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, movementType, reason, createdBy)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      inventoryId,
      productId,
      warehouseId,
      productUnitId,
      quantityDelta,
      movementData.quantityAfter,
      movementType,
      (reason && reason.trim()) || null,
      createdBy || null,
    ],
  );
}

export async function addStock(connection, addData) {
  const {
    productId,
    productUnitId,
    warehouseId,
    quantity,
    movementType = "Purchase",
    reason,
    createdBy,
    allowDecimal = false,
  } = addData;

  if (!validateMovementType(movementType)) {
    throw new Error(`Invalid movement type: ${movementType}`);
  }

  const rawQuantity = Number(quantity);
  if (!isValidPositiveQuantity(rawQuantity, allowDecimal)) {
    throw new Error(allowDecimal
      ? "Quantity must be positive and have at most three decimal places."
      : "Quantity must be a positive integer.");
  }
  const qty = normalizeQuantity(rawQuantity);

  const record = await getOrCreateInventoryRecord(connection, productId, productUnitId, warehouseId, createdBy);

  const quantityAfter = normalizeQuantity(Number(record.quantity) + qty);

  await connection.execute(
    "UPDATE inventory SET quantity = ?, updatedBy = ? WHERE inventoryId = ?",
    [quantityAfter, createdBy || null, record.inventoryId],
  );

  await createMovement(connection, {
    inventoryId: record.inventoryId,
    productId,
    warehouseId,
    productUnitId,
    quantityDelta: qty,
    quantityAfter,
    movementType,
    reason,
    createdBy,
  });

  return { ...record, quantity: quantityAfter };
}

export async function deductStock(connection, deductData) {
  const {
    productId,
    productUnitId,
    quantity,
    movementType = "Sale",
    reason,
    createdBy,
    targetWarehouseId,
    allowDecimal = false,
  } = deductData;

  if (!validateMovementType(movementType)) {
    throw new Error(`Invalid movement type: ${movementType}`);
  }

  const rawQuantity = Number(quantity);
  if (!isValidPositiveQuantity(rawQuantity, allowDecimal)) {
    throw new Error(allowDecimal
      ? "Quantity must be positive and have at most three decimal places."
      : "Quantity must be a positive integer.");
  }
  const requestedQty = normalizeQuantity(rawQuantity);

  let remaining = requestedQty;
  let totalAvailable = 0;
  const movements = [];

  if (targetWarehouseId) {
    const [rows] = await connection.execute(
      `SELECT i.inventoryId, i.quantity, i.warehouseId
         FROM inventory i
        WHERE i.productId = ? AND i.productUnitId = ? AND i.warehouseId = ? AND i.quantity > 0
        ORDER BY i.warehouseId
        FOR UPDATE`,
      [productId, productUnitId, targetWarehouseId],
    );
    const records = rows;

    for (const record of records) {
      if (remaining <= 0) break;
      const available = Number(record.quantity);
      if (available <= 0) continue;
      totalAvailable = normalizeQuantity(totalAvailable + available);
      const deduct = normalizeQuantity(Math.min(remaining, available));
      const quantityAfter = normalizeQuantity(available - deduct);
      remaining = normalizeQuantity(remaining - deduct);

      await connection.execute(
        "UPDATE inventory SET quantity = ? WHERE inventoryId = ?",
        [quantityAfter, record.inventoryId],
      );

      await createMovement(connection, {
        inventoryId: record.inventoryId,
        productId,
        warehouseId: record.warehouseId,
        productUnitId,
        quantityDelta: -deduct,
        quantityAfter,
        movementType,
        reason,
        createdBy,
      });

      movements.push({ inventoryId: record.inventoryId, warehouseId: record.warehouseId, quantityDelta: -deduct, quantityAfter });
    }
  } else {
    const [rows] = await connection.execute(
      `SELECT i.inventoryId, i.quantity, i.warehouseId
         FROM inventory i
        WHERE i.productId = ? AND i.productUnitId = ? AND i.quantity > 0
        ORDER BY i.warehouseId, i.quantity DESC
        FOR UPDATE`,
      [productId, productUnitId],
    );
    const records = rows;

    for (const record of records) {
      if (remaining <= 0) break;
      const available = Number(record.quantity);
      if (available <= 0) continue;
      totalAvailable = normalizeQuantity(totalAvailable + available);
      const deduct = normalizeQuantity(Math.min(remaining, available));
      const quantityAfter = normalizeQuantity(available - deduct);
      remaining = normalizeQuantity(remaining - deduct);

      await connection.execute(
        "UPDATE inventory SET quantity = ? WHERE inventoryId = ?",
        [quantityAfter, record.inventoryId],
      );

      await createMovement(connection, {
        inventoryId: record.inventoryId,
        productId,
        warehouseId: record.warehouseId,
        productUnitId,
        quantityDelta: -deduct,
        quantityAfter,
        movementType,
        reason,
        createdBy,
      });

      movements.push({ inventoryId: record.inventoryId, warehouseId: record.warehouseId, quantityDelta: -deduct, quantityAfter });
    }
  }

  if (remaining > 0) {
    throw buildStockError(
      `Insufficient stock for product unit ${productUnitId} in warehouse ${targetWarehouseId || "all"}. Requested: ${requestedQty}, Available: ${totalAvailable}`,
    );
  }

  return { movements, totalDeducted: normalizeQuantity(requestedQty - remaining) };
}

export async function adjustStock(connection, adjustData) {
  const {
    inventoryId,
    quantityDelta,
    movementType = "Correction",
    reason,
    createdBy,
  } = adjustData;

  if (!validateMovementType(movementType)) {
    throw new Error(`Invalid movement type: ${movementType}`);
  }

  const delta = Number(quantityDelta);
  if (!Number.isFinite(delta) || !Number.isInteger(delta) || delta === 0) {
    throw new Error("Quantity delta must be a non-zero integer.");
  }

  const [rows] = await connection.execute(
    `SELECT i.inventoryId, i.productId, i.warehouseId, i.productUnitId, i.quantity, pu.unitName AS unit
       FROM inventory i
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
      WHERE i.inventoryId = ?
      FOR UPDATE`,
    [inventoryId],
  );

  const inventory = rows[0];
  if (!inventory) {
    throw buildStockError("Inventory record not found.");
  }

  const quantityAfter = Number(inventory.quantity) + delta;

  if (quantityAfter < 0) {
    throw buildStockError("Stock movement would reduce quantity below zero.");
  }

  await connection.execute(
    "UPDATE inventory SET quantity = ?, updatedBy = ? WHERE inventoryId = ?",
    [quantityAfter, createdBy || null, inventoryId],
  );

  await createMovement(connection, {
    inventoryId,
    productId: inventory.productId,
    warehouseId: inventory.warehouseId,
    productUnitId: inventory.productUnitId,
    quantityDelta: delta,
    quantityAfter,
    movementType,
    reason,
    createdBy,
  });

  return { ...inventory, quantity: quantityAfter };
}

export async function transferStock(connection, transferData) {
  const {
    productId,
    productUnitId,
    fromWarehouseId,
    toWarehouseId,
    quantity,
    reason,
    createdBy,
  } = transferData;

  if (fromWarehouseId === toWarehouseId) {
    throw buildStockError("Source and destination warehouses must differ.");
  }

  const transferQty = Number(quantity);
  if (!Number.isFinite(transferQty) || transferQty <= 0 || !Number.isInteger(transferQty)) {
    throw new Error("Quantity must be a positive integer.");
  }

  // Find missing rows without taking locks on rows that already exist. A
  // no-op upsert takes a write lock on each existing row, which can invert the
  // lock order when transfers have different sources and the same destination.
  const warehouseIds = [fromWarehouseId, toWarehouseId].sort((a, b) => a - b);
  const [existingRows] = await connection.execute(
    `SELECT inventoryId, warehouseId FROM inventory
      WHERE productId = ? AND productUnitId = ? AND warehouseId IN (?, ?)`,
    [productId, productUnitId, ...warehouseIds],
  );
  const existingWarehouseIds = new Set(existingRows.map((row) => Number(row.warehouseId)));
  for (const warehouseId of warehouseIds.filter((id) => !existingWarehouseIds.has(Number(id)))) {
    await connection.execute(
      `INSERT IGNORE INTO inventory (productId, warehouseId, productUnitId, quantity, reorderLevel, updatedBy)
       VALUES (?, ?, ?, 0, 0, ?)
      `,
      [productId, warehouseId, productUnitId, createdBy || null],
    );
  }

  const [lockedRecords] = await connection.execute(
    `SELECT inventoryId, productId, warehouseId, productUnitId, quantity, reorderLevel
       FROM inventory
      WHERE productId = ? AND productUnitId = ? AND warehouseId IN (?, ?)
      ORDER BY warehouseId
      FOR UPDATE`,
    [productId, productUnitId, ...warehouseIds],
  );
  const fromRecord = lockedRecords.find((record) => Number(record.warehouseId) === Number(fromWarehouseId));
  const toRecord = lockedRecords.find((record) => Number(record.warehouseId) === Number(toWarehouseId));
  if (!fromRecord || !toRecord) {
    throw buildStockError("Inventory records could not be locked for this transfer.");
  }
  const fromQuantity = Number(fromRecord.quantity);
  const toQuantity = Number(toRecord.quantity);
  if (fromQuantity < transferQty) {
    throw buildStockError(
      `Insufficient stock in source warehouse. Requested: ${transferQty}, Available: ${fromQuantity}`,
    );
  }

  const quantityAfterFrom = fromQuantity - transferQty;

  await connection.execute(
    "UPDATE inventory SET quantity = ?, updatedBy = ? WHERE inventoryId = ?",
    [quantityAfterFrom, createdBy || null, fromRecord.inventoryId],
  );

  await createMovement(connection, {
    inventoryId: fromRecord.inventoryId,
    productId,
    warehouseId: fromWarehouseId,
    productUnitId,
    quantityDelta: -transferQty,
    quantityAfter: quantityAfterFrom,
    movementType: "Transfer Out",
    reason: reason || `Transfer to warehouse ${toWarehouseId}`,
    createdBy,
  });

  const quantityAfterTo = toQuantity + transferQty;

  await connection.execute(
    "UPDATE inventory SET quantity = ?, updatedBy = ? WHERE inventoryId = ?",
    [quantityAfterTo, createdBy || null, toRecord.inventoryId],
  );

  await createMovement(connection, {
    inventoryId: toRecord.inventoryId,
    productId,
    warehouseId: toWarehouseId,
    productUnitId,
    quantityDelta: transferQty,
    quantityAfter: quantityAfterTo,
    movementType: "Transfer In",
    reason: reason || `Transfer from warehouse ${fromWarehouseId}`,
    createdBy,
  });

  return { from: { ...fromRecord, quantity: quantityAfterFrom }, to: { ...toRecord, quantity: quantityAfterTo } };
}

export async function getTotalStock(connection, productId, productUnitId) {
  const [[result]] = await connection.execute(
    "SELECT COALESCE(SUM(quantity), 0) AS total FROM inventory WHERE productId = ? AND productUnitId = ?",
    [productId, productUnitId],
  );
  return Number(result.total) || 0;
}

export async function getMaxReorderLevel(connection, productId, productUnitId) {
  const [[result]] = await connection.execute(
    "SELECT MAX(reorderLevel) AS maxLevel FROM inventory WHERE productId = ? AND productUnitId = ?",
    [productId, productUnitId],
  );
  return Number(result.maxLevel) || 0;
}

export async function reconcileStock(connection, productId, productUnitId, warehouseId) {
  const record = await findInventoryRecord(connection, productId, productUnitId, warehouseId);

  const [[movementResult]] = await connection.execute(
    `SELECT COALESCE(SUM(quantityDelta), 0) AS calculatedQty
       FROM inventory_movement
      WHERE productId = ? AND productUnitId = ? AND warehouseId = ?`,
    [productId, productUnitId, warehouseId],
  );

  const calculatedQty = Number(movementResult.calculatedQty) || 0;
  const actualQty = record ? Number(record.quantity) : 0;
  const discrepancy = actualQty - calculatedQty;

  return {
    productId,
    productUnitId,
    warehouseId,
    inventoryId: record?.inventoryId || null,
    actualQuantity: actualQty,
    calculatedQuantity: calculatedQty,
    discrepancy,
    isReconciled: discrepancy === 0,
  };
}

export async function getAllWarehouseReconciliation(connection, productId, productUnitId) {
  const [rows] = await connection.execute(
    `SELECT w.warehouseId, w.warehouseName,
       COALESCE(i.quantity, 0) AS actualQty,
       COALESCE(m.calculatedQty, 0) AS calculatedQty,
       COALESCE(i.quantity, 0) - COALESCE(m.calculatedQty, 0) AS discrepancy
      FROM warehouse w
      LEFT JOIN inventory i
        ON i.productId = ? AND i.productUnitId = ? AND i.warehouseId = w.warehouseId
      LEFT JOIN (
        SELECT warehouseId, SUM(quantityDelta) AS calculatedQty
          FROM inventory_movement
         WHERE productId = ? AND productUnitId = ?
         GROUP BY warehouseId
      ) m ON m.warehouseId = w.warehouseId
      WHERE w.status = 'Active'
      ORDER BY w.warehouseName`,
    [productId, productUnitId, productId, productUnitId],
  );

  return rows.map((row) => ({
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    inventoryId: null,
    actualQuantity: Number(row.actualQty) || 0,
    calculatedQuantity: Number(row.calculatedQty) || 0,
    discrepancy: Number(row.actualQty || 0) - Number(row.calculatedQty || 0),
    isReconciled: Number(row.actualQty || 0) - Number(row.calculatedQty || 0) === 0,
  }));
}


