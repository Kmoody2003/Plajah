// Tools that put something into the text: sources, equations and symbols. They stay open beside the page while you write.
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { STYLES, styleOf } from '../../../services/museion/cite';
import { findStyles, isJournal } from '../../../services/museion/styles';
import type { StyleCard } from '../../../services/museion/styleShelf';
import { fullRef, inText, mergeRefs, readRefs, type Ref } from '../../../services/museion/refs';
import { equationHtml, strip } from '../../../services/tela/equation';
import { matching } from '../writer/CiteAs';

const HOW = { numbers: 'Numbers', names: 'Author and year', notes: 'Footnotes' } as const;
interface StyleProps { style: string; styleName?: string; /** a journal style on its way, or why it did not come */ styleState: string; readOnly?: boolean; /** says what went wrong, or nothing */ onStyle: (id: string, name?: string, own?: string) => Promise<string> }
/** Ten common styles in the list, and every journal a search away. */
const StylePicker: React.FC<StyleProps> = ({ style, styleName, styleState, readOnly, onStyle }) => {
  const [find, setFind] = useState(false), [q, setQ] = useState(''), [hits, setHits] = useState<StyleCard[] | null>(null), [say, setSay] = useState(''), [busy, setBusy] = useState(false), words = q.trim();
  useEffect(() => { setHits(null); setSay(''); if (!find || words.length < 2) return; let on = true; const t = setTimeout(() => { findStyles(words).then(r => { if (on) setHits(r); }, e => { if (on) setSay((e as Error).message); }); }, 280); return () => { on = false; clearTimeout(t); }; }, [find, words]);
  const take = async (id: string, name?: string, own?: string) => { setBusy(true); setSay(''); const no = await onStyle(id, name, own); setBusy(false); if (no) setSay(no); else { setFind(false); setQ(''); } };
  const file = async (f?: File) => { if (!f) return; if (f.size > 250_000) return setSay('That style file is too large. Files here can be up to 250 KB.'); try { const xml = await f.text(), { Csl } = await import('../../../services/museion/csl'), c = new Csl(xml); if (c.parent) { const id = /([a-z0-9-]+)$/.exec(c.parent)?.[1]; return id ? take(`csl:${id}`, c.title) : setSay('That file only points to another style. Search for the journal instead.'); } let h = 5381; for (const x of xml) h = ((h * 33) ^ x.codePointAt(0)!) >>> 0; await take(`csl:own-${h.toString(36)}`, c.title, xml); } catch { setSay('That is not a citation style file. Styles end in .csl.'); } };
  return <section aria-label="Citation style"><label className="tt-label" htmlFor="tt-style">Citation style</label>
    <select id="tt-style" className="tt-field" value={isJournal(style) ? style : styleOf(style).id} disabled={readOnly || busy} onChange={e => { if (e.target.value === 'more') setFind(true); else void take(e.target.value, isJournal(e.target.value) ? styleName : undefined); }}>{isJournal(style) && <option value={style}>{styleName ?? 'Journal style'}</option>}{STYLES.map(s => <option key={s.id} value={s.id}>{s.name}: {s.used}</option>)}<option value="more">Another journal…</option></select>
    {!find && !readOnly && <button type="button" className="tt-act" style={{ marginTop: 8 }} onClick={() => setFind(true)}>Find a journal’s style</button>}
    {find && <div style={{ marginTop: 10 }}><div className="tt-line"><input autoFocus className="tt-field" style={{ flex: 1, minWidth: 160 }} type="search" aria-label="Journal or style name" placeholder="Journal or style name" value={q} onChange={e => setQ(e.target.value)} /><button type="button" className="tt-act" onClick={() => { setFind(false); setQ(''); }}>Close</button></div>
      {hits && (hits.length ? <ul className="tt-list">{hits.map(h => <li key={h.id}><div><b>{h.title}</b><span>{HOW[h.how]}{h.field && h.field !== 'generic-base' ? `, ${h.field}` : ''}</span></div><button type="button" className="tt-act" disabled={busy} aria-label={`Use ${h.title}`} onClick={() => void take(`csl:${h.id}`, h.title)}>Use</button></li>)}</ul> : <p>No style by that name. Try fewer words, or bring the journal’s .csl file.</p>)}
      <label className="tt-act" style={{ display: 'inline-flex', alignItems: 'center', marginTop: 8 }}>Bring a .csl file<input type="file" accept=".csl,.xml" className="sr-only" onChange={e => { void file(e.target.files?.[0]); e.target.value = ''; }} /></label>
      <p style={{ marginTop: 8 }}>Styles by the <a href="https://citationstyles.org" target="_blank" rel="noreferrer">Citation Style Language</a> community, CC BY-SA 3.0.</p></div>}
    <p role="status">{busy ? 'Getting the style…' : say || styleState}</p></section>;
};

export interface CitePanelProps extends StyleProps { refs: Ref[]; /** the project's own list, when this document belongs to one */ project: Ref[]; used: string[]; hasList: boolean; look?: string; onCite: (r: Ref) => boolean; onAdd: (r: Ref[]) => void; onRemove: (key: string) => void; onList: () => void }
export const CitePanel: React.FC<CitePanelProps> = ({ refs, project, used, style, styleName, styleState, hasList, look = '', onStyle, onCite, onAdd, onRemove, onList, readOnly }) => {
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
    <StylePicker {...{ style, styleName, styleState, readOnly, onStyle }} />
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
