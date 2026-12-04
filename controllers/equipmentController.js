const dbManager = require('../services/dbManager');

exports.getAll = async (req, res) => {
  try {
    const rows = await dbManager.getAll('equipment');
    res.json(rows);
  } catch (error) {
    console.error('Error fetching equipment:', error);
    res.error('Database error', 500);
  }
};

exports.getById = async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const id = parsedUrl.pathname.split('/').pop();
    
    if (!id || isNaN(id)) {
      return res.error('Invalid ID', 400);
    }

    const equipment = await dbManager.getById('equipment', id);
    
    if (!equipment) {
      return res.error('Equipment not found', 404);
    }
    
    // Fetch documents and spare parts
    const isOnline = dbManager.getIsOnline();
    if (isOnline) {
      const docsResult = await dbManager.pool.query('SELECT * FROM equipment_documents WHERE equipment_id = $1', [id]);
      equipment.documents = docsResult.rows;

      const partsResult = await dbManager.pool.query(`
        SELECT sp.* FROM spare_parts sp
        JOIN equipment_spare_parts esp ON esp.spare_part_id = sp.id
        WHERE esp.equipment_id = $1
      `, [id]);
      equipment.spare_parts = partsResult.rows;

      const woResult = await dbManager.pool.query(`
        SELECT w.*, u.full_name as technician_name
        FROM work_orders w
        LEFT JOIN users u ON w.technician_id = u.id
        WHERE w.equipment_id = $1
        ORDER BY w.id DESC
      `, [id]);
      equipment.work_orders = woResult.rows;
    } else {
      const allDocs = await dbManager.getAll('equipment_documents');
      equipment.documents = allDocs.filter(doc => doc.equipment_id == id);

      const allAssocs = await dbManager.getAll('equipment_spare_parts');
      const allParts = await dbManager.getAll('spare_parts');
      const associatedIds = allAssocs
        .filter(assoc => assoc.equipment_id == id)
        .map(assoc => assoc.spare_part_id);
      equipment.spare_parts = allParts.filter(part => associatedIds.includes(part.id));

      const allOrders = await dbManager.getAll('work_orders');
      const allUsers = await dbManager.getAll('users');
      equipment.work_orders = allOrders
        .filter(o => o.equipment_id == id)
        .sort((a, b) => b.id - a.id)
        .map(o => {
          const tech = allUsers.find(u => u.id == o.technician_id);
          return { ...o, technician_name: tech ? tech.full_name : null };
        });
    }

    res.json(equipment);
  } catch (error) {
    console.error('Error fetching equipment by id:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const body = await req.body;
    const { 
      name, type, status, location,
      internal_code, serial_number, manufacturer, model, photo_url,
      site, building, zone, exact_location,
      criticality, counter_type, warranty_expiration,
      technical_specs, technical_description,
      documents
    } = body;
    
    if (!name || !type) {
      return res.error('Name and type are required', 400);
    }
    
    const isOnline = dbManager.getIsOnline();
    
    if (!isOnline) {
      const equipmentData = {
        name, type, status: status || 'operational', location, acquisition_date: new Date().toISOString().split('T')[0],
        internal_code, serial_number, manufacturer, model, photo_url,
        site, building, zone, exact_location,
        criticality, counter_type, warranty_expiration,
        technical_specs, technical_description
      };
      const newEquipment = await dbManager.create('equipment', equipmentData);
      const savedDocs = [];
      if (documents && Array.isArray(documents) && documents.length > 0) {
        for (const doc of documents) {
          const createdDoc = await dbManager.create('equipment_documents', {
            equipment_id: newEquipment.id,
            file_name: doc.file_name,
            file_url: doc.file_url,
            document_type: doc.document_type
          });
          savedDocs.push(createdDoc);
        }
      }
      newEquipment.documents = savedDocs;
      await dbManager.log(req.user, `Création de l'équipement : ${name} (Code : ${internal_code || 'N/A'}) [Hors-ligne]`);
      return res.json(newEquipment, 201);
    }

    // We should use a transaction to ensure both equipment and documents are saved together
    const client = await dbManager.pool.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query(
        `INSERT INTO equipment (
          name, type, status, location, acquisition_date,
          internal_code, serial_number, manufacturer, model, photo_url,
          site, building, zone, exact_location,
          criticality, counter_type, warranty_expiration,
          technical_specs, technical_description
        ) VALUES (
          $1, $2, $3, $4, CURRENT_DATE,
          $5, $6, $7, $8, $9,
          $10, $11, $12, $13,
          $14, $15, $16,
          $17, $18
        ) RETURNING *`,
        [
          name, type, status || 'operational', location,
          internal_code, serial_number, manufacturer, model, photo_url,
          site, building, zone, exact_location,
          criticality, counter_type, warranty_expiration,
          technical_specs, technical_description
        ]
      );
      
      const newEquipment = result.rows[0];
      
      // Handle documents
      if (documents && Array.isArray(documents) && documents.length > 0) {
        for (const doc of documents) {
          await client.query(
            'INSERT INTO equipment_documents (equipment_id, file_name, file_url, document_type) VALUES ($1, $2, $3, $4)',
            [newEquipment.id, doc.file_name, doc.file_url, doc.document_type]
          );
        }
      }
      
      await client.query('COMMIT');
      
      // Fetch documents to include in response
      const docsResult = await client.query('SELECT * FROM equipment_documents WHERE equipment_id = $1', [newEquipment.id]);
      newEquipment.documents = docsResult.rows;

      // Update local mirror asynchronously
      dbManager.getAll('equipment').catch(()=>{});

      await dbManager.log(req.user, `Création de l'équipement : ${name} (Code : ${internal_code || 'N/A'})`);

      res.json(newEquipment, 201);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error creating equipment:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const id = parsedUrl.pathname.split('/').pop();
    
    if (!id || isNaN(id)) {
      return res.error('Invalid ID', 400);
    }

    const isOnline = dbManager.getIsOnline();
    
    if (!isOnline) {
      const allDocs = await dbManager.getAll('equipment_documents');
      for (const doc of allDocs.filter(d => d.equipment_id == id)) {
        await dbManager.delete('equipment_documents', doc.id);
      }
      const allAssocs = await dbManager.getAll('equipment_spare_parts');
      for (const assoc of allAssocs.filter(a => a.equipment_id == id)) {
        await dbManager.delete('equipment_spare_parts', assoc.id);
      }
      const success = await dbManager.delete('equipment', id);
      if (!success) return res.error('Equipment not found', 404);
      await dbManager.log(req.user, `Suppression de l'équipement (ID : ${id}) [Hors-ligne]`);
      return res.json({ message: 'Equipment deleted successfully' });
    }

    const client = await dbManager.pool.connect();
    try {
      await client.query('BEGIN');
      
      // Delete documents first to avoid foreign key constraints violations
      await client.query('DELETE FROM equipment_documents WHERE equipment_id = $1', [id]);
      
      // Delete the equipment
      const result = await client.query('DELETE FROM equipment WHERE id = $1 RETURNING id', [id]);
      
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.error('Equipment not found', 404);
      }

      await client.query('COMMIT');
      
      // Update mirror asynchronously
      dbManager.getAll('equipment').catch(()=>{});
      await dbManager.log(req.user, `Suppression de l'équipement (ID : ${id})`);
      res.json({ message: 'Equipment deleted successfully' });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error deleting equipment:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const id = parsedUrl.pathname.split('/').pop();
    
    if (!id || isNaN(id)) {
      return res.error('Invalid ID', 400);
    }

    const body = await req.body;
    const { 
      name, type, status, location,
      internal_code, serial_number, manufacturer, model, photo_url,
      site, building, zone, exact_location,
      criticality, counter_type, warranty_expiration,
      technical_specs, technical_description,
      documents
    } = body;
    
    if (!name || !type) {
      return res.error('Name and type are required', 400);
    }
    
    const isOnline = dbManager.getIsOnline();
    
    if (!isOnline) {
      const updateData = {
        name, type, status: status || 'operational', location,
        internal_code, serial_number, manufacturer, model, photo_url,
        site, building, zone, exact_location,
        criticality, counter_type, warranty_expiration,
        technical_specs, technical_description
      };
      // For photo_url coalesce equivalent offline, we don't overwrite if undefined/null
      if (!photo_url) delete updateData.photo_url;
      
      const updatedEquipment = await dbManager.update('equipment', id, updateData);
      if (!updatedEquipment) return res.error('Equipment not found', 404);

      const allDocs = await dbManager.getAll('equipment_documents');
      for (const doc of allDocs.filter(d => d.equipment_id == id)) {
        await dbManager.delete('equipment_documents', doc.id);
      }
      const savedDocs = [];
      if (documents && Array.isArray(documents)) {
        for (const doc of documents) {
          const createdDoc = await dbManager.create('equipment_documents', {
            equipment_id: parseInt(id, 10),
            file_name: doc.file_name,
            file_url: doc.file_url,
            document_type: doc.document_type
          });
          savedDocs.push(createdDoc);
        }
      }
      updatedEquipment.documents = savedDocs;
      await dbManager.log(req.user, `Modification de l'équipement : ${name} (ID : ${id}) [Hors-ligne]`);
      return res.json(updatedEquipment, 200);
    }

    const client = await dbManager.pool.connect();
    try {
      await client.query('BEGIN');

      // Update equipment
      const result = await client.query(
        `UPDATE equipment SET
          name = $1, type = $2, status = $3, location = $4,
          internal_code = $5, serial_number = $6, manufacturer = $7, model = $8, photo_url = COALESCE($9, photo_url),
          site = $10, building = $11, zone = $12, exact_location = $13,
          criticality = $14, counter_type = $15, warranty_expiration = $16,
          technical_specs = $17, technical_description = $18
        WHERE id = $19 RETURNING *`,
        [
          name, type, status || 'operational', location,
          internal_code, serial_number, manufacturer, model, photo_url,
          site, building, zone, exact_location,
          criticality, counter_type, warranty_expiration,
          technical_specs, technical_description,
          id
        ]
      );
      
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.error('Equipment not found', 404);
      }

      const updatedEquipment = result.rows[0];
      
      // Sync documents: delete all and insert current ones
      await client.query('DELETE FROM equipment_documents WHERE equipment_id = $1', [id]);
      if (documents && Array.isArray(documents)) {
        for (const doc of documents) {
          await client.query(
            'INSERT INTO equipment_documents (equipment_id, file_name, file_url, document_type) VALUES ($1, $2, $3, $4)',
            [id, doc.file_name, doc.file_url, doc.document_type]
          );
        }
      }
      
      await client.query('COMMIT');
      
      // Fetch documents to include in response
      const docsResult = await client.query('SELECT * FROM equipment_documents WHERE equipment_id = $1', [id]);
      updatedEquipment.documents = docsResult.rows;

      // Update local mirror asynchronously
      dbManager.getAll('equipment').catch(()=>{});

      await dbManager.log(req.user, `Modification de l'équipement : ${name} (ID : ${id})`);

      res.json(updatedEquipment, 200);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error updating equipment:', error);
    res.error('Database error', 500);
  }
};

exports.linkSparePart = async (req, res) => {
  try {
    const id = req.params.id; // equipment_id
    const body = await req.body;
    const { spare_part_id } = body;
    
    if (!id || isNaN(id) || !spare_part_id || isNaN(spare_part_id)) {
      return res.error('Valid Equipment ID and Spare Part ID are required', 400);
    }
    
    const isOnline = dbManager.getIsOnline();
    if (!isOnline) {
      const associationData = { equipment_id: parseInt(id), spare_part_id: parseInt(spare_part_id) };
      const newAssoc = await dbManager.create('equipment_spare_parts', associationData);
      await dbManager.log(req.user, `Liaison de la pièce (ID : ${spare_part_id}) à l'équipement (ID : ${id}) [Hors-ligne]`);
      return res.json(newAssoc, 201);
    }
    
    const { rows } = await dbManager.pool.query(
      `INSERT INTO equipment_spare_parts (equipment_id, spare_part_id) 
       VALUES ($1, $2) 
       ON CONFLICT (equipment_id, spare_part_id) DO UPDATE SET equipment_id = EXCLUDED.equipment_id 
       RETURNING *`,
      [id, spare_part_id]
    );
    
    // Synchronize local JSON file mirror
    await dbManager.getAll('equipment_spare_parts');
    res.json(rows[0], 201);
  } catch (error) {
    console.error('Error linking spare part to equipment:', error);
    res.error('Database error', 500);
  }
};

exports.unlinkSparePart = async (req, res) => {
  try {
    const id = req.params.id; // equipment_id
    const partId = req.params.partId; // spare_part_id
    
    if (!id || isNaN(id) || !partId || isNaN(partId)) {
      return res.error('Valid Equipment ID and Spare Part ID are required', 400);
    }
    
    const isOnline = dbManager.getIsOnline();
    let assocId = null;
    
    if (isOnline) {
      const { rows } = await dbManager.pool.query(
        'SELECT id FROM equipment_spare_parts WHERE equipment_id = $1 AND spare_part_id = $2',
        [id, partId]
      );
      if (rows[0]) {
        assocId = rows[0].id;
      }
    } else {
      const allAssocs = await dbManager.getAll('equipment_spare_parts');
      const found = allAssocs.find(assoc => assoc.equipment_id == id && assoc.spare_part_id == partId);
      if (found) {
        assocId = found.id;
      }
    }
    
    if (assocId) {
      await dbManager.delete('equipment_spare_parts', assocId);
      await dbManager.log(req.user, `Détachement de la pièce (ID : ${partId}) de l'équipement (ID : ${id})`);
      return res.json({ message: 'Association removed successfully' });
    } else {
      return res.error('Association not found', 404);
    }
  } catch (error) {
    console.error('Error unlinking spare part from equipment:', error);
    res.error('Database error', 500);
  }
};

exports.getCounters = async (req, res) => {
  try {
    const equipmentId = parseInt(req.params.id, 10);
    if (isNaN(equipmentId)) return res.error('Invalid ID', 400);

    const allCounters = await dbManager.getAll('equipment_counters');
    const filtered = allCounters
      .filter(c => c.equipment_id == equipmentId)
      .sort((a, b) => new Date(b.recorded_at || 0) - new Date(a.recorded_at || 0));
    res.json(filtered);
  } catch (error) {
    console.error('Error fetching equipment counters:', error);
    res.error('Database error', 500);
  }
};

exports.addCounter = async (req, res) => {
  try {
    const equipmentId = parseInt(req.params.id, 10);
    if (isNaN(equipmentId)) return res.error('Invalid ID', 400);

    const equipment = await dbManager.getById('equipment', equipmentId);
    if (!equipment) return res.error('Equipment not found', 404);

    const { counter_value } = (await req.body) || {};
    const val = parseFloat(String(counter_value ?? '').replace(',', '.'));
    if (isNaN(val) || val < 0) {
      return res.error('Valeur de compteur invalide', 400);
    }

    const recordedBy = req.user?.full_name || req.user?.username || 'Système';
    const created = await dbManager.create('equipment_counters', {
      equipment_id: equipmentId,
      counter_value: val,
      recorded_by: recordedBy
    });

    await dbManager.log(req.user, `Relevé compteur sur ${equipment.name} : ${val} (${equipment.counter_type || 'Unité'})`);
    res.json(created, 201);
  } catch (error) {
    console.error('Error adding equipment counter:', error);
    res.error('Database error', 500);
  }
};
