const fs = require('fs');
const path = require('path');
const { pool } = require('../db');

const LOCAL_DB_DIR = path.join(__dirname, '../local_db');
const SYNC_QUEUE_FILE = path.join(LOCAL_DB_DIR, 'sync_queue.json');

// Ensure local db directory exists
if (!fs.existsSync(LOCAL_DB_DIR)) {
  fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
}

let isDbOnline = true;
let isSyncing = false;

// Security: Whitelist of allowed tables & columns to prevent SQL Injection
const ALLOWED_TABLES = new Set([
  'users',
  'equipment',
  'spare_parts',
  'work_orders',
  'notifications',
  'equipment_documents',
  'logs',
  'equipment_spare_parts',
  'preventive_plans',
  'manufacturers',
  'work_order_spare_parts',
  'equipment_counters',
  'purchase_orders',
  'purchase_order_items'
]);

const ALLOWED_COLUMNS = {
  users: new Set(['username', 'password', 'role', 'full_name', 'employee_id', 'email', 'phone', 'department', 'contract_type', 'start_date', 'team', 'supervisor', 'skills', 'certifications', 'language']),
  equipment: new Set(['name', 'type', 'status', 'location', 'acquisition_date', 'internal_code', 'serial_number', 'manufacturer', 'model', 'photo_url', 'site', 'building', 'zone', 'exact_location', 'criticality', 'counter_type', 'warranty_expiration', 'technical_specs', 'technical_description']),
  spare_parts: new Set(['sku', 'category', 'name', 'manufacturer', 'model', 'unit', 'quantity', 'min_quantity', 'warehouse', 'location', 'price', 'supplier', 'tax_rate', 'photo_url', 'tech_sheet_name', 'tech_sheet_url']),
  work_orders: new Set(['title', 'description', 'equipment_id', 'status', 'type', 'priority', 'technician_id', 'scheduled_date', 'completed_date', 'production_stop', 'specific_location', 'detection_date', 'created_at', 'time_spent_hours', 'failure_cause', 'diagnosis', 'corrective_action']),
  notifications: new Set(['spare_part_id', 'type', 'message', 'is_read', 'target_role', 'created_at']),
  equipment_documents: new Set(['equipment_id', 'file_name', 'file_url', 'document_type', 'uploaded_at']),
  logs: new Set(['action', 'user_name', 'user_role', 'created_at']),
  equipment_spare_parts: new Set(['equipment_id', 'spare_part_id']),
  preventive_plans: new Set(['name', 'equipment', 'equipment_id', 'frequency', 'last_execution', 'next_due_date', 'last_generated_at', 'status', 'zone', 'equipment_type', 'priority', 'is_overdue', 'created_at']),
  manufacturers: new Set(['name', 'category', 'logo_bg', 'contact_name', 'phone', 'email', 'address', 'machines_count', 'status', 'rating', 'created_at']),
  work_order_spare_parts: new Set(['work_order_id', 'spare_part_id', 'quantity_used', 'unit_price', 'created_at']),
  equipment_counters: new Set(['equipment_id', 'counter_value', 'recorded_at', 'recorded_by']),
  purchase_orders: new Set(['reference', 'supplier_name', 'status', 'total_amount', 'notes', 'ordered_at', 'received_at', 'created_by', 'created_at']),
  purchase_order_items: new Set(['purchase_order_id', 'spare_part_id', 'quantity', 'unit_price'])
};

const filterSafeColumns = (tableName, data) => {
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`Table non autorisée : ${tableName}`);
  }
  const allowed = ALLOWED_COLUMNS[tableName];
  if (!allowed) {
    throw new Error(`Schéma introuvable pour la table : ${tableName}`);
  }
  const safeData = {};
  for (const [key, val] of Object.entries(data)) {
    if (/^[a-zA-Z0-9_]+$/.test(key) && allowed.has(key)) {
      safeData[key] = val;
    }
  }
  return safeData;
};

// Helpers for JSON
const getTableFilePath = (tableName) => path.join(LOCAL_DB_DIR, `${tableName}.json`);

const readLocalTable = (tableName) => {
  const filePath = getTableFilePath(tableName);
  if (!fs.existsSync(filePath)) return [];
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    return [];
  }
};

const writeLocalTable = (tableName, data) => {
  const filePath = getTableFilePath(tableName);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};

const readSyncQueue = () => {
  if (!fs.existsSync(SYNC_QUEUE_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(SYNC_QUEUE_FILE, 'utf8'));
  } catch (e) {
    return [];
  }
};

const addToSyncQueue = (action) => {
  const queue = readSyncQueue();
  queue.push({ ...action, timestamp: new Date().toISOString() });
  fs.writeFileSync(SYNC_QUEUE_FILE, JSON.stringify(queue, null, 2));
};

const clearSyncQueue = () => {
  fs.writeFileSync(SYNC_QUEUE_FILE, JSON.stringify([]));
};

// Heartbeat & Sync
const checkDbConnection = async () => {
  if (isSyncing) return;
  try {
    const client = await pool.connect();
    client.release();
    
    if (!isDbOnline) {
      console.log('[DB] Connection restored! Starting sync...');
      isDbOnline = true;
      await syncOfflineData();
    }
  } catch (err) {
    if (isDbOnline) {
      console.error('[DB] Connection lost! Switching to offline mode.');
      isDbOnline = false;
    }
  }
};

const heartbeatInterval = setInterval(checkDbConnection, 10000); // Check every 10 seconds
if (typeof heartbeatInterval.unref === 'function') heartbeatInterval.unref();

const syncOfflineData = async () => {
  isSyncing = true;
  const queue = readSyncQueue();
  
  if (queue.length > 0) {
    console.log(`[DB] Syncing ${queue.length} offline actions...`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      for (const action of queue) {
        if (!ALLOWED_TABLES.has(action.tableName)) continue;

        if (action.type === 'CREATE') {
          const safeData = filterSafeColumns(action.tableName, action.data);
          const cols = Object.keys(safeData);
          if (cols.length === 0) continue;
          const vals = Object.values(safeData);
          const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
          await client.query(
            `INSERT INTO ${action.tableName} (${cols.join(', ')}) VALUES (${placeholders})`,
            vals
          );
        } else if (action.type === 'UPDATE') {
          const safeData = filterSafeColumns(action.tableName, action.data);
          const cols = Object.keys(safeData);
          if (cols.length === 0) continue;
          const vals = Object.values(safeData);
          const setClause = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
          await client.query(
            `UPDATE ${action.tableName} SET ${setClause} WHERE id = $${cols.length + 1}`,
            [...vals, action.id]
          );
        } else if (action.type === 'DELETE') {
          await client.query(`DELETE FROM ${action.tableName} WHERE id = $1`, [action.id]);
        }
      }
      
      await client.query('COMMIT');
      clearSyncQueue();
      console.log('[DB] Sync completed successfully.');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('[DB] Sync failed:', err);
    } finally {
      client.release();
    }
  }
  
  // Update local mirrors
  await refreshLocalMirrors();
  isSyncing = false;
};

const refreshLocalMirrors = async () => {
  if (!isDbOnline) return;
  try {
    const tables = ['users', 'equipment', 'spare_parts', 'work_orders', 'notifications', 'equipment_documents', 'logs', 'equipment_spare_parts'];
    for (const table of tables) {
      try {
        const { rows } = await pool.query(`SELECT * FROM ${table}`);
        writeLocalTable(table, rows);
      } catch(e) {} // Table might not exist yet
    }
  } catch (err) {
    console.error('[DB] Failed to refresh local mirrors:', err);
  }
};

// Initial mirror refresh and sync on startup
setTimeout(() => {
  pool.connect().then(client => {
    client.release();
    console.log('[DB] Connected to PostgreSQL. Checking for offline sync...');
    syncOfflineData();
  }).catch((err) => {
    console.error('[DB] Starting in offline mode.', err.message);
    isDbOnline = false;
  });
}, 2000);

// Generate offline temp IDs
const generateTempId = () => -Math.floor(Math.random() * 1000000);

// Data Access Layer Methods
const dbManager = {
  getIsOnline: () => isDbOnline,
  
  getAll: async (tableName) => {
    if (!ALLOWED_TABLES.has(tableName)) {
      throw new Error(`Table non autorisée : ${tableName}`);
    }
    if (isDbOnline) {
      try {
        const { rows } = await pool.query(`SELECT * FROM ${tableName} ORDER BY id DESC`);
        writeLocalTable(tableName, rows); // update mirror
        return rows;
      } catch (err) {
        console.warn(`[DB] Erreur SQL sur ${tableName}, bascule automatique en mode hors-ligne.`, err.message);
        isDbOnline = false;
        return readLocalTable(tableName).sort((a, b) => b.id - a.id);
      }
    } else {
      return readLocalTable(tableName).sort((a, b) => b.id - a.id);
    }
  },

  getById: async (tableName, id) => {
    if (!ALLOWED_TABLES.has(tableName)) {
      throw new Error(`Table non autorisée : ${tableName}`);
    }
    if (isDbOnline) {
      try {
        const { rows } = await pool.query(`SELECT * FROM ${tableName} WHERE id = $1`, [id]);
        return rows[0] || null;
      } catch (err) {
        isDbOnline = false;
        const data = readLocalTable(tableName);
        return data.find(item => item.id == id) || null;
      }
    } else {
      const data = readLocalTable(tableName);
      return data.find(item => item.id == id) || null;
    }
  },

  create: async (tableName, data) => {
    const safeData = filterSafeColumns(tableName, data);
    const cols = Object.keys(safeData);
    if (cols.length === 0) {
      throw new Error("Aucun champ valide pour l'insertion.");
    }
    const vals = Object.values(safeData);

    if (isDbOnline) {
      try {
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
        
        const { rows } = await pool.query(
          `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
          vals
        );
        
        // Synchroniser la base locale
        const tableData = readLocalTable(tableName);
        tableData.push(rows[0]);
        writeLocalTable(tableName, tableData);
        
        return rows[0];
      } catch (err) {
        console.warn(`[DB] Erreur d'insertion SQL sur ${tableName}, enregistrement local en mode déconnecté.`);
        isDbOnline = false;
        const newRecord = { ...safeData, id: generateTempId(), created_at: new Date().toISOString() };
        const tableData = readLocalTable(tableName);
        tableData.push(newRecord);
        writeLocalTable(tableName, tableData);
        addToSyncQueue({ type: 'CREATE', tableName, data: newRecord });
        return newRecord;
      }
    } else {
      const newRecord = { ...safeData, id: generateTempId(), created_at: new Date().toISOString() };
      const tableData = readLocalTable(tableName);
      tableData.push(newRecord);
      writeLocalTable(tableName, tableData);
      
      addToSyncQueue({ type: 'CREATE', tableName, data: newRecord });
      return newRecord;
    }
  },

  update: async (tableName, id, data) => {
    const safeData = filterSafeColumns(tableName, data);
    const cols = Object.keys(safeData);
    if (cols.length === 0) {
      throw new Error("Aucun champ valide pour la mise à jour.");
    }
    const vals = Object.values(safeData);

    if (isDbOnline) {
      try {
        const setClause = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
        
        const { rows } = await pool.query(
          `UPDATE ${tableName} SET ${setClause} WHERE id = $${cols.length + 1} RETURNING *`,
          [...vals, id]
        );
        
        // Synchroniser la base locale
        if (rows[0]) {
          const tableData = readLocalTable(tableName);
          const index = tableData.findIndex(item => item.id == id);
          if (index !== -1) {
            tableData[index] = rows[0];
          } else {
            tableData.push(rows[0]);
          }
          writeLocalTable(tableName, tableData);
        }
        
        return rows[0] || null;
      } catch (err) {
        console.warn(`[DB] Erreur de mise à jour SQL sur ${tableName}, bascule en mode déconnecté.`);
        isDbOnline = false;
        const tableData = readLocalTable(tableName);
        const index = tableData.findIndex(item => item.id == id);
        if (index !== -1) {
          tableData[index] = { ...tableData[index], ...safeData };
          writeLocalTable(tableName, tableData);
        }
        addToSyncQueue({ type: 'UPDATE', tableName, id, data: safeData });
        return tableData[index] || null;
      }
    } else {
      const tableData = readLocalTable(tableName);
      const index = tableData.findIndex(item => item.id == id);
      if (index !== -1) {
        tableData[index] = { ...tableData[index], ...safeData };
        writeLocalTable(tableName, tableData);
      }
      
      addToSyncQueue({ type: 'UPDATE', tableName, id, data: safeData });
      return tableData[index] || null;
    }
  },

  delete: async (tableName, id) => {
    if (!ALLOWED_TABLES.has(tableName)) {
      throw new Error(`Table non autorisée : ${tableName}`);
    }
    if (isDbOnline) {
      try {
        const { rowCount } = await pool.query(`DELETE FROM ${tableName} WHERE id = $1`, [id]);
        
        // Synchroniser la base locale
        if (rowCount > 0) {
          let tableData = readLocalTable(tableName);
          tableData = tableData.filter(item => item.id != id);
          writeLocalTable(tableName, tableData);
          
          if (tableName === 'equipment') {
            let docsData = readLocalTable('equipment_documents');
            docsData = docsData.filter(doc => doc.equipment_id != id);
            writeLocalTable('equipment_documents', docsData);

            let assocData = readLocalTable('equipment_spare_parts');
            assocData = assocData.filter(assoc => assoc.equipment_id != id);
            writeLocalTable('equipment_spare_parts', assocData);
          }
          if (tableName === 'spare_parts') {
            let assocData = readLocalTable('equipment_spare_parts');
            assocData = assocData.filter(assoc => assoc.spare_part_id != id);
            writeLocalTable('equipment_spare_parts', assocData);
          }
        }
        
        return rowCount > 0;
      } catch (err) {
        console.warn(`[DB] Erreur de suppression SQL sur ${tableName}, bascule en mode déconnecté.`);
        isDbOnline = false;
        let tableData = readLocalTable(tableName);
        tableData = tableData.filter(item => item.id != id);
        writeLocalTable(tableName, tableData);
        addToSyncQueue({ type: 'DELETE', tableName, id });
        return true;
      }
    } else {
      let tableData = readLocalTable(tableName);
      tableData = tableData.filter(item => item.id != id);
      writeLocalTable(tableName, tableData);
      
      if (tableName === 'equipment') {
        let docsData = readLocalTable('equipment_documents');
        docsData = docsData.filter(doc => doc.equipment_id != id);
        writeLocalTable('equipment_documents', docsData);

        let assocData = readLocalTable('equipment_spare_parts');
        assocData = assocData.filter(assoc => assoc.equipment_id != id);
        writeLocalTable('equipment_spare_parts', assocData);
      }
      if (tableName === 'spare_parts') {
        let assocData = readLocalTable('equipment_spare_parts');
        assocData = assocData.filter(assoc => assoc.spare_part_id != id);
        writeLocalTable('equipment_spare_parts', assocData);
      }
      
      addToSyncQueue({ type: 'DELETE', tableName, id });
      return true;
    }
  },
  
  // For complex custom queries (like Joins) - falls back to an offline equivalent if possible
  customQuery: async (sql, params, offlineFn) => {
    if (isDbOnline) {
      return await pool.query(sql, params);
    } else {
      if (offlineFn) {
        return { rows: offlineFn() };
      }
      return { rows: [] };
    }
  },

  log: async (user, action) => {
    const userName = user ? (user.full_name || user.username) : 'Système';
    const userRole = user ? user.role : 'SYSTEM';
    return await dbManager.create('logs', {
      action,
      user_name: userName,
      user_role: userRole
    });
  },
  
  sync: syncOfflineData,
  
  pool // Expose pool for transactions if strictly needed (only when online)
};

module.exports = dbManager;
