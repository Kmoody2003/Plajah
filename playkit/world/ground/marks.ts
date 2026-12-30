// playkit/world/ground/marks.ts
//
// Marks with real depth: what feet, hooves and tyres leave in soft ground.
//
// A mark is kept as a STROKE (where, how wide, how deep: a few numbers), never as a picture. The card draws strokes into 4 m squares near the player;
// a square that is dropped to make room is drawn again from its strokes when the player comes back. The game asks the same strokes for its answer
// (`at`), so it never waits for the card, and two players who hold the same strokes stand on the same ground.
//
// Everything fades at one rate (fresh snow, slumping mud). The deepest stroke wins at a point, and fading scales all of them alike, so fading a
// drawn square is one multiplication and gives exactly what drawing its faded strokes would.

export const SQUARE = 4;                       // metres
export const BORDER = 2;                       // texels round a square, so filtering never reads its neighbour
export const SLOTS_SIDE = 15, SLOTS = SLOTS_SIDE * SLOTS_SIDE;
export const RING = 256;                       // squares round the index: 1 km before it wraps
const KEEP = 400;                              // strokes a square remembers; the oldest go first
const GONE = 0.004;                            // metres: a mark this shallow is forgotten
export const REACH_WALLS = 3.2;                // a stroke reaches this many wall widths past its edge

export const enum MarkKind { Foot = 0, Tyre = 1, Round = 2 }

export interface Stroke {
  /** heel to toe, or a tyre's last place to this one, metres */
  ax: number; az: number; bx: number; bz: number;
  half: number; depth: number; rim: number; wall: number;
  kind: MarkKind;
  /** metres driven at `a` (keeps a tread in step from stroke to stroke), or -1 / 1 for a left / right foot */
  phase: number;
  /** seconds; when it was made */
  born: number;
}
interface Square { cx: number; cz: number; slot: number; strokes: Stroke[]; pending: Stroke[]; at: number }
/** one square to draw: multiply what is there by `keep` (0 clears it), then add the strokes, their depth scaled by `scale` */
export interface MarkJob { slot: number; cx: number; cz: number; keep: number; strokes: { s: Stroke; scale: number }[] }

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** metres outside (+) or inside (-) a stroke's outline. shaders.ts has the same sums */
export function outline(s: Stroke, x: number, z: number): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz, t = l2 > 1e-8 ? Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
  const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
  return d - (s.kind === MarkKind.Foot ? s.half * (0.8 + 0.22 * smooth(0.45, 0.8, t) - 0.2 * smooth(0.1, 0.4, t) * (1 - smooth(0.45, 0.75, t))) : s.half);
}
/** depth pressed and rim raised by one stroke at a point, without its tread and crumbs (at most a centimetre) */
export function pressAt(s: Stroke, x: number, z: number): [press: number, rim: number] {
  const d = outline(s, x, z); if (d > s.wall * REACH_WALLS) return [0, 0];
  const e = (d - s.wall * 1.15) / (s.wall * 0.85);
  return [s.depth * (1 - smooth(-0.5 * s.wall, 0.5 * s.wall, d)), s.rim * Math.exp(-e * e)];
}
/** the change in height that pressed depth and raised rim make together */
export const shapeOf = (press: number, rim: number): number => rim * (1 - Math.min(1, press / 0.02)) - press;

export class GroundMarks {
  private squares = new Map<number, Square>();
  private held: (Square | null)[] = Array.from({ length: SLOTS }, () => null);
  private free = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i);
  private changed: { ix: number; iz: number; slot: number; tag: number }[] = [];
  private turn = 0; private looked = -9;
  readonly stats = { strokes: 0, squares: 0, drawn: 0, redrawn: 0 };

  /** `life`: seconds for a mark to lose 63% of its depth; Infinity: marks stay */
  constructor(public life = Infinity) {}
  /** squares kept at most; beyond it the longest-standing one out of sight is forgotten */
  limit = 12000;
  /** is any mark within about `r` metres? */
  near(x: number, z: number, r: number): boolean { const n = Math.ceil(r / SQUARE), c = Math.floor(x / SQUARE), d = Math.floor(z / SQUARE); if (!this.squares.size) return false; for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (this.squares.has(this.key(c + i, d + j))) return true; return false; }

  private key(cx: number, cz: number): number { return (cx + 32768) * 65536 + cz + 32768; }
  private fade(since: number, now: number): number { return this.life === Infinity ? 1 : Math.exp(-(now - since) / this.life); }

  stroke(s: Stroke): void {
    const r = s.half * 1.05 + s.wall * REACH_WALLS + 0.07;                                    // and the widest border, a phone's two 6 cm texels
    const x0 = Math.floor((Math.min(s.ax, s.bx) - r) / SQUARE), x1 = Math.floor((Math.max(s.ax, s.bx) + r) / SQUARE), z0 = Math.floor((Math.min(s.az, s.bz) - r) / SQUARE), z1 = Math.floor((Math.max(s.az, s.bz) + r) / SQUARE);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const k = this.key(cx, cz); let q = this.squares.get(k); if (!q) { this.squares.set(k, q = { cx, cz, slot: -1, strokes: [], pending: [], at: s.born }); if (this.squares.size > this.limit) for (const [o, h] of this.squares) if (h.slot < 0 && h !== q) { this.squares.delete(o); break; } }
      q.strokes.push(s); if (q.strokes.length > KEEP) q.strokes.shift(); q.pending.push(s); if (q.pending.length > KEEP) q.pending.shift();
    }
    this.stats.strokes++;
  }

  /** where a square sits on the sheet, or -1 */
  slotOf(cx: number, cz: number): number { return this.squares.get(this.key(cx, cz))?.slot ?? -1; }

  /** what a foot or wheel finds: metres pressed, metres raised, and the two together */
  at(x: number, z: number, now: number): { press: number; rim: number; height: number } {
    const q = this.squares.get(this.key(Math.floor(x / SQUARE), Math.floor(z / SQUARE))); let press = 0, rim = 0;
    if (q) for (const s of q.strokes) { const [p, r] = pressAt(s, x, z), f = p > press || r > rim ? this.fade(s.born, now) : 0; press = Math.max(press, p * f); rim = Math.max(rim, r * f); }
    return { press, rim, height: shapeOf(press, rim) };
  }

  /**
   * What the card should draw this frame: at most `budget` squares, the nearest first. Squares with marks within `reach` metres of (x, z) get a slot;
   * when all are taken, the farthest gives way. `now` is the clock marks fade by (a game may run it faster while it snows), `real` is seconds.
   */
  jobs(x: number, z: number, now: number, budget = 32, reach = 96, most = 4096, real = now): MarkJob[] {
    const far = (q: Square): number => Math.max(Math.abs((q.cx + 0.5) * SQUARE - x), Math.abs((q.cz + 0.5) * SQUARE - z)), want: Square[] = [];
    if (Math.abs(real - this.looked) > 0.25) {                                                  // who should have a slot and hasn't
      this.looked = real; const c = Math.floor(x / SQUARE), d = Math.floor(z / SQUARE), n = Math.ceil(reach / SQUARE);
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const q = this.squares.get(this.key(c + i, d + j)); if (q && q.slot < 0) want.push(q); }
    }
    for (const q of this.held) if (q?.pending.length) want.push(q);
    want.sort((a, b) => far(a) - far(b));
    const out: MarkJob[] = []; let strokes = 0;
    for (const q of want) {
      const fresh = q.slot < 0; if (out.length >= budget || strokes + (fresh ? q.strokes : q.pending).length > most) { this.looked = -9; break; }   // the rest next frame
      if (fresh) {
        q.strokes = q.strokes.filter((s) => s.depth * this.fade(s.born, now) > GONE); if (!q.strokes.length) { this.squares.delete(this.key(q.cx, q.cz)); continue; }
        let slot = this.free.pop();
        if (slot === undefined) { let worst: Square | null = null; for (const h of this.held) if (h && (!worst || far(h) > far(worst))) worst = h; if (!worst || far(worst) < far(q) + SQUARE) break; slot = worst.slot; this.drop(worst); this.free.pop(); }
        q.slot = slot; this.held[slot] = q; this.say(q, slot); this.stats.redrawn++;
      }
      out.push({ slot: q.slot, cx: q.cx, cz: q.cz, keep: fresh ? 0 : this.fade(q.at, now), strokes: (fresh ? q.strokes : q.pending).map((s) => ({ s, scale: this.fade(s.born, now) })) });
      strokes += out[out.length - 1].strokes.length; q.pending = []; q.at = now;
    }
    if (this.life !== Infinity) for (let i = 0, n = 0; i < SLOTS && n < 6 && out.length < budget; i++) {   // the rest fade a few at a time, each once it has lost a hundredth or so
      const q = this.held[this.turn = (this.turn + 1) % SLOTS]; if (!q || this.fade(q.at, now) > 0.985) continue; n++;
      q.strokes = q.strokes.filter((s) => s.depth * this.fade(s.born, now) > GONE);
      if (!q.strokes.length) { this.drop(q); this.squares.delete(this.key(q.cx, q.cz)); continue; }
      out.push({ slot: q.slot, cx: q.cx, cz: q.cz, keep: this.fade(q.at, now), strokes: [] }); q.at = now;
    }
    this.stats.squares = SLOTS - this.free.length; this.stats.drawn += out.length;
    return out;
  }

  private drop(q: Square): void { this.say(q, -1); this.held[q.slot] = null; this.free.push(q.slot); q.slot = -1; q.pending = []; }
  private say(q: Square, slot: number): void { this.changed.push({ ix: q.cx & (RING - 1), iz: q.cz & (RING - 1), slot, tag: ((q.cx >> 8) & 15) | (((q.cz >> 8) & 15) << 4) }); }
  /** entries of the index that changed since the last call: slot + 1 (0: nothing here) and which lap of the ring it belongs to */
  takeChanges(): { ix: number; iz: number; slot: number; tag: number }[] { const c = this.changed; this.changed = []; return c; }
}
