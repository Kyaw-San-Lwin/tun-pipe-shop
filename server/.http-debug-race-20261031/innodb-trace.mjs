import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
dotenv.config({ path: 'server/.env' });
const expected = 'tun_pipe_shop_http_regression_20261031_sandbox';
const connection = await mysql.createConnection({host:process.env.DB_HOST||'localhost',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',database:expected});
try {
 const [[identity]] = await connection.query('SELECT DATABASE() AS databaseName');
 if(identity.databaseName !== expected) throw new Error('Unexpected database identity');
 const [[status]] = await connection.query('SHOW ENGINE INNODB STATUS');
 const text = status.Status || '';
 const deadlock = text.slice(text.indexOf('LATEST DETECTED DEADLOCK'), text.indexOf('LATEST DETECTED DEADLOCK') + 9000);
 console.log('DATABASE=' + identity.databaseName);
 console.log(deadlock || 'No retained deadlock trace.');
} finally { await connection.end(); }