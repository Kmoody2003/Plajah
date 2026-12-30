// Tools that put something into the text: sources, equations and symbols. They stay open beside the page while you write.
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { STYLES, styleOf } from '../../../services/museion/cite';
import { fullRef, inText, mergeRefs, readRefs, type Ref } from '../../../services/museion/refs';
import { equationHtml, strip } from '../../../services/tela/equation';
import { matching } from '../writer/CiteAs';

export interface CitePanelProps { refs: Ref[]; /** the project's own list, when this document belongs to one */ project: Ref[]; used: string[]; style: string; hasList: boolean; look?: string; onStyle: (id: string) => void; onCite: (r: Ref) => boolean; onAdd: (r: Ref[]) => void; onRemove: (key: string) => void; onList: () => void; readOnly?: boolean }
export const CitePanel: React.FC<CitePanelProps> = ({ refs, project, used, style, hasList, look = '', onStyle, onCite, onAdd, onRemove, onList, readOnly }) => {
  const [q, setQ] = useState(look), [found, setFound] = useState<Ref[] | null>(null), [busy, setBusy] = useState(false), [say, setSay] = useState(''), all = useMemo(() => mergeRefs(refs, project).all as Ref[], [refs, project]), words = useDeferredValue(q.trim()), here = useMemo(() => (words ? matching(all, words, 40) : all.slice(0, 200)), [all, words]);
  const search = async (t = q.trim()) => { if (!t) return; setBusy(true); setSay(''); setFound(null); try { const { lookUp } = await import('../../../services/museion/lookup'); setFound(await lookUp(t)); } catch (e) { setSay(e instanceof TypeError ? 'The paper index could not be reached. Check your connection.' : (e as Error).message); } setBusy(false); };
  useEffect(() => { if (look) { setQ(look); void search(look); } }, [look]);
  const put = (r: Ref) => setSay(onCite(r) ? `Cited ${inText(r)}.` : 'Click in your text where the citation goes, then press Cite.');
  const load = async (f?: File) => { if (!f) return; try { const r = readRefs(await f.text()); if (!r.length) throw new Error(); onAdd(r); setSay(`${r.length} source${r.length > 1 ? 's' : ''} read from ${f.name}.`); } catch { setSay('That file has no sources this can read. Export BibTeX (.bib) or RIS (.ris) from your reference manager.'); } };
  const line = (r: Ref, own: boolean) => <li key={`${own}${r.key}${r.doi ?? ''}`}><div><b>{inText(r)}</b><span>{r.title}{r.journal ? `. ${r.journal}` : ''}{own && used.includes(r.key) ? '. Cited here' : ''}</span></div><button type="button" className="tt-act" disabled={readOnly} onClick={() => put(r)} aria-label={`Cite ${inText(r)}`}>Cite</button>{own && refs.some(x => x.key === r.key) && !used.includes(r.key) && <button type="button" className="tt-act" style={{ padding: '0 9px' }} aria-label={`Remove ${inText(r)} from the list`} disabled={readOnly} onClick={() => onRemove(r.key)}><Trash2 size={14} /></button>}</li>;
  return <>
    <p>While you write, type <b>@</b> and a name to cite without leaving the line.</p>
    <form className="tt-line" onSubmit={e => { e.preventDefault(); void search(); }}><input data-first className="tt-field" style={{ flex: 1, minWidth: 160 }} type="search" aria-label="Author, title or DOI" placeholder="Author, title or DOI" value={q} onChange={e => { setQ(e.target.value); setFound(null); }} /><button className="tt-act main" disabled={busy || !q.trim()}>{busy ? 'Searching…' : 'Search papers'}</button></form>
    <p role="status">{say}</p>
    {found && <section aria-label="Published papers"><h3>Published papers</h3>{found.length ? <ul className="tt-list">{found.map(r => line(r, false))}</ul> : <p>Nothing published matches. Check the spelling, or paste the DOI.</p>}</section>}
    <section aria-label="Your sources"><h3>Your sources</h3>{here.length ? <ul className="tt-list">{here.map(r => line(r, true))}</ul> : <p>{words ? 'None of your sources match. Search papers to find it.' : 'None yet. Search above, or bring in the list you already have.'}</p>}</section>
    <label className="tt-label" htmlFor="tt-style">Citation style</label><select id="tt-style" className="tt-field" value={styleOf(style).id} disabled={readOnly} onChange={e => onStyle(e.target.value)}>{STYLES.map(s => <option key={s.id} value={s.id}>{s.name}: {s.used}</option>)}</select>
    <div className="tt-line" style={{ marginTop: 14 }}><button type="button" className="tt-act" onClick={onList} disabled={hasList || readOnly}>{hasList ? 'Reference list is on the page' : 'Add the reference list'}</button><label className="tt-act" style={{ display: 'inline-flex', alignItems: 'center' }}>Bring in .bib or .ris<input type="file" accept=".bib,.ris,.txt" className="sr-only" disabled={readOnly} onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} /></label></div>
    {!!all.length && <details style={{ marginTop: 14 }}><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Full details</summary><ul className="tt-list">{here.slice(0, 50).map(r => <li key={r.key}><div><span>{fullRef(r)}</span></div></li>)}</ul></details>}
  </>;
};

const PARTS: [string, string, string][] = [['Fraction', '\\frac{a}{b}', 'a/b'], ['Power', 'x^{2}', 'x²'], ['Index', 'x_{i}', 'xᵢ'], ['Root', '\\sqrt{x}', '√x'], ['Sum', '\\sum_{i=1}^{n} x_i', '∑'], ['Integral', '\\int_{0}^{1} f(x) dx', '∫'], ['Limit', '\\lim_{x \\to 0} f(x)', 'lim'], ['Derivative', '\\frac{dy}{dx}', 'dy/dx'], ['Partial', '\\frac{\\partial f}{\\partial x}', '∂'], ['Mean', '\\bar{x}', 'x̄'], ['Vector', '\\vec{v}', 'v⃗'], ['Matrix', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '[ ]']];
const Katex = React.lazy(() => import('../../labs/Katex'));
export const EquationPanel: React.FC<{ start?: string; editing?: boolean; onPut: (src: string) => boolean; onSolve?: (src: string) => void }> = ({ start = '', editing, onPut, onSolve }) => {
  const [t, setT] = useState(start), [say, setSay] = useState(''), box = React.useRef<HTMLTextAreaElement>(null), src = useDeferredValue(t), eq = useMemo(() => equationHtml(src), [src]); useEffect(() => setT(start), [start]);
  const add = (s: string) => { const el = box.current!, a = el.selectionStart, b = el.selectionEnd, n = t.slice(0, a) + s + t.slice(b); setT(n); requestAnimationFrame(() => { el.focus(); const i = s.indexOf('{'), at = i >= 0 && s.indexOf('}', i) > i && !s.includes('begin') ? [a + i + 1, a + s.indexOf('}', i)] : [a + s.length, a + s.length]; el.setSelectionRange(at[0], at[1]); }); };
  const put = () => { if (!strip(t)) return; setSay(!equationHtml(t) ? 'This can’t be written in a line of text yet. Check that every bracket is closed.' : onPut(strip(t)) ? (editing ? 'Changed.' : 'Placed.') : 'Click in your text where it goes, then try again.'); };
  return <>
    <div className="tt-keys" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))' }}>{PARTS.map(([n, s, w]) => <button type="button" key={n} title={n} aria-label={n} onClick={() => add(s)} style={{ fontSize: 16 }}>{w}</button>)}</div>
    <label className="tt-label" htmlFor="tt-eq">Equation (LaTeX)</label><textarea data-first ref={box} id="tt-eq" className="tt-field" rows={3} spellCheck={false} value={t} placeholder="E = mc^2" onChange={e => { setT(e.target.value); setSay(''); }} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); put(); } }} />
    <div className="tt-show" aria-label="How it will look">{!strip(src) ? <span style={{ fontSize: 15, color: '#5d5568' }}>It shows here as you type.</span> : eq && !eq.flat ? <span dangerouslySetInnerHTML={{ __html: eq.html }} /> : <Katex latex={strip(src)} />}</div>
    {!!strip(src) && eq?.flat && <p>In your text it is written along the line: <span dangerouslySetInnerHTML={{ __html: eq.html.replace(/\u2028/g, '<br>') }} />. Saved as LaTeX, it is set in full, as shown above.</p>}
    <div className="tt-line"><button type="button" className="tt-act main" disabled={!strip(t)} onClick={put}>{editing ? 'Change it' : 'Put in the text'}</button>{onSolve && <button type="button" className="tt-act" onClick={() => onSolve(strip(t))}>Solve it</button>}</div>
    <p role="status">{say}</p><p>Saving as LaTeX keeps the equation exactly as you typed it. Put the caret in an equation and open this to change it.</p>
  </>;
};

const SYMBOLS: [string, string][] = [['Greek', 'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩ'], ['Maths', '±×÷·−≠≈≡≤≥≪≫∝∞√∑∏∫∂∇∈∉⊂⊆∪∩∅∀∃¬∧∨⟨⟩'], ['Arrows', '→←↔⇒⇐⇔↑↓⇌↦'], ['Units', '°µΩÅ℃℉‰′″ℓ'], ['Raised and lowered', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉₊₋'], ['Letters', 'ℝℕℤℚℂℏℵ♀♂†‡§¶©']];
export const SymbolsPanel: React.FC<{ onPut: (s: string) => boolean }> = ({ onPut }) => { const [say, setSay] = useState(''); return <><p>Each one goes in at the caret.</p><p role="status">{say}</p>{SYMBOLS.map(([n, s]) => <section key={n} aria-label={n}><h3>{n}</h3><div className="tt-keys">{[...s].map(c => <button type="button" key={c} aria-label={`Insert ${c}`} onClick={() => setSay(onPut(c) ? '' : 'Click in your text first.')}>{c}</button>)}</div></section>)}</>; };
