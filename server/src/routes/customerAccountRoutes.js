import { Router } from "express";
import {
  getCustomerProfile,
  getCustomerPurchases,
  getCustomerPayments,
  getCustomerStatement,
  getCustomerOutstandingVouchers,
  getVoucherDetail,
  getPaymentDetail,
  recordPayment,
} from "../controllers/customerAccountController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate);

router.get("/:id/profile", getCustomerProfile);
router.get("/:id/purchases", getCustomerPurchases);
router.get("/:id/payments", getCustomerPayments);
router.get("/:id/statement", getCustomerStatement);
router.get("/:id/outstanding-vouchers", getCustomerOutstandingVouchers);
router.get("/:id/vouchers/:voucherId", getVoucherDetail);
router.get("/payments/:paymentId", getPaymentDetail);
router.post("/:id/payments", recordPayment);

export default router;
