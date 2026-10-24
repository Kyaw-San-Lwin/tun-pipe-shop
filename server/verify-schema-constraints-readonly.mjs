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

  const [foreignKeys] = await connection.execute(
    `SELECT TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME,
            REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = ?
       AND REFERENCED_TABLE_NAME IS NOT NULL
     ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION`,
    [targetDatabase]
  );

  const [uniqueIndexes] = await connection.execute(
    `SELECT TABLE_NAME, INDEX_NAME, GROUP_CONCAT(COLUMN_NAME
              ORDER BY SEQ_IN_INDEX SEPARATOR ', ') AS columnsInIndex
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ?
       AND NON_UNIQUE = 0
     GROUP BY TABLE_NAME, INDEX_NAME
     ORDER BY TABLE_NAME, INDEX_NAME`,
    [targetDatabase]
  );

  const [checkConstraints] = await connection.execute(
    `SELECT tc.TABLE_NAME, tc.CONSTRAINT_NAME, cc.CHECK_CLAUSE
     FROM information_schema.TABLE_CONSTRAINTS tc
     JOIN information_schema.CHECK_CONSTRAINTS cc
       ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
      AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
     WHERE tc.CONSTRAINT_SCHEMA = ?
       AND tc.CONSTRAINT_TYPE = 'CHECK'
     ORDER BY tc.TABLE_NAME, tc.CONSTRAINT_NAME`,
    [targetDatabase]
  );

  console.log(JSON.stringify({
    database: selected[0].selectedDatabase,
    foreignKeyCount: foreignKeys.length,
    foreignKeys,
    uniqueIndexCount: uniqueIndexes.length,
    uniqueIndexes,
    checkConstraintCount: checkConstraints.length,
    checkConstraints
  }, null, 2));
} catch (error) {
  console.error(`Read-only constraint verification failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => {});
}
