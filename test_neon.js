const { Pool } = require('pg');
require('dotenv').config();

console.log('Testing connection to Neon DB:');
console.log('Host:', process.env.DB_HOST);
console.log('Database:', process.env.DB_NAME);

// pg reads PGSSLMODE=require from env if set
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('Connection failed:', err.message);
  } else {
    console.log('Connection successful! Current time on remote DB:', res.rows[0].now);
  }
  pool.end();
});
