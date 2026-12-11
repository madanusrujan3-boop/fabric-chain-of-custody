const express = require('express');
const pool = require('../config/db');
const ledger = require('../services/ledger');
const { authorize } = require('../middleware/auth');
const { audit } = require('../services/audit');

const router = express.Router();

router.get('/stats', async (req, res, next) => {
  try {
    const [[counts]] = await pool.query(
      `SELECT (SELECT COUNT(*) FROM cases WHERE status <> 'closed') AS open_cases,
              (SELECT COUNT(*) FROM evidence) AS evidence_total,
              (SELECT COUNT(*) FROM evidence WHERE current_custodian_id = ?) AS in_my_custody,
              (SELECT COUNT(*) FROM custody_events WHERE event_type = 'TRANSFERRED' AND created_at > NOW() - INTERVAL 7 DAY) AS transfers_week,
              (SELECT COUNT(*) FROM custody_events WHERE event_type = 'VERIFIED' AND details LIKE 'MISMATCH%') AS mismatches`,
      [req.user.id]
    );
    const [recent] = await pool.query(
      `SELECT ce.evidence_id, ce.event_type, ce.details, ce.created_at, ce.ledger_tx_id, u.full_name AS actor_name
       FROM custody_events ce JOIN users u ON u.id = ce.actor_id ORDER BY ce.id DESC LIMIT 12`
    );
    res.json({ ...counts, recent, ledgerMode: ledger.mode });
  } catch (e) { next(e); }
});

router.get('/audit', authorize('audit.view'), async (req, res, next) => {
  try {
    const { outcome, user, limit = 200 } = req.query;
    const where = []; const vals = [];
    if (outcome) { where.push('outcome = ?'); vals.push(outcome); }
    if (user) { where.push('username LIKE ?'); vals.push(`%${user}%`); }
    const [rows] = await pool.query(
      `SELECT * FROM audit_logs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`,
      [...vals, Math.min(Number(limit) || 200, 1000)]
    );
    res.json(rows);
  } catch (e) { next(e); }
});

router.get('/ledger/blocks', authorize('ledger.view'), async (req, res, next) => {
  try {
    res.json({ mode: ledger.mode, blocks: await ledger.listBlocks(Number(req.query.limit) || 50, Number(req.query.offset) || 0) });
  } catch (e) { next(e); }
});

router.get('/ledger/verify', authorize('ledger.view'), async (req, res, next) => {
  try {
    const result = await ledger.verifyChain();
    await audit(req, 'VERIFY_LEDGER', 'ledger', result.valid ? 'success' : 'failure', result);
    res.json({ mode: ledger.mode, ...result });
  } catch (e) { next(e); }
});

module.exports = router;
