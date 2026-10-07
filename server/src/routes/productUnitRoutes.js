import { Router } from "express";
import {
  createProductUnit,
  listProductUnits,
  updateProductUnit,
  updateProductUnitStatus,
} from "../controllers/productUnitController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/:productId/units", listProductUnits);
router.post("/:productId/units", createProductUnit);
router.put("/units/:id", updateProductUnit);
router.patch("/units/:id/status", updateProductUnitStatus);

export default router;
