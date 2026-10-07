import { Router } from "express";
import { createSupplier, getSupplier, listSuppliers, updateSupplier, updateSupplierStatus } from "../controllers/supplierController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listSuppliers);
router.post("/", createSupplier);
router.get("/:id", getSupplier);
router.put("/:id", updateSupplier);
router.patch("/:id/status", updateSupplierStatus);

export default router;
