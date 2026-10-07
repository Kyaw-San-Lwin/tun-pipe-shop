import { Router } from "express";
import {
  updatePricingRule,
  updatePricingRuleStatus,
} from "../controllers/pricingController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.put("/:id", updatePricingRule);
router.patch("/:id/status", updatePricingRuleStatus);

export default router;
