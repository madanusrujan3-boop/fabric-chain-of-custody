import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Empty, Hash, Notice, PageHeader, STATUS_LABELS, Status, TYPE_LABELS, fmtDate } from '../components/ui';

const EVIDENCE_STATUSES = ['collected', 'in_storage', 'under_analysis', 'in_transit', 'presented_in_court', 'archived'];

export default function EvidenceList() {
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ q: '', status: '', type: '', mine: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    const t = setTimeout(() => api(`/evidence?${qs}`).then(setRows).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [filters]);

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value });

  return (
    <>
      <PageHeader title="Evidence" sub="Search by evidence ID, title, or the first characters of a hash." />
      <Notice kind="error">{error}</Notice>
      <div className="filters">
        <input type="search" placeholder="Search evidence" value={filters.q} onChange={set('q')} aria-label="Search evidence" />
        <select value={filters.status} onChange={set('status')} aria-label="Filter by status">
          <option value="">Any status</option>
          {EVIDENCE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select value={filters.type} onChange={set('type')} aria-label="Filter by type">
          <option value="">Any type</option>
          {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={filters.mine === '1'} onChange={set('mine')} /> Only items in my custody</label>
      </div>

      {rows.length === 0 ? <Empty>No evidence matches these filters.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Evidence ID</th><th>Title</th><th>Case</th><th>Type</th><th>Custodian</th><th>Status</th><th>SHA-256</th><th>Registered</th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.evidence_id}>
                  <td><Link className="mono" to={`/evidence/${e.evidence_id}`}>{e.evidence_id}</Link></td>
                  <td>{e.title}</td>
                  <td className="mono">{e.case_number}</td>
                  <td>{TYPE_LABELS[e.evidence_type]}</td>
                  <td>{e.custodian_name}</td>
                  <td><Status value={e.status} /></td>
                  <td><Hash value={e.sha256_hash} short /></td>
                  <td>{fmtDate(e.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
