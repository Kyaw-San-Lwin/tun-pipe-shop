import { Router } from "express";
import {
  createGoodsReceipt,
  createReceiptAllocation,
  getGoodsReceipt,
  listGoodsReceipts,
  updateGoodsReceiptStatus,
} from "../controllers/goodsReceiptController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate, allowRoles("Owner"));
router.get("/", listGoodsReceipts);
router.post("/", createGoodsReceipt);
router.patch("/:id/status", updateGoodsReceiptStatus);
router.get("/:id", getGoodsReceipt);
router.post("/:id/allocate", createReceiptAllocation);

export default router;
