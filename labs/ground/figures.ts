// A walking figure and a 4x4 to try the ground with. Stand-ins made of rounded shapes; the games bring their own.
import { MarkKind, type PlayGround } from '../../playkit/world/ground/renderer';

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V3, b: V3): V3 => add(a, b, -1), dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** every shape is a skin round a core: vertex = core corner * core size + normal * radius. 6 floats: normal, core corner */
export function shapes(): { data: Float32Array; spans: Record<'box' | 'limb' | 'wheel', [first: number, count: number]> } {
  const out: number[] = [], spans = {} as Record<'box' | 'limb' | 'wheel', [number, number]>;
  const sheet = (nu: number, nv: number, f: (i: number, j: number) => number[]): void => { for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) out.push(...f(i, j), ...f(i + 1, j), ...f(i + 1, j + 1), ...f(i, j), ...f(i + 1, j + 1), ...f(i, j + 1)); };
  let from = 0; const done = (k: 'box' | 'limb' | 'wheel'): void => { spans[k] = [from, out.length / 6 - from]; from = out.length / 6; };
  for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) sheet(7, 7, (i, j) => {
    const g = (k: number): [number, number] => (k <= 3 ? [k / 3 - 1, -1] : [(k - 4) / 3, 1]), [a, ca] = g(i), [b, cb] = g(j), T = (x: number): number => Math.tan(x * Math.PI / 4);
    const n: V3 = [0, 0, 0], c: V3 = [0, 0, 0]; n[ax] = s; c[ax] = s; n[(ax + 1) % 3] = T(a); c[(ax + 1) % 3] = ca; n[(ax + 2) % 3] = T(b); c[(ax + 2) % 3] = cb; return [...unit(n), ...c];
  }); done('box');
  sheet(20, 13, (i, j) => { const a = i / 20 * Math.PI * 2, top = j > 6, e = top ? (j - 7) / 6 * Math.PI / 2 : (j / 6 - 1) * Math.PI / 2; return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), 0, top ? 1 : -1, 0]; }); done('limb');
  sheet(40, 13, (i, j) => { const a = i / 40 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); if (j === 0) return [0, -1, 0, 0, -1, 0]; if (j === 13) return [0, 1, 0, 0, 1, 0]; const top = j > 6, e = top ? (j - 7) / 5 * Math.PI / 2 : ((j - 1) / 5 - 1) * Math.PI / 2; return [ca * Math.cos(e), Math.sin(e), sa * Math.cos(e), ca, top ? 1 : -1, sa]; }); done('wheel');
  return { data: new Float32Array(out), spans };
}

/** 24 floats a part: three axes with the core's half size in w, place with radius, colour with roughness, second radius */
export class Parts {
  box: number[] = []; limb: number[] = []; wheel: number[] = [];
  clear(): void { this.box = []; this.limb = []; this.wheel = []; }
  private put(to: number[], x: V3, y: V3, z: V3, p: V3, core: V3, r: number, c: V3, rough: number, r2 = r): void { to.push(...x, core[0], ...y, core[1], ...z, core[2], ...p, r, ...c, rough, r2, 0, 0, 0); }
  addBox(x: V3, y: V3, z: V3, p: V3, size: V3, r: number, c: V3, rough = 0.6): void { this.put(this.box, x, y, z, p, [size[0] / 2 - r, size[1] / 2 - r, size[2] / 2 - r], r, c, rough); }
  addLimb(a: V3, b: V3, ra: number, rb: number, c: V3, rough = 0.85): void { const y = unit(sub(b, a)), x = unit(cross(Math.abs(y[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], y)), z = cross(x, y); this.put(this.limb, x, y, z, mix(a, b, 0.5), [0, Math.hypot(...sub(b, a)) / 2, 0], ra, c, rough, rb); }
  addWheel(axle: V3, up: V3, p: V3, radius: number, width: number, r: number, c: V3, rough = 0.9): void { this.put(this.wheel, cross(axle, up), axle, up, p, [radius - r, width / 2 - r, radius - r], r, c, rough); }
}

// ---- the walker: feet stay where they were put, and everything above follows them
const STRIDE = 0.74, PACE = 1.35;
export class Walker {
  private steps = 0; readonly pos: V3 = [0, 0, 0]; readonly dir: V3 = [1, 0, 0];
  private place(s: number): { p: V3; d: V3 } { const a = s / 8; return { p: [2 + Math.cos(a) * 8, 0, -9 + Math.sin(a) * 8], d: [-Math.sin(a), 0, Math.cos(a)] }; }
  private foot(i: number): { heel: V3; toe: V3; side: number } { const side = i % 2 ? 1 : -1, { p, d } = this.place(i * STRIDE), out: V3 = [-d[2] * 0.1 * side, 0, d[0] * 0.1 * side], f = unit(add(d, out, 0.9)); return { heel: add(add(p, out), f, -0.09), toe: add(add(p, out), f, 0.12), side }; }
  /** put down every foot due by now */
  step(g: PlayGround, now: number): void { while (this.steps * STRIDE <= now * PACE) { const f = this.foot(this.steps); g.press(MarkKind.Foot, f.heel[0], f.heel[2], f.toe[0], f.toe[2], 0.052, 1, this.steps * STRIDE / PACE, f.side); this.steps++; } }
  pose(g: PlayGround, now: number, o: Parts): void {
    const s = now * PACE, i = Math.floor(s / STRIDE), t = s / STRIDE - i, { p, d } = this.place(s - STRIDE * 0.35), right: V3 = [-d[2], 0, d[0]], up: V3 = [0, 1, 0];
    const put = (k: number): { at: V3; f: V3 } => { const f = this.foot(k), m = mix(f.heel, f.toe, 0.3); return { at: [m[0], g.rest(m[0], m[2], 1), m[2]], f: unit(sub(f.toe, f.heel)) }; };
    const stand = put(i), last = put(i - 1), next = put(i + 1), e = t * t * (3 - 2 * t), swing: V3 = add(mix(last.at, next.at, e), up, 0.17 * Math.sin(Math.PI * t) ** 0.8), side = i % 2 ? 1 : -1;
    const ground = (stand.at[1] * (1 - e) + next.at[1] * e), hip: V3 = [p[0], ground + 0.93 + 0.022 * Math.cos((t - 0.35) * Math.PI * 2), p[2]]; this.pos.splice(0, 3, p[0], ground, p[2]); this.dir.splice(0, 3, ...d);
    const coat: V3 = [0.33, 0.075, 0.05], trousers: V3 = [0.035, 0.042, 0.055], boot: V3 = [0.045, 0.028, 0.018], skin: V3 = [0.36, 0.2, 0.13], wool: V3 = [0.09, 0.1, 0.12];
    const leg = (foot: V3, f: V3, sd: number, lift: number): void => {
      const h = add(hip, right, 0.095 * sd), ank = add(foot, up, 0.1), D = sub(ank, h), L = Math.min(Math.hypot(...D), 0.855), u = unit(D), a = 0.44, b = 0.42, c = (a * a + L * L - b * b) / (2 * L), k = Math.sqrt(Math.max(0, a * a - c * c)), fwd = unit(sub(d, [u[0] * dot(d, u), u[1] * dot(d, u), u[2] * dot(d, u)]));
      const knee = add(add(h, u, c), fwd, k); o.addLimb(h, knee, 0.088, 0.06, trousers); o.addLimb(knee, ank, 0.06, 0.05, trousers); o.addLimb(add(ank, unit(sub(knee, ank)), 0.17), ank, 0.066, 0.056, boot, 0.6);
      const tip = unit(add(f, up, -lift)); o.addLimb(add(add(foot, up, 0.045), f, -0.035), add(add(foot, up, 0.042), tip, 0.15), 0.045, 0.04, boot, 0.6);
    };
    leg(stand.at, stand.f, side, 0); leg(swing, unit(mix(last.f, next.f, e)), -side, 0.7 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t));
    const lean = add(up, d, 0.07), chest = add(hip, lean, 0.44); o.addLimb(add(hip, up, -0.04), chest, 0.158, 0.17, coat); o.addLimb(add(chest, right, -0.1), add(chest, right, 0.1), 0.125, 0.125, coat); o.addLimb(add(hip, up, -0.06), add(hip, up, 0.05), 0.165, 0.16, coat);
    o.addLimb(add(chest, lean, 0.08), add(chest, lean, 0.17), 0.075, 0.07, wool); const head = add(add(chest, lean, 0.31), d, 0.02); o.addLimb(add(head, up, -0.035), add(head, up, 0.03), 0.083, 0.095, skin, 0.6); o.addLimb(add(add(head, up, 0.045), d, -0.008), add(add(head, up, 0.075), d, -0.012), 0.104, 0.09, wool);
    for (const sd of [-1, 1]) { const w = Math.cos(t * Math.PI) * (sd === side ? 1 : -1) * 0.42, sh = add(add(chest, right, 0.205 * sd), up, 0.02), el = add(add(sh, up, -0.27 * Math.cos(w)), d, 0.27 * Math.sin(w)), wr = add(add(el, up, -0.23 * Math.cos(w + 0.35)), d, 0.23 * Math.sin(w + 0.35)); o.addLimb(sh, el, 0.066, 0.055, coat); o.addLimb(el, wr, 0.055, 0.044, coat); o.addLimb(wr, add(wr, unit(sub(wr, el)), 0.07), 0.042, 0.036, wool); }
  }
}

// ---- the 4x4
const SPEED = 7, WHEEL = 0.39, TRACK = 0.8, BASE = 1.35;
export class Truck {
  private gone = 0; readonly pos: V3 = [0, 0, 0]; readonly dir: V3 = [1, 0, 0]; private way: { s: number; p: V3 }[] = []; readonly round: number;
  constructor() { let s = 0, b: V3 = [33, 0, 0]; for (let i = 0; i <= 2000; i++) { const a = i / 2000 * Math.PI * 2, p: V3 = [Math.cos(a) * 33, 0, Math.sin(a) * 6.2 + 1]; if (i) s += Math.hypot(p[0] - b[0], p[2] - b[2]); this.way.push({ s, p }); b = p; } this.round = s; }
  private place(s: number): { p: V3; d: V3 } { const m = ((s % this.round) + this.round) % this.round; let a = 0, b = 2000; while (b - a > 1) { const c = (a + b) >> 1; if (this.way[c].s <= m) a = c; else b = c; } const A = this.way[a], B = this.way[b]; return { p: mix(A.p, B.p, (m - A.s) / (B.s - A.s)), d: unit(sub(B.p, A.p)) }; }
  private wheel(s: number, front: number, side: number): V3 { const { p, d } = this.place(s + front * BASE); return add(p, [-d[2], 0, d[0]], side * TRACK); }
  step(g: PlayGround, now: number): void {
    while (this.gone + 0.25 <= now * SPEED) { const a = this.gone, b = a + 0.25; for (const f of [1, -1]) for (const sd of [-1, 1]) { const p = this.wheel(a, f, sd), q = this.wheel(b, f, sd); g.press(MarkKind.Tyre, p[0], p[2], q[0], q[2], 0.125, f > 0 ? 1.15 : 1.3, b / SPEED, a + f * BASE); } this.gone = b; }
  }
  pose(g: PlayGround, now: number, o: Parts): void {
    const s = now * SPEED, hub = (f: number, sd: number): V3 => { const p = this.wheel(s, f, sd); return [p[0], g.rest(p[0], p[2], 1.2) + WHEEL, p[2]]; }, fl = hub(1, -1), fr = hub(1, 1), rl = hub(-1, -1), rr = hub(-1, 1), F = mix(fl, fr, 0.5), B = mix(rl, rr, 0.5);
    const z = unit(sub(F, B)), x = unit(cross(z, cross(unit(sub(mix(fr, rr, 0.5), mix(fl, rl, 0.5))), z)).map((v) => v) as V3), side = unit(sub(mix(fr, rr, 0.5), mix(fl, rl, 0.5))), up = unit(cross(side, z)), U: V3 = up[1] < 0 ? [-up[0], -up[1], -up[2]] : up, X = cross(U, z); void x;
    const c = mix(F, B, 0.5), at = (r: number, u: number, f: number): V3 => add(add(add(c, X, r), U, u), z, f); this.pos.splice(0, 3, c[0], c[1] - WHEEL, c[2]); this.dir.splice(0, 3, ...z);
    const paint: V3 = [0.05, 0.12, 0.1], dark: V3 = [0.018, 0.019, 0.021], glass: V3 = [0.012, 0.016, 0.02], steel: V3 = [0.3, 0.31, 0.33];
    o.addBox(X, U, z, at(0, 0.1, 0), [1.3, 0.24, 3.9], 0.05, dark, 0.8);                                             // chassis
    o.addBox(X, U, z, at(0, 0.45, -0.05), [1.72, 0.5, 3.95], 0.09, paint, 0.3); o.addBox(X, U, z, at(0, 0.7, 1.28), [1.6, 0.14, 1.3], 0.06, paint, 0.3);
    o.addBox(X, U, z, at(0, 1.0, -0.62), [1.54, 0.66, 2.36], 0.13, glass, 0.08); o.addBox(X, U, z, at(0, 1.35, -0.66), [1.5, 0.1, 2.3], 0.05, paint, 0.3);
    for (const r of [-1, 1]) for (const f of [0.5, -0.5, -1.72]) o.addBox(X, U, z, at(r * 0.745, 1.02, f), [0.08, 0.66, 0.1], 0.035, paint, 0.3);
    o.addBox(X, U, z, at(0, 0.27, 2.0), [1.74, 0.2, 0.2], 0.07, dark, 0.7); o.addBox(X, U, z, at(0, 0.27, -2.06), [1.74, 0.2, 0.18], 0.07, dark, 0.7); o.addBox(X, U, z, at(0, 0.5, 1.92), [1.0, 0.24, 0.06], 0.025, dark, 0.5);
    for (const r of [-1, 1]) { o.addBox(X, U, z, at(r * 0.64, 0.52, 1.92), [0.2, 0.2, 0.08], 0.035, [0.8, 0.78, 0.7], 0.15); o.addBox(X, U, z, at(r * 0.76, 0.55, -2.02), [0.12, 0.26, 0.05], 0.02, [0.35, 0.012, 0.01], 0.3); for (const f of [BASE, -BASE]) o.addBox(X, U, z, at(r * 0.83, 0.43, f), [0.2, 0.12, 1.02], 0.055, dark, 0.8); }
    for (const [h, sd] of [[fl, -1], [fr, 1], [rl, -1], [rr, 1]] as const) { o.addWheel(X, U, h, WHEEL, 0.25, 0.05, dark, 0.92); o.addWheel(X, U, add(h, X, sd * dot(X, side) * 0.05), 0.22, 0.19, 0.02, steel, 0.4); }
  }
}
