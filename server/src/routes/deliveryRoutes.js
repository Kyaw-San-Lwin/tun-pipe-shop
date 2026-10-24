import { Router } from "express";
import { createDelivery, getDelivery, getSaleDeliveryLines, listDeliveries, updateDeliveryStatus } from "../controllers/deliveryController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listDeliveries);
router.post("/", createDelivery);
router.get("/sales/:saleId/lines", getSaleDeliveryLines);
router.get("/:id", getDelivery);
router.patch("/:id/status", updateDeliveryStatus);

export default router;
