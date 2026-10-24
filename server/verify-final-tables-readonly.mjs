import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config({
  path: new URL('./.env', import.meta.url),
  override: true,
  quiet: true
});

const targetDatabase = 'tun_pipe_shop_test';
let connection;

try {
  connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: targetDatabase,
    multipleStatements: false,
    connectTimeout: 10000
  });

  const [selected] = await connection.query(
    'SELECT DATABASE() AS selectedDatabase'
  );

  if (selected[0]?.selectedDatabase !== targetDatabase) {
    throw new Error('Safety check failed: unexpected database selected.');
  }

  const [objects] = await connection.execute(
    `SELECT TABLE_NAME, TABLE_TYPE
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ?
     ORDER BY TABLE_TYPE, TABLE_NAME`,
    [targetDatabase]
  );

  const tables = objects.filter(object => object.TABLE_TYPE === 'BASE TABLE');
  const views = objects.filter(object => object.TABLE_TYPE === 'VIEW');

  console.log(JSON.stringify({
    database: selected[0].selectedDatabase,
    baseTableCount: tables.length,
    viewCount: views.length,
    baseTables: tables.map(object => object.TABLE_NAME),
    views: views.map(object => object.TABLE_NAME)
  }, null, 2));
} catch (error) {
  console.error(`Read-only table inventory failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => {});
}
