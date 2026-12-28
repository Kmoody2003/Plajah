// playkit/render/schematicBake.ts
// Makes an object's schematic (schematicData.ts) from its real model: the shell is the model's outside, simplified; the lines are its sections (as on a draughtsman's
// sheet), its sharp creases and its wheels, in the order a pen would draw them. A tool, not part of any game.
import type { SchematicData } from './schematicData';
export interface BakeInput { /** triangles, metres, 9 numbers each; +z is forward, +y up */ tris: Float32Array; wheels: { x: number; y: number; z: number; r: number; half: number }[] }
type Simplify = { ready: Promise<void>; simplify(i: Uint32Array, p: Float32Array, stride: number, target: number, err: number, flags?: any[]): [Uint32Array, number]; simplifySloppy(i: Uint32Array, p: Float32Array, stride: number, lock: null, target: number, err: number): [Uint32Array, number] };
type P3 = [number, number, number];

/** the triangles that can be seen from outside: drawn into depth pictures from many sides, kept when they are the nearest in one of them */
function outside(t: Float32Array): Uint8Array {
  const n = t.length / 9, keep = new Uint8Array(n), CELL = 0.012, dirs: P3[] = [];
  for (let a = 0; a < 12; a++) for (const e of [0, 0.5, 1.05]) dirs.push([Math.sin(a * Math.PI / 6) * Math.cos(e), Math.sin(e), Math.cos(a * Math.PI / 6) * Math.cos(e)]); dirs.push([0, 1, 0.001]);
  for (const d of dirs) {
    const l = Math.hypot(d[0], d[2]) || 1, u: P3 = [d[2] / l, 0, -d[0] / l], v: P3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], P = new Float32Array(n * 9);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < n * 3; i++) { const x = t[i * 3], y = t[i * 3 + 1], z = t[i * 3 + 2], a = x * u[0] + y * u[1] + z * u[2], b = x * v[0] + y * v[1] + z * v[2]; P[i * 3] = a; P[i * 3 + 1] = b; P[i * 3 + 2] = x * d[0] + y * d[1] + z * d[2]; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const W = Math.ceil((x1 - x0) / CELL) + 2, H = Math.ceil((y1 - y0) / CELL) + 2, D = new Float32Array(W * H).fill(-1e9);
    const visit = (i: number, f: (k: number, z: number) => void): void => {
      const k = i * 9, ax = (P[k] - x0) / CELL, ay = (P[k + 1] - y0) / CELL, bx = (P[k + 3] - x0) / CELL, by = (P[k + 4] - y0) / CELL, cx = (P[k + 6] - x0) / CELL, cy = (P[k + 7] - y0) / CELL, A = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(A) < 1e-9) return;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
        const w1 = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / A, w2 = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / A, w0 = 1 - w1 - w2; if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue; f(y * W + x, w0 * P[k + 2] + w1 * P[k + 5] + w2 * P[k + 8]); }
    };
    for (let i = 0; i < n; i++) visit(i, (k, z) => { if (z > D[k]) D[k] = z; });
    for (let i = 0; i < n; i++) if (!keep[i]) { let near = false; visit(i, (k, z) => { if (z > D[k] - 0.006) near = true; }); if (near) keep[i] = 1; }
  }
  return keep;
}
function weld(t: Float32Array, cell: number): { p: Float32Array; i: Uint32Array } {
  const at = new Map<string, number>(), p: number[] = [], idx: number[] = [];
  for (let k = 0; k < t.length; k += 9) { const v: number[] = []; for (let c = 0; c < 9; c += 3) { const key = `${Math.round(t[k + c] / cell)},${Math.round(t[k + c + 1] / cell)},${Math.round(t[k + c + 2] / cell)}`; let j = at.get(key); if (j === undefined) { j = p.length / 3; at.set(key, j); p.push(t[k + c], t[k + c + 1], t[k + c + 2]); } v.push(j); } if (v[0] !== v[1] && v[1] !== v[2] && v[0] !== v[2]) idx.push(...v); }
  return { p: new Float32Array(p), i: new Uint32Array(idx) };
}
/** loose segments joined end to end into runs */
function chain(segs: [P3, P3][], cell = 0.003): P3[][] {
  const key = (q: P3): string => `${Math.round(q[0] / cell)},${Math.round(q[1] / cell)},${Math.round(q[2] / cell)}`, ends = new Map<string, number[]>(), used = new Uint8Array(segs.length), out: P3[][] = [];
  segs.forEach((s, i) => { for (const q of s) { const k = key(q); ends.get(k)?.push(i) ?? ends.set(k, [i]); } });
  for (let i = 0; i < segs.length; i++) { if (used[i]) continue; used[i] = 1; const run: P3[] = [...segs[i]];
    for (const back of [false, true]) for (;;) { const tip = back ? run[0] : run[run.length - 1], prev = back ? run[1] : run[run.length - 2], dir = tip.map((v, k) => v - prev[k]); let best = -1, bd = 0.2, to: P3 | null = null;
      for (const j of ends.get(key(tip)) ?? []) { if (used[j]) continue; const [a, b] = segs[j], q = key(a) === key(tip) ? b : a, e = q.map((v, k) => v - tip[k]), dot = (e[0] * dir[0] + e[1] * dir[1] + e[2] * dir[2]) / ((Math.hypot(...e) * Math.hypot(...dir)) || 1); if (dot > bd) { bd = dot; best = j; to = q as P3; } }
      if (best < 0) break; used[best] = 1; if (back) run.unshift(to!); else run.push(to!); }
    out.push(run); }
  return out;
}
const len = (r: P3[]): number => { let L = 0; for (let i = 1; i < r.length; i++) L += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1], r[i][2] - r[i - 1][2]); return L; };
function thin(r: P3[], tol: number): P3[] {
  if (r.length < 3) return r; const a = r[0], b = r[r.length - 1], d = b.map((v, k) => v - a[k]), L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; let far = 0, at = 0;
  for (let i = 1; i < r.length - 1; i++) { const q = r[i], t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1] + (q[2] - a[2]) * d[2]) / L2)) : 0, e = Math.hypot(q[0] - a[0] - d[0] * t, q[1] - a[1] - d[1] * t, q[2] - a[2] - d[2] * t); if (e > far) { far = e; at = i; } }
  return far <= tol ? [a, b] : [...thin(r.slice(0, at + 1), tol).slice(0, -1), ...thin(r.slice(at), tol)];
}
export async function bakeSchematic(inp: BakeInput, S: Simplify, want = { tris: 2600, lines: 3400 }): Promise<SchematicData> {
  await S.ready;
  const inWheel = (x: number, y: number, z: number): boolean => inp.wheels.some((w) => Math.abs(x - w.x) < w.half + 0.05 && Math.hypot(y - w.y, z - w.z) < w.r * 1.03);
  const seen = outside(inp.tris), all: number[] = [], body: number[] = [];
  for (let i = 0; i < seen.length; i++) if (seen[i]) { const t = inp.tris.subarray(i * 9, i * 9 + 9); for (const v of t) all.push(v); if (!inWheel((t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3)) for (const v of t) body.push(v); }
  // ---- the shell: everything seen from outside, simplified, set out by 2.5 cm so the real model fits inside it
  const w = weld(new Float32Array(all), 0.004); let [si] = S.simplify(w.i, w.p, 3, want.tris * 3, 0.03, ['Prune']); if (si.length > want.tris * 4.5) [si] = S.simplifySloppy(w.i, w.p, 3, null, want.tris * 3, 0.05);
  const map = new Map<number, number>(), sp: number[] = [], index = new Uint16Array(si.length); si.forEach((v, k) => { let j = map.get(v); if (j === undefined) { j = sp.length / 3; map.set(v, j); sp.push(w.p[v * 3], w.p[v * 3 + 1], w.p[v * 3 + 2]); } index[k] = j; });
  const nrm = new Float32Array(sp.length);
  for (let k = 0; k < index.length; k += 3) { const [a, b, c] = [index[k] * 3, index[k + 1] * 3, index[k + 2] * 3], ux = sp[b] - sp[a], uy = sp[b + 1] - sp[a + 1], uz = sp[b + 2] - sp[a + 2], vx = sp[c] - sp[a], vy = sp[c + 1] - sp[a + 1], vz = sp[c + 2] - sp[a + 2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (const q of [a, b, c]) for (let m = 0; m < 3; m++) nrm[q + m] += n[m]; }
  const points = new Float32Array(sp.length); for (let k = 0; k < sp.length; k += 3) { const L = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]) || 1; for (let m = 0; m < 3; m++) points[k + m] = sp[k + m] + nrm[k + m] / L * 0.025; }
  // ---- the lines
  const T = new Float32Array(body), runs: { r: P3[]; rank: number }[] = [];
  let z0 = 1e9, z1 = -1e9, x1 = 0, y0 = 1e9, y1 = -1e9; for (let k = 0; k < T.length; k += 3) { x1 = Math.max(x1, Math.abs(T[k])); y0 = Math.min(y0, T[k + 1]); y1 = Math.max(y1, T[k + 1]); z0 = Math.min(z0, T[k + 2]); z1 = Math.max(z1, T[k + 2]); }
  const cut = (axis: 0 | 1 | 2, at: number, rank: number): void => {
    const segs: [P3, P3][] = [];
    for (let k = 0; k < T.length; k += 9) { const q: P3[] = []; for (let e = 0; e < 3; e++) { const a = k + e * 3, b = k + ((e + 1) % 3) * 3, da = T[a + axis] - at, db = T[b + axis] - at; if ((da < 0) === (db < 0)) continue; const t = da / (da - db); q.push([T[a] + (T[b] - T[a]) * t, T[a + 1] + (T[b + 1] - T[a + 1]) * t, T[a + 2] + (T[b + 2] - T[a + 2]) * t]); } if (q.length === 2) segs.push([q[0], q[1]]); }
    for (const r of chain(segs)) if (len(r) > 0.16) runs.push({ r: thin(r, 0.006), rank });
  };
  cut(0, 0.0013, 3); for (const f of [0.42, 0.8]) for (const s of [1, -1]) cut(0, x1 * f * s, 1.6);
  for (let z = z0 + 0.12; z < z1; z += 0.27) cut(2, z + 0.0007, 1.4);
  for (const f of [0.2, 0.42, 0.62, 0.82]) cut(1, y0 + (y1 - y0) * f, 1.5);
  { // creases: where two faces meet at a sharp angle
    const c = weld(T, 0.003), face: P3[] = [], edge = new Map<string, number[]>();
    for (let k = 0; k < c.i.length; k += 3) { const [a, b, d] = [c.i[k] * 3, c.i[k + 1] * 3, c.i[k + 2] * 3], u = [0, 1, 2].map((m) => c.p[b + m] - c.p[a + m]), v = [0, 1, 2].map((m) => c.p[d + m] - c.p[a + m]), n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1; face.push([n[0] / L, n[1] / L, n[2] / L]);
      for (let e = 0; e < 3; e++) { const p = c.i[k + e], q = c.i[k + (e + 1) % 3], key = p < q ? `${p},${q}` : `${q},${p}`; edge.get(key)?.push(k / 3) ?? edge.set(key, [k / 3]); } }
    const segs: [P3, P3][] = [], at = (i: number): P3 => [c.p[i * 3], c.p[i * 3 + 1], c.p[i * 3 + 2]];
    for (const [key, f] of edge) { if (f.length !== 2) continue; const a = face[f[0]], b = face[f[1]]; if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.72) continue; const [p, q] = key.split(',').map(Number); segs.push([at(p), at(q)]); }
    for (const r of chain(segs, 0.0031)) { const L = len(r); if (L > 0.3) runs.push({ r: thin(r, 0.007), rank: Math.min(2.4, 0.5 + L) }); }
  }
  for (const h of inp.wheels) { const side = Math.sign(h.x) || 1, x = h.x + side * h.half, ring = (r: number, n: number, xx = x): P3[] => Array.from({ length: n + 1 }, (_, i) => [xx, h.y + Math.cos(i / n * Math.PI * 2) * r, h.z + Math.sin(i / n * Math.PI * 2) * r] as P3);
    for (const [r, n] of [[h.r, 40], [h.r * 0.72, 32], [h.r * 0.2, 14]]) runs.push({ r: ring(r, n), rank: 9 }); for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; runs.push({ r: [0.2, 0.72].map((f) => [x, h.y + Math.cos(a) * h.r * f, h.z + Math.sin(a) * h.r * f] as P3), rank: 9 }); } }
  // the budget goes to what matters most: the long runs first
  runs.sort((a, b) => b.rank * Math.min(3, len(b.r)) - a.rank * Math.min(3, len(a.r))); const kept: P3[][] = []; let total = 0;
  for (const { r } of runs) { if (total + r.length - 1 > want.lines) continue; total += r.length - 1; kept.push(r); }
  // the pen: several at work, from the nose back; a long line starts early and takes its time
  const lines = new Float32Array(total * 6), when = new Float32Array(total * 2); let o = 0;
  for (const r0 of kept) { const r = r0[0][2] < r0[r0.length - 1][2] ? [...r0].reverse() : r0, L = len(r), nose = Math.max(...r.map((q) => q[2])), start = Math.min(0.74, (z1 - nose) / (z1 - z0 || 1) * 0.68 + ((o * 0.61803) % 1) * 0.06), dur = Math.min(1 - start, 0.1 + L * 0.075); let s = 0;
    for (let i = 1; i < r.length; i++) { const d = Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1], r[i][2] - r[i - 1][2]); lines.set([...r[i - 1], ...r[i]], o * 6); when[o * 2] = start + dur * s / L; s += d; when[o * 2 + 1] = start + dur * s / L; o++; } }
  return { lines, when, points, index };
}
