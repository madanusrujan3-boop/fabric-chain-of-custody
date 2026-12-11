const express = require('express');
const pool = require('../config/db');
const { authorize } = require('../middleware/auth');
const { audit } = require('../services/audit');

const router = express.Router();

router.get('/', authorize('case.view'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, u.full_name AS lead_investigator_name,
              (SELECT COUNT(*) FROM evidence e WHERE e.case_id = c.id) AS evidence_count
       FROM cases c LEFT JOIN users u ON u.id = c.lead_investigator_id
       ORDER BY c.created_at DESC`
    );
    res.json(rows);
  } catch (e) { next(e); }
});

router.get('/:id', authorize('case.view'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, u.full_name AS lead_investigator_name FROM cases c
       LEFT JOIN users u ON u.id = c.lead_investigator_id WHERE c.id = ?`, [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Case not found' });
    const [evidence] = await pool.query(
      `SELECT e.evidence_id, e.title, e.evidence_type, e.status, e.sha256_hash, e.created_at,
              cu.full_name AS custodian_name
       FROM evidence e JOIN users cu ON cu.id = e.current_custodian_id
       WHERE e.case_id = ? ORDER BY e.created_at DESC`, [req.params.id]
    );
    await audit(req, 'VIEW_CASE', `case:${rows[0].case_number}`, 'success');
    res.json({ ...rows[0], evidence });
  } catch (e) { next(e); }
});

router.post('/', authorize('case.create'), async (req, res, next) => {
  try {
    const { case_number, title, description, lead_investigator_id } = req.body || {};
    if (!case_number || !title) return res.status(400).json({ error: 'Case number and title are required' });
    const [r] = await pool.query(
      `INSERT INTO cases (case_number, title, description, lead_investigator_id, created_by) VALUES (?, ?, ?, ?, ?)`,
      [case_number.trim(), title.trim(), description || null, lead_investigator_id || req.user.id, req.user.id]
    );
    await audit(req, 'CREATE_CASE', `case:${case_number}`, 'success');
    res.status(201).json({ id: r.insertId, case_number, title });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A case with that number already exists' });
    next(e);
  }
});

router.patch('/:id/status', authorize('case.update'), async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!['open', 'under_review', 'closed'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    await pool.query('UPDATE cases SET status = ? WHERE id = ?', [status, req.params.id]);
    await audit(req, 'UPDATE_CASE_STATUS', `case:${req.params.id}`, 'success', { status });
    res.json({ message: 'Case status updated' });
  } catch (e) { next(e); }
});

module.exports = router;
