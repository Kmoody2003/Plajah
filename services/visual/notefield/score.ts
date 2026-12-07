// NoteField — Plajah's note-seeded procedural visuals.
//
// Most visualizers listen to loudness (an FFT). NoteField reads the music as written: every note,
// drum hit, chord and section of the score. So the picture is the song drawn, not a reaction to
// its volume. The same score at the same beat draws the same frame on every screen.
//
// This file is the score format and the per-frame packing. It knows nothing about Pulse; adapters
// (fromPulse.ts, later Chora/Melos and MIDI) turn a song into a NoteFieldScore. The renderer is
// renderer.ts (WebGL1, so it runs on TVs). Stage, Tela, Pixels and Fabula use the same pieces.

export type NoteFieldLayer = 'bass' | 'chord' | 'lead' | 'pad' | 'voice';
export type NoteFieldHitKind = 'kick' | 'snare' | 'hat' | 'perc' | 'crash';
export type NoteFieldSectionKind = 'intro' | 'groove' | 'build' | 'drop' | 'breakdown' | 'unique' | 'outro';

export interface NoteFieldNote { beat: number; len: number; midi: number; vel: number; layer: NoteFieldLayer }
export interface NoteFieldHit { beat: number; kind: NoteFieldHitKind; vel: number }
export interface NoteFieldSection { startBeat: number; endBeat: number; kind: NoteFieldSectionKind; energyStart: number; energyEnd: number }

export interface NoteFieldScore {
  /** Sorted by beat. */
  notes: NoteFieldNote[];
  /** Sorted by beat. */
  hits: NoteFieldHit[];
  sections: NoteFieldSection[];
  keyPc: number;
  bpm: number;
  /** Stable seed for this song (layout variety). */
  seed: number;
}

/** How much work a frame does. Low runs on TVs and phones. */
export type NoteFieldPreset = 'low' | 'medium' | 'high';
export const PRESET_EVENTS: Record<NoteFieldPreset, number> = { low: 16, medium: 32, high: 48 };
/** The shader's array size (the high preset). */
export const MAX_EVENTS = 48;

const LAYER_ID: Record<NoteFieldLayer, number> = { bass: 0, chord: 1, pad: 2, lead: 3, voice: 4 };

/** Position on the circle of fifths (0..11) for a pitch class, with the key's tonic at 0, so
 *  consonant notes sit close together and every chord draws a compact shape. */
export function fifthsPos(pc: number, keyPc: number): number {
  return ((((pc - keyPc) % 12) + 12) % 12 * 7) % 12;
}

export interface NoteFieldFrame {
  /** MAX_EVENTS × vec4: (angle 0..1 on the fifths circle, radius 0..1 from octave, glow 0..1, layer + age/10). */
  events: Float32Array;
  count: number;
  /** The chord sounding now as fifths-circle positions (sorted), for the polygon. */
  chord: Float32Array;
  chordCount: number;
  /** Drum impulses, 0..1, decaying. */
  kick: number;
  snare: number;
  hat: number;
  crash: number;
  /** Section shape: 0 intro … 6 outro, energy 0..1, progress through the section 0..1. */
  sectionKind: number;
  energy: number;
  progress: number;
}

const SECTION_ID: Record<NoteFieldSectionKind, number> = { intro: 0, groove: 1, build: 2, drop: 3, breakdown: 4, unique: 5, outro: 6 };

function lowerBound<T extends { beat: number }>(arr: T[], beat: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].beat < beat) lo = m + 1; else hi = m; }
  return lo;
}

/** The longest note in the score, so the window search can start early enough. */
const maxLenCache = new WeakMap<NoteFieldScore, number>();
function maxLen(score: NoteFieldScore): number {
  let m = maxLenCache.get(score);
  if (m === undefined) { m = 1; for (const n of score.notes) if (n.len > m) m = n.len; m = Math.min(m, 32); maxLenCache.set(score, m); }
  return m;
}

/** Decay of a drum impulse `dt` beats after the hit. */
const impulse = (dt: number, k: number) => (dt < 0 ? 0 : Math.exp(-dt * k));

/**
 * Pack what is sounding at `beat` (plus a short tail of what just ended, so notes glow out rather
 * than vanish) into a frame for the renderer. Pure and cheap: two binary searches and a short scan.
 */
export function packFrame(score: NoteFieldScore, beat: number, preset: NoteFieldPreset = 'medium', out?: NoteFieldFrame): NoteFieldFrame {
  const f: NoteFieldFrame = out ?? {
    events: new Float32Array(MAX_EVENTS * 4), count: 0, chord: new Float32Array(12), chordCount: 0,
    kick: 0, snare: 0, hat: 0, crash: 0, sectionKind: 1, energy: 0.5, progress: 0,
  };
  const cap = PRESET_EVENTS[preset];
  const TAIL = 1.5;
  const start = lowerBound(score.notes, beat - maxLen(score) - TAIL);
  const end = lowerBound(score.notes, beat + 0.001);
  // Newest first, so a full frame keeps the notes that matter now.
  let count = 0;
  const chordPcs = new Set<number>();
  for (let i = end - 1; i >= start && count < cap; i--) {
    const n = score.notes[i];
    const age = beat - n.beat;
    const after = age - n.len;
    // The chord shape holds for at least two beats after each chord note, so stabs don't flicker it.
    if ((n.layer === 'chord' || n.layer === 'pad' || n.layer === 'bass') && age <= Math.max(n.len, 2)) {
      chordPcs.add(fifthsPos(((n.midi % 12) + 12) % 12, score.keyPc));
    }
    if (after > TAIL) continue;
    // Attack (no harder than a 1/16 ramp, so it never strobes), hold, then the glow-out tail.
    const attack = Math.min(1, age / 0.25);
    const glow = n.vel * attack * (after <= 0 ? 1 : Math.max(0, 1 - after / TAIL) ** 2);
    if (glow < 0.02) continue;
    const pc = ((n.midi % 12) + 12) % 12;
    const o = count * 4;
    f.events[o] = fifthsPos(pc, score.keyPc) / 12;
    f.events[o + 1] = Math.max(0, Math.min(1, (n.midi - 24) / 72));
    f.events[o + 2] = glow;
    f.events[o + 3] = LAYER_ID[n.layer] + Math.min(0.99, Math.max(0, age) / 10);
    count++;
  }
  for (let i = count * 4; i < cap * 4; i++) f.events[i] = 0;
  f.count = count;
  const chord = [...chordPcs].sort((a, b) => a - b);
  f.chord.fill(0);
  chord.forEach((p, i) => { f.chord[i] = p / 12; });
  f.chordCount = chord.length;

  // Drums: the latest hit of each kind in the last two beats.
  f.kick = 0; f.snare = 0; f.hat = 0; f.crash = 0;
  const h0 = lowerBound(score.hits, beat - 2), h1 = lowerBound(score.hits, beat + 0.001);
  for (let i = h0; i < h1; i++) {
    const h = score.hits[i];
    const dt = beat - h.beat;
    if (h.kind === 'kick') f.kick = Math.max(f.kick, h.vel * impulse(dt, 7));
    else if (h.kind === 'snare') f.snare = Math.max(f.snare, h.vel * impulse(dt, 5));
    else if (h.kind === 'hat') f.hat = Math.max(f.hat, h.vel * impulse(dt, 14));
    else if (h.kind === 'crash') f.crash = Math.max(f.crash, h.vel * impulse(dt, 1.2));
    else f.hat = Math.max(f.hat, h.vel * 0.6 * impulse(dt, 10));
  }

  let sec = score.sections[0];
  for (const s of score.sections) if (s.startBeat <= beat) sec = s; else break;
  if (sec) {
    const p = Math.max(0, Math.min(1, (beat - sec.startBeat) / Math.max(1, sec.endBeat - sec.startBeat)));
    f.sectionKind = SECTION_ID[sec.kind];
    f.energy = sec.energyStart + (sec.energyEnd - sec.energyStart) * p;
    f.progress = p;
  }
  return f;
}
