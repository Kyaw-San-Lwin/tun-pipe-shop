import "dotenv/config";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";

const username = process.env.SEED_OWNER_USERNAME;
const password = process.env.SEED_OWNER_PASSWORD;

if (!username || !password) {
  console.error("Set SEED_OWNER_USERNAME and SEED_OWNER_PASSWORD in server/.env before seeding.");
  process.exitCode = 1;
} else if (password.length < 8) {
  console.error("SEED_OWNER_PASSWORD must contain at least 8 characters.");
  process.exitCode = 1;
} else {
  try {
    const [existingUsers] = await pool.execute(
      "SELECT userId FROM `user` WHERE username = ?",
      [username],
    );

    if (existingUsers[0]) {
      console.log(`Owner account '${username}' already exists; no changes were made.`);
    } else {
      const passwordHash = await bcrypt.hash(password, 12);
      await pool.execute(
        "INSERT INTO `user` (username, passwordHash, role, status) VALUES (?, ?, 'Owner', 'Active')",
        [username, passwordHash],
      );
      console.log(`Owner account '${username}' was created.`);
    }
  } catch (error) {
    console.error("Could not seed the owner account:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
