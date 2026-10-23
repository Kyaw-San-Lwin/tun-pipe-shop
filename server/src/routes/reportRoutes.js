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
router.use(authenticate, allowRoles("Owner"));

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
