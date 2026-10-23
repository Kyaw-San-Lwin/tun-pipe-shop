import { hashLogicalRequest, isValidIdempotencyKey } from "./idempotency.js";

export async function claimPaymentRequest(connection, { userId, scope, key, payload }) {
  if (!isValidIdempotencyKey(key)) {
    await connection.rollback();
    return { error: { status: 400, message: "A valid Idempotency-Key header is required." } };
  }
  const requestHash = hashLogicalRequest(payload);
  try {
    await connection.execute(
      `INSERT INTO payment_idempotency (userId, requestScope, idempotencyKey, requestHash)
       VALUES (?, ?, ?, ?)`,
      [userId, scope, key, requestHash],
    );
    return { requestHash };
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    await connection.rollback();
    const [[previous]] = await connection.execute(
      `SELECT requestHash, responseStatus, responseBody FROM payment_idempotency
        WHERE userId = ? AND requestScope = ? AND idempotencyKey = ?`,
      [userId, scope, key],
    );
    if (!previous) throw error;
    if (previous.requestHash !== requestHash) {
      return { error: { status: 409, message: "This Idempotency-Key was already used with a different payment request." } };
    }
    if (!previous.responseStatus || !previous.responseBody) {
      return { error: { status: 503, message: "The earlier payment result is not available. Retry with the same Idempotency-Key." } };
    }
    const body = typeof previous.responseBody === "string" ? JSON.parse(previous.responseBody) : previous.responseBody;
    return { replay: true, status: Number(previous.responseStatus), body };
  }
}

export async function storePaymentResponse(connection, { userId, scope, key, requestHash, status, body }) {
  await connection.execute(
    `UPDATE payment_idempotency SET responseStatus = ?, responseBody = ?
      WHERE userId = ? AND requestScope = ? AND idempotencyKey = ? AND requestHash = ?`,
    [status, JSON.stringify(body), userId, scope, key, requestHash],
  );
}
