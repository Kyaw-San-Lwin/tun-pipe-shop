import express from "express";
import cors from "cors";
import morgan from "morgan";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import warehouseRoutes from "./routes/warehouseRoutes.js";
import inventoryRoutes from "./routes/inventoryRoutes.js";
import pricingRulesRoutes from "./routes/pricingRulesRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import customerAccountRoutes from "./routes/customerAccountRoutes.js";
import supplierRoutes from "./routes/supplierRoutes.js";
import saleRoutes from "./routes/saleRoutes.js";
import fulfilmentRoutes from "./routes/fulfilmentRoutes.js";
import goodsReceiptRoutes from "./routes/goodsReceiptRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import salesReturnRoutes from "./routes/salesReturnRoutes.js";
import deliveryRoutes from "./routes/deliveryRoutes.js";
import materialIssueRoutes from "./routes/materialIssueRoutes.js";
import externalProcurementRoutes from "./routes/externalProcurementRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import forecastRoutes from "./routes/forecastRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import { errorHandler, notFound } from "./middleware/errorMiddleware.js";
import { authenticate } from "./middleware/authMiddleware.js";
import { getAllDashboardData } from "./controllers/dashboardController.js";

const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN || ["http://localhost:5173", "http://127.0.0.1:5173"] }));
app.use(morgan("dev"));
app.use(express.json());

// During development (node --watch) the server restarts on file changes. The
// Vite proxy reuses keep-alive TCP connections, so the first request after a
// restart hits a dead socket and gets ECONNRESET. Sending "Connection: close"
// tells the proxy not to pool the socket, eliminating the first-login failure.
if (process.env.NODE_ENV !== "production") {
  app.use((_req, res, next) => {
    res.setHeader("Connection", "close");
    next();
  });
}

app.use((req, res, next) => {
  const originalSend = res.send;
  res.send = function (body) {
    if (res.statusCode === 401 || res.statusCode === 403) {
      console.error(`[RESPONSE] ${res.statusCode} ${req.method} ${req.originalUrl}`);
    }
    return originalSend.call(this, body);
  };
  next();
});

app.get("/api/health", (req, res) => {
  res.json({ message: "Tun Pipe Shop API is running" });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/warehouses", warehouseRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/pricing-rules", pricingRulesRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/customers", customerAccountRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/sales", saleRoutes);
app.use("/api/sales", fulfilmentRoutes);
app.use("/api/goods-receipts", goodsReceiptRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/sales-returns", salesReturnRoutes);
app.use("/api/deliveries", deliveryRoutes);
app.use("/api/material-issues", materialIssueRoutes);
app.use("/api/external-procurements", externalProcurementRoutes);
app.get("/api/dashboard", authenticate, getAllDashboardData);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/forecast", forecastRoutes);
app.use("/api/reports", reportRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;

