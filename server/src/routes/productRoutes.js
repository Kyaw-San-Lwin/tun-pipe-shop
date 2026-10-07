import { Router } from "express";
import { createProduct, getProduct, listProducts, updateProduct, updateProductStatus } from "../controllers/productController.js";
import { createProductUnit, listProductUnits, updateProductUnit, updateProductUnitStatus } from "../controllers/productUnitController.js";
import { getProductInventory } from "../controllers/inventoryController.js";
import { listPricingRules, createPricingRule } from "../controllers/pricingController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listProducts);
router.post("/", createProduct);
router.get("/:productId/units", listProductUnits);
router.post("/:productId/units", createProductUnit);
router.put("/units/:id", updateProductUnit);
router.patch("/units/:id/status", updateProductUnitStatus);
router.get("/:productId/pricing", listPricingRules);
router.post("/:productId/pricing", createPricingRule);
router.get("/:productId/inventory", getProductInventory);
router.get("/:id", getProduct);
router.put("/:id", updateProduct);
router.patch("/:id/status", updateProductStatus);

export default router;
