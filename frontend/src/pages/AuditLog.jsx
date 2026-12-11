import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Empty, Notice, PageHeader, ROLE_LABELS, fmtDate } from '../components/ui';

export default function AuditLog() {
  const [rows, setRows] = useState([]);
  const [outcome, setOutcome] = useState('');
  const [user, setUser] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const qs = new URLSearchParams({ ...(outcome && { outcome }), ...(user && { user }) }).toString();
    const t = setTimeout(() => api(`/audit?${qs}`).then(setRows).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [outcome, user]);

  return (
    <>
      <PageHeader title="Access log" sub="Every sign-in, view, download and change, including attempts that were refused." />
      <Notice kind="error">{error}</Notice>
      <div className="filters">
        <input type="search" placeholder="Filter by username" value={user} onChange={(e) => setUser(e.target.value)} aria-label="Filter by username" />
        <select value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Filter by outcome">
          <option value="">All outcomes</option>
          <option value="success">Allowed</option>
          <option value="denied">Refused by access rules</option>
          <option value="failure">Failed</option>
        </select>
      </div>
      {rows.length === 0 ? <Empty>No entries match.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>Resource</th><th>Outcome</th><th>IP</th><th>Details</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.outcome !== 'success' ? `row-${r.outcome}` : ''}>
                  <td>{fmtDate(r.created_at)}</td>
                  <td>{r.username || '—'}</td>
                  <td>{ROLE_LABELS[r.role] || '—'}</td>
                  <td className="mono">{r.action}</td>
                  <td className="mono">{r.resource || '—'}</td>
                  <td><span className={`outcome outcome-${r.outcome}`}>{r.outcome === 'success' ? 'Allowed' : r.outcome === 'denied' ? 'Refused' : 'Failed'}</span></td>
                  <td className="mono">{r.ip_address}</td>
                  <td className="details-cell">{r.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
