const dbManager = require('../services/dbManager');
const bcrypt = require('bcryptjs');
const authController = require('./authController');

const ADMIN_ROLES = ['SUPER_ADMIN', 'superAdmin', 'ADMIN', 'manager', 'MAINTENANCE_MANAGER'];
const SUPER_ADMIN_ROLES = ['SUPER_ADMIN', 'superAdmin'];
const ASSIGNABLE_BY_MANAGER = ['MAINTENANCE_MANAGER', 'STOREKEEPER', 'TECHNICIAN', 'OPERATOR'];
const ALL_VALID_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MAINTENANCE_MANAGER', 'STOREKEEPER', 'TECHNICIAN', 'OPERATOR'];

const toPublicDirectoryUser = (u) => ({
  id: u.id,
  full_name: u.full_name,
  role: u.role,
  department: u.department,
  team: u.team
});

exports.getAll = async (req, res) => {
  try {
    const rows = await dbManager.getAll('users');
    const isManager = req.user && ADMIN_ROLES.includes(req.user.role);
    res.json(rows.map(r => {
      if (!isManager) return toPublicDirectoryUser(r);
      const { password, ...safeUser } = r;
      return safeUser;
    }));
  } catch (error) {
    console.error('Error fetching users:', error);
    res.error('Database error', 500);
  }
};

exports.create = async (req, res) => {
  try {
    const body = await req.body;
    const { 
      username, password, role,
      full_name, employee_id, email, phone, department, contract_type, start_date, team, supervisor, skills, certifications
    } = body;
    
    // We will use email or employee_id as username if username is not provided, since the UI doesn't have a username field
    const loginUsername = username || email || employee_id;

    const isSuperAdmin = req.user && SUPER_ADMIN_ROLES.includes(req.user.role);
    const allowedRoles = isSuperAdmin ? ALL_VALID_ROLES : ASSIGNABLE_BY_MANAGER;
    if (role && !allowedRoles.includes(role)) {
      return res.error('Privilèges insuffisants pour attribuer ce rôle', 403);
    }
    const loginRole = (role && allowedRoles.includes(role)) ? role : 'TECHNICIAN';

    if (!loginUsername || !password) {
      return res.error('Username/Email and password are required', 400);
    }
    if (String(password).length < 8) {
      return res.error('Le mot de passe doit contenir au moins 8 caractères', 400);
    }
    
    // Check if user exists
    const existingRows = await dbManager.getAll('users');
    if (existingRows.some(u => u.username === loginUsername)) {
       return res.error('Username already exists', 409);
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const userData = {
      username: loginUsername, password: hashedPassword, role: loginRole, 
      full_name: full_name || null, employee_id: employee_id || null, email: email || null, phone: phone || null, 
      department: department || null, contract_type: contract_type || null, start_date: start_date || null, 
      team: team || null, supervisor: supervisor || null,
      skills: skills ? JSON.stringify(skills) : null,
      certifications: certifications ? JSON.stringify(certifications) : null
    };

    const newUser = await dbManager.create('users', userData);
    
    await dbManager.log(req.user, `Création de l'utilisateur : ${loginUsername} (Rôle : ${loginRole})`);

    res.json({ id: newUser.id, username: newUser.username, role: newUser.role, created_at: newUser.created_at }, 201);
  } catch (error) {
    console.error('Error creating user:', error);
    res.error('Database error', 500);
  }
};

exports.getById = async (req, res) => {
  try {
    const id = req.params.id;
    const user = await dbManager.getById('users', id);
    if (!user) return res.error('Utilisateur non trouvé', 404);
    
    const isManager = req.user && (ADMIN_ROLES.includes(req.user.role) || String(req.user.id) === String(id));
    if (!isManager) {
      return res.json(toPublicDirectoryUser(user));
    }

    // Select specific fields to match old query
    const { password, ...safeUser } = user;
    res.json(safeUser);
  } catch (error) {
    console.error('Error fetching user:', error);
    res.error('Database error', 500);
  }
};

exports.update = async (req, res) => {
  try {
    const id = req.params.id;
    const existingUser = await dbManager.getById('users', id);
    if (!existingUser) return res.error('Utilisateur non trouvé', 404);
    if (existingUser.role === 'superAdmin' || existingUser.role === 'SUPER_ADMIN') {
      return res.error('Modification du superadmin non autorisée', 403);
    }

    const body = await req.body;
    const { 
      username, password, role,
      full_name, employee_id, email, phone, department, contract_type, start_date, team, supervisor, skills, certifications
    } = body || {};

    const loginUsername = username || email || employee_id || existingUser.username;

    let loginRole = existingUser.role;
    if (role && role !== existingUser.role) {
      if (String(id) === String(req.user?.id)) {
        return res.error('Impossible de modifier votre propre rôle', 403);
      }
      const isSuperAdmin = req.user && SUPER_ADMIN_ROLES.includes(req.user.role);
      const allowedRoles = isSuperAdmin ? ALL_VALID_ROLES : ASSIGNABLE_BY_MANAGER;
      if (!allowedRoles.includes(role)) {
        return res.error('Privilèges insuffisants pour attribuer ce rôle', 403);
      }
      loginRole = role;
    }

    if (!loginUsername) {
      return res.error('Username/Email is required', 400);
    }

    const updateData = {
      username: loginUsername,
      role: loginRole,
      full_name: full_name !== undefined ? full_name : existingUser.full_name,
      employee_id: employee_id !== undefined ? employee_id : existingUser.employee_id,
      email: email !== undefined ? email : existingUser.email,
      phone: phone !== undefined ? phone : existingUser.phone,
      department: department !== undefined ? department : existingUser.department,
      contract_type: contract_type !== undefined ? contract_type : existingUser.contract_type,
      start_date: start_date !== undefined ? start_date : existingUser.start_date,
      team: team !== undefined ? team : existingUser.team,
      supervisor: supervisor !== undefined ? supervisor : existingUser.supervisor,
      skills: skills !== undefined 
        ? (skills ? JSON.stringify(skills) : null) 
        : (existingUser.skills ? (typeof existingUser.skills === 'string' ? existingUser.skills : JSON.stringify(existingUser.skills)) : null),
      certifications: certifications !== undefined 
        ? (certifications ? JSON.stringify(certifications) : null) 
        : (existingUser.certifications ? (typeof existingUser.certifications === 'string' ? existingUser.certifications : JSON.stringify(existingUser.certifications)) : null)
    };

    if (password) {
      if (String(password).length < 8) {
        return res.error('Le mot de passe doit contenir au moins 8 caractères', 400);
      }
      updateData.password = await bcrypt.hash(password, 12);
    }

    const updatedUser = await dbManager.update('users', id, updateData);
    if (!updatedUser) return res.error('Utilisateur non trouvé', 404);

    if (password || loginRole !== existingUser.role) {
      authController.invalidateUserSessions(id);
    }
    
    await dbManager.log(req.user, `Modification de l'utilisateur : ${loginUsername} (ID : ${id})`);

    const { password: _, ...safeUpdatedUser } = updatedUser;
    res.json(safeUpdatedUser);
  } catch (error) {
    console.error('Error updating user:', error);
    if (error.code === '23505') return res.error('Username already exists', 409);
    res.error('Database error', 500);
  }
};

exports.delete = async (req, res) => {
  try {
    const id = req.params.id;
    
    const existing = await dbManager.getById('users', id);
    if (!existing) return res.error('Utilisateur non trouvé', 404);
    if (existing.role === 'superAdmin' || existing.role === 'SUPER_ADMIN') {
      return res.error('Suppression du superadmin non autorisée', 403);
    }

    const success = await dbManager.delete('users', id);
    if (!success) return res.error('Utilisateur non trouvé', 404);

    authController.invalidateUserSessions(id);
    
    await dbManager.log(req.user, `Suppression de l'utilisateur : ${existing.username} (ID : ${id})`);

    res.json({ message: 'Utilisateur supprimé avec succès' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.error('Database error', 500);
  }
};
