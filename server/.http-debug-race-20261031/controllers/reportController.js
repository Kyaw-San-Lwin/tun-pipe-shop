import pool from "../config/db.js";
import { AGG_JOIN, AGG_STOCK_STATUS, AGG_TOTAL_MATCHES } from "../utils/inventorySql.js";
import { getAllOutstandingBalances } from "../services/customerAccountService.js";

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

export async function salesReport(req, res, next) {
  try {
    const { startDate, endDate, saleType, customerId, status, search = "" } = req.query;
    const paginated = req.query.page !== undefined || req.query.pageSize !== undefined;
    let page = 1;
    let pageSize = 25;
    if (paginated) {
      page = Number(req.query.page ?? 1);
      pageSize = Number(req.query.pageSize ?? 25);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        return res.status(400).json({ message: "Page must be positive and pageSize must be between 1 and 100." });
      }
    }
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(s.saleDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(s.saleDate) <= ?");
      values.push(endDate);
    }
    if (saleType) {
      conditions.push("s.saleType = ?");
      values.push(saleType);
    }
    if (customerId !== undefined && customerId !== "") {
      const parsed = positiveId(customerId);
      if (!parsed) return res.status(400).json({ message: "Invalid customer filter." });
      conditions.push("s.customerId = ?");
      values.push(parsed);
    }
    if (status) {
      conditions.push("s.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR u.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT s.saleId, s.saleDate, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName, s.saleType,
              s.totalAmount, s.discount, s.status, u.username AS createdBy
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY s.saleDate DESC, s.saleId DESC
       ${paginated ? "LIMIT ? OFFSET ?" : ""}`,
      paginated ? [...values, pageSize, (page - 1) * pageSize] : values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(*) AS totalCount, COALESCE(SUM(s.totalAmount), 0) AS totalAmount
       FROM sale s JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}`,
      values,
    );
    const response = { sales: rows, summary: { totalCount: Number(totals.totalCount), totalAmount: Number(totals.totalAmount) } };
    if (paginated) {
      const [dailyTotals] = await pool.execute(
        `SELECT DATE(s.saleDate) AS saleDate, COALESCE(SUM(s.totalAmount), 0) AS totalAmount
         FROM sale s JOIN user u ON u.userId = s.userId
         LEFT JOIN customer c ON c.customerId = s.customerId ${where}
         GROUP BY DATE(s.saleDate) ORDER BY DATE(s.saleDate)`,
        values,
      );
      response.pagination = {
        currentPage: page,
        pageSize,
        totalItems: Number(totals.totalCount),
        totalPages: Math.ceil(Number(totals.totalCount) / pageSize),
        maximumPageSize: 100,
      };
      response.dailyTotals = dailyTotals.map((row) => ({ saleDate: row.saleDate, totalAmount: Number(row.totalAmount) }));
    }
    return res.json(response);
  } catch (error) {
    return next(error);
  }
}

export async function productSalesReport(req, res, next) {
  try {
    const { startDate, endDate, productId, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(s.saleDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(s.saleDate) <= ?");
      values.push(endDate);
    }
    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("si.productId = ?");
      values.push(parsed);
    }
    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT si.productId, p.productName, pu.unitName AS unit,
              SUM(si.quantity) AS totalQuantity, SUM(si.subtotal) AS totalValue
       FROM sale_item si
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       JOIN product p ON p.productId = si.productId
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId
       ${where}
       GROUP BY si.productId, p.productName, pu.unitName
       ORDER BY totalValue DESC`,
      values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(DISTINCT si.productId) AS productCount, COALESCE(SUM(si.quantity), 0) AS totalQuantity, COALESCE(SUM(si.subtotal), 0) AS totalValue
       FROM sale_item si
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       JOIN product p ON p.productId = si.productId
       ${where}`,
      values,
    );
    return res.json({ products: rows, summary: {
      productCount: Number(totals.productCount),
      totalValue: Number(totals.totalValue),
    } });
  } catch (error) {
    return next(error);
  }
}

export async function inventoryReport(req, res, next) {
  try {
    const { search = "", warehouseId, productId, stockStatus } = req.query;
    const conditions = [];
    const values = [];

    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsed = positiveId(warehouseId);
      if (!parsed) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsed);
    }
    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("i.productId = ?");
      values.push(parsed);
    }
    if (stockStatus) {
      conditions.push(`(${AGG_TOTAL_MATCHES()})`);
      values.push(stockStatus);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, i.warehouseId, w.warehouseName,
              i.productUnitId, pu.unitName AS unit, i.quantity, i.reorderLevel,
              ${AGG_STOCK_STATUS},
              i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       ${where}
       ORDER BY p.productName, w.warehouseName, pu.unitName`,
      values,
    );
    return res.json({ inventory: rows });
  } catch (error) {
    return next(error);
  }
}

export async function stockMovementReport(req, res, next) {
  try {
    const { startDate, endDate, movementType, productId, warehouseId, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(m.createdAt) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(m.createdAt) <= ?");
      values.push(endDate);
    }
    if (movementType) {
      conditions.push("m.movementType = ?");
      values.push(movementType);
    }
    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("m.productId = ?");
      values.push(parsed);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsed = positiveId(warehouseId);
      if (!parsed) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("m.warehouseId = ?");
      values.push(parsed);
    }
    if (search.trim()) {
      conditions.push("(p.productName LIKE ? OR w.warehouseName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const limit = Number(req.query.limit ?? 25);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
      return res.status(400).json({ message: "Limit must be between 1 and 100 and offset must be zero or greater." });
    }
    const [rows] = await pool.execute(
      `SELECT m.movementId, m.inventoryId, m.productId, p.productName,
              m.warehouseId, w.warehouseName, m.productUnitId, pu.unitName AS unit,
              m.quantityDelta, m.quantityAfter, m.movementType, m.reason,
              m.createdAt, u.username AS createdByName
       FROM inventory_movement m
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       JOIN product_unit pu ON pu.productUnitId = m.productUnitId
       LEFT JOIN user u ON u.userId = m.createdBy
       ${where}
       ORDER BY m.createdAt DESC, m.movementId DESC
       LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM inventory_movement m
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       ${where}`,
      values,
    );
    const [movementTypeTotals] = await pool.execute(
      `SELECT m.movementType, COUNT(*) AS movementCount
       FROM inventory_movement m
       JOIN product p ON p.productId = m.productId
       JOIN warehouse w ON w.warehouseId = m.warehouseId
       ${where}
       GROUP BY m.movementType
       ORDER BY m.movementType`,
      values,
    );
    return res.json({
      movements: rows,
      movementTypeTotals: movementTypeTotals.map((row) => ({ ...row, movementCount: Number(row.movementCount) })),
      pagination: { currentPage: Math.floor(offset / limit) + 1, pageSize: limit, totalItems: Number(countResult.total), totalPages: Math.ceil(Number(countResult.total) / limit) },
    });
  } catch (error) {
    return next(error);
  }
}

export async function warehouseStockReport(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT w.warehouseId, w.warehouseName, w.warehouseType,
              p.productId, p.productName, pu.unitName AS unit,
              i.quantity,
              ${AGG_STOCK_STATUS}
       FROM inventory i
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product p ON p.productId = i.productId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE i.quantity > 0
       ORDER BY w.warehouseName, p.productName`,
    );
    return res.json({ stock: rows });
  } catch (error) {
    return next(error);
  }
}

export async function customerPaymentReport(req, res, next) {
  try {
    const { startDate, endDate, customerId, paymentMethod, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(p.paymentDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(p.paymentDate) <= ?");
      values.push(endDate);
    }
    if (customerId !== undefined && customerId !== "") {
      const parsed = positiveId(customerId);
      if (!parsed) return res.status(400).json({ message: "Invalid customer filter." });
      conditions.push("p.customerId = ?");
      values.push(parsed);
    }
    if (paymentMethod) {
      conditions.push("p.paymentMethod = ?");
      values.push(paymentMethod);
    }
    if (status) {
      conditions.push("p.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push(`(COALESCE(c.customerName,
        (SELECT NULLIF(s.customerNameSnapshot, '') FROM payment_allocation pa
          JOIN sale s ON s.saleId = pa.saleId WHERE pa.paymentId = p.paymentId
          ORDER BY pa.allocationId LIMIT 1), 'Walk-in customer') LIKE ? OR p.referenceNo LIKE ? OR EXISTS (
        SELECT 1 FROM payment_allocation pa JOIN sale s ON s.saleId = pa.saleId
        WHERE pa.paymentId = p.paymentId AND s.customerNameSnapshot LIKE ?
      ))`);
      values.push(`%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT p.paymentId, p.customerId,
              COALESCE(c.customerName,
                (SELECT NULLIF(s.customerNameSnapshot, '') FROM payment_allocation pa
                  JOIN sale s ON s.saleId = pa.saleId WHERE pa.paymentId = p.paymentId
                  ORDER BY pa.allocationId LIMIT 1), 'Walk-in customer') AS customerName,
              p.paymentDate,
              p.amount, p.paymentMethod, p.referenceNo, p.status
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       ${where}
       ORDER BY p.paymentDate DESC, p.paymentId DESC`,
      values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(*) AS totalCount,
              COALESCE(SUM(CASE WHEN p.status = 'Completed' THEN p.amount ELSE 0 END), 0) AS totalAmount
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       ${where}`,
      values,
    );
    const [dailyTotals] = await pool.execute(
      `SELECT DATE(p.paymentDate) AS paymentDate, COALESCE(SUM(p.amount), 0) AS totalAmount
       FROM payment p
       LEFT JOIN customer c ON c.customerId = p.customerId
       ${where}${where ? " AND" : " WHERE"} p.status = 'Completed'
       GROUP BY DATE(p.paymentDate)
       ORDER BY DATE(p.paymentDate)`,
      values,
    );
    return res.json({ payments: rows, summary: {
      totalCount: Number(totals.totalCount),
      totalAmount: Number(totals.totalAmount),
    }, dailyTotals: dailyTotals.map((row) => ({ paymentDate: row.paymentDate, totalAmount: Number(row.totalAmount) })) });
  } catch (error) {
    return next(error);
  }
}

export async function outstandingBalanceReport(req, res, next) {
  try {
    const { search = "" } = req.query;
    const rows = await getAllOutstandingBalances({ search });
    return res.json({ customers: rows.filter((row) => Number(row.outstandingBalance) > 0) });
  } catch (error) {
    return next(error);
  }
}

export async function goodsReceivingReport(req, res, next) {
  try {
    const { startDate, endDate, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(gr.receivedDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(gr.receivedDate) <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("gr.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(s.supplierName LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT gr.receiptId, COALESCE(grb.batchId, gr.receiptId) AS receiptGroupId,
              CONCAT('GR-', LPAD(COALESCE(grb.batchId, gr.receiptId), 6, '0')) AS receiptReference,
              s.supplierName, p.productName, gr.quantity,
              gr.quantity * gr.unitCost AS lineSubtotal,
              pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost, gr.receivedDate, gr.status,
              gr.expectedQuantity, gr.lineNotes, grb.cargoGateName, grb.cargoGateReference,
              grb.cargoArrivalDate, grb.transportationMethod, grb.transportationDate,
              grb.transportationCost, grb.vehicleInformation, grb.shopArrivalDate,
              grb.receivingStatus,
              u.username AS receivedByName
       FROM goods_receipt gr
       LEFT JOIN goods_receipt_batch grb ON grb.batchId = gr.batchId
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       ${where}
       ORDER BY gr.receivedDate DESC, gr.receiptId DESC`,
      values,
    );
    return res.json({ receipts: rows });
  } catch (error) {
    return next(error);
  }
}

export async function salesReturnReport(req, res, next) {
  try {
    const { startDate, endDate, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(sr.returnDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(sr.returnDate) <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("sr.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR s.customerNameSnapshot LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT sr.returnId, sri.returnItemId, sr.saleId, sr.returnDate,
              COALESCE(c.customerName, s.customerNameSnapshot) AS customerName,
              p.productName, sri.quantity, pu.unitName AS unit, sri.unitPrice AS returnAmount,
              sr.reason, sri.subtotal AS totalAmount, sr.status
       FROM sales_return sr
       JOIN sale s ON s.saleId = sr.saleId
       LEFT JOIN customer c ON c.customerId = s.customerId
       LEFT JOIN sales_return_item sri ON sri.returnId = sr.returnId
       LEFT JOIN product p ON p.productId = sri.productId
       LEFT JOIN product_unit pu ON pu.productUnitId = sri.productUnitId
       ${where}
       ORDER BY sr.returnDate DESC, sr.returnId DESC, sri.returnItemId`,
      values,
    );
    return res.json({ returns: rows });
  } catch (error) {
    return next(error);
  }
}

export async function deliveryReport(req, res, next) {
  try {
    const { startDate, endDate, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(d.deliveryDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(d.deliveryDate) <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("d.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR assignedUser.username LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT d.deliveryId, d.saleId, d.deliveryDate, d.deliveryAddress,
              d.deliveredQuantity, d.vehicleType, d.deliverBy, d.status,
              c.customerName, assignedUser.username AS assignedTo
       FROM delivery d
       JOIN sale s ON s.saleId = d.saleId
       LEFT JOIN user assignedUser ON assignedUser.userId = d.assignedTo
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY d.deliveryDate DESC, d.deliveryId DESC`,
      values,
    );
    return res.json({ deliveries: rows });
  } catch (error) {
    return next(error);
  }
}

export async function materialIssueReport(req, res, next) {
  try {
    const { startDate, endDate, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(mi.issueDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(mi.issueDate) <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("mi.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("c.customerName LIKE ?");
      values.push(`%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT mi.issueId, c.customerName, mi.issueDate, mi.status,
              mi.balance, u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       ${where}
       ORDER BY mi.issueDate DESC, mi.issueId DESC`,
      values,
    );
    return res.json({ issues: rows });
  } catch (error) {
    return next(error);
  }
}

export async function externalProcurementReport(req, res, next) {
  try {
    const { startDate, endDate, status, search = "" } = req.query;
    const conditions = [];
    const values = [];

    if (startDate) {
      conditions.push("DATE(ep.requestDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(ep.requestDate) <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("ep.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(c.customerName LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT ep.procurementId, ep.customerId, c.customerName, ep.productId, p.productName,
              ep.procurementType, ep.quantity, ep.externalSource, ep.purchaseCost, ep.sellingPrice,
              ep.requestDate, ep.status, u.username AS createdByName
       FROM external_procurement ep
       JOIN user u ON u.userId = ep.createdBy
       LEFT JOIN customer c ON c.customerId = ep.customerId
       LEFT JOIN product p ON p.productId = ep.productId
       ${where}
       ORDER BY ep.requestDate DESC, ep.procurementId DESC`,
      values,
    );
    return res.json({ procurements: rows });
  } catch (error) {
    return next(error);
  }
}

export async function lowStockReport(req, res, next) {
  try {
    const { search = "", warehouseId, productId, categoryId } = req.query;
    const conditions = ["COALESCE(agg.totalQuantity, i.quantity) > 0", "COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)"];
    const values = [];

    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsed = positiveId(warehouseId);
      if (!parsed) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsed);
    }
    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("i.productId = ?");
      values.push(parsed);
    }
    if (categoryId !== undefined && categoryId !== "") {
      const parsed = positiveId(categoryId);
      if (!parsed) return res.status(400).json({ message: "Invalid category filter." });
      conditions.push("p.categoryId = ?");
      values.push(parsed);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, p.categoryId, c.categoryName,
              i.warehouseId, w.warehouseName, i.productUnitId, pu.unitName AS unit,
              i.quantity, i.reorderLevel, ROUND(i.quantity / NULLIF(i.reorderLevel, 0), 2) AS ratio,
              ${AGG_STOCK_STATUS}, i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       LEFT JOIN category c ON c.categoryId = p.categoryId
       ${AGG_JOIN}
       ${where}
       ORDER BY p.productName, w.warehouseName`,
      values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(*) AS itemCount
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       LEFT JOIN category c ON c.categoryId = p.categoryId
       ${AGG_JOIN}
       ${where}`,
      values,
    );
    return res.json({ lowStock: rows, summary: { itemCount: Number(totals.itemCount) } });
  } catch (error) {
    return next(error);
  }
}

export async function outOfStockReport(req, res, next) {
  try {
    const { search = "", warehouseId, productId, categoryId } = req.query;
    const conditions = ["COALESCE(agg.totalQuantity, 0) = 0"];
    const values = [];

    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsed = positiveId(warehouseId);
      if (!parsed) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("i.warehouseId = ?");
      values.push(parsed);
    }
    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("i.productId = ?");
      values.push(parsed);
    }
    if (categoryId !== undefined && categoryId !== "") {
      const parsed = positiveId(categoryId);
      if (!parsed) return res.status(400).json({ message: "Invalid category filter." });
      conditions.push("p.categoryId = ?");
      values.push(parsed);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT i.inventoryId, i.productId, p.productName, c.categoryName,
              i.warehouseId, w.warehouseName, pu.unitName AS unit,
              i.quantity, i.reorderLevel, ${AGG_STOCK_STATUS}, i.updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN warehouse w ON w.warehouseId = i.warehouseId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       LEFT JOIN category c ON c.categoryId = p.categoryId
       ${AGG_JOIN}
       ${where}
       ORDER BY p.productName, w.warehouseName`,
      values,
    );
    return res.json({ outOfStock: rows, summary: { itemCount: rows.length } });
  } catch (error) {
    return next(error);
  }
}

export async function retailSalesReport(req, res, next) {
  try {
    const { startDate, endDate, customerId, status, search = "" } = req.query;
    const conditions = ["s.saleType = 'Retail'"];
    const values = [];

    if (startDate) {
      conditions.push("DATE(s.saleDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(s.saleDate) <= ?");
      values.push(endDate);
    }
    if (customerId !== undefined && customerId !== "") {
      const parsed = positiveId(customerId);
      if (!parsed) return res.status(400).json({ message: "Invalid customer filter." });
      conditions.push("s.customerId = ?");
      values.push(parsed);
    }
    if (status) {
      conditions.push("s.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("((c.customerName LIKE ?) OR (u.username LIKE ?))");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = `WHERE ${conditions.join(" AND ")}`;
    const [rows] = await pool.execute(
      `SELECT s.saleId, s.saleDate, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName,
              s.totalAmount, s.discount, s.status, u.username AS createdBy
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}
       ORDER BY s.saleDate DESC, s.saleId DESC`,
      values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(*) AS totalCount, COALESCE(SUM(s.totalAmount), 0) AS totalAmount
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}`,
      values,
    );
    return res.json({ sales: rows, summary: { totalCount: Number(totals.totalCount), totalAmount: Number(totals.totalAmount) } });
  } catch (error) {
    return next(error);
  }
}

export async function wholesaleSalesReport(req, res, next) {
  try {
    const { startDate, endDate, customerId, status, search = "" } = req.query;
    const conditions = ["s.saleType = 'Wholesale'"];
    const values = [];

    if (startDate) {
      conditions.push("DATE(s.saleDate) >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("DATE(s.saleDate) <= ?");
      values.push(endDate);
    }
    if (customerId !== undefined && customerId !== "") {
      const parsed = positiveId(customerId);
      if (!parsed) return res.status(400).json({ message: "Invalid customer filter." });
      conditions.push("s.customerId = ?");
      values.push(parsed);
    }
    if (status) {
      conditions.push("s.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("((c.customerName LIKE ?) OR (u.username LIKE ?))");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = `WHERE ${conditions.join(" AND ")}`;
    const [rows] = await pool.execute(
      `SELECT s.saleId, s.saleDate, s.customerId, COALESCE(c.customerName, s.customerNameSnapshot) AS customerName,
              s.totalAmount, s.discount, s.status, u.username AS createdBy,
              COALESCE(allocations.paid, 0) AS totalPaid,
              (s.totalAmount - COALESCE(allocations.paid, 0) - COALESCE(returns.returned, 0)) AS outstandingBalance
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       LEFT JOIN (
         SELECT saleId, SUM(amount) AS paid FROM payment_allocation GROUP BY saleId
       ) allocations ON allocations.saleId = s.saleId
       LEFT JOIN (
         SELECT saleId, SUM(totalAmount) AS returned
         FROM sales_return WHERE status = 'Completed' GROUP BY saleId
       ) returns ON returns.saleId = s.saleId
       ${where}
       ORDER BY s.saleDate DESC, s.saleId DESC`,
      values,
    );
    const [[totals]] = await pool.execute(
      `SELECT COUNT(*) AS totalCount, COALESCE(SUM(s.totalAmount), 0) AS totalAmount
       FROM sale s
       JOIN user u ON u.userId = s.userId
       LEFT JOIN customer c ON c.customerId = s.customerId
       ${where}`,
      values,
    );
    return res.json({ sales: rows, summary: { totalCount: Number(totals.totalCount), totalAmount: Number(totals.totalAmount) } });
  } catch (error) {
    return next(error);
  }
}

export async function forecastResultsReport(req, res, next) {
  try {
    const { productId, startDate, endDate, status } = req.query;
    const conditions = [];
    const values = [];

    if (productId !== undefined && productId !== "") {
      const parsed = positiveId(productId);
      if (!parsed) return res.status(400).json({ message: "Invalid product filter." });
      conditions.push("f.productId = ?");
      values.push(parsed);
    }
    if (startDate) {
      conditions.push("f.forecastDate >= ?");
      values.push(startDate);
    }
    if (endDate) {
      conditions.push("f.forecastDate <= ?");
      values.push(endDate);
    }
    if (status) {
      conditions.push("f.forecastStatus = ?");
      values.push(status);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await pool.execute(
      `SELECT f.forecastId, f.productId, p.productName, f.forecastDate, f.forecastPeriod,
              f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus,
              f.generatedBy, u.username AS generatedByName
       FROM forecast f
       JOIN product p ON p.productId = f.productId
       LEFT JOIN user u ON u.userId = f.generatedBy
       ${where}
       ORDER BY f.forecastDate DESC, p.productName, f.modelName`,
      values,
    );
    return res.json({ forecasts: rows });
  } catch (error) {
    return next(error);
  }
}
