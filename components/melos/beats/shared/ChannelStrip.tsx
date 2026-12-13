// One console channel strip — the unit both the dedicated Mixer page and the Timeline's docked
// mixer are built from. MEKA's look (matte raised slab, colour cap, lavender/orange/cyan
// semantics) on a console that marries the two reference mixers: insert slots listed on the strip
// and a big dB-scaled fader with a scale beside it, plus a bipolar pan bar and a send column.
// Meters are dB-scaled with a peak-hold tick (a linear 0..1 meter made a −18 dB mix look empty).

import React, { useRef } from 'react';
import { SURFACE_RAISED } from '../theme';

/** A single aux-send control, rendered as a small knob in the vertical column beside the fader. */
export interface SendKnob { label: string; color: string; value: number; onChange: (v: number) => void }
/** One insert slot as listed on the strip (the device chain itself is edited below the console). */
export interface InsertSlot { name: string; on: boolean }

export interface ChannelStripProps {
  label: string;
  color?: string;
  routeTag?: string;
  gainDb: number;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  meter?: number;            // 0..1 live peak amplitude (from the engine bridge)
  meterColor?: string;       // kept for callers; the meter itself uses the level colours
  dimmed?: boolean;          // preserved/inert channels (imported plugin tracks)
  compact?: boolean;         // Timeline dock density
  wide?: boolean;            // Master
  tall?: boolean;            // the Mixer page: a longer fader throw
  index?: number;            // channel number shown on the name plate
  /** Aux sends — a vertical column of knobs beside the fader, so any number of buses fits. */
  sends?: SendKnob[];
  /** Insert chain listed on the strip; click a slot (or +) to open the editor below. */
  inserts?: InsertSlot[];
  onInsertsClick?: () => void;
  children?: React.ReactNode; // extra controls (limiter chip, GR readout)
  onGain?: (db: number) => void;
  onPan?: (p: number) => void;
  onMute?: () => void;
  onSolo?: () => void;
}

const DB_MIN = -60;
const DB_MAX = 12;
const dbFormat = (db: number) => (db <= -60 ? '-inf' : `${db >= 0 ? '+' : ''}${db.toFixed(1)}`);
/** Fader and meter share one dB scale so a level reads at the same height on both. */
export const dbToFrac = (db: number) => Math.max(0, Math.min(1, (db - DB_MIN) / (DB_MAX - DB_MIN)));
const ampToDb = (a: number) => (a <= 1e-6 ? -120 : 20 * Math.log10(a));
const SCALE = [6, 0, -6, -12, -24, -48];
// Green to −12 dBFS, amber to −3, red above: placed on the shared scale.
const METER_FILL = `linear-gradient(0deg, #06D6A0 0%, #06D6A0 ${dbToFrac(-12) * 100}%, #FFB020 ${dbToFrac(-6) * 100}%, #FF8C00 ${dbToFrac(-3) * 100}%, #EF4444 ${dbToFrac(0) * 100}%, #EF4444 100%)`;
const SEGMENTS = 'repeating-linear-gradient(0deg, transparent 0 3px, rgba(10,10,13,0.85) 3px 4px)';

/** A tiny send knob for the strip's vertical send column. Drag up/down; label rides on top. */
const SendMini: React.FC<{ send: SendKnob }> = ({ send }) => {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const frac = Math.max(0, Math.min(1, send.value / 1.5)); // 0..1.5 send range
  return (
    <div className="flex flex-col items-center" title={`${send.label}: ${send.value < 0.001 ? 'off' : `${(20 * Math.log10(send.value)).toFixed(0)} dB`}`}>
      <div
        role="slider"
        aria-label={`Send to ${send.label}`}
        aria-valuenow={Math.round(send.value * 100) / 100}
        tabIndex={0}
        onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: send.value }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; send.onChange(Math.max(0, Math.min(1.5, d.v + (d.y - e.clientY) * 0.012))); }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => send.onChange(0)}
        className="w-[16px] h-[16px] rounded-full cursor-ns-resize focus:outline-none focus:ring-1 focus:ring-[#FF8C00]/60"
        style={{
          background: `conic-gradient(${send.color} ${Math.round(frac * 100)}%, rgba(255,255,255,0.12) 0)`,
          WebkitMask: 'radial-gradient(circle, transparent 4px, #000 4.5px)',
          mask: 'radial-gradient(circle, transparent 4px, #000 4.5px)',
          touchAction: 'none',
        }}
      />
      <span className="text-[7px] font-bold tracking-tight" style={{ color: send.value > 0.001 ? send.color : 'rgba(255,255,255,0.35)' }}>{send.label}</span>
    </div>
  );
};

/** Bipolar pan bar: fills from centre toward the side. Drag sideways; double-click centres. */
const PanBar: React.FC<{ label: string; pan: number; onPan: (p: number) => void }> = ({ label, pan, onPan }) => {
  const drag = useRef<{ x: number; p: number } | null>(null);
  const left = pan < 0 ? 50 + pan * 50 : 50;
  const width = Math.abs(pan) * 50;
  const text = Math.abs(pan) < 0.02 ? 'C' : pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`;
  return (
    <div className="flex flex-col gap-0.5">
      <div
        role="slider" aria-label={`${label} pan`} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={Math.round(pan * 100) / 100} tabIndex={0}
        onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, p: pan }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; onPan(Math.max(-1, Math.min(1, d.p + (e.clientX - d.x) * (e.shiftKey ? 0.002 : 0.01)))); }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => onPan(0)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') onPan(Math.max(-1, pan - 0.05)); if (e.key === 'ArrowRight') onPan(Math.min(1, pan + 0.05)); }}
        className="relative h-[8px] rounded-[3px] cursor-ew-resize focus:outline-none focus:ring-1 focus:ring-[#FF8C00]/60"
        style={{ background: 'rgba(255,255,255,0.08)', touchAction: 'none' }}
        title="Pan — drag sideways, double-click to centre"
      >
        <div className="absolute top-0 bottom-0 rounded-[3px]" style={{ left: `${left}%`, width: `${width}%`, background: '#D0BCFF' }} />
        <div className="absolute top-[-2px] bottom-[-2px] w-px bg-white/40" style={{ left: '50%' }} />
      </div>
      <span className="font-mono text-[8px] text-white/45 text-center leading-none">{text}</span>
    </div>
  );
};

/** dB-scaled level meter with a segmented fill and a peak-hold tick that falls after 1.2 s. */
export const LevelMeter: React.FC<{ level: number; width: number; height?: number }> = ({ level, width, height }) => {
  const hold = useRef<{ db: number; t: number }>({ db: -120, t: 0 });
  const db = ampToDb(level);
  const now = performance.now();
  if (db >= hold.current.db || now - hold.current.t > 1200) hold.current = { db, t: now };
  const frac = dbToFrac(db);
  const peakFrac = dbToFrac(hold.current.db);
  const clip = hold.current.db > -0.1;
  return (
    <div className={`relative rounded-[3px] overflow-hidden flex-none ${height ? '' : 'self-stretch'}`} style={{ width, height, background: 'rgba(255,255,255,0.06)' }} aria-hidden="true">
      <div className="absolute inset-0" style={{ background: METER_FILL, clipPath: `inset(${(1 - frac) * 100}% 0 0 0)` }} />
      <div className="absolute inset-0" style={{ background: SEGMENTS }} />
      {peakFrac > 0 && <div className="absolute left-0 right-0 h-[2px]" style={{ bottom: `calc(${peakFrac * 100}% - 1px)`, background: clip ? '#EF4444' : 'rgba(255,255,255,0.85)' }} />}
    </div>
  );
};

export const ChannelStrip: React.FC<ChannelStripProps> = (p) => {
  const drag = useRef<{ y: number; db: number } | null>(null);
  const faderH = p.compact ? 76 : p.tall ? 190 : 132;
  const frac = dbToFrac(p.gainDb);
  const meterW = p.compact ? 7 : 9;
  const cap = p.color || 'rgba(255,255,255,0.35)';
  const showScale = !p.compact;

  return (
    <div
      className={`relative flex flex-col gap-1.5 rounded-[12px] border px-2 pb-2 pt-[9px] flex-none overflow-hidden ${p.wide ? 'w-[118px]' : p.compact ? 'w-[74px]' : 'w-[88px]'}`}
      style={{
        background: p.wide ? 'linear-gradient(180deg, rgba(107,0,153,0.16), rgba(212,0,85,0.08))' : SURFACE_RAISED,
        borderColor: p.wide ? 'rgba(212,0,85,0.45)' : p.dimmed ? 'rgba(208,188,255,0.3)' : 'rgba(255,255,255,0.10)',
        borderStyle: p.dimmed ? 'dashed' : 'solid',
        opacity: p.dimmed ? 0.6 : 1,
      }}
    >
      {/* colour cap — the channel's colour, like a pad's */}
      <div className="absolute top-0 left-0 right-0 h-[4px]" style={{ background: cap }} />

      <div className="flex items-center gap-1 min-w-0">
        {p.index != null && <span className="font-mono text-[8px] text-white/35 flex-none">{String(p.index).padStart(2, '0')}</span>}
        <span className={`truncate flex-1 ${p.wide ? 'text-[11px] font-black uppercase tracking-[0.12em] text-center' : 'text-[10px] font-bold'}`} style={{ color: p.wide ? '#fff' : 'rgba(255,255,255,0.88)' }}>
          {p.label}
        </span>
      </div>
      {p.routeTag && <span className="text-[8px] text-white/35 -mt-1 truncate">→ {p.routeTag}</span>}

      {/* insert slots — listed on the strip, edited in the panel below */}
      {p.inserts && !p.compact && !p.dimmed && (
        <button
          onClick={(e) => { e.stopPropagation(); p.onInsertsClick?.(); }}
          className="flex flex-col gap-[2px] rounded-[6px] p-[3px] text-left border border-white/[0.06]"
          style={{ background: 'rgba(0,0,0,0.25)' }}
          aria-label={`${p.label} inserts`}
          title="Inserts — click to edit below"
        >
          {[0, 1, 2].map((k) => {
            const slot = p.inserts![k];
            const more = k === 2 && p.inserts!.length > 3 ? ` +${p.inserts!.length - 2}` : '';
            return (
              <span key={k} className="h-[13px] rounded-[3px] px-1 flex items-center gap-1 text-[7.5px] truncate"
                style={slot ? { background: 'rgba(255,255,255,0.06)', color: slot.on ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)' } : { color: 'rgba(255,255,255,0.18)' }}>
                {slot ? <><span className="w-[5px] h-[5px] rounded-full flex-none" style={{ background: slot.on ? '#00DAF3' : 'rgba(255,255,255,0.2)' }} />{more ? `${slot.name}${more}` : slot.name}</> : (k === 0 ? '+ insert' : '')}
              </span>
            );
          })}
        </button>
      )}

      {p.dimmed ? (
        <div className="grid place-items-center text-[8.5px] text-[#D0BCFF] text-center px-1" style={{ height: faderH }}>preserved</div>
      ) : (
        <div className="flex gap-1 justify-center" style={{ height: faderH }}>
          {showScale && (
            <div className="relative w-[14px] flex-none font-mono text-[6.5px] text-white/30" aria-hidden="true">
              {SCALE.map((db) => (
                <span key={db} className="absolute right-0 leading-none" style={{ bottom: `calc(${dbToFrac(db) * 100}% - 3px)` }}>{db > 0 ? `+${db}` : db}</span>
              ))}
            </div>
          )}
          <div
            role="slider"
            aria-label={`${p.label} volume`}
            aria-valuemin={DB_MIN}
            aria-valuemax={DB_MAX}
            aria-valuenow={Math.round(p.gainDb * 10) / 10}
            tabIndex={0}
            onPointerDown={(e) => { if (!p.onGain) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { y: e.clientY, db: p.gainDb }; }}
            onPointerMove={(e) => { const d = drag.current; if (!d || !p.onGain) return; const fine = e.shiftKey ? 0.25 : 1; p.onGain(Math.max(DB_MIN, Math.min(DB_MAX, d.db + (d.y - e.clientY) * ((DB_MAX - DB_MIN) / faderH) * fine))); }}
            onPointerUp={() => { drag.current = null; }}
            onDoubleClick={() => p.onGain?.(0)}
            onKeyDown={(e) => { if (!p.onGain) return; if (e.key === 'ArrowUp') p.onGain(Math.min(DB_MAX, p.gainDb + 1)); if (e.key === 'ArrowDown') p.onGain(Math.max(DB_MIN, p.gainDb - 1)); }}
            className="relative w-[8px] rounded-[4px] cursor-ns-resize focus:outline-none focus:ring-1 focus:ring-[#FF8C00]/60 flex-none"
            style={{ background: 'rgba(255,255,255,0.07)', touchAction: 'none' }}
          >
            <div className="absolute bottom-0 left-0 right-0 rounded-[4px]" style={{ height: `${frac * 100}%`, background: p.color ? `${p.color}80` : 'rgba(255,255,255,0.3)' }} />
            {/* unity line */}
            <div className="absolute -left-[3px] -right-[3px] h-px bg-white/25" style={{ bottom: `${dbToFrac(0) * 100}%` }} />
            <div className="absolute -left-[5px] -right-[5px] h-[12px] rounded-[3px]" style={{ bottom: `calc(${frac * 100}% - 6px)`, background: 'linear-gradient(180deg, #4A4A55, #24242B)', border: '1px solid rgba(255,255,255,0.35)', boxShadow: '0 2px 6px rgba(0,0,0,0.6)' }}>
              <div className="absolute left-[2px] right-[2px] top-1/2 h-px" style={{ background: cap }} />
            </div>
          </div>
          <LevelMeter level={p.meter || 0} width={meterW} />
          {/* Aux sends — a vertical column beside the fader, so 2, 4, 8 buses all fit the same strip. */}
          {p.sends && p.sends.length > 0 && (
            <div className="flex flex-col gap-1 justify-start overflow-y-auto pl-0.5" style={{ maxHeight: faderH }}>
              {p.sends.map((s, i) => (
                <SendMini key={i} send={s} />
              ))}
            </div>
          )}
        </div>
      )}

      {!p.dimmed && p.onPan && !p.compact && <PanBar label={p.label} pan={p.pan ?? 0} onPan={p.onPan} />}

      {!p.dimmed && (p.onMute || p.onSolo) && (
        <div className="flex gap-1 justify-center items-center">
          {p.onMute && (
            <button onClick={p.onMute} aria-label={`${p.mute ? 'Unmute' : 'Mute'} ${p.label}`} aria-pressed={!!p.mute}
              className={`${p.compact ? 'w-[18px] h-[16px]' : 'w-[24px] h-[18px]'} rounded-[5px] border text-[8.5px] font-bold grid place-items-center`}
              style={p.mute ? { background: 'rgba(255,140,0,0.22)', borderColor: '#FF8C00', color: '#FFB020' } : { borderColor: 'rgba(255,255,255,0.16)', color: 'rgba(255,255,255,0.45)' }}
            >M</button>
          )}
          {p.onSolo && (
            <button onClick={p.onSolo} aria-label={`${p.solo ? 'Unsolo' : 'Solo'} ${p.label}`} aria-pressed={!!p.solo}
              className={`${p.compact ? 'w-[18px] h-[16px]' : 'w-[24px] h-[18px]'} rounded-[5px] border text-[8.5px] font-bold grid place-items-center`}
              style={p.solo ? { background: 'rgba(0,218,243,0.2)', borderColor: '#00DAF3', color: '#00DAF3' } : { borderColor: 'rgba(255,255,255,0.16)', color: 'rgba(255,255,255,0.45)' }}
            >S</button>
          )}
        </div>
      )}
      {p.children}
      <span className="font-mono text-[9px] text-white/50 text-center rounded-[4px] py-[1px]" style={{ background: 'rgba(0,0,0,0.25)' }}>{p.dimmed ? '—' : dbFormat(p.gainDb)}</span>
    </div>
  );
};
