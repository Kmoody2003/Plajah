// Live Basic Pitch windowing: keeps the newest 22.05 kHz audio, hands out frame-aligned 2 s
// windows every `hop` frames, and feeds the stable middle of each result to the sung-note
// tracker exactly once per frame. Pure (the model call lives in the worker); tested end to end
// with the real model in tests/aiAudio.test.ts.
//
// Basic Pitch is non-causal: the last few frames of a window haven't heard what comes next, so
// only frames at least `rightEdge` from the end are final. Latency ≈ rightEdge frames (116 ms at
// 10) + hop + inference time.

import { BP } from './models';
import { SungNoteTracker, type NoteEvent, type PitchPoint, type TrackerOptions } from './noteTracker';

export interface NoteStreamOptions {
  hopFrames: number;      // minimum frames between windows (17 ≈ 0.2 s)
  maxHopFrames: number;   // the hop grows on slow devices up to this (147 stable frames → no gaps)
  rightEdge: number;      // frames at the window end not yet trusted
  busyTarget: number;     // target fraction of a core for inference (hop adapts to it)
}

export const DEFAULT_NOTE_STREAM: NoteStreamOptions = { hopFrames: 17, maxHopFrames: 100, rightEdge: 10, busyTarget: 0.6 };

const FRAME_MS = (BP.HOP / 22050) * 1000;

export class NoteStream {
  opts: NoteStreamOptions;
  readonly tracker: SungNoteTracker;
  private readonly RING = BP.WINDOW + 2 * BP.HOP;
  private ring = new Float32Array(this.RING);   // newest RING samples, oldest first
  private total = 0;                            // samples received
  private lastStart = -Infinity;                // start sample of the last window handed out
  private emitted = -1;                         // last frame given to the tracker
  private hop: number;
  // Voicing gate: per-frame RMS against a running noise floor, so steady noise can't become notes.
  private rms: number[] = []; private rmsBase = 0; private acc = 0; private accN = 0; private floor = 1e-4;

  constructor(opts: Partial<NoteStreamOptions> = {}, tracker?: Partial<TrackerOptions>) {
    this.opts = { ...DEFAULT_NOTE_STREAM, ...opts };
    this.hop = this.opts.hopFrames;
    this.tracker = new SungNoteTracker(tracker);
  }

  get seconds(): number { return this.total / 22050; }
  get hopFrames(): number { return this.hop; }

  push(y: Float32Array): void {
    for (let i = 0; i < y.length; i++) {
      this.acc += y[i] * y[i];
      if (++this.accN === BP.HOP) {
        const r = Math.sqrt(this.acc / BP.HOP);
        this.rms.push(r);
        this.floor = r < this.floor ? this.floor * 0.9 + r * 0.1 : this.floor * 0.998 + r * 0.002; // falls fast, rises slowly
        this.acc = 0; this.accN = 0;
      }
    }
    const R = this.RING;
    if (y.length >= R) this.ring.set(y.subarray(y.length - R));
    else { this.ring.copyWithin(0, y.length); this.ring.set(y, R - y.length); }
    this.total += y.length;
  }

  /** Samples of audio received but not yet covered by a final frame (for the backlog meter). */
  get backlogSamples(): number { return Math.max(0, this.total - (this.emitted + 1) * BP.HOP); }

  /** The next window to run, or null if fewer than `hop` new frames have arrived. */
  takeWindow(out = new Float32Array(BP.WINDOW)): { win: Float32Array; startFrame: number } | null {
    // Frame-aligned start: frame i of the output is absolute frame startFrame + i.
    const start = Math.floor((this.total - BP.WINDOW) / BP.HOP) * BP.HOP;
    if (start - this.lastStart < this.hop * BP.HOP) return null;
    this.lastStart = start;
    out.fill(0);
    const end = start + BP.WINDOW;                 // ≤ total
    const from = Math.max(start, 0, this.total - this.RING);
    const ringStart = this.RING - (this.total - from);
    out.set(this.ring.subarray(ringStart, ringStart + (end - from)), from - start);
    return { win: out, startFrame: start / BP.HOP };
  }

  /** Feed a window's model output; returns the tracker's events for the newly final frames. */
  consume(startFrame: number, note: Float32Array, onset: Float32Array, contour: Float32Array, inferMs = 0): { events: NoteEvent[]; pitch: PitchPoint[] } {
    if (inferMs > 0) this.hop = Math.max(this.opts.hopFrames, Math.min(this.opts.maxHopFrames, Math.ceil(inferMs / this.opts.busyTarget / FRAME_MS)));
    const events: NoteEvent[] = [], pitch: PitchPoint[] = [];
    const first = Math.max(this.emitted + 1, startFrame + BP.EDGE, 0);
    const last = startFrame + BP.FRAMES - Math.max(1, this.opts.rightEdge) - 1;
    for (let f = first; f <= last; f++) {
      const i = f - startFrame;
      const e = this.rms[f - this.rmsBase] ?? 0;
      const voiced = e > Math.max(this.floor * 2.5, 0.002);
      const r = this.tracker.frame(f, note.subarray(i * 88, i * 88 + 88), onset.subarray(i * 88, i * 88 + 88), contour.subarray(i * 264, i * 264 + 264), voiced);
      events.push(...r.events);
      if (r.pitch) pitch.push(r.pitch);
      this.emitted = f;
    }
    if (this.emitted - this.rmsBase > 600) { const d = this.emitted - this.rmsBase - 300; this.rms.splice(0, d); this.rmsBase += d; }
    return { events, pitch };
  }

  flush(): NoteEvent[] { return this.tracker.flush(this.seconds); }
}
