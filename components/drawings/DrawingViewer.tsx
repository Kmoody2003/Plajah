// One drawing on the table: zoom to the pen strokes, turn the sheets, read who drew it, and take it to Build.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Box, ExternalLink, Maximize, Minus, Moon, PencilRuler, Plus, Sun, X } from 'lucide-react';
import { Button } from '../ui';
import { sheetsOf, SOURCES, type Drawing } from '../../services/drawings/archive';
import { launchBuild, openPlans } from '../../services/build/launch';
import { SheetImage, type Matrix, type SheetSize } from './SheetImage';
import './drawings.css';

/** Send a drawing or a scan to Build with its size, credit and rights. */
const parcel = (d: Drawing) => ({ name: d.title === d.subject ? d.title : `${d.title}, ${d.subject}`.slice(0, 200), full: d.full, image: d.image, model: d.model, paper: d.paper, size: d.size, credit: d.credit, rights: d.rights, pageUrl: d.pageUrl });
export const openInBuild = (d: Drawing) => launchBuild({ room: 'cad', drawing: parcel(d) });
type View = { x: number; y: number; k: number };

const Table: React.FC<{ d: Drawing }> = ({ d }) => {
  const box = useRef<HTMLDivElement>(null), [area, setArea] = useState({ w: 0, h: 0 }), [size, setSize] = useState<SheetSize | null>(null), [view, setView] = useState<View | null>(null), [night, setNight] = useState(false), [note, setNote] = useState('');
  useLayoutEffect(() => { const el = box.current!, o = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  const fit = useCallback((s: SheetSize | null = size): View | null => { if (!s || !area.w) return null; const k = Math.min(area.w / s.w, area.h / s.h) * 0.96; return { k, x: (area.w - s.w * k) / 2, y: (area.h - s.h * k) / 2 }; }, [size, area]);
  const touched = useRef(false);
  useEffect(() => { if (!touched.current) setView(fit()); }, [fit]);
  // The full scan has more pixels than the copy shown first: keep the same part of the sheet in the same place.
  const onSize = (s: SheetSize) => { setSize(was => { if (was && was.w !== s.w) setView(v => (v ? { ...v, k: v.k * was.w / s.w } : v)); return s; }); };
  const zoom = (f: number, cx = area.w / 2, cy = area.h / 2) => { touched.current = true; setView(v => { if (!v || !size) return v; const lo = Math.min(area.w / size.w, area.h / size.h) * 0.5, k = Math.min(Math.max(8, lo), Math.max(lo, v.k * f)); return { k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k }; }); };
  const fingers = useRef(new Map<number, [number, number]>()), act = useRef(zoom); act.current = zoom;
  useEffect(() => { const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); act.current(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const move = (e: React.PointerEvent) => {
    const f = fingers.current, was = f.get(e.pointerId); if (!was) return;
    const other = [...f].find(([id]) => id !== e.pointerId)?.[1], now: [number, number] = [e.clientX, e.clientY]; f.set(e.pointerId, now); touched.current = true;
    if (other) { const r = box.current!.getBoundingClientRect(), d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]); if (d0 > 10) zoom(d1 / d0, (now[0] + other[0]) / 2 - r.left, (now[1] + other[1]) / 2 - r.top); }
    setView(v => v && { ...v, x: v.x + (now[0] - was[0]) / (other ? 2 : 1), y: v.y + (now[1] - was[1]) / (other ? 2 : 1) });
  };
  const key = (e: React.KeyboardEvent) => {
    const pan: Record<string, [number, number]> = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }, by = pan[e.key];
    if (by) { e.preventDefault(); touched.current = true; setView(v => v && { ...v, x: v.x + by[0], y: v.y + by[1] }); } else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') setView(fit());
  };
  const m: Matrix = view ? [view.k, 0, 0, view.k, view.x, view.y] : [1, 0, 0, 1, -99999, 0];
  return <div ref={box} className="dv-table" data-night={night} data-testid="drawing-table" tabIndex={0} role="group" aria-label="Drawing. Use the arrow keys to move and plus or minus to zoom." onKeyDown={key}
    onPointerDown={e => { if ((e.target as Element).closest('button')) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* an ended touch */ } fingers.current.set(e.pointerId, [e.clientX, e.clientY]); }}
    onPointerMove={move} onPointerUp={e => fingers.current.delete(e.pointerId)} onPointerCancel={e => fingers.current.delete(e.pointerId)} onDoubleClick={e => { const r = box.current!.getBoundingClientRect(); zoom(2.4, e.clientX - r.left, e.clientY - r.top); }}>
    <SheetImage full={d.kind === 'scan3d' ? undefined : d.full} preview={d.image ?? d.thumb} alt={`${d.title}. ${d.subject}`} matrix={m} view={area} night={night} onSize={onSize} onState={s => setNote(s.problem ?? (s.sharp ? '' : s.loading != null ? s.loading >= 1 ? 'Opening the full scan' : `Getting the full scan, ${Math.round(s.loading * 100)}%` : ''))} />
    {note && <p className="dv-say" role="status">{note}</p>}
    <div className="dv-tools"><button onClick={() => zoom(1.5)} aria-label="Zoom in"><Plus size={20} /></button><button onClick={() => zoom(1 / 1.5)} aria-label="Zoom out"><Minus size={20} /></button><button onClick={() => { touched.current = false; setView(fit()); }} aria-label="See the whole sheet"><Maximize size={18} /></button>
      {d.kind === 'sheet' && <button onClick={() => setNight(!night)} aria-label={night ? 'Show as ink on paper' : 'Show as light lines'} aria-pressed={night}>{night ? <Sun size={18} /> : <Moon size={18} />}</button>}</div>
  </div>;
};

export const DrawingViewer: React.FC<{ drawing: Drawing; onClose: () => void; /** Set inside Build, where the drawing goes straight onto the table. */ onUse?: (d: Drawing) => void }> = ({ drawing, onClose, onUse }) => {
  const [d, setD] = useState(drawing), [set, setSet] = useState<Drawing[]>([]), shut = useRef<HTMLButtonElement>(null), root = useRef<HTMLDivElement>(null);
  useEffect(() => { let on = true; if (drawing.set) sheetsOf(drawing.set).then(s => on && setSet(s), () => { /* the sheet itself is still open */ }); return () => { on = false; }; }, [drawing.set]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null; shut.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab') { const all = [...root.current!.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')], at = all.indexOf(document.activeElement as HTMLElement); if (e.shiftKey ? at <= 0 : at === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0]?.focus(); } }
    };
    window.addEventListener('keydown', h, true); return () => { window.removeEventListener('keydown', h, true); back?.focus?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const use = () => { if (onUse) onUse(d); else openInBuild(d); onClose(); }, usable = d.kind === 'scan3d' ? !!d.model : !!(d.full || d.image);
  const facts: Array<[string, React.ReactNode]> = [['Drawn by', d.by], ['Year', d.year], ['Paper', d.paper && `${d.paper[0]} by ${d.paper[1]} inches`], ['Credit', d.credit], ['Rights', <>{d.rights} {d.rightsUrl && <a href={d.rightsUrl} target="_blank" rel="noopener noreferrer">Read more</a>}</>]];
  return createPortal(<div className="dv" ref={root} role="dialog" aria-modal="true" aria-label={d.title}>
    <header className="dv-top"><h2>{d.subject}</h2><Button ref={shut as never} iconOnly icon={<X />} aria-label="Close the drawing" onClick={onClose} /></header>
    <Table key={d.id} d={d} />
    <aside className="dv-side"><h3>{d.title}</h3>{d.about && <p>{d.about}</p>}
      <div className="dv-do">
        {usable && <Button variant="primary" icon={d.kind === 'scan3d' ? <Box /> : <PencilRuler />} onClick={use}>{d.kind === 'scan3d' ? 'Open it in Build' : 'Trace it in Build'}</Button>}
        {usable && d.kind === 'sheet' && !onUse && <Button icon={<BookOpen />} onClick={() => { openPlans(undefined, parcel(d)); onClose(); }}>Explain this drawing</Button>}
        <Button as="a" href={d.pageUrl} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>{d.kind === 'scan3d' ? 'Turn it in 3D at the Smithsonian' : `See it at ${d.source === 'loc' ? 'the ' : ''}${SOURCES[d.source].name}`}</Button>
      </div>
      <dl>{facts.filter(f => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </aside>
    {set.length > 1 && <div className="dv-strip" role="group" aria-label={`All ${set.length} sheets`}>{set.map(s => <button key={s.id} aria-current={s.id === d.id} aria-label={s.title} title={s.title} onClick={() => setD(s)}><img src={s.thumb} alt="" loading="lazy" /></button>)}</div>}
  </div>, document.body);
};
export default DrawingViewer;
