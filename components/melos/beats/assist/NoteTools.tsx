// The note-painting toolbar and gesture engine shared by both piano rolls (the Timeline roll and
// MEKA's Edit roll). The roll supplies geometry (pointer → beat + key, its grid) and an `edit`
// that runs a function on its live note list as ONE coalesced doc mutation per gesture, so every
// stroke, spray or cut is a single undo step. Tool behaviour lives in services/melos/beats/noteTools.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Link2, MousePointer2, Paintbrush, Pencil, Piano, Scissors, SprayCan } from 'lucide-react';
import { grooveUid, type NoteEvent, type SongKey } from '../../../../services/melos/beats/grooveDoc';
import {
  airbrushBurst, brushAt, chordPaintKeys, DEFAULT_TOOL_OPTIONS, eraseNotes, glueNotes, humanizeNotes, invertNotes,
  makeRand, NOTE_TOOLS, noteAt, notesIn, PAINT_CHORDS, paintChord, randomizeVelocity, reverseNotes, scaleVelocity,
  setVelocity, splitNote, splitOnGrid, touchingChain, velocityRamp,
  type NoteTool, type ToolOptions, type VelShape,
} from '../../../../services/melos/beats/noteTools';
import { fitNotesToScale, transposeNotes } from '../../../../services/melos/beats/noteEdit';
import { useContextMenu, type MenuNode } from '../../../ui/ContextMenu';
import { PLAYHEAD, SELECT } from '../theme';

const ICONS: Record<NoteTool, React.ComponentType<{ size?: number }>> = {
  select: MousePointer2, pencil: Pencil, brush: Paintbrush, airbrush: SprayCan,
  scissors: Scissors, glue: Link2, eraser: Eraser, chord: Piano,
};

export type VelDraw = 'bars' | VelShape;
export const VEL_DRAWS: { id: VelDraw; label: string }[] = [
  { id: 'bars', label: 'Bars' }, { id: 'line', label: 'Line' }, { id: 'ease-in', label: 'Ease in' },
  { id: 'ease-out', label: 'Ease out' }, { id: 's-curve', label: 'S-curve' },
];

// ── shared tool state (both rolls remember the same tool and options) ───────

const TOOL_KEY = 'melos:noteTool';
const OPTS_KEY = 'melos:noteToolOpts';
const VEL_KEY = 'melos:velDraw';

export function useNoteToolState() {
  const [tool, setToolRaw] = useState<NoteTool>(() => {
    const t = localStorage.getItem(TOOL_KEY) as NoteTool | null;
    return t && NOTE_TOOLS.some((x) => x.id === t) ? t : 'select';
  });
  const [opts, setOptsRaw] = useState<ToolOptions>(() => {
    try { return { ...DEFAULT_TOOL_OPTIONS, ...JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') }; } catch { return DEFAULT_TOOL_OPTIONS; }
  });
  const [velDraw, setVelDrawRaw] = useState<VelDraw>(() => (localStorage.getItem(VEL_KEY) as VelDraw) || 'bars');
  const setTool = useCallback((t: NoteTool) => { setToolRaw(t); try { localStorage.setItem(TOOL_KEY, t); } catch { /* */ } }, []);
  const setOpts = useCallback((patch: Partial<ToolOptions>) => setOptsRaw((o) => {
    const n = { ...o, ...patch };
    try { localStorage.setItem(OPTS_KEY, JSON.stringify(n)); } catch { /* */ }
    return n;
  }), []);
  const setVelDraw = useCallback((v: VelDraw) => { setVelDrawRaw(v); try { localStorage.setItem(VEL_KEY, v); } catch { /* */ } }, []);
  return { tool, setTool, opts, setOpts, velDraw, setVelDraw };
}

/** Tool shortcuts (V P B A X G E K), only while `active()` says the roll has the keyboard. */
export function useNoteToolKeys(active: () => boolean, setTool: (t: NoteTool) => void) {
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && typeof el.matches === 'function' && el.matches('input, textarea, select, [contenteditable="true"]')) return;
      const t = NOTE_TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (!t || !activeRef.current()) return;
      e.preventDefault(); e.stopImmediatePropagation();
      setTool(t.id);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [setTool]);
}

// ── selection actions ────────────────────────────────────────────────────────

export type PitchAction = 'up1' | 'down1' | 'up12' | 'down12' | 'scale' | 'invert' | 'reverse';
export type VelAction = 'set127' | 'set100' | 'set80' | 'set60' | 'set40' | 'random' | 'humanize' | 'compress' | 'expand' | 'rampUp' | 'rampDown';

export function applyPitch(list: NoteEvent[], ids: Set<string>, a: PitchAction, songKey: SongKey | null, lock?: (k: number) => number): void {
  if (a === 'up1' || a === 'down1' || a === 'up12' || a === 'down12') transposeNotes(list, ids, { up1: 1, down1: -1, up12: 12, down12: -12 }[a]);
  else if (a === 'scale') { if (songKey) fitNotesToScale(list, ids, songKey); }
  else if (a === 'invert') invertNotes(list, ids, lock);
  else reverseNotes(list, ids);
}

export function applyVelocity(list: NoteEvent[], ids: Set<string>, a: VelAction): void {
  const rand = makeRand();
  if (a.startsWith('set')) setVelocity(list, ids, Number(a.slice(3)));
  else if (a === 'random') randomizeVelocity(list, ids, 24, rand);
  else if (a === 'humanize') humanizeNotes(list, ids, { vel: 10, time: 0.012 }, rand);
  else if (a === 'compress') scaleVelocity(list, ids, 0.6);
  else if (a === 'expand') scaleVelocity(list, ids, 1.5);
  else if (a === 'rampUp') velocityRamp(list, ids, 40, 120);
  else velocityRamp(list, ids, 120, 40);
}

// ── the gesture engine ───────────────────────────────────────────────────────

export interface PaintArgs {
  tool: NoteTool;
  opts: ToolOptions;
  /** Pointer → roll position (content beat, MIDI key), or null off the grid. */
  at: (e: { clientX: number; clientY: number }) => { beat: number; key: number } | null;
  /** Start of the grid cell holding a beat (free = no snap). */
  snap: (beat: number, free?: boolean) => number;
  /** Nearest grid line to a beat (free = no snap). */
  snapNearest: (beat: number, free?: boolean) => number;
  /** Grid cell size at a beat. */
  cell: (beat: number) => number;
  /** Run `fn` on the live note list; the same `gesture` key = one undo step. */
  edit: (fn: (list: NoteEvent[]) => void, gesture: string) => void;
  lastLen: number;
  lastVel: number;
  onLength?: (len: number) => void;
  lock: (key: number) => number;
  songKey: SongKey | null;
  audition: (keys: number[], vel: number) => void;
  selected: Set<string>;
  setSelection?: (ids: string[]) => void;
  lowKey: number;
  highKey: number;
  /** Pixels per beat, to tell a click from a drag along time. */
  pxPerBeat: number;
}

export interface PaintGhost { kind: 'rect' | 'line'; b0: number; b1: number; k0: number; k1: number }

/** Pointer handling for the painting tools. `onPointerDown` returns true when a tool took the event. */
export function useNotePaint(a: PaintArgs) {
  const ref = useRef(a);
  ref.current = a;
  const [ghost, setGhost] = useState<PaintGhost | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent): boolean => {
    const p = ref.current;
    if (p.tool === 'select' || e.button !== 0) return false;
    const start = p.at(e);
    if (!start) return false;
    e.preventDefault();
    e.stopPropagation();
    const gesture = `paint-${p.tool}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const free = e.shiftKey;
    const key0 = Math.max(p.lowKey, Math.min(p.highKey, p.lock(start.key)));
    const x0 = e.clientX, y0 = e.clientY;
    let dragged = false;
    let lastAudKey = -1;
    let lastSpray = 0;

    // Pencil + chord: write on down, then the drag sets the length (repainted in the same gesture).
    // What this stroke wrote, by start + pitch: a roll may rebuild note ids on every edit (MEKA's
    // lane does), so the repaint finds its own notes by where they are, not by id.
    let made: string[] = [];
    let madeAt: { s: number; k: number }[] = [];
    const s0 = Math.max(0, p.snap(start.beat, free));
    const writeAt = (len: number) => {
      p.edit((list) => {
        if (madeAt.length) eraseNotes(list, new Set(list.filter((n) => madeAt.some((m) => m.k === n.key && Math.abs(m.s - n.startBeats) < 1e-6)).map((n) => n.id)));
        const fresh = p.tool === 'chord'
          ? paintChord(list, chordPaintKeys(key0, p.opts, p.songKey).filter((k) => k >= p.lowKey && k <= p.highKey), s0, len, p.lastVel, p.opts)
          : [{ id: grooveUid(), startBeats: s0, lengthBeats: len, key: key0, vel: p.lastVel } as NoteEvent];
        if (p.tool !== 'chord') list.push(fresh[0]);
        made = fresh.map((n) => n.id);
        madeAt = fresh.map((n) => ({ s: n.startBeats, k: n.key }));
      }, gesture);
    };
    // Brush: every grid cell between the last pointer sample and this one gets a note, the pitch
    // gliding between the two — a fast stroke leaves no gaps.
    let lastPt: { beat: number; key: number } | null = null;
    const brushStep = (pt: { beat: number; key: number }) => {
      const from = lastPt ?? pt;
      lastPt = pt;
      const keyAt = (t: number) => Math.max(p.lowKey, Math.min(p.highKey, p.lock(Math.round(from.key + (pt.key - from.key) * t))));
      let lastAdded = -1;
      p.edit((list) => {
        if (free) { const c = Math.max(0, pt.beat); if (brushAt(list, c, p.cell(c), keyAt(1), p.lastVel)) lastAdded = keyAt(1); return; }
        const c0 = Math.max(0, p.snap(from.beat)), c1 = Math.max(0, p.snap(pt.beat));
        const fwd = c1 >= c0;
        let c = c0;
        for (let guard = 0; guard < 512; guard++) {
          const k = keyAt(c1 === c0 ? 1 : (c - c0) / (c1 - c0));
          if (brushAt(list, c, p.cell(c), k, p.lastVel)) lastAdded = k;
          if (Math.abs(c - c1) < 1e-9) break;
          c = fwd ? c + p.cell(c) : p.snap(Math.max(0, c - 1e-6));
          if (fwd ? c > c1 + 1e-9 : c < c1 - 1e-9) break;
        }
      }, gesture);
      if (lastAdded >= 0 && lastAdded !== lastAudKey) { lastAudKey = lastAdded; p.audition([lastAdded], p.lastVel); }
    };
    const spray = (pt: { beat: number; key: number }) => {
      const now = performance.now();
      if (now - lastSpray < 45) return;
      lastSpray = now;
      const rand = makeRand((now * 1000) | 0);
      p.edit((list) => {
        airbrushBurst(list, pt.beat, pt.key, {
          density: p.opts.density, spreadBeats: p.opts.spreadBeats, spreadKeys: p.opts.spreadKeys,
          vel: p.lastVel, velSpread: p.opts.velSpread, timeSpread: p.opts.timeSpread,
          len: p.cell(Math.max(0, pt.beat)), snap: free ? undefined : (b) => p.snap(b), lock: p.lock, rand,
          lowKey: p.lowKey, highKey: p.highKey,
        });
      }, gesture);
    };
    const eraseAt = (pt: { beat: number; key: number }) => {
      p.edit((list) => { const hit = noteAt(list, pt.beat, pt.key); if (hit) eraseNotes(list, new Set([hit.id])); }, gesture);
    };

    if (p.tool === 'pencil' || p.tool === 'chord') {
      writeAt(p.lastLen);
      p.audition(p.tool === 'chord' ? chordPaintKeys(key0, p.opts, p.songKey) : [key0], p.lastVel);
    } else if (p.tool === 'brush') brushStep(start);
    else if (p.tool === 'airbrush') spray(start);
    else if (p.tool === 'eraser') eraseAt(start);

    let cur = start;
    const move = (ev: PointerEvent) => {
      const pt = p.at(ev);
      if (!pt) return;
      cur = pt;
      if (!dragged && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
      dragged = true;
      if (p.tool === 'pencil' || p.tool === 'chord') {
        const endB = p.snapNearest(pt.beat, ev.shiftKey);
        writeAt(Math.max(ev.shiftKey ? 0.02 : p.cell(s0), endB - s0));
      } else if (p.tool === 'brush') brushStep(pt);
      else if (p.tool === 'airbrush') spray(pt);
      else if (p.tool === 'eraser') eraseAt(pt);
      else if (p.tool === 'scissors') setGhost({ kind: 'line', b0: start.beat, b1: pt.beat, k0: start.key, k1: pt.key });
      else if (p.tool === 'glue') setGhost({ kind: 'rect', b0: start.beat, b1: pt.beat, k0: start.key, k1: pt.key });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGhost(null);
      if ((p.tool === 'pencil' || p.tool === 'chord') && dragged) {
        const endB = p.snapNearest(cur.beat);
        p.onLength?.(Math.max(p.cell(s0), endB - s0));
      }
      if ((p.tool === 'pencil' || p.tool === 'chord') && made.length) p.setSelection?.(made);
      if (p.tool === 'scissors') {
        p.edit((list) => {
          if (!dragged) {
            const hit = noteAt(list, start.beat, start.key);
            if (hit) splitNote(list, hit.id, p.snapNearest(start.beat, free));
            return;
          }
          const ids = new Set(notesIn(list, start.beat, cur.beat, start.key, cur.key).map((n) => n.id));
          if (ids.size) splitOnGrid(list, ids, start.beat, cur.beat, p.cell, (b) => p.snap(b));
        }, gesture);
      }
      if (p.tool === 'glue') {
        p.edit((list) => {
          if (!dragged) {
            const hit = noteAt(list, start.beat, start.key);
            if (!hit) return;
            glueNotes(list, p.selected.has(hit.id) && p.selected.size > 1 ? p.selected : touchingChain(list, hit.id));
            return;
          }
          const ids = new Set(notesIn(list, start.beat, cur.beat, start.key, cur.key).map((n) => n.id));
          if (ids.size > 1) glueNotes(list, ids);
        }, gesture);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  }, []);

  return { onPointerDown, ghost };
}

// ── the toolbar ──────────────────────────────────────────────────────────────

interface BarProps {
  tool: NoteTool;
  setTool: (t: NoteTool) => void;
  opts: ToolOptions;
  setOpts: (patch: Partial<ToolOptions>) => void;
  velDraw: VelDraw;
  setVelDraw: (v: VelDraw) => void;
  songKey: SongKey | null;
  /** What the menus act on, for their headers ("3 selected", "all notes", "this pad"). */
  scopeLabel: string;
  onPitch: (a: PitchAction) => void;
  onVelocity: (a: VelAction) => void;
  compact?: boolean;
}

const chip = (on: boolean, tint = SELECT): React.CSSProperties => (on
  ? { borderColor: tint, color: '#fff', background: `${tint}26` }
  : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.55)' });

export const NoteToolBar: React.FC<BarProps> = ({ tool, setTool, opts, setOpts, velDraw, setVelDraw, songKey, scopeLabel, onPitch, onVelocity, compact }) => {
  const h = compact ? 'h-5' : 'h-6';
  const pitchMenu = useContextMenu<void>(() => [
    { kind: 'header', label: `Pitch · ${scopeLabel}` },
    { id: 'up1', label: 'Up a semitone', shortcut: '↑', onSelect: () => onPitch('up1') },
    { id: 'down1', label: 'Down a semitone', shortcut: '↓', onSelect: () => onPitch('down1') },
    { id: 'up12', label: 'Up an octave', shortcut: 'Shift ↑', onSelect: () => onPitch('up12') },
    { id: 'down12', label: 'Down an octave', shortcut: 'Shift ↓', onSelect: () => onPitch('down12') },
    { kind: 'separator' },
    { id: 'scale', label: songKey ? 'Snap to the song’s scale' : 'Snap to scale (set a song key first)', disabled: !songKey, onSelect: () => onPitch('scale') },
    { id: 'invert', label: 'Invert (flip high and low)', onSelect: () => onPitch('invert') },
    { id: 'reverse', label: 'Reverse (play it backwards)', onSelect: () => onPitch('reverse') },
  ] as MenuNode<void>[]);
  const velMenu = useContextMenu<void>(() => [
    { kind: 'header', label: `Velocity · ${scopeLabel}` },
    { id: 'set', label: 'Set all to', submenu: [127, 100, 80, 60, 40].map((v) => ({ id: `s${v}`, label: String(v), onSelect: () => onVelocity(`set${v}` as VelAction) })) },
    { id: 'rampUp', label: 'Ramp up (crescendo)', onSelect: () => onVelocity('rampUp') },
    { id: 'rampDown', label: 'Ramp down (fade)', onSelect: () => onVelocity('rampDown') },
    { id: 'random', label: 'Randomize', onSelect: () => onVelocity('random') },
    { id: 'humanize', label: 'Humanize (velocity + a little timing)', onSelect: () => onVelocity('humanize') },
    { id: 'compress', label: 'Compress (closer together)', onSelect: () => onVelocity('compress') },
    { id: 'expand', label: 'Expand (further apart)', onSelect: () => onVelocity('expand') },
    { kind: 'separator' },
    { kind: 'header', label: 'Drawing in the velocity lane' },
    ...VEL_DRAWS.map((d) => ({ id: `d-${d.id}`, label: d.label, checked: velDraw === d.id, onSelect: () => setVelDraw(d.id) })),
  ] as MenuNode<void>[]);

  return (
    // Compact (MEKA's roll): one line that scrolls sideways, so switching tools never moves the grid.
    <div className={`flex items-center gap-1 ${compact ? 'flex-nowrap overflow-x-auto overflow-y-hidden h-6 shrink-0' : 'flex-wrap'}`} role="toolbar" aria-label="Note tools">
      {pitchMenu.node}{velMenu.node}
      <div className="flex items-center rounded-md border border-white/10 overflow-hidden">
        {NOTE_TOOLS.map((t) => {
          const Icon = ICONS[t.id];
          const on = tool === t.id;
          return (
            <button key={t.id} onClick={() => setTool(t.id)} aria-pressed={on} aria-label={t.label}
              title={`${t.label} (${t.key.toUpperCase()}) — ${t.hint}`}
              className={`${h} px-1.5 grid place-items-center transition-colors`}
              style={on ? { background: `${SELECT}33`, color: '#fff' } : { color: 'rgba(255,255,255,0.5)' }}>
              <Icon size={compact ? 11 : 12} />
            </button>
          );
        })}
      </div>
      {tool === 'airbrush' && (
        <div className="flex items-center gap-1 text-[9.5px] text-white/50 shrink-0 whitespace-nowrap" aria-label="Airbrush options">
          <label className="flex items-center gap-1" title="Notes per burst">Density
            <input type="range" min={1} max={8} value={opts.density} onChange={(e) => setOpts({ density: Number(e.target.value) })} className="w-12 h-3 accent-[#D0BCFF]" /></label>
          <label className="flex items-center gap-1" title="How wide the spray reaches, in beats">Width
            <input type="range" min={0.25} max={2} step={0.25} value={opts.spreadBeats} onChange={(e) => setOpts({ spreadBeats: Number(e.target.value) })} className="w-12 h-3 accent-[#D0BCFF]" /></label>
          <label className="flex items-center gap-1" title="How far notes scatter in pitch, in semitones">Pitch
            <input type="range" min={0} max={12} value={opts.spreadKeys} onChange={(e) => setOpts({ spreadKeys: Number(e.target.value) })} className="w-12 h-3 accent-[#D0BCFF]" /></label>
          <label className="flex items-center gap-1" title="Random velocity, ±">Vel ±
            <input type="range" min={0} max={50} value={opts.velSpread} onChange={(e) => setOpts({ velSpread: Number(e.target.value) })} className="w-12 h-3 accent-[#D0BCFF]" /></label>
          <label className="flex items-center gap-1" title="Random timing off the grid, ± beats">Time ±
            <input type="range" min={0} max={0.125} step={0.005} value={opts.timeSpread} onChange={(e) => setOpts({ timeSpread: Number(e.target.value) })} className="w-12 h-3 accent-[#D0BCFF]" /></label>
        </div>
      )}
      {tool === 'chord' && (
        <div className={`flex items-center gap-1 ${compact ? 'flex-nowrap shrink-0' : 'flex-wrap'}`} aria-label="Chord painter options">
          <select value={opts.chordId} onChange={(e) => setOpts({ chordId: e.target.value })} aria-label="Chord type" title="Chord type — In key = the chord the song's scale gives that root"
            className={`${h} bg-black/40 border border-white/10 rounded px-1 text-[10px] text-white/80 outline-none`}>
            {PAINT_CHORDS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select value={opts.inversion} onChange={(e) => setOpts({ inversion: Number(e.target.value) })} aria-label="Inversion"
            className={`${h} bg-black/40 border border-white/10 rounded px-1 text-[10px] text-white/80 outline-none`}>
            {['Root', '1st inv', '2nd inv', '3rd inv'].map((l, i) => <option key={l} value={i}>{l}</option>)}
          </select>
          {songKey && (
            <button onClick={() => setOpts({ chordInKey: !opts.chordInKey })} aria-pressed={opts.chordInKey} title="Snap the chord's root to the song's scale"
              className={`${h} px-2 rounded-md border text-[10px]`} style={chip(opts.chordInKey, '#D0BCFF')}>Snap to key</button>
          )}
          <select value={opts.strum} onChange={(e) => setOpts({ strum: Number(e.target.value) })} aria-label="Strum" title="Strum: each note a little later than the one before"
            className={`${h} bg-black/40 border border-white/10 rounded px-1 text-[10px] text-white/80 outline-none`}>
            {[[0, 'Block'], [0.02, 'Strum light'], [0.05, 'Strum'], [0.1, 'Strum wide']].map(([v, l]) => <option key={String(v)} value={v}>{l}</option>)}
          </select>
          {opts.strum > 0 && opts.arp === 'off' && (
            <button onClick={() => setOpts({ strumDown: !opts.strumDown })} title="Strum direction" className={`${h} px-2 rounded-md border text-[10px]`} style={chip(false)}>{opts.strumDown ? 'Down ↓' : 'Up ↑'}</button>
          )}
          <select value={opts.arp} onChange={(e) => setOpts({ arp: e.target.value as ToolOptions['arp'] })} aria-label="Arpeggio" title="Arpeggio: spread the chord's notes across its length"
            className={`${h} bg-black/40 border border-white/10 rounded px-1 text-[10px] text-white/80 outline-none`}>
            <option value="off">No arp</option><option value="up">Arp up</option><option value="down">Arp down</option>
          </select>
        </div>
      )}
      <button onClick={(e) => pitchMenu.openFrom(e.currentTarget, undefined)} title={`Pitch tools — transpose, snap to scale, invert, reverse (${scopeLabel})`}
        className={`${h} px-2 rounded-md border border-white/10 text-white/60 hover:text-white text-[10px] whitespace-nowrap`}>Pitch ▾</button>
      <button onClick={(e) => velMenu.openFrom(e.currentTarget, undefined)} title={`Velocity tools — ramp, randomize, humanize, compress, set all, and how the lane draws (${scopeLabel})`}
        className={`${h} px-2 rounded-md border border-white/10 text-white/60 hover:text-white text-[10px] whitespace-nowrap`}
        style={velDraw !== 'bars' ? { borderColor: `${PLAYHEAD}66`, color: PLAYHEAD } : undefined}>Velocity ▾</button>
    </div>
  );
};

/** The dashed preview a scissors drag or glue drag draws over the grid. */
export const PaintGhostView: React.FC<{ ghost: PaintGhost | null; x: (beat: number) => number; y: (key: number) => number; rowH: number }> = ({ ghost, x, y, rowH }) => {
  if (!ghost) return null;
  const l = Math.min(x(ghost.b0), x(ghost.b1)), r = Math.max(x(ghost.b0), x(ghost.b1));
  const t = Math.min(y(ghost.k0), y(ghost.k1)), b = Math.max(y(ghost.k0), y(ghost.k1)) + rowH;
  return (
    <div className="absolute pointer-events-none z-30" style={{
      left: l, top: t, width: Math.max(2, r - l), height: Math.max(rowH, b - t),
      border: `1px dashed ${ghost.kind === 'line' ? '#FF8C00' : PLAYHEAD}`,
      background: ghost.kind === 'line' ? 'rgba(255,140,0,0.08)' : 'rgba(0,218,243,0.08)',
    }} />
  );
};
