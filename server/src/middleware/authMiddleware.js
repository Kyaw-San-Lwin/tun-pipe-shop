import jwt from "jsonwebtoken";
import pool from "../config/db.js";

export async function authenticate(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    console.error("[AUTH] 401 No Bearer token for", req.method, req.originalUrl);
    return res.status(401).json({ message: "Authentication token is required." });
  }

  try {
    const token = authorization.slice(7);
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const [users] = await pool.execute(
      "SELECT userId, username, role, status FROM `user` WHERE userId = ?",
      [payload.userId],
    );

    const user = users[0];
    if (!user || user.status !== "Active") {
      console.error("[AUTH] 401 User not found or inactive for", req.method, req.originalUrl, "userId:", payload.userId);
      return res.status(401).json({ message: "This user account is not active." });
    }

    req.user = user;
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      console.error("[AUTH] 401 JWT error for", req.method, req.originalUrl, "-", error.message);
      return res.status(401).json({ message: "Your session is invalid or has expired." });
    }
    console.error("[AUTH] 500 DB error for", req.method, req.originalUrl, "-", error.message || error);
    return next(error);
  }
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      console.error("[AUTH] 403 Role check failed for", req.method, req.originalUrl, "role:", req.user.role, "required:", roles);
      return res.status(403).json({ message: "You do not have permission for this action." });
    }
    return next();
  };
}
