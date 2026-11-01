import mysql from "mysql2/promise";

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "tun_pipe_shop",
  // mysql2 serializes/parses JavaScript Date values as UTC. MySQL DATETIME has
  // no timezone; business-day queries intentionally pass UTC timestamp strings
  // created by dateUtils rather than relying on the host or session timezone.
  timezone: "+00:00",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export default pool;
