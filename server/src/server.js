import "dotenv/config";
import app from "./app.js";

const placeholderSecrets = new Set(["tun_pipe_shop_hinthada_2026_developed_by_kyaw_san_lwin"]);

// In non‑production environments allow a generated fallback secret to avoid startup failure when .env is missing.
// Activate only for explicit development or test runs to avoid accidental activation in production.
if ((process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || placeholderSecrets.has(process.env.JWT_SECRET))) {
  // Generate a cryptographically‑secure dev secret (32 hex chars) – sufficient for local testing.
  const { randomBytes } = await import('crypto');
  const secureRandom = randomBytes(16).toString('hex'); // 32 characters
  process.env.JWT_SECRET = `dev-secret-${secureRandom}-fallback`;
}
if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET must be a unique value of at least 32 characters.");
  process.exit(1);
}

const port = process.env.PORT || 5000;

app.listen(port, "0.0.0.0", () => {
  console.log(`API running at http://localhost:${port}`);
});
