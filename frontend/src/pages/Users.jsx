import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Notice, PageHeader, ROLE_LABELS, fmtDate } from '../components/ui';

const blank = { username: '', full_name: '', email: '', password: '', role: 'investigator', badge_number: '', department: '' };

const ROLE_SUMMARY = {
  admin: 'Everything, including people, roles and the access log',
  investigator: 'Opens cases, registers evidence, hands it over and logs work',
  analyst: 'Works on evidence in their custody and hands it back',
  custodian: 'Stores evidence, changes its status and hands it over',
  auditor: 'Read-only: views evidence, runs integrity checks, reads the ledger and access log',
};

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const load = () => api('/users').then(setUsers).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault(); setError(''); setFlash('');
    try {
      await api('/users', { method: 'POST', body: form });
      setForm(blank); setOpen(false); setFlash('Account created.'); load();
    } catch (err) { setError(err.message); }
  };

  const update = async (id, body, msg) => {
    setError(''); setFlash('');
    try { await api(`/users/${id}`, { method: 'PATCH', body }); setFlash(msg); load(); }
    catch (err) { setError(err.message); }
  };

  const resetPassword = (u) => {
    const pw = window.prompt(`New password for ${u.full_name} (at least 8 characters)`);
    if (pw) update(u.id, { password: pw }, `Password reset for ${u.full_name}.`);
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <PageHeader title="People & roles" sub="A role decides what someone can do. Changes apply on their next request.">
        <button className="btn btn-primary" onClick={() => setOpen(!open)}>{open ? 'Close form' : 'Add a person'}</button>
      </PageHeader>
      <Notice kind="success">{flash}</Notice>
      <Notice kind="error">{error}</Notice>

      <details className="panel role-key">
        <summary>What each role can do</summary>
        <dl>{Object.entries(ROLE_SUMMARY).map(([k, v]) => <div key={k}><dt>{ROLE_LABELS[k]}</dt><dd>{v}</dd></div>)}</dl>
      </details>

      {open && (
        <form className="panel form-grid" onSubmit={create}>
          <label>Full name<input required value={form.full_name} onChange={set('full_name')} /></label>
          <label>Username<input required value={form.username} onChange={set('username')} /></label>
          <label>Email<input type="email" required value={form.email} onChange={set('email')} /></label>
          <label>Temporary password<input type="password" required minLength={8} value={form.password} onChange={set('password')} /></label>
          <label>Role
            <select value={form.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Badge number<input value={form.badge_number} onChange={set('badge_number')} /></label>
          <label className="span-2">Department<input value={form.department} onChange={set('department')} /></label>
          <div className="span-2"><button className="btn btn-primary">Create account</button></div>
        </form>
      )}

      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Badge</th><th>Department</th><th>Last sign-in</th><th>Access</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.is_active ? '' : 'row-inactive'}>
                <td>{u.full_name}</td>
                <td className="mono">{u.username}</td>
                <td>
                  <select value={u.role} disabled={u.id === me.id} aria-label={`Role for ${u.full_name}`}
                    onChange={(e) => update(u.id, { role: e.target.value }, `${u.full_name} is now ${ROLE_LABELS[e.target.value]}.`)}>
                    {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td>{u.badge_number || '—'}</td>
                <td>{u.department || '—'}</td>
                <td>{fmtDate(u.last_login)}</td>
                <td>
                  {u.id === me.id ? <span className="muted">You</span> : (
                    <button className="link-btn" onClick={() => update(u.id, { is_active: !u.is_active }, u.is_active ? `${u.full_name} deactivated.` : `${u.full_name} reactivated.`)}>
                      {u.is_active ? 'Deactivate' : 'Reactivate'}
                    </button>
                  )}
                </td>
                <td><button className="link-btn" onClick={() => resetPassword(u)}>Reset password</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
