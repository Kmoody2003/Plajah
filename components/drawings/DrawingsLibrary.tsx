// Search the open archives for drawings. In the museum, every architecture and engineering page, and inside Build.
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { Button, Input } from '../ui';
import { findDrawings, FIRST_LOOK, SOURCES, type Drawing, type DrawingSource } from '../../services/drawings/archive';
import DrawingViewer from './DrawingViewer';
import './drawings.css';

const ORDER = Object.keys(SOURCES) as DrawingSource[];
export const DrawingsLibrary: React.FC<{ field?: string; /** First search. */ start?: string; onUse?: (d: Drawing) => void }> = ({ field = 'default', start, onUse }) => {
  const ideas = FIRST_LOOK[field] ?? FIRST_LOOK.default, first = start ?? ideas[0];
  const [source, setSource] = useState<DrawingSource>('loc'), [text, setText] = useState(first), [ask, setAsk] = useState({ q: first, page: 1 }), [list, setList] = useState<Drawing[]>([]), [more, setMore] = useState(false), [state, setState] = useState<'busy' | 'done' | string>('busy'), [open, setOpen] = useState<Drawing | null>(null), [again, setAgain] = useState(0), run = useRef(0);
  useEffect(() => {
    const me = ++run.current; setState('busy'); if (ask.page === 1) setList([]);
    findDrawings(source, ask.q, ask.page).then(r => { if (me !== run.current) return; setList(l => (ask.page === 1 ? r.drawings : [...l, ...r.drawings.filter(d => !l.some(x => x.id === d.id))])); setMore(r.more); setState('done'); }, e => { if (me === run.current) setState(e instanceof Error ? e.message : 'This archive is not answering right now.'); });
  }, [source, ask, again]);
  const look = (q: string) => { if (!q.trim()) return; setText(q); setAsk({ q: q.trim(), page: 1 }); };
  const s = SOURCES[source];
  // The Library of Congress answers with single sheets. Show each building once, with how many sheets it has.
  const groups = new Map<string, Drawing[]>(); for (const d of list) { const k = d.set ?? d.id; groups.set(k, [...(groups.get(k) ?? []), d]); }
  const label = (g: Drawing[]): [string, string] => { const d = g[0]; if (d.source !== 'loc') return [d.title, [d.subject === d.title ? d.rights : d.subject, d.year].filter(Boolean).join(', ')]; const [name, ...place] = d.subject.split(', '), n = Number(/ of (\d+)$/.exec(d.title)?.[1]) || g.length; return [name, `${place.slice(-3).join(', ')}. ${n > 1 ? `${n} sheets` : '1 sheet'}`]; };
  return <div className="dr">
    <div className="dr-bar">
      <form role="search" onSubmit={e => { e.preventDefault(); look(text); }}><Input value={text} onChange={e => setText(e.target.value)} type="search" aria-label="Search drawings" placeholder="A building, a machine, a town" /><Button type="submit" icon={<Search />}>Search</Button></form>
      <div className="dr-row" role="group" aria-label="Archive">{ORDER.map(x => <Button key={x} variant={x === source ? 'secondary' : 'ghost'} aria-pressed={x === source} onClick={() => { setSource(x); setAsk(a => ({ ...a, page: 1 })); }}>{SOURCES[x].name}</Button>)}</div>
    </div>
    <div className="dr-row" style={{ marginTop: 12 }}><span className="dr-dim">{s.what}. Try</span>{ideas.map(i => <Button key={i} variant="ghost" onClick={() => look(i)}>{i}</Button>)}</div>
    {source === 'nasa'
      ? <div style={{ marginTop: 18 }}>{list.map(d => <div key={d.id} className="dr-report"><div><h3>{d.title}</h3><p className="dr-dim">{[d.by, d.year].filter(Boolean).join(', ')}</p>{d.about && <p style={{ marginTop: 6, maxWidth: '75ch' }}>{d.about}{d.about.length >= 320 ? '…' : ''}</p>}</div><Button as="a" href={d.full ?? d.pageUrl} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />} aria-label={`Read ${d.title} at NASA`}>Read at NASA</Button></div>)}</div>
      : <div className="dr-grid">{[...groups].map(([k, g]) => { const d = g[0], [name, line] = label(g); return <button key={k} className="dr-card" onClick={() => setOpen(d)}><span className="dr-paper" data-kind={d.kind}><img src={d.kind === 'scan3d' ? d.thumb : d.image?.replace(/v\.jpg$/, 'r.jpg') ?? d.thumb} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /></span><b>{name}</b><p className="dr-dim">{line}</p></button>; })}</div>}
    <div role="status" style={{ marginTop: 22 }}>
      {state === 'busy' && <p className="dr-dim">Asking {s.name}…</p>}
      {state === 'done' && !list.length && <p className="dr-dim">Nothing drawn under “{ask.q}” at {s.name}. Try a shorter word, or another archive.</p>}
      {state !== 'busy' && state !== 'done' && <div className="dr-row"><p>{state}</p><Button onClick={() => setAgain(again + 1)}>Try again</Button><Button as="a" variant="ghost" href={s.home} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>Go to {s.name}</Button></div>}
      {state === 'done' && more && <Button onClick={() => setAsk(a => ({ ...a, page: a.page + 1 }))}>Show more</Button>}
    </div>
    {open && <DrawingViewer drawing={open} onClose={() => setOpen(null)} onUse={onUse} />}
  </div>;
};
export default DrawingsLibrary;
