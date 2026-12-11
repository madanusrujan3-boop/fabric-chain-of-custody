import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Empty, Hash, Notice, PageHeader, Status, TYPE_LABELS, fmtDate } from '../components/ui';

export default function CaseDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');

  const load = () => api(`/cases/${id}`).then(setC).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);

  const setStatus = async (status) => {
    try { await api(`/cases/${id}/status`, { method: 'PATCH', body: { status } }); load(); }
    catch (e) { setError(e.message); }
  };

  if (!c) return <Notice kind="error">{error}</Notice>;

  return (
    <>
      <PageHeader title={c.title} sub={<><span className="mono">{c.case_number}</span>, led by {c.lead_investigator_name || 'unassigned'}</>}>
        {can('case.update') && (
          <select value={c.status} onChange={(e) => setStatus(e.target.value)} aria-label="Case status">
            <option value="open">Open</option>
            <option value="under_review">Under review</option>
            <option value="closed">Closed</option>
          </select>
        )}
        {can('evidence.create') && c.status !== 'closed' && (
          <Link className="btn btn-primary" to={`/evidence/new?case=${c.id}`}>Register evidence</Link>
        )}
      </PageHeader>
      <Notice kind="error">{error}</Notice>
      {c.description && <p className="prose">{c.description}</p>}

      <h2 className="section-title">Evidence in this case</h2>
      {c.evidence.length === 0 ? <Empty>No evidence registered yet.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Evidence ID</th><th>Title</th><th>Type</th><th>Custodian</th><th>Status</th><th>SHA-256</th><th>Registered</th></tr></thead>
            <tbody>
              {c.evidence.map((e) => (
                <tr key={e.evidence_id}>
                  <td><Link className="mono" to={`/evidence/${e.evidence_id}`}>{e.evidence_id}</Link></td>
                  <td>{e.title}</td>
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
