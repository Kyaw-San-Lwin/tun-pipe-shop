import mysql from "mysql2/promise";

const pool = mysql.createPool({
  host: "localhost",
  port: 3306,
  user: "root",
  password: "kyaw7373",
  database: "tun_pipe_shop",
});

try {
  // Check which allocations were created during voucher creation (legitimate)
  // In saleController, payment_allocation is created with the sale's own paymentAtVoucher
  // These are the only legitimate historical allocations

  // First, let's see the current state
  const [allAllocs] = await pool.query(`
    SELECT pa.allocationId, pa.paymentId, pa.saleId, pa.amount, pa.allocatedAt, p.paymentDate, s.saleDate, s.totalAmount, s.paymentAtVoucher
    FROM payment_allocation pa
    JOIN payment p ON p.paymentId = pa.paymentId
    JOIN sale s ON s.saleId = pa.saleId
    ORDER BY pa.allocatedAt ASC
    LIMIT 30
  `);
  console.log("Current allocations (first 30):");
  allAllocs.forEach((a) =>
    console.log(`  allocId=${a.allocationId} pay=${a.paymentId} sale=${a.saleId} amount=${a.amount} payDate=${a.paymentDate} saleDate=${a.saleDate} saleTotal=${a.totalAmount} payAtVoucher=${a.paymentAtVoucher}`)
  );

  // Check total allocated per sale
  const [perSale] = await pool.query(`
    SELECT s.saleId, s.totalAmount, COALESCE(SUM(pa.amount), 0) AS allocated
    FROM sale s
    LEFT JOIN payment_allocation pa ON pa.saleId = s.saleId
    WHERE s.saleType = 'Wholesale' AND s.status = 'Completed'
    GROUP BY s.saleId
    HAVING allocated > s.totalAmount
    ORDER BY (allocated - s.totalAmount) DESC
    LIMIT 20
  `);
  console.log(`\nSales with over-allocation (${perSale.length}):`);
  perSale.forEach((s) =>
    console.log(`  saleId=${s.saleId} total=${s.totalAmount} allocated=${s.allocated} over=${Number(s.allocated) - Number(s.totalAmount)}`)
  );

  // Check total allocated per payment
  const [perPay] = await pool.query(`
    SELECT p.paymentId, p.amount, COALESCE(SUM(pa.amount), 0) AS allocated
    FROM payment p
    LEFT JOIN payment_allocation pa ON pa.paymentId = p.paymentId
    GROUP BY p.paymentId
    HAVING allocated > p.amount
    LIMIT 20
  `);
  console.log(`\nPayments with over-allocation (${perPay.length}):`);
  perPay.forEach((p) =>
    console.log(`  paymentId=${p.paymentId} amount=${p.amount} allocated=${p.allocated}`)
  );
} catch (e) {
  console.error("Error:", e.message);
} finally {
  await pool.end();
}