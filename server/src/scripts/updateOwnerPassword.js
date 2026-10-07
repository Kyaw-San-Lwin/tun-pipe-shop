import "dotenv/config";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";

const username = process.env.SEED_OWNER_USERNAME;
const password = "TunPipe@2026";

try {
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await pool.execute(
    "UPDATE `user` SET passwordHash = ? WHERE username = ? AND role = 'Owner'",
    [passwordHash, username],
  );
  if (result.affectedRows > 0) {
    console.log(`Owner password updated to '${password}' for user '${username}'.`);
  } else {
    console.log(`No owner account found for username '${username}'. Run seedOwner.js first.`);
  }
} catch (error) {
  console.error("Error updating owner password:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
