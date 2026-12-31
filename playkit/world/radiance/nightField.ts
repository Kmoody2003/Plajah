// playkit/world/radiance/nightField.ts
//
// Night light that behaves: a short list of real sources round the player (street lamps, headlamps, tail lamps), and the light they bounce.
//
// Direct light is worked out per pixel (render/nightRadiance.ts, or WGSL_NIGHT in the Plajah renderer) from `sources`. Bounced light is carried by a
// grid that follows the player: every cell holds the light its ground throws up and the light passing through it in four compass directions. Each step
// moves that light one cell on, loses a little, turns some aside, and throws it back off the walls it meets, so a lamp behind a corner lights the
// street round it, a row of facades glows from the pools at its feet, and headlamps brighten the walls they run between. The grid keeps its light from step
// to step, so the bounces add up over a few frames at a fraction of a millisecond each.
//
// By day the sun is one more source. Every open cell asks once whether the sun reaches its ground and the walls beside it (past the roofs in the way), and
// what is lit sends its own colour back: a sunlit brick front warms the pavement and the shaded side of the street. Nothing is worked out again until the
// sun has moved, or the grid has moved on over new ground; once the bounces have settled the grid stands still.
//
// No three.js here: plain numbers in, two float arrays out.

export interface NightSource {
  x: number; y: number; z: number;
  /** light at 1 m on a face turned to it */
  r: number; g: number; b: number;
  /** metres to nothing */
  range: number;
  /** 0 a glow (tail lamps), 1 a street lamp shining down, 2 a headlamp */
  kind: 0 | 1 | 2;
  /** the way a headlamp or tail lamp points, on the ground */
  dx?: number; dz?: number;
  /** stands still: its light on the grid is worked out once */
  fixed?: boolean;
  /** Step 5: true ECE R112 asymmetric low-beam cutoff (+15 deg kerb kick + sharp oncoming horizontal cutoff + hot-spot) */
  ece?: boolean;
}
export interface DaySun { /** towards the sun, unit */ x: number; y: number; z: number; /** its light on a face turned to it */ r: number; g: number; b: number }
/** what the field asks the world. `top`: the height of the roof standing at a place (undefined or below ground: none). `paint`: how much light the ground sends
 *  back there, or, inside a building, its walls */
export interface NightPlace { solid(x: number, z: number): boolean; ground(x: number, z: number): number; top?(x: number, z: number): number; paint?(x: number, z: number, solid: boolean, out: number[]): void }
export interface NightCaster { x: number; y: number; z: number; yaw: number; halfW: number; halfH: number; halfL: number }

export const NIGHT_SOURCES = 28, NIGHT_CASTERS = 6;
/** cells a side, metres a cell, vec4s a cell */
export const NIGHT_GRID = 48, NIGHT_CELL = 4, NIGHT_LAYERS = 5;
/** steps for the light to have gone round (it loses a quarter or more each) */
const SETTLE = 24;
const N = NIGHT_GRID, C = NIGHT_CELL, CELLS = N * N;
/** the four ways light travels: +x, -x, +z, -z */
const STEP = [1, -1, N, -N], OPP = [1, 0, 3, 2], DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1];

/** what a source sends towards a point (metres from the source), 0..~2.3, before distance: the one description of each lamp's beam, mirrored in the shaders */
export function lampPattern(s: NightSource, x: number, y: number, z: number, d: number): number {
  if (s.kind === 0) { const t = Math.max(0, Math.min(1, (x * s.dx! + z * s.dz!) / d / 0.5)); return t * t * (3 - 2 * t); }   // away from its own car only
  if (s.kind === 1) { const down = -y / d, t = Math.max(0, Math.min(1, (down - 0.06) / 0.34)); return t * t * (3 - 2 * t) * (1.45 - 0.45 * down) + 0.015; }
  const f = (x * s.dx! + z * s.dz!) / d; if (f <= 0) return 0;
  const h = (x * -s.dz! + z * s.dx!) / d, v = y / d;
  if (s.ece) {
    // Step 5: true ECE R112 asymmetric low-beam (strict -0.7 deg oncoming left cutoff, +15 deg right kerb kick, projector hot-spot below cutoff)
    const cutV = -0.012 + Math.min(0.082, Math.max(0, h) * 0.268);
    const tc = Math.max(0, Math.min(1, (cutV - v) / 0.013)), cut = tc * tc * (3 - 2 * tc);
    const dv = (v - (cutV - 0.020)) / 0.032, dh = (h - 0.04) / 0.16;
    const hot = Math.exp(-(dv * dv)) * Math.exp(-(dh * dh)) * 1.15;
    const wide = Math.exp(-((h / 0.48) ** 2)) * 0.62 + Math.exp(-((h / 0.16) ** 2)) * 0.55;
    const ts = Math.max(0, Math.min(1, (f - 0.35) / 0.5));
    return f * ((wide + hot) * cut * Math.exp(-Math.max(0, -v - 0.025) * 2.8) + 0.022 * ts * ts * (3 - 2 * ts));
  }
  const cut = Math.max(0, Math.min(1, (0.022 - v) / 0.034)), low = Math.exp(-((h / 0.42) ** 2)) * 0.6 + Math.exp(-((h / 0.12) ** 2)) * 0.9;
  return f * (low * cut * cut * (3 - 2 * cut) * Math.exp(-Math.max(0, -v - 0.02) * 3.2) + 0.07);
}
/** a headlamp is a lens, not a point: right in front of it the light stops growing (m2 added to the distance squared) */
export const HEADLAMP_SOFT = 30;

export class NightField {
  readonly sources: NightSource[] = [];
  readonly casters: NightCaster[] = [];
  /** xyz, range | rgb, kind | direction x, z, spare, spare: three vec4s a source */
  readonly sourceData = new Float32Array(NIGHT_SOURCES * 12);
  /** xyz, sin yaw | half sizes, cos yaw: two vec4s a caster */
  readonly casterData = new Float32Array(NIGHT_CASTERS * 8);
  /** per cell: light travelling +x, -x, +z, -z (rgb each), then the light its ground throws up; w of the last = ground height */
  readonly grid = new Float32Array(CELLS * NIGHT_LAYERS * 4);
  version = 0;
  /** the grid's corner, metres */
  originX = 0; originZ = 0;
  /** how much of the light a wall and the ground send back */
  wall = 0.42; ground = 0.2;
  /** light leaving the buildings' own windows and shopfronts at street level */
  windows: [number, number, number] = [0, 0, 0];
  /** the sun, or null when it is down (or the player is underground). Needs `top` and `paint` */
  sun: DaySun | null = null;
  /** metres up over which the bounced light thins to a third: lamps light a street's foot, the sun its whole height */
  tall = 11;
  /** cells still to ask the sun (0 = settled) */
  get waiting(): number { return this.ask.length; }

  private ready = false;
  private flux = new Float32Array(CELLS * 12); private next = new Float32Array(CELLS * 12);
  private solid = new Uint8Array(CELLS); private level = new Float32Array(CELLS);
  private still = new Float32Array(CELLS * 3); private lit = new Float32Array(CELLS * 3);
  private stillKey = '';
  private paint = new Float32Array(CELLS * 3);                                   // open: the ground's colour; built: the walls'
  private open = new Float32Array(CELLS * 2);                                    // how much of the sun reaches the ground, and the walls 9 m up
  private day = new Float32Array(CELLS * 3); private face = new Float32Array(CELLS * 12);      // light the ground throws up; light a sunlit wall sends each way
  private ask: number[] = []; private asked: [number, number, number] | null = null; private sunKey = ''; private settle = 0; private hadSun = false; private lamps = false;

  constructor(private readonly place: NightPlace) {}

  groundAt(x: number, z: number): number { return this.place.ground(x, z); }

  /** the world changed under the grid (a building arrived): read it again */
  refresh(): void { this.ready = false; }

  private recentre(x: number, z: number): void {
    const ox = (Math.round(x / C) - N / 2) * C, oz = (Math.round(z / C) - N / 2) * C, sx = (ox - this.originX) / C, sz = (oz - this.originZ) / C;
    if (this.ready && Math.abs(sx) < 5 && Math.abs(sz) < 5) return;
    const keep = this.ready && Math.abs(sx) < N && Math.abs(sz) < N, solid = new Uint8Array(CELLS), level = new Float32Array(CELLS), paint = new Float32Array(CELLS * 3), open = new Float32Array(CELLS * 2), flux = this.next, rgb = [0.2, 0.2, 0.2]; flux.fill(0);
    const was = new Set(this.ask); this.ask = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const c = j * N + i, a = i + sx, b = j + sz;
      if (keep && a >= 0 && b >= 0 && a < N && b < N) { const o = b * N + a; solid[c] = this.solid[o]; level[c] = this.level[o]; for (let k = 0; k < 12; k++) flux[c * 12 + k] = this.flux[o * 12 + k]; for (let k = 0; k < 3; k++) paint[c * 3 + k] = this.paint[o * 3 + k]; open[c * 2] = this.open[o * 2]; open[c * 2 + 1] = this.open[o * 2 + 1]; if (was.has(o)) this.ask.push(c); }
      else { const wx = ox + (i + 0.5) * C, wz = oz + (j + 0.5) * C; solid[c] = this.place.solid(wx, wz) ? 1 : 0; level[c] = this.place.ground(wx, wz);
        if (this.place.paint) { this.place.paint(wx, wz, !!solid[c], rgb); paint.set(rgb, c * 3); } if (!solid[c]) this.ask.push(c); }
    }
    this.next = this.flux; this.flux = flux; this.solid = solid; this.level = level; this.paint = paint; this.open = open; this.originX = ox; this.originZ = oz; this.ready = true; this.stillKey = ''; this.sunKey = ''; this.settle = SETTLE;
  }

  /** light landing on the ground of every cell a source reaches */
  private pool(s: NightSource, out: Float32Array): void {
    const r = Math.min(s.range, N * C), i0 = Math.max(0, Math.floor((s.x - r - this.originX) / C)), i1 = Math.min(N - 1, Math.floor((s.x + r - this.originX) / C));
    const j0 = Math.max(0, Math.floor((s.z - r - this.originZ) / C)), j1 = Math.min(N - 1, Math.floor((s.z + r - this.originZ) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * N + i; if (this.solid[c]) continue;
      const x = this.originX + (i + 0.5) * C - s.x, z = this.originZ + (j + 0.5) * C - s.z, y = Math.min(-0.3, this.level[c] - s.y), d2 = x * x + y * y + z * z;
      if (d2 > r * r) continue;
      const d = Math.sqrt(d2), q = d2 / (r * r), w = (1 - q * q) ** 2;
      // a cell is wider than a headlamp is high: its light is spread over the cell, never the peak under the lamp
      const e = lampPattern(s, x, y, z, d) * w / Math.max(d2, C * C) * Math.max(-y / d, s.kind === 2 ? 0.12 : 0.03);
      out[c * 3] += s.r * e; out[c * 3 + 1] += s.g * e; out[c * 3 + 2] += s.b * e;
    }
  }

  /** is the sun seen from `up` metres over this cell, past every roof within 400 m? */
  private sees(c: number, up: number, s: DaySun): number {
    const h = Math.hypot(s.x, s.z), y0 = this.level[c] + up; if (h < 1e-3) return 1;
    const ux = s.x / h, uz = s.z / h, rise = s.y / h, x = this.originX + (c % N + 0.5) * C, z = this.originZ + (((c / N) | 0) + 0.5) * C;
    for (let d = C; d < 400; d += d < 60 ? 3.5 : 9) { const y = y0 + rise * d; if (y > y0 + 330) break; const t = this.place.top!(x + ux * d, z + uz * d); if (t > y) return Math.max(0, 1 - (t - y) / (1.5 + d * 0.02)); }
    return 1;
  }
  /** a few cells a frame ask the sun; then what is lit is put in its own colour */
  private daylight(most: number): void {
    const s = this.sun; if (!this.place.top || !this.place.paint) return;
    if (!s || s.y < 0.02) { if (this.hadSun) { this.hadSun = false; this.day.fill(0); this.face.fill(0); this.asked = null; this.sunKey = ''; this.settle = SETTLE; } return; }
    if (!this.asked || s.x * this.asked[0] + s.y * this.asked[1] + s.z * this.asked[2] < 0.9994) { this.asked = [s.x, s.y, s.z]; this.ask = []; for (let c = 0; c < CELLS; c++) if (!this.solid[c]) this.ask.push(c); }   // two degrees
    const key = `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)},${s.r.toFixed(1)},${s.g.toFixed(1)},${s.b.toFixed(1)},${this.ground.toFixed(2)}`;
    if (key === this.sunKey && !this.ask.length) return;
    for (let n = 0; n < most && this.ask.length; n++) { const c = this.ask.pop()!; this.open[c * 2] = this.sees(c, 0.5, s); this.open[c * 2 + 1] = this.sees(c, 9, s); }
    this.sunKey = key; this.hadSun = true; this.settle = SETTLE;
    const E = [s.r, s.g, s.b], P = this.paint, wet = this.ground / 0.2;
    for (let c = 0; c < CELLS; c++) {
      if (this.solid[c]) continue;
      const i = c % N, j = (c / N) | 0, g = this.open[c * 2] * s.y * wet, w = this.open[c * 2 + 1] * 0.45;
      for (let k = 0; k < 3; k++) this.day[c * 3 + k] = E[k] * g * P[c * 3 + k];
      for (let d = 0; d < 4; d++) {
        const a = i - DX[d], b = j - DZ[d], from = c - STEP[d], lit = a >= 0 && b >= 0 && a < N && b < N && this.solid[from] ? Math.max(0, DX[d] * s.x + DZ[d] * s.z) * w : 0;
        for (let k = 0; k < 3; k++) this.face[c * 12 + d * 3 + k] = lit ? E[k] * lit * P[from * 3 + k] : 0;
      }
    }
  }

  /** once a frame: sources and casters are filled in by the game, the grid follows x,z */
  step(x: number, z: number, bounces = 2): void {
    this.recentre(x, z); this.daylight(110);
    const lamps = this.sources.length > 0 || this.windows[0] > 0; if (lamps !== this.lamps) { this.lamps = lamps; this.settle = SETTLE; }
    if (!lamps && this.settle <= 0) return;                                      // the sun alone, and its light has gone round: nothing to do
    this.settle--;
    let key = '';
    for (const s of this.sources) if (s.fixed) key += `${s.x | 0},${s.z | 0},${(s.r * 4) | 0};`;
    if (key !== this.stillKey) { this.stillKey = key; this.still.fill(0); for (const s of this.sources) if (s.fixed) this.pool(s, this.still); }
    const lit = this.lit; lit.set(this.still);
    for (const s of this.sources) if (!s.fixed) this.pool(s, lit);
    for (let n = 0; n < bounces; n++) this.move();
    this.write();
  }

  /** the light goes one cell further */
  private move(): void {
    const F = this.flux, G = this.next, solid = this.solid, lit = this.lit, up = this.ground, wall = this.wall, win = this.windows, P = this.place.paint ? this.paint : null;
    for (let c = 0; c < CELLS; c++) {
      const o = c * 12;
      if (solid[c]) { for (let k = 0; k < 12; k++) G[o + k] = 0; continue; }
      const i = c % N, j = (c / N) | 0;
      for (let d = 0; d < 4; d++) {
        const a = i - DX[d], b = j - DZ[d], inside = a >= 0 && b >= 0 && a < N && b < N, from = c - STEP[d], q = o + d * 3, back = o + OPP[d] * 3;
        for (let k = 0; k < 3; k++) {
          // a quarter of what the ground throws up leaves each way; a wall behind sends back what ran into it, and its own windows' light
          const own = (lit[c * 3 + k] * up + this.day[c * 3 + k]) * 0.25;
          let v = own;
          if (inside && !solid[from]) { const p = from * 12; v += F[p + d * 3 + k] * 0.76 + (F[p + ((d + 2) & 3) * 3 + k] + F[p + (((d + 2) & 3) ^ 1) * 3 + k]) * 0.05; }
          else if (inside) { const w = P ? Math.min(0.7, 0.06 + P[from * 3 + k]) : wall; v += F[back + k] * w + lit[c * 3 + k] * w * 0.3 + win[k] + this.face[o + d * 3 + k]; }      // a wall sends back its own colour
          G[q + k] = v;
        }
      }
    }
    this.flux = G; this.next = F;
  }

  private write(): void {
    const g = this.grid, F = this.flux, lit = this.lit;
    for (let c = 0; c < CELLS; c++) {
      const o = c * NIGHT_LAYERS * 4, p = c * 12;
      for (let d = 0; d < 4; d++) for (let k = 0; k < 3; k++) g[o + d * 4 + k] = F[p + d * 3 + k];
      for (let k = 0; k < 3; k++) g[o + 16 + k] = lit[c * 3 + k] * this.ground + this.day[c * 3 + k];
      g[o + 19] = this.level[c];
    }
    // inside the walls the shader still blends: give those cells their open neighbours' light, so facades are not dark at their feet
    for (let c = 0; c < CELLS; c++) if (this.solid[c]) {
      const i = c % N, j = (c / N) | 0, o = c * NIGHT_LAYERS * 4; let n = 0; g.fill(0, o, o + 19);
      for (let d = 0; d < 4; d++) { const a = i + DX[d], b = j + DZ[d], e = c + STEP[d]; if (a < 0 || b < 0 || a >= N || b >= N || this.solid[e]) continue; n++; for (let k = 0; k < 19; k++) g[o + k] += g[e * NIGHT_LAYERS * 4 + k]; }
      if (n) for (let k = 0; k < 19; k++) g[o + k] /= n;
    }
    const S = this.sourceData, K = this.casterData;
    this.sources.slice(0, NIGHT_SOURCES).forEach((s, i) => S.set([s.x, s.y, s.z, s.range, s.r, s.g, s.b, s.kind, s.dx ?? 0, s.dz ?? 0, s.ece ? 1 : 0, 0], i * 12));
    this.casters.slice(0, NIGHT_CASTERS).forEach((c, i) => K.set([c.x, c.y, c.z, Math.sin(c.yaw), c.halfW, c.halfH, c.halfL, Math.cos(c.yaw)], i * 8));
    this.version++;
  }
  get sourceCount(): number { return Math.min(NIGHT_SOURCES, this.sources.length); }
  get casterCount(): number { return Math.min(NIGHT_CASTERS, this.casters.length); }
}

/** floats in the one buffer the Plajah renderer reads: a header, the sources, the casters, the grid */
export const NIGHT_BUFFER_FLOATS = 8 + NIGHT_SOURCES * 12 + NIGHT_CASTERS * 8 + CELLS * NIGHT_LAYERS * 4;
/** the header: sources, casters, amount (0 = day), bounce, the grid's corner */
export function packNight(f: NightField, amount: number, bounce: number, out: Float32Array): void {
  out.set([f.sourceCount, f.casterCount, amount, bounce, f.originX, f.originZ, f.tall, 0], 0);
  out.set(f.sourceData, 8); out.set(f.casterData, 8 + NIGHT_SOURCES * 12); out.set(f.grid, 8 + NIGHT_SOURCES * 12 + NIGHT_CASTERS * 8);
}
/** the same light for WGSL (render/nightRadiance.ts is the three.js twin): nightAt() gives each lamp's light and direction, nightBounce() the ambient part */
export const WGSL_NIGHT = /* wgsl */`
struct Night { count: f32, casters: f32, on: f32, bounce: f32, origin: vec2f, spare: vec2f, source: array<vec4f, ${NIGHT_SOURCES * 3}>, caster: array<vec4f, ${NIGHT_CASTERS * 2}>, grid: array<vec4f, ${CELLS * NIGHT_LAYERS}> };
fn nightPattern(kind: f32, q: vec3f, dir: vec2f, mode: f32) -> f32 {
  if (kind < 0.5) { return smoothstep(0.0, 0.5, dot(q.xz, dir)); }
  if (kind < 1.5) { let down = -q.y; return smoothstep(0.06, 0.40, down) * (1.45 - down * 0.45) + 0.015; }
  let f = dot(q.xz, dir); let h = q.z * dir.x - q.x * dir.y; let v = q.y;
  if (mode > 0.5) {
    let cutV = -0.012 + min(0.082, max(h, 0.0) * 0.268);
    let cut = smoothstep(0.0, 1.0, clamp((cutV - v) / 0.013, 0.0, 1.0));
    let dv = (v - (cutV - 0.020)) / 0.032; let dh = (h - 0.04) / 0.16;
    let hot = exp(-dv * dv) * exp(-dh * dh) * 1.15;
    let a = h / 0.48; let b = h / 0.16;
    let wide = exp(-a * a) * 0.62 + exp(-b * b) * 0.55;
    return max(f, 0.0) * ((wide + hot) * cut * exp(max(-v - 0.025, 0.0) * -2.8) + 0.022 * smoothstep(0.35, 0.85, f));
  }
  let a = h / 0.42; let b = h / 0.12;
  let low = exp(-a * a) * 0.6 + exp(-b * b) * 0.9;
  return max(f, 0.0) * (low * smoothstep(0.0, 1.0, clamp((0.022 - v) / 0.034, 0.0, 1.0)) * exp(max(-v - 0.02, 0.0) * -3.2) + 0.07);
}
struct NightLight { dir: vec3f, light: vec3f };
fn nightAt(i: u32, p: vec3f, n: vec3f) -> NightLight {
  var o: NightLight; o.light = vec3f(0.0); o.dir = vec3f(0.0, 1.0, 0.0);
  let a = night.source[i * 3u]; let to = a.xyz - p; let d2 = max(dot(to, to), 0.04); if (d2 >= a.w * a.w) { return o; }
  let L = to / sqrt(d2); let nl = dot(n, L); if (nl <= 0.0) { return o; }
  let b = night.source[i * 3u + 1u]; let c = night.source[i * 3u + 2u]; let q = d2 / (a.w * a.w); let w = 1.0 - q * q;
  var light = b.xyz * nightPattern(b.w, -L, c.xy, c.z) * w * w / (d2 + select(0.0, ${HEADLAMP_SOFT}.0, b.w > 1.5)); if (max(light.x, max(light.y, light.z)) < 0.004) { return o; }
  for (var j = 0u; j < u32(night.casters); j++) {
    let k = night.caster[j * 2u]; let h = night.caster[j * 2u + 1u]; let r0 = p - k.xyz; if (dot(r0, r0) > 500.0) { continue; }
    let e = vec3f(r0.x * h.w - r0.z * k.w, r0.y, r0.x * k.w + r0.z * h.w) / h.xyz; let r = vec3f(to.x * h.w - to.z * k.w, to.y, to.x * k.w + to.z * h.w) / h.xyz;
    let t = clamp(-dot(e, r) / max(dot(r, r), 1e-4), 0.0, 1.0); light *= mix(smoothstep(0.62, 1.12, length(e + r * t)), 1.0, 1.0 - smoothstep(1.08, 1.22, length(e)));
  }
  o.dir = L; o.light = light * night.on; return o;
}
fn nightBounce(p: vec3f, n: vec3f) -> vec3f {
  let g = (p.xz + n.xz * 1.5 - night.origin) / ${NIGHT_CELL}.0 - 0.5; let last = ${NIGHT_GRID - 1}.0; let edge = min(min(g.x, g.y), min(last - g.x, last - g.y)); if (edge <= 0.0) { return vec3f(0.0); }
  let c = floor(g); let f = g - c; let w = n * n; let wx = select(0u, 1u, n.x > 0.0); let wz = select(2u, 3u, n.z > 0.0); var o = vec3f(0.0);
  for (var m = 0u; m < 4u; m++) {
    let a = m & 1u; let b = m >> 1u; let q = ((u32(c.y) + b) * ${NIGHT_GRID}u + u32(c.x) + a) * ${NIGHT_LAYERS}u;
    let k = select(1.0 - f.x, f.x, a == 1u) * select(1.0 - f.y, f.y, b == 1u); let up = night.grid[q + 4u];
    let side = night.grid[q + wx].xyz * w.x + night.grid[q + wz].xyz * w.z; let all = night.grid[q].xyz + night.grid[q + 1u].xyz + night.grid[q + 2u].xyz + night.grid[q + 3u].xyz;
    o += (side * 1.6 + up.xyz * sat(0.5 - n.y * 0.5) + all * w.y * 0.22) * k * exp(max(p.y - up.w, 0.0) / -night.spare.x);
  }
  return o * smoothstep(0.0, 5.0, edge) * night.on * night.bounce;
}`;
