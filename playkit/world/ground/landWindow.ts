// playkit/world/ground/landWindow.ts
//
// What lies under the soft ground round the player: a 64 m square of the game's own terrain, a value every 25 cm. It scrolls: as the player walks only the
// new strips are asked for, and a jump across the map is filled in over some frames (`ready` falls to 0 and climbs back). The game answers one question
// (`GroundUnder`), so any terrain will do: a mesh, a formula, a compiled level.
import { half } from './bake';

export const WINDOW = 256, STEP = 0.25, LATTICE = 256;                                          // texels a side, metres a texel
/** fills out: [height (m), slope x, slope z, bare earth 0..1, open to the sky 0..1 (snow can lie), dip (m, 0 or less: ruts and hollows), one the game
 *  reads back in its earth colour, 0..1, e.g. how stony, and which of the layer's grounds lies here, 0, 1, ...] */
export type GroundUnder = (x: number, z: number, out: Float32Array) => void;

const wrap = (v: number): number => ((v % WINDOW) + WINDOW) % WINDOW;
export class LandWindow {
  /** height in two halves (whole metres and the rest, so 16 bits keep millimetres up to 2 km), dip, which ground + the game's own; and slope x, slope z, earth, open */
  readonly shape: GPUTexture; readonly cover: GPUTexture;
  /** 0..1: how far the ground may show */
  ready = 0;
  private cx = NaN; private cz = NaN; private row = WINDOW; private out = new Float32Array(8); private lies = new Uint8Array(WINDOW * WINDOW);
  /** texels of the window where each ground lies (one that no longer does falls out as the window moves), and where snow could */
  readonly count = new Int32Array(9).fill(WINDOW * WINDOW, 0, 1);
  /** how often the game was asked */
  asked = 0;

  /** `every`: ask the game at every n-th place only and draw straight lines between: for one that
   *  crosses the land fast. The slopes are then worked out from the heights, and `under` can leave them out */
  constructor(readonly device: GPUDevice, private under: GroundUnder, private every = 1) {
    const make = (label: string): GPUTexture => device.createTexture({ label, size: [WINDOW, WINDOW], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.shape = make('ground-land-shape'); this.cover = make('ground-land-cover');
  }

  private known = new Float32Array(0); private tags = new Int32Array(0);
  /** the game's answers on a lattice `every` texels wide, 8 numbers a place, each place asked once while it is near */
  private place(gx: number, gz: number): number {
    const at = (gz & (LATTICE - 1)) * LATTICE + (gx & (LATTICE - 1)), t = at * 2, k = at * 8, o = this.out; if (this.tags[t] === gx && this.tags[t + 1] === gz) return k;
    this.tags[t] = gx; this.tags[t + 1] = gz; o.fill(0); this.under((gx * this.every + 0.5) * STEP, (gz * this.every + 0.5) * STEP, o); this.known.set(o, k); this.asked++; return k;
  }
  /** as above with the slopes worked out from the neighbours, w by h places from (gx, gz) */
  private ask(gx: number, gz: number, w: number, h: number): Float32Array {
    if (!this.known.length) { this.known = new Float32Array(LATTICE * LATTICE * 8); this.tags = new Int32Array(LATTICE * LATTICE * 2).fill(0x7fffffff); }
    const g = new Float32Array(w * h * 8), n = this.known, d = 2 * this.every * STEP;
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 8) {
      const p = this.place(gx + i, gz + j); for (let c = 0; c < 8; c++) g[k + c] = n[p + c];
      if (g[k + 3] > 0.01 || g[k + 4] > 0.01) { g[k + 1] = (n[this.place(gx + i + 1, gz + j)] - n[this.place(gx + i - 1, gz + j)]) / d; g[k + 2] = (n[this.place(gx + i, gz + j + 1)] - n[this.place(gx + i, gz + j - 1)]) / d; }
    }
    return g;
  }
  /** the land has changed (a road was built): ask again */
  forget(): void { this.tags.fill(0x7fffffff); this.cx = NaN; }
  /** texels [x0, x0+w) by [z0, z0+h) on the map (a texel's centre stands at (i + 0.5) * STEP), written where they wrap to */
  private fill(x0: number, z0: number, w: number, h: number): void {
    if (w <= 0 || h <= 0) return; const a = new Uint16Array(w * h * 4), b = new Uint16Array(w * h * 4), o = this.out;
    const E = this.every, ga = Math.floor(x0 / E), gb = Math.floor(z0 / E), gw = E > 1 ? Math.floor((x0 + w - 1) / E) + 2 - ga : 0, g = E > 1 ? this.ask(ga, gb, gw, Math.floor((z0 + h - 1) / E) + 2 - gb) : null;
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) {
      if (g) { const gx = (x0 + i) / E - ga, gz = (z0 + j) / E - gb, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, p = (iz * gw + ix) * 8, q = p + gw * 8;
        for (let c = 0; c < 7; c++) o[c] = (g[p + c] * (1 - fx) + g[p + 8 + c] * fx) * (1 - fz) + (g[q + c] * (1 - fx) + g[q + 8 + c] * fx) * fz;
        let n = p + (fx > 0.5 ? 8 : 0) + (fz > 0.5 ? gw * 8 : 0); if (g[n + 3] < 0.01) for (const m of [p, p + 8, q, q + 8]) if (g[m + 3] > g[n + 3]) n = m; o[7] = g[n + 7]; }   // the nearest place that has any
      else { o.fill(0); this.under((x0 + i + 0.5) * STEP, (z0 + j + 0.5) * STEP, o); }
      const coarse = Math.floor(o[0]), at = wrap(z0 + j) * WINDOW + wrap(x0 + i), was = this.lies[at], now = (o[3] > 0.05 ? (o[7] | 0) + 1 : 0) | (o[4] > 0.05 ? 128 : 0);
      if (was !== now) { this.count[was & 127]--; if (was & 128) this.count[8]--; this.count[now & 127]++; if (now & 128) this.count[8]++; this.lies[at] = now; }
      a[k] = half(coarse); a[k + 1] = half(o[0] - coarse); a[k + 2] = half(o[5]); a[k + 3] = half((o[7] | 0) + Math.min(0.99, Math.max(0, o[6]))); b[k] = half(o[1]); b[k + 1] = half(o[2]); b[k + 2] = half(o[3]); b[k + 3] = half(o[4]);
    }
    const layout = { bytesPerRow: w * 8 };                                       // a strip that crosses the edge of the texture is written in parts
    for (let j = 0; j < h;) { const v = wrap(z0 + j), n = Math.min(h - j, WINDOW - v);
      for (let i = 0; i < w;) { const u = wrap(x0 + i), m = Math.min(w - i, WINDOW - u), off = (j * w + i) * 8;
        for (const [t, d] of [[this.shape, a], [this.cover, b]] as const) this.device.queue.writeTexture({ texture: t, origin: [u, v] }, d, { ...layout, offset: off }, [m, n]); i += m; } j += n; }
  }

  /** once a frame. `rows`: how many rows of a fresh window to work out now */
  update(x: number, z: number, dt: number, rows = 8): void {
    const cx = Math.floor(x / STEP), cz = Math.floor(z / STEP), H = WINDOW / 2;
    if (!(Math.abs(cx - this.cx) < H / 2 && Math.abs(cz - this.cz) < H / 2)) { this.cx = cx; this.cz = cz; this.row = 0; this.ready = 0; }
    if (this.row < WINDOW) { const n = Math.min(rows, WINDOW - this.row); this.fill(this.cx - H, this.cz - H + this.row, WINDOW, n); this.row += n; return; }
    const dx = cx - this.cx, dz = cz - this.cz; this.ready = Math.min(1, this.ready + dt * 2.5);
    if (this.every > 1 && Math.abs(dx) < 4 && Math.abs(dz) < 4) return;                    // a metre at a time
    if (dx) this.fill(dx > 0 ? this.cx + H : cx - H, this.cz - H, Math.abs(dx), WINDOW); this.cx = cx;
    if (dz) this.fill(cx - H, dz > 0 ? this.cz + H : cz - H, WINDOW, Math.abs(dz)); this.cz = cz;
  }
  dispose(): void { this.shape.destroy(); this.cover.destroy(); }
}
