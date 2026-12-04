const dbManager = require('../services/dbManager');

const toClientFormat = (row) => ({
  id: row.id,
  name: row.name,
  category: row.category || 'Automatisme',
  logoBg: row.logo_bg || '#008080',
  contactName: row.contact_name || 'N/A',
  phone: row.phone || 'N/A',
  email: row.email || 'N/A',
  address: row.address || 'N/A',
  machinesCount: parseInt(row.machines_count, 10) || 0,
  status: row.status || 'Standard',
  rating: row.rating || 'A',
  created_at: row.created_at
});

exports.getAll = async (req, res) => {
  try {
    const rows = await dbManager.getAll('manufacturers');
    res.json(rows.map(toClientFormat));
  } catch (error) {
    console.error('Error fetching manufacturers:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const body = (await req.body) || {};
    const { name, category, logoBg, contactName, phone, email, address, machinesCount, status, rating } = body;

    if (!name) {
      return res.error('Le nom du fabricant est requis', 400);
    }

    const bgColors = ['#008080', '#2e7d32', '#1565c0', '#d8a000', '#0288d1', '#283593', '#c2185b', '#7b1fa2'];
    const data = {
      name,
      category: category || 'Automatisme',
      logo_bg: logoBg || bgColors[Math.floor(Math.random() * bgColors.length)],
      contact_name: contactName || 'N/A',
      phone: phone || 'N/A',
      email: email || 'N/A',
      address: address || 'N/A',
      machines_count: parseInt(machinesCount, 10) || 0,
      status: status || 'Standard',
      rating: rating || 'A'
    };

    const created = await dbManager.create('manufacturers', data);
    await dbManager.log(req.user, `Création du fabricant : ${name}`);
    res.json(toClientFormat(created), 201);
  } catch (error) {
    console.error('Error creating manufacturer:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await dbManager.getById('manufacturers', id);
    if (!existing) {
      return res.error('Fabricant introuvable', 404);
    }

    const body = (await req.body) || {};
    const updateData = {
      name: body.name !== undefined ? body.name : existing.name,
      category: body.category !== undefined ? body.category : existing.category,
      logo_bg: body.logoBg !== undefined ? body.logoBg : existing.logo_bg,
      contact_name: body.contactName !== undefined ? (body.contactName || 'N/A') : existing.contact_name,
      phone: body.phone !== undefined ? (body.phone || 'N/A') : existing.phone,
      email: body.email !== undefined ? (body.email || 'N/A') : existing.email,
      address: body.address !== undefined ? (body.address || 'N/A') : existing.address,
      machines_count: body.machinesCount !== undefined ? (parseInt(body.machinesCount, 10) || 0) : existing.machines_count,
      status: body.status !== undefined ? body.status : existing.status,
      rating: body.rating !== undefined ? body.rating : existing.rating
    };

    const updated = await dbManager.update('manufacturers', id, updateData);
    await dbManager.log(req.user, `Modification du fabricant : ${updateData.name} (ID : ${id})`);
    res.json(toClientFormat(updated));
  } catch (error) {
    console.error('Error updating manufacturer:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = req.params.id;
    const success = await dbManager.delete('manufacturers', id);
    if (!success) {
      return res.error('Fabricant introuvable', 404);
    }
    await dbManager.log(req.user, `Suppression du fabricant ID : ${id}`);
    res.json({ message: 'Fabricant supprimé avec succès' });
  } catch (error) {
    console.error('Error deleting manufacturer:', error);
    res.error('Database error', 500);
  }
};
