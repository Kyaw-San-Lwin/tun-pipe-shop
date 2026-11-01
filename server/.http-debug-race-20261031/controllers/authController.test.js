import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { updateProfile, validateProfileUpdate } from "./authController.js";

test("profile updates require a username and current password", () => {
  assert.equal(validateProfileUpdate({ username: "new-name", currentPassword: "old-password" }), null);
  assert.equal(validateProfileUpdate({ username: " ", currentPassword: "old-password" }), "Username is required.");
  assert.equal(validateProfileUpdate({ username: "new-name" }), "Enter your current password to update your profile.");
});

test("profile update usernames respect the existing database field length", () => {
  assert.equal(validateProfileUpdate({ username: "x".repeat(101), currentPassword: "old-password" }), "Username must be 100 characters or fewer.");
  assert.equal(validateProfileUpdate({ username: 42, currentPassword: "old-password" }), "Username is required.");
});

test("profile update changes only the authenticated user's username", async (t) => {
  const originalGetConnection = pool.getConnection;
  const statementLog = [];
  const passwordHash = bcrypt.hashSync("correct-password", 4);
  const connection = {
    async beginTransaction() { statementLog.push("BEGIN"); },
    async execute(sql, values) {
      statementLog.push({ sql, values });
      if (sql.startsWith("SELECT userId, passwordHash")) return [[{ userId: 5, passwordHash }], []];
      if (sql.startsWith("SELECT userId FROM")) return [[], []];
      if (sql.startsWith("SELECT userId, username, role, status")) {
        return [[{ userId: 5, username: "new-name", role: "Staff", status: "Active" }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
    async commit() { statementLog.push("COMMIT"); },
    async rollback() { statementLog.push("ROLLBACK"); },
    release() { statementLog.push("RELEASE"); },
  };
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  let body;
  let statusCode = 200;
  const response = {
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
  };
  await updateProfile(
    { user: { userId: 5 }, params: { id: "2" }, body: { username: "new-name", currentPassword: "correct-password", role: "Owner", status: "Inactive" } },
    response,
    (error) => { throw error; },
  );

  assert.equal(statusCode, 200);
  assert.deepEqual(body.user, { userId: 5, username: "new-name", role: "Staff", status: "Active" });
  const update = statementLog.find((entry) => typeof entry === "object" && entry.sql.startsWith("UPDATE"));
  assert.deepEqual(update.values, ["new-name", 5]);
  assert.equal(statementLog.at(-2), "COMMIT");
});
