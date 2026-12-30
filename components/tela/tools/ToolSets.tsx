// The tools for what someone is making. One quiet row above the page: it asks once, then holds only that subject's tools.
// Everything else Tutto can do is one click away in the full list, and never in the way.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Atom, BarChart3, BookOpen, Blocks, Bot, Boxes, Calculator, ChevronDown, CircleHelp, CircuitBoard, Code2, Dna, Feather, FileCode2, FileText, FlaskConical, FormInput, GraduationCap, Grid3X3, Image as ImageIcon, LayoutTemplate, Library, Music2, Omega, Quote, Search, Shapes, ShieldCheck, Sigma, SquareFunction, StickyNote, Users, X } from 'lucide-react';
import { TOOL_NAMES, TOOL_SET, TOOL_SETS, type Guess, type ToolId, type ToolSetId } from '../../../services/tela/toolSets';
import './tools.css';

const ICON: Record<ToolId, typeof Atom> = { spreadsheet: Grid3X3, chart: BarChart3, form: FormInput, notes: StickyNote, templates: LayoutTemplate, screenplay: FileText, lyrics: Music2, poetry: Feather, comic: BookOpen, design: Shapes, question: CircleHelp, lessons: GraduationCap, cite: Quote, latex: FileCode2, stats: FlaskConical, sample: Users, refcheck: ShieldCheck, pictures: ImageIcon, ailabel: Bot, equation: Sigma, solve: SquareFunction, symbols: Omega, formulas: Atom, python: Code2, sequence: Dna, blocks: Blocks, assembly: Boxes, circuit: CircuitBoard, compute: Calculator, library: Library };
export type RunTools = Partial<Record<ToolId, () => void>>;
export interface SubjectState { set: ToolSetId | null; ask: Guess | null; auto: boolean; hidden: boolean }
export const setName = (s: ToolSetId | null) => (s ? TOOL_SET[s].name : null);
const Tool: React.FC<{ id: ToolId; run: RunTools }> = ({ id, run }) => { const I = ICON[id]; return run[id] ? <button type="button" className="tt-btn" title={TOOL_NAMES[id][1]} data-testid={`tool-${id}`} onClick={run[id]}><I aria-hidden />{TOOL_NAMES[id][0]}</button> : null; };

/** As many tools as the width holds, most useful first. The rest wait under More, so nothing is ever cut in half. */
const Fits: React.FC<{ scroll?: boolean; children: React.ReactNode }> = ({ scroll, children }) => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = box.current; if (!el || scroll) return; const fit = () => { const b = [...el.children] as HTMLElement[], top = b[0]?.offsetTop ?? 0; b.forEach((x, i) => { x.style.visibility = x.offsetTop > top + 4 || i > 6 ? 'hidden' : ''; }); }; fit(); const r = new ResizeObserver(fit); r.observe(el); return () => r.disconnect(); });
  return <div ref={box} className={scroll ? 'tt-slide' : 'tt-fits'}>{children}</div>;
};
/** Arrow keys move along the row; Tab leaves it. */
const along = (e: React.KeyboardEvent<HTMLElement>) => { if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return; const b = [...e.currentTarget.querySelectorAll<HTMLElement>('button')].filter(x => x.style.visibility !== 'hidden'), i = b.indexOf(document.activeElement as HTMLElement); if (i < 0) return; e.preventDefault(); b[e.key === 'Home' ? 0 : e.key === 'End' ? b.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + b.length) % b.length].focus(); };

export const SubjectRow: React.FC<{ s: SubjectState; run: RunTools; compact?: boolean; onChoose: (s: ToolSetId | 'none') => void; onAll: () => void }> = ({ s, run, compact, onChoose, onAll }) => {
  if (s.hidden || (compact && !s.set && !s.ask)) return null;
  if (s.set) { const set = TOOL_SET[s.set], have = set.tools.filter(t => run[t]); return <div className="tt-row" role="toolbar" aria-label={`${set.name} tools`} onKeyDown={along} data-testid="subject-row">
    <button type="button" className="tt-btn on" onClick={onAll} title={s.auto && s.ask ? `Shown because ${s.ask.because}. Click to change.` : 'Change what this page is for'} aria-haspopup="dialog">{set.name}<ChevronDown aria-hidden /></button><span className="tt-sep" />
    <Fits key={set.id} scroll={compact}>{have.map(t => <Tool key={t} id={t} run={run} />)}</Fits>
    <button type="button" className="tt-btn end" onClick={onAll} aria-haspopup="dialog" data-testid="subject-more">More</button></div>; }
  if (s.ask) { const set = TOOL_SET[s.ask.set]; return <div className="tt-row" role="status" data-testid="subject-ask"><p><b>This looks like {set.id === 'everyday' ? 'everyday writing' : set.name.toLowerCase()}</b>{compact ? '.' : `: ${s.ask.because}.`}</p><button type="button" className="tt-btn go" onClick={() => onChoose(set.id)}>Show {set.name.toLowerCase()} tools</button><button type="button" className="tt-btn" onClick={() => onChoose('none')}>Not now</button></div>; }
  return <div className="tt-row" role="toolbar" aria-label="What are you making?" onKeyDown={along} data-testid="subject-row"><p><b>What are you making?</b></p>{TOOL_SETS.map(x => <button type="button" key={x.id} className="tt-btn" title={x.says} onClick={() => onChoose(x.id)}>{x.name}</button>)}<button type="button" className="tt-btn end" aria-label="Hide this row" title="Hide this row. Your subject’s tools stay in the Tools panel." onClick={() => onChoose('none')}><X aria-hidden /></button></div>;
};

/** The same choice in the side panel, under Screenplay and Interactive question. */
export const SubjectChips: React.FC<{ set: ToolSetId | null; onChoose: (s: ToolSetId | 'none') => void }> = ({ set, onChoose }) => <div className="tt-chips" role="group" aria-label="Tools for your subject">{TOOL_SETS.map(x => <button type="button" key={x.id} title={x.says} aria-pressed={x.id === set} onClick={() => onChoose(x.id === set ? 'none' : x.id)}>{x.name}</button>)}</div>;

/** Every tool, by subject, with a search. The one place that shows how much is here. */
export const AllTools: React.FC<{ set: ToolSetId | null; run: RunTools; onChoose: (s: ToolSetId) => void; onClose: () => void }> = ({ set, run, onChoose, onClose }) => {
  const [q, setQ] = useState(''), box = useRef<HTMLDivElement>(null), find = q.trim().toLowerCase();
  useEffect(() => { const was = document.activeElement as HTMLElement | null, el = box.current!; if (window.innerWidth > 1023) el.querySelector('input')?.focus(); else el.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } if (e.key === 'Tab') { const f = [...el.querySelectorAll<HTMLElement>('button,input')], a = f[0], z = f.at(-1)!; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } }; el.addEventListener('keydown', key); return () => { el.removeEventListener('keydown', key); was?.focus?.({ preventScroll: true }); }; }, []);
  const groups = useMemo(() => { if (find) { const hit = (Object.keys(TOOL_NAMES) as ToolId[]).filter(t => run[t] && find.split(/\s+/).every(w => `${TOOL_NAMES[t].join(' ')} ${TOOL_SETS.filter(s => s.tools.includes(t)).map(s => `${s.name} ${s.says}`).join(' ')}`.toLowerCase().includes(w))); return [{ id: null, name: '', says: '', tools: hit }]; } const s = TOOL_SETS.filter(x => x.id === set), rest = TOOL_SETS.filter(x => x.id !== set); return [...s, ...rest]; }, [find, set, run]);
  return createPortal(<div className="tt-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={box} className="tt-win tt-all" role="dialog" aria-modal="true" aria-label="All tools" tabIndex={-1} data-testid="all-tools">
    <header><h2>Everything on one page</h2><button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
    <div className="tt-body"><p>Words, numbers, code, drawings and live models all live in the same document. Pick what you are making and its tools stay above the page.</p>
      <div className="tt-line" style={{ margin: '12px 0' }}><label style={{ position: 'relative', flex: 1, minWidth: 200 }}><Search size={16} aria-hidden style={{ position: 'absolute', left: 12, top: 13, opacity: .7 }} /><input className="tt-field" style={{ paddingLeft: 36 }} type="search" placeholder="Find a tool" aria-label="Find a tool" value={q} onChange={e => setQ(e.target.value)} /></label></div>
      {groups.map(g => <section key={g.id ?? 'found'} aria-label={g.name || 'Found'}>{g.id && <div className="tt-line"><h3 style={{ margin: 0 }}>{g.name}</h3><span style={{ color: 'rgba(255,255,255,.7)', flex: 1 }}>{g.says}</span>{g.id === set ? <span style={{ color: '#D0BCFF', fontWeight: 600 }}>On this page</span> : <button type="button" className="tt-act" onClick={() => { onChoose(g.id!); onClose(); }}>Use for this page</button>}</div>}
        <div className="tt-kinds">{g.tools.filter(t => run[t]).map(t => { const I = ICON[t]; return <button type="button" key={t} onClick={() => { onClose(); run[t]!(); }}><i><I aria-hidden /></i><b>{TOOL_NAMES[t][0]}</b><span>{TOOL_NAMES[t][1]}</span></button>; })}</div>{!g.tools.length && <p>Nothing matches. Try another word.</p>}</section>)}
    </div></div></div>, document.body);
};
