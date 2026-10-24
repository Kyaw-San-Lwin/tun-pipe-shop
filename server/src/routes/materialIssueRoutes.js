import { Router } from "express";
import {
  createMaterialIssue,
  createMaterialIssuePayment,
  collectMaterialIssueItem,
  getMaterialIssue,
  listMaterialIssues,
  returnMaterialIssueItem,
  updateMaterialIssueStatus,
} from "../controllers/materialIssueController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listMaterialIssues);
router.post("/", createMaterialIssue);
router.post("/:id/items/:itemId/collections", collectMaterialIssueItem);
router.post("/:id/items/:itemId/returns", returnMaterialIssueItem);
router.post("/:id/payments", createMaterialIssuePayment);
router.get("/:id", getMaterialIssue);
router.patch("/:id/status", updateMaterialIssueStatus);
export default router;
