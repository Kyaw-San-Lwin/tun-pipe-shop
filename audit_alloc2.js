import mysql from "mysql2/promise";

const pool = mysql.createPool({
  host: "localhost",
  port: 3306,
  user: "root",
  password: "kyaw7373",
  database: "tun_pipe_shop",
});

try {
  // Check: are there any allocations where allocatedAt matches the sale date?
  // (These would be legitimate voucher-creation allocations)
  const [legit] = await pool.query(`
    SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt, s.saleDate, s.paymentAtVoucher
    FROM payment_allocation pa
    JOIN sale s ON s.saleId = pa.saleId
    WHERE ABS(DATEDIFF(pa.allocatedAt, s.saleDate)) <= 1
    LIMIT 10
  `);
  console.log(`Allocations with allocatedAt near saleDate (${legit.length}):`);
  legit.forEach((a) =>
    console.log(`  allocId=${a.allocationId} pay=${a.paymentId} sale=${a.saleId} amount=${a.amount} payAtVoucher=${a.paymentAtVoucher}`)
  );

  // Check total allocations count
  const [total] = await pool.query("SELECT COUNT(*) AS cnt FROM payment_allocation");
  console.log(`\nTotal allocations: ${total[0].cnt}`);

  // Check: how many sales have paymentAtVoucher > 0?
  const [withPay] = await pool.query(
    "SELECT COUNT(*) AS cnt FROM sale WHERE saleType = 'Wholesale' AND status = 'Completed' AND paymentAtVoucher > 0"
  );
  console.log(`Sales with paymentAtVoucher > 0: ${withPay[0].cnt}`);
} catch (e) {
  console.error("Error:", e.message);
} finally {
  await pool.end();
}