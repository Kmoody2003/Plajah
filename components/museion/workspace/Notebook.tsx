// The lab notebook: pages written in Tutto and signed here, protocols the team follows, and samples with codes that scan.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import type { Project } from '../../../services/museion/client';
import { DOCS, inBox, whereIs, type Protocol, type Sample, type SharedDoc } from '../../../services/museion/lab';
import { Boxes } from './Boxes';
import { code128Svg } from '../../../services/code128';
import { Badge, Problem, Select, when, whenExact } from '../research/parts';
import { openDoc, readPage, shareDoc, startDoc, writtenFor } from './tools';

type P = Project['project']; type Act = (what: string, b: object) => Promise<P>;
const run = (setErr: (s: string) => void, setBusy: (s: string) => void) => async (what: string, f: () => Promise<unknown>) => { setErr(''); setBusy(what); try { await f(); } catch (e: any) { setErr(e?.message || 'That did not work. Try again.'); } setBusy(''); };

const Page: React.FC<{ d: SharedDoc; p: P; can: boolean; act: Act }> = ({ d, p, can, act }) => {
  const [state, setState] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(''), go = run(setErr, setBusy), signs = (p.signs ?? []).filter(s => s.doc === d.id), author = signs.filter(s => s.as === 'AUTHOR').at(-1), last = author && signs.filter(s => s.sha256 === author.sha256), me = p.members.find(m => m.me), iSigned = author?.who === me?.who, witnessed = last?.some(s => s.as === 'WITNESS');
  const sign = (as: 'AUTHOR' | 'WITNESS') => go(as, async () => { await act('sign', { doc: d.id, as, ...(await readPage(d.id)) }); setState(''); });
  const check = () => go('check', async () => { setState((await readPage(d.id)).sha256 === author!.sha256 ? 'same' : 'changed'); });
  return <div className="mu-line"><div><b>{d.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>{d.by}, {when(d.at)}</p>{last?.map((s, i) => <p key={i} className="mu-dim" style={{ fontSize: 14 }}>{s.as === 'AUTHOR' ? 'Signed' : 'Witnessed'} by {s.by}, {whenExact(s.at)}</p>)}<div role="status">{state === 'same' && <Badge tone="good">Same words as when it was signed</Badge>}{state === 'changed' && <Badge tone="warn">Changed since it was signed</Badge>}</div><Problem>{err}</Problem></div>
    <div className="mu-row"><Button variant="ghost" onClick={() => openDoc(d.id)}>Open</Button>{author && <Button variant="ghost" loading={busy === 'check'} onClick={check}>Check</Button>}
      {can && (!author || iSigned) && <Button loading={busy === 'AUTHOR'} onClick={() => sign('AUTHOR')}>{author ? 'Sign again' : 'Sign'}</Button>}{can && author && !iSigned && !witnessed && <Button loading={busy === 'WITNESS'} onClick={() => sign('WITNESS')}>Read it and witness</Button>}</div></div>;
};
const Pages: React.FC<{ p: P; uid: string; can: boolean; act: Act }> = ({ p, uid, can, act }) => {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(''), [mine, setMine] = useState<Awaited<ReturnType<typeof writtenFor>>>([]), go = run(setErr, setBusy), pages = (p.docs ?? []).filter(d => d.kind === 'PAGE');
  useEffect(() => { let on = true; if (can) writtenFor(p.id).then(d => on && setMine(d.filter(x => x.kind === 'PAGE')), () => {}); return () => { on = false; }; }, [p.id, can]);
  const make = () => go('new', async () => { const title = `${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`, id = await startDoc(p, uid, 'PAGE', title); await shareDoc(p, act, { id, title, kind: 'PAGE' }); openDoc(id); }), loose = mine.filter(m => !pages.some(d => d.id === m.id));
  return <section><div className="mu-row" style={{ justifyContent: 'space-between' }}><h2>Pages</h2>{can && <Button variant="primary" loading={busy === 'new'} onClick={make}>Today’s page</Button>}</div>
    <p className="mu-dim" style={{ margin: '8px 0 14px', maxWidth: '66ch' }}>Write in Tutto, alone or together. Sign a page when it is done, and ask a teammate to witness it. The words are sealed as they read at that moment, with the date.</p><Problem>{err}</Problem>
    {[...pages].reverse().map(d => <Page key={d.id} d={d} p={p} can={can} act={act} />)}
    {loose.map(d => <div className="mu-line" key={d.id}><div><b>{d.title}</b><p className="mu-dim">Only you can see this one.</p></div><div className="mu-row"><Button variant="ghost" onClick={() => openDoc(d.id)}>Open</Button><Button loading={busy === d.id} onClick={() => go(d.id, () => shareDoc(p, act, d))}>Share with the team</Button></div></div>)}
    {!pages.length && !loose.length && <p className="mu-dim">No pages yet.</p>}</section>;
};

const Follow: React.FC<{ x: Protocol; act: Act; onDone: () => void }> = ({ x, act, onDone }) => {
  const v = x.versions.at(-1)!, [done, setDone] = useState<number[]>([]), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <div className="mu-form" style={{ marginTop: 12 }}><ol className="mu-list">{v.steps.map((s, i) => <li key={i}><label className="mu-tick"><input type="checkbox" checked={done.includes(i)} onChange={() => setDone(done.includes(i) ? done.filter(n => n !== i) : [...done, i])} /><span>{i + 1}. {s}</span></label></li>)}</ol>
    <Textarea label="Anything different this time? (optional)" rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={2000} /><Problem>{err}</Problem>
    <div className="mu-row"><Button variant="primary" loading={busy} disabled={!done.length} onClick={async () => { setBusy(true); try { await act('protocols', { run: x.id, done, note }); onDone(); } catch (e: any) { setErr(e.message); setBusy(false); } }}>Add to the lab log</Button><Button variant="ghost" onClick={onDone}>Cancel</Button></div></div>;
};
const Protocols: React.FC<{ p: P; can: boolean; act: Act }> = ({ p, can, act }) => {
  const [open, setOpen] = useState(''), [edit, setEdit] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(''), go = run(setErr, setBusy), all = p.protocols ?? [], x = all.find(y => y.id === edit);
  const form = <form key={edit} className="mu-box mu-form" onSubmit={e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void go('save', async () => { await act('protocols', x ? { ...f, id: x.id } : f); setEdit(''); }); }}>
    {!x && <Input name="title" label="Name" placeholder="Gluing a strain gauge" required maxLength={160} />}<Textarea name="steps" label="Steps" hint="One on each line" rows={7} required defaultValue={x?.versions.at(-1)!.steps.join('\n')} />{x && <Input name="why" label="What changed, and why?" required />}
    <Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={busy === 'save'}>{x ? 'Save as a new version' : 'Save'}</Button><Button variant="ghost" onClick={() => setEdit('')}>Cancel</Button></div></form>;
  return <section style={{ marginTop: 44 }}><div className="mu-row" style={{ justifyContent: 'space-between' }}><h2>Protocols</h2>{can && !edit && <Button onClick={() => setEdit('new')}>Write a protocol</Button>}</div>
    <p className="mu-dim" style={{ margin: '8px 0 14px', maxWidth: '66ch' }}>Tick the steps as you go, and what you did and skipped goes in the lab log. Every version is kept.</p>{edit === 'new' && form}
    {all.map(y => edit === y.id ? <div key={y.id}>{form}</div> : <div key={y.id} className="mu-line" style={{ display: 'block' }}><div className="mu-row"><div style={{ flex: '1 1 220px' }}><b>{y.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>Version {y.versions.at(-1)!.v}, {y.versions.at(-1)!.steps.length} steps, {y.versions.at(-1)!.by}, {when(y.versions.at(-1)!.at)}</p></div>{open !== y.id && <Button variant="ghost" onClick={() => setOpen(y.id)}>{can ? 'Follow it' : 'See it'}</Button>}{can && <Button variant="ghost" onClick={() => setEdit(y.id)}>Change</Button>}</div>
      {open === y.id && (can ? <Follow x={y} act={act} onDone={() => setOpen('')} /> : <ol style={{ listStyle: 'decimal', paddingLeft: 24 }}>{y.versions.at(-1)!.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>)}</div>)}
    {!all.length && !edit && <p className="mu-dim">No protocols yet.</p>}</section>;
};

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
/** A sheet of labels in a plain print window: 3 across, for ordinary label paper. */
function printLabels(list: Sample[]) {
  const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.append(f); const d = f.contentDocument!;
  d.open(); d.write(`<!doctype html><title>Labels</title><style>@page{margin:10mm}body{margin:0;font:10pt system-ui,sans-serif;color:#000;display:grid;grid-template-columns:repeat(3,1fr);gap:4mm}div{break-inside:avoid;border:1px solid #bbb;padding:3mm;text-align:center;overflow:hidden}svg{width:100%;height:12mm}b{display:block}</style>${list.map(s => `<div>${code128Svg(s.code, { height: 44, moduleW: 2 })}<b>${esc(s.code)}</b>${esc(s.name)}</div>`).join('')}`); d.close();
  f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(() => f.remove(), 60_000);
}
const Samples: React.FC<{ p: P; can: boolean; act: Act; onShow: (s: Sample) => void }> = ({ p, can, act, onShow }) => {
  const boxes = p.boxes ?? [], [box, setBox] = useState(''), [find, setFind] = useState(''), [adding, setAdding] = useState(''), [open, setOpen] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(''), go = run(setErr, setBusy), all = p.samples ?? [], q = find.trim().toLowerCase(), hits = useMemo(() => [...all].reverse().filter(s => !q || [s.code, s.name, s.kind, whereIs(s, p.boxes), s.from].some(v => v?.toLowerCase().includes(q))), [all, q, p.boxes]);
  // A scanner types the code and presses Enter.
  const scan = (e: React.FormEvent) => { e.preventDefault(); const s = all.find(x => x.code.toLowerCase() === q); if (s) setOpen(s.code); };
  return <section style={{ marginTop: 44 }}><div className="mu-row" style={{ justifyContent: 'space-between' }}><h2>Samples</h2><div className="mu-row">{hits.length > 0 && <Button icon={<Printer />} variant="ghost" onClick={() => printLabels(hits.filter(s => !s.ended).slice(0, 300).reverse())}>Print labels</Button>}{can && !adding && <Button onClick={() => setAdding('new')}>Add samples</Button>}</div></div>
    {adding && <form className="mu-box mu-form" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void go('add', async () => { await act('samples', { ...f, ...(box ? { box } : {}), ...(adding !== 'new' ? { from: adding } : {}) }); setAdding(''); }); }}>
      {adding !== 'new' && <p>Taken from {adding}</p>}<Input name="name" label="Name" placeholder="Welded section" required maxLength={120} autoFocus /><Input name="count" label="How many?" type="number" min={1} max={96} defaultValue={1} /><Input name="kind" label="What is it? (optional)" placeholder="Steel, blood, soil" maxLength={80} />{boxes.length > 0 && <Select label="Put them in a box?" value={box} onChange={setBox} options={{ '': 'No box', ...Object.fromEntries(boxes.map(b => [b.id, `${b.name}, ${b.rows * b.cols - inBox(all, b.id).size} free`])) }} />}{!box && <Input name="place" label="Where is it? (optional)" placeholder="Freezer 2, shelf 3" maxLength={160} />}
      <Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={busy === 'add'}>Add</Button><Button variant="ghost" onClick={() => setAdding('')}>Cancel</Button></div></form>}
    {all.length > 0 && <form onSubmit={scan} style={{ margin: '14px 0', maxWidth: 420 }}><Input label="Find or scan" value={find} onChange={e => setFind(e.target.value)} /></form>}
    {hits.slice(0, 60).map(s => <div key={s.code} className="mu-line" style={{ display: 'block' }}><div className="mu-row"><div style={{ flex: '1 1 220px' }}><b>{s.name}</b> <span className="mu-dim">{s.code}</span><p className="mu-dim" style={{ fontSize: 14 }}>{[s.kind, !s.ended && whereIs(s, boxes), s.from && `from ${s.from}`, s.ended && `${s.ended.end}, ${when(s.ended.at)}`].filter(Boolean).join(' · ') || `${s.by}, ${when(s.at)}`}</p></div>{s.box && !s.ended && <Button variant="ghost" onClick={() => onShow(s)} aria-label={`Show ${s.name} in its box`}>Show</Button>}{can && !s.ended && <Button variant="ghost" aria-expanded={open === s.code} onClick={() => setOpen(open === s.code ? '' : s.code)} aria-label={`Change ${s.name}`}>Change</Button>}</div>
      {open === s.code && !s.ended && can && <div className="mu-box" style={{ marginTop: 10 }}><div style={{ background: '#fff', borderRadius: 8, padding: 8, width: 'fit-content', maxWidth: '100%', overflow: 'auto' }} dangerouslySetInnerHTML={{ __html: code128Svg(s.code, { height: 44, moduleW: 2 }) }} />
        <form className="mu-row" style={{ alignItems: 'flex-end', marginTop: 12 }} onSubmit={e => { e.preventDefault(); const place = new FormData(e.currentTarget).get('place'); void go('move', async () => { await act('samples', { code: s.code, place }); setOpen(''); }); }}><Input name="place" label="Where is it now?" defaultValue={whereIs(s, boxes)} required /><Button type="submit" loading={busy === 'move'}>Move it</Button></form>
        <form className="mu-row" style={{ alignItems: 'flex-end', marginTop: 12 }} onSubmit={e => { e.preventDefault(); const end = new FormData(e.currentTarget).get('end'); void go('end', async () => { await act('samples', { code: s.code, end }); setOpen(''); }); }}><Input name="end" label="Used up, broken or thrown away?" placeholder="Used in test 4" required /><Button type="submit" loading={busy === 'end'}>Mark it</Button></form>
        <Button style={{ marginTop: 12 }} variant="ghost" onClick={() => setAdding(s.code)}>Take a sample from this one</Button><Problem>{err}</Problem></div>}</div>)}
    {hits.length > 60 && <p className="mu-dim">Showing 60 of {hits.length.toLocaleString()}. Type to narrow it down.</p>}{!all.length && !adding && <p className="mu-dim" style={{ marginTop: 10 }}>No samples yet. Each one gets a code you can print and scan.</p>}{all.length > 0 && !hits.length && <p className="mu-dim">Nothing matches.</p>}</section>;
};
const Kept: React.FC<{ p: P; can: boolean; act: Act }> = o => {
  const [open, setOpen] = useState(''), [lit, setLit] = useState(''), map = useRef<HTMLDivElement>(null);
  return <><div ref={map}><Boxes {...o} open={open} lit={lit} onOpen={id => { setOpen(id); setLit(''); }} /></div><Samples {...o} onShow={s => { setOpen(s.box!); setLit(s.code); map.current?.scrollIntoView({ block: 'nearest' }); }} /></>;
};
export const Notebook: React.FC<{ p: P; uid: string; can: boolean; act: Act }> = o => <><Pages {...o} /><Protocols {...o} /><Kept {...o} /></>;
export const docKind = (d: SharedDoc) => DOCS[d.kind];
