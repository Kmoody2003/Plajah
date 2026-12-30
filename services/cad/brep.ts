// Finds the true shape behind triangles: flat faces, round walls, cones, balls and rings, with the real edges between
// them. Our parts are drawn with every corner exactly on the true surface, so nothing is guessed there: a wall of many
// equal strips round one axis is a cylinder. Anything that does not fit stays as the flat pieces it was drawn with.

import { type V3, add, across, cross, dot, len, scale, sub, unit } from './asm/math';

export type Surf = { k: 'plane'; o: V3; z: V3 } | { k: 'cylinder'; o: V3; z: V3; r: number } | { k: 'cone'; /** the tip */ o: V3; /** the way it widens */ z: V3; half: number } | { k: 'sphere'; o: V3; z: V3; r: number } | { k: 'torus'; o: V3; z: V3; R: number; r: number };
/** An arc runs counter-clockwise about z. It is a whole circle when it starts where it ends. */
export type Curve = { k: 'line' } | { k: 'arc'; o: V3; z: V3; r: number };
export interface BEdge { a: number; b: number; c: Curve }
export interface BFace { s: Surf; /** The surface's own outward side is the outside of the part. */ out: boolean; loops: Array<Array<[edge: number, forward: boolean]>>; outer: number; /** One of the flat pieces of something rounder. */ rough: boolean }
export interface BShell { v: V3[]; edges: BEdge[]; faces: BFace[]; closed: boolean; volume: number; lo: V3; hi: V3 }

/** Steps wider than this are corners, not roundness: a 16-sided ring counts as round, a hexagon does not. */
const STEP = 23.5 * Math.PI / 180, LEAST = 4;
interface Band { s: Surf; facets: number[]; full: boolean; /** Outline as [distance from the axis, height], for whole rings. */ line: Array<[number, number]>; dead?: boolean }

export function findFaces(P: ArrayLike<number>, I: ArrayLike<number>): BShell[] {
  let size = 0; for (let i = 0; i < P.length; i++) size = Math.max(size, Math.abs(P[i])); const exact = !(P instanceof Float32Array), tol = exact ? Math.max(1e-7, size * 1e-9) : Math.max(1e-5, size * 1e-6), flat = tol * 3;
  // ── Corners that are the same place become one ──
  const V: V3[] = [], cell = new Map<string, number[]>(), id = new Int32Array(P.length / 3), w = tol * 2;
  for (let i = 0; i < id.length; i++) {
    const p: V3 = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], g = p.map(v => Math.floor(v / w)); let at = -1;
    for (let c = 0; c < 27 && at < 0; c++) { const n = c ? c : 13, k = c === 13 ? 0 : n, l = cell.get(`${g[0] + k % 3 - 1},${g[1] + Math.floor(k / 3) % 3 - 1},${g[2] + Math.floor(k / 9) - 1}`); if (l) for (const v of l) if (len(sub(V[v], p)) <= tol) { at = v; break; } }
    if (at < 0) { at = V.length; V.push(p); const k = g.join(); (cell.get(k) ?? cell.set(k, []).get(k)!).push(at); } id[i] = at;
  }
  const T: number[] = []; for (let t = 0; t + 2 < I.length; t += 3) { const [a, b, c] = [id[I[t]], id[I[t + 1]], id[I[t + 2]]]; if (a !== b && b !== c && c !== a) T.push(a, b, c); }
  const n = T.length / 3, big = V.length, from = new Map<number, number[]>(), mate = new Int32Array(n * 3).fill(-1), N: V3[] = [], area = new Float64Array(n);
  for (let e = 0; e < n * 3; e++) { const k = T[e] * big + T[e - e % 3 + (e + 1) % 3]; (from.get(k) ?? from.set(k, []).get(k)!).push(e); }
  for (let e = 0; e < n * 3; e++) { if (mate[e] >= 0) continue; const l = from.get(T[e - e % 3 + (e + 1) % 3] * big + T[e]), m = l?.find(x => mate[x] < 0); if (m !== undefined) { mate[e] = m; mate[m] = e; } }
  for (let t = 0; t < n; t++) { const a = V[T[3 * t]], m = cross(sub(V[T[3 * t + 1]], a), sub(V[T[3 * t + 2]], a)), l = len(m); area[t] = l / 2; N.push(l > 0 ? scale(m, 1 / l) : [0, 0, 0]); }
  // ── Flat pieces ──
  const of = new Int32Array(n).fill(-1), order = Array.from({ length: n }, (_, i) => i).sort((a, b) => area[b] - area[a]), pieces: Array<{ z: V3; o: V3; tris: number[] }> = [], thin = (t: number) => { const [a, b, c] = [V[T[3 * t]], V[T[3 * t + 1]], V[T[3 * t + 2]]], l = Math.max(len(sub(a, b)), len(sub(b, c)), len(sub(c, a))); return area[t] * 2 / l < flat; };
  for (const s of order) {
    if (of[s] >= 0) continue; const f = pieces.length, z = N[s], o = V[T[3 * s]], go = [s], tris: number[] = []; of[s] = f;
    while (go.length) { const t = go.pop()!; tris.push(t); for (let e = 3 * t; e < 3 * t + 3; e++) { const m = mate[e]; if (m < 0) continue; const u = Math.floor(m / 3); if (of[u] >= 0) continue; const far = V[T[u * 3 + (m + 2) % 3]]; if (Math.abs(dot(sub(far, o), z)) <= flat && (thin(u) || dot(N[u], z) > 0.99999)) { of[u] = f; go.push(u); } } }
    pieces.push({ z, o, tris });
  }
  // ── The sides of each piece: straight runs shared with one neighbour ──
  interface Edge2 { a: number; b: number; to: number }
  const sides: Edge2[][] = pieces.map((p, f) => {
    const next = new Map<number, { b: number; to: number }>(); let twice = false; for (const t of p.tris) for (let e = 3 * t; e < 3 * t + 3; e++) { const to = mate[e] < 0 ? -1 : of[Math.floor(mate[e] / 3)]; if (to === f) continue; if (next.has(T[e])) twice = true; next.set(T[e], { b: T[3 * t + (e + 1) % 3], to }); }
    if (twice || next.size < 3 || next.size > 400) return []; const first = next.keys().next().value!, loop: Edge2[] = []; let at = first; do { const q = next.get(at); if (!q || loop.length > next.size) return []; loop.push({ a: at, b: q.b, to: q.to }); at = q.b; } while (at !== first); if (loop.length !== next.size) return [];
    const same = (x: Edge2, y: Edge2) => x.to === y.to && len(cross(unit(sub(V[x.b], V[x.a])), sub(V[y.b], V[x.a]))) < flat; let k = 0; while (k < loop.length && same(loop[(k + loop.length - 1) % loop.length], loop[k])) k++; const out: Edge2[] = [];
    for (let i = 0; i < loop.length; i++) { const e = loop[(k + i) % loop.length], l = out[out.length - 1]; if (l && same(l, e)) l.b = e.b; else out.push({ ...e }); } return out;
  });
  const soft = (f: number, g: number) => { if (g < 0) return false; const c = dot(pieces[f].z, pieces[g].z); return c > Math.cos(STEP) && c < 1 - 1e-9; };
  // ── Bands: equal strips round one axis ──
  const bandOf = new Int32Array(pieces.length).fill(-1), bands: Band[] = [];
  const facing = (f: number, s: Edge2): Edge2[] => sides[f].filter(q => q !== s && (sides[f].length === 3 ? q.to !== s.to && (q.a === s.b || q.b === s.a) : q.a !== s.b && q.b !== s.a && q.a !== s.a)), back = (f: number, g: number, s: Edge2) => sides[g].find(q => q.to === f && (q.a === s.b || q.b === s.a || len(cross(unit(sub(V[s.b], V[s.a])), sub(V[q.a], V[s.a]))) < flat));
  const axisOf = (g: Edge2[]): Surf | null => { // three straight lines on it say what it is
    const d = g.map(e => sub(V[e.b], V[e.a])), l = d.map(len), u = d.map((v, i) => scale(v, 1 / l[i])); for (let i = 1; i < 3; i++) if (dot(u[i], u[0]) < 0) u[i] = scale(u[i], -1); const p = g.map(e => V[e.a]), bent = Math.max(len(cross(u[0], u[1])), len(cross(u[1], u[2]))), small = tol / Math.min(...l);
    if (bent < small * 8 + 1e-9) { const z = u[l.indexOf(Math.max(...l))], q = p.map(v => sub(v, scale(z, dot(v, z)))), a = sub(q[1], q[0]), b = sub(q[2], q[0]), c = cross(a, b), k = 2 * dot(c, c); if (len(c) < 1e-14) return null; const o = add(q[0], scale(add(scale(cross(c, a), dot(b, b)), scale(cross(b, c), dot(a, a))), 1 / k)); return { k: 'cylinder', o, z, r: len(sub(q[0], o)) }; }
    const x = cross(u[0], u[2]), xx = dot(x, x); if (xx < 1e-12) return null; const s = dot(cross(sub(p[2], p[0]), u[2]), x) / xx, tip = add(p[0], u[0], s), ray = g.map((e, i) => { const m = scale(add(V[e.a], V[e.b]), 0.5); return dot(sub(m, tip), u[i]) < 0 ? scale(u[i], -1) : u[i]; }), c = cross(sub(ray[1], ray[0]), sub(ray[2], ray[0])); if (len(c) < 1e-14) return null; let z = unit(c), h = dot(z, ray[0]); if (h < 0) { z = scale(z, -1); h = -h; } if (h < 1e-4 || h > 1 - 1e-9) return null; return { k: 'cone', o: tip, z, half: Math.acos(h) };
  };
  const rh = (s: Surf, p: V3): [number, number] => { const d = sub(p, s.o), h = dot(d, s.z); return [len(sub(d, scale(s.z, h))), h]; };
  const on = (s: Surf, p: V3, slack = 1) => { const [r, h] = rh(s, p), t = tol * 8 * slack; return s.k === 'plane' ? Math.abs(h) < t : s.k === 'cylinder' ? Math.abs(r - s.r) < t : s.k === 'cone' ? Math.abs(r * Math.cos(s.half) - h * Math.sin(s.half)) < t : s.k === 'sphere' ? Math.abs(Math.hypot(r, h) - s.r) < t : Math.abs(Math.hypot(r - s.R, h) - s.r) < t; };
  const turn = (s: Surf, a: V3, b: V3) => { const f = (p: V3) => { const d = sub(p, s.o); return sub(d, scale(s.z, dot(d, s.z))); }, x = f(a), y = f(b); return Math.atan2(dot(cross(x, y), s.z), dot(x, y)); };
  const straight = (s: Surf, e: Edge2) => { const d = sub(V[e.b], V[e.a]); return s.k === 'cylinder' ? len(cross(d, s.z)) < flat * 4 : s.k === 'cone' && len(cross(unit(d), sub(V[len(sub(V[e.a], s.o)) > len(sub(V[e.b], s.o)) ? e.a : e.b], s.o))) < flat * 8; };
  const wide = (s: Surf, e: Edge2) => (rh(s, V[e.a])[0] > rh(s, V[e.b])[0] ? V[e.a] : V[e.b]);
  const byArea = pieces.map((_, i) => i).filter(f => sides[f].length >= 3 && sides[f].length <= 40);
  for (const f of byArea) {
    if (bandOf[f] >= 0) continue; let best: Band | null = null;
    for (const s2 of sides[f]) { if (!soft(f, s2.to) || bandOf[s2.to] >= 0) continue;
      for (const s1 of facing(f, s2)) { const g = s2.to, in2 = back(f, g, s2); if (!in2) continue;
        for (const s3 of facing(g, in2)) {
          const s = axisOf([s1, s2, s3]); if (!s || !straight(s, s1) || !straight(s, s2) || !straight(s, s3)) continue; const step = turn(s, wide(s, s1), wide(s, s2)), R = Math.max(rh(s, wide(s, s2))[0], 1e-9), slack = tol * 10 / R + 1e-6; if (!on(s, V[s1.a]) || !on(s, V[s3.b]) || !on(s, V[s2.a]) || Math.abs(step) > STEP || Math.abs(turn(s, wide(s, s2), wide(s, s3)) - step) > slack) continue;
          const list = [f], used = new Set([f]); let full = false; const go = (f0: number, s0: Edge2, dir: number) => { let at = f0, out = s0; for (;;) { const nx = out.to; if (nx === f && used.size > 2) { full = true; return; } if (nx < 0 || used.has(nx) || bandOf[nx] >= 0 || !soft(at, nx)) return; const inn = back(at, nx, out); if (!inn) return; const o2 = facing(nx, inn).find(q => on(s, V[q.a]) && on(s, V[q.b]) && Math.abs(turn(s, wide(s, inn), wide(s, q)) - step * dir) < slack && straight(s, q)); if (!o2) { // the last strip may be cut short where a flat side begins
            const last = facing(nx, inn).find(q => on(s, V[q.a]) && on(s, V[q.b]) && straight(s, q)), part = last ? turn(s, wide(s, inn), wide(s, last)) / (step * dir) : 0; if (last && part > 0.001 && part < 1) { used.add(nx); list.push(nx); } return; } used.add(nx); list.push(nx); at = nx; out = o2; } };
          go(f, s2, 1); if (!full) go(f, s1, -1); if (list.length >= LEAST && (!best || list.length > best.facets.length)) best = { s, facets: list, full, line: [] };
        } } }
    if (best) { const b = bands.length; bands.push(best); for (const x of best.facets) bandOf[x] = b; }
  }
  // A steadier axis for whole rings: the middle of the ring itself.
  for (const b of bands) if (b.full && b.s.k !== 'plane') { const pts = new Map<string, V3[]>(); for (const f of b.facets) for (const e of sides[f]) { const [r, h] = rh(b.s, V[e.a]); if (r < tol * 8) continue; const k = `${Math.round(h / (tol * 40))}`; (pts.get(k) ?? pts.set(k, []).get(k)!).push(V[e.a]); } b.line = [...pts.values()].map((l): [number, number] => rh(b.s, l[0])); const hs = b.line.map(q => q[1]), lo = b.line[hs.indexOf(Math.min(...hs))], hi = b.line[hs.indexOf(Math.max(...hs))]; const tip = b.facets.some(f => sides[f].length === 3); b.line = tip && b.s.k === 'cone' ? [[0, 0], hi] : [lo, hi]; }
  // ── Rings of cones whose outline is an arc are really a ball or a ring ──
  { const touch = bands.map((b, i) => { const s = new Set<number>(); for (const f of b.facets) for (const e of sides[f]) if (e.to >= 0 && bandOf[e.to] >= 0 && bandOf[e.to] !== i) s.add(bandOf[e.to]); return s; }), done = new Set<number>(), count = bands.length;
    const outline = (b: Band, s: Surf): Array<[number, number]> => { const k = dot(b.s.z, s.z) > 0 ? 1 : -1, base = dot(sub(b.s.o, s.o), s.z); return b.line.map(([r, h]) => [r, base + k * h]); }, near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol * 60;
    const coaxial = (a: Surf, b: Surf) => len(cross(a.z, b.z)) < 2e-5 && len(cross(sub(b.o, a.o), a.z)) < tol * 40;
    for (let i = 0; i < count; i++) { if (done.has(i) || !bands[i].full) continue; const s = bands[i].s; let chain: Array<{ b: number; p: [number, number]; q: [number, number] }> = [], loop = false; { const [p, q] = outline(bands[i], s); chain = [{ b: i, p, q }]; } const seen = new Set([i]);
      const grow = () => { const end = chain[chain.length - 1]; for (const j of touch[end.b]) { if (seen.has(j) || !bands[j].full || !coaxial(s, bands[j].s)) { if (j === chain[0].b && chain.length > 3 && near(end.q, chain[0].p)) loop = true; continue; } const [p, q] = outline(bands[j], s), l = near(p, end.q) ? { b: j, p, q } : near(q, end.q) ? { b: j, p: q, q: p } : null; if (l && l.p[0] > tol * 8) { seen.add(j); chain.push(l); return true; } } return false; };
      while (grow()); if (!loop) { chain = chain.reverse().map(c => ({ b: c.b, p: c.q, q: c.p })); while (grow()); } for (const c of chain) done.add(c.b); if (chain.length < LEAST) continue;
      const ang = (c: { p: number[]; q: number[] }) => Math.atan2(c.q[1] - c.p[1], c.q[0] - c.p[0]), L = (c: { p: number[]; q: number[] }) => Math.hypot(c.q[0] - c.p[0], c.q[1] - c.p[1]), m = chain.length, d = (a: number) => a - 2 * Math.PI * Math.round(a / 2 / Math.PI), off = 0; let at = off;
      while (at < m) { const step = d(ang(chain[(at + 1) % m]) - ang(chain[at])); let k = 1; if (Math.abs(step) > 1e-4 && Math.abs(step) < STEP) while (at + k < m && Math.abs(d(ang(chain[at + k]) - ang(chain[at + k - 1])) - step) < 1e-4 + tol * 30 / L(chain[at]) && Math.abs(L(chain[at + k]) - L(chain[at])) < tol * 60) k++;
        if (k >= LEAST) { const run = chain.slice(at, at + k), l = L(run[0]), r = l / 2 / Math.sin(Math.abs(step) / 2), a = ang(run[0]) + step / 2 - step, nx = [-Math.sin(ang(run[0])), Math.cos(ang(run[0]))], sg = Math.sign(step), hgt = r * Math.cos(step / 2), c = [(run[0].p[0] + run[0].q[0]) / 2 + nx[0] * sg * hgt, (run[0].p[1] + run[0].q[1]) / 2 + nx[1] * sg * hgt]; void a;
          const okay = [run[0].p, ...run.map(x => x.q)].every(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) < tol * 80), o = add(s.o, s.z, c[1]), surf: Surf | null = Math.abs(c[0]) < tol * 80 ? { k: 'sphere', o, z: s.z, r } : c[0] > r ? { k: 'torus', o, z: s.z, R: c[0], r } : null;
          if (okay && surf) { const nb = bands.length; bands.push({ s: surf, facets: run.flatMap(x => bands[x.b].facets), full: true, line: [run[0].p, ...run.map(x => x.q)].map(p => [p[0], p[1] - c[1]]) }); for (const x of run) { for (const f of bands[x.b].facets) bandOf[f] = nb; bands[x.b].dead = true; } } }
        at += k; } } }
  // ── Edges and faces. A round face whose edge is not a circle or a straight line of its own goes back to flat pieces. ──
  const parts: number[][] = []; { const seen = new Uint8Array(n); for (let t = 0; t < n; t++) { if (seen[t]) continue; const go = [t], l: number[] = []; seen[t] = 1; while (go.length) { const x = go.pop()!; l.push(x); for (let e = 3 * x; e < 3 * x + 3; e++) if (mate[e] >= 0) { const u = Math.floor(mate[e] / 3); if (!seen[u]) { seen[u] = 1; go.push(u); } } } parts.push(l); } }
  const canon = (z: V3): V3 => { const k = z.findIndex(v => Math.abs(v) > 1e-3); return z[k] < 0 ? scale(z, -1) : z; }, snap = (z: V3): V3 => unit(z.map(v => (Math.abs(v) < 1e-7 ? 0 : v)) as V3);
  const build = (tris: number[]): BShell => {
    const region = (t: number) => (bandOf[of[t]] >= 0 ? pieces.length + bandOf[of[t]] : of[t]), surf = (r: number): Surf => (r < pieces.length ? { k: 'plane', o: pieces[r].o, z: pieces[r].z } : bands[r - pieces.length].s), drop = (r: number) => { for (const f of bands[r - pieces.length].facets) bandOf[f] = -1; };
    for (;;) {
      const v: V3[] = [], vid = new Map<number, number>(), vert = (i: number) => { let q = vid.get(i); if (q === undefined) { q = v.push(V[i]) - 1; vid.set(i, q); } return q; }, edges: BEdge[] = [], loops = new Map<number, Array<[number, boolean]>>(), give = (r: number, e: [number, boolean]) => { if (r >= 0) (loops.get(r) ?? loops.set(r, []).get(r)!).push(e); };
      // Boundary steps, and the corners where more than two faces meet.
      const start = new Map<number, number[]>(), pairs = new Map<number, Set<string>>(), degree = new Map<number, number>(), todo: number[] = []; let closed = true;
      const pair = (e: number) => { const a = region(Math.floor(e / 3)), b = mate[e] < 0 ? -1 : region(Math.floor(mate[e] / 3)); return [a, b] as const; }, endOf = (e: number) => T[e - e % 3 + (e + 1) % 3];
      for (const t of tris) for (let e = 3 * t; e < 3 * t + 3; e++) { const [a, b] = pair(e); if (b < 0) closed = false; if (a === b || (a < b)) continue; todo.push(e); const key = `${a},${b}`; for (const x of [T[e], endOf(e)]) { (pairs.get(x) ?? pairs.set(x, new Set()).get(x)!).add(key); degree.set(x, (degree.get(x) ?? 0) + 1); } (start.get(T[e]) ?? start.set(T[e], []).get(T[e])!).push(e); }
      const corner = (x: number) => degree.get(x) !== 2 || pairs.get(x)!.size !== 1, used = new Set<number>(); let bad = -1;
      const follow = (e: number) => { const [a, b] = pair(e), out = [e]; used.add(e); for (;;) { const x = endOf(out[out.length - 1]); if (corner(x)) break; const nx = start.get(x)?.find(q => !used.has(q) && pair(q)[0] === a && pair(q)[1] === b); if (nx === undefined) break; used.add(nx); out.push(nx); } return out; };
      const chain = (l: number[]) => {
        const [a, b] = pair(l[0]), pts = [T[l[0]], ...l.map(endOf)], loop = pts[0] === pts[pts.length - 1], round = [a, b].filter(r => r >= pieces.length), P0 = pts.map(i => V[i]);
        for (const r of round) { const s = surf(r), q = P0.map(p => rh(s, p)), t = tol * 60; if (q[0][0] < t || q.some(([x, h]) => Math.abs(x - q[0][0]) > t || Math.abs(h - q[0][1]) > t)) continue; let sum = 0; for (let i = 0; i + 1 < P0.length; i++) sum += turn(s, P0[i], P0[i + 1]);
          const z = snap(canon(s.z)), way = (sum > 0) === (dot(z, s.z) > 0), o = add(s.o, s.z, q.reduce((m, x) => m + x[1], 0) / q.length), R = q.reduce((m, x) => m + x[0], 0) / q.length; if (loop && Math.abs(Math.abs(sum) - 2 * Math.PI) > 1e-3) continue; const c: Curve = { k: 'arc', o, z, r: R };
          const e = loop ? (() => { const at = v.push(add(o, across(z), R)) - 1; return edges.push({ a: at, b: at, c }) - 1; })() : edges.push(way ? { a: vert(pts[0]), b: vert(pts[pts.length - 1]), c } : { a: vert(pts[pts.length - 1]), b: vert(pts[0]), c }) - 1; give(a, [e, way]); give(b, [e, !way]); return; }
        // Straight runs.
        let i = 0; const m = pts.length - 1; let shift = 0; const bend = (x: number, y: number, z: number) => len(cross(unit(sub(V[y], V[x])), sub(V[z], V[y]))) > flat; if (loop) { while (shift < m && !bend(pts[(shift + m - 1) % m], pts[shift % m], pts[(shift + 1) % m])) shift++; }
        const ring = loop ? Array.from({ length: m + 1 }, (_, k) => pts[(k + shift) % m]) : pts;
        while (i < m) { let k = i + 1; while (k < m && len(cross(unit(sub(V[ring[k]], V[ring[i]])), sub(V[ring[k + 1]], V[ring[i]]))) <= flat) k++; const A = V[ring[i]], B = V[ring[k]]; for (const r of round) { const s = surf(r), d = sub(B, A), fine = s.k === 'cylinder' ? len(cross(d, s.z)) < tol * 60 && on(s, A, 8) : s.k === 'cone' ? on(s, A, 8) && on(s, B, 8) && len(cross(unit(d), sub(A, s.o))) < tol * 60 : false; if (!fine && bad < 0) bad = r; } const e = edges.push({ a: vert(ring[i]), b: vert(ring[k]), c: { k: 'line' } }) - 1; give(a, [e, true]); give(b, [e, false]); i = k; }
      };
      for (const e of todo) if (!used.has(e) && corner(T[e])) chain(follow(e)); for (const e of todo) if (!used.has(e)) chain(follow(e)); if (bad >= 0) { drop(bad); continue; }
      const faces: BFace[] = [], regions = new Map<number, number>(); for (const t of tris) { const r = region(t); if (!regions.has(r) || area[t] > area[regions.get(r)!]) regions.set(r, t); }
      const ends = (q: [number, boolean]) => (q[1] ? [edges[q[0]].a, edges[q[0]].b] : [edges[q[0]].b, edges[q[0]].a]);
      for (const [r, t] of regions) {
        const s = surf(r), pool = loops.get(r) ?? [], out: Array<Array<[number, boolean]>> = [], byStart = new Map<number, Array<[number, boolean]>>(); for (const q of pool) { const k = ends(q)[0]; (byStart.get(k) ?? byStart.set(k, []).get(k)!).push(q); }
        for (const q of pool) { const k = ends(q)[0]; if (!byStart.get(k)?.includes(q)) continue; const l: Array<[number, boolean]> = []; let at = k; do { const nx: [number, boolean] | undefined = byStart.get(at)?.shift(); if (!nx) break; l.push(nx); at = ends(nx)[1]; } while (at !== k); out.push(l); }
        const mid = scale(add(add(V[T[3 * t]], V[T[3 * t + 1]]), V[T[3 * t + 2]]), 1 / 3), d = sub(mid, s.o), radial = sub(d, scale(s.z, dot(d, s.z)));
        if (s.k === 'plane') { let outer = 0, most = -1; out.forEach((l, i) => { let A: V3 = [0, 0, 0]; const o = v[ends(l[0])[0]]; for (const q of l) { const [a, b] = ends(q), c = edges[q[0]].c; if (a !== b) A = add(A, cross(sub(v[a], o), sub(v[b], o)), 0.5); if (c.k === 'arc') { const full = a === b, x = sub(v[edges[q[0]].a], c.o), y = sub(v[edges[q[0]].b], c.o); let an = full ? 2 * Math.PI : Math.atan2(dot(cross(x, y), c.z), dot(x, y)); if (an <= 0) an += 2 * Math.PI; A = add(A, c.z, (q[1] ? 1 : -1) * c.r * c.r * (full ? Math.PI : (an - Math.sin(an)) / 2)); } } const ar = Math.abs(dot(A, s.z)); if (ar > most) { most = ar; outer = i; } }); const rough = sides[r].some(e => soft(r, e.to) && bandOf[e.to] < 0); faces.push({ s, out: true, loops: out, outer, rough }); continue; }
        const b = bands[r - pieces.length], whole = out.filter(l => l.length === 1 && ends(l[0])[0] === ends(l[0])[1]), other = out.filter(l => !whole.includes(l)); let okay = true;
        const outward = s.k === 'torus' ? sub(d, scale(unit(radial), s.R)) : s.k === 'sphere' ? d : radial, face: BFace = { s, out: dot(outward, N[t]) > 0, loops: out, outer: 0, rough: false }, X = across(snap(canon(s.z))), at = (q: [number, number]): V3 => add(add(s.o, X, q[0]), s.z, q[1]), oneV = (q: [number, number]) => v.push(at(q)) - 1;
        const seam = (from: [number, number], to: [number, number], a: number, c: number): [number, boolean] => { if (s.k === 'cylinder' || s.k === 'cone') return [edges.push({ a, b: c, c: { k: 'line' } }) - 1, true]; const R = s.k === 'torus' ? s.R : 0, y = cross(X, s.z), o = add(s.o, X, R), list = b.line, flip = Math.hypot(list[0][0] - from[0], list[0][1] - from[1]) > Math.hypot(list[0][0] - to[0], list[0][1] - to[1]), p = flip ? [...list].reverse() : list, g = (q: number[]) => Math.atan2(q[1], q[0] - R), st = g(p[1]) - g(p[0]), ccw = st - 2 * Math.PI * Math.round(st / 2 / Math.PI) > 0, z = scale(y, -1); return ccw ? [edges.push({ a, b: c, c: { k: 'arc', o, z, r: s.r } }) - 1, true] : [edges.push({ a: c, b: a, c: { k: 'arc', o, z, r: s.r } }) - 1, false]; };
        const back = (q: [number, boolean]): [number, boolean] => [q[0], !q[1]], lev = (l: Array<[number, boolean]>) => rh(s, v[ends(l[0])[0]]);
        if (b.full && whole.length === 2 && !other.length) { const [p, q] = whole, k = seam(lev(p), lev(q), ends(p[0])[0], ends(q[0])[0]); face.loops = [[p[0], k, q[0], back(k)]]; }
        else if (b.full && whole.length === 1 && !other.length && (s.k === 'cone' || s.k === 'sphere')) { const p = whole[0], me = lev(p), a = b.line[0], z = b.line[b.line.length - 1], tip = a[0] < z[0] ? a : z; if (tip[0] > tol * 60) okay = false; else { const e = oneV([0, tip[1]]), k = seam(me, tip, ends(p[0])[0], e); face.loops = [[p[0], k, back(k)]]; } }
        else if (b.full && !out.length && s.k === 'sphere') { const a = b.line[0], z = b.line[b.line.length - 1], k = seam(a, z, oneV([0, a[1]]), oneV([0, z[1]])); face.loops = [[k, back(k)]]; }
        else if (b.full && !out.length && s.k === 'torus') { const o = oneV([s.R + s.r, 0]), big2: [number, boolean] = [edges.push({ a: o, b: o, c: { k: 'arc', o: s.o, z: s.z, r: s.R + s.r } }) - 1, true], sm: [number, boolean] = [edges.push({ a: o, b: o, c: { k: 'arc', o: add(s.o, X, s.R), z: cross(X, s.z).map(x => -x) as V3, r: s.r } }) - 1, true]; face.loops = [face.out ? [big2, sm, back(big2), back(sm)] : [sm, big2, back(sm), back(big2)]]; }
        else if (whole.length || out.length !== 1 || b.full) okay = false;
        if (!okay) { bad = r; break; } faces.push(face);
      }
      if (bad >= 0) { drop(bad); continue; }
      let volume = 0; const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]; for (const t of tris) { const [a, b, c] = [V[T[3 * t]], V[T[3 * t + 1]], V[T[3 * t + 2]]]; volume += dot(a, cross(b, c)) / 6; for (const p of [a, b, c]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }
      return { v, edges, faces, closed, volume, lo, hi };
    }
  };
  return parts.map(build);
}
