const dbManager = require('../services/dbManager');

exports.getAll = async (req, res) => {
  try {
    const logs = await dbManager.getAll('logs');
    res.json(logs);
  } catch (error) {
    console.error('Error fetching logs:', error);
    res.error('Database error', 500);
  }
};
