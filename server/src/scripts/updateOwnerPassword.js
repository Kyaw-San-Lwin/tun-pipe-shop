import "dotenv/config";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";

const username = process.env.SEED_OWNER_USERNAME;
const password = process.env.SEED_OWNER_PASSWORD;

if (!username || !password || password.length < 8) {
  console.error("SEED_OWNER_USERNAME and SEED_OWNER_PASSWORD (min 8 chars) environment variables are required.");
  process.exit(1);
}

try {
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await pool.execute(
    "UPDATE `user` SET passwordHash = ? WHERE username = ? AND role = 'Owner'",
    [passwordHash, username],
  );
  if (result.affectedRows > 0) {
    console.log(`Owner password updated for user '${username}'.`);
  } else {
    console.log(`No owner account found for username '${username}'. Run seedOwner.js first.`);
  }
} catch (error) {
  console.error("Error updating owner password:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
