import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, sha256File } from '../api/client';
import { Hash, Notice, PageHeader, TYPE_LABELS, fmtBytes } from '../components/ui';

const CLIENT_HASH_LIMIT = 300 * 1024 * 1024; // hash in-browser up to 300 MB

export default function RegisterEvidence() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [cases, setCases] = useState([]);
  const [form, setForm] = useState({
    case_id: params.get('case') || '', title: '', description: '', evidence_type: 'disk_image',
    collection_location: '', collected_at: '',
  });
  const [file, setFile] = useState(null);
  const [localHash, setLocalHash] = useState('');
  const [hashing, setHashing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/cases').then((cs) => setCases(cs.filter((c) => c.status !== 'closed'))).catch((e) => setError(e.message));
  }, []);

  const pickFile = async (f) => {
    setFile(f); setLocalHash('');
    if (f && f.size <= CLIENT_HASH_LIMIT) {
      setHashing(true);
      try { setLocalHash(await sha256File(f)); } finally { setHashing(false); }
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file) return setError('Attach the evidence file before registering.');
    setBusy(true); setError('');
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => v && fd.append(k, v));
    fd.append('file', file);
    try {
      const r = await api('/evidence', { method: 'POST', form: fd });
      if (localHash && r.sha256_hash !== localHash) {
        setError(`The server computed a different hash (${r.sha256_hash}). The file may have been altered in transit. Evidence ${r.evidence_id} was still registered; verify it before use.`);
        return;
      }
      navigate(`/evidence/${r.evidence_id}`, { state: { justRegistered: true } });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Register evidence"
        sub="The file is fingerprinted with SHA-256 and the fingerprint is written to the ledger. You become its first custodian." />
      <form className="panel form-grid" onSubmit={submit}>
        <label>Case
          <select value={form.case_id} onChange={set('case_id')} required>
            <option value="">Choose a case</option>
            {cases.map((c) => <option key={c.id} value={c.id}>{c.case_number}, {c.title}</option>)}
          </select>
        </label>
        <label>Evidence type
          <select value={form.evidence_type} onChange={set('evidence_type')}>
            {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="span-2">Title
          <input value={form.title} onChange={set('title')} required placeholder="Suspect laptop, internal SSD (E01 image)" />
        </label>
        <label className="span-2">Description
          <textarea rows={3} value={form.description} onChange={set('description')}
            placeholder="Make, model, serial number, condition on seizure, write-blocker used" />
        </label>
        <label>Where it was collected
          <input value={form.collection_location} onChange={set('collection_location')} placeholder="Office 4B, 21 Harbor St" />
        </label>
        <label>When it was collected
          <input type="datetime-local" value={form.collected_at} onChange={set('collected_at')} />
        </label>

        <div className="span-2 dropzone">
          <label className="dropzone-label">
            <input type="file" onChange={(e) => pickFile(e.target.files[0])} />
            {file ? <span><strong>{file.name}</strong>, {fmtBytes(file.size)}</span> : <span>Choose the evidence file or forensic image</span>}
          </label>
          {hashing && <p className="muted">Computing SHA-256 in your browser…</p>}
          {localHash && <p className="muted">Fingerprint computed on this device: <Hash value={localHash} /></p>}
          {file && file.size > CLIENT_HASH_LIMIT && <p className="muted">This file is large, so it will be fingerprinted on the server only.</p>}
        </div>

        <div className="span-2"><Notice kind="error">{error}</Notice></div>
        <div className="span-2">
          <button className="btn btn-primary" disabled={busy || hashing}>{busy ? 'Writing to ledger…' : 'Register evidence'}</button>
        </div>
      </form>
    </>
  );
}
