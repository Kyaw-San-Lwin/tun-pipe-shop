import pool from "../config/db.js";

const validStatuses = ["Pending", "In Transit", "Delivered", "Failed"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export function validateDelivery(data) {
  if (!positiveId(data.saleId)) return "A valid sale is required.";
  if (!data.deliveryAddress?.trim()) return "A delivery address is required.";
  const deliveredQuantity = Number(data.deliveredQuantity);
  if (!Number.isFinite(deliveredQuantity) || deliveredQuantity < 0) return "Delivered quantity must be zero or greater.";
  if (!Number.isInteger(deliveredQuantity)) return "Delivered quantity must be a whole number.";
  if (data.status && !validStatuses.includes(data.status)) return "Status must be Pending, In Transit, Delivered, or Failed.";
  return null;
}

export async function listDeliveries(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("d.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [deliveries] = await pool.execute(
      `SELECT d.deliveryId, d.saleId, s.saleDate, c.customerName, s.totalAmount,
              d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
              d.deliverBy, d.status
       FROM delivery d
       JOIN sale s ON s.saleId = d.saleId
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY d.deliveryDate DESC, d.deliveryId DESC`,
      values,
    );
    return res.json({ deliveries });
  } catch (error) {
    return next(error);
  }
}

export async function getDelivery(req, res, next) {
  try {
    const [deliveries] = await pool.execute(
      `SELECT d.deliveryId, d.saleId, s.saleDate, s.totalAmount, c.customerName,
              d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
              d.deliverBy, d.status
       FROM delivery d
       JOIN sale s ON s.saleId = d.saleId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE d.deliveryId = ?`,
      [req.params.id],
    );
    if (!deliveries[0]) return res.status(404).json({ message: "Delivery not found." });
    return res.json({ delivery: deliveries[0] });
  } catch (error) {
    return next(error);
  }
}

export async function createDelivery(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const data = req.body;
    const message = validateDelivery(data);
    if (message) return res.status(400).json({ message });

    await connection.beginTransaction();
    const [saleCheck] = await connection.execute(
      "SELECT saleId, status FROM sale WHERE saleId = ?",
      [data.saleId],
    );
    if (!saleCheck[0]) {
      await connection.rollback();
      return res.status(400).json({ message: "The selected sale does not exist." });
    }

    const deliveryDate = data.deliveryDate || new Date().toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await connection.execute(
      `INSERT INTO delivery (saleId, deliveryDate, deliveryAddress, deliveredQuantity, status, vehicleType, deliverBy)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.saleId, deliveryDate, data.deliveryAddress.trim(), Number(data.deliveredQuantity), data.status || "Pending", data.vehicleType || null, data.deliverBy || null],
    );
    await connection.commit();

    const [delivery] = await pool.execute(
      `SELECT d.deliveryId, d.saleId, s.saleDate, s.totalAmount, c.customerName,
              d.deliveryDate, d.deliveryAddress, d.deliveredQuantity, d.vehicleType,
              d.deliverBy, d.status
       FROM delivery d
       JOIN sale s ON s.saleId = d.saleId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE d.deliveryId = ?`,
      [result.insertId],
    );
    return res.status(201).json({ delivery: delivery[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateDeliveryStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Pending, In Transit, Delivered, or Failed." });
    const [result] = await pool.execute(
      "UPDATE delivery SET status = ? WHERE deliveryId = ?",
      [status, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Delivery not found." });
    return res.json({ message: "Delivery status updated." });
  } catch (error) {
    return next(error);
  }
}

export { validStatuses };
