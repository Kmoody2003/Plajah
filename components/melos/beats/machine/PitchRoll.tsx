// The pitch roll — MEKA's per-pad piano roll, living in the Edit panel beside the step grid. Draw
// notes for the SELECTED pad on the pattern's 16th grid with the shared painting tools (pencil,
// brush, airbrush, scissors, glue, eraser, chord painter — assist/NoteTools.tsx), shape them with
// the Pitch and Velocity menus, and draw velocity lines and curves in the lane underneath. Length
// gates the pad's AHDSR envelope, so subs hold and release exactly as drawn. The base row is the
// pad's own pitch: the pencil there toggles the drum step the step strip shows (one truth).
// Every stroke is one undo step.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { GrooveDoc, MeloNote, NoteEvent, Pattern } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { snapToScale } from '../../../../services/melos/theory';
import { docKey, keyPitchClasses } from '../../../../services/melos/beats/songKey';
import { chordHistory, suggestionKeys, type ChordSuggestion } from '../../../../services/melos/beats/chordAssist';
import { padBaseNote } from '../../../../services/melos/beats/noteFx';
import { meloToNotes, notesToMelo, velocityLine, type VelShape } from '../../../../services/melos/beats/noteTools';
import { ChordAssistBar } from '../assist/ChordAssistBar';
import { NoteFxRack } from '../assist/NoteFxRack';
import {
  applyPitch, applyVelocity, NoteToolBar, PaintGhostView, useNotePaint, useNoteToolKeys, useNoteToolState,
  type PitchAction, type VelAction,
} from '../assist/NoteTools';
import { PLAYHEAD, SELECT } from '../theme';
import { guessPartRole, performMeloLane, personaFor, playerForPart } from '../../../../services/melos/beats/patterns/performNotes';

const SEMI_TOP = 12;    // +1 octave above the pad's base pitch…
const SEMI_BOTTOM = -12; // …down to -1 octave. Base row (0) is the pad's own tuning.
const ROW_H = 13;
const LABEL_W = 34;
const VEL_H = 46;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);
/** Lane notes become NoteEvents with key = KEY0 + semi for the shared tools. */
const KEY0 = 60;

// Display convention: offset 0 = the pad's base pitch, labeled as C3 for orientation.
const labelFor = (semi: number) => {
  const midi = 48 + semi; // C3 = 48
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
};

interface PitchRollProps {
  doc: GrooveDoc;
  pattern: Pattern;
  selectedPad: number;
  beats: number;
  running: boolean;
  playMode: 'pattern' | 'song';
  /** `coalesce`: mutations with the same key are one undo step (one stroke). */
  onMutate: (fn: (d: GrooveDoc) => void, opts?: { coalesce?: string }) => void;
}

export const PitchRoll: React.FC<PitchRollProps> = ({ doc, pattern, selectedPad, beats, running, playMode, onMutate }) => {
  const [open, setOpen] = useState(true);
  const [fxOpen, setFxOpen] = useState(false);
  const [scaleLock, setScaleLock] = useState(false);
  const songKey = docKey(doc);
  const inKey = songKey ? keyPitchClasses(songKey) : null;
  const base = padBaseNote(doc, selectedPad);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const velRef = useRef<HTMLDivElement>(null);
  const hover = useRef(false);
  const drag = useRef<{ semi: number; step: number; startX: number; startLen: number; moved: boolean; gesture: string } | null>(null);
  const tools = useNoteToolState();
  const [lastLen, setLastLen] = useState(0.25);
  const [lastVel, setLastVel] = useState(100);
  const [velGhost, setVelGhost] = useState<{ b0: number; v0: number; b1: number; v1: number } | null>(null);
  // The roll scrolls vertically; the velocity lane leaves room for its scrollbar so steps line up.
  const [scrollbarW, setScrollbarW] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) setScrollbarW(Math.max(0, el.offsetWidth - el.clientWidth - 2));
  });

  useEffect(() => {
    // Center the scroll on the base row when opening / switching pads.
    const el = scrollRef.current;
    if (el) el.scrollTop = (SEMI_TOP - 4) * ROW_H;
  }, [open, selectedPad]);

  const pad = doc.kit[selectedPad];
  const lane = pattern.melo?.[selectedPad] || {};
  // The step-sequencer row for this pad, surfaced on the roll's BASE row so a hit placed in the
  // step strip shows here too (and vice-versa) — they are one and the same drum row.
  const steps = pattern.steps?.[selectedPad] || {};
  const playStep = running && playMode === 'pattern'
    ? ((Math.floor(beats / 0.25) % pattern.length) + pattern.length) % pattern.length
    : -1;
  const noteColor = pad?.color && pad.color !== '#F5F0FA' ? pad.color : '#D0BCFF';
  const cols = Math.min(pattern.length, 16);

  const mutateLane = useCallback((fn: (lane: Record<number, MeloNote[]>) => void, coalesce?: string) => {
    onMutate((d) => {
      const pat = d.patterns.find((p) => p.id === pattern.id);
      if (!pat) return;
      const melo = pat.melo || (pat.melo = {});
      const l = melo[selectedPad] || (melo[selectedPad] = {});
      fn(l);
    }, coalesce ? { coalesce } : undefined);
  }, [onMutate, pattern.id, selectedPad]);

  /** Run a note-list edit on this pad's lane (the shared tools work on NoteEvents). */
  const editNotes = useCallback((fn: (list: NoteEvent[]) => void, coalesce?: string) => {
    onMutate((d) => {
      const pat = d.patterns.find((p) => p.id === pattern.id);
      if (!pat) return;
      const melo = pat.melo || (pat.melo = {});
      const list = meloToNotes(melo[selectedPad] || {}, KEY0);
      fn(list);
      const next = notesToMelo(list, KEY0, pat.length, Math.max(SEMI_TOP, -SEMI_BOTTOM));
      if (Object.keys(next).length) melo[selectedPad] = next; else delete melo[selectedPad];
    }, coalesce ? { coalesce } : undefined);
  }, [onMutate, pattern.id, selectedPad]);

  const auditionSemis = useCallback((semis: number[], vel = 100) => {
    const engine = BeatsEngine.get();
    void engine.init().then(() => { for (const semi of semis) engine.trigger(selectedPad, vel, undefined, (60 / doc.bpm) * 0.25, semi, undefined, undefined, true); });
  }, [selectedPad, doc.bpm]);

  // Play it in: this pad's notes performed by the band member who plays its instrument (pocket,
  // rolled chords, phrasing) — re-played from the grid each time. SOMA hand drums have their own
  // performer (the Hand drums library), so they don't get this.
  const padTrack = pad?.source === 'instrument' ? doc.arrangement.find((t) => t.id === pad.instrumentTrackId) : undefined;
  const canPlayIn = Object.keys(lane).length > 0 && padTrack?.instrument?.type !== 'soma';
  const playIn = useCallback(() => {
    onMutate((d) => {
      const pat = d.patterns.find((p) => p.id === pattern.id);
      const l = pat?.melo?.[selectedPad];
      if (!pat || !l) return;
      const grid: Record<number, MeloNote[]> = {};
      for (const [s, ch] of Object.entries(l)) grid[Number(s)] = ch.map(({ micro: _m, ...m }) => m);
      const who = `${pad?.name ?? ''} ${padTrack?.instrument?.presetName ?? ''} ${padTrack?.instrument?.type ?? ''}`;
      const flat = Object.entries(grid).flatMap(([s, ch]) => ch.map((m) => ({ id: '', startBeats: Number(s) / 4, lengthBeats: m.len / 4, key: (pad?.instrumentNote ?? 60) + m.semi, vel: m.v })));
      const role = guessPartRole(flat, who);
      pat.melo![selectedPad] = performMeloLane(grid, { role, traits: personaFor(playerForPart(who, role), d.band?.genre).traits, seed: Date.now() & 0x7fffffff });
    });
  }, [onMutate, pattern.id, selectedPad, pad, padTrack]);

  // Toggle the drum STEP for this pad — the base row IS the step sequencer's row.
  const toggleStep = useCallback((step: number, audition = true) => {
    onMutate((d) => {
      const pat = d.patterns.find((p) => p.id === pattern.id); if (!pat) return;
      const row = pat.steps[selectedPad] || (pat.steps[selectedPad] = {});
      if (row[step]?.v) delete row[step]; else row[step] = { v: 100 };
    });
    if (audition) { const engine = BeatsEngine.get(); void engine.init().then(() => engine.trigger(selectedPad, 100)); }
  }, [onMutate, pattern.id, selectedPad]);

  // A suggestion lands on the first empty step after what's written, held to the lane's chord length.
  const insertChord = useCallback((s: ChordSuggestion) => {
    const lane0 = pattern.melo?.[selectedPad] || {};
    const used = Object.keys(lane0).map(Number).filter((n) => lane0[n]?.length);
    const last = used.length ? Math.max(...used) : -1;
    const len = last >= 0 ? Math.max(1, ...(lane0[last] ?? []).map((n) => n.len)) : 4;
    const step = last >= 0 ? last + len : 0;
    if (step >= pattern.length) return;
    const semis = suggestionKeys(s, base, doc.chordAssist).map((k) => k - base).filter((x) => x >= SEMI_BOTTOM && x <= SEMI_TOP);
    mutateLane((l) => { l[step] = semis.map((semi) => ({ semi, v: 100, len })); });
    auditionSemis(semis);
  }, [mutateLane, pattern, selectedPad, base, doc.chordAssist, auditionSemis]);

  const removeNote = useCallback((semi: number, step: number) => {
    mutateLane((l) => {
      const arr = l[step];
      if (!arr) return;
      const i = arr.findIndex((n) => n.semi === semi);
      if (i >= 0) arr.splice(i, 1);
      if (!arr.length) delete l[step];
    });
  }, [mutateLane]);

  // ── painting tools ──
  const lockSemi = (semi: number) => (scaleLock && songKey ? snapToScale(base + semi, songKey.tonic, songKey.scale) - base : semi);
  const paint = useNotePaint({
    tool: tools.tool,
    opts: tools.opts,
    at: (e) => {
      const r = gridRef.current?.getBoundingClientRect();
      if (!r || r.width <= 0) return null;
      const x = e.clientX - r.left;
      const row = Math.floor((e.clientY - r.top) / ROW_H);
      if (x < 0 || x > r.width || row < 0 || row > SEMI_TOP - SEMI_BOTTOM) return null;
      return { beat: (x / r.width) * cols / 4, key: KEY0 + SEMI_TOP - row };
    },
    snap: (b, free) => (free ? Math.max(0, b) : Math.floor(b * 4 + 1e-9) / 4),
    snapNearest: (b, free) => (free ? Math.max(0, b) : Math.round(b * 4) / 4),
    cell: () => 0.25,
    edit: (fn, gesture) => editNotes(fn, gesture),
    lastLen,
    lastVel,
    onLength: setLastLen,
    lock: (k) => KEY0 + lockSemi(k - KEY0),
    // In-key chords and snapping read the pad's real pitch: shift the song key into lane space.
    songKey: songKey ? { ...songKey, tonic: (((songKey.tonic - base + KEY0) % 12) + 12) % 12 } : null,
    audition: (keys, vel) => auditionSemis(keys.map((k) => k - KEY0), vel),
    selected: new Set(),
    lowKey: KEY0 + SEMI_BOTTOM,
    highKey: KEY0 + SEMI_TOP,
    pxPerBeat: 4 * ((gridRef.current?.clientWidth || 600) / cols),
  });
  useNoteToolKeys(() => hover.current, tools.setTool);

  const onGridDown = (e: React.PointerEvent, semi: number, step: number) => {
    // The pencil on the base row writes the drum step (shared with the step strip).
    if (tools.tool === 'pencil' && lockSemi(semi) === 0 && !e.shiftKey) { toggleStep(step); return; }
    if (tools.tool === 'select') return;
    paint.onPointerDown(e);
  };

  const laneKey = songKey ? { ...songKey, tonic: (((songKey.tonic - base + KEY0) % 12) + 12) % 12 } : null;
  const pitchAction = (a: PitchAction) => editNotes((list) => applyPitch(list, new Set(), a, laneKey, (k) => KEY0 + lockSemi(k - KEY0)));
  const velAction = (a: VelAction) => editNotes((list) => applyVelocity(list, new Set(), a));

  // Velocity lane: bars mode sets the notes on the step under the pointer; line / curve modes draw.
  const velPoint = (ev: { clientX: number; clientY: number }) => {
    const r = velRef.current!.getBoundingClientRect();
    return {
      b: Math.max(0, ((ev.clientX - r.left) / r.width) * cols / 4),
      v: Math.max(1, Math.min(127, Math.round((1 - (ev.clientY - r.top) / VEL_H) * 127))),
    };
  };
  const onVelDown = (e: React.PointerEvent) => {
    if (!velRef.current || e.button !== 0) return;
    e.preventDefault();
    const gesture = `vel-${Date.now()}`;
    const a = velPoint(e);
    let b = a;
    const setBars = (p: { b: number; v: number }) => {
      const step = Math.floor(p.b * 4);
      mutateLane((l) => { for (const n of l[step] ?? []) n.v = p.v; }, gesture);
      setLastVel(p.v);
    };
    if (tools.velDraw === 'bars') setBars(a);
    else setVelGhost({ b0: a.b, v0: a.v, b1: a.b, v1: a.v });
    const move = (ev: PointerEvent) => {
      b = velPoint(ev);
      if (tools.velDraw === 'bars') setBars(b);
      else setVelGhost({ b0: a.b, v0: a.v, b1: b.b, v1: b.v });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (tools.velDraw !== 'bars') {
        setVelGhost(null);
        // Whole cells at both ends, so a line started anywhere in a note's step reaches it.
        const [p, q] = a.b <= b.b ? [a, b] : [b, a];
        const lo = { beat: Math.floor(p.b * 4 + 1e-9) / 4, vel: p.v }, hi = { beat: Math.ceil(q.b * 4 - 1e-9) / 4, vel: q.v };
        editNotes((list) => { velocityLine(list, new Set(), lo, hi, tools.velDraw as VelShape); }, gesture);
        setLastVel(b.v);
      }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  if (!pad) return null;
  const pct = (step: number) => `${(step / cols) * 100}%`;

  return (
    <div className="w-full max-w-[640px] mx-auto mb-4 select-none"
      onPointerEnter={() => { hover.current = true; }} onPointerLeave={() => { hover.current = false; }}>
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 mb-1.5 text-[9px] font-mono uppercase tracking-[0.18em] text-white/30 hover:text-white/60">
        {open ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        Notes · {pad.name} <span className="text-white/20 normal-case tracking-normal">paint pitched notes — length gates the envelope</span>
      </button>
      {open && (
        <div className="rounded-lg overflow-hidden border border-white/10 mb-1.5">
          <ChordAssistBar doc={doc} onMutate={onMutate} onInsert={insertChord}
            history={chordHistory(Object.entries(lane).flatMap(([s, ch]) => (ch ?? []).map((n) => ({ startBeats: Number(s) / 4, key: base + n.semi }))), songKey)} />
        </div>
      )}
      {open && fxOpen && <div className="mb-1.5"><NoteFxRack doc={doc} target={{ padIdx: selectedPad }} onMutate={onMutate} /></div>}
      {open && (
        <div className="flex items-center gap-1 mb-1.5 flex-nowrap">
          {/* One line: the tools scroll sideways rather than wrap, so the grid below never jumps. */}
          <div className="min-w-0 flex-1"><NoteToolBar compact
            tool={tools.tool} setTool={tools.setTool} opts={tools.opts} setOpts={tools.setOpts}
            velDraw={tools.velDraw} setVelDraw={tools.setVelDraw} songKey={songKey} scopeLabel={`${pad.name}'s notes`}
            onPitch={pitchAction} onVelocity={velAction}
          /></div>
          <button onClick={() => setFxOpen((v) => !v)} aria-pressed={fxOpen} title="Note FX: arp, gate, chord, echo and more, on this pad's steps and notes"
            className="shrink-0 h-5 px-2 rounded-md text-[9px] font-mono border" style={fxOpen ? { borderColor: '#FF8C00', color: '#FF8C00', background: 'rgba(255,140,0,0.12)' } : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }}>Note FX</button>
          {songKey && <button onClick={() => setScaleLock((v) => !v)} aria-pressed={scaleLock} title="Scale lock: drawn notes stay in the key"
            className="shrink-0 h-5 px-2 rounded-md text-[9px] font-mono border" style={scaleLock ? { borderColor: '#D0BCFF', color: '#D0BCFF', background: 'rgba(208,188,255,0.14)' } : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }}>Lock</button>}
          {canPlayIn && (
            <button onClick={playIn} title="Play these notes in like the band member who plays this instrument — feel, rolled chords, phrasing (a new take each time)"
              className="shrink-0 ml-auto h-5 px-2 rounded-md text-[9px] font-mono border border-[#E86A33]/40 text-[#F4A27A] hover:text-white">Play it in</button>
          )}
        </div>
      )}
      {open && (
        <div ref={scrollRef} className="relative overflow-y-auto rounded-t-lg border border-white/10" style={{ height: 200, background: '#0B0B0F' }}>
          <div ref={gridRef} className="relative" style={{ height: (SEMI_TOP - SEMI_BOTTOM + 1) * ROW_H, marginLeft: LABEL_W }}>
            {/* row stripes + labels */}
            {Array.from({ length: SEMI_TOP - SEMI_BOTTOM + 1 }, (_, r) => {
              const semi = SEMI_TOP - r;
              const midi = 48 + semi;
              const black = BLACK.has(((midi % 12) + 12) % 12);
              // With a project key the rows read the SCALE: out-of-key dims, the tonic is tinted.
              const pc = (((base + semi) % 12) + 12) % 12;
              const tint = semi === 0 ? 'rgba(0,218,243,0.06)'
                : inKey ? (pc === songKey!.tonic ? 'rgba(208,188,255,0.1)' : inKey[pc] ? 'transparent' : 'rgba(0,0,0,0.42)')
                  : black ? 'rgba(0,0,0,0.35)' : 'transparent';
              return (
                <div key={r} className="absolute left-0 right-0" style={{ top: r * ROW_H, height: ROW_H, background: tint, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <span className="absolute text-[8px] font-mono leading-none" style={{ left: -32, top: 2, color: semi === 0 ? PLAYHEAD : 'rgba(255,255,255,0.25)' }}>{labelFor(semi)}</span>
                </div>
              );
            })}
            {/* click grid */}
            {Array.from({ length: (SEMI_TOP - SEMI_BOTTOM + 1) * cols }, (_, i) => {
              const r = Math.floor(i / cols);
              const c = i % cols;
              const semi = SEMI_TOP - r;
              return (
                <div
                  key={i}
                  onPointerDown={(e) => onGridDown(e, semi, c)}
                  className="absolute cursor-crosshair"
                  style={{
                    top: r * ROW_H, height: ROW_H,
                    left: pct(c), width: `${100 / cols}%`,
                    borderLeft: c % 4 === 0 ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(255,255,255,0.03)',
                    background: playStep === c ? 'rgba(0,218,243,0.05)' : 'transparent',
                    touchAction: 'none',
                  }}
                />
              );
            })}
            {/* drum steps — the step-sequencer row, on the roll's base row (semi 0). Click to
                remove; placing one in the step strip shows it here and vice-versa. */}
            {Object.entries(steps).map(([stepKey, st]) => {
              const step = Number(stepKey);
              if (!st?.v || step >= cols) return null;
              const r = SEMI_TOP; // base row (semi 0)
              return (
                <div
                  key={`step-${step}`}
                  onPointerDown={(e) => { e.stopPropagation(); toggleStep(step, false); }}
                  className="absolute rounded-[3px] cursor-pointer"
                  style={{
                    top: r * ROW_H + 1.5, height: ROW_H - 3,
                    left: pct(step), width: `calc(${(1 / cols) * 100}% - 2px)`,
                    background: `${SELECT}D9`,
                    boxShadow: `0 0 5px ${SELECT}66`,
                    opacity: 0.45 + (st.v / 127) * 0.55,
                    touchAction: 'none',
                  }}
                  title={`Step ${step + 1} · ${st.v} — click to remove (mirrors the step strip)`}
                />
              );
            })}
            {/* notes */}
            {Object.entries(lane).flatMap(([stepKey, notes]) => (notes || []).map((n) => {
              const step = Number(stepKey);
              if (step >= cols || n.semi > SEMI_TOP || n.semi < SEMI_BOTTOM) return null;
              const r = SEMI_TOP - n.semi;
              return (
                <div
                  key={`${step}-${n.semi}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    // Painting tools work on notes too; select and pencil keep click-to-remove / stretch.
                    if (tools.tool !== 'select' && tools.tool !== 'pencil' && paint.onPointerDown(e)) return;
                    (e.target as HTMLElement).setPointerCapture(e.pointerId);
                    drag.current = { semi: n.semi, step, startX: e.clientX, startLen: n.len, moved: false, gesture: `len-${step}-${n.semi}-${Date.now()}` };
                  }}
                  onPointerMove={(e) => {
                    const dr = drag.current;
                    if (!dr || dr.semi !== n.semi || dr.step !== step) return;
                    const cellW = (e.currentTarget.parentElement?.clientWidth || 600) / cols;
                    const dLen = Math.round((e.clientX - dr.startX) / cellW);
                    if (dLen !== 0) dr.moved = true;
                    const next = Math.max(1, Math.min(cols - step, dr.startLen + dLen));
                    mutateLane((l) => { const t = l[step]?.find((x) => x.semi === n.semi); if (t && t.len !== next) t.len = next; }, dr.gesture);
                  }}
                  onPointerUp={() => {
                    const dr = drag.current;
                    drag.current = null;
                    if (dr && !dr.moved) removeNote(n.semi, step);
                    else if (dr) setLastLen(Math.max(1, (lane[step]?.find((x) => x.semi === n.semi)?.len ?? 1)) / 4);
                  }}
                  className="absolute rounded-[4px] cursor-ew-resize"
                  style={{
                    top: r * ROW_H + 1.5, height: ROW_H - 3,
                    left: `calc(${pct(step + (n.micro ?? 0))})`, width: `calc(${(n.len / cols) * 100}% - 2px)`,
                    background: noteColor,
                    opacity: 0.45 + (n.v / 127) * 0.55,
                    boxShadow: `0 0 6px ${noteColor}55`,
                    touchAction: 'none',
                  }}
                  title={`${labelFor(n.semi)} · ${n.len} step${n.len > 1 ? 's' : ''} · vel ${n.v} — drag right edge to stretch, click to remove`}
                />
              );
            }))}
            <PaintGhostView ghost={paint.ghost}
              x={(b) => ((b * 4) / cols) * (gridRef.current?.clientWidth || 0)}
              y={(k) => (SEMI_TOP - (k - KEY0)) * ROW_H} rowH={ROW_H} />
          </div>
        </div>
      )}
      {open && (
        <div className="relative rounded-b-lg border border-t-0 border-white/10" style={{ background: '#0D0E14' }}>
          <span className="absolute left-1 top-1 text-[7.5px] font-mono uppercase tracking-[0.1em] text-white/30 pointer-events-none">Vel</span>
          <div ref={velRef} onPointerDown={onVelDown}
            title={tools.velDraw === 'bars' ? 'Drag to set velocity step by step' : 'Drag a line or curve across the lane to shape velocity (Velocity ▾ to change)'}
            className="relative cursor-crosshair" style={{ height: VEL_H, marginLeft: LABEL_W, marginRight: scrollbarW, touchAction: 'none' }}>
            {Object.entries(lane).flatMap(([stepKey, notes]) => (notes || []).map((n, i, arr) => {
              const step = Number(stepKey);
              if (step >= cols) return null;
              const w = 100 / cols / Math.max(1, arr.length);
              return (
                <div key={`v-${step}-${n.semi}`} className="absolute bottom-0 rounded-t-[2px] pointer-events-none"
                  style={{ left: `calc(${pct(step + (n.micro ?? 0))} + ${i * w}%)`, width: `calc(${w}% - 2px)`, height: `${(n.v / 127) * 100}%`, background: `${noteColor}99`, borderTop: `2px solid ${noteColor}` }} />
              );
            }))}
            {velGhost && (
              <svg className="absolute inset-0 pointer-events-none" width="100%" height={VEL_H}>
                <line x1={`${((velGhost.b0 * 4) / cols) * 100}%`} y1={(1 - velGhost.v0 / 127) * VEL_H} x2={`${((velGhost.b1 * 4) / cols) * 100}%`} y2={(1 - velGhost.v1 / 127) * VEL_H} stroke={PLAYHEAD} strokeWidth={2} strokeDasharray="4 3" />
              </svg>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
