// Sung-note tracker: turns Basic Pitch posteriorgrams (note / onset / contour per frame) into a
// monophonic stream of notes — a voice sings one note at a time, so instead of Basic Pitch's
// polyphonic note-event decoding we follow the strongest pitch with hysteresis, split notes on
// onsets and pitch moves, and drop blips. Pure: no ORT, no DOM; unit-tested in
// tests/aiAudio.test.ts.

import { BP } from './models';

export interface SungNote {
  id: number;
  midi: number;
  start: number;          // seconds since capture start
  end: number;            // seconds; == start while the note is still sounding
  velocity: number;       // 1..127
  cents: number;          // mean deviation from equal temperament, from the contour head
}

export interface PitchPoint { t: number; midi: number; conf: number } // fine pitch (fractional MIDI)

export type NoteEvent =
  | { type: 'on'; note: SungNote }
  | { type: 'off'; note: SungNote };

export interface TrackerOptions {
  frameThreshold: number;   // note posterior to count as "sounding"     (Basic Pitch default 0.3)
  onsetThreshold: number;   // onset posterior that starts a new note      (default 0.5)
  minFrames: number;        // shortest note kept, in frames (86 fps)
  releaseFrames: number;    // silent frames before a note ends
  switchFrames: number;     // frames a new pitch must win before the note changes
  minMidi: number;          // sung range: ignore pitches outside it (noise lands up high)
  maxMidi: number;
}

export const DEFAULT_TRACKER: TrackerOptions = {
  frameThreshold: 0.3,
  onsetThreshold: 0.5,
  minFrames: 6,
  releaseFrames: 4,
  switchFrames: 3,
  minMidi: 33,   // A1
  maxMidi: 91,   // G6
};

const FPS = 22050 / BP.HOP;
export const frameTime = (f: number) => f / FPS;

/** Argmax of a contour row → fractional MIDI (3 bins per semitone, bin 1 = A0 centre). */
function contourPitch(contour: Float32Array): { midi: number; conf: number } {
  let best = 0, bi = 0;
  for (let i = 0; i < contour.length; i++) if (contour[i] > best) { best = contour[i]; bi = i; }
  // Parabolic refinement around the peak.
  let off = 0;
  if (bi > 0 && bi < contour.length - 1) {
    const a = contour[bi - 1], b = contour[bi], c = contour[bi + 1];
    const den = a - 2 * b + c;
    if (den < 0) off = 0.5 * (a - c) / den;
  }
  return { midi: BP.MIDI0 + (bi + off - 1) / 3, conf: best };
}

export class SungNoteTracker {
  private opts: TrackerOptions;
  private cur: (SungNote & { frames: number; probSum: number; centsSum: number; centsN: number; emitted: boolean }) | null = null;
  private silent = 0;
  private cand = -1; private candFrames = 0;
  private prevOnset = new Float32Array(88);
  private nextId = 1;
  readonly notes: SungNote[] = [];

  constructor(opts: Partial<TrackerOptions> = {}) { this.opts = { ...DEFAULT_TRACKER, ...opts }; }
  setOptions(o: Partial<TrackerOptions>): void { this.opts = { ...this.opts, ...o }; }

  /** Feed one frame. Returns note events plus the fine pitch for the pitch trace. */
  frame(f: number, note: Float32Array, onset: Float32Array, contour: Float32Array, voiced = true): { events: NoteEvent[]; pitch: PitchPoint | null } {
    const o = this.opts;
    const t = frameTime(f);
    const ev: NoteEvent[] = [];
    let best = 0, bi = -1;
    const i0 = Math.max(0, o.minMidi - BP.MIDI0), i1 = Math.min(87, o.maxMidi - BP.MIDI0);
    for (let i = i0; i <= i1; i++) if (note[i] > best) { best = note[i]; bi = i; }
    const sounding = voiced && best >= o.frameThreshold;
    const cp = contourPitch(contour);
    const pitch: PitchPoint | null = sounding ? { t, midi: cp.midi, conf: cp.conf } : null;
    const midi = BP.MIDI0 + bi;

    // Onset at the winning pitch: rising edge above threshold.
    const onsetHit = sounding && onset[bi] >= o.onsetThreshold && onset[bi] >= this.prevOnset[bi];
    this.prevOnset.set(onset);

    const cur = this.cur;
    if (!sounding) {
      if (cur) {
        this.silent++;
        if (this.silent >= o.releaseFrames) this.finish(frameTime(f - this.silent + 1), ev);
      }
      this.cand = -1; this.candFrames = 0;
      return { events: ev, pitch };
    }
    this.silent = 0;

    if (!cur) { this.begin(midi, t, best, cp, ev); return { events: ev, pitch }; }

    if (midi === cur.midi) {
      this.cand = -1; this.candFrames = 0;
      // A fresh onset on the same pitch (re-articulated syllable) restarts the note once it's long enough.
      if (onsetHit && cur.frames >= o.minFrames && onset[bi] > 0.7) {
        this.finish(t, ev);
        this.begin(midi, t, best, cp, ev);
        return { events: ev, pitch };
      }
      this.extend(best, cp, ev);
      return { events: ev, pitch };
    }

    // A different pitch is winning: switch at once on a strong onset, otherwise after it holds.
    if (midi === this.cand) this.candFrames++; else { this.cand = midi; this.candFrames = 1; }
    if ((onsetHit && cur.frames >= o.minFrames) || this.candFrames >= o.switchFrames) {
      const at = onsetHit ? t : frameTime(f - this.candFrames + 1);
      this.finish(at, ev);
      this.begin(midi, at, best, cp, ev);
      this.cand = -1; this.candFrames = 0;
    } else {
      this.extend(best, cp, ev);
    }
    return { events: ev, pitch };
  }

  /** End any sounding note (capture stopped). */
  flush(t: number): NoteEvent[] { const ev: NoteEvent[] = []; if (this.cur) this.finish(t, ev); return ev; }

  private begin(midi: number, t: number, prob: number, cp: { midi: number }, _ev: NoteEvent[]): void {
    this.cur = { id: this.nextId++, midi, start: t, end: t, velocity: 0, cents: 0, frames: 1, probSum: prob, centsSum: 0, centsN: 0, emitted: false };
    this.addCents(cp.midi);
  }

  private extend(prob: number, cp: { midi: number }, ev: NoteEvent[]): void {
    const c = this.cur!;
    c.frames++; c.probSum += prob;
    this.addCents(cp.midi);
    // Announce the note once it has lived long enough to not be a blip.
    if (!c.emitted && c.frames >= this.opts.minFrames) {
      c.emitted = true;
      this.fill(c);
      ev.push({ type: 'on', note: this.snapshot(c) });
    }
  }

  private addCents(fine: number): void {
    const c = this.cur!;
    const d = (fine - c.midi) * 100;
    if (Math.abs(d) < 60) { c.centsSum += d; c.centsN++; }
  }

  private fill(c: NonNullable<SungNoteTracker['cur']>): void {
    c.velocity = Math.max(1, Math.min(127, Math.round(30 + 97 * Math.min(1, c.probSum / c.frames))));
    c.cents = c.centsN ? Math.round(c.centsSum / c.centsN) : 0;
  }

  private snapshot(c: NonNullable<SungNoteTracker['cur']>): SungNote {
    return { id: c.id, midi: c.midi, start: c.start, end: c.end, velocity: c.velocity, cents: c.cents };
  }

  private finish(t: number, ev: NoteEvent[]): void {
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    if (c.frames < this.opts.minFrames) return; // blip: never announced, dropped
    c.end = Math.max(t, c.start + 1 / FPS);
    this.fill(c);
    const n = this.snapshot(c);
    this.notes.push(n);
    if (!c.emitted) ev.push({ type: 'on', note: n });
    ev.push({ type: 'off', note: n });
  }
}
