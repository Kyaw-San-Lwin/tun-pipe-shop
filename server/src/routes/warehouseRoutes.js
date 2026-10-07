import { Router } from "express";
import { createWarehouse, getWarehouse, getWarehouseInventory, listWarehouses, updateWarehouse, updateWarehouseStatus } from "../controllers/warehouseController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listWarehouses);
router.post("/", createWarehouse);
router.get("/:id", getWarehouse);
router.get("/:id/inventory", getWarehouseInventory);
router.put("/:id", updateWarehouse);
router.patch("/:id/status", updateWarehouseStatus);
export default router;
