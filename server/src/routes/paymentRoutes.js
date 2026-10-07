import { Router } from "express";
import { createPayment, getPayment, listPayments } from "../controllers/paymentController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listPayments);
router.post("/", createPayment);
router.get("/:id", getPayment);

export default router;
