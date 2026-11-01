import { Router } from "express";
import {
  getSummary,
  getSalesByMonth,
  getSalesByProduct,
  getLowStockItems,
  getPendingOrders,
  getOutstandingBalances,
  getRecentReturns,
  getPendingDeliveries,
  getOpenMaterialIssues,
  getLatestForecasts,
  getAllDashboardData,
} from "../controllers/dashboardController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.get("/", authenticate, getAllDashboardData);
router.get("/summary", authenticate, getSummary);
router.get("/sales-by-month", authenticate, getSalesByMonth);
router.get("/sales-by-product", authenticate, getSalesByProduct);
router.get("/low-stock", authenticate, getLowStockItems);
router.get("/pending-orders", authenticate, getPendingOrders);
router.get("/outstanding-balances", authenticate, getOutstandingBalances);
router.get("/recent-returns", authenticate, getRecentReturns);
router.get("/pending-deliveries", authenticate, getPendingDeliveries);
router.get("/open-material-issues", authenticate, getOpenMaterialIssues);
router.get("/latest-forecasts", authenticate, getLatestForecasts);
export default router;
