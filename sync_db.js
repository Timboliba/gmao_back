require('dotenv').config({path: '../.env'});
const dbManager = require('./services/dbManager');

console.log('Starting manual DB synchronization...');

async function run() {
  try {
    const client = await dbManager.pool.connect();
    client.release();
    console.log('Connected to PostgreSQL successfully.');
    
    console.log('Executing offline synchronization queue...');
    await dbManager.sync();
    
    console.log('Synchronization completed successfully!');
  } catch (err) {
    console.error('Synchronization failed:', err.message);
  } finally {
    await dbManager.pool.end();
  }
}

run();
