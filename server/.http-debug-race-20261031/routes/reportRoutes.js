import { Router } from "express";
import {
  customerPaymentReport,
  deliveryReport,
  externalProcurementReport,
  forecastResultsReport,
  goodsReceivingReport,
  inventoryReport,
  lowStockReport,
  materialIssueReport,
  outOfStockReport,
  outstandingBalanceReport,
  productSalesReport,
  retailSalesReport,
  salesReport,
  salesReturnReport,
  stockMovementReport,
  warehouseStockReport,
  wholesaleSalesReport,
} from "../controllers/reportController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();
export function validateReportQuery(req, res, next) {
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value !== "string") {
      return res.status(400).json({ message: `The ${key} filter must be a single value.` });
    }
  }

  const validDate = (value) => {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  const { startDate, endDate } = req.query;
  if (!validDate(startDate) || !validDate(endDate)) {
    return res.status(400).json({ message: "Dates must use a valid YYYY-MM-DD calendar date." });
  }
  if (startDate && endDate && startDate > endDate) {
    return res.status(400).json({ message: "Start date must be on or before end date." });
  }
  return next();
}

router.use(authenticate, allowRoles("Owner"), validateReportQuery);

router.get("/sales", salesReport);
router.get("/sales-summary", salesReport);
router.get("/product-sales", productSalesReport);
router.get("/retail-sales", retailSalesReport);
router.get("/wholesale-sales", wholesaleSalesReport);
router.get("/inventory", inventoryReport);
router.get("/stock-movements", stockMovementReport);
router.get("/warehouse-stock", warehouseStockReport);
router.get("/low-stock", lowStockReport);
router.get("/out-of-stock", outOfStockReport);
router.get("/customer-payments", customerPaymentReport);
router.get("/outstanding-balances", outstandingBalanceReport);
router.get("/goods-receiving", goodsReceivingReport);
router.get("/sales-returns", salesReturnReport);
router.get("/deliveries", deliveryReport);
router.get("/material-issues", materialIssueReport);
router.get("/external-procurements", externalProcurementReport);
router.get("/forecast-results", forecastResultsReport);

export default router;
