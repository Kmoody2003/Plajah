// Compute: live maths inside a Tutto document. Cells run top to bottom in a worker; answers, charts and simulations stay with the page.
// Museion's Compute and a research project's Compute are this same block in this same kind of document.
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { TelaComputeCell, TelaComputeDevice } from '../../../types';
import { EXAMPLES, codeCell, noteCell, runBlock, type Example } from '../../../services/compute/block';
import { functionNames, type Around, type Output } from '../../../services/compute/run';
import type { BoxFile } from '../../../services/compute/box';
import { LANG_NAME, PICTURE, WORDS, asks, fitPictures, langOf, type Lang } from '../../../services/compute/langs';
import { readCard, setInput } from '../../../services/compute/controls';
import { problems, readBlocks, readCell, writeCell } from '../../../services/compute/blocks';
import { BlockDiagram } from './BlockDiagram';
import { CardForm } from './CardForm';
import { ComputeChart } from './ComputeChart';
import { TemplatePicker } from './TemplatePicker';
import { Typeset } from './Typeset';
import { Working } from './Working';
import './compute.css';

const AlgebraDesk = lazy(() => import('./AlgebraDesk'));
const SimStage = lazy(() => import('../../build/sims/SimStage'));
const RE = /(%.*$)|("(?:[^"\n]|"")*"|(?<![\w)\].'])'(?:[^'\n]|'')*')|\b(if|elseif|else|end|for|while|break|continue|return|function)\b|\b(\d+\.?\d*(?:[eE][+-]?\d+)?)\b/g;
const paint = (line: string, lang: Lang | 'maths' = 'maths') => { const o: React.ReactNode[] = []; let i = 0, k = 0; for (const m of line.matchAll(lang === 'maths' ? RE : WORDS[lang])) { if (m.index! > i) o.push(line.slice(i, m.index)); o.push(<span key={k++} className={m[1] ? 'cx-note' : m[2] ? 'cx-str' : m[3] ? 'cx-kw' : 'cx-num'}>{m[0]}</span>); i = m.index! + m[0].length; } o.push(line.slice(i)); return o; };

const Editor: React.FC<{ text: string; lang: Lang | 'maths'; bad?: number; label: string; onText: (t: string) => void; onRun: () => void }> = ({ text, lang, bad, label, onText, onRun }) => {
  const box = useRef<HTMLTextAreaElement>(null), lines = text.split('\n');
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey || e.metaKey)) { e.preventDefault(); onRun(); return; }
    if (e.key !== 'Enter' || e.altKey) return; const t = e.currentTarget, from = t.selectionStart, line = text.slice(0, from).split('\n').pop()!, pad = /^\s*/.exec(line)![0] + (lang === 'python' ? (/:\s*(#.*)?$/.test(line) ? '    ' : '') : lang === 'r' ? (/\{\s*$/.test(line) ? '  ' : '') : /^\s*(if|for|while|function|else|elseif)\b/.test(line) && !/\bend\b/.test(line) ? '  ' : ''); if (!pad) return;
    e.preventDefault(); onText(`${text.slice(0, from)}\n${pad}${text.slice(t.selectionEnd)}`); requestAnimationFrame(() => box.current?.setSelectionRange(from + 1 + pad.length, from + 1 + pad.length));
  };
  return <div className="cx-edit"><div style={{ position: 'relative', width: 'max-content', minWidth: '100%' }}>
    <pre aria-hidden>{lines.map((l, i) => <React.Fragment key={i}><span className={`cx-n${bad === i + 1 ? ' cx-err' : ''}`}>{i + 1}</span>{paint(l, lang)}{'\n'}</React.Fragment>)}</pre>
    <textarea ref={box} aria-label={label} value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" onChange={e => onText(e.target.value)} onKeyDown={key} onPointerDown={e => e.stopPropagation()} />
  </div></div>;
};
/** Four figures are plenty to read. Years stay without a comma; the code keeps every digit. */
const plain = (s: string) => { const x = Number(s); if (!s.trim() || !Number.isFinite(x)) return s.trim(); const a = Math.abs(x); if (a >= 1e12 || (a > 0 && a < 1e-4)) { const [m, e] = x.toExponential(2).split('e'); return `${Number(m)} × 10${[...String(Number(e))].map(c => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])).join('')}`; } return a >= 1000 ? Math.round(x).toLocaleString('en-US', { useGrouping: a >= 10000 }) : String(Number(x.toPrecision(4))); };
/** Whether a diagram is ready to run, given the tables its cell feeds it. */
const fedBy = (more: string) => [...more.matchAll(/,\s*([A-Za-z]\w*)\s*=/g)].map(m => m[1]);
const ready = (text: string, fed: string[]) => { try { return !problems(readBlocks(text), Object.fromEntries(fed.map(k => [k, true]))).length; } catch { return false; } };
const Answer: React.FC<{ o: Output; named?: Record<string, { label: string; unit: string }>; drawn?: boolean }> = ({ o, named, drawn }) => {
  if (o.kind === 'plot') return <ComputeChart plot={o} />;
  if (o.kind === 'error') return <p className="cx-bad" role="alert">{drawn ? '' : `Line ${o.line}: `}{o.text}</p>;
  if (o.kind === 'picture') return PICTURE.test(o.src) ? <img className="cx-shot" src={o.src} alt={o.alt} /> : null;
  if (o.kind === 'table') return <div className="cx-tab" tabIndex={0} role="group" aria-label="Table"><table><thead><tr>{o.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{o.rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j}>{x}</td>)}</tr>)}</tbody></table>{(o.more > 0 || o.wide > 0) && <p>{[o.more > 0 && `${o.more.toLocaleString()} more ${o.more === 1 ? 'row' : 'rows'}`, o.wide > 0 && `${o.wide.toLocaleString()} more ${o.wide === 1 ? 'column' : 'columns'}`].filter(Boolean).join(' and ')} not shown.</p>}</div>;
  if (o.kind === 'text') return <pre className="cx-text">{o.text}</pre>;
  if (o.kind === 'sim') return <Suspense fallback={<p style={{ minHeight: 300 }}>Building the simulation…</p>}><SimStage start={o.sim} settings={o.settings} only /></Suspense>;
  const n = named && Object.hasOwn(named, o.name) ? named[o.name] : undefined; if (n) return <div className={o.text.length > 26 ? 'cx-ans cx-lots' : 'cx-ans'}><span>{n.label}</span><p>{plain(o.text)}{n.unit && <small> {n.unit}</small>}</p></div>;
  if (o.worked) return <div className="cx-worked"><div className="cx-val"><b>{o.name} =</b><Typeset latex={o.worked.latex} label={o.text} /></div><Working w={o.worked} /></div>;
  return <div className="cx-val"><b>{o.name} =</b><pre>{o.text}</pre></div>;
};

/** What has been fetched already, so staying up to date only asks for what is new. */
type Got = Map<string, { seq: number; all: { t: number; v: number }[] }>;
/** The project's readings, fetched only for the names the cells ask for. */
async function liveReadings(project: string, names: string[], kept: Got): Promise<Around['data']> {
  const { museionApi } = await import('../../../services/museion/client'), { project: p } = await museionApi.project(project), out: Around['data'] = {};
  await Promise.all(p.sources.map(async s => {
    if (!names.some(n => n.toLowerCase() === s.name.toLowerCase())) { out[s.name] ??= { t: [], v: [], unit: s.unit }; return; }
    const key = `${project}/${s.id}`; let had = kept.get(key); if (had) { const { batches } = await museionApi.batches(project, s.id, { after: had.seq }), q = [...batches].sort((a, b) => a.seq - b.seq); if (q.length && q[0].seq !== had.seq + 1) had = undefined; else if (q.length) had = { seq: q.at(-1)!.seq, all: [...had.all, ...q.flatMap(b => b.readings)] }; }
    if (!had) { had = { seq: 0, all: [] }; let before: number | undefined; for (let i = 0; i < 40; i++) { const { batches } = await museionApi.batches(project, s.id, { before }); if (!batches.length) break; for (const b of batches) { had.all.push(...b.readings); had.seq = Math.max(had.seq, b.seq); } before = Math.min(...batches.map(b => b.seq)); if (before <= 1) break; } }
    if (had.seq) kept.set(key, had); const all = [...had.all].sort((a, b) => a.t - b.t); out[s.name] = { t: all.map(r => r.t), v: all.map(r => r.v), unit: s.unit };
  })); return out;
}

/** The code above a cell, leaving out where blocks sit on the page. When it is no longer what the cell last ran with, its answer is out of date. */
const above = (cells: TelaComputeCell[], id: string) => { const o: string[] = []; for (const c of cells) { if (c.id === id) break; if (c.kind === 'CODE' && c.text.trim()) o.push(`${c.lang ?? ''}:${/\bdiagram\(/.test(c.text) ? c.text.replace(/[ \t]*@[ \t]*-?[\d.]+[ \t]+-?[\d.]+[ \t]*(?=')/g, '') : c.text}`); } return o.join('\n\n'); };
/** Files people added, kept in this tab only. */
const HELD = new Map<string, BoxFile>();
export interface ComputeProps { device: TelaComputeDevice; readOnly?: boolean; /** just the cells, for a page that has its own controls */ bare?: boolean; /** a new number runs every cell */ runAt?: number; /** cells of a sheet in the same document */ sheet?: (name: string) => Record<string, string> | null; onChange: (patch: Partial<TelaComputeDevice>, coalesce?: string) => void }
export const TelaCompute: React.FC<ComputeProps> = ({ device, readOnly, bare, runAt, sheet, onChange }) => {
  const [busy, setBusy] = useState<Set<string>>(new Set()), [ms, setMs] = useState<Record<string, number>>({}), [say, setSay] = useState(''), [load, setLoad] = useState(''), [help, setHelp] = useState(false), [pick, setPick] = useState(false), [desk, setDesk] = useState(false), [q, setQ] = useState(''), [open, setOpen] = useState<Set<string>>(new Set());
  const now = useRef(device); now.current = device; const stop = useRef<(() => void) | null>(null), outs = useRef<Record<string, Output[]>>({}), next = useRef<string | null>(null), ranWith = useRef(new Map<string, string>()), kept = useRef<Got>(new Map()), [fresh, setFresh] = useState(false), [feeds, setFeeds] = useState<string[]>();
  useEffect(() => () => stop.current?.(), []);
  const write = (cells: TelaComputeCell[], c?: string) => { now.current = { ...now.current, cells }; onChange({ cells }, c); };
  const edit = (id: string, text: string) => write(now.current.cells.map(c => (c.id === id ? { ...c, text } : c)), `text:${id}`);
  /** Names are made from the top down, so running one cell runs those above it too. */
  const run = async (upTo?: string, cells = now.current.cells) => {
    stop.current?.(); const code = cells.filter(c => c.kind === 'CODE'), end = upTo ? code.findIndex(c => c.id === upTo) + 1 : code.length, go = code.slice(0, end).filter(c => c.text.trim()); if (!go.length) return;
    setSay(''); setBusy(new Set(go.map(c => c.id))); outs.current = {}; const with_ = new Map(go.map(c => [c.id, above(cells, c.id)])); const wants = go.map(asks), other = go.filter(c => langOf(c) !== 'maths').map(c => c.text).join('\n'), around: Around = { data: {}, sheets: {} };
    const held = (now.current.files ?? []).map(f => HELD.get(`${device.id}/${f.name}`) ?? f.name), gone = held.filter((f): f is string => typeof f === 'string' && other.includes(f)); if (gone.length) { setBusy(new Set()); setSay(`This needs ${gone.join(' and ')}. Files stay with the person who added them, so add ${gone.length === 1 ? 'it' : 'them'} again to run this.`); return; }
    for (const n of new Set(wants.flatMap(w => w.sheets))) { const cells_ = sheet?.(n); if (cells_) around.sheets[n] = cells_; }
    const names = [...new Set(wants.flatMap(w => w.readings))]; if (names.length && now.current.project) try { around.data = await liveReadings(now.current.project.id, names, kept.current); } catch (e: any) { setBusy(new Set()); setSay(e?.message || 'The live readings could not be loaded.'); return; }
    let dead = false; const halt = runBlock(go, around, { cell: (id, out, t) => { if (dead) return; outs.current[id] = out; setMs(m => ({ ...m, [id]: t })); setBusy(b => { const n = new Set(b); n.delete(id); return n; }); }, status: s => { if (!dead) setLoad(s); }, done: (why, versions) => { if (dead) return; stop.current = null; setBusy(new Set()); setLoad(''); if (why) setSay(why);
      const got = outs.current; for (const [k, v] of with_) if (got[k]) ranWith.current.set(k, v); now.current = { ...now.current, cells: fitPictures(now.current.cells.map(c => { if (got[c.id]) return { ...c, out: got[c.id] }; if (!go.some(g => g.id === c.id)) return c; const { out: _, ...rest } = c; return rest; })) }; const used = { ...(upTo ? now.current.versions : {}), ...versions }; onChange({ cells: now.current.cells, ranAt: Date.now(), ...(Object.keys(used).length || now.current.versions ? { versions: used } : {}) });
      const n = next.current; next.current = null; if (n && !why) void run(n); } }, undefined, held.filter((f): f is BoxFile => typeof f !== 'string'));
    stop.current = () => { dead = true; halt(); stop.current = null; setBusy(new Set()); setLoad(''); };
  };
  /** While a slider moves, one run follows another; steps in between are skipped. */
  const live = (id: string) => { if (stop.current) next.current = id; else void run(id); };
  useEffect(() => { if (runAt) void run(); }, [runAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Names of the project's live readings, for the block that follows one.
  const drawn = device.cells.some(c => c.kind === 'CODE' && /\bdiagram\(/.test(c.text)), pid = device.project?.id, asked = [...new Set(device.cells.filter(c => c.kind === 'CODE').flatMap(c => asks(c).readings))].join('\n');
  useEffect(() => { if (!drawn || !pid || readOnly) return; let on = true; void import('../../../services/museion/client').then(m => m.museionApi.project(pid)).then(r => { if (on) setFeeds(r.project.sources.map(s => s.name)); }).catch(() => { if (on) setFeeds([]); }); return () => { on = false; }; }, [drawn, pid, readOnly]);
  // Staying up to date: look every 15 seconds, and run again only when something new has come in.
  useEffect(() => { if (!fresh || !pid || !asked) return; let on = true, busy_ = false; const look = async () => { if (busy_ || document.hidden || stop.current) return; busy_ = true; try { const was = [...kept.current.values()].map(x => x.seq).join(); await liveReadings(pid, asked.split('\n'), kept.current); if (on && [...kept.current.values()].map(x => x.seq).join() !== was) void run(); } catch { /* try again at the next look */ } busy_ = false; }; const t = setInterval(look, 15_000); void look(); return () => { on = false; clearInterval(t); }; }, [fresh, pid, asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = (x: Example) => { const cells = x.cells(), keep = now.current.cells.filter(c => c.text.trim()); write([...keep, ...cells]); setPick(false); void run(undefined, [...keep, ...cells]); };
  /** What was just added is often below the fold. */
  const root = useRef<HTMLDivElement>(null), show = (id: string) => setTimeout(() => root.current?.querySelector(`[data-cell="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  const use = (code: string) => { const c = codeCell(code), keep = now.current.cells.filter(x => x.text.trim()); write([...keep, c]); setPick(false); void run(undefined, [...keep, c]); show(c.id); };
  const add = (after: number, c: TelaComputeCell) => write([...now.current.cells.slice(0, after + 1), c, ...now.current.cells.slice(after + 1)]);
  const move = (i: number, d: number) => { const c = [...now.current.cells]; [c[i], c[i + d]] = [c[i + d], c[i]]; write(c); };
  const picker = useRef<HTMLInputElement>(null), mixed = device.cells.some(c => c.kind === 'CODE' && langOf(c) !== 'maths');
  const addFiles = async (list: FileList | null) => { const all = [...(list ?? [])]; setSay(''); for (const f of all) { const name = f.name.replace(/[\\/\0]/g, '_'); if (f.size > 200_000_000) { setSay(`${name} is over 200 MB, which is more than a browser can work on safely.`); continue; }
    try { const data = await f.arrayBuffer(), sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join(''), was = now.current.files?.find(x => x.name === name); HELD.set(`${device.id}/${name}`, { name, sha256, data }); if (was && was.sha256 !== sha256) setSay(`This ${name} is not the same as the one used before, so answers may change.`);
      now.current = { ...now.current, files: [...(now.current.files ?? []).filter(x => x.name !== name), { name, size: f.size, sha256 }] }; onChange({ files: now.current.files }); } catch { setSay(`${name} could not be read.`); } } };
  const setLang = (id: string, l: string) => write(now.current.cells.map(c => { if (c.id !== id) return c; const { lang: _, out: _o, ...rest } = c; return l === 'maths' ? rest : { ...rest, lang: l as Lang }; }));
  const names = useMemo(() => (help ? functionNames() : []), [help]), hits = q ? names.filter(n => n.includes(q.toLowerCase())) : names, empty = device.cells.every(c => !c.text.trim());
  return <div ref={root} className={bare ? 'cx-page' : 'cx cx-page'}>
    {!readOnly && !bare && <div className="cx-bar"><span style={{ color: 'var(--cx-dim)', fontSize: 14 }}>{device.project ? `Live readings from ${device.project.title}` : 'Shift + Enter runs a cell'}</span>
      <button type="button" className="cx-btn cx-bare" aria-expanded={help} onClick={() => setHelp(!help)}>Functions</button>{mixed && <><button type="button" className="cx-btn cx-bare" onClick={() => picker.current?.click()}>Add a file</button><input ref={picker} type="file" multiple hidden aria-label="Add a file" onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} /></>}<button type="button" className="cx-btn cx-bare" aria-expanded={desk} onClick={() => setDesk(!desk)}>Algebra</button><button type="button" className="cx-btn cx-bare" aria-expanded={pick} onClick={() => setPick(!pick)}>Templates</button>
      {pid && asked && <button type="button" className="cx-btn cx-bare" aria-pressed={fresh} onClick={() => setFresh(!fresh)}>{fresh ? 'Stop updating' : 'Keep up to date'}</button>}{busy.size ? <button type="button" className="cx-btn" onClick={() => stop.current?.()}>Stop</button> : <button type="button" className="cx-btn cx-main" disabled={empty} onClick={() => void run()}>Run all</button>}</div>}
    {say && <p className="cx-bad" role="status" style={{ marginBottom: 12 }}>{say}</p>}
    {load && <p className="cx-load" role="status">{load}</p>}
    {mixed && !bare && !!device.files?.length && <p className="cx-from" style={{ margin: '0 0 12px' }}>Files: {device.files.map(f => f.name).join(', ')}</p>}
    {!readOnly && help && <div className="cx-help"><input aria-label="Find a function" placeholder="Find a function" value={q} onChange={e => setQ(e.target.value)} />
      <ul>{(mixed ? [...OTHER, ...START] : START).filter(s => !q || s.join(' ').toLowerCase().includes(q.toLowerCase())).map(([c, d]) => <li key={c}><code>{c}</code> <span style={{ color: 'var(--cx-dim)' }}>{d}</span></li>)}<li>{hits.length.toLocaleString()} functions, shared with Sheets: <code>{hits.slice(0, 160).join(', ')}{hits.length > 160 ? ' …' : ''}</code></li></ul></div>}
    {!readOnly && !bare && desk && <div className="cx-help"><Suspense fallback={<p>Opening…</p>}><AlgebraDesk onKeep={code => { setDesk(false); use(code); }} /></Suspense></div>}
    {!readOnly && !bare && (pick || empty) && <TemplatePicker onPick={t => use(t.code)} />}
    {!readOnly && !bare && (pick || empty) && <h4 className="cx-h">Worked examples</h4>}
    {!readOnly && !bare && (pick || empty) && <div className="cx-pick" role="group" aria-label="Worked examples">{EXAMPLES.map(x => <button type="button" key={x.id} onClick={() => start(x)}><b>{x.title}</b><span>{x.line}</span></button>)}</div>}
    {device.cells.map((c, i) => { const lang = langOf(c), card = c.kind === 'CODE' && lang === 'maths' ? readCard(c.text) : null, chart = c.kind === 'CODE' && lang === 'maths' && !card ? readCell(c.text) : null, face = card || chart, fed = chart ? fedBy(chart.more) : [], code = !face || open.has(c.id); const past = !!c.out?.length && !busy.has(c.id) && (ranWith.current.has(c.id) || ranWith.current.set(c.id, above(device.cells, c.id))) && ranWith.current.get(c.id) !== above(device.cells, c.id); const err = c.out?.find(o => o.kind === 'error') as Extract<Output, { kind: 'error' }> | undefined; return <section className="cx-cell" key={c.id} data-cell={c.id} aria-label={card?.title ? card.title : c.kind === 'CODE' ? `Cell ${i + 1}` : 'Note'}>
      {card && <CardForm card={card} cell={c.id} readOnly={readOnly} onSet={(k, v) => { const text = setInput(now.current.cells.find(x => x.id === c.id)!.text, k, v); if (text !== c.text) { edit(c.id, text); live(c.id); } }} />}
      {chart && <BlockDiagram text={chart.text} readOnly={readOnly} fed={fed} readings={feeds} onChange={(t, quiet) => { const was = readCell(now.current.cells.find(x => x.id === c.id)?.text ?? ''); if (!was) return; edit(c.id, writeCell({ ...was, text: t })); if (!quiet && ready(t, fed)) live(c.id); }} />}
      {!code ? null : c.kind === 'NOTE' ? (readOnly ? <p className="cx-words" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{c.text}</p> : <textarea className="cx-words" aria-label="Note" placeholder="Write a note" value={c.text} rows={Math.max(1, Math.ceil(c.text.length / 90) + (c.text.match(/\n/g)?.length ?? 0))} onChange={e => edit(c.id, e.target.value)} />)
        : readOnly ? <div className="cx-edit"><pre>{c.text.split('\n').map((l, k) => <React.Fragment key={k}><span className="cx-n">{k + 1}</span>{paint(l, lang)}{'\n'}</React.Fragment>)}</pre></div>
        : <Editor text={c.text} lang={lang} bad={err?.line} label={`Cell ${i + 1}`} onText={t => edit(c.id, t)} onRun={() => void run(c.id)} />}
      {!readOnly && <div className="cx-tools">
        {face && <button type="button" className="cx-btn cx-bare" aria-expanded={code} onClick={() => setOpen(s => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n; })}>{code ? 'Hide the code' : 'Show the code'}</button>}
        {c.kind === 'CODE' && code && <button type="button" className="cx-btn cx-bare" style={{ color: 'var(--cx-ink)' }} onClick={() => void run(c.id)}>{busy.has(c.id) ? 'Running…' : 'Run'}</button>}
        {c.kind === 'CODE' && !card && !bare && <select className="cx-lang" aria-label={`Language of cell ${i + 1}`} value={lang} onChange={e => setLang(c.id, e.target.value)}>{(['maths', 'python', 'r'] as const).map(l => <option key={l} value={l}>{LANG_NAME[l]}</option>)}</select>}
        {!bare && <><button type="button" className="cx-btn cx-bare" onClick={() => add(i, codeCell('', lang === 'maths' ? undefined : lang))}>Add a cell</button><button type="button" className="cx-btn cx-bare" onClick={() => add(i, noteCell())}>Add a note</button><button type="button" className="cx-btn cx-bare" onClick={() => { const taken = now.current.cells.map(x => x.text).join('\n'); let k = 1; while (new RegExp(`\\bsystem${k > 1 ? k : ''}\\b`).test(taken)) k++; const n = codeCell(`system${k > 1 ? k : ''} = diagram([\n  ''\n]);`); add(i, n); show(n.id); }}>Add a diagram</button></>}
        {i > 0 && <button type="button" className="cx-btn cx-bare" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>}{i < device.cells.length - 1 && <button type="button" className="cx-btn cx-bare" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>}
        {device.cells.length > 1 && <button type="button" className="cx-btn cx-bare" onClick={() => write(device.cells.filter(x => x.id !== c.id))}>Remove</button>}
        {c.kind === 'CODE' && code && c.out && ms[c.id] !== undefined && <small>{ms[c.id] < 1000 ? `${ms[c.id]} ms` : `${(ms[c.id] / 1000).toFixed(1)} s`}</small>}</div>}
      {past && <p className="cx-late" role="status">Out of date. Something above has changed.{!readOnly && <button type="button" className="cx-btn" onClick={() => void run(c.id)}>Update</button>}</p>}
      {!!c.out?.length && !(chart && !ready(chart.text, fed)) && <div className={card ? 'cx-out cx-answers' : 'cx-out'} style={{ opacity: busy.has(c.id) && !face ? 0.5 : 1 }}>{c.out.map((o, k) => <Answer key={k} o={o} named={card?.answers} drawn={!!chart && !code} />)}</div>}
      {card && /\b(calibrate|dateorder|ringdate|sumdates)\(/.test(c.text) && <p className="cx-from">Curves: IntCal20, SHCal20 and Marine20 (Radiocarbon 62, 2020)</p>}
      {err && card && !code && <p style={{ color: 'var(--cx-dim)', margin: '6px 0 0' }}>Change the numbers, or show the code to look at line {err.line}.</p>}
    </section>; })}
    {!!device.versions && Object.keys(device.versions).length > 0 && <p className="cx-from">Ran with {Object.entries(device.versions).map(([k, v]) => `${k} ${v}`).join(', ')}</p>}
  </div>;
};
const OTHER: [string, string][] = [
  ["share('mass', m)", 'pass numbers to a cell in another language'], ["shared('mass')", 'use what another cell shared'], ["pd.read_csv('heights.csv')", 'Python: open a file you added'], ["read.csv('heights.csv')", 'R: open a file you added'], ["readings('Gauge 3')", 'Python and R: live readings, as a table with time and value'], ["sheet('Sheet 1')", 'Python and R: a sheet from this document, as a table'], ['%pip install seaborn', 'Python: load another package'], ['library(ggplot2)', 'R: load a package'],
];
const START: [string, string][] = [
  ["solve('x^2 - 5x + 6 = 0')", 'exact answers with the working'], ["solve('x^2 < 4')", 'where it is true; use <= and >= too'], ["solve('x^2 + 1 = 0', 'complex')", 'answers with i in them'], ["factor('x^2 - 9')", 'also simplify and expand'], ["diff('x^2 sin x')", 'the exact slope'], ["integrate('x^2', 0, 3)", 'the exact area'], ["limit('sin(x)/x', 0)", 'what it heads towards'], ["taylor('e^x', 0, 4)", 'powers that come close to it'], ["f = tofunction('x^2 + 1')", 'turn an answer into a function to plot'], ["tonumber('sqrt 2')", 'an exact answer as a number'], ['diagram([ … ])', 'a block diagram; use Add a diagram'],
  ['x = [1 2 3; 4 5 6]', 'a table of numbers'], ['x(2, :)', 'its second row'], ['A \\ b', 'solve equations'], ['y = x.^2', 'every number squared'], ['plot(x, y)', 'draw a line'], ['f = @(t) sin(t)', 'make a function'], ['integral(f, 0, pi)', 'area under a curve'], ['ode45(@(t, y) -y, [0 5], 1)', 'solve a rate equation'], ['fzero(f, 3)', 'where it crosses zero'], ['polyfit(x, y, 1)', 'fit a line'],
  ["data('Gauge 3').v", 'live readings from the research project'], ["sheet('Sheet 1', 'A1:B10')", 'numbers from a sheet in this document'], ['bridge(span=48, load=40)', 'Plajah Build’s bridge solver'], ['tower(storeys=12, quake=0.2)', 'Plajah Build’s tower in an earthquake'], ["simulate('bridge')", 'a 3D simulation: bridge, tower, circuit, fabric or brakes'], ['x = 5;', 'the ; keeps the answer quiet'],
];
export default TelaCompute;
