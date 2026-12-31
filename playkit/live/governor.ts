// Game first: watches the game's own frames while a stream runs and takes frames away from the STREAM when the game suffers.
// Order of importance: input, the game's frames, then the stream.

/** Stream frames a second at each step down. The picture size never changes mid-stream: viewers' players would have to restart. */
export const STREAM_STEPS = [30, 24, 15, 10] as const;

export class StreamGovernor {
  step = 0;
  private times: number[] = []; private base = 0; private since = 0; private bad = 0; private good = 0; private calm = 8;
  /** `baselineMs`: how long this game's frames took before the stream began (StreamGovernor.typical). */
  constructor(baselineMs: number, private topFps = 30) { this.base = baselineMs; }
  get fps(): number { return Math.min(this.topFps, STREAM_STEPS[this.step]); }
  static typical(ms: number[]): number { const s = [...ms].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 16.7; }

  /** Call once a game frame with its length. True when the stream's frame rate changed. */
  frame(ms: number): boolean {
    if (ms > 1000) return false;                                 // a hidden tab or a loading screen says nothing about the stream
    this.times.push(ms); this.since += ms;
    if (this.since < 1000) return false;
    const mid = StreamGovernor.typical(this.times), s = [...this.times].sort((a, b) => a - b), tail = s[Math.floor(s.length * 0.95)];
    this.times = []; this.since = 0;
    const hurt = mid > this.base * 1.12 + 0.4 || tail > Math.max(this.base * 2.2, this.base + 12);
    if (hurt) { this.bad++; this.good = 0; } else { this.good++; this.bad = 0; }
    if (this.bad >= 2 && this.step < STREAM_STEPS.length - 1) { this.step++; this.bad = 0; this.calm = Math.min(60, this.calm * 1.6); return true; }
    // Still slow at the lowest step: the game itself got heavier (a new place), so that becomes the measure.
    if (this.bad >= 6) { this.base = mid; this.bad = 0; }
    if (this.good >= this.calm && this.step > 0) { this.step--; this.good = 0; return true; }
    return false;
  }
}
