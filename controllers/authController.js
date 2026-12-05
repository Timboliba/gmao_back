const dbManager = require('../services/dbManager');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const sessionsFile = path.join(__dirname, '..', 'sessions.json');
const sessions = new Map();

// Rate limiting in-memory storage:
// 1. Per IP+username failed attempts: key -> { count, lockoutUntil }
const loginAttempts = new Map();
const MAX_ATTEMPTS = 5;
const LOCKOUT_TIME_MS = 15 * 60 * 1000; // 15 minutes

// 2. Global per-IP request window on /api/login: ip -> { count, resetAt }
const ipLoginRequests = new Map();
const IP_MAX_REQUESTS = 15;
const IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const isTrustedProxy = (remoteAddr) => {
  if (process.env.TRUST_PROXY === 'true') return true;
  return remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
};

const getClientIp = (req) => {
  const remoteAddr = req.socket?.remoteAddress || 'local';
  if (isTrustedProxy(remoteAddr)) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
  }
  return remoteAddr;
};

// Periodically purge expired rate-limit entries to prevent unbounded memory growth
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of ipLoginRequests.entries()) {
    if (rec.resetAt <= now) ipLoginRequests.delete(ip);
  }
  for (const [key, rec] of loginAttempts.entries()) {
    if (rec.lockoutUntil && rec.lockoutUntil <= now) loginAttempts.delete(key);
  }
}, 15 * 60 * 1000);
if (typeof cleanupInterval.unref === 'function') cleanupInterval.unref();

const checkIpRateLimit = (ip) => {
  const now = Date.now();
  let record = ipLoginRequests.get(ip);

  if (!record || record.resetAt <= now) {
    record = { count: 1, resetAt: now + IP_WINDOW_MS };
    ipLoginRequests.set(ip, record);
    return { allowed: true, remaining: IP_MAX_REQUESTS - 1 };
  }

  record.count += 1;
  if (record.count > IP_MAX_REQUESTS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds, remainingMinutes: Math.ceil(retryAfterSeconds / 60) };
  }

  return { allowed: true, remaining: IP_MAX_REQUESTS - record.count };
};

const checkRateLimit = (key) => {
  const now = Date.now();
  const record = loginAttempts.get(key);
  if (!record) return { allowed: true };

  if (record.lockoutUntil && record.lockoutUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.lockoutUntil - now) / 1000));
    const remainingMinutes = Math.ceil(retryAfterSeconds / 60);
    return { allowed: false, remainingMinutes, retryAfterSeconds };
  }

  // If lockout expired, reset
  if (record.lockoutUntil && record.lockoutUntil <= now) {
    loginAttempts.delete(key);
    return { allowed: true };
  }

  return { allowed: true };
};

const recordFailedAttempt = (key) => {
  const now = Date.now();
  const record = loginAttempts.get(key) || { count: 0, lockoutUntil: null };
  record.count += 1;

  if (record.count >= MAX_ATTEMPTS) {
    record.lockoutUntil = now + LOCKOUT_TIME_MS;
  }

  loginAttempts.set(key, record);
};

const resetAttempts = (key) => {
  loginAttempts.delete(key);
};

// Load sessions from disk on startup
try {
  if (fs.existsSync(sessionsFile)) {
    const data = fs.readFileSync(sessionsFile, 'utf8');
    const parsed = JSON.parse(data);
    const now = Date.now();
    for (const [token, sessionData] of Object.entries(parsed)) {
      // Reject permanent tokens (without expiresAt) or expired tokens
      if (sessionData.expiresAt && sessionData.expiresAt > now) {
        sessions.set(token, sessionData);
      }
    }
  }
} catch (e) {
  console.error('[Auth] Could not load sessions:', e.message);
}

const saveSessions = () => {
  try {
    const obj = Object.fromEntries(sessions);
    fs.writeFileSync(sessionsFile, JSON.stringify(obj, null, 2), 'utf8');
  } catch (e) {
    console.error('[Auth] Could not save sessions:', e.message);
  }
};

const persistSessionToDb = async (token, sessionData) => {
  if (!dbManager.getIsOnline()) return;
  try {
    await dbManager.pool.query(
      `INSERT INTO sessions (token, user_data, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET user_data = EXCLUDED.user_data, expires_at = EXCLUDED.expires_at`,
      [token, JSON.stringify(sessionData.user), sessionData.expiresAt]
    );
  } catch (e) {
    // Graceful fallback to file/memory if sessions table not yet migrated
  }
};

const deleteSessionFromDb = async (token) => {
  if (!dbManager.getIsOnline()) return;
  try {
    await dbManager.pool.query('DELETE FROM sessions WHERE token = $1', [token]);
  } catch (e) {
    // Graceful fallback
  }
};

// Load active sessions from DB on startup if available
(async () => {
  try {
    if (!dbManager.getIsOnline()) return;
    const { rows } = await dbManager.pool.query('SELECT token, user_data, expires_at FROM sessions WHERE expires_at > $1', [Date.now()]);
    for (const row of rows) {
      sessions.set(row.token, { user: row.user_data, expiresAt: Number(row.expires_at) });
    }
  } catch (e) {
    // Ignore if DB is offline or table not yet created
  }
})();

exports.login = async (req, res) => {
  try {
    const clientIp = getClientIp(req);
    const ipRateCheck = checkIpRateLimit(clientIp);
    res.setHeader('X-RateLimit-Limit', String(IP_MAX_REQUESTS));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, ipRateCheck.remaining || 0)));

    if (!ipRateCheck.allowed) {
      res.setHeader('Retry-After', String(ipRateCheck.retryAfterSeconds));
      return res.error(
        `Trop de tentatives de connexion depuis cette adresse IP. Réessayez dans ${ipRateCheck.remainingMinutes} minute(s).`,
        429
      );
    }

    const body = await req.body;
    const { username, password } = body || {};

    if (!username || !password) {
      return res.error('Identifiant et mot de passe requis', 400);
    }

    const rateLimitKey = `${clientIp}_${username}`;

    const rateCheck = checkRateLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      return res.error(`Compte temporairement bloqué suite à trop de tentatives infructueuses. Réessayez dans ${rateCheck.remainingMinutes} minute(s).`, 429);
    }

    // Fetch user
    const users = await dbManager.getAll('users');
    const user = users.find(u => u.username === username || (u.email && u.email === username));

    if (!user) {
      recordFailedAttempt(rateLimitKey);
      return res.error('Identifiants incorrects', 401);
    }

    let isPasswordValid = false;
    const isHashed = typeof user.password === 'string' && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$') || user.password.startsWith('$2y$'));

    if (isHashed) {
      isPasswordValid = await bcrypt.compare(password, user.password);
    } else {
      // Legacy plain-text check
      isPasswordValid = (user.password === password);
      // Auto-migrate legacy plain text to strong bcrypt hash
      if (isPasswordValid) {
        try {
          const newHash = await bcrypt.hash(password, 12);
          await dbManager.update('users', user.id, { password: newHash });
          console.log(`[Auth] User ${username} automatically migrated to bcrypt password hash.`);
        } catch (migErr) {
          console.error('[Auth] Migration error:', migErr);
        }
      }
    }

    if (!isPasswordValid) {
      recordFailedAttempt(rateLimitKey);
      return res.error('Identifiants incorrects', 401);
    }

    // Reset failed attempts on success
    resetAttempts(rateLimitKey);

    // Clean sensitive data before returning to client
    const safeUser = { ...user };
    delete safeUser.password;

    // Generate cryptographically secure token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 8 * 60 * 60 * 1000; // Strict 8 hours validity

    sessions.set(token, { user: safeUser, expiresAt });
    saveSessions();
    persistSessionToDb(token, { user: safeUser, expiresAt }).catch(() => {});

    // Log connection action
    await dbManager.log(safeUser, "Connexion sécurisée à l'application");

    res.json({
      token,
      user: safeUser
    });

  } catch (error) {
    console.error('Login error:', error);
    res.error('Erreur lors de la connexion', 500);
  }
};

// Middleware to check authentication
exports.requireAuth = (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.error('Non autorisé : Jeton de session manquant', 401);
    return false;
  }

  const token = authHeader.split(' ')[1];
  const sessionData = sessions.get(token);

  if (!sessionData) {
    res.error('Jeton invalide ou introuvable', 401);
    return false;
  }

  if (!sessionData.expiresAt || sessionData.expiresAt < Date.now()) {
    sessions.delete(token);
    saveSessions();
    deleteSessionFromDb(token).catch(() => {});
    res.error('Session expirée, veuillez vous reconnecter', 401);
    return false;
  }

  req.user = sessionData.user;
  return true;
};

// Middleware to check admin/manager role
exports.requireManager = (req, res) => {
  const ADMIN_ROLES = ['manager', 'superAdmin', 'ADMIN', 'SUPER_ADMIN', 'MAINTENANCE_MANAGER'];
  if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
    res.error('Accès refusé : Privilèges Administrateur requis', 403);
    return false;
  }
  return true;
};

// Granular RBAC helper
exports.requireRoles = (...allowedRoles) => (req, res) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    res.error(`Accès refusé : Cette action nécessite l'un des rôles suivants : ${allowedRoles.join(', ')}`, 403);
    return false;
  }
  return true;
};

exports.invalidateUserSessions = (userId, exceptToken = null) => {
  let changed = false;
  for (const [token, sessionData] of sessions.entries()) {
    if (String(sessionData.user?.id) === String(userId) && token !== exceptToken) {
      sessions.delete(token);
      deleteSessionFromDb(token).catch(() => {});
      changed = true;
    }
  }
  if (changed) saveSessions();
};

exports.logout = async (req, res) => {
  try {
    if (req.user) {
      await dbManager.log(req.user, "Déconnexion de l'application");
    }
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      sessions.delete(token);
      saveSessions();
      deleteSessionFromDb(token).catch(() => {});
    }
    res.json({ message: 'Déconnexion réussie' });
  } catch (error) {
    console.error('Error during logout:', error);
    res.error('Server error', 500);
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = await dbManager.getById('users', req.user.id);
    if (!user) {
      return res.error('Utilisateur introuvable', 404);
    }
    const { password, ...safeUser } = user;
    res.json(safeUser);
  } catch (error) {
    console.error('Error fetching profile:', error);
    res.error('Database error', 500);
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const existing = await dbManager.getById('users', req.user.id);
    if (!existing) {
      return res.error('Utilisateur introuvable', 404);
    }

    const { full_name, email, phone, department, team, language, currentPassword, newPassword } = (await req.body) || {};

    const updateData = {
      full_name: full_name !== undefined ? full_name : existing.full_name,
      email: email !== undefined ? email : existing.email,
      phone: phone !== undefined ? phone : existing.phone,
      department: department !== undefined ? department : existing.department,
      team: team !== undefined ? team : existing.team,
      language: language !== undefined ? language : (existing.language || 'fr')
    };

    if (newPassword) {
      if (!currentPassword) {
        return res.error('Le mot de passe actuel est requis pour le modifier', 400);
      }
      const isHashed = typeof existing.password === 'string' && (existing.password.startsWith('$2a$') || existing.password.startsWith('$2b$') || existing.password.startsWith('$2y$'));
      const validCurrent = isHashed
        ? await bcrypt.compare(currentPassword, existing.password)
        : existing.password === currentPassword;

      if (!validCurrent) {
        return res.error('Mot de passe actuel incorrect', 401);
      }
      if (newPassword.length < 8) {
        return res.error('Le nouveau mot de passe doit contenir au moins 8 caractères', 400);
      }
      updateData.password = await bcrypt.hash(newPassword, 12);
    }

    const updated = await dbManager.update('users', req.user.id, updateData);
    const { password: _, ...safeUser } = updated;

    // Update active session and revoke other sessions on password change
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (newPassword) {
        exports.invalidateUserSessions(req.user.id, token);
      }
      const existingSession = sessions.get(token);
      if (existingSession) {
        const updatedSession = { ...existingSession, user: safeUser };
        sessions.set(token, updatedSession);
        saveSessions();
        persistSessionToDb(token, updatedSession).catch(() => {});
      }
    }

    await dbManager.log(safeUser, 'Mise à jour de son profil utilisateur');
    res.json(safeUser);
  } catch (error) {
    console.error('Error updating profile:', error);
    res.error('Database error', 500);
  }
};
