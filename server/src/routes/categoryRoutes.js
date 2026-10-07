import { Router } from "express";
import { createCategory, getCategory, listCategories, updateCategory, updateCategoryStatus } from "../controllers/categoryController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listCategories);
router.post("/", createCategory);
router.get("/:id", getCategory);
router.put("/:id", updateCategory);
router.patch("/:id/status", updateCategoryStatus);

export default router;
