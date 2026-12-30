// Turn the sheet under the plan into something solid. A building: box the plan, look over the walls it found, keep the
// right ones. A part: box its views, tap the holes, type one size. Nothing is added until the person says so.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box as Cube, Crop, Hand, Maximize, Minus, Plus } from 'lucide-react';
import { MM_PER_UNIT, type CadEntity2D, type CadModel } from '../../services/cad/model';
import { SCALES, setScale, type Underlay } from '../../services/cad/underlay';
import { asWalls, lineUp, slideWalls, type Box, type PartAsk, type ViewName, type Way } from '../../services/drawings/build3d';
import type { FoundWall } from '../../services/drawings/findWalls';
import type { Hollow } from '../../services/drawings/hollows';
import { along, arcOf, lengthOf, placeOn } from '../../services/drawings/allWalls';
import type { Heights } from '../../services/drawings/heights';
import { newId } from '../../services/cad/bcf';
import { SheetImage, type Matrix } from '../drawings/SheetImage';
import { Dialog } from './Dialogs';
import { field, LengthBox, Say } from './panels';

interface ViewPic { w: number; h: number; per: number; body: Uint8Array; label: Int32Array; rooms: Array<{ id: number; size: number; round: boolean }>; /** Hidden hollows, and whether the view is a cut through the part. */ hollows: Hollow[]; section: boolean }
const VIEWS: Array<[ViewName, string]> = [['front', 'Front'], ['top', 'Top'], ['side', 'Side']], INK = { wall: '#38bdf8', door: '#ffb020', window: '#34d399', opening: '#e879f9' };
/** Heights last read off an elevation or a section, kept while you move to the sheet with the plan. */
let lastHeights: { from: string; h: Heights } | null = null;
const MARK = { floor: 'Floor', sill: 'Window sill', head: 'Window top', door: 'Door top', top: 'Wall top' } as const;
/** A stretch of a wall as a line on the screen, straight or curved. */
const stretch = (w: FoundWall, from: number, to: number, sx: (x: number) => number, sy: (y: number) => number) => { const at = placeOn(w), n = arcOf(w) ? Math.max(2, Math.ceil((to - from) / lengthOf(w) * 40)) : 1; return Array.from({ length: n + 1 }, (_, i) => { const p = at(from + (to - from) * i / n, 0); return `${i ? 'L' : 'M'}${sx(p[0])} ${sy(p[1])}`; }).join(''); };
const Seg = <T extends string>({ value, list, onPick, label }: { value: T; list: Array<[T, string]>; onPick: (v: T) => void; label: string }) => <div className="flex gap-1 mb-3" role="group" aria-label={label}>{list.map(([v, name]) => <button key={v} type="button" className={`cad-btn${v === value ? ' cad-on' : ''}`} style={{ flex: 1, justifyContent: 'center', height: 36, padding: '0 6px' }} aria-pressed={v === value} data-testid={`build-${v}`} onClick={() => onPick(v)}>{name}</button>)}</div>;

export const BuildFromDrawing: React.FC<{ sheet: Underlay; whole: CadModel; /** Walls of the floor underneath, when there is one. */ below?: { name: string; walls: CadEntity2D[] }; wallHeight: number; fmt: (d: number) => string; /** Sizes of an object rather than a room. */ fmtSmall: (d: number) => string; host: Element | DocumentFragment; onClose: () => void; onScale: (u?: Underlay) => void; onWalls: (w: CadEntity2D[]) => void; onPart: (m: CadModel, notes: string[]) => void }> = ({ sheet, whole, below, wallHeight, fmt, fmtSmall, host, onClose, onScale, onWalls, onPart }) => {
  const units = whole.units, upm = 1 / MM_PER_UNIT[units], mm = sheet.perPx / upm, src = sheet.full ?? sheet.image!;
  const [job, setJob] = useState<'plan' | 'heights' | 'part'>('plan'), [way, setWay] = useState<Way>('flat'), [at, setAt] = useState<ViewName>('front'), [boxes, setBoxes] = useState<Partial<Record<ViewName | 'plan' | 'heights', Box>>>({}), [size, setSize] = useState({ w: sheet.px[0], h: sheet.px[1] });
  const [walls, setWalls] = useState<FoundWall[] | null>(null), [off, setOff] = useState<Set<number>>(new Set()), [height, setHeight] = useState(wallHeight), [stack, setStack] = useState(true), [pics, setPics] = useState<Partial<Record<ViewName, ViewPic>>>({}), [holes, setHoles] = useState<Partial<Record<ViewName, number[]>>>({}), [wide, setWide] = useState(0), [thick, setThick] = useState(0), [flip, setFlip] = useState(false), [skip, setSkip] = useState<Partial<Record<ViewName, number[]>>>({});
  const [read, setRead] = useState(lastHeights), [marks, setMarks] = useState<Heights['marks']>([]);
  const [busy, setBusy] = useState('Opening the sheet…'), [problem, setProblem] = useState(''), [drag, setDrag] = useState<Box | null>(null), [pan, setPan] = useState(false), worker = useRef<Worker | null>(null), n = useRef(0), [open, setOpen] = useState(false), early = useRef<Box | null>(null);
  const key: ViewName | 'plan' | 'heights' = job !== 'part' ? job : way === 'views' ? at : 'front', active = boxes[key];
  // The worker reads the sheet's own pixels, which may be finer than the copy the size was first taken from.
  const real = useRef({ w: sheet.px[0], h: sheet.px[1] }), toReal = (b: Box): Box => { const k = real.current.w / size.w; return b.map(v => v * k) as Box; };
  const cb = useRef({ size, onPart, upm, name: sheet.name }); cb.current = { size, onPart, upm, name: sheet.name };
  useEffect(() => {
    const w = worker.current = new Worker(new URL('../../services/drawings/buildWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = e => { const d = e.data;
      if (d.ready) { real.current = d.ready; setOpen(true); setBusy(''); return; } if (d.n !== undefined && d.n !== n.current) return; setBusy('');
      if (d.failed) { setProblem(d.failed); return; }
      if (d.walls) { const k = cb.current.size.w / real.current.w, s = ([x, y]: [number, number]): [number, number] => [x * k, y * k], found = (d.walls as FoundWall[]).map(q => ({ a: s(q.a), b: s(q.b), ...(q.via ? { via: s(q.via) } : {}), thick: q.thick * k, openings: q.openings.map(o => ({ ...o, at: o.at * k, width: o.width * k })) })); setWalls(found); setOff(new Set()); setProblem(found.length ? '' : 'No walls were found in that box. Check the scale, or box just the plan.'); }
      if (d.heights !== undefined) { const h = d.heights as Heights | null, k = cb.current.size.w / real.current.w; if (!h) { setMarks([]); setProblem('No doors, windows or floor line were found in that box. Box one side of the building, with the ground line in it.'); } else { lastHeights = { from: cb.current.name, h }; setRead(lastHeights); setMarks(h.marks.map(m => ({ ...m, y: m.y * k }))); if (h.top) setHeight(h.top * cb.current.upm); } }
      if (d.name) { const name = d.name as ViewName; if (!d.view) { setPics(p => ({ ...p, [name]: undefined })); setProblem('No closed shape was found in that box. Box one view, with all of its outline inside.'); } else { setPics(p => ({ ...p, [name]: d.view })); setSkip(s => ({ ...s, [name]: [] })); setHoles(h => ({ ...h, [name]: d.view.rooms.filter((r: { round: boolean }) => r.round).map((r: { id: number }) => r.id) })); setProblem(''); } }
      if (d.part) cb.current.onPart(d.part.model, d.part.notes);
    };
    w.onerror = () => { setBusy(''); setProblem('The sheet could not be read.'); }; w.postMessage({ open: src.replace(/#.*$/, '') }); return () => w.terminate();
  }, [src]);
  const ask = (m: Record<string, unknown>, say: string) => { setBusy(say); setProblem(''); worker.current?.postMessage({ ...m, n: ++n.current }); };
  const boxed = (b: Box) => { setBoxes(x => ({ ...x, [key]: b })); if (job === 'plan') setWalls(null); if (!open) { early.current = b; return; } if (job === 'part') { ask({ view: { name: key, box: toReal(b) } }, 'Reading the view…'); setPics(p => ({ ...p, [key]: undefined })); } else if (sheet.scaled) job === 'heights' ? ask({ heights: { box: toReal(b), mm: mm * size.w / real.current.w, turn: sheet.turn } }, 'Reading the heights…') : ask({ walls: { box: toReal(b), mm: mm * size.w / real.current.w, turn: sheet.turn } }, 'Finding the walls…'); };

  // A box drawn while the scan was still coming in is read as soon as it is here.
  useEffect(() => { const b = boxes[key]; if (open && early.current && b) { early.current = null; boxed(b); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The same box, once the scale is known.
  useEffect(() => { if (sheet.scaled && job === 'plan' && boxes.plan && !walls) boxed(boxes.plan); if (sheet.scaled && job === 'heights' && boxes.heights) boxed(boxes.heights); }, [sheet.scaled]); // eslint-disable-line react-hooks/exhaustive-deps

  // The table: wheel or pinch to zoom, drag to box, or the hand to move.
  const table = useRef<HTMLDivElement>(null), [area, setArea] = useState({ w: 0, h: 0 }), [view, setView] = useState<{ x: number; y: number; k: number } | null>(null);
  useLayoutEffect(() => { const el = table.current; if (!el) return; const o = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  const see = useCallback((b: Box) => { if (!area.w) return; const k = Math.min(area.w / (b[2] - b[0]), area.h / (b[3] - b[1])) * 0.92; setView({ k, x: area.w / 2 - (b[0] + b[2]) / 2 * k, y: area.h / 2 - (b[1] + b[3]) / 2 * k }); }, [area]);
  useEffect(() => { see(boxes[key] ?? [0, 0, size.w, size.h]); }, [see, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoom = (f: number, cx = area.w / 2, cy = area.h / 2) => setView(v => { if (!v) return v; const lo = Math.min(area.w / size.w, area.h / size.h) * 0.5, k = Math.min(8, Math.max(lo, v.k * f)); return { k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k }; }), act = useRef(zoom); act.current = zoom;
  useEffect(() => { const el = table.current!, wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); act.current(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const fingers = useRef(new Map<number, [number, number]>()), start = useRef<[number, number] | null>(null), spot = (e: { clientX: number; clientY: number }): [number, number] => { const r = table.current!.getBoundingClientRect(); return [(e.clientX - r.left - view!.x) / view!.k, (e.clientY - r.top - view!.y) / view!.k]; };
  const down = (e: React.PointerEvent) => { if ((e.target as Element).closest('button') || !view || e.button > 1) return; fingers.current.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.current.size > 1 || pan || e.button === 1) { start.current = null; setDrag(null); } else start.current = spot(e); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* an ended touch */ } };
  const move = (e: React.PointerEvent) => {
    const f = fingers.current, was = f.get(e.pointerId); if (!was) return; const other = [...f].find(([id]) => id !== e.pointerId)?.[1], now: [number, number] = [e.clientX, e.clientY]; 
    if (start.current && !other) { const p = start.current, q = spot(e); if (Math.hypot(q[0] - p[0], q[1] - p[1]) * view!.k > 6) setDrag([Math.max(0, Math.min(p[0], q[0])), Math.max(0, Math.min(p[1], q[1])), Math.min(size.w, Math.max(p[0], q[0])), Math.min(size.h, Math.max(p[1], q[1]))]); return; }
    f.set(e.pointerId, now); if (other) { const r = table.current!.getBoundingClientRect(), d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]); if (d0 > 10) zoom(d1 / d0, (now[0] + other[0]) / 2 - r.left, (now[1] + other[1]) / 2 - r.top); }
    setView(v => v && { ...v, x: v.x + (now[0] - was[0]) / (other ? 2 : 1), y: v.y + (now[1] - was[1]) / (other ? 2 : 1) });
  };
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId); const p = start.current; start.current = null; if (e.type === 'pointercancel') { setDrag(null); return; }
    if (drag) { const b = drag; setDrag(null); if ((b[2] - b[0]) * view!.k > 12 && (b[3] - b[1]) * view!.k > 12) { boxed(b); see(b); } return; } if (p) tap(p);
  };
  const tap = ([x, y]: [number, number]) => {
    if (job === 'plan' && walls) { let hit = -1, best = 14 / view!.k; walls.forEach((w, i) => { const d = Math.max(0, along(w, [x, y]).off - w.thick / 2); if (d < best) { best = d; hit = i; } }); if (hit < 0) return;
      const w = walls[hit], { s } = along(w, [x, y]), o = w.openings.findIndex(q => Math.abs(q.at - s) < q.width / 2);
      if (o >= 0 && !off.has(hit)) setWalls(walls.map((q, i) => (i !== hit ? q : { ...q, openings: q.openings.flatMap((k, j) => (j !== o ? [k] : k.kind === 'window' ? [] : [{ ...k, sure: true, kind: k.kind === 'door' ? 'window' as const : 'door' as const }])) }))); else toggle(hit); }
    if (job === 'part' && pic && active) { const k = real.current.w / size.w, i = Math.floor((x - active[0]) * k / pic.per), j = Math.floor((y - active[1]) * k / pic.per); if (i < 0 || j < 0 || i >= pic.w || j >= pic.h) return; const px = (x - active[0]) * k / pic.per, py = (y - active[1]) * k / pic.per, h = way === 'flat' ? undefined : pic.hollows.filter(h => px > h.box[0] && px < h.box[2] && py > h.box[1] && py < h.box[3]).sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0]; if (h) { leave(h.id); return; } const id = pic.label[j * pic.w + i]; if (id && pic.rooms.some(r => r.id === id)) mark(id); }
  };
  const toggle = (i: number) => setOff(s => { const t = new Set(s); if (!t.delete(i)) t.add(i); return t; }), mark = (id: number) => setHoles(h => { const l = h[key as ViewName] ?? []; return { ...h, [key]: l.includes(id) ? l.filter(x => x !== id) : [...l, id] }; });

  const leave = (id: number) => setSkip(s => { const l = s[key as ViewName] ?? []; return { ...s, [key]: l.includes(id) ? l.filter(x => x !== id) : [...l, id] }; }), left = skip[key as ViewName] ?? [];
  const pic = job === 'part' ? pics[key as ViewName] : undefined, cut = holes[key as ViewName] ?? [], paint = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = paint.current; if (!c || !pic) return; c.width = pic.w; c.height = pic.h; const g = c.getContext('2d')!, im = g.createImageData(pic.w, pic.h), on = new Set(cut); for (let i = 0; i < pic.body.length; i++) if (pic.body[i]) { const h = on.has(pic.label[i]); im.data.set(h ? [255, 80, 80, 150] : [56, 189, 248, 110], i * 4); } g.putImageData(im, 0, 0); }, [pic, cut]);
  const keep = useMemo(() => walls?.filter((_, i) => !off.has(i)) ?? [], [walls, off]), many = keep.flatMap(w => w.openings), doors = many.filter(o => o.kind === 'door').length, windows = many.filter(o => o.kind === 'window').length, gaps = many.length - doors - windows, unsure = many.filter(o => o.sure === false && o.kind !== 'opening').length, tall = read?.h;
  const ready = !!pics.front && wide > 0 && (way !== 'flat' || thick > 0) && (way !== 'views' || !!pics.top || !!pics.side);
  const buildPart = () => { const a: PartAsk = { way, holes, width: wide / upm, thick: thick / upm, flip, skip, name: sheet.name.slice(0, 80) }; ask({ part: a }, 'Building the part…'); };
  const m: Matrix = view ? [view.k, 0, 0, view.k, view.x, view.y] : [1, 0, 0, 1, -99999, 0], sx = (x: number) => x * (view?.k ?? 1) + (view?.x ?? 0), sy = (y: number) => y * (view?.k ?? 1) + (view?.y ?? 0);
  const count = (c: number, one: string) => `${c} ${one}${c === 1 ? '' : 's'}`;

  return <Dialog title="Build it in 3D" onClose={onClose} host={host} testid="cad-build"><div className="flex-1 min-h-0 flex flex-col-reverse md:flex-row">
    <div className="md:w-80 shrink-0 overflow-auto p-4 max-h-[48vh] md:max-h-none text-[13px]" style={{ background: '#15131d' }}>
      <Seg label="What is on the sheet" value={job} list={[['plan', 'Floor plan'], ['heights', 'Elevation'], ['part', 'Object']]} onPick={v => { setJob(v); setProblem(''); }}/>
      {job !== 'part' && <>
        {!sheet.scaled ? <><Say warn>This sheet has no scale yet, so everything would come out the wrong size.</Say>
            {sheet.dpi && <label className="block px-1 mb-3"><span className="block mb-1">Scale printed on the sheet</span><select className={`${field} w-full`} style={{ height: 40 }} value="" data-testid="build-scale" onChange={e => { const s = SCALES.find(x => x.label === e.target.value); if (s) onScale(setScale(sheet, s.ratio, units, s.label)); }}><option value="" disabled>Choose</option>{(['Architect', 'Engineer', 'Metric'] as const).map(k => <optgroup key={k} label={k}>{SCALES.filter(s => s.kind === k).map(s => <option key={s.label} value={s.label}>{s.label}</option>)}</optgroup>)}</select></label>}
            <button className="cad-btn w-full justify-center" style={{ height: 40 }} onClick={() => onScale()}>Set it from a length instead</button></>
          : job === 'heights' ? <><Say>Drag a box around one side of the building, or a section through it. Its heights are used when you build from the floor plan, on this sheet or another.</Say>
            {read && <><ul className="px-1 mb-2 text-[13px]" data-testid="build-heights">{(['top', 'door', 'head', 'sill'] as const).map(k => tall![k] !== undefined && <li key={k} className="flex justify-between py-1"><span>{MARK[k]}</span><b className="text-white">{fmtSmall(tall![k]! * upm)}</b></li>)}</ul><Say>Above the floor line, read from {read.from}. Check them against any sizes written on the sheet.</Say><button className="cad-btn w-full justify-center" style={{ height: 40 }} onClick={() => setJob('plan')}>Go to the floor plan</button></>}</>
          : !walls ? <Say>Drag a box around one floor plan. Leave out the title and the other drawings.</Say>
          : walls.length > 0 && <>
            <p className="px-1 text-[15px] font-semibold text-white" data-testid="build-count">{count(keep.length, 'wall')}, {count(doors, 'door')}, {count(windows, 'window')}{gaps > 0 && `, ${count(gaps, 'open gap')}`}</p>
            {unsure > 0 && <Say warn>{unsure === 1 ? 'One door or window is a best guess. It is' : `${unsure} doors or windows are best guesses. They are`} drawn with a dashed edge.</Say>}
            <Say>Look it over against the sheet. Tap a wall to leave it out. Tap a gap to change it: open gap, door, window, then closed up.</Say>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 mb-3 text-[12px]">{(['wall', 'door', 'window', 'opening'] as const).map(k => <li key={k} className="flex items-center gap-1.5"><i style={{ width: 14, height: 6, borderRadius: 2, background: INK[k] }}/>{k === 'opening' ? 'Open gap' : k[0].toUpperCase() + k.slice(1)}</li>)}</ul>
            <label className="flex items-center gap-2 px-1 mb-3"><span className="flex-1">Wall height</span><LengthBox value={height} units={units} fmt={fmt} label="Wall height" onSet={setHeight}/></label>
            {below && <label className="flex items-center gap-2 px-1 mb-3"><input type="checkbox" checked={stack} onChange={e => setStack(e.target.checked)} data-testid="build-stack"/>Set it on top of {below.name}</label>}
            <button className="cad-btn cad-primary w-full justify-center" style={{ height: 40 }} disabled={!keep.length} data-testid="build-add-walls" onClick={() => { const w = asWalls(keep, sheet, units, height, 'A-WALL', newId, tall), by = below && stack ? lineUp(w, below.walls) : null; onWalls(by ? slideWalls(w, by) : w); }}><Cube size={16}/>Build {count(keep.length, 'wall')}</button>
            <Say>{tall ? `Door and window heights come from ${read!.from}.` : 'A plan does not show heights. To read them off the drawing, pick Elevation above.'}{keep.some(w => w.via) ? ' Curved walls are built as short straight pieces, within 12 mm of the curve.' : ''}</Say></>}
      </>}
      {job === 'part' && <>
        <Seg label="How to build it" value={way} list={[['flat', 'Flat'], ['round', 'Turned'], ['views', '3 views']]} onPick={v => { setWay(v); setAt('front'); setProblem(''); }}/>
        <Say>{way === 'flat' ? 'One face with a thickness: plates, brackets, gears.' : way === 'round' ? 'A side view spun round its upright middle line: columns, knobs, vases.' : 'The front, top and right-hand side views cut together. Two are enough.'}</Say>
        {way === 'views' && <div className="flex gap-1 my-2" role="group" aria-label="Which view to box">{VIEWS.map(([v, name]) => <button key={v} className={`cad-btn${at === v ? ' cad-on' : ''}`} style={{ flex: 1, justifyContent: 'center', height: 36, padding: '0 6px' }} aria-pressed={at === v} data-testid={`build-view-${v}`} onClick={() => setAt(v)}>{name}{pics[v] ? ' ✓' : ''}</button>)}</div>}
        {!pic ? <Say>{way === 'views' ? `Drag a box around the ${VIEWS.find(v => v[0] === at)![1].toLowerCase()} view.` : 'Drag a box around the view.'}</Say> : <>
          <Say>Blue is solid and red is cut through. Tap an area to change it.</Say>
          {pic.hollows.length > 0 && way !== 'flat' && <><Say>{pic.section ? 'This view is a section. Areas without hatching are hollow.' : `${count(pic.hollows.length, 'hidden hollow')} found from the dashed lines.`} They are outlined in violet.</Say><div className="px-1 mb-2 text-[12px]">{pic.hollows.slice(0, 20).map((h, i) => <label key={h.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={!left.includes(h.id)} data-testid={`build-hollow-${i}`} onChange={() => leave(h.id)}/>Hollow {i + 1}</label>)}</div></>}
          {pic.rooms.length > 0 && <details className="px-1 mb-2 text-[12px]"><summary className="cursor-pointer py-1">{count(cut.length, 'hole')} of {count(pic.rooms.length, 'area')}</summary><div className="max-h-36 overflow-auto">{pic.rooms.slice().sort((a, b) => b.size - a.size).slice(0, 40).map((r, i) => <label key={r.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={cut.includes(r.id)} onChange={() => mark(r.id)}/>Area {i + 1}{r.round ? ', round' : ''}</label>)}</div></details>}</>}
        <label className="flex items-center gap-2 px-1 mt-2"><span className="flex-1">Real width of the front view</span><LengthBox value={wide} units={units} fmt={d => (d ? fmtSmall(d) : '')} label="Real width of the front view" onSet={setWide}/></label>
        {way === 'flat' && <label className="flex items-center gap-2 px-1 mt-2"><span className="flex-1">Thickness</span><LengthBox value={thick} units={units} fmt={d => (d ? fmtSmall(d) : '')} label="Thickness" onSet={setThick}/></label>}
        {way === 'views' && pics.side && <label className="flex items-center gap-2 px-1 mt-2"><input type="checkbox" checked={flip} onChange={e => setFlip(e.target.checked)}/>The side view is from the left</label>}
        <button className="cad-btn cad-primary w-full justify-center mt-3" style={{ height: 40 }} disabled={!ready || !!busy} data-testid="build-go" onClick={buildPart}><Cube size={16}/>Build it</button>
        <Say>{way === 'views' ? 'Dashed lines and section views show hidden hollows. Each one needs a second view to give its shape. Anything no view shows comes out solid.' : 'Check the size against the drawing before you make anything from it.'} Undo brings your drawing back.</Say>
      </>}
      {problem && <Say warn>{problem}</Say>}
    </div>
    <div ref={table} className="flex-1 min-w-0 min-h-0 relative overflow-hidden outline-none" style={{ background: '#e9e4d8', touchAction: 'none', cursor: pan ? 'grab' : 'crosshair' }} data-testid="build-table" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <SheetImage full={src} preview={sheet.image} alt={sheet.name} matrix={m} view={area} guess={{ w: size.w, h: size.h }} onSize={s => setSize(was => { if (s.w !== was.w) { const k = s.w / was.w; setView(v => (v ? { ...v, k: v.k / k } : v)); setBoxes(b => Object.fromEntries(Object.entries(b).map(([a, x]) => [a, x!.map(q => q * k)]))); } return { w: s.w, h: s.h }; })}/>
      {pic && active && view && <canvas ref={paint} aria-hidden style={{ position: 'absolute', pointerEvents: 'none', left: sx(active[0]), top: sy(active[1]), width: pic.w * pic.per * size.w / real.current.w * view.k, height: pic.h * pic.per * size.w / real.current.w * view.k }}/>}
      {view && <svg className="absolute inset-0 w-full h-full" style={{ pointerEvents: 'none' }} aria-hidden>
        {(job !== 'part' ? [job] as const : way === 'views' ? VIEWS.map(v => v[0]) : (['front'] as const)).map(k => { const b = k === key && drag ? drag : boxes[k]; return b && <g key={k}><rect x={sx(b[0])} y={sy(b[1])} width={(b[2] - b[0]) * view.k} height={(b[3] - b[1]) * view.k} fill={drag && k === key ? 'rgba(2,132,199,.12)' : 'none'} stroke="#0284c7" strokeWidth={k === key ? 2 : 1} strokeDasharray="6 4"/>{job === 'part' && way === 'views' && <text x={sx(b[0]) + 6} y={sy(b[1]) + 18} fontSize={13} fontWeight={700} fill="#075985">{VIEWS.find(v => v[0] === k)![1]}</text>}</g>; })}
        {job === 'plan' && walls?.map((w, i) => { const l = lengthOf(w), t = Math.max(4, w.thick * view.k), on = !off.has(i); return <g key={i} opacity={on ? 0.82 : 0.3}><path d={stretch(w, 0, l, sx, sy)} fill="none" stroke={on ? INK.wall : '#64748b'} strokeWidth={t} strokeLinecap="square" strokeDasharray={on ? undefined : '4 8'}/>{on && w.openings.map((o, j) => <g key={j}><path d={stretch(w, o.at - o.width / 2, o.at + o.width / 2, sx, sy)} fill="none" stroke={INK[o.kind]} strokeWidth={t}/>{o.sure === false && o.kind !== 'opening' && <path d={stretch(w, o.at - o.width / 2, o.at + o.width / 2, sx, sy)} fill="none" stroke="#0d0c12" strokeWidth={2} strokeDasharray="3 3"/>}</g>)}</g>; })}
        {pic && active && way !== 'flat' && pic.hollows.map(h => { const k = pic.per * size.w / real.current.w; return <path key={h.id} d={`${h.loop.map((p, i) => `${i ? 'L' : 'M'}${sx(active[0] + p[0] * k)} ${sy(active[1] + p[1] * k)}`).join('')}Z`} fill={left.includes(h.id) ? 'none' : 'rgba(139,92,246,.35)'} stroke="#7c3aed" strokeWidth={2} strokeDasharray={left.includes(h.id) ? '3 5' : undefined}/>; })}
        {job === 'heights' && boxes.heights && marks.map(m => <g key={m.what}><line x1={sx(boxes.heights![0])} x2={sx(boxes.heights![2])} y1={sy(m.y)} y2={sy(m.y)} stroke="#0284c7" strokeWidth={2}/><text x={sx(boxes.heights![0]) + 6} y={sy(m.y) - 4} fontSize={13} fontWeight={700} fill="#075985" stroke="#e9e4d8" strokeWidth={3} paintOrder="stroke">{MARK[m.what]}</text></g>)}
      </svg>}
      {busy && <p role="status" className="absolute left-4 top-4 rounded-lg px-3 py-2 text-[13px]" style={{ background: '#0d0c12' }}>{busy}</p>}
      <div className="absolute left-4 bottom-4 flex gap-1 rounded-xl p-1" style={{ background: 'rgba(13,12,18,.92)' }}>
        <button className={`cad-mini${pan ? '' : ' cad-on'}`} style={{ width: 40, height: 40 }} aria-pressed={!pan} aria-label="Draw a box" title="Draw a box" onClick={() => setPan(false)}><Crop size={18}/></button><button className={`cad-mini${pan ? ' cad-on' : ''}`} style={{ width: 40, height: 40 }} aria-pressed={pan} aria-label="Move the sheet" title="Move the sheet" onClick={() => setPan(true)}><Hand size={18}/></button>
        <button className="cad-mini" style={{ width: 40, height: 40 }} aria-label="Zoom in" onClick={() => zoom(1.5)}><Plus size={18}/></button><button className="cad-mini" style={{ width: 40, height: 40 }} aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}><Minus size={18}/></button><button className="cad-mini" style={{ width: 40, height: 40 }} aria-label="See the whole sheet" onClick={() => see([0, 0, size.w, size.h])}><Maximize size={17}/></button>
      </div>
    </div>
  </div></Dialog>;
};
