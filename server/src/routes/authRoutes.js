import { Router } from "express";
import { login, register, changePassword, logout, profile, updateProfile } from "../controllers/authController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.post("/login", login);
router.post("/register", authenticate, register);
router.post("/change-password", authenticate, changePassword);
router.post("/logout", authenticate, logout);
router.get("/profile", authenticate, profile);
router.put("/profile", authenticate, updateProfile);

export default router;
