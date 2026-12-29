// Compute: live maths inside a Tutto document. Cells run top to bottom in a worker; answers, charts and simulations stay with the page.
// Museion's Compute and a research project's Compute are this same block in this same kind of document.
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { TelaComputeCell, TelaComputeDevice } from '../../../types';
import { EXAMPLES, codeCell, noteCell, runBlock, type Example } from '../../../services/compute/block';
import { dataNames, functionNames, sheetNames, type Around, type Output } from '../../../services/compute/run';
import { readCard, setInput } from '../../../services/compute/controls';
import { CardForm } from './CardForm';
import { ComputeChart } from './ComputeChart';
import { TemplatePicker } from './TemplatePicker';
import './compute.css';

const SimStage = lazy(() => import('../../build/sims/SimStage'));
const RE = /(%.*$)|("(?:[^"\n]|"")*"|(?<![\w)\].'])'(?:[^'\n]|'')*')|\b(if|elseif|else|end|for|while|break|continue|return|function)\b|\b(\d+\.?\d*(?:[eE][+-]?\d+)?)\b/g;
const paint = (line: string) => { const o: React.ReactNode[] = []; let i = 0, k = 0; for (const m of line.matchAll(RE)) { if (m.index! > i) o.push(line.slice(i, m.index)); o.push(<span key={k++} className={m[1] ? 'cx-note' : m[2] ? 'cx-str' : m[3] ? 'cx-kw' : 'cx-num'}>{m[0]}</span>); i = m.index! + m[0].length; } o.push(line.slice(i)); return o; };

const Editor: React.FC<{ text: string; bad?: number; label: string; onText: (t: string) => void; onRun: () => void }> = ({ text, bad, label, onText, onRun }) => {
  const box = useRef<HTMLTextAreaElement>(null), lines = text.split('\n');
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey || e.metaKey)) { e.preventDefault(); onRun(); return; }
    if (e.key !== 'Enter' || e.altKey) return; const t = e.currentTarget, from = t.selectionStart, line = text.slice(0, from).split('\n').pop()!, pad = /^\s*/.exec(line)![0] + (/^\s*(if|for|while|function|else|elseif)\b/.test(line) && !/\bend\b/.test(line) ? '  ' : ''); if (!pad) return;
    e.preventDefault(); onText(`${text.slice(0, from)}\n${pad}${text.slice(t.selectionEnd)}`); requestAnimationFrame(() => box.current?.setSelectionRange(from + 1 + pad.length, from + 1 + pad.length));
  };
  return <div className="cx-edit"><div style={{ position: 'relative', width: 'max-content', minWidth: '100%' }}>
    <pre aria-hidden>{lines.map((l, i) => <React.Fragment key={i}><span className={`cx-n${bad === i + 1 ? ' cx-err' : ''}`}>{i + 1}</span>{paint(l)}{'\n'}</React.Fragment>)}</pre>
    <textarea ref={box} aria-label={label} value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" onChange={e => onText(e.target.value)} onKeyDown={key} onPointerDown={e => e.stopPropagation()} />
  </div></div>;
};
/** Four figures are plenty to read. Years stay without a comma; the code keeps every digit. */
const plain = (s: string) => { const x = Number(s); if (!s.trim() || !Number.isFinite(x)) return s.trim(); const a = Math.abs(x); if (a >= 1e12 || (a > 0 && a < 1e-4)) { const [m, e] = x.toExponential(2).split('e'); return `${Number(m)} × 10${[...String(Number(e))].map(c => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])).join('')}`; } return a >= 1000 ? Math.round(x).toLocaleString('en-US', { useGrouping: a >= 10000 }) : String(Number(x.toPrecision(4))); };
const Answer: React.FC<{ o: Output; named?: Record<string, { label: string; unit: string }> }> = ({ o, named }) => {
  if (o.kind === 'plot') return <ComputeChart plot={o} />;
  if (o.kind === 'error') return <p className="cx-bad" role="alert">Line {o.line}: {o.text}</p>;
  if (o.kind === 'text') return <pre className="cx-text">{o.text}</pre>;
  if (o.kind === 'sim') return <Suspense fallback={<p style={{ minHeight: 300 }}>Building the simulation…</p>}><SimStage start={o.sim} settings={o.settings} only /></Suspense>;
  const n = named && Object.hasOwn(named, o.name) ? named[o.name] : undefined; if (n) return <div className={o.text.length > 26 ? 'cx-ans cx-lots' : 'cx-ans'}><span>{n.label}</span><p>{plain(o.text)}{n.unit && <small> {n.unit}</small>}</p></div>;
  return <div className="cx-val"><b>{o.name} =</b><pre>{o.text}</pre></div>;
};

/** The project's readings, fetched only for the names the cells ask for. */
async function liveReadings(project: string, names: string[]): Promise<Around['data']> {
  const { museionApi } = await import('../../../services/museion/client'), { project: p } = await museionApi.project(project), out: Around['data'] = {};
  await Promise.all(p.sources.map(async s => {
    if (!names.some(n => n.toLowerCase() === s.name.toLowerCase())) { out[s.name] ??= { t: [], v: [], unit: s.unit }; return; }
    const all: { t: number; v: number }[] = []; let before: number | undefined; for (let i = 0; i < 40; i++) { const { batches } = await museionApi.batches(project, s.id, { before }); if (!batches.length) break; for (const b of batches) all.push(...b.readings); before = Math.min(...batches.map(b => b.seq)); if (before <= 1) break; }
    all.sort((a, b) => a.t - b.t); out[s.name] = { t: all.map(r => r.t), v: all.map(r => r.v), unit: s.unit };
  })); return out;
}

export interface ComputeProps { device: TelaComputeDevice; readOnly?: boolean; /** just the cells, for a page that has its own controls */ bare?: boolean; /** a new number runs every cell */ runAt?: number; /** cells of a sheet in the same document */ sheet?: (name: string) => Record<string, string> | null; onChange: (patch: Partial<TelaComputeDevice>, coalesce?: string) => void }
export const TelaCompute: React.FC<ComputeProps> = ({ device, readOnly, bare, runAt, sheet, onChange }) => {
  const [busy, setBusy] = useState<Set<string>>(new Set()), [ms, setMs] = useState<Record<string, number>>({}), [say, setSay] = useState(''), [help, setHelp] = useState(false), [pick, setPick] = useState(false), [q, setQ] = useState(''), [open, setOpen] = useState<Set<string>>(new Set());
  const now = useRef(device); now.current = device; const stop = useRef<(() => void) | null>(null), outs = useRef<Record<string, Output[]>>({}), next = useRef<string | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const write = (cells: TelaComputeCell[], c?: string) => { now.current = { ...now.current, cells }; onChange({ cells }, c); };
  const edit = (id: string, text: string) => write(now.current.cells.map(c => (c.id === id ? { ...c, text } : c)), `text:${id}`);
  /** Names are made from the top down, so running one cell runs those above it too. */
  const run = async (upTo?: string, cells = now.current.cells) => {
    stop.current?.(); const code = cells.filter(c => c.kind === 'CODE'), end = upTo ? code.findIndex(c => c.id === upTo) + 1 : code.length, go = code.slice(0, end).filter(c => c.text.trim()); if (!go.length) return;
    setSay(''); setBusy(new Set(go.map(c => c.id))); outs.current = {}; const src = go.map(c => c.text).join('\n'), around: Around = { data: {}, sheets: {} };
    for (const n of sheetNames(src)) { const cells_ = sheet?.(n); if (cells_) around.sheets[n] = cells_; }
    const names = dataNames(src); if (names.length && now.current.project) try { around.data = await liveReadings(now.current.project.id, names); } catch (e: any) { setBusy(new Set()); setSay(e?.message || 'The live readings could not be loaded.'); return; }
    let dead = false; const halt = runBlock(go, around, { cell: (id, out, t) => { if (dead) return; outs.current[id] = out; setMs(m => ({ ...m, [id]: t })); setBusy(b => { const n = new Set(b); n.delete(id); return n; }); }, done: why => { if (dead) return; stop.current = null; setBusy(new Set()); if (why) setSay(why);
      const got = outs.current; now.current = { ...now.current, cells: now.current.cells.map(c => (got[c.id] ? { ...c, out: got[c.id] } : go.some(g => g.id === c.id) ? { ...c, out: undefined } : c)) }; onChange({ cells: now.current.cells, ranAt: Date.now() });
      const n = next.current; next.current = null; if (n && !why) void run(n); } });
    stop.current = () => { dead = true; halt(); stop.current = null; setBusy(new Set()); };
  };
  /** While a slider moves, one run follows another; steps in between are skipped. */
  const live = (id: string) => { if (stop.current) next.current = id; else void run(id); };
  useEffect(() => { if (runAt) void run(); }, [runAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = (x: Example) => { const cells = x.cells(), keep = now.current.cells.filter(c => c.text.trim()); write([...keep, ...cells]); setPick(false); void run(undefined, [...keep, ...cells]); };
  /** What was just added is often below the fold. */
  const root = useRef<HTMLDivElement>(null), show = (id: string) => setTimeout(() => root.current?.querySelector(`[data-cell="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  const use = (code: string) => { const c = codeCell(code), keep = now.current.cells.filter(x => x.text.trim()); write([...keep, c]); setPick(false); void run(undefined, [...keep, c]); show(c.id); };
  const add = (after: number, c: TelaComputeCell) => write([...now.current.cells.slice(0, after + 1), c, ...now.current.cells.slice(after + 1)]);
  const move = (i: number, d: number) => { const c = [...now.current.cells]; [c[i], c[i + d]] = [c[i + d], c[i]]; write(c); };
  const names = useMemo(() => (help ? functionNames() : []), [help]), hits = q ? names.filter(n => n.includes(q.toLowerCase())) : names, empty = device.cells.every(c => !c.text.trim());
  return <div ref={root} className={bare ? 'cx-page' : 'cx cx-page'}>
    {!readOnly && !bare && <div className="cx-bar"><span style={{ color: 'var(--cx-dim)', fontSize: 14 }}>{device.project ? `Live readings from ${device.project.title}` : 'Shift + Enter runs a cell'}</span>
      <button type="button" className="cx-btn cx-bare" aria-expanded={help} onClick={() => setHelp(!help)}>Functions</button><button type="button" className="cx-btn cx-bare" aria-expanded={pick} onClick={() => setPick(!pick)}>Templates</button>
      {busy.size ? <button type="button" className="cx-btn" onClick={() => stop.current?.()}>Stop</button> : <button type="button" className="cx-btn cx-main" disabled={empty} onClick={() => void run()}>Run all</button>}</div>}
    {say && <p className="cx-bad" role="status" style={{ marginBottom: 12 }}>{say}</p>}
    {!readOnly && help && <div className="cx-help"><input aria-label="Find a function" placeholder="Find a function" value={q} onChange={e => setQ(e.target.value)} />
      <ul>{START.filter(s => !q || s.join(' ').toLowerCase().includes(q.toLowerCase())).map(([c, d]) => <li key={c}><code>{c}</code> <span style={{ color: 'var(--cx-dim)' }}>{d}</span></li>)}<li>{hits.length.toLocaleString()} functions, shared with Sheets: <code>{hits.slice(0, 160).join(', ')}{hits.length > 160 ? ' …' : ''}</code></li></ul></div>}
    {!readOnly && !bare && (pick || empty) && <TemplatePicker onPick={t => use(t.code)} />}
    {!readOnly && !bare && (pick || empty) && <h4 className="cx-h">Worked examples</h4>}
    {!readOnly && !bare && (pick || empty) && <div className="cx-pick" role="group" aria-label="Worked examples">{EXAMPLES.map(x => <button type="button" key={x.id} onClick={() => start(x)}><b>{x.title}</b><span>{x.line}</span></button>)}</div>}
    {device.cells.map((c, i) => { const card = c.kind === 'CODE' ? readCard(c.text) : null, code = !card || open.has(c.id); const err = c.out?.find(o => o.kind === 'error') as Extract<Output, { kind: 'error' }> | undefined; return <section className="cx-cell" key={c.id} data-cell={c.id} aria-label={card?.title ? card.title : c.kind === 'CODE' ? `Cell ${i + 1}` : 'Note'}>
      {card && <CardForm card={card} cell={c.id} readOnly={readOnly} onSet={(k, v) => { const text = setInput(now.current.cells.find(x => x.id === c.id)!.text, k, v); if (text !== c.text) { edit(c.id, text); live(c.id); } }} />}
      {!code ? null : c.kind === 'NOTE' ? (readOnly ? <p className="cx-words" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{c.text}</p> : <textarea className="cx-words" aria-label="Note" placeholder="Write a note" value={c.text} rows={Math.max(1, Math.ceil(c.text.length / 90) + (c.text.match(/\n/g)?.length ?? 0))} onChange={e => edit(c.id, e.target.value)} />)
        : readOnly ? <div className="cx-edit"><pre>{c.text.split('\n').map((l, k) => <React.Fragment key={k}><span className="cx-n">{k + 1}</span>{paint(l)}{'\n'}</React.Fragment>)}</pre></div>
        : <Editor text={c.text} bad={err?.line} label={`Cell ${i + 1}`} onText={t => edit(c.id, t)} onRun={() => void run(c.id)} />}
      {!readOnly && <div className="cx-tools">
        {card && <button type="button" className="cx-btn cx-bare" aria-expanded={code} onClick={() => setOpen(s => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n; })}>{code ? 'Hide the code' : 'Show the code'}</button>}
        {c.kind === 'CODE' && code && <button type="button" className="cx-btn cx-bare" style={{ color: 'var(--cx-ink)' }} onClick={() => void run(c.id)}>{busy.has(c.id) ? 'Running…' : 'Run'}</button>}
        {!bare && <><button type="button" className="cx-btn cx-bare" onClick={() => add(i, codeCell())}>Add a cell</button><button type="button" className="cx-btn cx-bare" onClick={() => add(i, noteCell())}>Add a note</button></>}
        {i > 0 && <button type="button" className="cx-btn cx-bare" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>}{i < device.cells.length - 1 && <button type="button" className="cx-btn cx-bare" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>}
        {device.cells.length > 1 && <button type="button" className="cx-btn cx-bare" onClick={() => write(device.cells.filter(x => x.id !== c.id))}>Remove</button>}
        {c.kind === 'CODE' && code && c.out && ms[c.id] !== undefined && <small>{ms[c.id] < 1000 ? `${ms[c.id]} ms` : `${(ms[c.id] / 1000).toFixed(1)} s`}</small>}</div>}
      {!!c.out?.length && <div className={card ? 'cx-out cx-answers' : 'cx-out'} style={{ opacity: busy.has(c.id) && !card ? 0.5 : 1 }}>{c.out.map((o, k) => <Answer key={k} o={o} named={card?.answers} />)}</div>}
      {card && /\b(calibrate|dateorder|ringdate|sumdates)\(/.test(c.text) && <p className="cx-from">Curves: IntCal20, SHCal20 and Marine20 (Radiocarbon 62, 2020)</p>}
      {err && card && !code && <p style={{ color: 'var(--cx-dim)', margin: '6px 0 0' }}>Change the numbers, or show the code to look at line {err.line}.</p>}
    </section>; })}
  </div>;
};
const START: [string, string][] = [
  ['x = [1 2 3; 4 5 6]', 'a table of numbers'], ['x(2, :)', 'its second row'], ['A \\ b', 'solve equations'], ['y = x.^2', 'every number squared'], ['plot(x, y)', 'draw a line'], ['f = @(t) sin(t)', 'make a function'], ['integral(f, 0, pi)', 'area under a curve'], ['ode45(@(t, y) -y, [0 5], 1)', 'solve a rate equation'], ['fzero(f, 3)', 'where it crosses zero'], ['polyfit(x, y, 1)', 'fit a line'],
  ["data('Gauge 3').v", 'live readings from the research project'], ["sheet('Sheet 1', 'A1:B10')", 'numbers from a sheet in this document'], ['bridge(span=48, load=40)', 'Plajah Build’s bridge solver'], ['tower(storeys=12, quake=0.2)', 'Plajah Build’s tower in an earthquake'], ["simulate('bridge')", 'a 3D simulation: bridge, tower, circuit, fabric or brakes'], ['x = 5;', 'the ; keeps the answer quiet'],
];
export default TelaCompute;
