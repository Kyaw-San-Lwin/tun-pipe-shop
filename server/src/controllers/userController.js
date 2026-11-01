import bcrypt from "bcryptjs";
import pool from "../config/db.js";

const validRoles = ["Owner", "Staff"];
const validStatuses = ["Active", "Inactive"];
const userColumns = "userId, username, role, status, createdAt, updatedAt";

export function validateUser({ username, password, role, status }, passwordRequired) {
  if (!username?.trim()) return "Username is required.";
  if (passwordRequired && (!password || password.length < 8)) return "Password must contain at least 8 characters.";
  if (!validRoles.includes(role)) return "Role must be Owner or Staff.";
  if (!validStatuses.includes(status)) return "Status must be Active or Inactive.";
  return null;
}

export function validatePasswordReset(password) {
  if (typeof password !== "string" || password.length < 8) return "Password must contain at least 8 characters.";
  return null;
}

export async function listUsers(req, res, next) {
  try {
    const [users] = await pool.execute(`SELECT ${userColumns} FROM \`user\` ORDER BY username`);
    return res.json({ users });
  } catch (error) { return next(error); }
}

export async function getUser(req, res, next) {
  try {
    const [users] = await pool.execute(`SELECT ${userColumns} FROM \`user\` WHERE userId = ?`, [req.params.id]);
    if (!users[0]) return res.status(404).json({ message: "User not found." });
    return res.json({ user: users[0] });
  } catch (error) { return next(error); }
}

export async function createUser(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { username, password, role, status = "Active" } = req.body;
    const message = validateUser({ username, password, role, status }, true);
    if (message) return res.status(400).json({ message });
    await connection.beginTransaction();
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await connection.execute(
      "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, ?, ?, ?)",
      [username.trim(), passwordHash, role, status],
    );
    await connection.commit();
    const [users] = await connection.execute(`SELECT ${userColumns} FROM \`user\` WHERE userId = ?`, [result.insertId]);
    return res.status(201).json({ user: users[0] });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateUser(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const { username, role, status = "Active" } = req.body;
    const message = validateUser({ username, role, status }, false);
    if (message) return res.status(400).json({ message });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE `user` SET username = ?, role = ?, status = ? WHERE userId = ?",
      [username.trim(), role, status, req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: "User not found." });
    await connection.commit();
    return getUser(req, res, next);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

export async function updateUserStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Status must be Active or Inactive." });
    const [result] = await pool.execute("UPDATE `user` SET status = ? WHERE userId = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "User not found." });
    return res.json({ message: "User status updated." });
  } catch (error) { return next(error); }
}

export async function resetUserPassword(req, res, next) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ message: "A valid user is required." });
  if (userId === Number(req.user.userId)) {
    return res.status(409).json({ message: "Use Change Password in your own profile to update your password." });
  }
  const message = validatePasswordReset(req.body?.password);
  if (message) return res.status(400).json({ message });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[target]] = await connection.execute(
      "SELECT userId FROM `user` WHERE userId = ? FOR UPDATE", [userId],
    );
    if (!target) {
      await connection.rollback();
      return res.status(404).json({ message: "User not found." });
    }
    const passwordHash = await bcrypt.hash(req.body.password, 12);
    await connection.execute("UPDATE `user` SET passwordHash = ? WHERE userId = ?", [passwordHash, userId]);
    await connection.commit();
    return res.json({ message: "Password reset successfully." });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}
