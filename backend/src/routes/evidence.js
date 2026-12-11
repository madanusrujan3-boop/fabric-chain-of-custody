const express = require('express');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const pool = require('../config/db');
const ledger = require('../services/ledger');
const { authorize } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { can } = require('../config/permissions');

const router = express.Router();
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './uploads');
const TMP_DIR = path.join(UPLOAD_DIR, 'tmp');
const VAULT_DIR = path.join(UPLOAD_DIR, 'vault');
fs.mkdirSync(TMP_DIR, { recursive: true });
fs.mkdirSync(VAULT_DIR, { recursive: true });

const upload = multer({
  dest: TMP_DIR,
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 500) * 1024 * 1024 },
});

const TYPES = ['disk_image', 'mobile_device', 'document', 'network_capture', 'memory_dump', 'media', 'other'];
const STATUSES = ['collected', 'in_storage', 'under_analysis', 'in_transit', 'presented_in_court', 'archived'];

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(filePath).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

async function getEvidence(evidenceId) {
  const [rows] = await pool.query(
    `SELECT e.*, c.case_number, c.title AS case_title,
            cu.full_name AS custodian_name, cu.role AS custodian_role,
            co.full_name AS collected_by_name
     FROM evidence e
     JOIN cases c ON c.id = e.case_id
     JOIN users cu ON cu.id = e.current_custodian_id
     JOIN users co ON co.id = e.collected_by
     WHERE e.evidence_id = ?`, [evidenceId]
  );
  return rows[0];
}

const ledgerError = (res, e) => res.status(e.status || 400).json({ error: e.message, source: 'ledger' });

// ---- list ----
router.get('/', authorize('evidence.view'), async (req, res, next) => {
  try {
    const { q, status, type, case_id, mine } = req.query;
    const where = []; const vals = [];
    if (q) { where.push('(e.evidence_id LIKE ? OR e.title LIKE ? OR e.sha256_hash LIKE ?)'); vals.push(`%${q}%`, `%${q}%`, `${q}%`); }
    if (status) { where.push('e.status = ?'); vals.push(status); }
    if (type) { where.push('e.evidence_type = ?'); vals.push(type); }
    if (case_id) { where.push('e.case_id = ?'); vals.push(case_id); }
    if (mine === '1') { where.push('e.current_custodian_id = ?'); vals.push(req.user.id); }
    const [rows] = await pool.query(
      `SELECT e.evidence_id, e.title, e.evidence_type, e.status, e.sha256_hash, e.created_at,
              c.case_number, cu.full_name AS custodian_name, e.current_custodian_id
       FROM evidence e JOIN cases c ON c.id = e.case_id JOIN users cu ON cu.id = e.current_custodian_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY e.created_at DESC LIMIT 500`, vals
    );
    res.json(rows);
  } catch (e) { next(e); }
});

// ---- detail: off-chain record + on-chain state + on-chain history ----
router.get('/:id', authorize('evidence.view'), async (req, res, next) => {
  try {
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });

    let onChain = null; let history = []; let ledgerErrorMsg = null;
    try {
      onChain = await ledger.evaluate('ReadEvidence', [ev.evidence_id]);
      history = await ledger.evaluate('GetEvidenceHistory', [ev.evidence_id]);
    } catch (e) { ledgerErrorMsg = e.message; }

    // Resolve user names referenced in ledger events
    const ids = new Set();
    history.forEach((h) => { if (h.event) ['actorId', 'from', 'to'].forEach((k) => h.event[k] && /^\d+$/.test(h.event[k]) && ids.add(Number(h.event[k]))); });
    let names = {};
    if (ids.size) {
      const [u] = await pool.query('SELECT id, full_name, role FROM users WHERE id IN (?)', [[...ids]]);
      names = Object.fromEntries(u.map((x) => [String(x.id), { name: x.full_name, role: x.role }]));
    }

    // Detect any drift between MySQL and the ledger
    const consistency = onChain ? {
      hashMatches: onChain.sha256Hash === ev.sha256_hash,
      custodianMatches: String(onChain.currentCustodian) === String(ev.current_custodian_id),
      statusMatches: onChain.status === ev.status,
    } : null;

    await audit(req, 'VIEW_EVIDENCE', `evidence:${ev.evidence_id}`, 'success');
    const { stored_filename, ...safe } = ev;
    res.json({ evidence: safe, onChain, history, users: names, consistency, ledgerMode: ledger.mode, ledgerError: ledgerErrorMsg });
  } catch (e) { next(e); }
});

// ---- register ----
router.post('/', authorize('evidence.create'), upload.single('file'), async (req, res, next) => {
  const tmp = req.file && req.file.path;
  try {
    const { case_id, title, description, evidence_type, collection_location, collected_at } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Attach the evidence file (or a forensic image of it)' });
    if (!case_id || !title || !TYPES.includes(evidence_type)) {
      return res.status(400).json({ error: 'Case, title and a valid evidence type are required' });
    }
    const [cases] = await pool.query('SELECT id, case_number, status FROM cases WHERE id = ?', [case_id]);
    if (!cases.length) return res.status(404).json({ error: 'Case not found' });
    if (cases[0].status === 'closed') return res.status(400).json({ error: 'Cannot add evidence to a closed case' });

    const sha256 = await hashFile(tmp);
    const evidenceId = `EV-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    let tx;
    try {
      tx = await ledger.submit('RegisterEvidence', [
        evidenceId, cases[0].case_number, sha256, evidence_type, title, req.user.id, req.user.role, req.user.id,
      ]);
    } catch (e) {
      await audit(req, 'REGISTER_EVIDENCE', `evidence:${evidenceId}`, 'failure', e.message);
      return ledgerError(res, e);
    }

    const storedName = `${evidenceId}${path.extname(req.file.originalname)}`;
    const finalPath = path.join(VAULT_DIR, storedName);
    await fsp.rename(tmp, finalPath);
    await fsp.chmod(finalPath, 0o444); // read-only on disk

    await pool.query(
      `INSERT INTO evidence (evidence_id, case_id, title, description, evidence_type, original_filename, stored_filename,
        file_size, mime_type, sha256_hash, collection_location, collected_at, collected_by, current_custodian_id, ledger_tx_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [evidenceId, case_id, title, description || null, evidence_type, req.file.originalname, storedName,
       req.file.size, req.file.mimetype, sha256, collection_location || null, collected_at || null,
       req.user.id, req.user.id, tx.txId]
    );
    await pool.query(
      `INSERT INTO custody_events (evidence_id, event_type, actor_id, to_user_id, details, hash_at_event, ledger_tx_id)
       VALUES (?, 'REGISTERED', ?, ?, ?, ?, ?)`,
      [evidenceId, req.user.id, req.user.id, `Registered "${title}"`, sha256, tx.txId]
    );
    await audit(req, 'REGISTER_EVIDENCE', `evidence:${evidenceId}`, 'success', { sha256, txId: tx.txId });
    res.status(201).json({ evidence_id: evidenceId, sha256_hash: sha256, txId: tx.txId });
  } catch (e) {
    if (tmp) fsp.unlink(tmp).catch(() => {});
    next(e);
  }
});

// ---- transfer custody ----
router.post('/:id/transfer', authorize('evidence.transfer'), async (req, res, next) => {
  try {
    const { to_user_id, reason } = req.body || {};
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    if (!to_user_id || !reason) return res.status(400).json({ error: 'Choose a recipient and give a reason' });
    const [to] = await pool.query('SELECT id, role, is_active FROM users WHERE id = ?', [to_user_id]);
    if (!to.length || !to[0].is_active) return res.status(400).json({ error: 'Recipient not found or inactive' });
    if (!can(to[0].role, 'evidence.transfer')) return res.status(400).json({ error: 'Recipient role cannot hold custody of evidence' });

    let tx;
    try {
      tx = await ledger.submit('TransferCustody', [ev.evidence_id, req.user.id, req.user.role, to[0].id, to[0].role, reason]);
    } catch (e) {
      await audit(req, 'TRANSFER_CUSTODY', `evidence:${ev.evidence_id}`, 'denied', e.message);
      return ledgerError(res, e);
    }
    await pool.query('UPDATE evidence SET current_custodian_id = ? WHERE evidence_id = ?', [to[0].id, ev.evidence_id]);
    await pool.query(
      `INSERT INTO custody_events (evidence_id, event_type, actor_id, from_user_id, to_user_id, details, hash_at_event, ledger_tx_id)
       VALUES (?, 'TRANSFERRED', ?, ?, ?, ?, ?, ?)`,
      [ev.evidence_id, req.user.id, ev.current_custodian_id, to[0].id, reason, ev.sha256_hash, tx.txId]
    );
    await audit(req, 'TRANSFER_CUSTODY', `evidence:${ev.evidence_id}`, 'success', { to: to[0].id, txId: tx.txId });
    res.json({ message: 'Custody transferred', txId: tx.txId });
  } catch (e) { next(e); }
});

// ---- record an action (imaging, analysis, sealing, etc.) ----
router.post('/:id/actions', authorize('evidence.action'), async (req, res, next) => {
  try {
    const { action, notes } = req.body || {};
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    if (!action) return res.status(400).json({ error: 'Describe the action taken' });
    let tx;
    try {
      tx = await ledger.submit('RecordAction', [ev.evidence_id, req.user.id, req.user.role, action, notes || '']);
    } catch (e) {
      await audit(req, 'RECORD_ACTION', `evidence:${ev.evidence_id}`, 'denied', e.message);
      return ledgerError(res, e);
    }
    await pool.query(
      `INSERT INTO custody_events (evidence_id, event_type, actor_id, details, hash_at_event, ledger_tx_id)
       VALUES (?, 'ACTION', ?, ?, ?, ?)`,
      [ev.evidence_id, req.user.id, `${action}${notes ? ': ' + notes : ''}`, ev.sha256_hash, tx.txId]
    );
    await audit(req, 'RECORD_ACTION', `evidence:${ev.evidence_id}`, 'success', { action, txId: tx.txId });
    res.json({ message: 'Action recorded', txId: tx.txId });
  } catch (e) { next(e); }
});

// ---- change status ----
router.post('/:id/status', authorize('evidence.status'), async (req, res, next) => {
  try {
    const { status, notes } = req.body || {};
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    let tx;
    try {
      tx = await ledger.submit('UpdateStatus', [ev.evidence_id, req.user.id, req.user.role, status, notes || '']);
    } catch (e) {
      await audit(req, 'UPDATE_STATUS', `evidence:${ev.evidence_id}`, 'denied', e.message);
      return ledgerError(res, e);
    }
    await pool.query('UPDATE evidence SET status = ? WHERE evidence_id = ?', [status, ev.evidence_id]);
    await pool.query(
      `INSERT INTO custody_events (evidence_id, event_type, actor_id, details, hash_at_event, ledger_tx_id)
       VALUES (?, 'STATUS_CHANGED', ?, ?, ?, ?)`,
      [ev.evidence_id, req.user.id, `${ev.status} to ${status}${notes ? ': ' + notes : ''}`, ev.sha256_hash, tx.txId]
    );
    await audit(req, 'UPDATE_STATUS', `evidence:${ev.evidence_id}`, 'success', { status, txId: tx.txId });
    res.json({ message: 'Status updated', txId: tx.txId });
  } catch (e) { next(e); }
});

// ---- integrity verification: re-hash stored file, or a file the user supplies ----
router.post('/:id/verify', authorize('evidence.verify'), upload.single('file'), async (req, res, next) => {
  const tmp = req.file && req.file.path;
  try {
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    const source = req.file ? 'uploaded copy' : 'vault copy';
    const target = req.file ? tmp : path.join(VAULT_DIR, ev.stored_filename);
    if (!fs.existsSync(target)) return res.status(404).json({ error: 'Stored file is missing from the vault' });
    const computed = await hashFile(target);

    let tx;
    try {
      tx = await ledger.submit('RecordVerification', [ev.evidence_id, req.user.id, req.user.role, computed]);
    } catch (e) { return ledgerError(res, e); }

    const match = tx.result ? tx.result.match : computed === ev.sha256_hash;
    await pool.query(
      `INSERT INTO custody_events (evidence_id, event_type, actor_id, details, hash_at_event, ledger_tx_id)
       VALUES (?, 'VERIFIED', ?, ?, ?, ?)`,
      [ev.evidence_id, req.user.id, `${match ? 'Intact' : 'MISMATCH'} (${source})`, computed, tx.txId]
    );
    await audit(req, 'VERIFY_INTEGRITY', `evidence:${ev.evidence_id}`, match ? 'success' : 'failure', { computed, source });
    res.json({ match, source, computedHash: computed, registeredHash: tx.result ? tx.result.registeredHash : ev.sha256_hash, txId: tx.txId });
  } catch (e) { next(e); } finally {
    if (tmp) fsp.unlink(tmp).catch(() => {});
  }
});

// ---- download (logged) ----
router.get('/:id/download', authorize('evidence.download'), async (req, res, next) => {
  try {
    const ev = await getEvidence(req.params.id);
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    await audit(req, 'DOWNLOAD_EVIDENCE', `evidence:${ev.evidence_id}`, 'success');
    res.download(path.join(VAULT_DIR, ev.stored_filename), ev.original_filename);
  } catch (e) { next(e); }
});

module.exports = router;
