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

  const [rows] = await connection.query('SELECT DATABASE() AS selectedDatabase');

  if (rows[0]?.selectedDatabase !== targetDatabase) {
    throw new Error('Safety check failed: connected to the wrong database.');
  }

  const [columns] = await connection.execute(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName,
            COLUMN_TYPE AS columnType, IS_NULLABLE AS isNullable,
            COLUMN_DEFAULT AS columnDefault
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ?
       AND (
         COLUMN_NAME IN (
           'inventoryTrackingStatus', 'inventoryUnitId',
           'inventoryUnitsPerUnit', 'inventoryQuantity',
           'reorderLevel', 'totalReorderLevel',
           'mainShopReorderLevel', 'unit'
         )
       )
     ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    [targetDatabase]
  );

  console.log(JSON.stringify({
    database: rows[0].selectedDatabase,
    columns
  }, null, 2));
} catch (error) {
  console.error(`Read-only check failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => {});
}
