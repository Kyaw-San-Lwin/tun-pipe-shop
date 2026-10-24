import { Router } from "express";
import {
  createPricingRule,
  deletePricingRule,
  listPricingRules,
  updatePricingRule,
  updatePricingRuleStatus,
} from "../controllers/pricingController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router({ mergeParams: true });
router.use(authenticate);
router.get("/:productId/pricing", listPricingRules);
router.post("/:productId/pricing", createPricingRule);
router.put("/:pricingRuleId", updatePricingRule);
router.delete("/:pricingRuleId", deletePricingRule);
router.patch("/:pricingRuleId/status", updatePricingRuleStatus);

export default router;
