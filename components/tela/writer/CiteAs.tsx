// Type @ and a name while writing, and the matching sources appear at the caret. Enter puts the citation in.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { inText, type Ref } from '../../../services/museion/refs';
import { paragraphText, type Position, type TextStory } from '../../../services/text';

export interface SourceHost { refs: Ref[]; /** offer to search published papers when nothing here matches */ find: boolean; put: (deviceId: string, at: Position, cut: number, r: Ref) => void; look: (words: string) => void }
export const SourceContext = React.createContext<SourceHost | null>(null);

/** The words after an @ that starts a word, right before the caret. */
export function askedFor(story: TextStory, at: Position | undefined): { words: string; cut: number } | null { const p = at && story.paragraphs.find(x => x.id === at.paragraphId); if (!p || p.table) return null; const m = /(?:^|[\s([“"])@([\p{L}\d][\p{L}\d' -]{0,40})$/u.exec(paragraphText(p).slice(0, at!.offset)); return m && !/ {2}|(?:\s\S*){4}/.test(m[1]) ? { words: m[1].trim(), cut: m[1].length + 1 } : null; }
export function matching(refs: Ref[], words: string, most = 6): Ref[] { const w = words.toLowerCase().split(/\s+/).filter(Boolean); return refs.filter(r => { const t = `${r.authors.join(' ')} ${r.title} ${r.year ?? ''} ${r.key} ${r.journal ?? ''}`.toLowerCase(); return w.every(x => t.includes(x)); }).sort((a, b) => Number(!a.authors[0]?.toLowerCase().startsWith(w[0])) - Number(!b.authors[0]?.toLowerCase().startsWith(w[0]))).slice(0, most); }

export const CitePopup: React.FC<{ deviceId: string; story: TextStory; at?: Position; page: React.RefObject<HTMLDivElement | null> }> = ({ deviceId, story, at, page }) => {
  const host = React.useContext(SourceContext), ask = useMemo(() => (host ? askedFor(story, at) : null), [host, story, at]), id = ask && `${at!.paragraphId}:${at!.offset - ask.cut}`, [shut, setShut] = useState<string | null>(null), [i, setI] = useState(0), [box, setBox] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const hits = useMemo(() => (ask && host ? matching(host.refs, ask.words) : []), [host, ask]), look = !!host?.find && !!ask && ask.words.length > 2, on = !!ask && id !== shut && (hits.length > 0 || look); useEffect(() => setI(0), [ask?.words]);
  // The page keeps its real text box at the caret, so that is where the list belongs.
  useEffect(() => { if (!on) return setBox(null); const t = setTimeout(() => { const r = page.current?.querySelector('textarea')?.getBoundingClientRect(); if (r) setBox({ x: Math.max(8, Math.min(r.left, window.innerWidth - 348)), y: r.bottom, up: r.bottom > window.innerHeight - 280 }); }, 20); return () => clearTimeout(t); }, [on, at, page]);
  const take = (r?: Ref) => { if (!host || !ask || !at) return; if (r) host.put(deviceId, at, ask.cut, r); else host.look(ask.words); setShut(id); };
  useEffect(() => { const el = page.current; if (!on || !el) return; const n = hits.length + (look ? 1 : 0), key = (e: KeyboardEvent) => { if (e.isComposing) return; const go = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); }; if (e.key === 'Escape') go(() => setShut(id)); else if (hits.length && e.key === 'ArrowDown') go(() => setI(x => (x + 1) % n)); else if (hits.length && e.key === 'ArrowUp') go(() => setI(x => (x + n - 1) % n)); else if (e.key === 'Enter' || (hits.length && e.key === 'Tab')) go(() => take(hits[i])); }; el.addEventListener('keydown', key, true); return () => el.removeEventListener('keydown', key, true); });
  if (!on || !box) return null;
  return createPortal(<div className="tt-cite" role="listbox" aria-label="Sources that match" onMouseDown={e => e.preventDefault()} style={{ left: box.x, ...(box.up ? { bottom: window.innerHeight - box.y + 26 } : { top: box.y + 6 }) }}>
    {hits.map((r, k) => <button key={r.key} type="button" role="option" aria-selected={k === i} tabIndex={-1} onMouseEnter={() => setI(k)} onClick={() => take(r)}><b>{inText(r)}</b><span>{r.title}</span></button>)}
    {look && <button type="button" role="option" tabIndex={-1} aria-selected={i === hits.length} onClick={() => take()}><b><Search size={13} aria-hidden /> Search published papers for “{ask!.words}”</b></button>}
  </div>, document.body);
};
