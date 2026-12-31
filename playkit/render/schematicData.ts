// playkit/render/schematicData.ts
// The drawing behind an object that appears as a glowing schematic (schematic.ts): its lines in the order a pen draws them, and a light shell of its shape.
// Made once from the real model (schematicBake.ts) and kept as one small file, so it can be on screen long before the model is. Pure: no three.js.
export interface SchematicData {
  /** pairs of points, metres: ax ay az bx by bz */
  lines: Float32Array;
  /** when the pen is at each end of each line, 0..1 over the whole drawing */
  when: Float32Array;
  /** the shell */
  points: Float32Array; index: Uint16Array;
}
const MAGIC = 0x31484353, SCALE = 4000;   // "SCH1"; a quarter of a millimetre, up to 8 m from the middle

export function packSchematic(d: SchematicData): ArrayBuffer {
  const nl = d.lines.length / 6, np = d.points.length / 3, ni = d.index.length, out = new ArrayBuffer(16 + nl * 16 + np * 6 + ni * 2), h = new Uint32Array(out, 0, 4);
  h.set([MAGIC, nl, np, ni]); let o = 16;
  const q = (v: number): number => Math.max(-32767, Math.min(32767, Math.round(v * SCALE)));
  new Int16Array(out, o, nl * 6).set(Array.from(d.lines, q)); o += nl * 12;
  new Uint16Array(out, o, nl * 2).set(Array.from(d.when, (v) => Math.round(Math.max(0, Math.min(1, v)) * 65535))); o += nl * 4;
  new Int16Array(out, o, np * 3).set(Array.from(d.points, q)); o += np * 6;
  new Uint16Array(out, o, ni).set(d.index);
  return out;
}
export function unpackSchematic(b: ArrayBuffer): SchematicData | null {
  if (b.byteLength < 16) return null;
  const [magic, nl, np, ni] = new Uint32Array(b, 0, 4); if (magic !== MAGIC || b.byteLength !== 16 + nl * 16 + np * 6 + ni * 2) return null;
  let o = 16; const lines = Float32Array.from(new Int16Array(b, o, nl * 6), (v) => v / SCALE); o += nl * 12;
  const when = Float32Array.from(new Uint16Array(b, o, nl * 2), (v) => v / 65535); o += nl * 4;
  const points = Float32Array.from(new Int16Array(b, o, np * 3), (v) => v / SCALE); o += np * 6;
  return { lines, when, points, index: new Uint16Array(b.slice(o)) };
}

/** where an object's drawing stands. `draw` 0..1: the pen; `sweep` 0..1: the line of light that leaves the finished object behind it */
export interface SchematicState { phase: 'waiting' | 'drawing' | 'held' | 'revealing' | 'done'; draw: number; sweep: number }
export interface SchematicTiming { drawSec: number; revealSec: number; /** the finished drawing stays up at least this long */ holdSec: number }
export const SCHEMATIC_TIMING: SchematicTiming = { drawSec: 0.65, holdSec: 0.12, revealSec: 0.78 };
/** The order of things: drawn when asked, held until the real object is in AND its moment has come, then revealed. A slow load only ever makes the hold longer. */
export class SchematicClock {
  readonly s: SchematicState = { phase: 'waiting', draw: 0, sweep: 0 };
  private held = 0;
  constructor(private readonly t: SchematicTiming = SCHEMATIC_TIMING) {}
  begin(): void { if (this.s.phase === 'waiting') this.s.phase = 'drawing'; }
  step(dt: number, ready: boolean, cue: boolean): SchematicState {
    const s = this.s, d = Math.min(0.1, Math.max(0, dt));
    if (s.phase === 'drawing') { s.draw = Math.min(1, s.draw + d / this.t.drawSec); if (s.draw >= 1) s.phase = 'held'; }
    else if (s.phase === 'held') { this.held += d; if (ready && cue && this.held >= this.t.holdSec) s.phase = 'revealing'; }
    else if (s.phase === 'revealing') { s.sweep = Math.min(1, s.sweep + d / this.t.revealSec); if (s.sweep >= 1) s.phase = 'done'; }
    return s;
  }
}
