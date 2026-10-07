import "dotenv/config";
import app from "./app.js";

const placeholderSecrets = new Set(["tun_pipe_shop_hinthada_2026_developed_by_kyaw_san_lwin"]);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || placeholderSecrets.has(process.env.JWT_SECRET)) {
  console.error("FATAL: JWT_SECRET must be a unique value of at least 32 characters.");
  process.exit(1);
}

const port = process.env.PORT || 5000;

app.listen(port, () => {
  console.log(`API running at http://localhost:${port}`);
});
