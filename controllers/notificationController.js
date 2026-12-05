const dbManager = require('../services/dbManager');

const STORE_ROLES = ['SUPER_ADMIN', 'superAdmin', 'ADMIN', 'manager', 'MAINTENANCE_MANAGER', 'STOREKEEPER'];

const isVisibleToRole = (notification, userRole) => {
  if (!notification.target_role) return true;
  if (notification.target_role === 'STORE_ROLES') return STORE_ROLES.includes(userRole);
  return notification.target_role === userRole;
};

exports.getUnread = async (req, res) => {
  try {
    const notifications = await dbManager.getAll('notifications');
    const userRole = req.user?.role;
    const unread = notifications
      .filter(n => !n.is_read && isVisibleToRole(n, userRole))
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
    const userRole = req.user?.role;

    if (id === 'all') {
      const notifications = await dbManager.getAll('notifications');
      const visibleUnread = notifications.filter(n => !n.is_read && isVisibleToRole(n, userRole));
      for (const n of visibleUnread) {
        await dbManager.update('notifications', n.id, { is_read: true });
      }
      return res.json({ message: 'All visible notifications marked as read' });
    } else {
      const existing = await dbManager.getById('notifications', id);
      if (!existing) return res.error('Notification not found', 404);
      if (!isVisibleToRole(existing, userRole)) {
        return res.error('Accès refusé à cette notification', 403);
      }
      const updated = await dbManager.update('notifications', id, { is_read: true });
      return res.json(updated);
    }
  } catch (error) {
    console.error('Error updating notification:', error);
    res.error('Database error', 500);
  }
};
