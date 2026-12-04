const dbManager = require('../services/dbManager');

exports.getAll = async (req, res) => {
  try {
    const orders = await dbManager.getAll('purchase_orders');
    const items = await dbManager.getAll('purchase_order_items');
    const parts = await dbManager.getAll('spare_parts');

    const enriched = orders
      .sort((a, b) => b.id - a.id)
      .map(order => {
        const orderItems = items
          .filter(it => it.purchase_order_id == order.id)
          .map(it => {
            const part = parts.find(p => p.id == it.spare_part_id) || {};
            return {
              ...it,
              part_name: part.name || 'Pièce inconnue',
              sku: part.sku || null
            };
          });
        return { ...order, items: orderItems };
      });

    res.json(enriched);
  } catch (error) {
    console.error('Error fetching purchase orders:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const { reference, supplier_name, status, notes, items } = (await req.body) || {};

    if (!supplier_name || !Array.isArray(items) || items.length === 0) {
      return res.error('Fournisseur et au moins un article requis', 400);
    }

    let totalAmount = 0;
    const validItems = [];
    for (const item of items) {
      const partId = parseInt(item.spare_part_id, 10);
      const qty = parseInt(item.quantity, 10);
      const price = parseFloat(item.unit_price || 0) || 0;
      if (!partId || isNaN(qty) || qty <= 0) continue;
      totalAmount += qty * price;
      validItems.push({ spare_part_id: partId, quantity: qty, unit_price: price });
    }

    if (validItems.length === 0) {
      return res.error('Articles de commande invalides', 400);
    }

    const orderStatus = status === 'COMMANDÉ' ? 'COMMANDÉ' : 'BROUILLON';
    const order = await dbManager.create('purchase_orders', {
      reference: reference || `CMD-${Date.now().toString().slice(-6)}`,
      supplier_name,
      status: orderStatus,
      total_amount: Number(totalAmount.toFixed(2)),
      notes: notes || null,
      ordered_at: orderStatus === 'COMMANDÉ' ? new Date().toISOString() : null,
      created_by: req.user?.full_name || req.user?.username || 'Système'
    });

    const createdItems = [];
    for (const item of validItems) {
      const createdItem = await dbManager.create('purchase_order_items', {
        purchase_order_id: order.id,
        spare_part_id: item.spare_part_id,
        quantity: item.quantity,
        unit_price: item.unit_price
      });
      createdItems.push(createdItem);
    }

    await dbManager.log(req.user, `Création de la commande d'achat ${order.reference} (${supplier_name})`);
    res.json({ ...order, items: createdItems }, 201);
  } catch (error) {
    console.error('Error creating purchase order:', error);
    res.error('Database error', 500);
  }
};

exports.receive = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const order = await dbManager.getById('purchase_orders', id);
    if (!order) {
      return res.error('Commande introuvable', 404);
    }
    if (order.status === 'REÇU') {
      return res.error('Commande déjà réceptionnée', 400);
    }

    const allItems = await dbManager.getAll('purchase_order_items');
    const orderItems = allItems.filter(it => it.purchase_order_id == id);

    for (const item of orderItems) {
      const part = await dbManager.getById('spare_parts', item.spare_part_id);
      if (part) {
        const newQty = (parseInt(part.quantity, 10) || 0) + (parseInt(item.quantity, 10) || 0);
        await dbManager.update('spare_parts', part.id, { quantity: newQty });
      }
    }

    const updated = await dbManager.update('purchase_orders', id, {
      status: 'REÇU',
      received_at: new Date().toISOString()
    });

    await dbManager.log(req.user, `Réception de la commande ${order.reference} — Stock mis à jour`);
    res.json(updated);
  } catch (error) {
    console.error('Error receiving purchase order:', error);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const allItems = await dbManager.getAll('purchase_order_items');
    for (const item of allItems.filter(it => it.purchase_order_id == id)) {
      await dbManager.delete('purchase_order_items', item.id);
    }
    const success = await dbManager.delete('purchase_orders', id);
    if (!success) {
      return res.error('Commande introuvable', 404);
    }
    await dbManager.log(req.user, `Suppression de la commande d'achat ID : ${id}`);
    res.json({ message: 'Commande supprimée avec succès' });
  } catch (error) {
    console.error('Error deleting purchase order:', error);
    res.error('Database error', 500);
  }
};
