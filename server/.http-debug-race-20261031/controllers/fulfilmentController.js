import pool from "../config/db.js";
import { getSaleFulfilmentStatus, fulfilSaleItem, getFulfilmentAllocations } from "../services/fulfilmentService.js";

export async function getFulfilment(req, res, next) {
  try {
    const status = await getSaleFulfilmentStatus(Number(req.params.saleId));
    if (!status) return res.status(404).json({ message: "Sale not found." });
    const allocations = await getFulfilmentAllocations(Number(req.params.saleId));
    return res.json({ fulfilment: status, allocations });
  } catch (error) {
    return next(error);
  }
}

export async function fulfilItem(req, res, next) {
  let connection;

  try {
    connection = await pool.getConnection();

    const { saleItemId, productId, productUnitId, warehouseId, quantity, reason } = req.body;
    if (!saleItemId) return res.status(400).json({ message: "Sale item ID is required." });
    if (!warehouseId) return res.status(400).json({ message: "Warehouse is required." });

    await connection.beginTransaction();
    const result = await fulfilSaleItem(connection, {
      saleItemId: Number(saleItemId),
      productId: productId ? Number(productId) : null,
      productUnitId: productUnitId ? Number(productUnitId) : null,
      warehouseId: Number(warehouseId),
      quantity: Number(quantity),
      createdBy: req.user.userId,
      reason: reason || "",
    });
    await connection.commit();
    return res.json({ message: "Fulfilment recorded.", ...result });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Fulfilment rollback error:", rollbackError);
      }
    }
    return next(error);
  } finally {
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error("Fulfilment connection release error:", releaseError);
      }
    }
  }
}