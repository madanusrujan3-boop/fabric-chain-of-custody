import { useState } from 'react';

export const ROLE_LABELS = {
  admin: 'Administrator',
  investigator: 'Investigator',
  analyst: 'Forensic analyst',
  custodian: 'Evidence custodian',
  auditor: 'Auditor / legal',
};

export const STATUS_LABELS = {
  collected: 'Collected',
  in_storage: 'In storage',
  under_analysis: 'Under analysis',
  in_transit: 'In transit',
  presented_in_court: 'Presented in court',
  archived: 'Archived',
  open: 'Open',
  under_review: 'Under review',
  closed: 'Closed',
};

export const TYPE_LABELS = {
  disk_image: 'Disk image',
  mobile_device: 'Mobile device',
  document: 'Document',
  network_capture: 'Network capture',
  memory_dump: 'Memory dump',
  media: 'Photo / video',
  other: 'Other',
};

export const fmtDate = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtBytes = (n) => {
  if (!n && n !== 0) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = Number(n);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`;
};

export function Status({ value }) {
  return <span className={`status status-${value}`}>{STATUS_LABELS[value] || value}</span>;
}

// Hashes are shown in groups of 8 so people can compare them by eye
export function Hash({ value, short = false }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="muted">—</span>;
  const shown = short ? `${value.slice(0, 12)}…${value.slice(-6)}` : value.match(/.{1,8}/g).join(' ');
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <button type="button" className="hash" onClick={copy} title="Copy full value">
      {shown}
      <span className="hash-copied" aria-live="polite">{copied ? 'Copied' : ''}</span>
    </button>
  );
}

export function Notice({ kind = 'info', children }) {
  if (!children) return null;
  return <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function PageHeader({ title, sub, children }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
