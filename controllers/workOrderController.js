const dbManager = require('../services/dbManager');

const ADMIN_ROLES = ['SUPER_ADMIN', 'superAdmin', 'ADMIN', 'manager', 'MAINTENANCE_MANAGER'];

exports.getAll = async (req, res) => {
  try {
    const isOnline = dbManager.getIsOnline();
    if (!isOnline) {
      const orders = await dbManager.getAll('work_orders');
      const equipments = await dbManager.getAll('equipment');
      const users = await dbManager.getAll('users');
      const woParts = await dbManager.getAll('work_order_spare_parts');
      
      const enrichedOrders = orders.map(o => {
        const eq = equipments.find(e => e.id == o.equipment_id);
        const tech = users.find(u => u.id == o.technician_id);
        const partsCost = woParts
          .filter(p => p.work_order_id == o.id)
          .reduce((sum, p) => sum + (parseFloat(p.unit_price || 0) * parseInt(p.quantity_used || 0, 10)), 0);
        return { 
          ...o, 
          equipment_name: eq ? eq.name : null,
          technician_name: tech ? tech.full_name : null,
          technician_role: tech ? tech.role : null,
          parts_cost: Number(partsCost.toFixed(2))
        };
      });
      return res.json(enrichedOrders);
    }

    // Join with equipment, users and consumed spare parts cost
    const { rows } = await dbManager.pool.query(`
      SELECT w.*, e.name as equipment_name, u.full_name as technician_name, u.role as technician_role,
             COALESCE((
               SELECT SUM(wosp.quantity_used * wosp.unit_price)
               FROM work_order_spare_parts wosp
               WHERE wosp.work_order_id = w.id
             ), 0) AS parts_cost
      FROM work_orders w 
      LEFT JOIN equipment e ON w.equipment_id = e.id 
      LEFT JOIN users u ON w.technician_id = u.id
      ORDER BY w.id DESC
    `);
    
    // Update local mirror asynchronously
    dbManager.getAll('work_orders').catch(()=>{});
    
    res.json(rows.map(r => ({ ...r, parts_cost: parseFloat(r.parts_cost) || 0 })));
  } catch (error) {
    console.error('Error fetching work orders:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const body = await req.body;
    const { title, description, equipment_id, type, priority, technician_id, status, production_stop, specific_location, detection_date } = body;
    
    if (!title || !equipment_id) {
      return res.error('Title and Equipment ID are required', 400);
    }
    
    const isAdmin = req.user && ADMIN_ROLES.includes(req.user.role);
    const workOrderData = { 
      title, 
      description, 
      equipment_id, 
      type: type || 'Correctif', 
      priority: priority || 'NORMAL',
      technician_id: isAdmin ? (technician_id || null) : null,
      status: isAdmin ? (status || 'À VALIDER') : 'À VALIDER',
      production_stop: !!production_stop,
      specific_location: specific_location || null,
      detection_date: detection_date || null
    };
    const newWorkOrder = await dbManager.create('work_orders', workOrderData);
    
    await dbManager.log(req.user, `Création du bon d'intervention : ${title} (ID Équipement : ${equipment_id})`);

    res.json(newWorkOrder, 201);
  } catch (error) {
    console.error('Error creating work order:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const id = req.params.id;
    const body = (await req.body) || {};
    const existing = await dbManager.getById('work_orders', id);
    if (!existing) {
      return res.error('Intervention non trouvée', 404);
    }

    const isAdmin = req.user && ADMIN_ROLES.includes(req.user.role);
    const allowedFields = [
      'title', 'description', 'equipment_id', 'type', 'priority', 'status',
      'scheduled_date', 'completed_date', 'production_stop', 'specific_location',
      'detection_date', 'time_spent_hours', 'failure_cause', 'diagnosis', 'corrective_action'
    ];
    if (isAdmin) allowedFields.push('technician_id');

    const updatePayload = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updatePayload[field] = body[field];
      }
    }
    if (updatePayload.status === 'TERMINÉ' && !updatePayload.completed_date && !existing.completed_date) {
      updatePayload.completed_date = new Date().toISOString().split('T')[0];
    }
    if (updatePayload.time_spent_hours !== undefined && updatePayload.time_spent_hours !== '' && updatePayload.time_spent_hours !== null) {
      const parsedHours = parseFloat(String(updatePayload.time_spent_hours).replace(',', '.'));
      updatePayload.time_spent_hours = isNaN(parsedHours) ? null : parsedHours;
    } else if (updatePayload.time_spent_hours === '') {
      updatePayload.time_spent_hours = null;
    }

    const updated = await dbManager.update('work_orders', id, updatePayload);
    if (!updated) {
      return res.error('Intervention non trouvée', 404);
    }
    await dbManager.log(req.user, `Modification du bon d'intervention ID : ${id}`);
    res.json(updated);
  } catch (error) {
    console.error('Error updating work order:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = req.params.id;
    const success = await dbManager.delete('work_orders', id);
    if (!success) {
      return res.error('Intervention non trouvée', 404);
    }
    await dbManager.log(req.user, `Suppression du bon d'intervention ID : ${id}`);
    res.json({ message: 'Intervention supprimée avec succès' });
  } catch (error) {
    console.error('Error deleting work order:', error);
    res.error('Database error', 500);
  }
};

exports.getSpareParts = async (req, res) => {
  try {
    const workOrderId = req.params.id;
    const isOnline = dbManager.getIsOnline();

    if (!isOnline) {
      const entries = await dbManager.getAll('work_order_spare_parts');
      const parts = await dbManager.getAll('spare_parts');
      const result = entries
        .filter(e => e.work_order_id == workOrderId)
        .map(e => {
          const sp = parts.find(p => p.id == e.spare_part_id) || {};
          return {
            ...e,
            part_name: sp.name || 'Pièce inconnue',
            sku: sp.sku || null,
            unit: sp.unit || 'Unité'
          };
        });
      return res.json(result);
    }

    const { rows } = await dbManager.pool.query(`
      SELECT wosp.*, sp.name as part_name, sp.sku, sp.unit
      FROM work_order_spare_parts wosp
      JOIN spare_parts sp ON sp.id = wosp.spare_part_id
      WHERE wosp.work_order_id = $1
      ORDER BY wosp.id DESC
    `, [workOrderId]);
    res.json(rows);
  } catch (error) {
    console.error('Error fetching work order spare parts:', error);
    res.error('Database error', 500);
  }
};

exports.addSparePart = async (req, res) => {
  try {
    const workOrderId = parseInt(req.params.id, 10);
    const { spare_part_id, quantity_used } = (await req.body) || {};
    const qty = parseInt(quantity_used, 10);

    if (!spare_part_id || isNaN(qty) || qty <= 0) {
      return res.error('Pièce détachée et quantité positive requises', 400);
    }

    const workOrder = await dbManager.getById('work_orders', workOrderId);
    if (!workOrder) {
      return res.error('Intervention non trouvée', 404);
    }

    const part = await dbManager.getById('spare_parts', spare_part_id);
    if (!part) {
      return res.error('Pièce détachée introuvable', 404);
    }

    if ((part.quantity || 0) < qty) {
      return res.error(`Stock insuffisant pour ${part.name} (disponible : ${part.quantity || 0})`, 400);
    }

    const newQty = (part.quantity || 0) - qty;
    await dbManager.update('spare_parts', part.id, { quantity: newQty });

    const entry = await dbManager.create('work_order_spare_parts', {
      work_order_id: workOrderId,
      spare_part_id: parseInt(spare_part_id, 10),
      quantity_used: qty,
      unit_price: parseFloat(part.price) || 0
    });

    if (newQty <= (part.min_quantity || 0)) {
      await dbManager.create('notifications', {
        spare_part_id: part.id,
        type: 'critical',
        target_role: 'STORE_ROLES',
        message: `Le stock de ${part.name} est au seuil critique (${newQty}/${part.min_quantity})`,
        is_read: false
      }).catch(() => {});
    } else if (newQty <= (part.min_quantity || 0) * 1.2) {
      await dbManager.create('notifications', {
        spare_part_id: part.id,
        type: 'warning',
        target_role: 'STORE_ROLES',
        message: `Le stock de ${part.name} s'approche du seuil critique (${newQty}/${part.min_quantity})`,
        is_read: false
      }).catch(() => {});
    }

    await dbManager.log(req.user, `Imputation de ${qty}x ${part.name} sur l'intervention ID : ${workOrderId}`);
    res.json({
      ...entry,
      part_name: part.name,
      sku: part.sku || null,
      unit: part.unit || 'Unité'
    }, 201);
  } catch (error) {
    console.error('Error adding spare part to work order:', error);
    res.error('Database error', 500);
  }
};

exports.removeSparePart = async (req, res) => {
  try {
    const workOrderId = parseInt(req.params.id, 10);
    const entryId = parseInt(req.params.entryId, 10);

    const entry = await dbManager.getById('work_order_spare_parts', entryId);
    if (!entry || entry.work_order_id != workOrderId) {
      return res.error('Imputation introuvable', 404);
    }

    const part = await dbManager.getById('spare_parts', entry.spare_part_id);
    if (part) {
      const restoredQty = (part.quantity || 0) + (parseInt(entry.quantity_used, 10) || 0);
      await dbManager.update('spare_parts', part.id, { quantity: restoredQty });
    }

    await dbManager.delete('work_order_spare_parts', entryId);
    await dbManager.log(req.user, `Retrait de pièce imputée (ID : ${entryId}) sur l'intervention ID : ${workOrderId}`);
    res.json({ message: 'Imputation supprimée et stock restauré' });
  } catch (error) {
    console.error('Error removing spare part from work order:', error);
    res.error('Database error', 500);
  }
};
