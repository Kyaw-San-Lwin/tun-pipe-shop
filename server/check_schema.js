import mysql from "mysql2/promise";

const pool = mysql.createPool({
  host: "localhost",
  port: 3306,
  user: "root",
  password: "kyaw7373",
  database: "tun_pipe_shop",
});

try {
  const [cols] = await pool.query(
    "SHOW COLUMNS FROM sale WHERE Field = 'fulfilmentStatus'"
  );
  console.log("fulfilmentStatus enum:", cols[0].Type);

  const [siCols] = await pool.query(
    "SHOW COLUMNS FROM sale_item WHERE Field = 'fulfilledQuantity'"
  );
  console.log("fulfilledQuantity:", siCols[0].Type, siCols[0].Default);

  const [tables] = await pool.query("SHOW TABLES LIKE 'sale_fulfilment%'");
  console.log("fulfilment tables:", tables.map((t) => Object.values(t)[0]));

  const [paCols] = await pool.query("SHOW COLUMNS FROM payment_allocation");
  console.log("payment_allocation columns:", paCols.map((c) => c.Field).join(", "));

  const [allocCols] = await pool.query("SHOW COLUMNS FROM sale_fulfilment_allocation");
  console.log("sale_fulfilment_allocation columns:", allocCols.map((c) => c.Field).join(", "));
} catch (e) {
  console.error("Error:", e.message);
} finally {
  await pool.end();
}