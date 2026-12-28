import React, { useState } from 'react';
import { Button, Input } from '../ui';
import { ladder, pairingCode, platformChecks, type Desk, type Feed, type FeedChange } from '../../services/playout/controlRoom';
import { Chip, Sheet } from './Sheet';

const LEVELS: Array<[number | null, string]> = [[-24, 'United States, -24'], [-23, 'Europe, -23'], [-16, 'Phones and web, -16'], [null, 'As it comes']];

/**
 * Delivery: the channel for TV platforms (Samsung, Fire TV and the like fetch it in short pieces), and a second computer
 * that takes over when this one cannot go on.
 */
const Delivery: React.FC<{ desk: Desk; feed: Feed; who?: string; onDone: () => void }> = ({ desk, feed, who, onDone }) => {
  const [open, setOpen] = useState<'tv' | 'pair' | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [sure, setSure] = useState(false);
  const [tv, setTv] = useState({ to: '', public: '', key: '' }); const [two, setTwo] = useState({ spare: false, with: '', key: '' }); const [code, setCode] = useState('');
  const send = async (c: FeedChange) => { if (busy) return false; setBusy(true); setError(''); try { await desk.feed({ ...c, by: who }); onDone(); return true; } catch (e: any) { setError(e?.message || 'The playout server did not answer. Nothing was changed.'); return false; } finally { setBusy(false); } };
  const p = feed.pack, d = feed.pair, n = d?.on && feed.on ? d.now : null; const checks = platformChecks(feed); const wrong = checks.filter((c) => c.tone === 'act').length; const held = !!p?.now?.held;
  const start = (): FeedChange => ({ ...(feed.on ? {} : { on: true }), ...(feed.sizes?.length ? {} : { sizes: ladder(feed.height) }), ...(feed.loud == null ? { loud: -24 } : {}) });
  const show = (x: 'tv' | 'pair') => { setError(''); setSure(false); setCode(''); setTv({ to: p?.to ?? '', public: p?.public ?? '', key: '' }); setTwo({ spare: d?.spare ?? false, with: d?.with ?? '', key: '' }); setOpen(x); };
  const saveTv = async () => { const key = tv.key.trim(); if (await send({ ...(p?.on ? {} : start()), pack: { on: true, to: tv.to.trim(), public: tv.public.trim(), ...(key ? { key } : {}) } })) setOpen(null); };
  const savePair = async () => { const key = two.spare ? two.key.trim() : code; if (await send({ pair: { on: true, spare: two.spare, with: two.spare ? two.with.trim() : '', ...(key ? { key } : {}) } })) setOpen(null); };
  const pairText = !d?.on ? 'Only this computer has the channel.' : !feed.on ? 'Waits for the live feed to start.' : !n ? 'Getting in touch with the other one' : d.spare ? (n.on ? 'This is the spare one, and it is on air' : n.other ? 'This is the spare one. It follows along and waits.' : 'The main computer does not answer') : n.on ? (n.other ? 'This one is on air. The spare one follows along.' : 'This one is on air. The spare one does not answer.') : 'The spare one is on air';
  return (<>
    <div className="cr-panel cr-stock cr-feed">
      <div className="cr-head"><h2>TV platforms</h2><span className="cr-health" style={{ cursor: 'default' }}><i className="cr-dot" data-t={!p?.on || !feed.on || held ? 'off' : wrong ? 'act' : undefined} />{!p?.on ? 'Off' : !feed.on ? 'The live feed is off' : held ? 'Waiting' : wrong ? `${wrong} to look at` : 'Ready for them'}</span></div>
      {!checks.length ? <p className="cr-soft">Samsung TV Plus, Fire TV and others fetch a channel in short pieces, with ad breaks marked, one loudness, captions and a guide. All of it is made here.</p>
        : <ul className="cr-places">{checks.map((c) => <li key={c.id}><i className="cr-dot" data-t={c.tone === 'good' ? undefined : c.tone} /><div><strong>{c.name}</strong><span className={c.tone === 'act' ? 'cr-warn' : 'cr-soft cr-num'}>{c.text}</span></div></li>)}</ul>}
      <div className="cr-ends"><Button size="sm" variant="secondary" onClick={() => show('tv')}>{p?.on ? 'Settings' : 'Set it up'}</Button></div>
    </div>
    <div className="cr-panel cr-stock cr-feed">
      <div className="cr-head"><h2>Second computer</h2><span className="cr-health" style={{ cursor: 'default' }}><i className="cr-dot" data-t={!d?.on || !feed.on ? 'off' : !n || !n.other || n.on === d.spare ? 'act' : undefined} />{!d?.on ? 'None' : !n ? 'Waiting' : n.on ? 'On air here' : 'On air there'}</span></div>
      <p className="cr-soft">{pairText}</p>
      <div className="cr-ends">{d?.on && d.spare && n?.on && n.other && <Button size="sm" variant="primary" disabled={busy} onClick={() => send({ hand: true })}>Hand the channel back</Button>}<Button size="sm" variant="secondary" onClick={() => show('pair')}>{d?.on ? 'Settings' : 'Add one'}</Button></div>
      {error && !open && <p className="cr-warn" role="alert">{error}</p>}
    </div>
    {open === 'tv' && <Sheet title="TV platforms" sub="What they fetch, and where from." onClose={() => setOpen(null)} foot={<><Button variant="primary" loading={busy} onClick={saveTv}>{p?.on ? 'Save' : 'Start'}</Button>{p?.on && <Button variant="ghost" disabled={busy} onClick={() => send({ pack: { on: false } }).then((ok) => ok && setOpen(null))}>Stop for platforms</Button>}</>}>
      <div className="cr-form">
        <Input label="Where the pieces go" value={tv.to} onChange={(e) => setTv({ ...tv, to: e.target.value })} placeholder="https://… or a folder" hint="An address that takes files, or a folder your web server shows. Empty: they stay on this computer." spellCheck={false} autoComplete="off" />
        {/^https?:/i.test(tv.to.trim()) && <Input label="Key for that address" type="password" autoComplete="new-password" value={tv.key} onChange={(e) => setTv({ ...tv, key: e.target.value })} placeholder={p?.key && tv.to.trim() === p.to ? 'Saved. Type a new one to replace it.' : ''} />}
        <Input label="Where platforms fetch it" value={tv.public} onChange={(e) => setTv({ ...tv, public: e.target.value })} placeholder="https://…/channel.m3u8" hint="This is the address you give them. The guide is beside it, as guide.xml." spellCheck={false} autoComplete="off" />
        <div><h3>Loudness</h3><div className="cr-chips" style={{ marginTop: 8 }}>{LEVELS.map(([v, t]) => <Chip key={t} on={(feed.loud ?? null) === v} onClick={() => send({ loud: v })}>{t}</Chip>)}</div><p className="cr-soft" style={{ marginTop: 8 }}>Every film and advert is measured once and played equally loud.</p></div>
        <div><h3>Captions</h3><div className="cr-chips" style={{ marginTop: 8 }}><Chip on={feed.captions !== false} onClick={() => send({ captions: true })}>On</Chip><Chip on={feed.captions === false} onClick={() => send({ captions: false })}>Off</Chip></div></div>
        <div><h3>Picture sizes</h3><p className="cr-soft cr-num" style={{ marginTop: 6 }}>{[[feed.height, feed.kbps] as [number, number], ...(feed.sizes?.length ? feed.sizes : ladder(feed.height)).filter((x) => x[0] < feed.height)].map((x) => `${x[0]}p at ${(x[1] / 1000).toFixed(1)}`).join(', ')} Mbit/s</p></div>
        <p className="cr-soft">Samsung and Amazon each have to accept a channel before it appears, and give you their own list of demands. Changing loudness or captions interrupts the feed for a few seconds.</p>
        {error && <p className="cr-warn" role="alert">{error}</p>}
      </div></Sheet>}
    {open === 'pair' && <Sheet title="Second computer" sub="It has the same films, follows along, and takes over by itself." onClose={() => setOpen(null)} foot={<><Button variant="primary" loading={busy} disabled={two.spare ? !two.with.trim() || !(two.key.trim() || d?.key) : !(code || d?.key)} onClick={savePair}>Save</Button>{d?.on && (sure ? <Button variant="danger" disabled={busy} onClick={() => send({ pair: null }).then((ok) => ok && setOpen(null))}>Yes, take them apart</Button> : <Button variant="ghost" onClick={() => setSure(true)}>Take them apart</Button>)}</>}>
      <div className="cr-form">
        <div><h3>This computer is</h3><div className="cr-chips" style={{ marginTop: 8 }}><Chip on={!two.spare} onClick={() => setTwo({ ...two, spare: false })}>The main one</Chip><Chip on={two.spare} onClick={() => setTwo({ ...two, spare: true })}>The spare one</Chip></div></div>
        {!two.spare ? <><p className="cr-soft">On the spare computer, choose "The spare one" and put in this name and code. The code is shown only now.</p>
          <div><strong>Name</strong><p className="cr-num">{feed.computer || 'This computer'}</p></div>
          <div><strong>Code</strong>{code ? <p className="cr-num" style={{ userSelect: 'all', overflowWrap: 'anywhere' }}>{code}</p> : <p className="cr-soft">{d?.key ? 'Saved.' : 'None yet.'}</p>}<div className="cr-ends"><Button size="sm" variant="secondary" onClick={() => setCode(pairingCode())}>{d?.key || code ? 'Make a new code' : 'Make a code'}</Button></div></div>
          <p className="cr-soft">Windows may ask whether other computers may reach this one. Allow it on private networks only.</p></>
          : <><Input label="Name of the main computer" value={two.with} onChange={(e) => setTwo({ ...two, with: e.target.value })} spellCheck={false} autoComplete="off" /><Input label="Code" value={two.key} onChange={(e) => setTwo({ ...two, key: e.target.value })} placeholder={d?.key ? 'Saved. Type a new one to replace it.' : ''} spellCheck={false} autoComplete="off" /><p className="cr-soft">Give both the same places to send to. The spare one sends nothing until it is needed.</p></>}
        {error && <p className="cr-warn" role="alert">{error}</p>}
      </div></Sheet>}
  </>);
};
export default Delivery;
