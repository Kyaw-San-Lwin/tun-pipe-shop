import { Router } from "express";
import {
  compareProductForecasts,
  getProductForecastResults,
  getProductSalesHistory,
  listForecastProducts,
  listForecastResults,
  runForecast,
} from "../controllers/forecastController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, allowRoles("Owner"));
router.get("/products", listForecastProducts);
router.get("/products/:productId", getProductSalesHistory);
router.post("/run", runForecast);
router.get("/results", listForecastResults);
router.get("/results/:productId", getProductForecastResults);
router.get("/compare/:productId", compareProductForecasts);

export default router;
