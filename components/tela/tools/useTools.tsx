// Joins the subject tools to an open document: which set shows, what each tool does here, and the windows they open.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TelaComputeCell, TelaDoc, TelaWriterDevice } from '../../../types';
import type { TelaOp } from '../telaOps';
import { auth } from '../../../services/firebase';
import { choose, decide, guessSet, pageOf, type Guess, type ToolId, type ToolSetId } from '../../../services/tela/toolSets';
import { accountPrefs, joinPrefs, keepLocal, localPrefs, saveAccount } from '../../../services/tela/toolSetPrefs';
import { addList, cite, hasList, setRefs, keysIn, setStyle, sourcesOf, tidy, type Change } from '../../../services/tela/citations';
import { equationAt, equationRuns, putRuns } from '../../../services/tela/equation';
import { mergeRefs, type Ref } from '../../../services/museion/refs';
import type { AiWork } from '../../../services/museion/aiwork';
import { codeCell, noteCell } from '../../../services/compute/block';
import { launchBuild } from '../../../services/build/launch';
import { openInBuild } from '../../drawings/DrawingViewer';
import { insertText, paragraphText, type TextStory } from '../../../services/text';
import { storyDiff } from '../../../services/text/document/ops';
import { writerDocumentOf } from '../writer/writerModel';
import { isJournal, loadStyle, openStyle } from '../../../services/museion/styles';
import { lastCaret, sendCaret } from '../writer/caret';
import { askedFor, type SourceHost } from '../writer/CiteAs';
import { AllTools, SubjectChips, SubjectRow, type RunTools } from './ToolSets';
import { ToolWindow } from './ToolWindow';

const PagePanels = () => import('./PagePanels'), CitePanel = React.lazy(() => PagePanels().then(m => ({ default: m.CitePanel }))), EquationPanel = React.lazy(() => PagePanels().then(m => ({ default: m.EquationPanel }))), SymbolsPanel = React.lazy(() => PagePanels().then(m => ({ default: m.SymbolsPanel }))), AiPanel = React.lazy(() => import('./AiPanel').then(m => ({ default: m.AiPanel })));
const StatsDesk = React.lazy(() => import('../../museion/stats/StatsDesk')), SampleSize = React.lazy(() => import('../../museion/stats/SampleSize')), Desk = React.lazy(() => import('../../museion/research/IntegrityDesk')), ImageCheck = React.lazy(() => import('../../museion/workspace/ImageCheck').then(m => ({ default: m.ImageCheck }))), Picker = React.lazy(() => import('../compute/TemplatePicker').then(m => ({ default: m.TemplatePicker }))), Algebra = React.lazy(() => import('../compute/AlgebraDesk')), Sequences = React.lazy(() => import('../../museion/files/SequenceView').then(m => ({ default: m.SequenceDesk }))), Drawings = React.lazy(() => import('../../drawings/DrawingsLibrary').then(m => ({ default: m.DrawingsLibrary })));
type Win = 'cite' | 'equation' | 'symbols' | 'ailabel' | 'stats' | 'sample' | 'refcheck' | 'pictures' | 'formulas' | 'solve' | 'sequence' | 'library';
const WIN: Record<Win, [title: string, wide?: boolean]> = { cite: ['Cite'], equation: ['Equation'], symbols: ['Symbols'], ailabel: ['AI statement'], stats: ['Test and fit', true], sample: ['Sample size', true], refcheck: ['Check references', true], pictures: ['Check pictures', true], formulas: ['Formulas'], solve: ['Solve', true], sequence: ['DNA and sequences', true], library: ['Drawings', true] };
const FIELD: Partial<Record<ToolSetId, string>> = { maths: 'mathematics', engineering: 'engineering' };
const storyOf = (d: TelaWriterDevice): TextStory => writerDocumentOf(d).story;
/** Documents made in a Museion project carry the project in their id. */
export const projectOf = (docId?: string) => /^tela_(?:paper|page|board|compute)_(.+)_[a-z0-9]+$/.exec(docId ?? '')?.[1];

export interface ToolsHost { doc: TelaDoc | null; docRef: React.RefObject<TelaDoc | null>; dispatch: (op: TelaOp) => void; /** writing, numbers or maths is on screen */ onPage: boolean; compact: boolean; readOnly: boolean; others: RunTools; compute: (cells: TelaComputeCell[] | undefined, name: string) => void; saveLatex: () => void; leave: () => Promise<unknown> }
export function useTools({ doc, docRef, dispatch, onPage, compact, readOnly, others, compute, saveLatex, leave }: ToolsHost) {
  const id = doc?.id ?? '', [prefs, setPrefs] = useState(localPrefs), [guess, setGuess] = useState<Guess | null>(null), [all, setAll] = useState(false), [win, setWin] = useState<Win | null>(null), [look, setLook] = useState(''), [solving, setSolving] = useState(''), [editing, setEditing] = useState<{ src: string } | null>(null), [project, setProject] = useState<{ refs: Ref[]; ai: AiWork[] }>({ refs: [], ai: [] });
  useEffect(() => auth?.onAuthStateChanged?.(u => { if (u) void accountPrefs(u.uid).then(a => { const here = localPrefs(), both = a ? joinPrefs(a, here) : here; setPrefs(both); keepLocal(both); if (Object.keys(here.docs).length && JSON.stringify(a) !== JSON.stringify(both)) void saveAccount(u.uid, both); }); }), []);
  useEffect(() => { setWin(null); setAll(false); setGuess(null); const pid = projectOf(id); setProject({ refs: [], ai: [] }); if (!pid) return; let on = true; void import('../../../services/museion/client').then(async ({ museionApi }) => { const [r, p] = await Promise.all([museionApi.refs(pid).then(x => JSON.parse(x.text || '[]') as Ref[], () => []), museionApi.project(pid).then(x => ((x.project as { ai?: AiWork[] }).ai ?? []), () => [])]); if (on) setProject({ refs: r, ai: p }); }).catch(() => {}); return () => { on = false; }; }, [id]);
  // Read after a pause in the writing, and only while there is a question to answer.
  const chosen = prefs.docs[id]; useEffect(() => { if (!doc || chosen || !onPage) return; const t = setTimeout(() => setGuess(g => { const n = guessSet(pageOf(doc)); return g && n && g.set === n.set && g.sure === n.sure ? g : n; }), 1200); return () => clearTimeout(t); }, [doc, chosen, onPage]);
  const pick = useCallback((s: ToolSetId | 'none') => setPrefs(p => { const n = choose(p, id, s); keepLocal(n); const u = auth?.currentUser?.uid; if (u) void saveAccount(u, n); return n; }), [id]), state = useMemo(() => decide(prefs, id, guess), [prefs, id, guess]);

  // ── Sources ──
  const go = useCallback((c: Change) => { if (!c.op) return; dispatch(c.op); if (c.caret && c.deviceId) sendCaret(c.deviceId, c.caret); }, [dispatch]);
  const spot = useCallback(() => { const d = docRef.current, c = lastCaret(), w = c && d?.devices[c.deviceId]; if (!d || d.locked || !c || w?.type !== 'WRITER') return null; const s = storyOf(w), p = s.paragraphs.find(x => x.id === c.range.focus.paragraphId); return p && !p.table ? { d, w, s, at: { paragraphId: p.id, offset: Math.min(c.range.focus.offset, p.runs.reduce((n, r) => n + r.text.length, 0)) } } : null; }, [docRef]);
  const citeHere = useCallback((r: Ref, where?: { deviceId: string; at: { paragraphId: string; offset: number }; cut: number }) => { const d = docRef.current, x = where ?? (() => { const s = spot(); return s && { deviceId: s.w.id, at: s.at, cut: askedFor(s.s, s.at)?.cut ?? 0 }; })(); if (!d || !x) return false; go(cite(d, storyOf, [r], x)); return true; }, [docRef, go, spot]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); useEffect(() => { if (!doc?.sources || readOnly) return; timer.current = setTimeout(() => { const d = docRef.current; if (d) go(tidy(d, storyOf)); }, 900); return () => { if (timer.current) clearTimeout(timer.current); }; }, [doc, readOnly, docRef, go]);
  // A journal's own style is fetched when the document opens. Until it is here, the citations keep the words they have.
  const styleId = doc?.sources?.style, styleFile = doc?.sources?.styleFile, [styleState, setStyleState] = useState(''); useEffect(() => { setStyleState(''); if (!isJournal(styleId) || openStyle(styleId)) return; let on = true; setStyleState('Getting the journal’s style…'); loadStyle(styleId!, styleFile).then(() => { if (!on) return; setStyleState(''); const d = docRef.current; if (d && !readOnly) go(tidy(d, storyOf)); }, e => { if (on) setStyleState(`${(e as Error).message} Your citations keep their words until then.`); }); return () => { on = false; }; }, [styleId, styleFile, readOnly, docRef, go]);
  const open = useCallback((w: Win) => { setAll(false); if (w === 'equation') { const s = spot(), e = s && equationAt(s.s, s.at); setEditing(e ? { src: e.src } : null); } if (w === 'cite') setLook(''); setWin(w); }, [spot]);
  const src = sourcesOf(doc), refs = useMemo(() => mergeRefs(src.refs, project.refs).all as Ref[], [src.refs, project.refs]), scholarly = state.set === 'research' || state.set === 'science' || state.set === 'maths' || src.refs.length > 0;
  const sources = useMemo<SourceHost | null>(() => (readOnly || (!refs.length && !scholarly) ? null : { refs, find: scholarly, put: (deviceId, at, cut, r) => { citeHere(r, { deviceId, at, cut }); }, look: w => { setLook(w); setWin('cite'); } }), [refs, readOnly, scholarly, citeHere]);

  // ── Into the text ──
  const write = useCallback((make: (s: TextStory, at: { paragraphId: string; offset: number }) => { story: TextStory; caret: { paragraphId: string; offset: number } }, label: string) => { const x = spot(); if (!x) return false; const r = make(x.s, x.at), ops = storyDiff({ kind: 'body' }, x.s, r.story); if (ops.length) dispatch({ type: 'WRITER_EDIT', deviceId: x.w.id, ops, label } as TelaOp); sendCaret(x.w.id, r.caret); return true; }, [spot, dispatch]);
  const putEquation = (tex: string) => { const runs = equationRuns(tex); return !!runs && write((s, at) => { const here = equationAt(s, at), p = s.paragraphs.find(x => x.id === at.paragraphId), before = p ? paragraphText(p).slice(0, at.offset) : ''; return putRuns(s, at, !here && /[^\s([{]$/.test(before) ? [{ text: ' ' } as typeof runs[number], ...runs] : runs, here ?? undefined); }, 'Equation'); };
  const run = useMemo<RunTools>(() => { const w = (x: Win) => () => open(x), out: RunTools = { ...others, stats: w('stats'), sample: w('sample'), refcheck: w('refcheck'), pictures: w('pictures'), sequence: w('sequence'), library: w('library'), latex: saveLatex, assembly: () => void leave().then(() => launchBuild({ room: 'cad', assembly: true })), circuit: () => void leave().then(() => launchBuild({ room: 'elec' })) }; if (readOnly) return { stats: out.stats, sample: out.sample, refcheck: out.refcheck, pictures: out.pictures, sequence: out.sequence, library: out.library, latex: out.latex };
    return { ...out, cite: w('cite'), equation: w('equation'), symbols: w('symbols'), ailabel: w('ailabel'), solve: w('solve'), formulas: w('formulas'), compute: () => compute(undefined, 'Compute'), python: () => compute([noteCell('Python runs here, in your browser. Switch any cell to R.'), codeCell("import numpy as np\nimport matplotlib.pyplot as plt\n\nx = np.linspace(0, 10, 200)\nplt.plot(x, np.sin(x) * np.exp(-x / 5))\nplt.show()", 'python')], 'Python'), blocks: () => void import('../../../services/compute/block').then(m => compute(m.EXAMPLES.find(e => e.id === 'diagram')?.cells(), 'Block diagram')) }; }, [others, open, readOnly, compute, saveLatex, leave]);

  const row = onPage && doc ? <SubjectRow s={state} run={run} compact={compact} onChoose={pick} onAll={() => setAll(true)} /> : null, chips = <SubjectChips set={state.set} onChoose={pick} />;
  const inside = (w: Win): React.ReactNode => { switch (w) {
    case 'cite': return <CitePanel refs={src.refs} project={project.refs} used={doc ? keysIn(doc, storyOf) : []} style={src.style} styleName={src.styleName} styleState={styleState} hasList={!!doc && hasList(doc, storyOf)} look={look} readOnly={readOnly} onCite={r => citeHere(r)} onStyle={async (s, name, own) => { try { if (isJournal(s)) await loadStyle(s, own ?? (s === src.style ? src.styleFile : undefined)); } catch (e) { return (e as Error).message; } const d = docRef.current; if (d) go(setStyle(d, storyOf, s, name, own)); return ''; }} onAdd={r => { const d = docRef.current; if (d) go(setRefs(d, storyOf, mergeRefs(sourcesOf(d).refs, r).all as Ref[])); }} onRemove={k => { const d = docRef.current; if (d) go(setRefs(d, storyOf, sourcesOf(d).refs.filter(r => r.key !== k))); }} onList={() => { const d = docRef.current; if (d) go(addList(d, storyOf)); }} />;
    case 'equation': return <EquationPanel start={editing?.src} editing={!!editing} onPut={putEquation} onSolve={t => { setSolving(t); setWin('solve'); }} />;
    case 'symbols': return <SymbolsPanel onPut={c => write((s, at) => insertText(s, at, c), 'Symbol')} />;
    case 'ailabel': return <AiPanel me={auth?.currentUser?.displayName ?? ''} known={project.ai} onPut={t => write((s, at) => insertText(s, at, t), 'AI statement')} />;
    case 'stats': return <div className="mu"><StatsDesk uid={auth?.currentUser?.uid} /></div>; case 'sample': return <div className="mu"><SampleSize /></div>;
    case 'refcheck': return <Desk signedIn={!!auth?.currentUser} onBack={() => setWin(null)} initialReferences={doc ? listLines(doc) : ''} />; case 'pictures': return <div className="mu"><ImageCheck /></div>;
    case 'formulas': return <div className="cx"><Picker field={FIELD[state.set!] ?? ''} onPick={t => { compute([codeCell(t.code)], t.title); setWin(null); }} /></div>;
    case 'solve': return <Algebra start={solving} onInsert={r => { if (!putEquation(r.latex)) write((s, at) => insertText(s, at, r.text), 'Algebra'); setWin(null); }} onKeep={c => { compute([codeCell(c)], 'Algebra'); setWin(null); }} />;
    case 'sequence': return <Sequences />; case 'library': return <div className="mu"><Drawings field={FIELD[state.set!] ?? 'default'} onUse={d => void leave().then(() => openInBuild(d))} /></div>;
  } };
  const windows = <>{all && <AllTools set={state.set} run={run} onChoose={pick} onClose={() => setAll(false)} />}{win && <ToolWindow key={win} title={WIN[win][0]} wide={WIN[win][1]} onClose={() => setWin(null)}>{inside(win)}</ToolWindow>}</>;
  return { row, chips, windows, sources, openAll: () => setAll(true), set: state.set };
}
/** The page's own reference list, ready for the checker. */
function listLines(d: TelaDoc): string { const w = Object.values(d.devices).filter((x): x is TelaWriterDevice => x.type === 'WRITER').map(storyOf), text = (p: TextStory['paragraphs'][number]) => p.runs.map(r => r.text).join('').trim(), ps = w.flatMap(s => s.paragraphs), made = ps.filter(p => p.runs.some(r => r.attrs?.refItem?.key)).map(text); if (made.length) return made.join('\n'); const i = ps.findIndex(p => /^(references|bibliography|works cited|literature cited)$/i.test(text(p))); return i < 0 ? '' : ps.slice(i + 1).map(text).filter(Boolean).join('\n').slice(0, 60_000); }
export type { ToolId };
