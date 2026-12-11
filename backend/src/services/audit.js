const pool = require('../config/db');

async function audit(req, action, resource, outcome, details) {
  try {
    const u = req.user || {};
    await pool.query(
      `INSERT INTO audit_logs (user_id, username, role, action, resource, outcome, ip_address, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [u.id || null, u.username || null, u.role || null, action, resource || null, outcome,
       req.ip, details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null]
    );
  } catch (e) {
    console.error('Audit log write failed:', e.message);
  }
}

module.exports = { audit };
