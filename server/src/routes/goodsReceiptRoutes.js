import { Router } from "express";
import {
  createGoodsReceipt,
  createReceiptAllocation,
  getGoodsReceipt,
  listGoodsReceipts,
} from "../controllers/goodsReceiptController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listGoodsReceipts);
router.post("/", createGoodsReceipt);
router.get("/:id", getGoodsReceipt);
router.post("/:id/allocate", createReceiptAllocation);

export default router;
