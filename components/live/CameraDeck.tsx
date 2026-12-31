// CameraDeck — the small on-camera controls for capture surfaces: lens pills (.5 / 1 / 2), the swipeable
// effect-lens row, a bottom sheet for everything else, and the "camera couldn't start" card.
// The rule for this file: nothing here may cover the picture unless the person opened it.
import React, { useEffect, useRef } from 'react';
import { CameraOff, RotateCcw, X } from 'lucide-react';
import { LENSES, type LensId } from '../../services/lenses/lensEngine';
import { FilmStockToggle } from '../LensVideoOverlay';
import { lensPills, type RigState } from '../../services/camera/cameraRig';

/** One button per physical lens on the side of the phone in use, plus a zoom step when the sensor has one. */
export const LensPills: React.FC<{ rig: RigState; onLens: (deviceId: string) => void; onZoom: (v: number) => void }> = ({ rig, onLens, onZoom }) => {
  const pills = lensPills(rig.cameras, rig.facing);
  const zoomSteps = !pills.length && rig.zoom && rig.zoom.max >= 2 ? [rig.zoom.min, 2] : [];
  if (!pills.length && !zoomSteps.length) return null;
  const base = 'w-9 h-9 rounded-full text-[12px] font-black grid place-items-center transition-colors active:scale-90';
  return (
    <div className="flex items-center gap-1 p-1 rounded-full bg-black/35 backdrop-blur" data-lens-pills>
      {pills.map(p => (
        <button key={p.deviceId} onClick={() => onLens(p.deviceId)} aria-label={`Lens ${p.label}`} aria-pressed={rig.deviceId === p.deviceId}
          className={`${base} ${rig.deviceId === p.deviceId ? 'bg-white text-black' : 'text-white'}`}>{p.label}</button>
      ))}
      {zoomSteps.map(z => {
        const on = Math.abs((rig.zoom?.value ?? 1) - z) < 0.05;
        return <button key={z} onClick={() => onZoom(z)} aria-label={`Zoom ${z}x`} aria-pressed={on}
          className={`${base} ${on ? 'bg-white text-black' : 'text-white'}`}>{z < 1 ? `.${Math.round(z * 10)}` : z}</button>;
      })}
    </div>
  );
};

/** The effect lenses as one row of round buttons. A tap applies it right away; nothing blocks the next tap. */
export const LensRow: React.FC<{ value: LensId; onChange: (id: LensId) => void; status?: string }> = ({ value, onChange, status }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rowRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [value]);
  const active = LENSES.find(l => l.id === value);
  return (
    <div className="w-full" data-lens-row>
      <p className="text-center text-[12px] font-bold text-white drop-shadow pb-1.5 min-h-[20px]">
        {value === 'none' ? '' : status || active?.label}
      </p>
      <div ref={rowRef} className="flex gap-2.5 overflow-x-auto px-4 pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {LENSES.map(l => (
          <button key={l.id} onClick={() => onChange(l.id)} title={l.blurb} aria-label={l.label} aria-pressed={value === l.id}
            className={`shrink-0 snap-center w-[52px] h-[52px] rounded-full grid place-items-center text-[22px] transition-all active:scale-90 ${value === l.id ? 'bg-white/25 ring-[3px] ring-white' : 'bg-black/35 backdrop-blur'}`}>
            {l.icon}
          </button>
        ))}
      </div>
      {value === 'colorize' && <div className="flex justify-center"><FilmStockToggle /></div>}
    </div>
  );
};

/** Bottom sheet that holds the settings so the camera screen doesn't have to. */
export const CameraSheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="absolute inset-0 z-[60] flex flex-col justify-end" role="dialog" aria-label={title}>
    <button aria-label="Close" className="flex-1 min-h-[18dvh]" onClick={onClose} />
    <div className="bg-[#111014]/95 backdrop-blur-2xl rounded-t-3xl border-t border-white/10 max-h-[82dvh] flex flex-col">
      <div className="flex items-center justify-between px-5 pt-4 pb-2 shrink-0">
        <p className="text-[15px] font-bold text-white">{title}</p>
        <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full bg-white/10 grid place-items-center text-white"><X size={16} /></button>
      </div>
      <div className="overflow-y-auto px-4 pb-6 space-y-3" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>{children}</div>
    </div>
  </div>
);

/** Shown over the viewfinder when there's no camera. Says why and offers the way back, never a dead end. */
export const CameraProblem: React.FC<{ message: string; onRetry: () => void; onClose: () => void }> = ({ message, onRetry, onClose }) => (
  <div className="absolute inset-0 z-[55] bg-black flex flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
    <CameraOff size={38} className="text-white/50" />
    <p className="text-white font-bold">Camera isn't on</p>
    <p className="text-white/55 text-sm max-w-xs">{message}</p>
    <button onClick={onRetry} className="mt-2 px-6 py-3 bg-white text-black rounded-full font-bold flex items-center gap-2"><RotateCcw size={16} /> Try again</button>
    <button onClick={onClose} className="px-6 py-2 text-white/60 text-sm font-semibold">Back</button>
  </div>
);

/** A settings row with a switch. */
export const SheetToggle: React.FC<{ on: boolean; onToggle: () => void; icon: React.ReactNode; title: string; hint: string }> = ({ on, onToggle, icon, title, hint }) => (
  <button onClick={onToggle} role="switch" aria-checked={on} className="w-full flex items-center gap-3 px-3 py-3 text-left rounded-2xl bg-white/[0.05]">
    <span className={on ? 'text-white' : 'text-white/45'}>{icon}</span>
    <span className="flex-1 min-w-0">
      <span className="block text-[13px] font-semibold text-white leading-tight">{title}</span>
      <span className="block text-[11px] text-white/45 leading-snug mt-0.5">{hint}</span>
    </span>
    <span className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${on ? 'bg-white' : 'bg-white/15'}`}>
      <span className={`block w-5 h-5 rounded-full transition-transform ${on ? 'translate-x-4 bg-black' : 'bg-white'}`} />
    </span>
  </button>
);

/** Simple = just the camera, zoom and Go Live. Pro = every control, in one tabbed panel. Remembered per device. */
export type CamUiMode = 'simple' | 'pro';
const CAM_MODE_KEY = 'plajah.camUiMode';
export const loadCamUiMode = (): CamUiMode => {
  try { return localStorage.getItem(CAM_MODE_KEY) === 'pro' ? 'pro' : 'simple'; } catch { return 'simple'; }
};
export const saveCamUiMode = (m: CamUiMode) => { try { localStorage.setItem(CAM_MODE_KEY, m); } catch { /* private mode */ } };

export const CamModeToggle: React.FC<{ value: CamUiMode; onChange: (m: CamUiMode) => void }> = ({ value, onChange }) => (
  <div className="flex p-0.5 rounded-full bg-black/40 backdrop-blur" role="radiogroup" aria-label="Camera mode">
    {(['simple', 'pro'] as const).map(m => (
      <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)}
        className={`px-3.5 py-1.5 rounded-full text-[12px] font-black tracking-wide transition-colors ${value === m ? 'bg-white text-black' : 'text-white/80'}`}>
        {m === 'simple' ? 'Simple' : 'Pro'}
      </button>
    ))}
  </div>
);

export type ProTab = 'camera' | 'look' | 'effects' | 'audio';
const PRO_TABS: { id: ProTab; label: string }[] = [
  { id: 'camera', label: 'Camera' }, { id: 'look', label: 'Look' }, { id: 'effects', label: 'Effects' }, { id: 'audio', label: 'Audio' },
];

/** Pro mode: one translucent panel, four tabs. It sits under the picture, never over the middle of it. */
export const ProPanel: React.FC<{ tab: ProTab; onTab: (t: ProTab) => void; children: Partial<Record<ProTab, React.ReactNode>> }> = ({ tab, onTab, children }) => (
  <div className="w-full max-w-md mx-auto rounded-3xl bg-black/45 backdrop-blur-xl border border-white/10 overflow-hidden" data-pro-panel>
    <div className="flex px-1.5 pt-1.5 gap-1" role="tablist">
      {PRO_TABS.map(t => (
        <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => onTab(t.id)}
          className={`flex-1 py-2 rounded-2xl text-[12px] font-bold transition-colors ${tab === t.id ? 'bg-white/15 text-white' : 'text-white/55'}`}>{t.label}</button>
      ))}
    </div>
    <div className="max-h-[30dvh] overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{children[tab]}</div>
  </div>
);

/** A labelled row of pill choices, used across the Pro tabs. */
export function PillChoice<T extends string | number>({ label, options, value, onPick, render }: {
  label: string; options: readonly T[]; value: T; onPick: (v: T) => void; render?: (v: T) => React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-[11px] font-semibold text-white/55">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map(o => (
          <button key={String(o)} type="button" role="radio" aria-checked={value === o} onClick={() => onPick(o)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-bold ${value === o ? 'bg-white text-black' : 'bg-white/10 text-white'}`}>
            {render ? render(o) : String(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Native camera (Android app): one zoom that walks the phone's lenses. Shows the stops the phone has. */
export const NativeZoomPills: React.FC<{ status: { zoom?: number; zoomMin?: number; zoomMax?: number }; onZoom: (v: number) => void }> = ({ status, onZoom }) => {
  const min = status.zoomMin ?? 1, max = status.zoomMax ?? 1, z = status.zoom ?? 1;
  const stops = [min < 0.95 ? Math.max(min, 0.5) : null, 1, max >= 2 ? 2 : null, max >= 5 ? 5 : max >= 3 ? 3 : null].filter((v): v is number => v != null);
  if (stops.length < 2) return null;
  // The pill nearest the current zoom is lit, and shows the exact value while pinching between stops.
  const near = stops.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a), stops[0]);
  const label = (v: number) => (v < 1 ? `.${Math.round(v * 10)}` : `${v}`);
  const base = 'min-w-9 h-9 px-1.5 rounded-full text-[12px] font-black grid place-items-center transition-colors active:scale-90';
  return (
    <div className="flex items-center gap-1 p-1 rounded-full bg-black/35 backdrop-blur" data-lens-pills>
      {stops.map(v => {
        const on = v === near;
        const shown = on && Math.abs(z - v) > 0.05 ? `${z < 1 ? z.toFixed(1).replace(/^0/, '') : z.toFixed(1)}×` : label(v);
        return <button key={v} onClick={() => onZoom(v)} aria-label={`Zoom ${v}x`} aria-pressed={on}
          className={`${base} ${on ? 'bg-white text-black' : 'text-white'}`}>{shown}</button>;
      })}
    </div>
  );
};
