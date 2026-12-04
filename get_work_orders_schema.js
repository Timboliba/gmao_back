require('dotenv').config({path: '../.env'});
const { pool } = require('./db/index');

async function main() {
  try {
    const { rows } = await pool.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'work_orders'
    `);
    console.log('work_orders Columns:');
    rows.forEach(r => console.log(`- ${r.column_name}: ${r.data_type}`));
  } catch (err) {
    console.error('Error:', err.message);
  } finally {
    await pool.end();
  }
}

main();
