// One sheet, with the places a finding rests on ringed. Drag to move, buttons or Ctrl and the wheel to get closer.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { IconButton, Button } from '../ui';
import { nameOf } from '../../services/plans/readSheet';
import type { Box, PlanSheet } from '../../services/plans/types';

export const SheetView: React.FC<{ sheet: PlanSheet; files: File[]; boxes?: Box[]; onClose?: () => void; onRead?: () => void }> = ({ sheet, files, boxes = [], onClose, onRead }) => {
  const host = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null), [wide, setWide] = useState(0), [zoom, setZoom] = useState(1), [state, setState] = useState<'busy' | 'ok' | 'failed'>('busy'), drag = useRef<[number, number, number, number] | null>(null), [W, H] = sheet.paper;
  useLayoutEffect(() => { const e = paper.current; if (!e) return; const o = new ResizeObserver(() => setWide(e.clientWidth)); o.observe(e); return () => o.disconnect(); }, []);
  const sharp = zoom > 2.2 ? 4200 : 2100;
  useEffect(() => { let on = true; setState('busy'); void import('../../services/plans/intake').then(m => m.pictureOf(sheet, files, sharp)).then(c => { if (!on || !host.current) return; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Sheet ${nameOf(sheet)}`); host.current.replaceChildren(c); setState('ok'); }, () => on && setState('failed')); return () => { on = false; }; }, [sheet, files, sharp]);
  const fit = wide / W, k = fit * zoom, key = boxes.map(b => b.join()).join('|');
  // Bring the ringed place to the middle, close enough to read the words around it.
  useEffect(() => { const e = paper.current; if (!e || !wide) return; if (!boxes.length) { setZoom(1); e.scrollTo(0, 0); return; } const x0 = Math.min(...boxes.map(q => q[0])), y0 = Math.min(...boxes.map(q => q[1])), b = [x0, y0, Math.max(...boxes.map(q => q[0] + q[2])) - x0, Math.max(...boxes.map(q => q[1] + q[3])) - y0], z = Math.max(1, Math.min(5, 1.5 / fit, wide * 0.8 / (Math.max(b[2], 120) * fit), e.clientHeight * 0.8 / (Math.max(b[3], 80) * fit))); setZoom(z); requestAnimationFrame(() => { e.scrollLeft = (b[0] + b[2] / 2) * fit * z - e.clientWidth / 2; e.scrollTop = (b[1] + b[3] / 2) * fit * z - e.clientHeight / 2; }); }, [key, sheet.id, wide > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const by = (f: number) => { const e = paper.current; if (!e) return; const z = Math.max(1, Math.min(8, zoom * f)), r = z / zoom, x = (e.scrollLeft + e.clientWidth / 2) * r - e.clientWidth / 2, y = (e.scrollTop + e.clientHeight / 2) * r - e.clientHeight / 2; setZoom(z); requestAnimationFrame(() => e.scrollTo(x, y)); };
  const wheel = useRef(by); wheel.current = by; useEffect(() => { const e = paper.current; if (!e) return; const h = (v: WheelEvent) => { if (!v.ctrlKey) return; v.preventDefault(); wheel.current(v.deltaY < 0 ? 1.15 : 1 / 1.15); }; e.addEventListener('wheel', h, { passive: false }); return () => e.removeEventListener('wheel', h); }, []);
  return <>
    <div className="pr-row" style={{ justifyContent: 'space-between' }}><div style={{ minWidth: 0 }}><b>{nameOf(sheet)}</b>{sheet.title && sheet.title !== nameOf(sheet) && <span className="pr-dim"> {sheet.title}</span>}</div><div className="pr-row">{onRead && <Button onClick={onRead}>Explain this sheet</Button>}<IconButton aria-label="Zoom out" onClick={() => by(1 / 1.4)} disabled={zoom <= 1}><Minus /></IconButton><IconButton aria-label="Zoom in" onClick={() => by(1.4)}><Plus /></IconButton>{onClose && <IconButton className="pr-only-small" aria-label="Close the sheet" onClick={onClose}><X /></IconButton>}</div></div>
    <div className="pr-paper" ref={paper} tabIndex={0} role="region" aria-label={`Sheet ${nameOf(sheet)}. Scroll to move around.`} style={{ cursor: drag.current ? 'grabbing' : 'grab' }}
      onPointerDown={e => { if (e.pointerType !== 'mouse' || e.button) return; const p = paper.current!; drag.current = [e.clientX, e.clientY, p.scrollLeft, p.scrollTop]; p.setPointerCapture(e.pointerId); }} onPointerMove={e => { const d = drag.current; if (d) paper.current!.scrollTo(d[2] - e.clientX + d[0], d[3] - e.clientY + d[1]); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div className="pr-sheet" style={{ width: W * k, height: H * k }}><div ref={host} style={{ width: '100%', height: '100%', background: '#fff' }} />{boxes.map((b, i) => <span key={i} className="pr-box" style={{ left: (b[0] - 7) * k - 3, top: (b[1] - 7) * k - 3, width: (b[2] + 14) * k + 6, height: (b[3] + 14) * k + 6 }} />)}</div>
    </div>
    {state !== 'ok' && <p role="status" className="pr-dim">{state === 'busy' ? 'Drawing the sheet…' : 'This sheet could not be drawn. Its words were still read.'}</p>}
  </>;
};
