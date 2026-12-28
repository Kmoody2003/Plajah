import React, { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '../ui';
import { auth } from '../../services/firebase';

/** The key that lets a playout server send a whole channel to Plajah TV. Shown once, then only whether there is one. */
const ChannelKeyCard: React.FC<{ ownerId: string }> = ({ ownerId }) => {
  const [is, setIs] = useState<{ on: boolean; since: number | null; live: boolean } | null>(null); const [code, setCode] = useState(''); const [said, setSaid] = useState(''); const [busy, setBusy] = useState(false); const [sure, setSure] = useState<'new' | 'off' | ''>('');
  const ask = useCallback(async (method: string) => {
    const r = await fetch(`/api/fast/${encodeURIComponent(ownerId)}/live-feed/key`, { method, headers: { Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` } });
    const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Plajah did not answer. Try again.'); return j;
  }, [ownerId]);
  const look = useCallback(() => ask('GET').then(setIs, (e) => setSaid(e.message)), [ask]);
  useEffect(() => { setCode(''); void look(); const t = setInterval(look, 30_000); return () => clearInterval(t); }, [look]);
  const go = async (method: 'POST' | 'DELETE') => { setBusy(true); setSaid(''); try { const j = await ask(method); setCode(method === 'POST' ? `${ownerId}.${j.key}` : ''); setSure(''); await look(); } catch (e: any) { setSaid(e.message); } finally { setBusy(false); } };
  return (
    <section style={{ marginTop: 40, display: 'grid', gap: 12, color: 'var(--text-primary)' }}>
      <h3 className="type-title-md">Live feed</h3>
      <p className="type-body-sm" style={{ color: 'var(--on-surface-variant)', maxWidth: '62ch' }}>
        {is?.live ? 'Viewers are watching the live feed from your playout server.' : is?.on ? 'Your playout server has a key. Until it sends, viewers get the schedule as usual.' : 'Run this channel from a Plajah playout server and viewers get its feed. If it ever stops, the schedule takes over by itself.'}
      </p>
      {code && <div style={{ display: 'grid', gap: 8 }}><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><input className="pj-input" readOnly value={code} aria-label="Channel key" onFocus={(e) => e.target.select()} style={{ flex: '1 1 260px', minWidth: 0 }} />
        <Button icon={<Copy />} onClick={() => navigator.clipboard.writeText(code).then(() => setSaid('Copied.'), () => setSaid('Select it and copy it by hand.'))}>Copy</Button></div>
        <p className="type-body-sm" style={{ color: 'var(--on-surface-variant)' }}>Put it into the control room under Live feed, Plajah TV. It is shown only now, and whoever has it can broadcast on this channel.</p></div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!is?.on ? <Button variant="primary" disabled={!is} loading={busy} onClick={() => go('POST')}>Make a channel key</Button> : sure ? <>
          <Button variant="danger" loading={busy} onClick={() => go(sure === 'new' ? 'POST' : 'DELETE')}>{sure === 'new' ? 'Yes, the old key stops working' : 'Yes, remove the key'}</Button><Button variant="ghost" onClick={() => setSure('')}>Cancel</Button></> : <>
          <Button onClick={() => setSure('new')}>Make a new key</Button><Button variant="ghost" onClick={() => setSure('off')}>Remove the key</Button></>}
      </div>
      {said && <p className="type-body-sm" role="status">{said}</p>}
    </section>);
};
export default ChannelKeyCard;
