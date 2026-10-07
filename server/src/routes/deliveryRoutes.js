import { Router } from "express";
import { createDelivery, getDelivery, listDeliveries, updateDeliveryStatus } from "../controllers/deliveryController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listDeliveries);
router.post("/", createDelivery);
router.get("/:id", getDelivery);
router.patch("/:id/status", updateDeliveryStatus);

export default router;
