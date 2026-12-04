const dbManager = require('../services/dbManager');

exports.getAll = async (req, res) => {
  try {
    const rows = await dbManager.getAll('spare_parts');
    res.json(rows);
  } catch (error) {
    console.error('Error fetching spare parts:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const { 
      sku, category, name, manufacturer, model, unit, 
      quantity, min_quantity, warehouse, location, price, supplier, tax_rate,
      photo_url, tech_sheet_name, tech_sheet_url
    } = await req.body;

    if (!name) {
      return res.error('Le nom (désignation) est obligatoire', 400);
    }

    const qty = parseInt(quantity, 10) || 0;
    const minQty = parseInt(min_quantity, 10) || 5;
    const priceVal = parseFloat(String(price || '0').replace(',', '.')) || 0;
    const taxRateVal = parseFloat(String(tax_rate || '20').replace(',', '.')) || 20.0;

    const sparePartData = {
      sku: sku || null, category: category || null, name, manufacturer: manufacturer || null, 
      model: model || null, unit: unit || 'Unité', quantity: qty, min_quantity: minQty, 
      warehouse: warehouse || null, location: location || null, price: priceVal, 
      supplier: supplier || null, tax_rate: taxRateVal,
      photo_url: photo_url || null,
      tech_sheet_name: tech_sheet_name || null,
      tech_sheet_url: tech_sheet_url || null
    };

    const newPart = await dbManager.create('spare_parts', sparePartData);
    
    // Check threshold for notification
    if (qty <= minQty) {
      await dbManager.create('notifications', {
        spare_part_id: newPart.id,
        type: 'critical',
        target_role: 'STORE_ROLES',
        message: `Le stock de ${name} est au seuil critique (${qty}/${minQty})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    } else if (qty <= minQty * 1.2) {
      await dbManager.create('notifications', {
        spare_part_id: newPart.id,
        type: 'warning',
        target_role: 'STORE_ROLES',
        message: `Le stock de ${name} s'approche du seuil critique (${qty}/${minQty})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    }

    await dbManager.log(req.user, `Création de la pièce de rechange : ${name} (SKU : ${sku || 'N/A'}, Qté : ${qty})`);

    res.json(newPart, 201);
  } catch (error) {
    console.error('Error creating spare part:', error);
    res.error('Database error', 500);
  }
};

exports.getById = async (req, res) => {
  try {
    const id = req.params.id; // Will be passed from router
    const part = await dbManager.getById('spare_parts', id);
    if (!part) return res.error('Article non trouvé', 404);
    res.json(part);
  } catch (error) {
    console.error('Error fetching spare part:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const id = req.params.id;
    const { 
      sku, category, name, manufacturer, model, unit, 
      quantity, min_quantity, warehouse, location, price, supplier, tax_rate,
      photo_url, tech_sheet_name, tech_sheet_url
    } = await req.body;

    if (!name) {
      return res.error('Le nom (désignation) est obligatoire', 400);
    }

    const qty = parseInt(quantity, 10) || 0;
    const minQty = parseInt(min_quantity, 10) || 5;
    const priceVal = parseFloat(String(price || '0').replace(',', '.')) || 0;
    const taxRateVal = parseFloat(String(tax_rate || '20').replace(',', '.')) || 20.0;

    const updateData = {
      sku: sku || null, category: category || null, name, manufacturer: manufacturer || null, 
      model: model || null, unit: unit || 'Unité', quantity: qty, min_quantity: minQty, 
      warehouse: warehouse || null, location: location || null, price: priceVal, 
      supplier: supplier || null, tax_rate: taxRateVal,
      photo_url: photo_url || null,
      tech_sheet_name: tech_sheet_name || null,
      tech_sheet_url: tech_sheet_url || null
    };

    const updatedPart = await dbManager.update('spare_parts', id, updateData);
    if (!updatedPart) return res.error('Article non trouvé', 404);

    // Check threshold for notification
    if (qty <= minQty) {
      await dbManager.create('notifications', {
        spare_part_id: id,
        type: 'critical',
        message: `Le stock de ${name} est au seuil critique (${qty}/${minQty})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    } else if (qty <= minQty * 1.2) {
      await dbManager.create('notifications', {
        spare_part_id: id,
        type: 'warning',
        message: `Le stock de ${name} s'approche du seuil critique (${qty}/${minQty})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    }

    await dbManager.log(req.user, `Modification de la pièce de rechange : ${name} (ID : ${id})`);

    res.json(updatedPart);
  } catch (error) {
    console.error('Error updating spare part:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = req.params.id;
    const success = await dbManager.delete('spare_parts', id);
    if (!success) return res.error('Article non trouvé', 404);
    await dbManager.log(req.user, `Suppression de la pièce de rechange (ID : ${id})`);
    res.json({ message: 'Article supprimé avec succès' });
  } catch (error) {
    console.error('Error deleting spare part:', error);
    res.error('Database error', 500);
  }
};

exports.adjustQuantity = async (req, res) => {
  try {
    const id = req.params.id;
    const { quantityChange, type } = await req.body;

    const part = await dbManager.getById('spare_parts', id);
    if (!part) return res.error('Article non trouvé', 404);

    const change = parseInt(quantityChange, 10);
    if (isNaN(change) || change <= 0) {
      return res.error('La quantité doit être un nombre positif', 400);
    }

    let newQty = part.quantity;
    if (type === 'entrée') {
      newQty += change;
    } else if (type === 'sortie') {
      if (part.quantity < change) {
        return res.error('Stock insuffisant pour cette sortie', 400);
      }
      newQty -= change;
    } else {
      return res.error('Type de mouvement invalide', 400);
    }

    const updateData = {
      sku: part.sku,
      category: part.category,
      name: part.name,
      manufacturer: part.manufacturer,
      model: part.model,
      unit: part.unit,
      quantity: newQty,
      min_quantity: part.min_quantity,
      warehouse: part.warehouse,
      location: part.location,
      price: part.price,
      supplier: part.supplier,
      tax_rate: part.tax_rate,
      photo_url: part.photo_url,
      tech_sheet_name: part.tech_sheet_name,
      tech_sheet_url: part.tech_sheet_url
    };

    const updatedPart = await dbManager.update('spare_parts', id, updateData);

    // Check threshold for notification
    if (newQty <= part.min_quantity) {
      await dbManager.create('notifications', {
        spare_part_id: id,
        type: 'critical',
        message: `Le stock de ${part.name} est au seuil critique (${newQty}/${part.min_quantity})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    } else if (newQty <= part.min_quantity * 1.2) {
      await dbManager.create('notifications', {
        spare_part_id: id,
        type: 'warning',
        message: `Le stock de ${part.name} s'approche du seuil critique (${newQty}/${part.min_quantity})`,
        is_read: false
      }).catch(err => console.error('Failed to create notification', err));
    }

    await dbManager.log(req.user, `Ajustement du stock de la pièce : ${part.name} (Type : ${type}, Qté : ${change}, Nouveau stock : ${newQty})`);

    res.json(updatedPart);
  } catch (error) {
    console.error('Error adjusting quantity:', error);
    res.error('Database error', 500);
  }
};

