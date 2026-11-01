import { Router } from "express";
import { createProduct, getProduct, listProducts, updateProduct, updateProductInventoryPolicy, updateProductStatus } from "../controllers/productController.js";
import { createProductUnit, deleteProductUnit, listProductUnits, updateProductUnit, updateProductUnitStatus } from "../controllers/productUnitController.js";
import { getProductInventory } from "../controllers/inventoryController.js";
import { listPricingRules, createPricingRule } from "../controllers/pricingController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);
router.get("/", listProducts);
router.post("/", createProduct);
router.get("/:productId/units", listProductUnits);
router.post("/:productId/units", createProductUnit);
router.put("/units/:id", updateProductUnit);
router.delete("/units/:id", deleteProductUnit);
router.patch("/units/:id/status", updateProductUnitStatus);
router.get("/:productId/pricing", listPricingRules);
router.post("/:productId/pricing", allowRoles("Owner"), createPricingRule);
router.get("/:productId/inventory", getProductInventory);
router.put("/:id/inventory-policy", updateProductInventoryPolicy);
router.get("/:id", getProduct);
router.put("/:id", updateProduct);
router.patch("/:id/status", updateProductStatus);

export default router;
