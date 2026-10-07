import { Router } from "express";
import { createExternalProcurement, getExternalProcurement, listExternalProcurements } from "../controllers/externalProcurementController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listExternalProcurements);
router.post("/", createExternalProcurement);
router.get("/:id", getExternalProcurement);

export default router;
