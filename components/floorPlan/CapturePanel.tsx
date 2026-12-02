import React, { useRef, useState } from 'react';
import { Camera, Film, Ruler, Sparkles, Link2, Loader2, MousePointerClick, Check } from 'lucide-react';
import { analyzeVenue, fileToImg, imgUrl, videoKeyframes, type Img, type Lane } from '../../services/floorPlan/client';
import { dxfToRoom } from '../../services/floorPlan/cad';
import { formatArea } from '../../services/floorPlan/units';
import { rescaleRoom, roomFromTrace, type TraceInput } from '../../services/floorPlan/capture';
import { polygonArea, stitchRooms } from '../../services/floorPlan/geometry';
import type { FloorPlan, OpeningKind, Pt, Room } from '../../services/floorPlan/model';
import type { VisionResult } from '../../services/floorPlan/capture';
import { Btn, Empty, Field, Section, inputCls } from './ui';

type Step = 'SCALE' | 'RECT' | 'CORNERS' | 'DOORS' | 'COLUMNS';

export default function CapturePanel({ plan, onChange, onAttach }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; onAttach?: (file: File, kind: 'PHOTO' | 'VIDEO' | 'VENUE_DIAGRAM') => void }) {
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const [frames, setFrames] = useState<Img[]>([]);
  const [source, setSource] = useState<'PHOTOS' | 'VIDEO'>('PHOTOS');
  const [vision, setVision] = useState<(VisionResult & { lane?: Lane; model?: string }) | null>(null);
  const [visionLane, setVisionLane] = useState<'AUTO' | 'LOCAL' | 'CLOUD'>('AUTO');
  const [dxfNote, setDxfNote] = useState('');
  const [hint, setHint] = useState('');
  // Trace state
  const [traceImg, setTraceImg] = useState<string | null>(null);
  const [mode, setMode] = useState<TraceInput['mode']>('TOP_DOWN');
  const [step, setStep] = useState<Step>('SCALE');
  const [pts, setPts] = useState<Record<Step, Pt[]>>({ SCALE: [], RECT: [], CORNERS: [], DOORS: [], COLUMNS: [] });
  const [refFt, setRefFt] = useState(6); const [refW, setRefW] = useState(3); const [refD, setRefD] = useState(3);
  const imgRef = useRef<HTMLImageElement>(null);
  // Stitch state
  const [stitch, setStitch] = useState<{ a?: string; da?: string; b?: string; db?: string }>({});
  const [tape, setTape] = useState<{ roomId?: string; wall: number; ft: number }>({ wall: 0, ft: 0 });

  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setErr(''); try { await fn(); } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(''); } };

  const onPhotos = (files: FileList | null) => files?.length && run('Reading photos…', async () => {
    const list = [...files].slice(0, 8);
    list.forEach(f => onAttach?.(f, 'PHOTO'));
    setSource('PHOTOS'); setFrames(await Promise.all(list.map(f => fileToImg(f))));
  });
  const onVideo = (file?: File) => file && run('Finding the sharpest frames…', async () => {
    onAttach?.(file, 'VIDEO');
    setSource('VIDEO'); setFrames(await videoKeyframes(file, 8, 0.5, p => setBusy(`Scanning walkthrough… ${Math.round(p * 100)}%`)));
  });
  const analyze = () => run('Reconstructing the venue…', async () => { setVision(await analyzeVenue(frames, { source, hint, prefer: visionLane === 'AUTO' ? undefined : visionLane })); });

  const useRooms = (replace: boolean) => {
    if (!vision?.rooms.length) return;
    const rooms = replace ? vision.rooms : [...plan.rooms, ...vision.rooms.map((r, k) => ({ ...r, polygon: r.polygon.map(p => ({ x: p.x + offsetX(plan) + k * 10, y: p.y })) }))];
    onChange({ ...plan, rooms, primaryRoomId: replace ? vision.rooms[0].id : plan.primaryRoomId, items: replace ? [] : plan.items, brief: { ...plan.brief, notes: [plan.brief.notes, vision.style && `Venue style: ${vision.style}`, vision.palette?.length && `Venue palette: ${vision.palette.join(', ')}`].filter(Boolean).join(' · ') } }, replace ? 'Venue from photos' : 'Add captured room');
    setVision(null); setFrames([]);
  };

  // Trace: click on the image → image pixel coordinates.
  const click = (e: React.MouseEvent<HTMLImageElement>) => {
    const el = imgRef.current!; const r = el.getBoundingClientRect();
    const p = { x: ((e.clientX - r.left) / r.width) * el.naturalWidth, y: ((e.clientY - r.top) / r.height) * el.naturalHeight };
    setPts(s => {
      const cur = s[step];
      if ((step === 'SCALE' && cur.length >= 2) || (step === 'RECT' && cur.length >= 4)) return s;
      return { ...s, [step]: [...cur, p] };
    });
  };
  const buildTrace = () => run('Building room…', async () => {
    const doorPts = pts.DOORS;
    const doors = Array.from({ length: Math.floor(doorPts.length / 2) }, (_, k) => ({ a: doorPts[k * 2], b: doorPts[k * 2 + 1], kind: (k === 0 ? 'DOUBLE_DOOR' : 'EXIT') as OpeningKind, mainEntry: k === 0 }));
    const room = roomFromTrace({ mode, scaleRef: mode === 'TOP_DOWN' && pts.SCALE.length === 2 ? { a: pts.SCALE[0], b: pts.SCALE[1], ft: refFt } : undefined, rectRef: mode === 'PERSPECTIVE' && pts.RECT.length === 4 ? { pts: pts.RECT, widthFt: refW, depthFt: refD } : undefined, corners: pts.CORNERS, doors, columns: pts.COLUMNS, name: 'Traced room' });
    onChange({ ...plan, rooms: [room], primaryRoomId: room.id, items: [] }, 'Venue from trace');
    setTraceImg(null); setPts({ SCALE: [], RECT: [], CORNERS: [], DOORS: [], COLUMNS: [] });
  });

  const STEPS: { key: Step; label: string; need: string }[] = mode === 'TOP_DOWN'
    ? [{ key: 'SCALE', label: '1 · Scale', need: 'Click both ends of something you know the length of (a wall, a 6 ft double door).' }, { key: 'CORNERS', label: '2 · Corners', need: 'Click every room corner in order around the room.' }, { key: 'DOORS', label: '3 · Doors', need: 'Click the two sides of each door. First pair = main entrance.' }, { key: 'COLUMNS', label: '4 · Columns', need: 'Click each column or obstruction (optional).' }]
    : [{ key: 'RECT', label: '1 · Reference', need: 'Click the 4 corners of a floor rectangle you know (dance-floor panel, rug, stage deck), going around it.' }, { key: 'CORNERS', label: '2 · Corners', need: 'Click the room corners where walls meet the FLOOR, in order.' }, { key: 'DOORS', label: '3 · Doors', need: 'Click both sides of each door at floor level.' }, { key: 'COLUMNS', label: '4 · Columns', need: 'Click where columns meet the floor (optional).' }];
  const COLORS: Record<Step, string> = { SCALE: '#22d3ee', RECT: '#22d3ee', CORNERS: '#FF8C00', DOORS: '#22c55e', COLUMNS: '#e879f9' };

  return (
    <div className="space-y-5">
      <Section title="From photos or a walkthrough video (AI)">
        <p className="text-[11px] leading-relaxed text-white/50">Wide shots that show corners and doors work best. A 30-60 s slow walkthrough video is ideal — we pick the 8 sharpest frames. Rooms come back to scale with the clues the model used and a confidence score; confirm one wall with a tape measure below.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 p-3 text-[11px] font-semibold text-white/75 hover:bg-white/[0.04]"><Camera size={14} /> Photos<input type="file" accept="image/*" multiple className="hidden" onChange={e => onPhotos(e.target.files)} /></label>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 p-3 text-[11px] font-semibold text-white/75 hover:bg-white/[0.04]"><Film size={14} /> Video<input type="file" accept="video/*" className="hidden" onChange={e => onVideo(e.target.files?.[0])} /></label>
        </div>
        {frames.length > 0 && <>
          <div className="grid grid-cols-4 gap-1">{frames.map((f, k) => <img key={k} src={imgUrl(f)} alt={`Frame ${k + 1}`} className="aspect-video w-full rounded object-cover" />)}</div>
          <input className={inputCls} placeholder="Notes for the surveyor (e.g. 'the long wall is about 90 ft')" value={hint} onChange={e => setHint(e.target.value)} />
          <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Vision model">
            {([['AUTO', 'Auto (on-device first)'], ['LOCAL', 'On-device Gemma'], ['CLOUD', 'Cloud']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={visionLane === k} onClick={() => setVisionLane(k)} className={`rounded-md px-2 py-1 text-[10px] font-bold ${visionLane === k ? 'bg-white text-black' : 'bg-white/[0.06] text-white/55'}`}>{l}</button>)}
          </div>
          <p className="text-[10px] text-white/35">On-device uses a multimodal Gemma 3/4 in the Plajah desktop app (its mmproj file beside the model); photos never leave your PC. Auto falls back to the cloud when none is installed.</p>
          <Btn kind="primary" className="w-full" disabled={!!busy} onClick={analyze}><Sparkles size={12} /> Reconstruct floor plan</Btn>
        </>}
        {vision && (
          <div className="space-y-2 rounded-xl border border-[#FF8C00]/30 bg-[#FF8C00]/5 p-2.5">
            <div className="text-[10px] text-white/45">Read by {vision.lane === 'LOCAL' ? `your PC (${vision.model || 'on-device model'}) — nothing uploaded` : `the cloud (${vision.model || 'Gemini'})`}</div>
            {vision.rooms.map(r => <div key={r.id} className="text-[11px] text-white/80"><b>{r.name}</b> — {Math.round(polygonArea(r.polygon)).toLocaleString()} sq ft, {r.ceilingFt} ft ceiling, {r.openings.length} openings, {r.features.length} features · confidence {Math.round((r.source?.confidence ?? 0) * 100)}%</div>)}
            {vision.clues.length > 0 && <div className="text-[10px] text-white/45">Scale clues: {vision.clues.slice(0, 4).join(' · ')}</div>}
            {vision.existing.length > 0 && <div className="text-[10px] text-white/45">Already there: {vision.existing.map(e => `${e.count} ${e.type}`).join(', ')}</div>}
            {vision.notes && <div className="text-[10px] text-white/45">{vision.notes}</div>}
            <div className="flex gap-2"><Btn kind="primary" onClick={() => useRooms(true)}><Check size={12} /> Use as venue</Btn><Btn onClick={() => useRooms(false)}>Add as extra room</Btn></div>
          </div>
        )}
      </Section>

      <Section title="Import the venue's CAD drawing (DXF)">
        <p className="text-[11px] leading-relaxed text-white/50">Exact geometry from the venue's or production company's AutoCAD / Vectorworks / Vivien file: walls (closed polylines or lines), columns, and door swings. Units come from the file; save DWG as DXF first.</p>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 p-2.5 text-[11px] font-semibold text-white/75 hover:bg-white/[0.04]"><Ruler size={13} /> Choose .dxf<input type="file" accept=".dxf,application/dxf,image/vnd.dxf" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void run('Reading CAD drawing…', async () => {
          const r = dxfToRoom(await f.text(), { name: f.name.replace(/\.dxf$/i, '') });
          onChange({ ...plan, rooms: [r.room], primaryRoomId: r.room.id, items: [] }, 'Venue from CAD');
          setDxfNote(`${r.room.name}: ${formatArea(polygonArea(r.room.polygon))}, ${r.stats.doors} door(s), ${r.stats.columns} column(s). ${r.unitsNote}.${r.stats.doors === 0 ? ' No door swings found — add the entrance and exits in Event → Room.' : ''}`);
        }); }} /></label>
        {dxfNote && <p className="text-[11px] text-emerald-200">{dxfNote}</p>}
      </Section>

      <Section title="Trace a diagram or photo (exact, offline)">
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => { setMode('TOP_DOWN'); setStep('SCALE'); }} className={`rounded-lg border p-2 text-[11px] font-semibold ${mode === 'TOP_DOWN' ? 'border-[#FF8C00] bg-[#FF8C00]/10 text-white' : 'border-white/10 text-white/60'}`}>Venue diagram / PDF</button>
          <button type="button" onClick={() => { setMode('PERSPECTIVE'); setStep('RECT'); }} className={`rounded-lg border p-2 text-[11px] font-semibold ${mode === 'PERSPECTIVE' ? 'border-[#FF8C00] bg-[#FF8C00]/10 text-white' : 'border-white/10 text-white/60'}`}>Floor photo (perspective)</button>
        </div>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 p-2.5 text-[11px] font-semibold text-white/75 hover:bg-white/[0.04]"><MousePointerClick size={13} /> Choose image<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) { onAttach?.(f, 'VENUE_DIAGRAM'); setTraceImg(URL.createObjectURL(f)); setPts({ SCALE: [], RECT: [], CORNERS: [], DOORS: [], COLUMNS: [] }); setStep(mode === 'TOP_DOWN' ? 'SCALE' : 'RECT'); } }} /></label>
        {traceImg && <>
          <div className="flex flex-wrap gap-1">{STEPS.map(s => <button key={s.key} type="button" onClick={() => setStep(s.key)} className={`rounded-md px-2 py-1 text-[10px] font-bold ${step === s.key ? 'bg-white text-black' : 'bg-white/[0.06] text-white/60'}`}>{s.label} ({pts[s.key].length})</button>)}</div>
          <p className="text-[11px] text-white/60">{STEPS.find(s => s.key === step)?.need}</p>
          {step === 'SCALE' && <Field label="That distance is (ft)"><input type="number" className={inputCls} value={refFt} onChange={e => setRefFt(Number(e.target.value) || 1)} /></Field>}
          {step === 'RECT' && <div className="grid grid-cols-2 gap-2"><Field label="Width ft"><input type="number" className={inputCls} value={refW} onChange={e => setRefW(Number(e.target.value) || 1)} /></Field><Field label="Depth ft"><input type="number" className={inputCls} value={refD} onChange={e => setRefD(Number(e.target.value) || 1)} /></Field></div>}
          <div className="relative overflow-hidden rounded-lg border border-white/10">
            <img ref={imgRef} src={traceImg} alt="Trace source" onClick={click} className="block w-full cursor-crosshair" />
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${imgRef.current?.naturalWidth || 1} ${imgRef.current?.naturalHeight || 1}`} preserveAspectRatio="none">
              {(Object.keys(pts) as Step[]).map(k => <g key={k}>{pts[k].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={Math.max(4, (imgRef.current?.naturalWidth || 800) / 160)} fill={COLORS[k]} stroke="#000" strokeWidth={1} />)}{(k === 'CORNERS' || k === 'RECT') && pts[k].length > 1 && <polygon points={pts[k].map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={COLORS[k]} strokeWidth={Math.max(2, (imgRef.current?.naturalWidth || 800) / 400)} />}</g>)}
            </svg>
          </div>
          <div className="flex gap-2"><Btn onClick={() => setPts(s => ({ ...s, [step]: s[step].slice(0, -1) }))}>Undo point</Btn><Btn kind="primary" disabled={pts.CORNERS.length < 3 || !!busy} onClick={buildTrace}><Ruler size={12} /> Build room</Btn></div>
        </>}
      </Section>

      <Section title="Confirm scale with one tape measurement">
        <div className="grid grid-cols-3 gap-2">
          <Field label="Room"><select className={inputCls} value={tape.roomId || plan.primaryRoomId} onChange={e => setTape(t => ({ ...t, roomId: e.target.value }))}>{plan.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Wall #"><input type="number" min={0} className={inputCls} value={tape.wall} onChange={e => setTape(t => ({ ...t, wall: Number(e.target.value) || 0 }))} /></Field>
          <Field label="Measured ft"><input type="number" className={inputCls} value={tape.ft || ''} onChange={e => setTape(t => ({ ...t, ft: Number(e.target.value) || 0 }))} /></Field>
        </div>
        <Btn disabled={!tape.ft} onClick={() => { const id = tape.roomId || plan.primaryRoomId; onChange({ ...plan, rooms: plan.rooms.map(r => (r.id === id ? rescaleRoom(r, tape.wall, tape.ft) : r)) }, 'Rescale room'); }}><Ruler size={12} /> Rescale room</Btn>
      </Section>

      <Section title="Stitch rooms through a shared doorway">
        {plan.rooms.length < 2 ? <Empty>Capture or add a second room (foyer, cocktail terrace, ceremony room), then join it here. Egress and flow checks walk through the link.</Empty> : <>
          <div className="grid grid-cols-2 gap-2">
            {(['a', 'b'] as const).map(side => {
              const rid = stitch[side]; const room = plan.rooms.find(r => r.id === rid);
              return <div key={side} className="space-y-1.5">
                <select className={inputCls} value={rid || ''} onChange={e => setStitch(s => ({ ...s, [side]: e.target.value, [side === 'a' ? 'da' : 'db']: undefined }))}><option value="">{side === 'a' ? 'Anchor room' : 'Room to attach'}</option>{plan.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <select className={inputCls} disabled={!room} value={stitch[side === 'a' ? 'da' : 'db'] || ''} onChange={e => setStitch(s => ({ ...s, [side === 'a' ? 'da' : 'db']: e.target.value }))}><option value="">Doorway…</option>{room?.openings.filter(o => o.kind !== 'WINDOW').map(o => <option key={o.id} value={o.id}>{o.kind.toLowerCase()} · wall {o.wall}</option>)}</select>
              </div>;
            })}
          </div>
          <Btn disabled={!stitch.a || !stitch.b || !stitch.da || !stitch.db || stitch.a === stitch.b} onClick={() => run('Stitching…', async () => {
            const A = plan.rooms.find(r => r.id === stitch.a)!, B = plan.rooms.find(r => r.id === stitch.b)!;
            const { a, b } = stitchRooms(A, stitch.da!, B, stitch.db!);
            onChange({ ...plan, rooms: plan.rooms.map(r => (r.id === a.id ? a : r.id === b.id ? b : r)) }, 'Stitch rooms');
          })}><Link2 size={12} /> Stitch</Btn>
          <div className="text-[11px] text-white/50">Event room: <select className="bg-transparent text-white underline" value={plan.primaryRoomId} onChange={e => onChange({ ...plan, primaryRoomId: e.target.value }, 'Primary room')}>{plan.rooms.map((r: Room) => <option key={r.id} value={r.id} className="bg-black">{r.name}</option>)}</select></div>
        </>}
      </Section>
      {busy && <p className="flex items-center gap-2 text-[11px] text-white/60"><Loader2 size={12} className="animate-spin" /> {busy}</p>}
      {err && <p role="alert" className="text-[11px] text-red-300">{err}</p>}
    </div>
  );
}

function offsetX(plan: FloorPlan) { return Math.max(...plan.rooms.flatMap(r => r.polygon.map(p => p.x))) + 12; }
