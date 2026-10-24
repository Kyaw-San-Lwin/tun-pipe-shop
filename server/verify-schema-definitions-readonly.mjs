import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config({
  path: new URL('./.env', import.meta.url),
  override: true,
  quiet: true
});

const targetDatabase = 'tun_pipe_shop_test';
const targets = [
  ['TABLE', 'material_issue_item'],
  ['TABLE', 'product_unit'],
  ['TABLE', 'delivery_item'],
  ['TABLE', 'pricing_rule'],
  ['VIEW', 'v_inventory_overview']
];

let connection;

try {
  if (!process.env.DB_HOST || !process.env.DB_USER ||
      !process.env.DB_PASSWORD) {
    throw new Error('Required database settings are missing from server/.env.');
  }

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

  console.log(`Database: ${targetDatabase}`);

  for (const [objectType, objectName] of targets) {
    const [exists] = await connection.execute(
      `SELECT TABLE_NAME
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
         AND TABLE_NAME = ?
         AND TABLE_TYPE = ?`,
      [targetDatabase, objectName,
       objectType === 'VIEW' ? 'VIEW' : 'BASE TABLE']
    );

    if (exists.length === 0) {
      console.log(`\n--- ${objectType} ${objectName}: NOT FOUND ---`);
      continue;
    }

    const [definition] = await connection.query(
      `SHOW CREATE ${objectType} \`${objectName}\``
    );

    const createKey = Object.keys(definition[0]).find(
      key => key.toLowerCase().startsWith('create ')
    );

    console.log(`\n--- ${objectType} ${objectName} ---`);
    console.log(definition[0][createKey]);
  }
} catch (error) {
  console.error(`Read-only inspection failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => {});
}
