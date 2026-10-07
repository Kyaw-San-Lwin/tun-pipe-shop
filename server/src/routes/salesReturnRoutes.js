import { Router } from "express";
import { createSalesReturn, getSalesReturn, listSalesReturns } from "../controllers/salesReturnController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listSalesReturns);
router.post("/", createSalesReturn);
router.get("/:id", getSalesReturn);

export default router;
