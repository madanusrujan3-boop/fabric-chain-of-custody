const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { PERMISSIONS } = require('../config/permissions');
const { authenticate } = require('../middleware/auth');
const { audit } = require('../services/audit');

const router = express.Router();

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Enter a username and password' });
    const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
    const user = rows[0];
    const ok = user && user.is_active && (await bcrypt.compare(password, user.password_hash));
    if (!ok) {
      req.user = user ? { id: user.id, username: user.username, role: user.role } : { username };
      await audit(req, 'LOGIN', null, 'failure', 'Invalid credentials or inactive account');
      return res.status(401).json({ error: 'Username or password is incorrect' });
    }
    await pool.query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);
    const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    });
    req.user = user;
    await audit(req, 'LOGIN', null, 'success');
    res.json({
      token,
      user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role,
        badge_number: user.badge_number, department: user.department },
      permissions: PERMISSIONS[user.role],
    });
  } catch (e) { next(e); }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, full_name, email, role, badge_number, department FROM users WHERE id = ?', [req.user.id]
    );
    res.json({ user: rows[0], permissions: PERMISSIONS[rows[0].role] });
  } catch (e) { next(e); }
});

router.post('/change-password', authenticate, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(currentPassword || '', rows[0].password_hash))) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(newPassword, 12), req.user.id]);
    await audit(req, 'CHANGE_PASSWORD', `user:${req.user.id}`, 'success');
    res.json({ message: 'Password changed' });
  } catch (e) { next(e); }
});

module.exports = router;
