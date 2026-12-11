import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from './ui';

export default function Layout() {
  const { user, can, logout } = useAuth();
  const navigate = useNavigate();

  const links = [
    { to: '/', label: 'Overview', show: true, end: true },
    { to: '/cases', label: 'Cases', show: can('case.view') },
    { to: '/evidence', label: 'Evidence', show: can('evidence.view') },
    { to: '/evidence/new', label: 'Register evidence', show: can('evidence.create') },
    { to: '/ledger', label: 'Ledger', show: can('ledger.view') },
    { to: '/audit', label: 'Access log', show: can('audit.view') },
    { to: '/users', label: 'People & roles', show: can('users.manage') },
  ];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect x="3" y="7" width="26" height="20" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M3 12h26" stroke="#E8B931" strokeWidth="3" />
            <circle cx="16" cy="20" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          <span>Evidence Ledger</span>
        </div>
        <nav>
          {links.filter((l) => l.show).map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="whoami">
          <div className="whoami-name">{user.full_name}</div>
          <div className="whoami-role">{ROLE_LABELS[user.role]}{user.badge_number ? `, badge ${user.badge_number}` : ''}</div>
          <button className="link-btn" onClick={() => { logout(); navigate('/login'); }}>Sign out</button>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
