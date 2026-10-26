import { Router } from "express";
import {
  cancelMaterialIssue,
  collectMaterialIssueItem,
  createMaterialIssue,
  createMaterialIssuePayment,
  getIssuePricePreview,
  getMaterialIssue,
  listMaterialIssues,
  returnMaterialIssueItem,
  updateMaterialIssue,
  updateMaterialIssueStatus,
} from "../controllers/materialIssueController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listMaterialIssues);
router.post("/", createMaterialIssue);
router.get("/price-preview", getIssuePricePreview);
router.post("/:id/items/:itemId/collections", collectMaterialIssueItem);
router.post("/:id/items/:itemId/returns", returnMaterialIssueItem);
router.post("/:id/payments", createMaterialIssuePayment);
router.get("/:id", getMaterialIssue);
router.patch("/:id/status", updateMaterialIssueStatus);
router.put("/:id", updateMaterialIssue);
router.delete("/:id", cancelMaterialIssue);
export default router;
