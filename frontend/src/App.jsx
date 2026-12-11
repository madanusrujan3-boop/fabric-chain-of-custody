import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Cases from './pages/Cases';
import CaseDetail from './pages/CaseDetail';
import EvidenceList from './pages/EvidenceList';
import RegisterEvidence from './pages/RegisterEvidence';
import EvidenceDetail from './pages/EvidenceDetail';
import Ledger from './pages/Ledger';
import AuditLog from './pages/AuditLog';
import Users from './pages/Users';

function Guard({ permission, children }) {
  const { user, can, loading } = useAuth();
  if (loading) return <div className="boot">Checking your session…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (permission && !can(permission)) {
    return (
      <div className="forbidden">
        <h1>Not available for your role</h1>
        <p>This page needs the “{permission}” permission. Ask an administrator if you need access.</p>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route index element={<Dashboard />} />
        <Route path="cases" element={<Guard permission="case.view"><Cases /></Guard>} />
        <Route path="cases/:id" element={<Guard permission="case.view"><CaseDetail /></Guard>} />
        <Route path="evidence" element={<Guard permission="evidence.view"><EvidenceList /></Guard>} />
        <Route path="evidence/new" element={<Guard permission="evidence.create"><RegisterEvidence /></Guard>} />
        <Route path="evidence/:id" element={<Guard permission="evidence.view"><EvidenceDetail /></Guard>} />
        <Route path="ledger" element={<Guard permission="ledger.view"><Ledger /></Guard>} />
        <Route path="audit" element={<Guard permission="audit.view"><AuditLog /></Guard>} />
        <Route path="users" element={<Guard permission="users.manage"><Users /></Guard>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
