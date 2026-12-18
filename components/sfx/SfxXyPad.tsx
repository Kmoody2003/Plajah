/**
 * components/sfx/SfxXyPad.tsx — Interactive 2D Sound Performance XY Pad.
 *
 * Drag or click anywhere on the stage to morph Material/Size (X) and Intensity/Energy (Y)
 * across all active layers in real time, with animated acoustic ripple trails and quick trigger.
 */

import React, { useCallback, useRef, useState } from 'react';
import { Play, Repeat, Shuffle, Square, Sparkles } from 'lucide-react';
import type { SfxXyPerformance } from '../../services/sfx/types';

interface SfxXyPadProps {
  xy: SfxXyPerformance;
  isPlaying: boolean;
  loopPreview: boolean;
  onChangeXy: (x: number, y: number, trigger?: boolean) => void;
  onTrigger: (x?: number, y?: number) => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onGenerateVariations: () => void;
  accent?: string;
}

interface Ripple {
  id: number;
  x: number;
  y: number;
}

export const SfxXyPad: React.FC<SfxXyPadProps> = ({
  xy,
  isPlaying,
  loopPreview,
  onChangeXy,
  onTrigger,
  onStop,
  onToggleLoop,
  onGenerateVariations,
  accent = '#00DAF3',
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const lastDragTrigger = useRef(0);
  const [ripples, setRipples] = useState<Ripple[]>([]);

  const addRipple = useCallback((x: number, y: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-4), { id, x, y }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 650);
  }, []);

  const readCoords = useCallback((clientX: number, clientY: number) => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    const { x, y } = readCoords(e.clientX, e.clientY);
    addRipple(x, y);
    onChangeXy(x, y, true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const { x, y } = readCoords(e.clientX, e.clientY);
    const now = performance.now();
    const shouldRetrigger = now - lastDragTrigger.current > 240;
    if (shouldRetrigger) {
      lastDragTrigger.current = now;
      addRipple(x, y);
    }
    onChangeXy(x, y, shouldRetrigger);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging.current) {
      dragging.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Interactive 2D Performance XY Stage */}
      <div
        ref={padRef}
        role="application"
        aria-label={`SFX XY Performance Pad — ${xy.xLabel} vs ${xy.yLabel}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative w-full rounded-2xl border border-white/15 overflow-hidden select-none cursor-crosshair touch-none"
        style={{
          height: 224,
          background:
            'radial-gradient(circle at 50% 45%, rgba(0,218,243,0.14), rgba(184,77,255,0.08) 46%, rgba(9,9,14,0.98) 88%)',
        }}
      >
        {/* Subtle studio grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)',
            backgroundSize: '25% 25%',
          }}
        />

        {/* Quadrant axis labels */}
        <span className="absolute top-2 left-3 text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/45 pointer-events-none">
          ▲ {xy.yLabel} (High)
        </span>
        <span className="absolute bottom-2 left-3 text-[9.5px] font-mono text-white/35 pointer-events-none">
          {xy.mode === 'continuous' ? 'CONTINUOUS BED' : 'PERFORMATIVE HIT'} · X {Math.round(xy.x * 100)}% · Y {Math.round(xy.y * 100)}%
        </span>
        <span className="absolute bottom-2 right-3 text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/45 pointer-events-none">
          {xy.xLabel} ▶
        </span>

        {/* Crosshairs */}
        <div
          className="absolute top-0 bottom-0 w-px pointer-events-none"
          style={{ left: `${xy.x * 100}%`, background: `${accent}55` }}
        />
        <div
          className="absolute left-0 right-0 h-px pointer-events-none"
          style={{ top: `${(1 - xy.y) * 100}%`, background: `${accent}55` }}
        />

        {/* Animated acoustic ripples */}
        {ripples.map((r) => (
          <span
            key={r.id}
            className="absolute rounded-full pointer-events-none animate-ping"
            style={{
              left: `${r.x * 100}%`,
              top: `${(1 - r.y) * 100}%`,
              width: 44,
              height: 44,
              marginLeft: -22,
              marginTop: -22,
              border: `1.5px solid ${accent}`,
              opacity: 0.45,
            }}
          />
        ))}

        {/* Active XY puck */}
        <div
          className="absolute w-10 h-10 -ml-5 -mt-5 rounded-full pointer-events-none flex items-center justify-center transition-transform duration-75"
          style={{
            left: `${xy.x * 100}%`,
            top: `${(1 - xy.y) * 100}%`,
            background: `radial-gradient(circle, ${accent}, rgba(184,77,255,0.65))`,
            boxShadow: `0 0 26px ${accent}88, inset 0 0 8px rgba(255,255,255,0.75)`,
            border: '2px solid rgba(255,255,255,0.85)',
            transform: isPlaying ? 'scale(1.12)' : 'scale(1)',
          }}
        >
          <Sparkles size={14} className="text-black" />
        </div>
      </div>

      {/* Transport & Quick Performance Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (isPlaying ? onStop() : onTrigger(xy.x, xy.y))}
          className="h-8 px-3.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 text-black transition-all"
          style={{ background: isPlaying ? '#FF8C00' : accent }}
        >
          {isPlaying ? <><Square size={12} /> Stop</> : <><Play size={12} /> Perform / Audition</>}
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          className="h-8 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5"
          style={
            loopPreview
              ? { borderColor: accent, color: accent, background: `${accent}18` }
              : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.6)' }
          }
          title="Loop playback continuously (ideal for room tones, ambiences & crowds)"
        >
          <Repeat size={12} /> Loop {loopPreview ? 'On' : 'Off'}
        </button>

        <button
          type="button"
          onClick={onGenerateVariations}
          className="h-8 px-3 rounded-lg text-[11px] font-semibold border border-[#B84DFF]/45 text-[#E0B8FF] bg-[#B84DFF]/15 hover:bg-[#B84DFF]/25 flex items-center gap-1.5"
          title="Generate 4 deterministic seeded variations"
        >
          <Shuffle size={12} /> 4× Variations
        </button>

        <span className="ml-auto text-[10px] text-white/40 hidden sm:inline">
          Click or drag pad to perform &amp; morph all layers live
        </span>
      </div>
    </div>
  );
};
