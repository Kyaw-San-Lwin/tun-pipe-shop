import { Router } from "express";
import {
  createMaterialIssue,
  getMaterialIssue,
  listMaterialIssues,
  updateMaterialIssueStatus,
} from "../controllers/materialIssueController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listMaterialIssues);
router.post("/", createMaterialIssue);
router.get("/:id", getMaterialIssue);
router.patch("/:id/status", updateMaterialIssueStatus);
export default router;
