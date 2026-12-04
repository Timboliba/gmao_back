const dbManager = require('../services/dbManager');

const STORE_ROLES = ['SUPER_ADMIN', 'superAdmin', 'ADMIN', 'manager', 'MAINTENANCE_MANAGER', 'STOREKEEPER'];

exports.getUnread = async (req, res) => {
  try {
    const notifications = await dbManager.getAll('notifications');
    const userRole = req.user?.role;
    const unread = notifications
      .filter(n => {
        if (n.is_read) return false;
        if (!n.target_role) return true;
        if (n.target_role === 'STORE_ROLES') return STORE_ROLES.includes(userRole);
        return n.target_role === userRole;
      })
      .sort((a, b) => b.id - a.id);
    res.json(unread);
  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.error('Database error', 500);
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const id = req.params.id;
    if (id === 'all') {
      const isOnline = dbManager.getIsOnline();
      if (isOnline) {
        await dbManager.pool.query('UPDATE notifications SET is_read = TRUE WHERE is_read = FALSE');
        dbManager.getAll('notifications').catch(()=>{}); // sync mirror
      } else {
        // offline fallback
        const notifications = await dbManager.getAll('notifications');
        for (const n of notifications) {
          if (!n.is_read) {
            await dbManager.update('notifications', n.id, { is_read: true });
          }
        }
      }
      return res.json({ message: 'All notifications marked as read' });
    } else {
      const updated = await dbManager.update('notifications', id, { is_read: true });
      if (!updated) return res.error('Notification not found', 404);
      return res.json(updated);
    }
  } catch (error) {
    console.error('Error updating notification:', error);
    res.error('Database error', 500);
  }
};
