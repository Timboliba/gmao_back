const test = require('node:test');
const assert = require('node:assert/strict');
const authController = require('../controllers/authController');
const userController = require('../controllers/userController');
const workOrderController = require('../controllers/workOrderController');
const notificationController = require('../controllers/notificationController');
const dbManager = require('../services/dbManager');

const createMockRes = () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    writeHead(code, hdrs) {
      this.statusCode = code;
      Object.assign(this.headers, hdrs || {});
    },
    end(payload) {
      this.body = payload ? JSON.parse(payload) : null;
    },
    json(data, code = 200) {
      this.statusCode = code;
      this.body = data;
    },
    error(message, code = 500) {
      this.statusCode = code;
      this.body = { error: message };
    }
  };
  return res;
};

test('RBAC: requireRoles allows MAINTENANCE_MANAGER and rejects OPERATOR with 403', () => {
  const adminCheck = authController.requireRoles('SUPER_ADMIN', 'ADMIN', 'MAINTENANCE_MANAGER');

  const resManager = createMockRes();
  const okManager = adminCheck({ user: { id: 2, role: 'MAINTENANCE_MANAGER' } }, resManager);
  assert.equal(okManager, true);

  const resOperator = createMockRes();
  const okOperator = adminCheck({ user: { id: 3, role: 'OPERATOR' } }, resOperator);
  assert.equal(okOperator, false);
  assert.equal(resOperator.statusCode, 403);
});

test('Rate limiter: blocks IP after 15 login requests with 429 and Retry-After', async () => {
  const originalGetAll = dbManager.getAll;
  dbManager.getAll = async () => [];

  try {
    const testIp = '10.99.99.1';
    for (let i = 0; i < 15; i++) {
      const req = {
        headers: { 'x-forwarded-for': testIp },
        socket: { remoteAddress: testIp },
        body: Promise.resolve({ username: 'unknown', password: 'bad' })
      };
      const res = createMockRes();
      await authController.login(req, res);
    }

    const blockedReq = {
      headers: { 'x-forwarded-for': testIp },
      socket: { remoteAddress: testIp },
      body: Promise.resolve({ username: 'unknown', password: 'bad' })
    };
    const blockedRes = createMockRes();
    await authController.login(blockedReq, blockedRes);

    assert.equal(blockedRes.statusCode, 429);
    assert.ok(blockedRes.headers['Retry-After']);
  } finally {
    dbManager.getAll = originalGetAll;
  }
});

test('WorkOrder: addSparePart decrements stock and rejects insufficient stock', async () => {
  const originalGetById = dbManager.getById;
  const originalUpdate = dbManager.update;
  const originalCreate = dbManager.create;
  const originalLog = dbManager.log;

  let stockQty = 5;
  const createdEntries = [];

  dbManager.getById = async (table, id) => {
    if (table === 'work_orders') return { id: 10, title: 'Test OT' };
    if (table === 'spare_parts') return { id: 20, name: 'Joint Torique', quantity: stockQty, min_quantity: 2, price: 12.5 };
    return null;
  };
  dbManager.update = async (table, id, data) => {
    if (table === 'spare_parts' && data.quantity !== undefined) {
      stockQty = data.quantity;
    }
    return { id, ...data };
  };
  dbManager.create = async (table, data) => {
    const entry = { id: 1, ...data };
    if (table === 'work_order_spare_parts') createdEntries.push(entry);
    return entry;
  };
  dbManager.log = async () => {};

  try {
    const reqOk = {
      params: { id: '10' },
      user: { id: 1, username: 'tech', role: 'TECHNICIAN' },
      body: Promise.resolve({ spare_part_id: 20, quantity_used: 3 })
    };
    const resOk = createMockRes();
    await workOrderController.addSparePart(reqOk, resOk);

    assert.equal(resOk.statusCode, 201);
    assert.equal(stockQty, 2);
    assert.equal(createdEntries.length, 1);

    const reqFail = {
      params: { id: '10' },
      user: { id: 1, username: 'tech', role: 'TECHNICIAN' },
      body: Promise.resolve({ spare_part_id: 20, quantity_used: 10 })
    };
    const resFail = createMockRes();
    await workOrderController.addSparePart(reqFail, resFail);

    assert.equal(resFail.statusCode, 400);
  } finally {
    dbManager.getById = originalGetById;
    dbManager.update = originalUpdate;
    dbManager.create = originalCreate;
    dbManager.log = originalLog;
  }
});

test('Notifications: filters STORE_ROLES alerts from OPERATOR', async () => {
  const originalGetAll = dbManager.getAll;
  dbManager.getAll = async () => [
    { id: 1, is_read: false, target_role: 'STORE_ROLES', message: 'Stock critique' },
    { id: 2, is_read: false, target_role: null, message: 'Info générale' }
  ];

  try {
    const resOp = createMockRes();
    await notificationController.getUnread({ user: { role: 'OPERATOR' } }, resOp);
    assert.equal(resOp.body.length, 1);
    assert.equal(resOp.body[0].id, 2);

    const resStore = createMockRes();
    await notificationController.getUnread({ user: { role: 'STOREKEEPER' } }, resStore);
    assert.equal(resStore.body.length, 2);
  } finally {
    dbManager.getAll = originalGetAll;
  }
});

test('Security: manager cannot create SUPER_ADMIN or elevate role to SUPER_ADMIN', async () => {
  const originalGetAll = dbManager.getAll;
  const originalGetById = dbManager.getById;
  dbManager.getAll = async () => [];
  dbManager.getById = async () => ({ id: 5, username: 'tech1', role: 'TECHNICIAN' });

  try {
    const resCreate = createMockRes();
    await userController.create({
      user: { id: 2, role: 'ADMIN' },
      body: Promise.resolve({ username: 'evil', password: 'Password123', role: 'SUPER_ADMIN' })
    }, resCreate);
    assert.equal(resCreate.statusCode, 403);

    const resUpdate = createMockRes();
    await userController.update({
      params: { id: '5' },
      user: { id: 2, role: 'MAINTENANCE_MANAGER' },
      body: Promise.resolve({ role: 'SUPER_ADMIN' })
    }, resUpdate);
    assert.equal(resUpdate.statusCode, 403);
  } finally {
    dbManager.getAll = originalGetAll;
    dbManager.getById = originalGetById;
  }
});

test('Security: OPERATOR cannot mark STORE_ROLES notification as read', async () => {
  const originalGetById = dbManager.getById;
  dbManager.getById = async () => ({ id: 9, is_read: false, target_role: 'STORE_ROLES' });

  try {
    const res = createMockRes();
    await notificationController.markAsRead({
      params: { id: '9' },
      user: { id: 3, role: 'OPERATOR' }
    }, res);
    assert.equal(res.statusCode, 403);
  } finally {
    dbManager.getById = originalGetById;
  }
});
