// Melos Beats — the note-painting tools both piano rolls share (the Timeline roll and MEKA's Edit
// roll): pencil, brush, airbrush, scissors, glue, eraser and the chord painter, plus the pitch and
// velocity tools that act on a selection. Pure functions over NoteEvent lists (content beats), so
// a roll's pointer gesture can run every step inside ONE coalesced doc mutation (one undo step).
//
// Convention (same as noteEdit.ts): an empty id set means "every note".

import { grooveUid, type MeloNote, type NoteEvent, type SongKey } from './grooveDoc';
import { chordKeysFor } from './chordAssist';
import { snapToScale } from '../theory';

export type NoteTool = 'select' | 'pencil' | 'brush' | 'airbrush' | 'scissors' | 'glue' | 'eraser' | 'chord';

export const NOTE_TOOLS: { id: NoteTool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'v', hint: 'Select, move and resize notes. Drag empty space to box-select.' },
  { id: 'pencil', label: 'Pencil', key: 'p', hint: 'Click to draw a note, drag right to set its length. Uses your last length and velocity.' },
  { id: 'brush', label: 'Brush', key: 'b', hint: 'Drag to lay a run of notes, one per grid cell, following the pointer’s pitch.' },
  { id: 'airbrush', label: 'Airbrush', key: 'a', hint: 'Hold and move to scatter notes around the pointer. Set density and spread below.' },
  { id: 'scissors', label: 'Scissors', key: 'x', hint: 'Click a note to split it there. Drag across notes to cut at every grid line.' },
  { id: 'glue', label: 'Glue', key: 'g', hint: 'Click a note to join it with touching notes of the same pitch. Drag to glue an area.' },
  { id: 'eraser', label: 'Eraser', key: 'e', hint: 'Click or drag over notes to delete them.' },
  { id: 'chord', label: 'Chord', key: 'k', hint: 'Click to paint a whole chord on that root, drag right for length. Pick the chord below.' },
];

export interface ToolOptions {
  /** Airbrush: notes per burst, spread in beats / semitones, velocity and timing randomness. */
  density: number;
  spreadBeats: number;
  spreadKeys: number;
  velSpread: number;      // ± velocity
  timeSpread: number;     // ± beats of timing scatter (0 = on the grid)
  /** Chord painter. 'key' = the chord the song's scale gives that root. */
  chordId: string;
  inversion: number;
  chordInKey: boolean;    // snap the root to the scale first
  strum: number;          // beats between chord notes (0 = block)
  strumDown: boolean;
  arp: 'off' | 'up' | 'down';
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  density: 3, spreadBeats: 0.5, spreadKeys: 4, velSpread: 18, timeSpread: 0,
  chordId: 'key', inversion: 0, chordInKey: true, strum: 0, strumDown: false, arp: 'off',
};

/** Chord types offered by the painter ('key' first). Ids are theory.ts CHORDS ids. */
export const PAINT_CHORDS: { id: string; label: string }[] = [
  { id: 'key', label: 'In key' }, { id: 'maj', label: 'Maj' }, { id: 'min', label: 'min' }, { id: 'dom7', label: '7' },
  { id: 'maj7', label: 'maj7' }, { id: 'min7', label: 'm7' }, { id: 'sus2', label: 'sus2' }, { id: 'sus4', label: 'sus4' },
  { id: 'dim', label: 'dim' }, { id: 'aug', label: 'aug' }, { id: 'add9', label: 'add9' }, { id: 'min9', label: 'm9' },
];

/** Small seeded PRNG (mulberry32) so tools are repeatable in tests. */
export function makeRand(seed = Date.now()): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EPS = 1e-6;
const clampKey = (k: number) => Math.max(0, Math.min(127, Math.round(k)));
const clampVel = (v: number) => Math.max(1, Math.min(127, Math.round(v)));
const pick = (notes: NoteEvent[], ids: Set<string>) => (ids.size ? notes.filter((n) => ids.has(n.id)) : notes);
const end = (n: NoteEvent) => n.startBeats + n.lengthBeats;

function make(start: number, len: number, key: number, vel: number, like?: Partial<NoteEvent>): NoteEvent {
  return { ...(like ? JSON.parse(JSON.stringify(like)) : {}), id: grooveUid(), startBeats: Math.max(0, start), lengthBeats: Math.max(0.01, len), key: clampKey(key), vel: clampVel(vel) };
}

/** The note under a point (topmost = last drawn), or null. */
export function noteAt(notes: NoteEvent[], beat: number, key: number): NoteEvent | null {
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.key === key && beat >= n.startBeats - EPS && beat < end(n) + EPS) return n;
  }
  return null;
}

/** Notes overlapping a beat × key rectangle (inclusive keys). */
export function notesIn(notes: NoteEvent[], b0: number, b1: number, k0: number, k1: number): NoteEvent[] {
  const lo = Math.min(b0, b1), hi = Math.max(b0, b1), klo = Math.min(k0, k1), khi = Math.max(k0, k1);
  return notes.filter((n) => n.key >= klo && n.key <= khi && n.startBeats < hi + EPS && end(n) > lo - EPS);
}

/** Remove notes; returns how many went. */
export function eraseNotes(notes: NoteEvent[], ids: Set<string>): number {
  let gone = 0;
  for (let i = notes.length - 1; i >= 0; i--) if (ids.has(notes[i].id)) { notes.splice(i, 1); gone++; }
  return gone;
}

// ── brush + airbrush ─────────────────────────────────────────────────────────

/**
 * Brush: one note in the grid cell under the pointer at its pitch, unless one already starts
 * there. `cellStart` is the cell's snapped start, `cell` its size. Returns the new note or null.
 */
export function brushAt(notes: NoteEvent[], cellStart: number, cell: number, key: number, vel: number): NoteEvent | null {
  if (notes.some((n) => n.key === key && Math.abs(n.startBeats - cellStart) < EPS)) return null;
  const n = make(cellStart, cell, key, vel);
  notes.push(n);
  return n;
}

export interface AirbrushOptions {
  density: number; spreadBeats: number; spreadKeys: number;
  vel: number; velSpread: number; timeSpread: number;
  len: number;
  /** Snap a beat to the grid (start of its cell); omit for free timing. */
  snap?: (beat: number) => number;
  /** Map a pitch into the scale (scale lock); identity when absent. */
  lock?: (key: number) => number;
  rand: () => number;
  lowKey?: number; highKey?: number;
}

/** Airbrush: scatter `density` notes around a point. Skips cells already holding that pitch. */
export function airbrushBurst(notes: NoteEvent[], beat: number, key: number, o: AirbrushOptions): NoteEvent[] {
  const made: NoteEvent[] = [];
  const lo = o.lowKey ?? 0, hi = o.highKey ?? 127;
  for (let i = 0; i < Math.max(1, Math.round(o.density)); i++) {
    // Triangular spread: dense in the middle, thinning out — like paint from a can.
    const tri = () => (o.rand() + o.rand()) - 1;
    let b = beat + tri() * o.spreadBeats;
    if (o.snap) b = o.snap(b);
    if (o.timeSpread > 0) b += tri() * o.timeSpread;
    b = Math.max(0, b);
    let k = Math.round(key + tri() * o.spreadKeys);
    if (o.lock) k = o.lock(k);
    k = Math.max(lo, Math.min(hi, k));
    if (notes.some((n) => n.key === k && Math.abs(n.startBeats - b) < Math.max(EPS, o.len * 0.5))) continue;
    const n = make(b, o.len, k, o.vel + tri() * o.velSpread);
    notes.push(n);
    made.push(n);
  }
  return made;
}

// ── scissors + glue ──────────────────────────────────────────────────────────

/** Split one note at a beat strictly inside it; returns the right-hand note's id (or null). */
export function splitNote(notes: NoteEvent[], id: string, beat: number, minLen = 0.01): string | null {
  const n = notes.find((x) => x.id === id);
  if (!n || beat <= n.startBeats + minLen || beat >= end(n) - minLen) return null;
  const right: NoteEvent = { ...JSON.parse(JSON.stringify(n)), id: grooveUid(), startBeats: beat, lengthBeats: end(n) - beat };
  n.lengthBeats = beat - n.startBeats;
  notes.splice(notes.indexOf(n) + 1, 0, right);
  return right.id;
}

/** Split the given notes at every grid line inside them (and inside [from, to]). Returns cut count. */
export function splitOnGrid(notes: NoteEvent[], ids: Set<string>, from: number, to: number, cell: (beat: number) => number, snap: (beat: number) => number): number {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  let cuts = 0;
  for (const n of [...pick(notes, ids)]) {
    let cur: NoteEvent | undefined = n;
    let g = snap(Math.max(lo, n.startBeats));
    if (g <= n.startBeats + EPS) g += cell(g);
    while (cur && g < Math.min(hi, end(cur)) - EPS) {
      const rid = splitNote(notes, cur.id, g);
      if (rid) { cuts++; cur = notes.find((x) => x.id === rid); }
      g += cell(g);
    }
  }
  return cuts;
}

/**
 * Glue: join same-pitch notes that touch or overlap (gap ≤ `gap` beats) into one, keeping the first
 * note's velocity and expression. Returns how many notes were absorbed.
 */
export function glueNotes(notes: NoteEvent[], ids: Set<string>, gap = 0.001): number {
  const targets = pick(notes, ids).slice().sort((a, b) => a.key - b.key || a.startBeats - b.startBeats);
  const gone = new Set<string>();
  for (let i = 0; i < targets.length; i++) {
    const a = targets[i];
    if (gone.has(a.id)) continue;
    for (let j = i + 1; j < targets.length; j++) {
      const b = targets[j];
      if (b.key !== a.key) break;
      if (gone.has(b.id)) continue;
      if (b.startBeats > end(a) + gap) break;
      a.lengthBeats = Math.max(end(a), end(b)) - a.startBeats;
      gone.add(b.id);
    }
  }
  eraseNotes(notes, gone);
  return gone.size;
}

/** The chain of same-pitch notes touching `id` (for a single glue click). */
export function touchingChain(notes: NoteEvent[], id: string, gap = 0.001): Set<string> {
  const seed = notes.find((n) => n.id === id);
  const out = new Set<string>();
  if (!seed) return out;
  const row = notes.filter((n) => n.key === seed.key).sort((a, b) => a.startBeats - b.startBeats);
  const i = row.indexOf(seed);
  out.add(seed.id);
  let reach = end(seed);
  for (let j = i + 1; j < row.length && row[j].startBeats <= reach + gap; j++) { out.add(row[j].id); reach = Math.max(reach, end(row[j])); }
  let from = seed.startBeats;
  for (let j = i - 1; j >= 0 && end(row[j]) >= from - gap; j--) { out.add(row[j].id); from = Math.min(from, row[j].startBeats); }
  return out;
}

// ── chord painter ────────────────────────────────────────────────────────────

/** The keys a chord paint on `root` writes: in key (the scale's chord on that degree) or a named type. */
export function chordPaintKeys(root: number, o: Pick<ToolOptions, 'chordId' | 'inversion' | 'chordInKey'>, songKey: SongKey | null): number[] {
  const r = o.chordInKey && songKey ? snapToScale(root, songKey.tonic, songKey.scale, 'nearest') : root;
  const shape = { inversion: o.inversion, ...(o.chordId === 'key' ? {} : { chordId: o.chordId }) };
  return chordKeysFor(r, o.chordId === 'key' ? songKey : null, shape);
}

/** Write a chord as notes: block, strummed (each note a little later) or arpeggiated across `len`. */
export function paintChord(notes: NoteEvent[], keys: number[], start: number, len: number, vel: number, o: Pick<ToolOptions, 'strum' | 'strumDown' | 'arp'>): NoteEvent[] {
  const order = [...keys].sort((a, b) => a - b);
  if (o.arp === 'down' || (o.arp === 'off' && o.strumDown)) order.reverse();
  const made: NoteEvent[] = [];
  if (o.arp !== 'off') {
    const step = len / Math.max(1, order.length);
    order.forEach((k, i) => made.push(make(start + i * step, step, k, vel)));
  } else {
    order.forEach((k, i) => {
      const s = start + i * Math.max(0, o.strum);
      made.push(make(s, Math.max(0.05, start + len - s), k, vel));
    });
  }
  notes.push(...made);
  return made;
}

// ── pitch tools ──────────────────────────────────────────────────────────────

/** Mirror pitches inside the selection's range (highest ↔ lowest). */
export function invertNotes(notes: NoteEvent[], ids: Set<string>, lock?: (k: number) => number): void {
  const t = pick(notes, ids);
  if (!t.length) return;
  const lo = Math.min(...t.map((n) => n.key)), hi = Math.max(...t.map((n) => n.key));
  for (const n of t) n.key = clampKey(lock ? lock(lo + hi - n.key) : lo + hi - n.key);
}

/** Play the selection backwards in time (within its own span). */
export function reverseNotes(notes: NoteEvent[], ids: Set<string>): void {
  const t = pick(notes, ids);
  if (!t.length) return;
  const t0 = Math.min(...t.map((n) => n.startBeats)), t1 = Math.max(...t.map(end));
  for (const n of t) n.startBeats = Math.max(0, t0 + t1 - end(n));
}

// ── velocity tools ───────────────────────────────────────────────────────────

export type VelShape = 'line' | 'ease-in' | 'ease-out' | 's-curve';
const shapeFn: Record<VelShape, (x: number) => number> = {
  line: (x) => x,
  'ease-in': (x) => x * x,
  'ease-out': (x) => 1 - (1 - x) * (1 - x),
  's-curve': (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)),
};

/** A line (or curve) drawn across the velocity lane: notes starting between a and b take its value. */
export function velocityLine(notes: NoteEvent[], ids: Set<string>, a: { beat: number; vel: number }, b: { beat: number; vel: number }, shape: VelShape = 'line'): number {
  const [p, q] = a.beat <= b.beat ? [a, b] : [b, a];
  const span = Math.max(EPS, q.beat - p.beat);
  let n = 0;
  for (const x of pick(notes, ids)) {
    if (x.startBeats < p.beat - EPS || x.startBeats > q.beat + EPS) continue;
    const t = shapeFn[shape](Math.max(0, Math.min(1, (x.startBeats - p.beat) / span)));
    x.vel = clampVel(p.vel + (q.vel - p.vel) * t);
    n++;
  }
  return n;
}

/** Ramp across the selection's own span, from one velocity to another. */
export function velocityRamp(notes: NoteEvent[], ids: Set<string>, from: number, to: number, shape: VelShape = 'line'): void {
  const t = pick(notes, ids);
  if (!t.length) return;
  const t0 = Math.min(...t.map((n) => n.startBeats)), t1 = Math.max(...t.map((n) => n.startBeats));
  velocityLine(notes, ids, { beat: t0, vel: from }, { beat: t1, vel: to }, shape);
}

export function setVelocity(notes: NoteEvent[], ids: Set<string>, vel: number): void {
  for (const n of pick(notes, ids)) n.vel = clampVel(vel);
}

/** Random velocities: each note moves up to ±amount. */
export function randomizeVelocity(notes: NoteEvent[], ids: Set<string>, amount: number, rand: () => number): void {
  for (const n of pick(notes, ids)) n.vel = clampVel(n.vel + (rand() * 2 - 1) * amount);
}

/** Humanize: small velocity and timing drift (timing in beats), never before zero. */
export function humanizeNotes(notes: NoteEvent[], ids: Set<string>, o: { vel: number; time: number }, rand: () => number): void {
  for (const n of pick(notes, ids)) {
    n.vel = clampVel(n.vel + ((rand() + rand()) - 1) * o.vel);
    n.startBeats = Math.max(0, n.startBeats + ((rand() + rand()) - 1) * o.time);
  }
}

/** Compress (factor < 1) or expand (factor > 1) velocities around their average. */
export function scaleVelocity(notes: NoteEvent[], ids: Set<string>, factor: number): void {
  const t = pick(notes, ids);
  if (!t.length) return;
  const mean = t.reduce((s, n) => s + n.vel, 0) / t.length;
  for (const n of t) n.vel = clampVel(mean + (n.vel - mean) * factor);
}

// ── MEKA lane ↔ notes ────────────────────────────────────────────────────────

/** A pad's melo lane (16th steps, semitones off the pad's pitch) as notes: key = `base` + semi. */
export function meloToNotes(lane: Record<number, MeloNote[]>, base = 60): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const [s, chord] of Object.entries(lane)) for (const m of chord ?? []) {
    out.push({ id: `${s}:${m.semi}`, startBeats: (Number(s) + (m.micro ?? 0)) / 4, lengthBeats: Math.max(1, m.len) / 4, key: base + m.semi, vel: m.v });
  }
  return out;
}

/** Notes back to a melo lane: nearest step (offset kept as micro), length in whole steps, ≥ 1. */
export function notesToMelo(notes: NoteEvent[], base = 60, steps = Infinity, semiRange = 24): Record<number, MeloNote[]> {
  const lane: Record<number, MeloNote[]> = {};
  for (const n of [...notes].sort((a, b) => a.startBeats - b.startBeats)) {
    const pos = n.startBeats * 4;
    const step = Math.round(pos);
    const semi = n.key - base;
    if (step < 0 || step >= steps || Math.abs(semi) > semiRange) continue;
    const arr = lane[step] ?? (lane[step] = []);
    if (arr.some((m) => m.semi === semi)) continue;
    const micro = Math.round((pos - step) * 100) / 100;
    arr.push({ semi, v: clampVel(n.vel), len: Math.max(1, Math.round(n.lengthBeats * 4)), ...(Math.abs(micro) > 0.01 ? { micro: Math.max(-0.5, Math.min(0.5, micro)) } : {}) });
  }
  return lane;
}
