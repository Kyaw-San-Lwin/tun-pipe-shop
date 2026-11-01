import pool from "../config/db.js";
import { AGG_JOIN, AGG_STOCK_STATUS } from "../utils/inventorySql.js";
import { getAllOutstandingBalances } from "../services/customerAccountService.js";
import { getMyanmarTodayRange, getMyanmarDateISO, getMyanmarWeekStart, getMyanmarMonthStart } from "../utils/dateUtils.js";

const LOW_OR_OUT_OF_STOCK = "(COALESCE(agg.totalQuantity, 0) = 0 OR (COALESCE(agg.totalQuantity, i.quantity) > 0 AND COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)))";
const OPEN_MATERIAL_ISSUE_STATUSES_SQL = "'Pending', 'Issued', 'Partially Returned'";

export async function getOpenMaterialIssueSummary(connection = pool) {
  const [[summary]] = await connection.execute(
    `SELECT COUNT(*) AS count, COALESCE(SUM(balance), 0) AS balance
       FROM material_issue
      WHERE status IN (${OPEN_MATERIAL_ISSUE_STATUSES_SQL})`,
  );
  return summary;
}

async function hasGoodsReceiptBatchTable(connection = pool) {
  try {
    const [[{ tableExists }]] = await connection.execute(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'goods_receipt_batch'
       ) AS tableExists`,
    );
    return Number(tableExists) === 1;
  } catch {
    return false;
  }
}

export async function getTodayGoodsReceived(todayStart, todayEnd, connection = pool) {
  const hasBatch = await hasGoodsReceiptBatchTable(connection);
  if (hasBatch) {
    return connection.execute(
      "SELECT COUNT(DISTINCT COALESCE(gr.batchId, gr.receiptId)) AS count FROM goods_receipt gr LEFT JOIN goods_receipt_batch grb ON grb.batchId = gr.batchId WHERE gr.receivedDate >= ? AND gr.receivedDate < ? AND gr.quantity > 0 AND gr.status IN ('Received', 'Allocated') AND (grb.batchId IS NULL OR grb.receivingStatus IN ('Partially Received', 'Received'))",
      [todayStart, todayEnd],
    );
  }
  return connection.execute(
    "SELECT COUNT(*) AS count FROM goods_receipt WHERE receivedDate >= ? AND receivedDate < ? AND status IN ('Received', 'Allocated')",
    [todayStart, todayEnd],
  );
}

async function getMaterialIssuePaymentExclusion() {
  const [[{ tableExists }]] = await pool.execute(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_payment_allocation'
     ) AS tableExists`,
  );

  return Number(tableExists) === 1
    ? "AND NOT EXISTS (SELECT 1 FROM material_issue_payment_allocation mipa WHERE mipa.paymentId = p.paymentId)"
    : "";
}

export async function getSummary(req, res, next) {
  try {
    const [[productCount]] = await pool.execute("SELECT COUNT(*) AS totalActiveProducts FROM product WHERE status = 'Active'");
    const [[warehouseCount]] = await pool.execute("SELECT COUNT(*) AS totalWarehouses FROM warehouse WHERE status = 'Active'");
    const [[inventoryCount]] = await pool.execute("SELECT COUNT(*) AS totalInventoryRecords FROM inventory");
    const [[stockCount]] = await pool.execute("SELECT COALESCE(SUM(quantity), 0) AS totalQuantity FROM inventory");
    const [[lowStockCount]] = await pool.execute(`SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS lowStockItems FROM inventory i ${AGG_JOIN} WHERE COALESCE(agg.totalQuantity, i.quantity) > 0 AND COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)`);
    const [[outOfStockCount]] = await pool.execute(`SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS outOfStockItems FROM inventory i ${AGG_JOIN} WHERE COALESCE(agg.totalQuantity, 0) = 0`);
    const [[replenishmentCount]] = await pool.execute("SELECT COUNT(*) AS replenishmentNeeded FROM v_inventory_overview WHERE mainShopStatus = 'Replenish Main Shop' COLLATE utf8mb4_0900_ai_ci");
    const [stockByStatusRows] = await pool.execute(
      `SELECT ${AGG_STOCK_STATUS}, COUNT(*) AS itemCount FROM inventory i ${AGG_JOIN} GROUP BY stockStatus ORDER BY stockStatus`,
    );
    const [stockByWarehouseRows] = await pool.execute(
      `SELECT w.warehouseId, w.warehouseName, COUNT(i.inventoryId) AS inventoryRecords,
               COALESCE(SUM(i.quantity), 0) AS quantity
        FROM warehouse w
        LEFT JOIN inventory i ON i.warehouseId = w.warehouseId
        GROUP BY w.warehouseId, w.warehouseName
        ORDER BY w.warehouseName`,
    );

    const { start: todayStart, end: todayEnd } = getMyanmarTodayRange();
    const todayDate = getMyanmarDateISO();

     const [[todaySales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'",
      [todayStart, todayEnd],
    );
    const [[todayRetailSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed'",
      [todayStart, todayEnd],
    );
    const [[todayWholesaleSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale' AND status = 'Completed'",
      [todayStart, todayEnd],
    );

    const weekStart = getMyanmarWeekStart();
    const [[weekSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND status = 'Completed'",
      [weekStart],
    );
    const monthStart = getMyanmarMonthStart();
    const [[monthSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND status = 'Completed'",
      [monthStart],
    );
    const [[retailSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleType = 'Retail' AND status = 'Completed'",
    );
    const [[wholesaleSales]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed'",
    );

    const [[todayPayments]] = await pool.execute(
      "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed'",
      [todayStart, todayEnd],
    );
    const [[todayOrders]] = await pool.execute(
      "SELECT COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale'",
      [todayStart, todayEnd],
    );
    const [[todayDeliveries]] = await pool.execute(
      "SELECT COUNT(*) AS count FROM delivery WHERE deliveryDate >= ? AND deliveryDate < ? AND status = 'Delivered'",
      [todayStart, todayEnd],
    );
    const [[todayReturns]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sales_return WHERE returnDate >= ? AND returnDate < ? AND status = 'Completed'",
      [todayStart, todayEnd],
    );
    const [[todayGoodsReceived]] = await getTodayGoodsReceived(todayStart, todayEnd);

    const [[totalPayments]] = await pool.execute(
      "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payment WHERE status = 'Completed'",
    );

    const [[pendingDeliveries]] = await pool.execute(
      "SELECT COUNT(*) AS count FROM delivery WHERE status IN ('Pending', 'In Transit')",
    );
    const [[completedDeliveries]] = await pool.execute(
      "SELECT COUNT(*) AS count FROM delivery WHERE status = 'Delivered'",
    );

    const [[totalReturns]] = await pool.execute(
      "SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sales_return WHERE status = 'Completed'",
    );

     const openMaterialIssues = await getOpenMaterialIssueSummary();

     const [[pendingProcurement]] = await pool.execute(
       "SELECT COUNT(*) AS count FROM external_procurement WHERE status IN ('Requested', 'Approved')",
     );

     const [[pendingOrders]] = await pool.execute(
       `SELECT COUNT(*) AS count, COALESCE(SUM(s.totalAmount), 0) AS totalAmount
        FROM sale s
        WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed')`,
     );

      const paymentExclusion = await getMaterialIssuePaymentExclusion();
      const [[outstandingBalance]] = await pool.execute(
        `SELECT COALESCE(SUM(outstandingBalance), 0) AS outstanding FROM (SELECT c.customerId, COALESCE(sales.totalSales, 0) AS totalSales, COALESCE(payments.totalPayments, 0) AS totalPayments, COALESCE(returns.totalReturns, 0) AS totalReturns, (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance FROM customer c LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments FROM payment p WHERE p.status = 'Completed' ${paymentExclusion} GROUP BY p.customerId) payments ON payments.customerId = c.customerId LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId HAVING outstandingBalance > 0) AS perCustomer`,
      );

      return res.json({
        summary: {
          todayDate: todayDate,
          totalActiveProducts: productCount.totalActiveProducts,
          totalWarehouses: warehouseCount.totalWarehouses,
          totalInventoryRecords: inventoryCount.totalInventoryRecords,
          totalQuantity: stockCount.totalQuantity,
           lowStockItems: lowStockCount.lowStockItems,
           outOfStockItems: outOfStockCount.outOfStockItems,
           replenishmentNeeded: replenishmentCount.replenishmentNeeded,
          todaySalesTotal: Number(todaySales.total),
          todaySalesCount: Number(todaySales.count),
          todayRetailSalesTotal: Number(todayRetailSales.total),
          todayRetailSalesCount: Number(todayRetailSales.count),
          todayWholesaleSalesTotal: Number(todayWholesaleSales.total),
          todayWholesaleSalesCount: Number(todayWholesaleSales.count),
          weekSalesTotal: Number(weekSales.total),
          weekSalesCount: Number(weekSales.count),
          monthSalesTotal: Number(monthSales.total),
          monthSalesCount: Number(monthSales.count),
          retailSalesTotal: Number(retailSales.total),
          wholesaleSalesTotal: Number(wholesaleSales.total),
          todayPaymentsReceived: Number(todayPayments.total),
          todayPaymentsReceivedCount: Number(todayPayments.count),
          totalPayments: Number(totalPayments.total),
          totalPaymentsCount: Number(totalPayments.count),
          todayOrdersCount: Number(todayOrders.count),
          todayDeliveriesCount: Number(todayDeliveries.count),
          todaySalesReturnsTotal: Number(todayReturns.total),
          todaySalesReturnsCount: Number(todayReturns.count),
          todayGoodsReceivedCount: Number(todayGoodsReceived?.count || 0),
          pendingDeliveries: Number(pendingDeliveries.count),
          completedDeliveries: Number(completedDeliveries.count),
          totalReturns: Number(totalReturns.total),
          totalReturnsCount: Number(totalReturns.count),
          openMaterialIssues: Number(openMaterialIssues.count),
          materialIssueBalance: Number(openMaterialIssues.balance),
          pendingProcurement: Number(pendingProcurement.count),
          pendingOrders: Number(pendingOrders.count),
          pendingOrdersTotal: Number(pendingOrders.totalAmount),
          outstandingBalance: Number(outstandingBalance.outstanding),
        },
        stockByStatus: stockByStatusRows,
        stockByWarehouse: stockByWarehouseRows,
      });
  } catch (error) {
    return next(error);
  }
}

export async function getSalesByMonth(req, res, next) {
  try {
    const { limit = "12" } = req.query;
    const [rows] = await pool.execute(
      `SELECT DATE_FORMAT(s.saleDate, '%Y-%m') AS month,
              SUM(CASE WHEN s.saleType = 'Retail' THEN s.totalAmount ELSE 0 END) AS retailSales,
              SUM(CASE WHEN s.saleType = 'Wholesale' THEN s.totalAmount ELSE 0 END) AS wholesaleSales,
              SUM(s.totalAmount) AS totalSales,
              COUNT(*) AS saleCount
       FROM sale s
       WHERE s.status = 'Completed'
       GROUP BY DATE_FORMAT(s.saleDate, '%Y-%m')
       ORDER BY month DESC
       LIMIT ?`,
      [Number(limit)],
    );
    return res.json({ monthlySales: rows });
  } catch (error) {
    return next(error);
  }
}

export async function getSalesByProduct(req, res, next) {
  try {
    const { limit = "10" } = req.query;
    const [rows] = await pool.execute(
       `SELECT si.productId, p.productName,
              SUM(si.quantity) AS totalQuantity,
              SUM(si.subtotal) AS totalValue,
              pu.unitName AS unit
       FROM sale_item si
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       JOIN product p ON p.productId = si.productId
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId
       GROUP BY si.productId, p.productName, pu.unitName
       ORDER BY totalValue DESC
       LIMIT ?`,
      [Number(limit)],
    );
    return res.json({ topProducts: rows });
  } catch (error) {
    return next(error);
  }
}

export async function getLowStockItems(req, res, next) {
  try {
    const { limit = "10", page = "1", warehouseId } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const conditions = [LOW_OR_OUT_OF_STOCK];
    const values = [];
    if (warehouseId !== undefined && warehouseId !== "") {
      const parsed = Number.isInteger(Number(warehouseId)) && Number(warehouseId) > 0 ? Number(warehouseId) : null;
      if (!parsed) return res.status(400).json({ message: "Invalid warehouse filter." });
      conditions.push("EXISTS (SELECT 1 FROM inventory filtered WHERE filtered.productId = i.productId AND filtered.productUnitId = i.productUnitId AND filtered.warehouseId = ?)");
      values.push(parsed);
    }
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS total FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE ${conditions.join(" AND ")}`,
      values,
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / pageSize);
    const [items] = await pool.execute(
      `SELECT MIN(i.inventoryId) AS inventoryId, i.productId, p.productName,
              NULL AS warehouseId, 'All warehouses' AS warehouseName,
              i.productUnitId, pu.unitName AS unit, SUM(i.quantity) AS quantity,
              MAX(i.reorderLevel) AS reorderLevel,
              CASE
                WHEN MAX(agg.totalQuantity) = 0 THEN 'Out of Stock'
                WHEN MAX(agg.totalQuantity) <= MAX(COALESCE(agg.maxReorderLevel, i.reorderLevel)) THEN 'Low Stock'
                ELSE 'Available'
              END AS stockStatus,
              MAX(i.updatedAt) AS updatedAt
       FROM inventory i
       JOIN product p ON p.productId = i.productId
       JOIN product_unit pu ON pu.productUnitId = i.productUnitId
       ${AGG_JOIN}
       WHERE ${conditions.join(" AND ")}
       GROUP BY i.productId, p.productName, i.productUnitId, pu.unitName
       ORDER BY p.productName, pu.unitName
       LIMIT ? OFFSET ?`,
      [...values, pageSize, offset],
    );
    return res.json({ lowStock: items, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getPendingOrders(req, res, next) {
  try {
    const { limit = "10", page = "1" } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM sale s
       WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed')`,
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / pageSize);
    const [rows] = await pool.execute(
      `SELECT s.saleId, s.saleDate, s.customerId, c.customerName, s.totalAmount,
              d.status AS deliveryStatus
       FROM sale s
       LEFT JOIN customer c ON c.customerId = s.customerId
       LEFT JOIN delivery d ON d.saleId = s.saleId AND d.status IN ('Pending', 'In Transit')
       WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed')
       ORDER BY s.saleDate DESC, s.saleId DESC
       LIMIT ? OFFSET ?`,
       [pageSize, offset],
    );
    return res.json({ orders: rows, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getOutstandingBalances(req, res, next) {
  try {
    const { limit = "10", page = "1", search = "" } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const rows = await getAllOutstandingBalances({ search });
    const filtered = rows.filter((r) => r.outstandingBalance > 0);
    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / pageSize);
    const paginated = filtered.slice(offset, offset + pageSize);
    return res.json({ customers: paginated, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getRecentReturns(req, res, next) {
  try {
    const { limit = "10", page = "1" } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM sales_return sr
       JOIN user u ON u.userId = sr.processedBy
       WHERE sr.status = 'Completed'`,
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / pageSize);
    const [rows] = await pool.execute(
      `SELECT sr.returnId, sr.saleId, sr.returnDate, sr.totalAmount, sr.reason, sr.status,
              c.customerName, u.username AS processedByName
       FROM sales_return sr
       JOIN user u ON u.userId = sr.processedBy
       LEFT JOIN sale s ON s.saleId = sr.saleId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE sr.status = 'Completed'
       ORDER BY sr.returnDate DESC, sr.returnId DESC
       LIMIT ? OFFSET ?`,
      [pageSize, offset],
    );
    return res.json({ returns: rows, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getPendingDeliveries(req, res, next) {
  try {
    const { limit = "10", page = "1" } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM delivery d
       WHERE d.status IN ('Pending', 'In Transit')`,
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / pageSize);
    const [rows] = await pool.execute(
      `SELECT d.deliveryId, d.saleId, d.deliveryDate, c.customerName, s.totalAmount AS saleTotal,
              d.deliveredQuantity, d.vehicleType, d.deliverBy, d.status
       FROM delivery d
       JOIN sale s ON s.saleId = d.saleId
       LEFT JOIN customer c ON c.customerId = s.customerId
       WHERE d.status IN ('Pending', 'In Transit')
       ORDER BY d.deliveryDate DESC, d.deliveryId DESC
       LIMIT ? OFFSET ?`,
      [pageSize, offset],
    );
    return res.json({ deliveries: rows, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getOpenMaterialIssues(req, res, next) {
  try {
    const { limit = "10" } = req.query;
    const [rows] = await pool.execute(
      `SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status,
              mi.balance, u.username AS createdByName
       FROM material_issue mi
       JOIN customer c ON c.customerId = mi.customerId
       JOIN user u ON u.userId = mi.createdBy
       WHERE mi.status IN ('Pending', 'Issued', 'Partially Returned')
       ORDER BY mi.issueDate DESC, mi.issueId DESC
       LIMIT ?`,
      [Number(limit)],
    );
    return res.json({ issues: rows });
  } catch (error) {
    return next(error);
  }
}

export async function getLatestForecasts(req, res, next) {
  try {
    const { limit = "5", page = "1" } = req.query;
    const pageSize = Number(limit);
    const currentPage = Number(page);
    const offset = (currentPage - 1) * pageSize;
    const [[countResult]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM (
         SELECT DISTINCT f.forecastId
         FROM forecast f
         WHERE f.forecastDate = (
           SELECT MAX(f2.forecastDate) FROM forecast f2 WHERE f2.productId = f.productId AND f2.forecastPeriod = f.forecastPeriod
         )
       ) AS sub`,
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / pageSize);
    const [rows] = await pool.execute(
      `SELECT f.forecastId, f.productId, p.productName, f.forecastPeriod, f.modelName,
              f.predictedValue, f.mae, f.rmse, f.forecastStatus, f.forecastDate
       FROM forecast f
       JOIN product p ON p.productId = f.productId
       WHERE f.forecastDate = (
         SELECT MAX(f2.forecastDate) FROM forecast f2 WHERE f2.productId = f.productId AND f2.forecastPeriod = f.forecastPeriod
       )
       ORDER BY f.forecastDate DESC, p.productName, f.modelName
       LIMIT ? OFFSET ?`,
      [pageSize, offset],
    );
    return res.json({ forecasts: rows, pagination: { currentPage, pageSize, totalItems, totalPages } });
  } catch (error) {
    return next(error);
  }
}

export async function getAllDashboardData(req, res, next) {
  try {
    const paymentExclusion = await getMaterialIssuePaymentExclusion();
    const lowStockLimit = Number(req.query["low-stock-limit"] || req.query.limit || 10);
    const lowStockPage = Number(req.query["low-stock-page"] || req.query.page || 1);
    const lowStockOffset = (lowStockPage - 1) * lowStockLimit;

    const ordersLimit = Number(req.query["orders-limit"] || req.query.limit || 10);
    const ordersPage = Number(req.query["orders-page"] || req.query.page || 1);
    const ordersOffset = (ordersPage - 1) * ordersLimit;

    const balancesLimit = Number(req.query["balances-limit"] || req.query.limit || 10);
    const balancesPage = Number(req.query["balances-page"] || req.query.page || 1);
    const balancesOffset = (balancesPage - 1) * balancesLimit;

    const deliveriesLimit = Number(req.query["deliveries-limit"] || req.query.limit || 10);
    const deliveriesPage = Number(req.query["deliveries-page"] || req.query.page || 1);
    const deliveriesOffset = (deliveriesPage - 1) * deliveriesLimit;

    const returnsLimit = Number(req.query["returns-limit"] || req.query.limit || 10);
    const returnsPage = Number(req.query["returns-page"] || req.query.page || 1);
    const returnsOffset = (returnsPage - 1) * returnsLimit;

    const forecastsLimit = Number(req.query["forecasts-limit"] || req.query.limit || 10);
    const forecastsPage = Number(req.query["forecasts-page"] || req.query.page || 1);
    const forecastsOffset = (forecastsPage - 1) * forecastsLimit;

    const materialIssuesLimit = Number(req.query["material-issues-limit"] || 10);
    const monthLimit = Number(req.query["month-limit"] || 12);
    const productLimit = Number(req.query["product-limit"] || 10);

    const { start: todayStart, end: todayEnd } = getMyanmarTodayRange();
    const todayDate = getMyanmarDateISO();

    const [
      productCount,
      warehouseCount,
      inventoryCount,
      stockCount,
      lowStockCount,
      outOfStockCount,
      stockByStatusRows,
      stockByWarehouseRows,
      todaySales,
      todayRetailSales,
      todayWholesaleSales,
      todayPayments,
      todayOrders,
      todayDeliveries,
      todayReturns,
      todayGoodsReceived,
      weekSales,
      monthSales,
      retailSales,
      wholesaleSales,
      totalPayments,
      pendingDeliveries,
      completedDeliveries,
      totalReturns,
      openMaterialIssues,
      pendingProcurement,
pendingOrders,
       totalOutstandingBalance,
       monthlySales,
      topProducts,
      lowStockCountResult,
      lowStockItems,
      pendingOrdersCount,
      pendingOrdersRows,
      balancesCount,
      balances,
      returnsCount,
      recentReturns,
      deliveriesCount,
      pendingDeliveriesRows,
      latestForecastsCount,
      latestForecasts,
      materialIssues,
      recentSales,
    ] = await Promise.all([
      pool.execute("SELECT COUNT(*) AS totalActiveProducts FROM product WHERE status = 'Active'"),
      pool.execute("SELECT COUNT(*) AS totalWarehouses FROM warehouse WHERE status = 'Active'"),
      pool.execute("SELECT COUNT(*) AS totalInventoryRecords FROM inventory"),
      pool.execute("SELECT COALESCE(SUM(quantity), 0) AS totalQuantity FROM inventory"),
      pool.execute(`SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS lowStockItems FROM inventory i ${AGG_JOIN} WHERE COALESCE(agg.totalQuantity, i.quantity) > 0 AND COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel)`),
      pool.execute(`SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS outOfStockItems FROM inventory i ${AGG_JOIN} WHERE COALESCE(agg.totalQuantity, 0) = 0`),
      pool.execute(`SELECT ${AGG_STOCK_STATUS}, COUNT(*) AS itemCount FROM inventory i ${AGG_JOIN} GROUP BY stockStatus ORDER BY stockStatus`),
      pool.execute("SELECT w.warehouseId, w.warehouseName, COUNT(i.inventoryId) AS inventoryRecords, COALESCE(SUM(i.quantity), 0) AS quantity FROM warehouse w LEFT JOIN inventory i ON i.warehouseId = w.warehouseId GROUP BY w.warehouseId, w.warehouseName ORDER BY w.warehouseName"),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND status = 'Completed'", [todayStart, todayEnd]),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Retail' AND status = 'Completed'", [todayStart, todayEnd]),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale' AND status = 'Completed'", [todayStart, todayEnd]),
      pool.execute("SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payment WHERE paymentDate >= ? AND paymentDate < ? AND status = 'Completed'", [todayStart, todayEnd]),
      pool.execute("SELECT COUNT(*) AS count FROM sale WHERE saleDate >= ? AND saleDate < ? AND saleType = 'Wholesale'", [todayStart, todayEnd]),
      pool.execute("SELECT COUNT(*) AS count FROM delivery WHERE deliveryDate >= ? AND deliveryDate < ? AND status = 'Delivered'", [todayStart, todayEnd]),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sales_return WHERE returnDate >= ? AND returnDate < ? AND status = 'Completed'", [todayStart, todayEnd]),
      getTodayGoodsReceived(todayStart, todayEnd),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND status = 'Completed'", [getMyanmarWeekStart()]),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sale WHERE saleDate >= ? AND status = 'Completed'", [getMyanmarMonthStart()]),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleType = 'Retail' AND status = 'Completed'"),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed'"),
      pool.execute("SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payment WHERE status = 'Completed'"),
      pool.execute("SELECT COUNT(*) AS count FROM delivery WHERE status IN ('Pending', 'In Transit')"),
      pool.execute("SELECT COUNT(*) AS count FROM delivery WHERE status = 'Delivered'"),
      pool.execute("SELECT COALESCE(SUM(totalAmount), 0) AS total, COUNT(*) AS count FROM sales_return WHERE status = 'Completed'"),
      getOpenMaterialIssueSummary(),
      pool.execute("SELECT COUNT(*) AS count FROM external_procurement WHERE status IN ('Requested', 'Approved')"),
      pool.execute(`SELECT COUNT(*) AS count, COALESCE(SUM(s.totalAmount), 0) AS totalAmount FROM sale s WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed')`),
pool.execute(`SELECT COALESCE(SUM(outstandingBalance), 0) AS total FROM (SELECT c.customerId, COALESCE(sales.totalSales, 0) AS totalSales, COALESCE(payments.totalPayments, 0) AS totalPayments, COALESCE(returns.totalReturns, 0) AS totalReturns, (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance FROM customer c LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments FROM payment p WHERE p.status = 'Completed' ${paymentExclusion} GROUP BY p.customerId) payments ON payments.customerId = c.customerId LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId HAVING outstandingBalance > 0) AS sub`),
        pool.execute(`SELECT DATE_FORMAT(s.saleDate, '%Y-%m') AS month, SUM(CASE WHEN s.saleType = 'Retail' THEN s.totalAmount ELSE 0 END) AS retailSales, SUM(CASE WHEN s.saleType = 'Wholesale' THEN s.totalAmount ELSE 0 END) AS wholesaleSales, SUM(s.totalAmount) AS totalSales, COUNT(*) AS saleCount FROM sale s WHERE s.status = 'Completed' GROUP BY DATE_FORMAT(s.saleDate, '%Y-%m') ORDER BY month DESC LIMIT ?`, [monthLimit]),
        pool.execute(`SELECT si.productId, p.productName, SUM(si.quantity) AS totalQuantity, SUM(si.subtotal) AS totalValue, pu.unitName AS unit FROM sale_item si JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed' JOIN product p ON p.productId = si.productId JOIN product_unit pu ON pu.productUnitId = si.productUnitId GROUP BY si.productId, p.productName, pu.unitName ORDER BY totalValue DESC LIMIT ?`, [productLimit]),
      pool.execute(`SELECT COUNT(DISTINCT i.productId, i.productUnitId) AS total FROM inventory i JOIN product p ON p.productId = i.productId JOIN product_unit pu ON pu.productUnitId = i.productUnitId ${AGG_JOIN} WHERE ${LOW_OR_OUT_OF_STOCK}`),
      pool.execute(`SELECT MIN(i.inventoryId) AS inventoryId, i.productId, p.productName, NULL AS warehouseId, 'All warehouses' AS warehouseName, i.productUnitId, pu.unitName AS unit, SUM(i.quantity) AS quantity, MAX(i.reorderLevel) AS reorderLevel, CASE WHEN MAX(agg.totalQuantity) = 0 THEN 'Out of Stock' WHEN MAX(agg.totalQuantity) <= MAX(COALESCE(agg.maxReorderLevel, i.reorderLevel)) THEN 'Low Stock' ELSE 'Available' END AS stockStatus, MAX(i.updatedAt) AS updatedAt FROM inventory i JOIN product p ON p.productId = i.productId JOIN product_unit pu ON pu.productUnitId = i.productUnitId ${AGG_JOIN} WHERE ${LOW_OR_OUT_OF_STOCK} GROUP BY i.productId, p.productName, i.productUnitId, pu.unitName ORDER BY p.productName, pu.unitName LIMIT ? OFFSET ?`, [lowStockLimit, lowStockOffset]),
      pool.execute(`SELECT COUNT(*) AS total FROM sale s WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed')`),
      pool.execute(`SELECT s.saleId, s.saleDate, s.customerId, c.customerName, s.totalAmount, d.status AS deliveryStatus FROM sale s LEFT JOIN customer c ON c.customerId = s.customerId LEFT JOIN delivery d ON d.saleId = s.saleId AND d.status IN ('Pending', 'In Transit') WHERE s.saleType = 'Wholesale' AND s.status IN ('Draft', 'Pending', 'Confirmed') ORDER BY s.saleDate DESC, s.saleId DESC LIMIT ? OFFSET ?`, [ordersLimit, ordersOffset]),
      pool.execute(`SELECT COUNT(*) AS total FROM (SELECT c.customerId, COALESCE(sales.totalSales, 0) AS totalSales, COALESCE(payments.totalPayments, 0) AS totalPayments, COALESCE(returns.totalReturns, 0) AS totalReturns, (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance FROM customer c LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments FROM payment p WHERE p.status = 'Completed' ${paymentExclusion} GROUP BY p.customerId) payments ON payments.customerId = c.customerId LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId HAVING outstandingBalance > 0) AS sub`),
      pool.execute(`SELECT c.customerId, c.customerName, c.customerType, COALESCE(sales.totalSales, 0) AS totalSales, COALESCE(payments.totalPayments, 0) AS totalPayments, COALESCE(returns.totalReturns, 0) AS totalReturns, (COALESCE(sales.totalSales, 0) - COALESCE(payments.totalPayments, 0) - COALESCE(returns.totalReturns, 0)) AS outstandingBalance FROM customer c LEFT JOIN (SELECT customerId, COALESCE(SUM(totalAmount), 0) AS totalSales FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' GROUP BY customerId) sales ON sales.customerId = c.customerId LEFT JOIN (SELECT p.customerId, COALESCE(SUM(p.amount), 0) AS totalPayments FROM payment p WHERE p.status = 'Completed' ${paymentExclusion} GROUP BY p.customerId) payments ON payments.customerId = c.customerId LEFT JOIN (SELECT s.customerId, COALESCE(SUM(sr.totalAmount), 0) AS totalReturns FROM sales_return sr JOIN sale s ON s.saleId = sr.saleId WHERE sr.status = 'Completed' GROUP BY s.customerId) returns ON returns.customerId = c.customerId HAVING outstandingBalance > 0 ORDER BY outstandingBalance DESC, c.customerName LIMIT ? OFFSET ?`, [balancesLimit, balancesOffset]),
      pool.execute(`SELECT COUNT(*) AS total FROM sales_return sr JOIN user u ON u.userId = sr.processedBy WHERE sr.status = 'Completed'`),
      pool.execute(`SELECT sr.returnId, sr.saleId, sr.returnDate, sr.totalAmount, sr.reason, sr.status, c.customerName, u.username AS processedByName FROM sales_return sr JOIN user u ON u.userId = sr.processedBy LEFT JOIN sale s ON s.saleId = sr.saleId LEFT JOIN customer c ON c.customerId = s.customerId WHERE sr.status = 'Completed' ORDER BY sr.returnDate DESC, sr.returnId DESC LIMIT ? OFFSET ?`, [returnsLimit, returnsOffset]),
      pool.execute(`SELECT COUNT(*) AS total FROM delivery d WHERE d.status IN ('Pending', 'In Transit')`),
      pool.execute(`SELECT d.deliveryId, d.saleId, d.deliveryDate, c.customerName, s.totalAmount AS saleTotal, d.deliveredQuantity, d.vehicleType, d.deliverBy, d.status FROM delivery d JOIN sale s ON s.saleId = d.saleId LEFT JOIN customer c ON c.customerId = s.customerId WHERE d.status IN ('Pending', 'In Transit') ORDER BY d.deliveryDate DESC, d.deliveryId DESC LIMIT ? OFFSET ?`, [deliveriesLimit, deliveriesOffset]),
      pool.execute(`SELECT COUNT(*) AS total FROM (SELECT DISTINCT f.forecastId FROM forecast f WHERE f.forecastDate = (SELECT MAX(f2.forecastDate) FROM forecast f2 WHERE f2.productId = f.productId AND f2.forecastPeriod = f.forecastPeriod)) AS sub`),
      pool.execute(`SELECT f.forecastId, f.productId, p.productName, f.forecastPeriod, f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus, f.forecastDate FROM forecast f JOIN product p ON p.productId = f.productId WHERE f.forecastDate = (SELECT MAX(f2.forecastDate) FROM forecast f2 WHERE f2.productId = f.productId AND f2.forecastPeriod = f.forecastPeriod) ORDER BY f.forecastDate DESC, p.productName, f.modelName LIMIT ? OFFSET ?`, [forecastsLimit, forecastsOffset]),
      pool.execute(`SELECT mi.issueId, mi.customerId, c.customerName, mi.issueDate, mi.status, mi.balance, u.username AS createdByName FROM material_issue mi JOIN customer c ON c.customerId = mi.customerId JOIN user u ON u.userId = mi.createdBy WHERE mi.status IN ('Pending', 'Issued', 'Partially Returned') ORDER BY mi.issueDate DESC, mi.issueId DESC LIMIT ?`, [materialIssuesLimit]),
      pool.execute(`SELECT s.saleId, s.customerId, c.customerName, s.userId, u.username, s.saleType, s.saleDate, s.totalAmount, s.discount, s.status FROM sale s JOIN user u ON u.userId = s.userId LEFT JOIN customer c ON c.customerId = s.customerId ORDER BY s.saleDate DESC, s.saleId DESC LIMIT 10`),
    ]);

    const totalPagesLowStock = Math.ceil(lowStockCountResult[0][0]?.total / lowStockLimit);
    const totalPagesOrders = Math.ceil(pendingOrdersCount[0][0]?.total / ordersLimit);
    const totalPagesBalances = Math.ceil(balancesCount[0][0]?.total / balancesLimit);
    const totalPagesReturns = Math.ceil(returnsCount[0][0]?.total / returnsLimit);
    const totalPagesDeliveries = Math.ceil(deliveriesCount[0][0]?.total / deliveriesLimit);
    const totalPagesForecasts = Math.ceil(latestForecastsCount[0][0]?.total / forecastsLimit);

    return res.json({
       summary: {
         todayDate: todayDate,
         totalActiveProducts: productCount[0][0].totalActiveProducts,
         totalWarehouses: warehouseCount[0][0].totalWarehouses,
         totalInventoryRecords: inventoryCount[0][0].totalInventoryRecords,
         totalQuantity: Number(stockCount[0][0].totalQuantity),
         lowStockItems: Number(lowStockCount[0][0].lowStockItems),
         outOfStockItems: Number(outOfStockCount[0][0].outOfStockItems),
         todaySalesTotal: Number(todaySales[0][0]?.total),
         todaySalesCount: Number(todaySales[0][0]?.count),
         todayRetailSalesTotal: Number(todayRetailSales[0][0]?.total),
         todayRetailSalesCount: Number(todayRetailSales[0][0]?.count),
         todayWholesaleSalesTotal: Number(todayWholesaleSales[0][0]?.total),
         todayWholesaleSalesCount: Number(todayWholesaleSales[0][0]?.count),
         weekSalesTotal: Number(weekSales[0][0]?.total),
         weekSalesCount: Number(weekSales[0][0]?.count),
         monthSalesTotal: Number(monthSales[0][0]?.total),
         monthSalesCount: Number(monthSales[0][0]?.count),
         retailSalesTotal: Number(retailSales[0][0]?.total),
         wholesaleSalesTotal: Number(wholesaleSales[0][0]?.total),
          todayPaymentsReceived: Number(todayPayments[0][0]?.total),
          todayPaymentsReceivedCount: Number(todayPayments[0][0]?.count),
          todaysTakings:
            Number(todayRetailSales[0][0]?.total) +
            Number(todayPayments[0][0]?.total),
         totalPayments: Number(totalPayments[0][0]?.total),
         totalPaymentsCount: Number(totalPayments[0][0]?.count),
         todayOrdersCount: Number(todayOrders[0][0]?.count),
         todayDeliveriesCount: Number(todayDeliveries[0][0]?.count),
         todaySalesReturnsTotal: Number(todayReturns[0][0]?.total),
         todaySalesReturnsCount: Number(todayReturns[0][0]?.count),
         todayGoodsReceivedCount: Number(todayGoodsReceived[0][0]?.count || 0),
         pendingDeliveries: Number(pendingDeliveries[0][0]?.count),
         completedDeliveries: Number(completedDeliveries[0][0]?.count),
         totalReturns: Number(totalReturns[0][0]?.total),
         totalReturnsCount: Number(totalReturns[0][0]?.count),
         openMaterialIssues: Number(openMaterialIssues.count),
         materialIssueBalance: Number(openMaterialIssues.balance),
         pendingProcurement: Number(pendingProcurement[0][0]?.count),
         pendingOrders: Number(pendingOrders[0][0]?.count),
         pendingOrdersTotal: Number(pendingOrders[0][0]?.totalAmount),
          outstandingBalance: Number(totalOutstandingBalance[0][0]?.total || 0),
       },
      stockByStatus: stockByStatusRows[0],
      stockByWarehouse: stockByWarehouseRows[0],
      monthlySales: monthlySales[0],
      topProducts: topProducts[0],
      lowStock: { items: lowStockItems[0], pagination: { currentPage: lowStockPage, pageSize: lowStockLimit, totalItems: lowStockCountResult[0][0]?.total || 0, totalPages: totalPagesLowStock } },
      pendingOrders: { orders: pendingOrdersRows[0], pagination: { currentPage: ordersPage, pageSize: ordersLimit, totalItems: pendingOrdersCount[0][0]?.total || 0, totalPages: totalPagesOrders } },
      balances: { customers: balances[0], pagination: { currentPage: balancesPage, pageSize: balancesLimit, totalItems: balancesCount[0][0]?.total || 0, totalPages: totalPagesBalances } },
      recentReturns: { returns: recentReturns[0], pagination: { currentPage: returnsPage, pageSize: returnsLimit, totalItems: returnsCount[0][0]?.total || 0, totalPages: totalPagesReturns } },
      pendingDeliveries: { deliveries: pendingDeliveriesRows[0], pagination: { currentPage: deliveriesPage, pageSize: deliveriesLimit, totalItems: deliveriesCount[0][0]?.total || 0, totalPages: totalPagesDeliveries } },
      latestForecasts: { forecasts: latestForecasts[0], pagination: { currentPage: forecastsPage, pageSize: forecastsLimit, totalItems: latestForecastsCount[0][0]?.total || 0, totalPages: totalPagesForecasts } },
      materialIssues: { issues: materialIssues[0] },
      recentSales: { sales: recentSales[0] },
    });
  } catch (error) {
    return next(error);
  }
}
