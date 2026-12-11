const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { ROLES } = require('../config/permissions');
const { authorize } = require('../middleware/auth');
const { audit } = require('../services/audit');

const router = express.Router();
const FIELDS = 'id, username, full_name, email, role, badge_number, department, is_active, created_at, last_login';

// Anyone who can transfer evidence needs the list of possible recipients
router.get('/recipients', authorize('evidence.transfer'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, full_name, role, badge_number FROM users
       WHERE is_active = 1 AND role IN ('investigator','analyst','custodian','admin') ORDER BY full_name`
    );
    res.json(rows);
  } catch (e) { next(e); }
});

router.get('/', authorize('users.manage'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT ${FIELDS} FROM users ORDER BY created_at DESC`);
    res.json(rows);
  } catch (e) { next(e); }
});

router.post('/', authorize('users.manage'), async (req, res, next) => {
  try {
    const { username, full_name, email, password, role, badge_number, department } = req.body || {};
    if (!username || !full_name || !email || !password || !role) {
      return res.status(400).json({ error: 'Username, full name, email, password and role are required' });
    }
    if (!ROLES.includes(role)) return res.status(400).json({ error: `Role must be one of: ${ROLES.join(', ')}` });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const [r] = await pool.query(
      `INSERT INTO users (username, full_name, email, password_hash, role, badge_number, department)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [username, full_name, email, await bcrypt.hash(password, 12), role, badge_number || null, department || null]
    );
    await audit(req, 'CREATE_USER', `user:${r.insertId}`, 'success', { username, role });
    const [rows] = await pool.query(`SELECT ${FIELDS} FROM users WHERE id = ?`, [r.insertId]);
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That username or email is already taken' });
    next(e);
  }
});

router.patch('/:id', authorize('users.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { role, is_active, department, badge_number, password } = req.body || {};
    if (id === req.user.id && (role && role !== 'admin' || is_active === false)) {
      return res.status(400).json({ error: 'You cannot demote or deactivate your own account' });
    }
    const sets = []; const vals = [];
    if (role !== undefined) {
      if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
      sets.push('role = ?'); vals.push(role);
    }
    if (is_active !== undefined) { sets.push('is_active = ?'); vals.push(is_active ? 1 : 0); }
    if (department !== undefined) { sets.push('department = ?'); vals.push(department); }
    if (badge_number !== undefined) { sets.push('badge_number = ?'); vals.push(badge_number); }
    if (password) {
      if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
      sets.push('password_hash = ?'); vals.push(await bcrypt.hash(password, 12));
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    await audit(req, 'UPDATE_USER', `user:${id}`, 'success', { role, is_active, passwordReset: !!password });
    const [rows] = await pool.query(`SELECT ${FIELDS} FROM users WHERE id = ?`, [id]);
    res.json(rows[0]);
  } catch (e) { next(e); }
});

module.exports = router;
