import { Router } from "express";
import { createCustomer, getCustomer, listCustomers, updateCustomer, updateCustomerStatus } from "../controllers/customerController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listCustomers);
router.post("/", createCustomer);
router.get("/:id", getCustomer);
router.put("/:id", updateCustomer);
router.patch("/:id/status", updateCustomerStatus);

export default router;
