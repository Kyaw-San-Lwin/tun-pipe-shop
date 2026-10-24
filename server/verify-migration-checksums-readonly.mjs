import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

dotenv.config({
  path: new URL('./.env', import.meta.url),
  override: true,
  quiet: true
});

const targetDatabase = 'tun_pipe_shop_test';
const migrationDirectory = resolve(process.cwd(), 'database', 'migrations');

let connection;

try {
  if (!process.env.DB_HOST || !process.env.DB_USER ||
      !process.env.DB_PASSWORD) {
    throw new Error('Required database settings are missing from server/.env.');
  }

  const files = (await readdir(migrationDirectory))
    .filter(file => /^\d{4}_[a-z0-9_]+\.sql$/i.test(file))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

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

  const [tableCheck] = await connection.execute(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ?
       AND TABLE_NAME = 'schema_migrations'
       AND TABLE_TYPE = 'BASE TABLE'`,
    [targetDatabase]
  );

  if (tableCheck.length === 0) {
    throw new Error('schema_migrations table was not found.');
  }

  const [records] = await connection.query(
    'SELECT version, migrationName, checksum, executionMode FROM schema_migrations ORDER BY version'
  );

  const results = [];

  for (const file of files) {
    const version = file.slice(0, 4);
    const sql = await readFile(resolve(migrationDirectory, file), 'utf8');
    const localChecksum = createHash('sha256').update(sql).digest('hex');
    const record = records.find(row => row.version === version);

    results.push({
      version,
      localFile: file,
      recordFound: Boolean(record),
      storedNameMatches: record?.migrationName === file,
      checksumMatches: record?.checksum === localChecksum,
      executionMode: record?.executionMode ?? null
    });
  }

  const localVersions = new Set(files.map(file => file.slice(0, 4)));
  const extraRecords = records
    .filter(record => !localVersions.has(record.version))
    .map(record => record.version);

  console.log(JSON.stringify({
    database: selected[0].selectedDatabase,
    localMigrationCount: files.length,
    storedRecordCount: records.length,
    results,
    extraDatabaseVersions: extraRecords
  }, null, 2));
} catch (error) {
  console.error(`Read-only checksum verification failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => {});
}

