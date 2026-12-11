const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { can } = require('../config/permissions');
const { audit } = require('../services/audit');

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sign in to continue' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // Re-check the account on every request so role changes and deactivation apply immediately
    const [rows] = await pool.query(
      'SELECT id, username, full_name, role, is_active FROM users WHERE id = ?', [payload.id]
    );
    if (!rows.length || !rows[0].is_active) {
      return res.status(401).json({ error: 'Account is inactive or no longer exists' });
    }
    req.user = rows[0];
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session expired. Sign in again.' });
  }
}

function authorize(permission) {
  return async (req, res, next) => {
    if (can(req.user.role, permission)) return next();
    await audit(req, `DENIED:${permission}`, req.originalUrl, 'denied',
      `Role "${req.user.role}" lacks permission "${permission}"`);
    return res.status(403).json({ error: `Your role (${req.user.role}) does not have permission: ${permission}` });
  };
}

module.exports = { authenticate, authorize };
