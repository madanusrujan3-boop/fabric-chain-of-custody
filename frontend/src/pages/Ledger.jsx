import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Empty, Hash, Notice, PageHeader, fmtDate } from '../components/ui';

export default function Ledger() {
  const [data, setData] = useState(null);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api('/ledger/blocks?limit=100').then(setData).catch((e) => setError(e.message)); }, []);

  const verify = async () => {
    setBusy(true); setError('');
    try { setCheck(await api('/ledger/verify')); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Ledger"
        sub="Every custody event is a block linked to the one before it by its hash. Changing any past block breaks every link after it.">
        <button className="btn btn-primary" onClick={verify} disabled={busy}>{busy ? 'Walking the chain…' : 'Verify the whole chain'}</button>
      </PageHeader>
      <Notice kind="error">{error}</Notice>
      {check && (
        check.valid
          ? <Notice kind="success">Chain is intact{check.blocks !== undefined ? `: ${check.blocks} blocks checked` : ''}. {check.note || ''}</Notice>
          : <Notice kind="error">Chain is broken at block {check.brokenAt}: {check.reason}. Treat records from this block onward as compromised.</Notice>
      )}

      {data?.mode === 'fabric' ? (
        <Empty>Running on Hyperledger Fabric. Browse blocks with Hyperledger Explorer or <span className="mono">peer channel getinfo</span>; per-item history is on each evidence page.</Empty>
      ) : !data || data.blocks.length === 0 ? (
        <Empty>No blocks yet. The first one is written when evidence is registered.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Block</th><th>Function</th><th>Evidence</th><th>Block hash</th><th>Previous hash</th><th>Written</th></tr></thead>
            <tbody>
              {data.blocks.map((b) => (
                <tr key={b.block_number}>
                  <td className="mono">{b.block_number}</td>
                  <td className="mono">{b.function_name}</td>
                  <td><Link className="mono" to={`/evidence/${b.evidence_id}`}>{b.evidence_id}</Link></td>
                  <td><Hash value={b.block_hash} short /></td>
                  <td><Hash value={b.previous_hash} short /></td>
                  <td>{fmtDate(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
