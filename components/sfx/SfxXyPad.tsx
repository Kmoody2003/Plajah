/**
 * components/sfx/SfxXyPad.tsx — Plajah Design System Interactive 2D Sound Performance XY Pad.
 *
 * Drag or click anywhere on the glass stage to morph Material/Size (X) and Intensity/Energy (Y)
 * across all active layers in real time, with Plajah live-wire orange orb & ripple trails.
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
  accent = '#FF8C00',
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
    <div className="flex flex-col gap-3">
      {/* Interactive 2D Performance XY Glass Stage */}
      <div
        ref={padRef}
        role="application"
        aria-label={`SFX XY Performance Pad — ${xy.xLabel} vs ${xy.yLabel}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative w-full rounded-[22px] border overflow-hidden select-none cursor-crosshair touch-none"
        style={{
          height: 240,
          borderColor: 'var(--pj-border, rgba(255,255,255,0.14))',
          background:
            'radial-gradient(circle at 26% 26%, rgba(107,0,153,0.34), transparent 55%), radial-gradient(circle at 76% 74%, rgba(212,0,85,0.24), transparent 58%), rgba(10,8,18,0.92)',
        }}
      >
        {/* Soft Plajah studio grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.09) 1px, transparent 1px)',
            backgroundSize: '25% 25%',
          }}
        />

        {/* Axis Labels */}
        <span className="absolute top-3 left-3.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-[0.14em] bg-black/45 text-white/80 pointer-events-none">
          ▲ {xy.yLabel}
        </span>
        <span className="absolute bottom-3 left-3.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-black/45 text-white/75 pointer-events-none">
          {xy.mode === 'continuous' ? 'CONTINUOUS BED' : 'PERFORMATIVE HIT'} · X {Math.round(xy.x * 100)}% · Y {Math.round(xy.y * 100)}%
        </span>
        <span className="absolute bottom-3 right-3.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-[0.14em] bg-black/45 text-white/80 pointer-events-none">
          {xy.xLabel} ▶
        </span>

        {/* Crosshairs */}
        <div
          className="absolute top-0 bottom-0 w-px pointer-events-none"
          style={{ left: `${xy.x * 100}%`, background: 'rgba(255,140,0,0.32)' }}
        />
        <div
          className="absolute left-0 right-0 h-px pointer-events-none"
          style={{ top: `${(1 - xy.y) * 100}%`, background: 'rgba(255,140,0,0.32)' }}
        />

        {/* Animated acoustic ripples */}
        {ripples.map((r) => (
          <span
            key={r.id}
            className="absolute rounded-full pointer-events-none animate-ping"
            style={{
              left: `${r.x * 100}%`,
              top: `${(1 - r.y) * 100}%`,
              width: 48,
              height: 48,
              marginLeft: -24,
              marginTop: -24,
              border: `1.5px solid ${accent}`,
              opacity: 0.55,
            }}
          />
        ))}

        {/* Active Live-Wire Orange XY Puck */}
        <div
          className="absolute pointer-events-none transition-transform duration-75"
          style={{
            left: `${xy.x * 100}%`,
            top: `${(1 - xy.y) * 100}%`,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div
            className="w-24 h-24 rounded-full absolute -top-9 -left-9 pointer-events-none"
            style={{
              background: 'radial-gradient(circle, rgba(255,140,0,0.45) 0%, rgba(212,0,85,0.18) 50%, transparent 72%)',
            }}
          />
          <div
            className="w-7 h-7 rounded-full border-2 border-white flex items-center justify-center relative"
            style={{
              background: accent,
              boxShadow: '0 0 22px rgba(255,140,0,0.65)',
            }}
          >
            <div className="w-2 h-2 rounded-full bg-white" />
          </div>
        </div>
      </div>

      {/* Plajah Pill Action Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (isPlaying ? onStop() : onTrigger(xy.x, xy.y))}
          className="h-9 px-4 rounded-full text-xs font-extrabold flex items-center gap-1.5 transition-all hover:brightness-110"
          style={{
            background: isPlaying ? '#EF4444' : 'var(--pj-orange, #FF8C00)',
            color: isPlaying ? '#fff' : '#140804',
            boxShadow: isPlaying ? 'none' : 'var(--pj-glow-orange, 0 6px 20px rgba(255,140,0,0.3))',
          }}
        >
          {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {isPlaying ? 'Stop' : 'Perform Sound'}
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          className="h-9 px-3.5 rounded-full text-xs font-bold border flex items-center gap-1.5 transition-all"
          style={{
            borderColor: loopPreview ? 'var(--pj-cyan, #00DAF3)' : 'var(--pj-border, rgba(255,255,255,0.14))',
            background: loopPreview ? 'var(--pj-cyan-soft, rgba(0,218,243,0.14))' : 'var(--pj-glass-1, rgba(255,255,255,0.03))',
            color: loopPreview ? 'var(--pj-cyan, #00DAF3)' : 'inherit',
          }}
        >
          <Repeat className="w-3.5 h-3.5" />
          {loopPreview ? 'Loop ON' : 'Loop'}
        </button>

        <button
          type="button"
          onClick={onGenerateVariations}
          className="h-9 px-3.5 rounded-full text-xs font-bold border flex items-center gap-1.5 transition-all hover:brightness-110"
          style={{
            borderColor: 'var(--pj-border, rgba(255,255,255,0.14))',
            background: 'var(--pj-glass-1, rgba(255,255,255,0.03))',
          }}
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--pj-lilac, #D0BCFF)' }} />
          4× Variations
        </button>

        <button
          type="button"
          onClick={() => {
            const rx = Math.round((0.15 + Math.random() * 0.7) * 100) / 100;
            const ry = Math.round((0.2 + Math.random() * 0.7) * 100) / 100;
            addRipple(rx, ry);
            onChangeXy(rx, ry, true);
          }}
          className="h-9 px-3 rounded-full text-xs font-bold border flex items-center gap-1.5 transition-all ml-auto"
          style={{
            borderColor: 'var(--pj-border, rgba(255,255,255,0.14))',
            background: 'var(--pj-glass-1, rgba(255,255,255,0.03))',
          }}
        >
          <Shuffle className="w-3.5 h-3.5" />
          Random XY
        </button>
      </div>
    </div>
  );
};

export default SfxXyPad;
