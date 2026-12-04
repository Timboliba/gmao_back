const dbManager = require('../services/dbManager');

const toClientFormat = (row) => ({
  id: row.id,
  name: row.name,
  equipment: row.equipment,
  equipment_id: row.equipment_id || null,
  frequency: row.frequency,
  lastExecution: row.last_execution || '',
  nextDueDate: row.next_due_date || '',
  lastGeneratedAt: row.last_generated_at || null,
  status: row.status || 'ACTIF',
  zone: row.zone || '',
  equipmentType: row.equipment_type || '',
  priority: row.priority || 'NORMAL',
  isOverdue: Boolean(row.is_overdue),
  created_at: row.created_at
});

const parseFrenchOrIsoDate = (str) => {
  if (!str) return null;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    const [d, m, y] = str.split('/').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
};

const computeNextDueDate = (fromDate, frequency) => {
  const next = new Date(fromDate.getTime());
  const freq = (frequency || '').toLowerCase();
  if (freq.includes('hebdo')) next.setDate(next.getDate() + 7);
  else if (freq.includes('mens')) next.setMonth(next.getMonth() + 1);
  else if (freq.includes('trim')) next.setMonth(next.getMonth() + 3);
  else if (freq.includes('sem')) next.setMonth(next.getMonth() + 6);
  else if (freq.includes('ann')) next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return next.toLocaleDateString('fr-FR');
};

exports.getAll = async (req, res) => {
  try {
    const rows = await dbManager.getAll('preventive_plans');
    res.json(rows.map(toClientFormat));
  } catch (error) {
    console.error('Error fetching preventive plans:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const body = await req.body;
    const { name, equipment, frequency, lastExecution, nextDueDate, status, zone, equipmentType, priority, isOverdue } = body || {};

    if (!name || !equipment) {
      return res.error('Le nom du plan et l\'équipement sont requis', 400);
    }

    const planData = {
      name,
      equipment,
      frequency: frequency || 'Hebdomadaire',
      last_execution: lastExecution || new Date().toLocaleDateString('fr-FR'),
      next_due_date: nextDueDate || '',
      status: status || 'ACTIF',
      zone: zone || 'Zone Assemblage',
      equipment_type: equipmentType || 'Convoyeurs',
      priority: priority || 'NORMAL',
      is_overdue: Boolean(isOverdue)
    };

    const created = await dbManager.create('preventive_plans', planData);
    await dbManager.log(req.user, `Création du plan préventif : ${name} (${equipment})`);
    res.json(toClientFormat(created), 201);
  } catch (error) {
    console.error('Error creating preventive plan:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await dbManager.getById('preventive_plans', id);
    if (!existing) {
      return res.error('Plan préventif introuvable', 404);
    }

    const body = (await req.body) || {};
    const updateData = {
      name: body.name !== undefined ? body.name : existing.name,
      equipment: body.equipment !== undefined ? body.equipment : existing.equipment,
      frequency: body.frequency !== undefined ? body.frequency : existing.frequency,
      last_execution: body.lastExecution !== undefined ? body.lastExecution : existing.last_execution,
      next_due_date: body.nextDueDate !== undefined ? body.nextDueDate : existing.next_due_date,
      status: body.status !== undefined ? body.status : existing.status,
      zone: body.zone !== undefined ? body.zone : existing.zone,
      equipment_type: body.equipmentType !== undefined ? body.equipmentType : existing.equipment_type,
      priority: body.priority !== undefined ? body.priority : existing.priority,
      is_overdue: body.isOverdue !== undefined ? Boolean(body.isOverdue) : existing.is_overdue
    };

    const updated = await dbManager.update('preventive_plans', id, updateData);
    await dbManager.log(req.user, `Modification du plan préventif ID : ${id} (Statut : ${updateData.status})`);
    res.json(toClientFormat(updated));
  } catch (error) {
    console.error('Error updating preventive plan:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = req.params.id;
    const success = await dbManager.delete('preventive_plans', id);
    if (!success) {
      return res.error('Plan préventif introuvable', 404);
    }
    await dbManager.log(req.user, `Suppression du plan préventif ID : ${id}`);
    res.json({ message: 'Plan préventif supprimé avec succès' });
  } catch (error) {
    console.error('Error deleting preventive plan:', error);
    res.error('Database error', 500);
  }
};

exports.generateDueWorkOrders = async (req, res) => {
  try {
    const plans = await dbManager.getAll('preventive_plans');
    const equipments = await dbManager.getAll('equipment');
    const now = new Date();
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    const todayFR = now.toLocaleDateString('fr-FR');
    const todayISO = now.toISOString().split('T')[0];

    const duePlans = plans.filter(p => {
      if (p.status !== 'ACTIF') return false;
      const dueDate = parseFrenchOrIsoDate(p.next_due_date);
      return !dueDate || dueDate <= todayEnd;
    });

    const generated = [];
    for (const plan of duePlans) {
      let eqId = plan.equipment_id || null;
      if (!eqId && plan.equipment) {
        const matched = equipments.find(e => (e.name || '').toLowerCase() === plan.equipment.toLowerCase());
        if (matched) eqId = matched.id;
      }

      const newOrder = await dbManager.create('work_orders', {
        title: `[Préventif] ${plan.name}`,
        description: `Maintenance préventive (${plan.frequency}) sur ${plan.equipment}`,
        equipment_id: eqId,
        type: 'Préventif',
        priority: plan.priority || 'NORMAL',
        status: 'PLANIFIÉ',
        scheduled_date: todayISO,
        specific_location: plan.zone || null,
        production_stop: false
      });

      const nextDueFR = computeNextDueDate(now, plan.frequency);
      await dbManager.update('preventive_plans', plan.id, {
        last_execution: todayFR,
        next_due_date: nextDueFR,
        last_generated_at: now.toISOString(),
        is_overdue: false
      });

      generated.push(newOrder);
    }

    await dbManager.log(req.user, `Génération automatique de ${generated.length} OT préventif(s)`);
    res.json({
      generatedCount: generated.length,
      workOrders: generated
    }, 201);
  } catch (error) {
    console.error('Error generating due preventive work orders:', error);
    res.error('Database error', 500);
  }
};
