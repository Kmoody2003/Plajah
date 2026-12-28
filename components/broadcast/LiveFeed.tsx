import React, { useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton, Input } from '../ui';
import { addressTrouble, placeText, readChannelKey, type Desk, type Feed, type FeedChange, type Place } from '../../services/playout/controlRoom';

/** Where to send, for the places people ask for most. Only the key differs from one channel to the next. */
const KNOWN: Array<{ id: string; name: string; url?: string; ask: string; hint: string }> = [
  { id: 'plajah', name: 'Plajah TV', ask: 'Channel key', hint: 'On Plajah: Channel settings, Sources, Live feed.' },
  { id: 'youtube', name: 'YouTube', url: 'rtmps://a.rtmps.youtube.com/live2', ask: 'Stream key', hint: 'In YouTube Studio: Go live, Stream.' },
  { id: 'twitch', name: 'Twitch', url: 'rtmp://live.twitch.tv/app', ask: 'Stream key', hint: 'In the Twitch dashboard: Settings, Stream.' },
  { id: 'facebook', name: 'Facebook', url: 'rtmps://live-api-s.facebook.com:443/rtmp', ask: 'Stream key', hint: 'In Live Producer: Streaming software.' },
  { id: 'other', name: 'Somewhere else', ask: 'Stream key', hint: 'Leave this empty if the address already has it.' },
];

/**
 * LiveFeed — the channel as one live feed, and everywhere it goes. Each place connects, fails and comes back on its own:
 * nothing that happens to one of them reaches the others or what is on air.
 */
const LiveFeed: React.FC<{ desk: Desk; feed: Feed; now: number; who?: string; onDone: () => void }> = ({ desk, feed, now, who, onDone }) => {
  const [form, setForm] = useState<{ id?: string; known: string; name: string; url: string; key: string; had: boolean } | null>(null);
  const [sure, setSure] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [sets, setSets] = useState(false); const box = useRef<HTMLFormElement>(null);
  useEffect(() => { if (sure) { const t = setTimeout(() => setSure(''), 5000); return () => clearTimeout(t); } }, [sure]);
  useEffect(() => { box.current?.querySelector('input')?.focus(); }, [form?.known, form?.id]);
  const send = async (c: FeedChange) => { if (busy) return false; setBusy(true); setError(''); try { await desk.feed({ ...c, by: who }); onDone(); return true; } catch (e: any) { setError(e?.message || 'The playout server did not answer. Nothing was changed.'); return false; } finally { setBusy(false); } };
  const live = feed.to.filter((t) => t.on && feed.on), good = live.filter((t) => t.state === 'on' && t.seen !== false).length; const up = feed.encoders.filter(Boolean).length;
  const known = KNOWN.find((k) => k.id === form?.known); const open = (id: string) => { const k = KNOWN.find((x) => x.id === id)!; setError(''); setForm({ known: id, name: id === 'other' ? '' : k.name, url: k.url ?? '', key: '', had: false }); };
  const edit = (t: Place) => { setError(''); setForm({ id: t.id, known: t.kind === 'plajah' ? 'plajah' : KNOWN.find((k) => k.url === t.url)?.id ?? 'other', name: t.name, url: t.url, key: '', had: t.key }); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!form) return; const key = form.key.trim(); const place: NonNullable<FeedChange['place']> = { id: form.id, name: form.name.trim(), kind: 'address', ...(key ? { key } : {}) };
    if (form.known === 'plajah') { if (key) { const k = readChannelKey(key); if (!k) return setError('That is not a channel key. Copy all of it from Channel settings on Plajah.'); Object.assign(place, { url: k.url, key: k.key }); } else if (!form.had) return setError('Put in the channel key.'); place.kind = 'plajah'; }
    else { const no = addressTrouble(form.url); if (no) return setError(no); if (!key && !form.had && known?.url) return setError('Put in the stream key.'); place.url = form.url.trim(); }
    if (!place.name) return setError('Give it a name.'); if (!form.id) { delete place.id; place.on = true; } if (await send({ place, ...(form.id || feed.on ? {} : { on: true }) })) setForm(null);
  };
  const title = !feed.on ? 'Off' : !live.length ? 'Goes nowhere yet' : feed.blank || !up ? 'Shows plain blue' : good === live.length ? `On air ${live.length === 1 ? 'in one place' : `in ${live.length} places`}` : `On air in ${good} of ${live.length} places`;
  return (
    <div className="cr-panel cr-stock cr-feed">
      <div className="cr-head"><h2>Live feed</h2><span className="cr-health" style={{ cursor: 'default' }}><i className="cr-dot" data-t={!feed.on || !live.length ? 'off' : feed.blank || !up ? 'now' : good === live.length ? undefined : 'act'} />{title}</span></div>
      <ul className="cr-places">{feed.to.map((t) => { const x = placeText(t, feed.on, now); return (
        <li key={t.id}><i className="cr-dot" data-t={x.tone === 'good' ? undefined : x.tone} />
          <div><strong>{t.name}</strong><span className={x.tone === 'act' ? 'cr-warn' : 'cr-soft cr-num'}>{x.text}{x.tone === 'good' && t.kbps ? `, ${(t.kbps / 1000).toFixed(1)} Mbit/s` : ''}</span></div>
          <div className="cr-tools">
            {sure === t.id ? <><Button size="sm" variant="danger" disabled={busy} onClick={() => send({ remove: t.id }).then(() => setSure(''))}>Remove</Button><Button size="sm" variant="ghost" onClick={() => setSure('')}>Keep</Button></>
              : <><Button size="sm" variant={t.on ? 'secondary' : 'ghost'} aria-pressed={t.on} aria-label={`${t.name}: ${t.on ? 'on' : 'off'}`} disabled={busy} onClick={() => send({ place: { id: t.id, on: !t.on } })}>{t.on ? 'On' : 'Off'}</Button>
                <IconButton size="sm" variant="ghost" aria-label={`Change ${t.name}`} title="Change" onClick={() => edit(t)}><Pencil /></IconButton><IconButton size="sm" variant="ghost" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => setSure(t.id)}><Trash2 /></IconButton></>}
          </div></li>); })}</ul>
      {!feed.to.length && !form && <p className="cr-soft">Send this channel to Plajah TV, YouTube, a cable company or anywhere else that takes a live feed. All at once if you like.</p>}
      {form ? <form ref={box} className="cr-form" onSubmit={save}>
        {!form.id && <div className="cr-chips">{KNOWN.map((k) => <button type="button" key={k.id} className={`pj-chip${form.known === k.id ? ' pj-chip--selected' : ''}`} aria-pressed={form.known === k.id} onClick={() => open(k.id)}>{k.name}</button>)}</div>}
        {form.known === 'other' && <><Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="The cable company" /><Input label="Address" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="srt://203.0.113.7:9000" spellCheck={false} autoComplete="off" /></>}
        <Input key={form.known} label={known?.ask} type="password" autoComplete="new-password" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder={form.had ? 'Saved. Type a new one to replace it.' : ''} hint={known?.hint} />
        <div className="cr-ends"><Button type="submit" variant="primary" loading={busy}>{form.id ? 'Save' : 'Start sending'}</Button><Button type="button" variant="ghost" onClick={() => { setForm(null); setError(''); }}>Cancel</Button></div>
      </form> : <div className="cr-ends">
        <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => open('plajah')}>Add a place</Button>
        {!!feed.to.length && <Button size="sm" variant="ghost" aria-expanded={sets} onClick={() => setSets(!sets)}>Picture</Button>}
        {!!feed.to.length && (sure === 'all' ? <Button size="sm" variant="danger" disabled={busy} onClick={() => send({ on: false }).then(() => setSure(''))}>Yes, stop everywhere</Button> : <Button size="sm" variant={feed.on ? 'ghost' : 'primary'} disabled={busy} onClick={() => (feed.on ? setSure('all') : send({ on: true }))}>{feed.on ? 'Stop the feed' : 'Start the feed'}</Button>)}
      </div>}
      {sets && !form && <div className="cr-form"><div className="cr-chips">{([[720, 30, 3000], [720, 60, 4500], [1080, 30, 5000], [1080, 60, 8000]] as const).map(([h, f, k]) => { const on = feed.height === h && feed.fps === f; return <button key={`${h}${f}`} className={`pj-chip${on ? ' pj-chip--selected' : ''}`} aria-pressed={on} disabled={busy} onClick={() => !on && send({ height: h, fps: f, kbps: k })}>{h}p, {f} a second</button>; })}</div>
        <p className="cr-soft">{(feed.kbps / 1000).toFixed(1)} Mbit/s to each place. Changing this interrupts the feed for a few seconds.</p></div>}
      {error && <p className="cr-warn" role="alert">{error}</p>}
    </div>);
};
export default LiveFeed;
