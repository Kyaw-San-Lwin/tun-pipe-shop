import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

const CUTOFF = "2026-10-12 23:59:59";

async function getPool() {
  return mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "tun_pipe_shop",
    timezone: "+00:00",
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
  });
}

async function tableHasColumn(conn, tableName, columnName) {
  const [rows] = await conn.execute(
    "SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [tableName, columnName]
  );
  return Number(rows[0].cnt) > 0;
}

async function run() {
  const pool = await getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute("SET FOREIGN_KEY_CHECKS=0");

    const tables = [
      { name: "sale_fulfilment_allocation", dateCol: "allocatedAt" },
      { name: "payment_allocation", dateCol: "allocatedAt" },
      { name: "sales_return_item", refTable: "sales_return", refCol: "returnDate", refKey: "returnId" },
      { name: "sale_item", refTable: "sale", refCol: "saleDate", refKey: "saleId" },
      { name: "material_issue_item", refTable: "material_issue", refCol: "issueDate", refKey: "issueId" },
      { name: "inventory_movement", dateCol: "createdAt" },
      { name: "payment", dateCol: "paymentDate" },
      { name: "delivery", dateCol: "deliveryDate", extraCol: "deliverBy" },
      { name: "sales_return", dateCol: "returnDate" },
      { name: "forecast", dateCol: "forecastDate", cutoff: "2026-10-12" },
      { name: "external_procurement", dateCol: "createdAt", altCol: "requestDate" },
      { name: "material_issue", dateCol: "issueDate" },
      { name: "goods_receipt", dateCol: "receivedDate" },
      { name: "sale", dateCol: "saleDate", extraCol: "fulfilledAt" },
    ];

    let totalDeleted = 0;
    for (const t of tables) {
      const cutoff = t.cutoff || CUTOFF;

      if (t.refTable) {
        const sql = `DELETE FROM ${t.name} WHERE ${t.refKey} IN (SELECT ${t.refKey} FROM ${t.refTable} WHERE ${t.refCol} > ?)`;
        const [result] = await conn.execute(sql, [cutoff]);
        const deleted = result.affectedRows || 0;
        if (deleted > 0) console.log(`  ${t.name}: deleted ${deleted} future-dated records`);
        totalDeleted += deleted;
      } else {
        const candidateCols = [t.dateCol, t.extraCol, t.altCol].filter(Boolean);
        const existingCols = [];
        for (const col of candidateCols) {
          if (await tableHasColumn(conn, t.name, col)) {
            existingCols.push(col);
          }
        }
        if (existingCols.length === 0) {
          console.log(`  ${t.name}: skipped (no date columns found)`);
          continue;
        }
        const conditions = existingCols.map(c => `${c} > ?`).join(" OR ");
        const sql = `DELETE FROM ${t.name} WHERE ${conditions}`;
        const params = existingCols.map(() => cutoff);
        const [result] = await conn.execute(sql, params);
        const deleted = result.affectedRows || 0;
        if (deleted > 0) console.log(`  ${t.name}: deleted ${deleted} future-dated records`);
        totalDeleted += deleted;
      }
    }

    await conn.execute("SET FOREIGN_KEY_CHECKS=1");
    await conn.commit();

    console.log(`\nCleanup complete. Total records deleted: ${totalDeleted}`);
  } catch (error) {
    await conn.rollback();
    console.error("Cleanup failed:", error.message);
    throw error;
  } finally {
    conn.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error("Cleanup failed:", err.message);
  process.exit(1);
});
