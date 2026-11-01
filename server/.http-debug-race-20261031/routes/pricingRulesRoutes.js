import { Router } from "express";
import {
  deletePricingRule,
  updatePricingRule,
  updatePricingRuleStatus,
} from "../controllers/pricingController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.put("/:id", allowRoles("Owner"), updatePricingRule);
router.delete("/:id", allowRoles("Owner"), deletePricingRule);
router.patch("/:id/status", allowRoles("Owner"), updatePricingRuleStatus);

export default router;
