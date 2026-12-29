// A project's data as one picture: where readings come from, what they say now, and what was made from them.
// Drag time back to see the project as it stood at any sealed batch.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Button, Input } from '../../ui';
import { museionApi, type Project } from '../../../services/museion/client';
import { FEEDS, SMOOTH, figureDigest, firstBadBatch, runRecipe, type Batch, type FeedId, type Figure } from '../../../services/museion/project';
import { Badge, Problem, Select, whenExact } from '../research/parts';
import { Chart, num } from './Chart';
import { liveExample } from '../../../services/compute/block';
import { openCompute } from './tools';

const say = (e: any) => e?.message || 'Something went wrong. Try again.';
type P = Project['project'];
type Props = { p: P; can: boolean; onProject: (r: Project) => void };

/** Every batch a figure used, in order, however many pages that takes. */
async function batchesFor(id: string, f: Figure): Promise<Batch[]> {
  let out: Batch[] = [], before = f.upTo + 1;
  while (before > f.from) {
    const { batches } = await museionApi.batches(id, f.sourceId, { before, after: f.from - 1 });
    if (!batches.length) break;
    out = [...batches, ...out]; before = batches[0].seq;
  }
  return out;
}
const FigureCard: React.FC<{ p: P; f: Figure }> = ({ p, f }) => {
  const [open, setOpen] = useState(false), [state, setState] = useState<'' | 'working' | 'same' | 'different' | 'failed'>(''), src = p.sources.find(s => s.id === f.sourceId);
  const again = async () => {
    setState('working');
    try {
      const b = await batchesFor(p.id, f), whole = b.length === f.upTo - f.from + 1 && (await firstBadBatch(b)) === -1 && b[b.length - 1].hash === f.head;
      setState(whole && (await figureDigest({ ...f, result: runRecipe(b.flatMap(x => x.readings), f.recipe) })) === f.digest ? 'same' : 'different');
    } catch { setState('failed'); }
  };
  return <div className="mu-box" data-node={`f-${f.id}`}>
    <h3 style={{ fontSize: 17 }}>{f.title}</h3>
    <p className="mu-dim" style={{ fontSize: 14 }}>Average {num(f.result.mean)} {src?.unit} from {f.result.used.toLocaleString()} readings</p>
    <div className="mu-row" style={{ marginTop: 8 }}><Button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Close' : 'Trace it'}</Button><Button variant="ghost" loading={state === 'working'} onClick={again}>Make it again</Button></div>
    <div role="status" style={{ marginTop: state && state !== 'working' ? 8 : 0 }}>{state === 'same' && <Badge tone="good">Same result, from the sealed readings</Badge>}{state === 'different' && <Badge tone="bad">The result does not match its readings</Badge>}{state === 'failed' && <Badge tone="warn">Could not load the readings</Badge>}</div>
    {open && <div style={{ marginTop: 12 }}>
      <Chart points={f.result.points} unit={src?.unit ?? ''} label={f.title} />
      <ol style={{ listStyle: 'decimal', margin: '10px 0 0', paddingLeft: 20, fontSize: 14, display: 'grid', gap: 4 }}>
        <li>{src?.name}, batches {f.from} to {f.upTo}</li><li>{f.recipe.drop === 'OUTLIERS' ? `Left out ${f.result.dropped} far-off readings` : 'Kept every reading'}</li><li>{SMOOTH[f.recipe.smooth]}</li><li>Made by {f.by}, {whenExact(f.at)}</li>
      </ol>
      {f.result.used > 2 && <p className="mu-dim" style={{ fontSize: 14, marginTop: 8 }}>Spread (SD) {num(f.result.sd)}. Trend {num(f.result.slope)} {src?.unit} an hour.</p>}
      {f.note && <p style={{ marginTop: 8 }}>{f.note}</p>}
    </div>}
  </div>;
};

export const DeviceKey: React.FC<{ sid: string; value: string; onDone: () => void }> = ({ sid, value, onDone }) => <div className="mu-box" role="status">
  <h3>Instrument key</h3><p style={{ margin: '6px 0 12px' }}>Copy this now. It is shown once, and Plajah does not keep a copy.</p>
  <code className="mu-code">{value}</code>
  <p style={{ margin: '14px 0 8px' }}>Send readings from any device that can reach the web:</p>
  <code className="mu-code">{`curl -X POST ${location.origin}/api/museion/ingest/${sid} \\
  -H "Content-Type: application/json" \\
  -H "X-Museion-Key: YOUR_KEY" \\
  -d '{"readings":[{"v":21.4}]}'`}</code>
  <div className="mu-row" style={{ marginTop: 12 }}><Button onClick={() => navigator.clipboard?.writeText(value)}>Copy the key</Button><Button variant="ghost" onClick={onDone}>I have saved it</Button></div>
</div>;

const AddSource: React.FC<Props & { onKey: (k: { sid: string; value: string }) => void; onClose: () => void }> = ({ p, onProject, onKey, onClose }) => {
  const [kind, setKind] = useState('DEVICE'), [feed, setFeed] = useState<FeedId>('USGS'), [measure, setMeasure] = useState('00065'), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const r: Project & { sourceId: string; key?: string } = await museionApi.addSource(p.id, { ...f, kind, ...(kind === 'FEED' ? { feed, measure } : {}) });
      if (r.key) onKey({ sid: r.sourceId, value: r.key });
      onProject(r); onClose();
    } catch (x) { setErr(say(x)); }
    setBusy(false);
  };
  return <form className="mu-box mu-form" onSubmit={save}>
    <Select label="Where do the readings come from?" value={kind} onChange={setKind} options={{ DEVICE: 'An instrument or logger', FEED: 'A public feed', HAND: 'I will type them in' }} />
    {kind === 'FEED' && <><Select label="Feed" value={feed} onChange={v => { setFeed(v as FeedId); setMeasure(Object.keys(FEEDS[v as FeedId].measures)[0]); }} options={{ USGS: FEEDS.USGS.name, NOAA: FEEDS.NOAA.name }} /><Select label="Measure" value={measure} onChange={setMeasure} options={FEEDS[feed].measures} /><Input name="site" label="Station" hint={FEEDS[feed].site} inputMode="numeric" required /></>}
    <Input name="name" label="Name" placeholder={kind === 'FEED' ? 'Potomac at Little Falls' : 'Strain gauge 3'} required maxLength={120} />
    {kind !== 'FEED' && <Input name="unit" label="Unit" placeholder="°C" maxLength={30} />}
    <Problem>{err}</Problem>
    <div className="mu-row"><Button type="submit" variant="primary" loading={busy}>Connect</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
  </form>;
};
const MakeFigure: React.FC<Props & { sourceId: string }> = ({ p, onProject, sourceId }) => {
  const [open, setOpen] = useState(false), [drop, setDrop] = useState('NONE'), [smooth, setSmooth] = useState('1'), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!open) return <Button icon={<Plus />} onClick={() => setOpen(true)}>Make a figure</Button>;
  return <form className="mu-box mu-form" onSubmit={async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try { onProject(await museionApi.act(p.id, 'figures', { ...f, sourceId, drop, smooth })); setOpen(false); } catch (x) { setErr(say(x)); }
    setBusy(false);
  }}>
    <Input name="title" label="What does it show?" required maxLength={200} />
    <Select label="Far-off readings" value={drop} onChange={setDrop} options={{ NONE: 'Keep every reading', OUTLIERS: 'Leave out far-off readings' }} />
    <Select label="Averaging" value={smooth} onChange={setSmooth} options={SMOOTH} />
    <p className="mu-dim" style={{ fontSize: 14 }}>These choices are saved with the figure, so anyone can see them.</p>
    <Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={busy}>Make it</Button><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
  </form>;
};

export const LiveCanvas: React.FC<Props> = ({ p, can, onProject }) => {
  const [sel, setSel] = useState(p.sources[0]?.id ?? ''), src = p.sources.find(s => s.id === sel) ?? p.sources[0];
  const [batches, setBatches] = useState<Batch[]>([]), [bad, setBad] = useState(-1), [back, setBack] = useState<number | null>(null), [err, setErr] = useState(''), [stale, setStale] = useState(false);
  const [adding, setAdding] = useState(false), [key, setKey] = useState<{ sid: string; value: string } | null>(null), [busy, setBusy] = useState(false), [typed, setTyped] = useState('');
  const [live, setLive] = useState(src), box = useRef<HTMLDivElement>(null), [wires, setWires] = useState(''), sid = src?.id;

  useEffect(() => { if (!src && p.sources[0]) setSel(p.sources[0].id); }, [p.sources, src]);
  useEffect(() => {
    if (!sid) return;
    let on = true, seen: Batch[] = [];
    setBatches([]); setBack(null); setBad(-1); setErr(''); setLive(src);
    const look = async () => {
      if (document.hidden && seen.length) return;
      try {
        const r = await museionApi.batches(p.id, sid, { after: seen[seen.length - 1]?.seq });
        if (!on) return;
        setLive(r.source); setStale(false);
        if (r.batches.length) {
          // More than a page arrived since the last look: start again from the newest page rather than leave a hole.
          seen = seen.length && r.batches[0].seq === seen[seen.length - 1].seq + 1 ? [...seen, ...r.batches].slice(-300) : r.batches;
          setBatches(seen);
          const b = await firstBadBatch(seen); if (on) setBad(b);
        }
      } catch (e) { if (on) { if (seen.length) setStale(true); else setErr(say(e)); } }
    };
    void look(); const t = setInterval(look, 6000);
    return () => { on = false; clearInterval(t); };
  }, [sid, p.id, src?.batches]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = back ?? batches.length, seenNow = batches.slice(0, n), at = back === null || !seenNow.length ? Infinity : seenNow[seenNow.length - 1].receivedAt;
  const points = useMemo(() => seenNow.flatMap(b => b.readings), [batches, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const figures = p.figures.filter(f => f.at <= at), plan = [...p.plans].reverse().find(x => x.at <= at);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const draw = () => {
      const o = el.getBoundingClientRect(), side = (id: string, right: boolean) => { const r = el.querySelector(`[data-node="${id}"]`)?.getBoundingClientRect(); return r && [(right ? r.right : r.left) - o.left, r.top - o.top + Math.min(r.height / 2, 60)]; };
      const wire = (a: string, b: string) => { const s = side(a, true), e = side(b, false); return s && e ? `M${s[0]} ${s[1]}C${s[0] + 28} ${s[1]} ${e[0] - 28} ${e[1]} ${e[0]} ${e[1]}` : ''; };
      setWires(wire(`s-${sid}`, 'chart') + figures.filter(f => f.sourceId === sid).map(f => wire('chart', `f-${f.id}`)).join(''));
    };
    draw(); const ro = new ResizeObserver(draw); ro.observe(el); el.querySelectorAll('[data-node]').forEach(x => ro.observe(x));
    return () => ro.disconnect();
  }, [sid, figures.length, p.sources.length, adding, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (f: () => Promise<Project>) => { setBusy(true); setErr(''); try { onProject(await f()); } catch (e) { setErr(say(e)); } setBusy(false); };
  const type = (e: React.FormEvent) => { e.preventDefault(); const v = Number(typed.replace(',', '.')); if (!typed.trim() || !Number.isFinite(v)) return setErr('Type a number.'); void act(async () => { const r = await museionApi.onSource(p.id, sid!, 'readings', { readings: [{ v }] }); setTyped(''); return r; }); };

  return <>
    {key && <div style={{ marginBottom: 20 }}><DeviceKey sid={key.sid} value={key.value} onDone={() => setKey(null)} /></div>}
    <div className="mu-canvas" ref={box}>
      <svg aria-hidden><path d={wires} fill="none" stroke="var(--pj-cyan)" strokeOpacity={0.55} strokeWidth={2} /></svg>
      <div>
        <h3>Sources</h3>
        {p.sources.map(s => <button key={s.id} className="mu-box" data-node={`s-${s.id}`} aria-pressed={s.id === sid} onClick={() => setSel(s.id)}><b>{s.name}</b><p className="mu-dim" style={{ fontSize: 14 }}>{s.stopped ? 'Stopped' : s.last === undefined ? 'Waiting for the first reading' : `${num((s.id === sid && live?.last) || s.last)} ${s.unit}`}</p></button>)}
        {!p.sources.length && <p className="mu-dim">{can ? 'Connect an instrument, a public feed, or type readings in.' : 'No data has been connected.'}</p>}
        {can && !adding && <Button icon={<Plus />} onClick={() => setAdding(true)}>Add a source</Button>}
        {adding && <AddSource p={p} can onProject={onProject} onKey={setKey} onClose={() => setAdding(false)} />}
      </div>
      <div>
        <h3>{back === null ? 'Now' : 'As it was'}</h3>
        {src && <div className="mu-box" data-node="chart">
          <Chart points={points} unit={src.unit} label={src.name} />
          {batches.length > 1 && <label style={{ display: 'block', marginTop: 14 }}><span className="mu-row" style={{ justifyContent: 'space-between' }}><span>{back === null ? 'Go back in time' : whenExact(at)}</span>{back !== null && <Button onClick={() => setBack(null)}>Back to now</Button>}</span>
            <input type="range" min={1} max={batches.length} value={n} onChange={e => { const v = Number(e.target.value); setBack(v === batches.length ? null : v); }} aria-valuetext={back === null ? 'Now' : whenExact(at)} style={{ width: '100%', minHeight: 44, accentColor: 'var(--pj-cyan)' }} /></label>}
          <div className="mu-row" style={{ marginTop: 10 }}>
            {batches.length > 0 && (bad < 0 ? <Badge tone="good">Readings unchanged since they arrived</Badge> : <Badge tone="bad">Batch {batches[bad].seq} was changed after it arrived</Badge>)}
            {!!live?.late && src.kind !== 'FEED' && <Badge tone="warn">{live.late.toLocaleString()} arrived over an hour late</Badge>}{stale && <Badge tone="warn">Connection lost, trying again</Badge>}
          </div>
          {can && back === null && <div className="mu-row" style={{ marginTop: 12 }}>
            {src.kind === 'FEED' && <Button icon={<RefreshCw />} loading={busy} onClick={() => act(() => museionApi.onSource(p.id, src.id, 'pull'))}>Get new readings</Button>}
            {src.kind === 'HAND' && <form onSubmit={type} className="mu-row" style={{ alignItems: 'flex-end' }}><Input label="New reading" value={typed} onChange={e => setTyped(e.target.value)} inputMode="decimal" style={{ width: 140 }} /><Button type="submit" loading={busy}>Add</Button></form>}
            {p.role === 'LEAD' && src.kind === 'DEVICE' && <Button variant="ghost" onClick={() => act(async () => { const r = await museionApi.onSource(p.id, src.id, 'key'); if (r.key) setKey({ sid: src.id, value: r.key }); return r; })}>Replace the key</Button>}
            {p.role === 'LEAD' && <Button variant="ghost" onClick={() => act(() => museionApi.onSource(p.id, src.id, 'stop'))}>{src.stopped ? 'Start again' : 'Stop this source'}</Button>}
          </div>}
          {can && back === null && !!live?.batches && <Button style={{ marginTop: 12 }} onClick={() => void openCompute(p.members.find(m => m.me)?.uid ?? '', `${src.name}: Compute`, liveExample(src.name, src.unit), { id: p.id, title: p.title }).catch(e => setErr(say(e)))}>Work with these readings in Compute</Button>}
          <Problem>{err}</Problem>
        </div>}
      </div>
      <div>
        <h3>Made from it</h3>
        {figures.map(f => <FigureCard key={f.id} p={p} f={f} />)}
        {!figures.length && <p className="mu-dim">{back === null ? 'No figures yet.' : 'No figures had been made.'}</p>}
        {can && back === null && !!live?.batches && <MakeFigure p={p} can onProject={onProject} sourceId={src!.id} />}
        <div className="mu-box"><b>Plan</b><p className="mu-dim" style={{ fontSize: 14 }}>{plan ? `Version ${plan.v}, ${plan.beforeData ? 'fixed before any data' : 'fixed after data had arrived'}` : 'No plan had been fixed'}</p></div>
      </div>
    </div>
  </>;
};
