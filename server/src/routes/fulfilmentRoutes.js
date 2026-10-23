import { Router } from "express";
import { fulfilItem, getFulfilment } from "../controllers/fulfilmentController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);

// GET /api/sales/:id/fulfilment
router.get("/:saleId/fulfilment", getFulfilment);
// POST /api/sales/:id/fulfilment/items
router.post("/:saleId/fulfilment/items", fulfilItem);

export default router;