import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Empty, Hash, Notice, PageHeader, Status, fmtDate } from '../components/ui';

const EVENT_TEXT = {
  REGISTERED: 'Registered',
  TRANSFERRED: 'Custody transferred',
  ACTION: 'Action recorded',
  STATUS_CHANGED: 'Status changed',
  VERIFIED: 'Integrity checked',
};

export default function Dashboard() {
  const { user, can } = useAuth();
  const [stats, setStats] = useState(null);
  const [mine, setMine] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/stats').then(setStats).catch((e) => setError(e.message));
    if (can('evidence.view')) api('/evidence?mine=1').then(setMine).catch(() => {});
  }, []);

  return (
    <>
      <PageHeader title={`Good to see you, ${user.full_name.split(' ')[0]}`}
        sub={stats ? `Ledger mode: ${stats.ledgerMode === 'fabric' ? 'Hyperledger Fabric network' : 'local hash-chained ledger'}` : ''}>
        {can('evidence.create') && <Link className="btn btn-primary" to="/evidence/new">Register evidence</Link>}
      </PageHeader>
      <Notice kind="error">{error}</Notice>

      {stats && (
        <dl className="facts">
          <div><dt>Open cases</dt><dd>{stats.open_cases}</dd></div>
          <div><dt>Evidence items</dt><dd>{stats.evidence_total}</dd></div>
          <div><dt>In your custody</dt><dd>{stats.in_my_custody}</dd></div>
          <div><dt>Transfers this week</dt><dd>{stats.transfers_week}</dd></div>
          <div className={stats.mismatches ? 'fact-alert' : ''}><dt>Failed integrity checks</dt><dd>{stats.mismatches}</dd></div>
        </dl>
      )}

      <div className="two-col">
        <section className="panel">
          <h2>In your custody</h2>
          {mine.length === 0 ? (
            <Empty>Nothing is signed out to you right now.</Empty>
          ) : (
            <ul className="plain-list">
              {mine.map((e) => (
                <li key={e.evidence_id}>
                  <Link to={`/evidence/${e.evidence_id}`} className="mono">{e.evidence_id}</Link>
                  <span>{e.title}</span>
                  <Status value={e.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <h2>Latest ledger activity</h2>
          {!stats || stats.recent.length === 0 ? (
            <Empty>No custody events yet. They will appear here as evidence moves.</Empty>
          ) : (
            <ol className="activity">
              {stats.recent.map((r, i) => (
                <li key={i} className={r.details?.startsWith('MISMATCH') ? 'activity-alert' : ''}>
                  <div>
                    <strong>{EVENT_TEXT[r.event_type]}</strong> on{' '}
                    <Link to={`/evidence/${r.evidence_id}`} className="mono">{r.evidence_id}</Link> by {r.actor_name}
                  </div>
                  <div className="activity-meta">
                    {fmtDate(r.created_at)} <Hash value={r.ledger_tx_id} short />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
