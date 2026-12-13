// The 4×4 pads — Maschine order (pad 0 = bottom-left). Velocity comes from hit position
// (higher on the pad = harder) plus pointer pressure where the hardware reports it. The
// pointerdown path calls engine.trigger DIRECTLY — no state updates before sound.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { GROUP_NAMES } from '../../../../services/melos/beats/grooveDoc';
import { clearPad } from '../../../../services/melos/beats/instrumentFactory';
import { useContextMenu, type MenuNode } from '../../../ui/ContextMenu';
import { ARMED, SELECT, SURFACE_CELL } from '../theme';
import { liveClearance, type MelosSampleRef } from '../melosSamples';
import { setPadDrumSynth } from '../../../../services/melos/beats/drumSynth';
import { presetPatch, type DrumSynthPreset } from '../../../../services/melos/beats/drumSynthPresets';
import { AddSoundMenu } from './AddSoundMenu';

interface PadGridProps {
  doc: GrooveDoc;
  selectedPad: number;
  frame: number; // rAF tick from the bridge — re-styles pad lights from engine.lastHit
  onSelectPad: (idx: number) => void;
  onDropSample?: (padIdx: number, file: File) => void;
  /** Live Samples-room state, so a pad shows the CURRENT clearance, not the stamped one. */
  melosSamples?: MelosSampleRef[];
  /** Which Group (bank of 16) to show — pad indices are bank*16 + cell. */
  bank?: number;
  /** Click an empty pad → add an instrument onto it. Also the right-click "Replace with instrument". */
  onAddToPad?: (padIdx: number) => void;
  /** Open an instrument pad's window (right-click "Open instrument"). */
  onEditPadInstrument?: (padIdx: number) => void;
  /** Edit the doc — for the right-click "Clear pad". */
  onMutate?: (fn: (d: GrooveDoc) => void) => void;
  /** Maschine 16 Velocities: every pad plays the SELECTED pad, velocity rising with the pad
   *  number — a whole grid of dynamics for one sound. */
  velocity16?: boolean;
  /** Keyboard / Chords mode: the grid plays the SELECTED pad at these semitone offsets per cell
   *  (0 = bottom-left), labelled per cell. A chord cell returns several notes. */
  pitched?: { notes: (cell: number) => number[]; label: (cell: number) => string } | null;
  /** Fixed Velocity: every hit at this velocity (Maschine FIXED VEL), else position/pressure. */
  fixedVel?: number | null;
  /** Maschine MUTE / SOLO held: tapping a pad toggles its mute or solo instead of playing it. */
  tapMode?: 'mute' | 'solo' | null;
}

const HIT_GLOW_MS = 160;

export const PadGrid: React.FC<PadGridProps> = ({ doc, selectedPad, onSelectPad, onDropSample, melosSamples, bank = 0, onAddToPad, onEditPadInstrument, onMutate, velocity16, pitched, fixedVel, tapMode }) => {
  const engine = BeatsEngine.get();
  const base = bank * 16;
  // Empty pad tapped → the Add sound picker (synth drums from the era kits, a sample, an instrument).
  const [adding, setAdding] = useState<number | null>(null);
  const putPreset = useCallback((padIdx: number, p: DrumSynthPreset) => {
    onMutate?.((d) => { const x = d.kit[padIdx]; if (x) { setPadDrumSynth(x, presetPatch(p)); x.name = p.padName; x.instrumentTrackId = undefined; x.sample = undefined; } });
    onSelectPad(padIdx);
    // Let the doc reach the engine, then play it so the list can be walked by ear.
    window.setTimeout(() => { void engine.init().then(() => { engine.padDown(padIdx, 108); window.setTimeout(() => engine.padUp(padIdx), 120); }); }, 40);
  }, [onMutate, onSelectPad, engine]);

  // The sound each PHYSICAL pad is holding (16-vel mode plays the selected pad from every cell),
  // so the lift releases the right voice / note repeat.
  const held = useRef(new Map<number, number>());
  const heldNotes = useRef(new Map<number, number[]>()); // pitched cells: the semitones each one is holding
  useEffect(() => () => { for (const target of held.current.values()) engine.padUp(target); }, [engine]);

  // Right-click "Replace with sample…" → a hidden file input targeting one pad.
  const sampleInputRef = useRef<HTMLInputElement>(null);
  const sampleTarget = useRef<number>(0);
  const pickSampleFor = useCallback((padIdx: number) => {
    sampleTarget.current = padIdx;
    sampleInputRef.current?.click();
  }, []);

  // Right-click a pad — replace it with a sample or an instrument, open it, or clear it.
  const padMenu = useContextMenu<number>((padIdx) => {
    const pad = doc.kit[padIdx];
    if (!pad) return [];
    const isInstrument = pad.source === 'instrument' && !!pad.instrumentTrackId;
    const items: MenuNode<number>[] = [
      { kind: 'header', label: pad.empty ? `Empty pad ${padIdx + 1}` : pad.name },
    ];
    if (onMutate) items.push({ id: 'add', label: pad.empty ? 'Add sound…' : 'Replace with synth drum…', onSelect: () => setAdding(padIdx) });
    if (isInstrument && onEditPadInstrument) {
      items.push({ id: 'open', label: 'Open instrument', onSelect: () => onEditPadInstrument(padIdx) });
    }
    items.push(
      { id: 'inst', label: pad.empty ? 'Add instrument…' : 'Replace with instrument…', onSelect: () => onAddToPad?.(padIdx) },
      { id: 'samp', label: pad.empty ? 'Load sample…' : 'Replace with sample…', disabled: !onDropSample, onSelect: () => pickSampleFor(padIdx) },
    );
    if (!pad.empty && onMutate) {
      items.push(
        { kind: 'separator' },
        { id: 'clear', label: 'Clear pad', danger: true, onSelect: () => { onMutate((d) => clearPad(d, padIdx)); BeatsEngine.get().syncInstruments(); } },
      );
    }
    return items;
  });

  const hit = useCallback((padIdx: number, e: React.PointerEvent) => {
    if (e.button === 2) return; // right-click opens the menu, never a hit
    const pad = doc.kit[padIdx];
    if (tapMode) {
      // Mute / Solo: the pads become switches (Maschine — hold MUTE, tap the sounds).
      if (!pad?.empty) onMutate?.((d) => { const x = d.kit[padIdx]; if (x) { if (tapMode === 'mute') x.mute = !x.mute; else x.solo = !x.solo; } });
      return;
    }
    if (pad?.empty && !velocity16 && !pitched) { onSelectPad(padIdx); if (onMutate) setAdding(padIdx); else onAddToPad?.(padIdx); return; } // empty pad → Add sound
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const yRel = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const pressure = e.pressure && e.pressure > 0 && e.pressure < 1 ? e.pressure : null;
    // 16 Velocities: the grid becomes one sound at sixteen levels — pad 1 soft, pad 16 full.
    const target = velocity16 ? selectedPad : padIdx;
    const vel = velocity16
      ? Math.max(8, Math.round(((padIdx - base + 1) / 16) * 127))
      : pressure ? Math.round(30 + pressure * 97) : Math.round(127 - yRel * 82);
    const v = fixedVel ?? vel;
    if (pitched && !velocity16) {
      // Keyboard / Chords: the selected pad, at the cell's pitch(es). Recorded as pitch-roll notes.
      const notes = pitched.notes(padIdx - base);
      held.current.set(padIdx, selectedPad);
      heldNotes.current.set(padIdx, notes);
      void engine.init().then(() => { for (const semi of notes) engine.padDownPitched(selectedPad, v, semi, notes.length > 1); });
      return;
    }
    // padDown = a hit, or a hit that repeats on the grid while held (engine Note Repeat).
    held.current.set(padIdx, target);
    void engine.init().then(() => engine.padDown(target, v));
    if (!velocity16) onSelectPad(padIdx);
  }, [engine, onSelectPad, doc.kit, onAddToPad, velocity16, selectedPad, base, pitched, fixedVel, tapMode, onMutate]);

  // Note-off: sustaining pads (env.sustain > 0) hold while pressed and release here; a held
  // Note Repeat stops with the finger.
  const lift = useCallback((padIdx: number) => {
    const target = held.current.get(padIdx);
    if (target === undefined) return; // already lifted (pointerleave after pointerup)
    held.current.delete(padIdx);
    // A Keys/Chords cell releases only its own notes, so other held cells keep sounding.
    const notes = heldNotes.current.get(padIdx);
    heldNotes.current.delete(padIdx);
    if (notes) { for (const semi of notes) engine.padNoteUp(target, semi); return; }
    engine.padUp(target);
  }, [engine]);

  const now = performance.now();

  return (
    <div className="relative grid grid-cols-4 gap-2.5 w-full max-w-[520px] mx-auto select-none" role="group" aria-label="Pads">
      {padMenu.node}
      {adding !== null && (
        <AddSoundMenu
          padLabel={`Pad ${(adding % 16) + 1}`}
          onPick={(p) => putPreset(adding, p)}
          onSample={onDropSample ? () => pickSampleFor(adding) : undefined}
          onInstrument={onAddToPad ? () => onAddToPad(adding) : undefined}
          onClose={() => setAdding(null)}
        />
      )}
      <input
        ref={sampleInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onDropSample?.(sampleTarget.current, f); e.target.value = ''; }}
      />
      {Array.from({ length: 16 }, (_, cell) => {
        // Render top row first: pad index 0 is bottom-left.
        const rowFromTop = Math.floor(cell / 4);
        const col = cell % 4;
        const padIdx = base + (3 - rowFromTop) * 4 + col;
        const pad = doc.kit[padIdx];
        if (!pad) return <div key={cell} />;
        const cellIdx = padIdx - base;
        // In Keyboard / Chords mode every cell is the selected pad at a pitch.
        const pitchLabel = pitched && !velocity16 ? pitched.label(cellIdx) : null;
        const empty = !!pad.empty && !pitchLabel;
        const off = !!pad.mute || (doc.kit.some((k) => k.solo) && !pad.solo);
        const lit = now - engine.lastHit[padIdx] < HIT_GLOW_MS;
        const selected = padIdx === selectedPad;
        return (
          <button
            key={cell}
            onPointerDown={(e) => hit(padIdx, e)}
            onPointerUp={() => lift(padIdx)}
            onPointerCancel={() => lift(padIdx)}
            onPointerLeave={() => lift(padIdx)}
            onContextMenu={padMenu.bind(padIdx).onContextMenu}
            onDragOver={(e) => { if (onDropSample) { e.preventDefault(); } }}
            onDrop={(e) => {
              if (!onDropSample) return;
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) onDropSample(padIdx, f);
            }}
            className="relative rounded-xl border text-left transition-shadow duration-100"
            style={{
              aspectRatio: '1.25',
              background: empty ? 'rgba(255,255,255,0.015)' : lit ? 'rgba(255,140,0,0.22)' : SURFACE_CELL,
              borderColor: empty ? (selected ? 'rgba(212,0,85,0.5)' : 'rgba(255,255,255,0.07)') : lit ? 'rgba(255,140,0,0.6)' : selected ? SELECT : 'rgba(255,255,255,0.09)',
              borderStyle: empty ? 'dashed' : 'solid',
              boxShadow: lit ? `0 0 22px ${ARMED}59` : selected && !empty ? `0 0 0 1px ${SELECT}` : 'none',
              opacity: empty ? 0.5 : off && !pitchLabel ? 0.35 : 1,
              touchAction: 'none',
            }}
            aria-label={empty ? `Empty pad ${padIdx + 1} — add a sound` : `Pad ${padIdx + 1}: ${pad.name}`}
          >
            {pitchLabel ? (
              <span className="absolute inset-0 grid place-items-center text-[13px] font-semibold" style={{ color: lit ? ARMED : cellIdx % 12 === 0 || /^[IVX]+$|^root$/.test(pitchLabel) ? '#fff' : 'rgba(255,255,255,0.55)' }}>{pitchLabel}</span>
            ) : empty ? (
              <span className="absolute inset-0 grid place-items-center text-[16px] font-light text-white/25">+</span>
            ) : (
              <>
                <span className="absolute top-1.5 right-2 text-[8px] font-mono text-white/25">{GROUP_NAMES[pad.group]}{pad.choke ? `·c${pad.choke}` : ''}</span>
                {(pad.mute || pad.solo) && (
                  <span className="absolute top-1.5 left-2 text-[8px] font-bold" style={{ color: pad.solo ? '#FFD166' : '#FF4D6D' }}>{pad.solo ? 'S' : 'M'}</span>
                )}
                <span
                  className="absolute bottom-1.5 left-2 right-2 text-[11px] truncate font-medium"
                  style={{ color: lit ? ARMED : selected ? '#fff' : 'rgba(255,255,255,0.55)' }}
                >
                  {pad.name}
                </span>
              </>
            )}
            {pad.source === 'sample' && pad.sample && !engine.hasSampleBuffer(pad.sample.key) && (
              <span className="absolute top-1.5 left-2 text-[8px] text-[#F59E0B]">loading…</span>
            )}
            {/* Clearance dot for Samples-room sounds — an uncleared sample is visible while you
                build the beat, not at release time. Reads the LIVE status when available. */}
            {pad.melos && (() => {
              const live = liveClearance(melosSamples, pad.melos.sampleId);
              const status = live?.clearance || pad.melos.clearance;
              const color = live?.clearanceColor || (status === 'CLEARED' || status === 'NOT_NEEDED' ? '#06D6A0' : '#F59E0B');
              const blocking = live ? live.blocking : !(status === 'CLEARED' || status === 'NOT_NEEDED');
              return (
                <span
                  className="absolute top-1.5 left-2 flex items-center gap-1"
                  title={`${pad.melos.title} — ${live?.clearanceLabel || status}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                  {blocking && <span className="text-[7.5px] font-semibold" style={{ color }}>!</span>}
                </span>
              );
            })()}
          </button>
        );
      })}
    </div>
  );
};
