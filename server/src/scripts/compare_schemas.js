import 'dotenv/config';
import mysql from 'mysql2/promise';

async function main() {
  const db1 = process.argv[2] || process.env.DB_NAME || 'tun_pipe_shop';
  const db2 = process.argv[3] || 'tun_pipe_shop_fresh_setup_20261031_sandbox';

  if (!process.env.DB_USER || !process.env.DB_PASSWORD) {
    throw new Error('DB_USER and DB_PASSWORD environment variables are required.');
  }

  const c = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
  });

  const [t1] = await c.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'", [db1]);
  const [t2] = await c.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'", [db2]);
  const names1 = new Set(t1.map(x => x.TABLE_NAME));
  const names2 = new Set(t2.map(x => x.TABLE_NAME));

  console.log(`=== Tables in [${db2}] but MISSING in [${db1}] ===`);
  for (const n of names2) if (!names1.has(n)) console.log('  +' + n);

  console.log(`\n=== Tables in [${db1}] but EXTRA (not in [${db2}]) ===`);
  for (const n of names1) if (!names2.has(n)) console.log('  -' + n);

  console.log('\n=== Column differences on shared tables ===');
  for (const tbl of [...names2].sort()) {
    if (!names1.has(tbl)) continue;
    const [c1] = await c.query("SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", [db1, tbl]);
    const [c2] = await c.query("SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", [db2, tbl]);
    const map1 = new Map(c1.map(x => [x.COLUMN_NAME, x]));
    const map2 = new Map(c2.map(x => [x.COLUMN_NAME, x]));

    const missingCols = [];
    const extraCols = [];
    const diffCols = [];

    for (const [col, info2] of map2) {
      if (!map1.has(col)) {
        missingCols.push(`${col} (${info2.COLUMN_TYPE}, nullable: ${info2.IS_NULLABLE})`);
      } else {
        const info1 = map1.get(col);
        const issues = [];
        if (info1.IS_NULLABLE !== info2.IS_NULLABLE) {
          issues.push(`nullable: ${info1.IS_NULLABLE} -> ${info2.IS_NULLABLE}`);
        }
        if (info1.COLUMN_TYPE !== info2.COLUMN_TYPE) {
          // Ignore signed vs unsigned int differences if deliberate
          if (!((info1.COLUMN_TYPE === 'int' && info2.COLUMN_TYPE === 'int unsigned') ||
                (info1.COLUMN_TYPE === 'bigint' && info2.COLUMN_TYPE === 'bigint unsigned'))) {
            issues.push(`type: ${info1.COLUMN_TYPE} -> ${info2.COLUMN_TYPE}`);
          }
        }
        if (issues.length > 0) {
          diffCols.push(`${col} (${issues.join(', ')})`);
        }
      }
    }

    for (const [col, info1] of map1) {
      if (!map2.has(col)) {
        extraCols.push(`${col} (${info1.COLUMN_TYPE})`);
      }
    }

    if (missingCols.length > 0 || extraCols.length > 0 || diffCols.length > 0) {
      console.log(`Table [${tbl}]:`);
      if (missingCols.length > 0) console.log('  Missing columns:', missingCols);
      if (extraCols.length > 0) console.log('  Extra columns:', extraCols);
      if (diffCols.length > 0) console.log('  Differences:', diffCols);
    }
  }

  await c.end();
}

main().catch(console.error);
