import { Router } from "express";
import {
  adjustInventory,
  createInventory,
  createStockTransfer,
  getCalculatedStatus,
  getAvailability,
  getInventory,
  getInventorySummary,
  getLowStock,
  getOutOfStock,
  listInventory,
  listInventoryMovements,
  listInventoryMovementsByProduct,
  listInventoryOverview,
  reconcileInventory,
  searchInventory,
  updateInventory,
} from "../controllers/inventoryController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listInventory);
router.get("/summary", getInventorySummary);
router.get("/overview", listInventoryOverview);
router.get("/search", searchInventory);
router.get("/availability/:productId", getAvailability);
router.get("/low-stock", getLowStock);
router.get("/out-of-stock", getOutOfStock);
router.post("/", createInventory);
router.post("/transfer", createStockTransfer);
router.get("/:id", getInventory);
router.put("/:id", updateInventory);
router.post("/:id/adjust", adjustInventory);
router.get("/:id/movements", listInventoryMovements);
router.get("/:id/status", getCalculatedStatus);
router.get("/product/:productId/movements", listInventoryMovementsByProduct);
router.get("/product/:productId/reconcile", reconcileInventory);
export default router;
