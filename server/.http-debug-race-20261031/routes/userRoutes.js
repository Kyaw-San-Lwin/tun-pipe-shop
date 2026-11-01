import { Router } from "express";
import { createUser, getUser, listUsers, resetUserPassword, updateUser, updateUserStatus } from "../controllers/userController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const router = Router();
router.use(authenticate, allowRoles("Owner"));
router.get("/", listUsers);
router.post("/", createUser);
router.get("/:id", getUser);
router.put("/:id", updateUser);
router.patch("/:id/status", updateUserStatus);
router.patch("/:id/password", resetUserPassword);

export default router;
