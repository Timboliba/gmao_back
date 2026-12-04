const equipmentController = require('./controllers/equipmentController');
const workOrderController = require('./controllers/workOrderController');
const sparePartsController = require('./controllers/sparePartsController');
const authController = require('./controllers/authController');
const userController = require('./controllers/userController');
const notificationController = require('./controllers/notificationController');
const logController = require('./controllers/logController');
const preventiveController = require('./controllers/preventiveController');
const manufacturerController = require('./controllers/manufacturerController');
const purchaseController = require('./controllers/purchaseController');

// Role definitions
const ADMIN_ROLES = ['SUPER_ADMIN', 'superAdmin', 'ADMIN', 'manager', 'MAINTENANCE_MANAGER'];
const STORE_ROLES = [...ADMIN_ROLES, 'STOREKEEPER'];
const TECH_ROLES = [...ADMIN_ROLES, 'TECHNICIAN'];

const router = async (req, res) => {
  const { url, method } = req;
  
  // Basic URL parsing to separate path and query
  const parsedUrl = new URL(url, `http://${req.headers.host}`);
  const path = parsedUrl.pathname;
  
  // Helper to send JSON response
  res.json = (data, statusCode = 200) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  
  res.error = (message, statusCode = 500) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: message }));
  };

  try {
    // 1. Public Routes
    if (path === '/api/login' && method === 'POST') {
      await authController.login(req, res);
      return;
    }

    // 2. Protected Routes - Enforce Session Verification
    if (!path.startsWith('/api/login')) {
      if (!authController.requireAuth(req, res)) return;
    }

    if (path === '/api/logout' && method === 'POST') {
      await authController.logout(req, res);
      return;
    }

    if (path === '/api/profile') {
      if (method === 'GET') {
        await authController.getProfile(req, res);
      } else if (method === 'PUT') {
        await authController.updateProfile(req, res);
      } else {
        res.error('Not Found', 404);
      }
      return;
    }

    // 3. Equipment Routes
    if (path.startsWith('/api/equipment')) {
      const partsMatch = path.match(/^\/api\/equipment\/(\d+)\/spare-parts$/);
      const partDeleteMatch = path.match(/^\/api\/equipment\/(\d+)\/spare-parts\/(\d+)$/);
      const countersMatch = path.match(/^\/api\/equipment\/(\d+)\/counters$/);
      
      if (countersMatch) {
        req.params = { id: countersMatch[1] };
        if (method === 'GET') {
          await equipmentController.getCounters(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await equipmentController.addCounter(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (partsMatch) {
        req.params = { id: partsMatch[1] };
        if (method === 'POST') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await equipmentController.linkSparePart(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (partDeleteMatch) {
        req.params = { id: partDeleteMatch[1], partId: partDeleteMatch[2] };
        if (method === 'DELETE') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await equipmentController.unlinkSparePart(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (method === 'GET' && path === '/api/equipment') {
        await equipmentController.getAll(req, res);
      } else if (method === 'POST' && path === '/api/equipment') {
        // RBAC: Only Admin / Managers can create equipment (also fixes the 404 bug)
        if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
        await equipmentController.create(req, res);
      } else {
        const idMatch = path.match(/^\/api\/equipment\/(\d+)$/);
        if (idMatch) {
          req.params = { id: idMatch[1] };
          if (method === 'GET') {
            await equipmentController.getById(req, res);
          } else if (method === 'PUT') {
            if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
            await equipmentController.update(req, res);
          } else if (method === 'DELETE') {
            if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
            await equipmentController.delete(req, res);
          } else {
            res.error('Not Found', 404);
          }
        } else {
          res.error('Not Found', 404);
        }
      }
    } 

    // 4. Work Orders (Interventions) Routes
    else if (path.startsWith('/api/work-orders')) {
      const partsMatch = path.match(/^\/api\/work-orders\/(\d+)\/spare-parts$/);
      const partDeleteMatch = path.match(/^\/api\/work-orders\/(\d+)\/spare-parts\/(\d+)$/);
      const idMatch = path.match(/^\/api\/work-orders\/(\d+)$/);

      if (partsMatch) {
        req.params = { id: partsMatch[1] };
        if (method === 'GET') {
          await workOrderController.getSpareParts(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await workOrderController.addSparePart(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (partDeleteMatch) {
        req.params = { id: partDeleteMatch[1], entryId: partDeleteMatch[2] };
        if (method === 'DELETE') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await workOrderController.removeSparePart(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (idMatch) {
        req.params = { id: idMatch[1] };
        if (method === 'PUT') {
          // Both Technicians and Admins can update work orders (e.g. status, diagnosis)
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await workOrderController.update(req, res);
        } else if (method === 'DELETE') {
          // RBAC: Only Admins can delete work orders (prevents sabotage/erasure)
          if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
          await workOrderController.delete(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (path === '/api/work-orders') {
        if (method === 'GET') {
          await workOrderController.getAll(req, res);
        } else if (method === 'POST') {
          // Any authenticated employee can submit an intervention request
          await workOrderController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    // 5. Spare Parts (Stock PDR) Routes
    else if (path.startsWith('/api/spare-parts')) {
      const movementMatch = path.match(/^\/api\/spare-parts\/(\d+)\/movement$/);
      const idMatch = path.match(/^\/api\/spare-parts\/(\d+)$/);

      if (movementMatch) {
        req.params = { id: movementMatch[1] };
        if (method === 'POST') {
          // Storekeepers, Technicians & Admins can record inventory movements
          if (!authController.requireRoles(...STORE_ROLES, 'TECHNICIAN')(req, res)) return;
          await sparePartsController.adjustQuantity(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (idMatch) {
        req.params = { id: idMatch[1] };
        if (method === 'GET') {
          await sparePartsController.getById(req, res);
        } else if (method === 'PUT') {
          if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
          await sparePartsController.update(req, res);
        } else if (method === 'DELETE') {
          if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
          await sparePartsController.delete(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (path === '/api/spare-parts') {
        if (method === 'GET') {
          await sparePartsController.getAll(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
          await sparePartsController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    // 6. Users & Personnel Routes
    else if (path.startsWith('/api/users')) {
      const idMatch = path.match(/^\/api\/users\/(\d+)$/);
      if (idMatch) {
        req.params = { id: idMatch[1] };
        if (method === 'GET') {
          await userController.getById(req, res);
        } else if (method === 'PUT') {
          if (!authController.requireManager(req, res)) return;
          await userController.update(req, res);
        } else if (method === 'DELETE') {
          if (!authController.requireManager(req, res)) return;
          await userController.delete(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (path === '/api/users') {
        if (method === 'GET') {
          await userController.getAll(req, res);
        } else if (method === 'POST') {
          if (!authController.requireManager(req, res)) return;
          await userController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    // 7. Notifications Routes
    else if (path.startsWith('/api/notifications')) {
      const idMatch = path.match(/^\/api\/notifications\/(all|\d+)$/);
      if (path === '/api/notifications/unread' && method === 'GET') {
        await notificationController.getUnread(req, res);
      } else if (idMatch && method === 'PUT') {
        req.params = { id: idMatch[1] };
        await notificationController.markAsRead(req, res);
      } else {
        res.error('Not Found', 404);
      }
    }

    // 8. Audit Logs Routes
    else if (path.startsWith('/api/logs')) {
      if (!authController.requireManager(req, res)) return;
      if (method === 'GET' && path === '/api/logs') {
        await logController.getAll(req, res);
      } else {
        res.error('Not Found', 404);
      }
    }

    // 9. Preventive Maintenance Routes
    else if (path.startsWith('/api/preventive')) {
      const idMatch = path.match(/^\/api\/preventive\/(\d+)$/);
      if (path === '/api/preventive/generate-due' && method === 'POST') {
        if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
        await preventiveController.generateDueWorkOrders(req, res);
      } else if (idMatch) {
        req.params = { id: idMatch[1] };
        if (method === 'PUT') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await preventiveController.update(req, res);
        } else if (method === 'DELETE') {
          if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
          await preventiveController.delete(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (path === '/api/preventive') {
        if (method === 'GET') {
          await preventiveController.getAll(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...TECH_ROLES)(req, res)) return;
          await preventiveController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    // 10. Manufacturers (Fabricants) Routes
    else if (path.startsWith('/api/manufacturers')) {
      const idMatch = path.match(/^\/api\/manufacturers\/(\d+)$/);
      if (idMatch) {
        req.params = { id: idMatch[1] };
        if (method === 'PUT') {
          if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
          await manufacturerController.update(req, res);
        } else if (method === 'DELETE') {
          if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
          await manufacturerController.delete(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else if (path === '/api/manufacturers') {
        if (method === 'GET') {
          await manufacturerController.getAll(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...ADMIN_ROLES)(req, res)) return;
          await manufacturerController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    // 11. Purchase Orders (Achats) Routes
    else if (path.startsWith('/api/purchases')) {
      const receiveMatch = path.match(/^\/api\/purchases\/(\d+)\/receive$/);
      const idMatch = path.match(/^\/api\/purchases\/(\d+)$/);

      if (receiveMatch && method === 'POST') {
        req.params = { id: receiveMatch[1] };
        if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
        await purchaseController.receive(req, res);
      } else if (idMatch && method === 'DELETE') {
        req.params = { id: idMatch[1] };
        if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
        await purchaseController.delete(req, res);
      } else if (path === '/api/purchases') {
        if (method === 'GET') {
          await purchaseController.getAll(req, res);
        } else if (method === 'POST') {
          if (!authController.requireRoles(...STORE_ROLES)(req, res)) return;
          await purchaseController.create(req, res);
        } else {
          res.error('Not Found', 404);
        }
      } else {
        res.error('Not Found', 404);
      }
    }

    else {
      res.error('Route Not Found', 404);
    }
  } catch (error) {
    console.error('[Router] Unhandled error:', error);
    res.error('Erreur interne du serveur', 500);
  }
};

module.exports = router;
