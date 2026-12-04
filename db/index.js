const { Pool } = require('pg');
const path = require('path');

// Ensure root .env is loaded regardless of process.cwd()
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD ? String(process.env.DB_PASSWORD) : '',
  database: process.env.DB_NAME || 'gmao_db',
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool
};
