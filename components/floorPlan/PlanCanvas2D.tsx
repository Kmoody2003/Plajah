/**
 * 2D plan editor (SVG, plan feet as user units). Pan: drag empty space / middle mouse / two fingers. Zoom: wheel or
 * pinch. Select: click (shift = add). Move: drag; on drop the item snaps to the nearest spot that keeps its
 * clearances (layout.nearestFree), so crews never get a plan with chairs in a fire lane. R / Shift+R rotate 15°,
 * Delete removes, L locks, arrow keys nudge 0.5 ft. The measure tool reads true distance.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fixture } from '../../services/floorPlan/fixtures';
import { footprint, obbCorners, openingFrame, venueBox } from '../../services/floorPlan/geometry';
import { chairPositions, itemFill, feetInches, roomPath } from '../../services/floorPlan/export';
import { keepPad, nearestFree } from '../../services/floorPlan/layout';
import { snapPoint } from '../../services/tela/geometry/hittest';
import { SNAP_FT } from '../../services/floorPlan/units';
import type { FloorPlan, PlacedItem, Pt } from '../../services/floorPlan/model';
import type { Issue } from '../../services/floorPlan/validate';
import type { PlanComment } from '../../services/floorPlan/review';

export type Tool = 'SELECT' | 'MEASURE' | 'COMMENT';

interface Props {
  plan: FloorPlan;
  onChange: (p: FloorPlan, label?: string) => void;
  selected: string[];
  onSelect: (ids: string[]) => void;
  issues: Issue[];
  comments?: PlanComment[];
  tool: Tool;
  onComment?: (at: Pt, itemId?: string) => void;
  showZones: boolean;
  readOnly?: boolean;
  /** Fixture being dragged in from the library. */
  dropFixture?: string | null;
  onDropped?: () => void;
  guestNames?: Record<string, string[]>;
}

export default function PlanCanvas2D({ plan, onChange, selected, onSelect, issues, comments = [], tool, onComment, showZones, readOnly, dropFixture, onDropped, guestNames }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const box = useMemo(() => venueBox(plan), [plan.rooms]);
  const [view, setView] = useState(() => ({ x: box.minX - 6, y: box.minY - 6, w: box.w + 12, h: box.h + 12 }));
  const [drag, setDrag] = useState<null | { kind: 'PAN' | 'MOVE'; start: Pt; orig: { x: number; y: number }; items?: { id: string; x: number; y: number }[] }>(null);
  const [ghost, setGhost] = useState<Record<string, Pt>>({});
  const [guides, setGuides] = useState<{ axis: 'x' | 'y'; at: number }[]>([]);
  const [measure, setMeasure] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; view: typeof view } | null>(null);

  useEffect(() => { setView({ x: box.minX - 6, y: box.minY - 6, w: box.w + 12, h: box.h + 12 }); }, [plan.id, box.w, box.h]);

  const toPlan = useCallback((cx: number, cy: number): Pt => {
    const svg = svgRef.current!; const r = svg.getBoundingClientRect();
    const s = Math.max(view.w / r.width, view.h / r.height);
    const ox = view.x - (r.width * s - view.w) / 2, oy = view.y - (r.height * s - view.h) / 2;
    return { x: ox + (cx - r.left) * s, y: oy + (cy - r.top) * s };
  }, [view]);

  const issueIds = useMemo(() => {
    const m = new Map<string, Issue['severity']>();
    for (const i of issues) for (const id of i.itemIds || []) if (i.severity === 'ERROR' || (i.severity === 'WARN' && m.get(id) !== 'ERROR')) m.set(id, i.severity);
    return m;
  }, [issues]);

  const hit = (p: Pt): PlacedItem | undefined => {
    // Topmost first; ignore floor-like items unless nothing else is under the cursor.
    const order = [...plan.items].reverse();
    const inside = (it: PlacedItem) => { const fp = footprint(it, fixture(it.fixtureId).category === 'TABLE' ? 0.6 : 0.2); if (fp.shape === 'CIRCLE') return Math.hypot(p.x - fp.c.x, p.y - fp.c.y) <= fp.r; const r = (-fp.rot * Math.PI) / 180, dx = p.x - fp.c.x, dy = p.y - fp.c.y; const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r); return Math.abs(lx) <= fp.hw && Math.abs(ly) <= fp.hd; };
    return order.find(it => fixture(it.fixtureId).category !== 'DANCE' && fixture(it.fixtureId).id !== 'aisle_runner' && inside(it)) || order.find(inside);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), view }; setDrag(null); return; }
    const p = toPlan(e.clientX, e.clientY);
    if (tool === 'MEASURE') { setMeasure(m => (m.length >= 2 ? [p] : [...m, p])); return; }
    const it = hit(p);
    if (tool === 'COMMENT') { onComment?.(p, it?.id); return; }
    if (dropFixture && !readOnly) {
      const f = fixture(dropFixture);
      const item: PlacedItem = { id: `it_${Date.now().toString(36)}`, fixtureId: dropFixture, roomId: plan.primaryRoomId, x: p.x, y: p.y, rot: 0, origin: 'USER', seats: f.seats, chairFixtureId: f.category === 'TABLE' ? plan.brief.chairFixtureId : undefined };
      const spot = nearestFree(plan, item, p) || p;
      onChange({ ...plan, items: [...plan.items, { ...item, ...spot }] }, `Add ${f.name}`);
      onSelect([item.id]); onDropped?.();
      return;
    }
    if (it && e.button === 0 && !readOnly) {
      const ids = e.shiftKey ? (selected.includes(it.id) ? selected.filter(x => x !== it.id) : [...selected, it.id]) : selected.includes(it.id) ? selected : [it.id];
      onSelect(ids);
      const items = plan.items.filter(i => ids.includes(i.id) && !i.locked).map(i => ({ id: i.id, x: i.x, y: i.y }));
      setDrag({ kind: 'MOVE', start: p, orig: { x: 0, y: 0 }, items });
    } else {
      if (!e.shiftKey) onSelect(it ? [it.id] : []);
      setDrag({ kind: 'PAN', start: { x: e.clientX, y: e.clientY }, orig: { x: view.x, y: view.y } });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      const k = pinch.current.d / Math.max(1, d), v = pinch.current.view;
      setView({ x: v.x + (v.w - v.w * k) / 2, y: v.y + (v.h - v.h * k) / 2, w: v.w * k, h: v.h * k });
      return;
    }
    const p = toPlan(e.clientX, e.clientY);
    setHover(p);
    if (!drag) return;
    if (drag.kind === 'PAN') {
      const svg = svgRef.current!; const r = svg.getBoundingClientRect(); const s = Math.max(view.w / r.width, view.h / r.height);
      setView(v => ({ ...v, x: drag.orig.x - (e.clientX - drag.start.x) * s, y: drag.orig.y - (e.clientY - drag.start.y) * s }));
    } else if (drag.items?.length) {
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (drag.items.length === 1) {
        // CAD-style snapping (Tela's geometry kernel): align with other items' centres and the room's corners,
        // otherwise the 3" grid. Guides show what it locked to.
        const it = drag.items[0];
        const others = plan.items.filter(o => o.id !== it.id && fixture(o.fixtureId).category !== 'CHAIR' && o.fixtureId !== 'uplight');
        const corners = plan.rooms.flatMap(r => r.polygon);
        const r = snapPoint({ x: it.x + dx, y: it.y + dy }, { tol: 0.6, grid: SNAP_FT, targets: { xs: [...others.map(o => o.x), ...corners.map(c => c.x)], ys: [...others.map(o => o.y), ...corners.map(c => c.y)] } });
        setGuides(r.guides.map(g => ({ axis: g.axis, at: g.at })));
        setGhost({ [it.id]: r.p });
      } else {
        const snap = (v: number) => Math.round(v / SNAP_FT) * SNAP_FT;
        setGhost(Object.fromEntries(drag.items.map(i => [i.id, { x: snap(i.x + dx), y: snap(i.y + dy) }])));
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (drag?.kind === 'MOVE' && Object.keys(ghost).length) {
      let next = { ...plan, items: plan.items.map(i => (ghost[i.id] ? { ...i, ...ghost[i.id], origin: 'USER' as const } : i)) };
      // Single item: snap to the nearest legal spot (clearances, doors, walls).
      if (Object.keys(ghost).length === 1) {
        const id = Object.keys(ghost)[0]; const it = next.items.find(i => i.id === id)!;
        const spot = nearestFree(next, it, ghost[id]);
        if (spot) next = { ...next, items: next.items.map(i => (i.id === id ? { ...i, ...spot } : i)) };
      }
      onChange(next, 'Move');
    }
    setGhost({}); setGuides([]); setDrag(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    const p = toPlan(e.clientX, e.clientY); const k = Math.exp(e.deltaY * 0.0015);
    setView(v => { const w = Math.max(10, Math.min(box.w * 4 + 40, v.w * k)), h = (v.h * w) / v.w; return { x: p.x - ((p.x - v.x) * w) / v.w, y: p.y - ((p.y - v.y) * h) / v.h, w, h }; });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readOnly || !selected.length || (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return;
      const sel = new Set(selected);
      const upd = (fn: (i: PlacedItem) => PlacedItem, label: string) => onChange({ ...plan, items: plan.items.map(i => (sel.has(i.id) && !i.locked ? fn(i) : i)) }, label);
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onChange({ ...plan, items: plan.items.filter(i => !sel.has(i.id) || i.locked) }, 'Delete'); onSelect([]); }
      else if (e.key === 'r' || e.key === 'R') upd(i => ({ ...i, rot: (i.rot + (e.shiftKey ? -15 : 15) + 360) % 360, origin: 'USER' }), 'Rotate');
      else if (e.key === 'l' || e.key === 'L') onChange({ ...plan, items: plan.items.map(i => (sel.has(i.id) ? { ...i, locked: !i.locked } : i)) }, 'Lock');
      else if (e.key.startsWith('Arrow')) { e.preventDefault(); const d = e.shiftKey ? 2 : 0.5; const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key] as [number, number]; upd(i => ({ ...i, x: i.x + dx, y: i.y + dy, origin: 'USER' }), 'Nudge'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [plan, selected, readOnly, onChange, onSelect]);

  const pos = (it: PlacedItem) => ghost[it.id] ? { ...it, ...ghost[it.id] } : it;
  const sorted = useMemo(() => [...plan.items].sort((a, b) => rank(a) - rank(b)), [plan.items]);
  const meas = measure.length === 2 ? Math.hypot(measure[1].x - measure[0].x, measure[1].y - measure[0].y) : 0;
  const sw = view.w / 900;

  return (
    <svg ref={svgRef} className="w-full h-full touch-none select-none" style={{ cursor: tool === 'MEASURE' ? 'crosshair' : tool === 'COMMENT' ? 'copy' : dropFixture ? 'copy' : drag?.kind === 'PAN' ? 'grabbing' : 'default', background: 'var(--fp-canvas, #0b0b12)' }}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel} onPointerLeave={() => setHover(null)}
      role="application" aria-label="Floor plan editor">
      <defs>
        <pattern id="fpgrid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="rgba(255,255,255,.035)" strokeWidth={0.04} /></pattern>
        <pattern id="fpgrid5" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth={0.06} /></pattern>
        <pattern id="fpdance" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#d8cdb8" /><path d="M0 0H3V3" fill="none" stroke="#b9ab90" strokeWidth={0.06} /></pattern>
      </defs>
      <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="url(#fpgrid)" />
      <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="url(#fpgrid5)" />
      {plan.rooms.map(room => (
        <g key={room.id}>
          <path d={roomPath(room)} fill="#15151f" stroke="#e7e2f5" strokeWidth={0.5} strokeLinejoin="round" />
          {room.features.map(f => <rect key={f.id} x={f.x - f.w / 2} y={f.y - f.d / 2} width={f.w} height={f.d} fill="#3b3b4a" stroke="#888" strokeWidth={0.08} />)}
          {room.openings.map(o => {
            const fr = openingFrame(room, o);
            const a = { x: fr.c.x - fr.along.x * o.width / 2, y: fr.c.y - fr.along.y * o.width / 2 }, b = { x: fr.c.x + fr.along.x * o.width / 2, y: fr.c.y + fr.along.y * o.width / 2 };
            const col = o.kind === 'WINDOW' ? '#60a5fa' : o.kind === 'SERVICE_DOOR' ? '#f59e0b' : '#22c55e';
            const ang = (Math.atan2(fr.inward.y, fr.inward.x) * 180) / Math.PI - 90;
            return (
              <g key={o.id}>
                {showZones && o.kind !== 'WINDOW' && <rect x={-o.width / 2 - 1} y={0} width={o.width + 2} height={4} transform={`translate(${fr.c.x} ${fr.c.y}) rotate(${ang})`} fill={col} opacity={0.1} />}
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#15151f" strokeWidth={0.7} />
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={0.45} strokeDasharray={o.kind === 'WINDOW' ? '0.5 0.35' : undefined} />
                {o.kind !== 'WINDOW' && o.kind !== 'OPENING' && <path d={`M0 0 A${o.width / 2} ${o.width / 2} 0 0 1 ${o.width / 2} ${o.width / 2}`} transform={`translate(${a.x} ${a.y}) rotate(${ang})`} fill="none" stroke={col} strokeWidth={0.06} opacity={0.6} />}
                <text x={fr.c.x - fr.inward.x * 1.6} y={fr.c.y - fr.inward.y * 1.6 + 0.35} fontSize={1} fontWeight={700} textAnchor="middle" fill={col}>{o.mainEntry ? 'ENTRANCE' : o.kind === 'EXIT' ? 'EXIT' : o.kind === 'SERVICE_DOOR' ? 'SERVICE' : o.kind === 'WINDOW' ? '' : 'DOOR'}</text>
              </g>
            );
          })}
        </g>
      ))}
      {sorted.map(raw => {
        const it = pos(raw); const f = fixture(it.fixtureId); const fp = footprint(it, 0);
        const sel = selected.includes(it.id); const sev = issueIds.get(it.id);
        const stroke = sel ? '#FF8C00' : sev === 'ERROR' ? '#ef4444' : sev === 'WARN' ? '#f59e0b' : 'rgba(0,0,0,.55)';
        const strokeW = sel || sev ? 0.3 : 0.08;
        const fill = f.category === 'DANCE' ? 'url(#fpdance)' : itemFill(plan, it);
        const chair = fixture(it.chairFixtureId || plan.brief.chairFixtureId || 'chair_folding');
        return (
          <g key={it.id} opacity={ghost[it.id] ? 0.8 : 1}>
            {showZones && f.category !== 'CHAIR' && f.category !== 'DANCE' && keepPad(it) > 0 && (() => { const z = footprint(it, keepPad(it)); return z.shape === 'CIRCLE' ? <circle cx={z.c.x} cy={z.c.y} r={z.r} fill="rgba(124,92,255,.07)" /> : <polygon points={obbCorners(z).map(p => `${p.x},${p.y}`).join(' ')} fill="rgba(124,92,255,.07)" />; })()}
            {chairPositions(it).map((c, k) => <rect key={k} x={-0.65} y={-0.6} width={1.3} height={1.2} rx={0.25} transform={`translate(${c.x} ${c.y}) rotate(${c.rot})`} fill={chair.color} stroke="rgba(0,0,0,.6)" strokeWidth={0.06} />)}
            {fp.shape === 'CIRCLE'
              ? <circle cx={it.x} cy={it.y} r={fp.r} fill={fill} stroke={stroke} strokeWidth={strokeW} />
              : <polygon points={obbCorners(fp).map(p => `${p.x},${p.y}`).join(' ')} fill={fill} stroke={stroke} strokeWidth={strokeW} />}
            {it.locked && <text x={it.x + fp.r * 0.7} y={it.y - fp.r * 0.6} fontSize={0.9}>🔒</text>}
            {label(it, f, fp)}
            {guestNames?.[it.id]?.length ? <title>{`Table ${it.tableNumber ?? ''}: ${guestNames[it.id].join(', ')}`}</title> : <title>{`${it.label || f.name}${it.tableNumber ? ` · Table ${it.tableNumber}` : ''}${it.seats ? ` · ${it.seats} seats` : ''}`}</title>}
          </g>
        );
      })}
      {comments.filter(c => c.at && !c.resolved).map((c, k) => (
        <g key={c.id} transform={`translate(${c.at!.x} ${c.at!.y})`}>
          <path d="M0 0 L-1 -1.6 A1.3 1.3 0 1 1 1 -1.6 Z" fill="#FF8C00" stroke="#000" strokeWidth={0.08} />
          <text y={-1.9} fontSize={0.9} fontWeight={800} textAnchor="middle" fill="#000">{k + 1}</text>
          <title>{`${c.authorName}: ${c.text}`}</title>
        </g>
      ))}
      {guides.map((g, k) => g.axis === 'x'
        ? <line key={`g${k}`} x1={g.at} y1={view.y} x2={g.at} y2={view.y + view.h} stroke="#22d3ee" strokeWidth={0.06} strokeDasharray="0.5 0.4" pointerEvents="none" />
        : <line key={`g${k}`} x1={view.x} y1={g.at} x2={view.x + view.w} y2={g.at} stroke="#22d3ee" strokeWidth={0.06} strokeDasharray="0.5 0.4" pointerEvents="none" />)}
      {measure.length > 0 && (
        <g pointerEvents="none">
          {measure.map((m, k) => <circle key={k} cx={m.x} cy={m.y} r={0.35} fill="#22d3ee" />)}
          {measure.length === 2 && <>
            <line x1={measure[0].x} y1={measure[0].y} x2={measure[1].x} y2={measure[1].y} stroke="#22d3ee" strokeWidth={0.15} strokeDasharray="0.6 0.3" />
            <text x={(measure[0].x + measure[1].x) / 2} y={(measure[0].y + measure[1].y) / 2 - 0.6} fontSize={1.4} fontWeight={800} textAnchor="middle" fill="#22d3ee" stroke="#000" strokeWidth={0.05}>{feetInches(meas)}</text>
          </>}
        </g>
      )}
      {hover && tool === 'MEASURE' && measure.length === 1 && <line x1={measure[0].x} y1={measure[0].y} x2={hover.x} y2={hover.y} stroke="#22d3ee" strokeWidth={0.08} pointerEvents="none" />}
      <g transform={`translate(${view.x + view.w * 0.03} ${view.y + view.h * 0.95})`} pointerEvents="none">
        <rect width={10} height={0.4} fill="#e7e2f5" /><text y={-0.5} fontSize={sw * 12} fill="#e7e2f5">10 ft</text>
      </g>
    </svg>
  );
}

function rank(it: PlacedItem) { const c = fixture(it.fixtureId).category; return c === 'DANCE' ? 0 : c === 'CEREMONY' ? 1 : c === 'STAGE' ? 2 : 5; }

function label(it: PlacedItem, f: ReturnType<typeof fixture>, fp: ReturnType<typeof footprint>) {
  if (it.tableNumber) return <text x={it.x} y={it.y + 0.55} fontSize={Math.min(1.6, fp.r * 0.75)} fontWeight={800} textAnchor="middle" fill="#1a1a1a" pointerEvents="none">{it.tableNumber}</text>;
  if (['CHAIR', 'DECOR'].includes(f.category) || f.id === 'uplight' || f.id.startsWith('highboy') || f.id.startsWith('lowboy')) return null;
  const t = (it.label || f.name).split(/[(,&/]/)[0].trim();
  const size = Math.max(0.45, Math.min(1.2, (Math.max(fp.hw, fp.hd) * 2 * 1.6) / Math.max(4, t.length)));
  const darkFill = ['STAGE', 'BAR', 'AV'].includes(f.category);
  return <text x={it.x} y={it.y + size * 0.35} fontSize={size} fontWeight={700} textAnchor="middle" fill={darkFill ? '#f5f3ff' : '#1a1a1a'} pointerEvents="none">{t}</text>;
}
