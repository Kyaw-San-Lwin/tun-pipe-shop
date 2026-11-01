import { Router } from "express";
import {
  cancelSale,
  createSale,
  getSale,
  getRecentSales,
  listSales,
  validateSale,
  validateSaleItem,
  validSaleTypes,
  validStatuses,
} from "../controllers/saleController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listSales);
router.get("/recent", getRecentSales);
router.post("/", createSale);
router.get("/:id", getSale);
router.patch("/:id/cancel", cancelSale);

export { validateSale, validateSaleItem, validSaleTypes, validStatuses };
export default router;
