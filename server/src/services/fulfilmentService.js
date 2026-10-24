import pool from "../config/db.js";
import { deductStock, findInventoryRecord } from "./stockService.js";

function fulfilmentValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

export async function getSaleFulfilmentStatus(saleId) {
  const [sales] = await pool.execute(
    `SELECT s.saleId, s.status, s.fulfilmentStatus, s.fulfilledAt,
            (SELECT COUNT(*) FROM sale_item si WHERE si.saleId = s.saleId) AS itemCount,
            (SELECT COUNT(*) FROM sale_item si WHERE si.saleId = s.saleId AND si.fulfilledQuantity >= si.quantity) AS fullyFulfilledCount,
            (SELECT COALESCE(SUM(si.quantity), 0) FROM sale_item si WHERE si.saleId = s.saleId) AS orderedQty,
            (SELECT COALESCE(SUM(si.fulfilledQuantity), 0) FROM sale_item si WHERE si.saleId = s.saleId) AS fulfilledQty
     FROM sale s
     WHERE s.saleId = ?`,
    [saleId],
  );
  return sales[0] || null;
}

export async function fulfilSaleItem(connection, { saleItemId, productId, productUnitId, warehouseId, quantity, createdBy, reason }) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty)) {
    throw fulfilmentValidationError("Fulfilment quantity must be a positive integer.");
  }

  const [items] = await connection.execute(
    `SELECT si.saleItemId, si.saleId, si.quantity, si.fulfilledQuantity,
            si.inventoryUnitId, si.inventoryUnitsPerUnit, si.inventoryQuantity,
            s.status, s.fulfilmentStatus
     FROM sale_item si
     JOIN sale s ON s.saleId = si.saleId
     WHERE si.saleItemId = ? AND si.productId = ? AND si.productUnitId = ?
     FOR UPDATE`,
    [saleItemId, productId, productUnitId],
  );
  const item = items[0];
  if (!item) throw fulfilmentValidationError("Sale item not found.");
  if (item.status !== "Completed") throw fulfilmentValidationError("Cannot fulfil a non-completed sale.");
  if (item.fulfilmentStatus === "Fulfilled") throw fulfilmentValidationError("This sale is already fully fulfilled.");

  const remaining = Number(item.quantity) - Number(item.fulfilledQuantity || 0);
  if (qty > remaining) {
    throw fulfilmentValidationError(`Only ${remaining} more pieces can be fulfilled for this item.`);
  }

  const inventoryUnitId = Number(item.inventoryUnitId) || Number(productUnitId);
  const factor = Number(item.inventoryUnitsPerUnit) || 1;
  const stockQuantity = item.inventoryQuantity == null
    ? qty
    : Math.round(qty * factor * 1000) / 1000;
  if (item.inventoryQuantity != null && Math.abs(qty * factor - stockQuantity) > 1e-9) {
    throw fulfilmentValidationError("This unit conversion cannot be represented at the inventory system's 0.001-unit precision.");
  }
  const record = await findInventoryRecord(connection, productId, inventoryUnitId, warehouseId);
  if (!record || Number(record.quantity) < stockQuantity) {
    throw fulfilmentValidationError(`Insufficient stock in the selected warehouse. Available: ${record ? Number(record.quantity) : 0}.`);
  }

  await deductStock(connection, {
    productId,
    productUnitId,
    warehouseId,
    quantity: qty,
    inventoryUnitId,
    inventoryUnitsPerUnit: factor,
    inventoryQuantity: stockQuantity,
    movementType: "Sale",
    reason: reason || `Fulfilment for sale #${item.saleId}`,
    createdBy,
    targetWarehouseId: warehouseId,
  });

  const newFulfilled = Number(item.fulfilledQuantity || 0) + qty;
  await connection.execute(
    "UPDATE sale_item SET fulfilledQuantity = ? WHERE saleItemId = ?",
    [newFulfilled, saleItemId],
  );

  await connection.execute(
    "INSERT INTO sale_fulfilment_allocation (saleId, saleItemId, warehouseId, quantity, createdBy) VALUES (?, ?, ?, ?, ?)",
    [item.saleId, saleItemId, warehouseId, qty, createdBy || null],
  );

  const [check] = await connection.execute(
    "SELECT COUNT(*) AS pending FROM sale_item si WHERE si.saleId = ? AND si.fulfilledQuantity < si.quantity",
    [item.saleId],
  );
  const pendingCount = Number(check[0].pending);
  let newStatus = "PartiallyFulfilled";
  if (pendingCount === 0) newStatus = "Fulfilled";

  await connection.execute(
    "UPDATE sale SET fulfilmentStatus = ?, fulfilledAt = ?, fulfilledBy = ? WHERE saleId = ?",
    [newStatus, newStatus === "Fulfilled" ? new Date().toISOString().slice(0, 19).replace("T", " ") : null, createdBy || null, item.saleId],
  );

  return { saleItemId, fulfilledQuantity: newFulfilled, fulfilmentStatus: newStatus, saleId: item.saleId };
}

export async function getFulfilmentAllocations(saleId) {
  const [rows] = await pool.execute(
    `SELECT fa.allocationId, fa.saleItemId, fa.saleId, fa.warehouseId, w.warehouseName,
            fa.quantity, fa.allocatedAt, fa.createdBy, u.username AS createdByName
     FROM sale_fulfilment_allocation fa
     JOIN warehouse w ON w.warehouseId = fa.warehouseId
     LEFT JOIN user u ON u.userId = fa.createdBy
     WHERE fa.saleId = ?
     ORDER BY fa.allocatedAt ASC, fa.allocationId ASC`,
    [saleId],
  );
  return rows;
}
