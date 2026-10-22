// Photo → wrap template: upload a straight-on side photo, mark one known length (a wheel's diameter or a tape),
// detect or click-trace the body outline, and get scaled driver + passenger surfaces (photo-traced).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { mirrorSurface, photoSurface, scaleFromReference, silhouetteMask, traceOutline, type PxPoint, type PxWheel } from '../../../services/print/vehiclePhoto';
import { templateFromSurfaces, type VehicleModelTemplate } from '../../../services/print/vehicleModels';

type Mode = 'ref' | 'wheel' | 'ground' | 'trace' | null;
const MAX_W = 1400;

const Btn: React.FC<{ on?: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }> = ({ on, onClick, children, disabled }) => (
  <button type="button" disabled={disabled} onClick={onClick}
    className={`rounded-md border px-2 py-1 text-xs disabled:opacity-40 ${on ? 'border-sky-300/60 bg-sky-500/20 text-white' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'}`}>{children}</button>
);

interface Props {
  onTemplate: (t: VehicleModelTemplate | null) => void;
  /** Dev lab only: a built-in sample photo. */
  sampleSrc?: string;
}

const PhotoTracer: React.FC<Props> = ({ onTemplate, sampleSrc }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const pixels = useRef<ImageData | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [ref, setRef] = useState<PxPoint[]>([]);
  const [refKind, setRefKind] = useState<'wheel' | 'tape'>('wheel');
  const [knownIn, setKnownIn] = useState(29);
  const [wheels, setWheels] = useState<PxWheel[]>([]);
  const [pendingWheel, setPendingWheel] = useState<PxPoint | null>(null);
  const [groundY, setGroundY] = useState<number | null>(null);
  const [tolerance, setTolerance] = useState(60);
  const [outline, setOutline] = useState<PxPoint[]>([]);
  const [manual, setManual] = useState<PxPoint[]>([]);
  const [side, setSide] = useState<'driver-side' | 'passenger-side'>('driver-side');
  const [frontAt, setFrontAt] = useState<'left' | 'right'>('left');
  const [err, setErr] = useState('');

  const load = (url: string) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_W / img.naturalWidth), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0, w, h);
      pixels.current = g.getImageData(0, 0, w, h);
      setSrc(c.toDataURL('image/jpeg', 0.85)); setSize({ w, h });
      setRef([]); setWheels([]); setGroundY(null); setOutline([]); setManual([]); setErr(''); setMode('ref');
    };
    img.onerror = () => setErr('Could not read that image.');
    img.src = url;
  };
  const onFile = (f: File | undefined) => { if (!f) return; const r = new FileReader(); r.onload = () => load(String(r.result)); r.readAsDataURL(f); };

  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!size || !mode) return;
    const b = e.currentTarget.getBoundingClientRect();
    const p = { x: ((e.clientX - b.left) / b.width) * size.w, y: ((e.clientY - b.top) / b.height) * size.h };
    if (mode === 'ref') setRef(r => (r.length >= 2 ? [p] : [...r, p]));
    else if (mode === 'wheel') {
      if (!pendingWheel) setPendingWheel(p);
      else { setWheels(w => [...w, { cx: pendingWheel.x, cy: pendingWheel.y, r: Math.hypot(p.x - pendingWheel.x, p.y - pendingWheel.y) }]); setPendingWheel(null); }
    } else if (mode === 'ground') { setGroundY(p.y); setMode(null); }
    else if (mode === 'trace') setManual(m => [...m, p]);
  };

  const detect = () => {
    if (!pixels.current) return;
    const img = pixels.current;
    const mask = silhouetteMask(img, { tolerance, groundY: groundY ?? undefined });
    const pts = traceOutline(mask, img.width, img.height);
    if (pts.length < 20) { setErr('No clear vehicle shape found — try a higher tolerance, set the ground line, or trace by clicking.'); setOutline([]); return; }
    const area = mask.reduce((a, v) => a + v, 0) / (img.width * img.height);
    setErr(area > 0.9 ? 'The detected shape fills the whole photo — the background is too busy. Trace by clicking instead.' : '');
    setOutline(pts); setManual([]);
  };

  const inPerPx = useMemo(() => { try { return ref.length === 2 ? scaleFromReference(ref[0], ref[1], knownIn) : null; } catch { return null; } }, [ref, knownIn]);
  const active = manual.length >= 3 ? manual : outline;

  useEffect(() => {
    if (!inPerPx || active.length < 3) { onTemplate(null); return; }
    try {
      const s = photoSurface({ outlinePx: active, inPerPx, side, frontAt, wheels });
      const surfaces = side === 'driver-side' ? [s, mirrorSurface(s)] : [mirrorSurface(s), s];
      onTemplate(templateFromSurfaces({
        make: 'Photo', model: 'traced vehicle', years: [new Date().getFullYear(), new Date().getFullYear()], configLabel: `side ${s.w.toFixed(0)}×${s.h.toFixed(0)} in`,
        surfaces, trust: 'photo-traced', lengthIn: Math.round(s.w * 10) / 10, heightIn: Math.round(s.h * 10) / 10,
        notes: [`Scaled from one ${refKind === 'wheel' ? 'wheel diameter' : 'tape'} reference of ${knownIn} in. Lens distortion and any angle off square shrink the far end — measure before print.`,
          'The other side is a mirror of the traced side; door layouts usually differ (sliding door, fuel door).'],
      }));
      setErr('');
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); onTemplate(null); }
  }, [inPerPx, active, side, frontAt, wheels, refKind, knownIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const sw = size ? Math.max(1.5, size.w / 500) : 1;
  const poly = (pts: PxPoint[]) => pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="cursor-pointer rounded-md border border-white/15 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10">
          Upload side photo<input type="file" accept="image/*" className="hidden" onChange={e => onFile(e.target.files?.[0])} />
        </label>
        {sampleSrc && <Btn onClick={() => load(sampleSrc)}>Try a sample</Btn>}
      </div>
      <div className="text-[11px] leading-snug text-white/45">Stand square to the side, camera at mid-body height, as far back as you can and zoomed in (less distortion). One known length sets the scale.</div>

      {src && size && (
        <>
          <div className="relative overflow-hidden rounded-md border border-white/10" data-testid="photo-stage">
            <img src={src} alt="Vehicle side" className="block w-full" />
            <svg viewBox={`0 0 ${size.w} ${size.h}`} className={`absolute inset-0 h-full w-full ${mode ? 'cursor-crosshair' : ''}`} onClick={click}>
              {active.length > 2 && <polygon points={poly(active)} fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth={sw} />}
              {manual.length > 0 && manual.length < 3 && <polyline points={poly(manual)} fill="none" stroke="#38bdf8" strokeWidth={sw} />}
              {ref.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={sw * 3} fill="#facc15" />)}
              {ref.length === 2 && <line x1={ref[0].x} y1={ref[0].y} x2={ref[1].x} y2={ref[1].y} stroke="#facc15" strokeWidth={sw} />}
              {wheels.map((w, i) => <circle key={i} cx={w.cx} cy={w.cy} r={w.r} fill="none" stroke="#a3a3a3" strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 3}`} />)}
              {pendingWheel && <circle cx={pendingWheel.x} cy={pendingWheel.y} r={sw * 3} fill="#a3a3a3" />}
              {groundY != null && <line x1={0} y1={groundY} x2={size.w} y2={groundY} stroke="#f472b6" strokeWidth={sw} strokeDasharray={`${sw * 6} ${sw * 4}`} />}
            </svg>
          </div>

          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-[0.14em] text-white/45">1 · Scale</div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn on={mode === 'ref'} onClick={() => setMode('ref')}>Mark reference ({ref.length}/2)</Btn>
              <Btn on={refKind === 'wheel'} onClick={() => { setRefKind('wheel'); setKnownIn(29); }}>Wheel ⌀</Btn>
              <Btn on={refKind === 'tape'} onClick={() => setRefKind('tape')}>Tape</Btn>
              <label className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs">
                <input aria-label="Reference length" type="number" min={1} step={0.25} value={knownIn} onChange={e => { const v = parseFloat(e.target.value); if (v > 0) setKnownIn(v); }} className="w-16 bg-transparent text-white outline-none" />
                <span className="text-white/40">in</span>
              </label>
            </div>
            <div className="text-[11px] text-white/40">{refKind === 'wheel' ? 'Click the top and bottom of one tyre; enter its overall diameter (from the sidewall size, e.g. 235/65R16 ≈ 28.0 in).' : 'Click both ends of a tape or a known body length.'}{inPerPx ? ` · ${(1 / inPerPx).toFixed(1)} px per inch` : ''}</div>

            <div className="text-[10px] uppercase tracking-[0.14em] text-white/45">2 · Outline</div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn on={mode === 'ground'} onClick={() => setMode('ground')}>Set ground line</Btn>
              <label className="flex items-center gap-1 text-[11px] text-white/50">Tolerance
                <input type="range" min={15} max={160} value={tolerance} onChange={e => setTolerance(+e.target.value)} />
              </label>
              <Btn onClick={detect}>Detect outline</Btn>
              <Btn on={mode === 'trace'} onClick={() => { setMode('trace'); setManual([]); }}>Trace by clicking</Btn>
              {manual.length > 0 && <Btn onClick={() => setManual(m => m.slice(0, -1))}>Undo point</Btn>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn on={mode === 'wheel'} onClick={() => setMode('wheel')}>Mark wheels ({wheels.length})</Btn>
              {wheels.length > 0 && <Btn onClick={() => setWheels([])}>Clear wheels</Btn>}
              <span className="text-[11px] text-white/40">centre, then the tyre edge</span>
            </div>

            <div className="text-[10px] uppercase tracking-[0.14em] text-white/45">3 · Which side</div>
            <div className="flex flex-wrap gap-2">
              <Btn on={side === 'driver-side'} onClick={() => setSide('driver-side')}>Driver side</Btn>
              <Btn on={side === 'passenger-side'} onClick={() => setSide('passenger-side')}>Passenger side</Btn>
              <Btn on={frontAt === 'left'} onClick={() => setFrontAt('left')}>Front at left</Btn>
              <Btn on={frontAt === 'right'} onClick={() => setFrontAt('right')}>Front at right</Btn>
            </div>
          </div>
        </>
      )}
      {err && <div className="rounded-md border border-red-400/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-200">{err}</div>}
    </div>
  );
};

export default PhotoTracer;
