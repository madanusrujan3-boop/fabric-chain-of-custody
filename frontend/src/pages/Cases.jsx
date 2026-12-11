import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Empty, Notice, PageHeader, Status, fmtDate } from '../components/ui';

export default function Cases() {
  const { can } = useAuth();
  const [cases, setCases] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ case_number: '', title: '', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api('/cases').then(setCases).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/cases', { method: 'POST', body: form });
      setForm({ case_number: '', title: '', description: '' });
      setOpen(false);
      load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Cases" sub="Each piece of evidence belongs to one case.">
        {can('case.create') && (
          <button className="btn btn-primary" onClick={() => setOpen(!open)}>{open ? 'Close form' : 'Open a case'}</button>
        )}
      </PageHeader>
      <Notice kind="error">{error}</Notice>

      {open && (
        <form className="panel form-grid" onSubmit={create}>
          <label>Case number
            <input value={form.case_number} placeholder="CR-2026-0042" required
              onChange={(e) => setForm({ ...form, case_number: e.target.value })} />
          </label>
          <label>Title
            <input value={form.title} required onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="span-2">Summary
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="span-2"><button className="btn btn-primary" disabled={busy}>Open case</button></div>
        </form>
      )}

      {cases.length === 0 ? (
        <Empty>No cases yet.{can('case.create') ? ' Open one to start registering evidence.' : ''}</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Case number</th><th>Title</th><th>Lead investigator</th><th>Evidence</th><th>Status</th><th>Opened</th></tr></thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/cases/${c.id}`} className="mono">{c.case_number}</Link></td>
                  <td>{c.title}</td>
                  <td>{c.lead_investigator_name || '—'}</td>
                  <td>{c.evidence_count}</td>
                  <td><Status value={c.status} /></td>
                  <td>{fmtDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
