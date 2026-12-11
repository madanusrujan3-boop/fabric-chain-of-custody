import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, downloadEvidence } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Hash, Notice, ROLE_LABELS, STATUS_LABELS, Status, TYPE_LABELS, fmtBytes, fmtDate } from '../components/ui';

const EVIDENCE_STATUSES = ['collected', 'in_storage', 'under_analysis', 'in_transit', 'presented_in_court', 'archived'];

function describeEvent(ev, users) {
  const name = (id) => users[String(id)]?.name || `user #${id}`;
  switch (ev.type) {
    case 'REGISTERED': return { title: 'Registered and sealed', body: `Fingerprint recorded by ${name(ev.actorId)}.` };
    case 'TRANSFERRED': return { title: `Handed to ${name(ev.to)}`, body: `From ${name(ev.from)}. Reason: ${ev.reason}` };
    case 'ACTION': return { title: ev.action, body: ev.notes ? `${ev.notes} (by ${name(ev.actorId)})` : `By ${name(ev.actorId)}` };
    case 'STATUS_CHANGED': return { title: `Status: ${STATUS_LABELS[ev.from]} to ${STATUS_LABELS[ev.to]}`, body: ev.notes ? `${ev.notes} (by ${name(ev.actorId)})` : `By ${name(ev.actorId)}` };
    case 'VERIFIED': return { title: ev.match ? 'Integrity check passed' : 'Integrity check failed', body: `Run by ${name(ev.actorId)}. Computed hash ${ev.computedHash.slice(0, 16)}…` };
    default: return { title: ev.type, body: '' };
  }
}

export default function EvidenceDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { user, can } = useAuth();
  const [data, setData] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(location.state?.justRegistered ? 'Registered. The fingerprint is now on the ledger.' : '');
  const [verifyResult, setVerifyResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('transfer');
  const [transfer, setTransfer] = useState({ to_user_id: '', reason: '' });
  const [action, setAction] = useState({ action: '', notes: '' });
  const [status, setStatus] = useState({ status: '', notes: '' });

  const load = () => api(`/evidence/${id}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    if (can('evidence.transfer')) api('/users/recipients').then(setRecipients).catch(() => {});
  }, [id]);

  const run = async (key, fn, okMsg) => {
    setBusy(key); setError(''); setFlash('');
    try { await fn(); setFlash(okMsg); await load(); }
    catch (e) { setError(e.source === 'ledger' ? `The ledger rejected this: ${e.message}` : e.message); }
    finally { setBusy(''); }
  };

  const verify = (file) => run('verify', async () => {
    let r;
    if (file) {
      const fd = new FormData(); fd.append('file', file);
      r = await api(`/evidence/${id}/verify`, { method: 'POST', form: fd });
    } else {
      r = await api(`/evidence/${id}/verify`, { method: 'POST' });
    }
    setVerifyResult(r);
  }, '');

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <p className="muted">Loading evidence…</p>;

  const { evidence: ev, onChain, history, users, consistency } = data;
  const isCustodian = ev.current_custodian_id === user.id;
  const canAct = isCustodian || user.role === 'admin';
  const drift = consistency && Object.values(consistency).some((v) => !v);

  return (
    <>
      <div className="breadcrumb">
        <Link to="/evidence">Evidence</Link> / <Link to={`/cases/${ev.case_id}`}>{ev.case_number}</Link>
      </div>

      <section className="evidence-label">
        <div className="tape" aria-hidden="true"><span>Evidence, do not tamper</span></div>
        <div className="label-body">
          <div className="label-main">
            <div className="label-id mono">{ev.evidence_id}</div>
            <h1>{ev.title}</h1>
            {ev.description && <p className="prose">{ev.description}</p>}
          </div>
          <dl className="label-grid">
            <div><dt>Status</dt><dd><Status value={ev.status} /></dd></div>
            <div><dt>Current custodian</dt><dd>{ev.custodian_name}<span className="muted">, {ROLE_LABELS[ev.custodian_role]}</span></dd></div>
            <div><dt>Type</dt><dd>{TYPE_LABELS[ev.evidence_type]}</dd></div>
            <div><dt>File</dt><dd>{ev.original_filename} <span className="muted">({fmtBytes(ev.file_size)})</span></dd></div>
            <div><dt>Collected</dt><dd>{fmtDate(ev.collected_at)}{ev.collection_location ? `, ${ev.collection_location}` : ''}</dd></div>
            <div><dt>Collected by</dt><dd>{ev.collected_by_name}</dd></div>
            <div className="span-all"><dt>SHA-256 registered on ledger</dt><dd><Hash value={onChain?.sha256Hash || ev.sha256_hash} /></dd></div>
          </dl>
        </div>
      </section>

      <Notice kind="success">{flash}</Notice>
      <Notice kind="error">{error}</Notice>
      {data.ledgerError && <Notice kind="error">Could not read the ledger: {data.ledgerError}</Notice>}
      {drift && (
        <Notice kind="error">
          The database record no longer matches the ledger
          ({Object.entries(consistency).filter(([, v]) => !v).map(([k]) => k.replace('Matches', '')).join(', ')}).
          The ledger is the source of truth; report this to an administrator.
        </Notice>
      )}

      <div className="detail-grid">
        <section className="panel">
          <h2>Integrity check</h2>
          <p className="muted">Re-compute the fingerprint and compare it with the one sealed on the ledger. Each check is recorded.</p>
          <div className="btn-row">
            <button className="btn" disabled={!!busy} onClick={() => verify()}>{busy === 'verify' ? 'Checking…' : 'Check the vault copy'}</button>
            <label className="btn btn-quiet">
              Check a copy from disk
              <input type="file" hidden onChange={(e) => e.target.files[0] && verify(e.target.files[0])} />
            </label>
            {can('evidence.download') && (
              <button className="btn btn-quiet" onClick={() => downloadEvidence(ev.evidence_id).catch((e) => setError(e.message))}>Download (logged)</button>
            )}
            <button className="btn btn-quiet" onClick={() => window.print()}>Print custody report</button>
          </div>
          {verifyResult && (
            <div className={`seal ${verifyResult.match ? 'seal-ok' : 'seal-bad'}`} role="status">
              <div className="seal-stamp">{verifyResult.match ? 'Intact' : 'Altered'}</div>
              <div>
                <p><strong>{verifyResult.match ? 'Fingerprints match.' : 'Fingerprints do not match.'}</strong>{' '}
                  {verifyResult.match ? `The ${verifyResult.source} is identical to what was registered.` : `The ${verifyResult.source} differs from what was registered. Do not rely on it.`}</p>
                <p className="muted">Computed: <Hash value={verifyResult.computedHash} /></p>
                <p className="muted">Ledger tx: <Hash value={verifyResult.txId} short /></p>
              </div>
            </div>
          )}
        </section>

        {(can('evidence.transfer') || can('evidence.action') || can('evidence.status')) && (
          <section className="panel">
            <h2>Record custody activity</h2>
            {!canAct ? (
              <p className="muted">Only the current custodian ({ev.custodian_name}) can transfer this item or record work on it.</p>
            ) : (
              <>
                <div className="tabs" role="tablist">
                  {can('evidence.transfer') && <button role="tab" aria-selected={tab === 'transfer'} onClick={() => setTab('transfer')}>Hand over</button>}
                  {can('evidence.action') && <button role="tab" aria-selected={tab === 'action'} onClick={() => setTab('action')}>Log work</button>}
                  {can('evidence.status') && <button role="tab" aria-selected={tab === 'status'} onClick={() => setTab('status')}>Change status</button>}
                </div>

                {tab === 'transfer' && can('evidence.transfer') && (
                  <form className="stack" onSubmit={(e) => { e.preventDefault(); run('transfer', () => api(`/evidence/${id}/transfer`, { method: 'POST', body: transfer }).then(() => setTransfer({ to_user_id: '', reason: '' })), 'Custody handed over and recorded on the ledger.'); }}>
                    <label>Hand to
                      <select required value={transfer.to_user_id} onChange={(e) => setTransfer({ ...transfer, to_user_id: e.target.value })}>
                        <option value="">Choose a person</option>
                        {recipients.filter((r) => r.id !== ev.current_custodian_id).map((r) => (
                          <option key={r.id} value={r.id}>{r.full_name}, {ROLE_LABELS[r.role]}</option>
                        ))}
                      </select>
                    </label>
                    <label>Reason
                      <input required value={transfer.reason} placeholder="Imaging and keyword search" onChange={(e) => setTransfer({ ...transfer, reason: e.target.value })} />
                    </label>
                    <button className="btn btn-primary" disabled={!!busy}>{busy === 'transfer' ? 'Recording…' : 'Hand over'}</button>
                  </form>
                )}

                {tab === 'action' && can('evidence.action') && (
                  <form className="stack" onSubmit={(e) => { e.preventDefault(); run('action', () => api(`/evidence/${id}/actions`, { method: 'POST', body: action }).then(() => setAction({ action: '', notes: '' })), 'Work logged on the ledger.'); }}>
                    <label>What was done
                      <input required list="actions" value={action.action} onChange={(e) => setAction({ ...action, action: e.target.value })} />
                      <datalist id="actions">
                        <option value="Forensic image created" /><option value="Write-blocked acquisition" />
                        <option value="Keyword search" /><option value="Timeline analysis" />
                        <option value="Malware scan" /><option value="Resealed in evidence bag" />
                      </datalist>
                    </label>
                    <label>Notes
                      <textarea rows={3} value={action.notes} placeholder="Tools and versions used, findings, bag seal number" onChange={(e) => setAction({ ...action, notes: e.target.value })} />
                    </label>
                    <button className="btn btn-primary" disabled={!!busy}>{busy === 'action' ? 'Recording…' : 'Log work'}</button>
                  </form>
                )}

                {tab === 'status' && can('evidence.status') && (
                  <form className="stack" onSubmit={(e) => { e.preventDefault(); run('status', () => api(`/evidence/${id}/status`, { method: 'POST', body: status }).then(() => setStatus({ status: '', notes: '' })), 'Status changed and recorded on the ledger.'); }}>
                    <label>New status
                      <select required value={status.status} onChange={(e) => setStatus({ ...status, status: e.target.value })}>
                        <option value="">Choose a status</option>
                        {EVIDENCE_STATUSES.filter((s) => s !== ev.status).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                      </select>
                    </label>
                    <label>Notes
                      <input value={status.notes} onChange={(e) => setStatus({ ...status, notes: e.target.value })} />
                    </label>
                    <button className="btn btn-primary" disabled={!!busy}>{busy === 'status' ? 'Recording…' : 'Change status'}</button>
                  </form>
                )}
              </>
            )}
          </section>
        )}
      </div>

      <section className="panel custody">
        <h2>Chain of custody</h2>
        <p className="muted">Read directly from the ledger ({data.ledgerMode === 'fabric' ? 'Hyperledger Fabric' : 'local hash chain'}). Entries cannot be edited or removed.</p>
        <ol className="timeline">
          {history.map((h, i) => {
            const d = describeEvent(h.event, users);
            const actor = users[String(h.event.actorId)];
            return (
              <li key={h.txId + i} className={`tl-${h.event.type.toLowerCase()} ${h.event.type === 'VERIFIED' && !h.event.match ? 'tl-bad' : ''}`}>
                <div className="tl-num">{i + 1}</div>
                <div className="tl-body">
                  <div className="tl-title">{d.title}</div>
                  <div className="tl-text">{d.body}</div>
                  <div className="tl-meta">
                    <span>{fmtDate(h.event.timestamp)}</span>
                    {actor && <span>{ROLE_LABELS[h.event.actorRole] || h.event.actorRole}</span>}
                    {h.blockNumber !== undefined && <span>Block {h.blockNumber}</span>}
                    <span>Tx <Hash value={h.txId} short /></span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
