import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/db.js";

function publicUser(user) {
  return { userId: user.userId, username: user.username, role: user.role, status: user.status };
}

export function validateRegistration(data) {
  if (!data.username?.trim()) return "Username is required.";
  if (!data.password || data.password.length < 8) return "Password must contain at least 8 characters.";
  if (data.password !== data.confirmPassword) return "Passwords do not match.";
  return null;
}

export function validateProfileUpdate(data) {
  if (typeof data.username !== "string" || !data.username.trim()) return "Username is required.";
  if (data.username.trim().length > 100) return "Username must be 100 characters or fewer.";
  if (typeof data.currentPassword !== "string" || !data.currentPassword) return "Enter your current password to update your profile.";
  return null;
}

export async function login(req, res, next) {
  try {
    const username = req.body.username?.trim();
    const { password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: "Username and password are required." });
    }

    const [users] = await pool.execute(
      "SELECT userId, username, passwordHash, role, status FROM `user` WHERE username = ?",
      [username],
    );
    const user = users[0];

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: "Invalid username or password." });
    }

    if (user.status !== "Active") {
      return res.status(403).json({ message: "This user account is inactive." });
    }

    const token = jwt.sign(
      { userId: user.userId, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "8h" },
    );

    return res.json({ token, user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
}

export async function register(req, res, next) {
  try {
    const message = validateRegistration(req.body);
    if (message) return res.status(400).json({ message });

    const { username, password } = req.body;
    const trimmedUsername = username.trim();

    const [existing] = await pool.execute("SELECT userId FROM `user` WHERE username = ?", [trimmedUsername]);
    if (existing[0]) {
      return res.status(409).json({ message: "Username already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, ?, 'Staff', 'Active')",
      [trimmedUsername, passwordHash],
    );

    const [users] = await pool.execute(
      "SELECT userId, username, role, status FROM `user` WHERE userId = ?",
      [result.insertId],
    );

    return res.status(201).json({ user: publicUser(users[0]) });
  } catch (error) {
    return next(error);
  }
}

export async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: "All password fields are required." });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ message: "New password must be at least 8 characters." });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match." });
    }

    const [users] = await pool.execute(
      "SELECT userId, passwordHash FROM `user` WHERE userId = ?",
      [req.user.userId],
    );
    const user = users[0];

    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(401).json({ message: "Current password is incorrect." });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await pool.execute("UPDATE `user` SET passwordHash = ? WHERE userId = ?", [passwordHash, req.user.userId]);

    return res.json({ message: "Password changed successfully." });
  } catch (error) {
    return next(error);
  }
}

export async function logout(_req, res) {
  return res.json({ message: "Logged out. Please discard the token on the client side." });
}

export async function profile(req, res) {
  return res.json({ user: publicUser(req.user) });
}

export async function updateProfile(req, res, next) {
  const data = req.body || {};
  const validationError = validateProfileUpdate(data);
  if (validationError) return res.status(400).json({ message: validationError });

  const username = data.username.trim();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.execute(
      "SELECT userId, passwordHash FROM `user` WHERE userId = ? AND status = 'Active' FOR UPDATE",
      [req.user.userId],
    );
    if (!user || !(await bcrypt.compare(data.currentPassword, user.passwordHash))) {
      await connection.rollback();
      return res.status(401).json({ message: "Current password is incorrect." });
    }

    const [conflicts] = await connection.execute(
      "SELECT userId FROM `user` WHERE username = ? AND userId <> ? LIMIT 1",
      [username, req.user.userId],
    );
    if (conflicts.length) {
      await connection.rollback();
      return res.status(409).json({ message: "That username is already in use." });
    }

    await connection.execute("UPDATE `user` SET username = ? WHERE userId = ?", [username, req.user.userId]);
    const [[updatedUser]] = await connection.execute(
      "SELECT userId, username, role, status FROM `user` WHERE userId = ?",
      [req.user.userId],
    );
    await connection.commit();
    return res.json({ user: publicUser(updatedUser) });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "That username is already in use." });
    }
    return next(error);
  } finally {
    connection.release();
  }
}
