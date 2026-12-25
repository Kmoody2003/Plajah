// The depressed downtown freeways (tools/plan_trench.py → region/trench.json): the carriageways and ramps on their bed below the street grid, board-formed concrete retaining
// walls up to the street, Jersey barriers along the medians, and an overpass for every surface street that crosses the trench. The terrain is cut away over the trench by the
// street mask's alpha (the terrain shader discards there), so the trench is real geometry seen through a hole in the ground.
import type { HillWall } from './civil/hillWall';
import * as THREE from 'three';
import { loadTexTwin } from './texTwin';

/** es (plan_trench.py, the regional freeway): the top of the cut each side, + normal then - normal (normal = (-dz, dx)); past half + 2 it is a grass
 * embankment (1 up : 2 across) from the toe behind the barrier, else a retaining wall */
export interface TrenchLine { c: string; half: number; xz: number[][]; y: number[]; depth: number[]; es?: number[][]; regional?: boolean; /** bake_city_edges.py: how far the cut reaches on the + and - normal side, and the side the median is on */ cut?: number[][]; med?: number; /** this end meets a tunnel (plan_jefferson_tunnel.py) */ port?: 'start' | 'end' }
export interface TrenchOpts {
  lines: TrenchLine[];
  ground: (x: number, z: number) => number;          // the drawn terrain at grade
  hole: (x: number, z: number) => boolean;           // inside the cut in the ground
  walls: number[][];                                 // the rim of the cut (city_edges.json): x, z, normal to the freeway x, z, repeated
  crossings: { half: number; p: number[][]; n?: string }[];      // surface streets (centre lines, half width, name) that may cross the trench
  portals?: { x: number; z: number; tx: number; tz: number; half: number }[];   // tunnel mouths: their headwalls stand where the cut's end wall would
  hill?: HillWall; banks?: number[][];                // the circuit's embankment at the freeway's end (civil/hillWall.ts)
  laneMaterial?: THREE.Material;                     // reads aG and aDir (tsl/groundSurf.ts 'freeway')
  roadMaterial?: THREE.Material;
}
/** how deep the bed is where the cut in the ground stops (bake_city_edges.py digs only where it is deeper) */
const CUT_ENDS = 1.0, LAST_CLIMB = 70;
/**
 * The road up to the street where the cut ends. The ground is dug only where the bed is more than a metre down, so a freeway or a ramp climbing out of the
 * cut met a metre of standing ground across its lanes, with the rim's wall on it. Here the last 70 m climb that metre as well: the bed reaches the street
 * where the hole does, and past it lies just under the painted road. The depths stay as planned (they say where the hole is).
 */
export function surfaceTrenchEnds(lines: TrenchLine[], ground: (x: number, z: number) => number): TrenchLine[] {
  return lines.map((l) => {
    const n = l.xz.length, D = l.depth, y = l.y.slice(); if (!D.some((d) => d > CUT_ENDS)) return l;
    const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(l.xz[i][0] - l.xz[i - 1][0], l.xz[i][1] - l.xz[i - 1][1]));
    for (let i = 0; i < n; i++) if (D[i] <= CUT_ENDS) y[i] = Math.max(y[i], ground(l.xz[i][0], l.xz[i][1]) - 0.12);
    for (let a = 0; a < n; a++) {
      if (D[a] <= CUT_ENDS) continue;
      let b = a; while (b + 1 < n && D[b + 1] > CUT_ENDS) b++;
      const ends = [a > 0 ? a : -1, b < n - 1 ? b : -1].filter((e) => e >= 0), room = (s[b] - s[a]) / Math.max(1, ends.length);
      for (const e of ends) {
        const up = ground(l.xz[e][0], l.xz[e][1]) - 0.06 - l.y[e], L = Math.min(LAST_CLIMB, Math.max(6, room)); if (up <= 0) continue;
        for (let i = a; i <= b; i++) { const u = Math.abs(s[i] - s[e]) / L; if (u < 1) y[i] += up * (1 - u) * (1 - u) * (1 + 2 * u); }
      }
      a = b;
    }
    return { ...l, y };
  });
}
/** a solid the car can't pass (worldPhysicsProps addSolidBox): the barriers at the freeway's edges and in its median, the overpasses' piers */
export interface TrenchSolid { x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }
export interface Trench { group: THREE.Group; surfaces: THREE.Mesh[]; overpasses: number; piers: number; solids: TrenchSolid[] }

const TEX = '/games/apex/tex/';
function weatheredConcrete(color: number): THREE.MeshStandardMaterial {
  const tl = new THREE.TextureLoader();
  const t = (f: string, srgb: boolean): THREE.Texture => {
    const x = loadTexTwin(tl, TEX + f);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    x.anisotropy = 4;
    return x;
  };
  return new THREE.MeshStandardMaterial({
    color,
    map: t('bld/tex-shared-16-concrete-weathered_base.jpg', true),
    normalMap: t('bld/tex-shared-16-concrete-weathered_nrm.jpg', false),
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: t('bld/tex-shared-16-concrete-weathered_rgh.jpg', false),
    roughness: 0.92,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
}
function weatheredGirderSteel(): THREE.MeshStandardMaterial {
  const tl = new THREE.TextureLoader();
  const t = (f: string, srgb: boolean): THREE.Texture => {
    const x = loadTexTwin(tl, TEX + f);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    x.anisotropy = 4;
    return x;
  };
  return new THREE.MeshStandardMaterial({
    color: 0x4c5256,
    map: t('bld/tex-shared-14-steel-panel_base.jpg', true),
    normalMap: t('bld/tex-shared-14-steel-panel_nrm.jpg', false),
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: t('bld/tex-shared-14-steel-panel_rgh.jpg', false),
    roughness: 0.64,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
}

export function buildTrench(o: TrenchOpts): Trench {
  const group = new THREE.Group(); group.name = 'freeway-trench';
  const surfaces: THREE.Mesh[] = [];
  const asphalt = o.roadMaterial ?? new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.85 });
  const wallMat = weatheredConcrete(0xb2aea4), girderMat = weatheredGirderSteel();
  const lanes: Laid = { pos: [], g: [], dir: [], idx: [] }, floor: Laid = { pos: [], g: [], dir: [], idx: [] }, bank: Laid = { pos: [], g: [], dir: [], idx: [] }, paint = { pos: [] as number[], col: [] as number[], idx: [] as number[] };
  const side: Buf = { pos: [], uv: [], idx: [] }, mesh_: Buf = { pos: [], uv: [], idx: [] }, post: Buf = { pos: [], uv: [], idx: [] }, lens: Buf = { pos: [], uv: [], idx: [] }, lamps: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
  const wall = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  const jersey = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };                 // New Jersey barriers at the shoulders and in the median
  const solids: TrenchSolid[] = [];
  const quad = (b: typeof wall, a0: number[], a1: number[], b0: number[], b1: number[], u0: number, u1: number, vh: number): void => {
    const i = b.pos.length / 3;
    b.pos.push(...a0, ...a1, ...b0, ...b1); b.uv.push(u0, 0, u1, 0, u0, vh, u1, vh);
    b.idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  };
  const nrmOf = (l: TrenchLine, i: number): [number, number] => { const n = l.xz.length, a = l.xz[Math.max(0, i - 1)], b = l.xz[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
  const bed = bedIndex(o.lines);
  /** the rim lies across a carriageway that is up at the street there: the road goes on over it, no wall */
  const roadOut = (x: number, z: number, nx: number, nz: number, top: number): boolean => o.lines.some((l) => l.xz.some((a, i) => {
    const b = l.xz[i + 1]; if (!b || Math.abs(a[0] - x) > 40 || Math.abs(a[1] - z) > 40) return false;
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, t = ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L); if (t < 0 || t > 1 || Math.abs((dx * nx + dz * nz) / L) < 0.4) return false;
    return Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / L < l.half + (l.c === 'ramp' ? 1.35 : 2.35) && top - (l.y[i] + (l.y[i + 1] - l.y[i]) * t) < 0.9;
  }));
  // ---- the carriageways: concrete lanes, an asphalt shoulder each side, and their paint
  for (const l of o.lines) {
    const n = l.xz.length; if (n < 2) continue;
    const lift = l.c === 'ramp' ? 0.03 : 0.05, sh = l.c === 'ramp' ? 1.35 : 2.35; let dist = 0;
    const row = (i: number, off: number, y: number): number[] => { const [nx, nz] = nrmOf(l, i); return [l.xz[i][0] + nx * off, l.y[i] + y, l.xz[i][1] + nz * off]; };
    for (let i = 0; i < n - 1; i++) {
      const L = Math.hypot(l.xz[i + 1][0] - l.xz[i][0], l.xz[i + 1][1] - l.xz[i][1]); if (L < 0.01) continue;
      const ux = (l.xz[i + 1][0] - l.xz[i][0]) / L, uz = (l.xz[i + 1][1] - l.xz[i][1]) / L;
      const strip = (b: Laid, o0: number, o1: number, y0: number, y1: number, kind: number): void => laid(b, row(i, o0, y0), row(i + 1, o0, y0), row(i + 1, o1, y1), row(i, o1, y1), dist, dist + L, o0, o1, kind, ux, uz);
      strip(lanes, -l.half, l.half, lift, lift, 0);
      for (const s of [1, -1]) if (l.depth[i] > 0.6) strip(lanes, s * l.half, s * (l.half + sh), lift - 0.008, lift - 0.05, 1);
      dist += L;
    }
    // paint: yellow along the median side, white along the outside, white 3 m dashes every 12 m between lanes; none across another carriageway's mouth
    const free = (x: number, z: number): boolean => !bed.onOther(x, z, l, 0.25);
    const two = !!l.es, H = l.half, med = l.med ?? 0;
    const edges: [number, boolean][] = two ? [[H - 0.5, false], [-(H - 0.5), false], [0.95, true], [-0.95, true]] : l.c === 'ramp' ? [[H - 0.35, false], [-(H - 0.35), false]] : [[H - 0.62, med === 1], [-(H - 0.62), med === -1]];
    const dashes = two ? [5.1, -5.1] : l.c === 'ramp' ? [] : [1.83, -1.83];
    let s0 = 0;
    for (let i = 0; i < n - 1; i++) {
      const L = Math.hypot(l.xz[i + 1][0] - l.xz[i][0], l.xz[i + 1][1] - l.xz[i][1]); if (L < 0.01) continue;
      const mark = (off: number, t0: number, t1: number, w: number, yellow: boolean): void => {
        const at = (t: number, d: number): number[] => { const a = row(i, d, lift + 0.014), b = row(i + 1, d, lift + 0.014); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
        const m = at((t0 + t1) / 2, off); if (!free(m[0], m[2])) return;
        const j = paint.pos.length / 3; paint.pos.push(...at(t0, off - w / 2), ...at(t1, off - w / 2), ...at(t1, off + w / 2), ...at(t0, off + w / 2));
        for (let k = 0; k < 4; k++) paint.col.push(...(yellow ? [0.72, 0.46, 0.05] : [0.74, 0.74, 0.71])); paint.idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
      };
      for (const [off, y] of edges) for (let k = 0; k < 2; k++) mark(off, k / 2, (k + 1) / 2, 0.15, y);
      for (let d = Math.ceil((s0 - 3) / 12) * 12; d < s0 + L; d += 12) { const a = Math.max(0, d - s0), b = Math.min(L, d + 3 - s0); if (b - a > 0.05) for (const off of dashes) mark(off, a / L, b / L, 0.12, false); }
      s0 += L;
    }
  }
  // ---- the floor between and beside them: grass at the freeway's own level, wherever the ground is cut away
  {
    const C = 6, seen = new Map<string, number>(), cells = new Set<string>();
    for (const l of o.lines) l.xz.forEach((p, i) => { if (l.depth[i] <= 0.6) return; const r = Math.min(8, Math.ceil((Math.max(...(l.cut?.[i] ?? [8, 8])) + 9) / C)), cx = Math.floor(p[0] / C), cz = Math.floor(p[1] / C); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) cells.add((cx + a) + ',' + (cz + b)); });
    const vert = (gx: number, gz: number): number => { const k = gx + ',' + gz; let v = seen.get(k); if (v !== undefined) return v; const x = gx * C, z = gz * C, y = bed.y(x, z); v = Number.isNaN(y) ? -1 : floor.pos.length / 3; if (v >= 0) { floor.pos.push(x, y - 0.13, z); floor.g.push(x, z, 3); floor.dir.push(1, 0); } seen.set(k, v); return v; };
    for (const k of cells) {
      const [cx, cz] = k.split(',').map(Number); let open = false;
      for (let a = -1; a <= 5 && !open; a++) for (let b = -1; b <= 5 && !open; b++) open = o.hole((cx + a / 4) * C, (cz + b / 4) * C);
      if (!open) continue;
      const q = [vert(cx, cz), vert(cx, cz + 1), vert(cx + 1, cz + 1), vert(cx + 1, cz)]; if (q.some((v) => v < 0)) continue;
      floor.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  // ---- the grass embankments of the regional freeway
  for (const l of o.lines) if (l.es) for (const side of [1, -1]) {
    const si = side === 1 ? 0 : 1, n = l.xz.length;
    for (let i = 0; i < n - 1; i++) {
      if (Math.min(l.depth[i], l.depth[i + 1]) < 1.0 || !(l.es[i][si] > l.half + 2 || l.es[i + 1][si] > l.half + 2)) continue;
      const [n0x, n0z] = nrmOf(l, i), [n1x, n1z] = nrmOf(l, i + 1), p0 = l.xz[i], p1 = l.xz[i + 1], toe = l.half + 1.5;
      const e0 = Math.max(toe + 0.5, l.es[i][si]) + 1, e1 = Math.max(toe + 0.5, l.es[i + 1][si]) + 1;
      const t0 = [p0[0] + n0x * toe * side, p0[1] + n0z * toe * side], t1 = [p1[0] + n1x * toe * side, p1[1] + n1z * toe * side], u0 = [p0[0] + n0x * e0 * side, p0[1] + n0z * e0 * side], u1 = [p1[0] + n1x * e1 * side, p1[1] + n1z * e1 * side];
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      laid(bank, [t0[0], l.y[i] - 0.05, t0[1]], [t1[0], l.y[i + 1] - 0.05, t1[1]], [u1[0], o.ground(u1[0], u1[1]) + 0.02, u1[1]], [u0[0], o.ground(u0[0], u0[1]) + 0.02, u0[1]], 0, L, 0, e0 - toe, 3, (p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L);
    }
  }
  // ---- retaining walls along the rim of the cut: board-marked panels between fluted piers (a nod to the 1930s), a stepped coping, a concrete safety shape at the
  // foot and a chain-link fence on top
  for (const H of [...o.walls.map((w) => ({ line: w, top: null as number[] | null, murals: [] as { s0: number; s1: number }[] })), ...(o.hill ? [o.hill] : [])]) {
    const W = H.line, tops = H.top;
    const n = W.length / 4; let s = 0, nextPier = 2, run: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
    const flush = (): void => { if (run.length > 1) jerseyRun(jersey, solids, run); run = []; };
    let prev: { x: number; z: number; nx: number; nz: number; y: number; t: number; s: number } | null = null;
    for (let i = 0; i < n; i++) {
      const j = Math.min(n - 1, i + 1), Ls = Math.hypot(W[j * 4] - W[i * 4], W[j * 4 + 1] - W[i * 4 + 1]), k = i < n - 1 ? Math.max(1, Math.ceil(Ls / 4)) : 1;
      for (let q = 0; q < k; q++) {
        const f = q / k, mixv = (d: number): number => W[i * 4 + d] + (W[j * 4 + d] - W[i * 4 + d]) * f, x = mixv(0), z = mixv(1); let nx = mixv(2), nz = mixv(3); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
        if (!tops && o.portals?.some((p) => { const a = (x - p.x) * p.tx + (z - p.z) * p.tz, b = (z - p.z) * p.tx - (x - p.x) * p.tz; return a > -2.5 && a < 9 && Math.abs(b) < p.half + 1 && (a > -0.2 || -(nx * p.tx + nz * p.tz) > 0.6); })) { flush(); prev = null; continue; }
        const y = tops ? o.ground(x + nx * 1.2, z + nz * 1.2) : bed.y(x + nx * 1.2, z + nz * 1.2), t = tops ? tops[i] + (tops[j] - tops[i]) * f : o.ground(x - nx * 0.7, z - nz * 0.7) + 0.12;
        const cur: { x: number; z: number; nx: number; nz: number; y: number; t: number; s: number } = { x, z, nx, nz, y, t, s: prev ? prev.s + Math.hypot(x - prev.x, z - prev.z) : s };
        if (Number.isNaN(y) || t - y < 0.35 || (!tops && t - y < 3 && roadOut(x, z, nx, nz, t))) { flush(); prev = null; s = cur.s; continue; }
        const at = (c: typeof cur, d: number, h: number): number[] => [c.x + c.nx * d, h, c.z + c.nz * d];
        if (prev && cur.s - prev.s > 0.02 && cur.s - prev.s < 14) {
          const p = prev, u0 = p.s / 4, u1 = cur.s / 4;
          quad(wall, at(p, 0, p.y - 0.25), at(cur, 0, cur.y - 0.25), at(p, 0, p.t), at(cur, 0, cur.t), u0, u1, (p.t - p.y) / 4);
          if (tops) {
            solids.push({ x: (x + p.x) / 2 - nx * 0.35, z: (z + p.z) / 2 - nz * 0.35, hw: 0.4, hd: Math.hypot(x - p.x, z - p.z) / 2 + 0.1, rot: Math.atan2(x - p.x, z - p.z), y0: Math.min(p.y, y) - 0.5, y1: Math.max(p.t, t) + 1.9 });
            // the terrace behind the hill's wall, back to where the bank comes up through it
            const L = Math.hypot(x - p.x, z - p.z) || 1, back = (c: typeof cur, d: number): number[] => { const X = c.x - c.nx * d, Z = c.z - c.nz * d; return [X, Math.max(c.t + 0.1, o.ground(X, Z) + (d > 3 ? 0.4 : 0.1)), Z]; };
            for (let d = 0.4; d < 30; d += 2.2) laid(bank, back(p, d), back(cur, d), back(cur, d + 2.2), back(p, d + 2.2), p.s, cur.s, d, d + 2.2, 3, (x - p.x) / L, (z - p.z) / L);
          }
          // the coping, in two steps, back over the rim of the ground
          const cop = [[0, -0.42], [0.07, -0.42], [0.07, -0.2], [0.15, -0.2], [0.15, 0.16], [-0.5, 0.16], [-0.5, -0.4]];
          for (let c = 0; c < cop.length - 1; c++) quad(side, at(p, cop[c][0], p.t + cop[c][1]), at(cur, cop[c][0], cur.t + cop[c][1]), at(p, cop[c + 1][0], p.t + cop[c + 1][1]), at(cur, cop[c + 1][0], cur.t + cop[c + 1][1]), u0, u1, 0.1);
          if (p.t - p.y > 2) {
            quad(mesh_, at(p, -0.2, p.t + 0.16), at(cur, -0.2, cur.t + 0.16), at(p, -0.2, p.t + 1.96), at(cur, -0.2, cur.t + 1.96), p.s, cur.s, 1.8);
            for (const h of [0.2, 1.96]) quad(post, at(p, -0.2, p.t + h - 0.02), at(cur, -0.2, cur.t + h - 0.02), at(p, -0.2, p.t + h + 0.02), at(cur, -0.2, cur.t + h + 0.02), 0, 1, 1);
          }
          for (let d = Math.ceil(p.s / 3) * 3; d < cur.s; d += 3) { const g = (d - p.s) / (cur.s - p.s), px = p.x + (x - p.x) * g - nx * 0.2, pz = p.z + (z - p.z) * g - nz * 0.2, pt = p.t + (t - p.t) * g; if (pt - y > 2) box(post, px, pz, nx, nz, 0.03, 0.03, pt + 0.1, pt + 2.0); }
          while (nextPier < cur.s) {
            const g = Math.max(0, (nextPier - p.s) / (cur.s - p.s)), px = p.x + (x - p.x) * g, pz = p.z + (z - p.z) * g, pt = p.t + (t - p.t) * g, py = p.y + (y - p.y) * g; nextPier += 7.5;
            const ps = nextPier - 7.5; if (pt - py < 2.4 || H.murals.some((m) => ps > m.s0 - 0.8 && ps < m.s1 + 0.8)) continue;
            box(side, px + nx * 0.05, pz + nz * 0.05, nx, nz, 0.09, 0.44, py - 0.2, pt - 0.42);
            for (const w of [-0.26, 0, 0.26]) box(side, px + nx * 0.16 - nz * w, pz + nz * 0.16 + nx * w, nx, nz, 0.05, 0.07, py + 1.1, pt - 0.42);
            box(side, px + nx * 0.1, pz + nz * 0.1, nx, nz, 0.14, 0.52, pt - 0.62, pt - 0.2);
          }
        }
        if (!tops && t - y > 1.2 && !bed.onOther(x + nx * 0.4, z + nz * 0.4, null, 0.2)) run.push({ x: x + nx * 0.34, z: z + nz * 0.34, y: y + 0.0, nx, nz }); else flush();
        prev = cur; s = cur.s;
      }
    }
    flush();
  }
  for (const [x, z, C, a, b, c, d] of o.banks ?? []) laid(bank, [x, a + 0.25, z], [x, b + 0.25, z + C], [x + C, c + 0.25, z + C], [x + C, d + 0.25, z], z, z + C, x, x + C, 3, 1, 0);
  // ---- the median: a safety barrier at the inside shoulder of each direction, with twin lights standing behind one of them
  for (const l of o.lines) {
    if (l.es || l.c !== 'freeway' || !l.med) continue;
    const off = l.med * (l.half + 2.05); let run: { x: number; z: number; y: number; nx: number; nz: number }[] = [], d = 0;
    const flush = (): void => { if (run.length > 2) jerseyRun(jersey, solids, run); run = []; };
    for (let i = 0; i < l.xz.length; i++) {
      if (i) d += Math.hypot(l.xz[i][0] - l.xz[i - 1][0], l.xz[i][1] - l.xz[i - 1][1]);
      const [nx, nz] = nrmOf(l, i), x = l.xz[i][0] + nx * off, z = l.xz[i][1] + nz * off, reach = l.cut?.[i][l.med === 1 ? 0 : 1] ?? 0;
      if (l.depth[i] <= 0.6 || reach < l.half + 3.4 || bed.onOther(x, z, l, 1.0)) { flush(); continue; }
      run.push({ x, z, y: l.y[i] + 0.0, nx, nz });
      if (l.med === 1 && l.depth[i] > 3 && i % 9 === 4) lamps.push({ x: x + nx * 0.7, z: z + nz * 0.7, y: l.y[i], nx, nz });
    }
    flush();
  }
  for (const p of lamps) {
    box(post, p.x, p.z, p.nx, p.nz, 0.28, 0.28, p.y - 0.4, p.y + 0.75); box(post, p.x, p.z, p.nx, p.nz, 0.08, 0.08, p.y + 0.7, p.y + 10.6);
    for (const s of [1, -1]) { const ax = p.x + p.nx * 1.2 * s, az = p.z + p.nz * 1.2 * s; box(post, ax, az, p.nx, p.nz, 1.2, 0.04, p.y + 10.45, p.y + 10.53); box(post, p.x + p.nx * 2.5 * s, p.z + p.nz * 2.5 * s, p.nx, p.nz, 0.36, 0.15, p.y + 10.42, p.y + 10.56); box(lens, p.x + p.nx * 2.5 * s, p.z + p.nz * 2.5 * s, p.nx, p.nz, 0.28, 0.11, p.y + 10.395, p.y + 10.42); }
    solids.push({ x: p.x, z: p.z, hw: 0.3, hd: 0.3, rot: Math.atan2(p.nx, p.nz), y0: p.y - 0.5, y1: p.y + 10 });
  }
  // the barriers along the regional freeway: a New Jersey barrier at each shoulder (between the carriageway and the wall or the embankment's toe) and
  // down the median between the two directions, each solid to the car
  for (const l of o.lines) {
    if (!l.es) continue;
    const n = l.xz.length;
    const nrm = (i: number): [number, number] => { const a = l.xz[Math.max(0, i - 1)], b = l.xz[Math.min(n - 1, i + 1)]; const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
    for (const off of [l.half + 1.1, 0, -(l.half + 1.1)]) {
      let run: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
      const flush = (): void => { if (run.length > 1) jerseyRun(jersey, solids, run); run = []; };
      for (let i = 0; i < n; i++) {
        if (l.depth[i] <= 0.6) { flush(); continue; }
        const [nx, nz] = nrm(i);
        run.push({ x: l.xz[i][0] + nx * off, z: l.xz[i][1] + nz * off, y: l.y[i] + 0.05, nx, nz });
      }
      flush();
    }
  }
  const mesh = (b: { pos: number[]; uv: number[]; idx: number[] }, m: THREE.Material, name: string): THREE.Mesh | null => {
    if (!b.idx.length) return null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setIndex(b.idx); g.computeVertexNormals();
    const me = new THREE.Mesh(g, m); me.name = name; me.receiveShadow = true; group.add(me); return me;
  };
  const lay = (b: Laid, name: string): THREE.Mesh | null => {
    if (!b.idx.length) return null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('aG', new THREE.Float32BufferAttribute(b.g, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(b.dir, 2)); g.setIndex(b.idx); g.computeVertexNormals();
    const c = new Float32Array(b.pos.length); for (let i = 0; i < c.length / 3; i++) c.set(b.g[i * 3 + 2] === 3 ? [0.3, 0.38, 0.17] : b.g[i * 3 + 2] === 1 ? [0.2, 0.2, 0.21] : [0.5, 0.49, 0.46], i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const me = new THREE.Mesh(g, laneMat); me.name = name; me.receiveShadow = true; group.add(me); return me;
  };
  const laneMat = o.laneMaterial ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  for (const m of [lay(lanes, 'trench-bed'), lay(floor, 'trench-floor')]) if (m) surfaces.push(m);
  lay(bank, 'trench-embankments');
  if (paint.idx.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(paint.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(paint.col, 3)); g.setIndex(paint.idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.name = 'trench-paint'; m.receiveShadow = true; group.add(m);
  }
  const wm = mesh(wall, wallMat, 'trench-walls'); if (wm) wm.castShadow = true;
  const jm = mesh(jersey, weatheredConcrete(0xc6c1b7), 'trench-barriers'); if (jm) jm.castShadow = true;

  // overpasses: every surface street over the cut, a deck at street level with weathered steel girder fascia + concrete parapets
  const ov = { pos: [] as number[], uv: [] as number[], idx: [] as number[] }, steelSide = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  let overpasses = 0, piers = 0; const names: { n: string; a: number[]; b: number[] }[] = [];
  for (const s of o.crossings) {
    const pts: number[][] = [];
    for (let i = 0; i < s.p.length - 1; i++) { const a = s.p[i], b = s.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 2)); for (let j = 0; j < k; j++) pts.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    pts.push(s.p[s.p.length - 1]);
    let i = 0;
    while (i < pts.length) {
      if (!o.hole(pts[i][0], pts[i][1])) { i++; continue; }
      const a = Math.max(0, i - 2); while (i < pts.length && o.hole(pts[i][0], pts[i][1])) i++;
      const b = Math.min(pts.length - 1, i + 1);
      if (b - a < 3) continue;
      overpasses++;
      const ya = o.ground(pts[a][0], pts[a][1]) + 0.12, yb = o.ground(pts[b][0], pts[b][1]) + 0.12;
      const w = s.half + 2.0;                                  // carriageway + sidewalks
      let dist = 0; const base = ov.pos.length / 3;
      const prev: number[][] = [];
      for (let k = a; k <= b; k++) {
        const t = (k - a) / (b - a), y = ya + (yb - ya) * t;
        const q0 = pts[Math.max(a, k - 1)], q1 = pts[Math.min(b, k + 1)];
        const dx = q1[0] - q0[0], dz = q1[1] - q0[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        if (k > a) dist += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        ov.pos.push(pts[k][0] + nx * w, y, pts[k][1] + nz * w, pts[k][0] - nx * w, y, pts[k][1] - nz * w); ov.uv.push(0.5 - w / s.half / 2, dist / 8, 0.5 + w / s.half / 2, dist / 8);
        prev.push([pts[k][0] + nx * w, pts[k][1] + nz * w, pts[k][0] - nx * w, pts[k][1] - nz * w, y]);
      }
      for (let k = 0; k < b - a; k++) { const q = base + k * 2; ov.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      // weathered steel plate-girder fascia (-1.45..0.0) + concrete safety parapet (0.0..1.05) on both edges
      for (let k = 0; k < prev.length - 1; k++) {
        const A = prev[k], B = prev[k + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
        for (const [ox, oz, bx, bz] of [[A[0], A[1], B[0], B[1]], [A[2], A[3], B[2], B[3]]]) {
          quad(steelSide, [ox, A[4] - 1.45, oz], [bx, B[4] - 1.45, bz], [ox, A[4] + 0.02, oz], [bx, B[4] + 0.02, bz], 0, len / 4, 0.36);
          quad(side, [ox, A[4] + 0.02, oz], [bx, B[4] + 0.02, bz], [ox, A[4] + 1.05, oz], [bx, B[4] + 1.05, bz], 0, len / 4, 0.28);
          // the walk behind its curb, the parapet's thickness, and the fence every freeway overpass carries
          const cx = (A[0] + A[2]) / 2, cz = (A[1] + A[3]) / 2, ex = (B[0] + B[2]) / 2, ez = (B[1] + B[3]) / 2, inn = (x: number, z: number, mx: number, mz: number, d: number): [number, number] => { const q = d / w; return [x + (mx - x) * q, z + (mz - z) * q]; };
          const a1 = inn(ox, oz, cx, cz, 0.28), b1 = inn(bx, bz, ex, ez, 0.28), a2 = inn(ox, oz, cx, cz, 2.0), b2 = inn(bx, bz, ex, ez, 2.0);
          quad(side, [ox, A[4] + 1.05, oz], [bx, B[4] + 1.05, bz], [a1[0], A[4] + 1.05, a1[1]], [b1[0], B[4] + 1.05, b1[1]], 0, len / 4, 0.07);
          quad(side, [a1[0], A[4] + 0.02, a1[1]], [b1[0], B[4] + 0.02, b1[1]], [a1[0], A[4] + 1.05, a1[1]], [b1[0], B[4] + 1.05, b1[1]], 0, len / 4, 0.28);
          quad(side, [a1[0], A[4] + 0.17, a1[1]], [b1[0], B[4] + 0.17, b1[1]], [a2[0], A[4] + 0.17, a2[1]], [b2[0], B[4] + 0.17, b2[1]], 0, len / 4, 0.43);
          quad(side, [a2[0], A[4], a2[1]], [b2[0], B[4], b2[1]], [a2[0], A[4] + 0.17, a2[1]], [b2[0], B[4] + 0.17, b2[1]], 0, len / 4, 0.04);
          const f0 = inn(ox, oz, cx, cz, 0.14), f1 = inn(bx, bz, ex, ez, 0.14); quad(mesh_, [f0[0], A[4] + 1.05, f0[1]], [f1[0], B[4] + 1.05, f1[1]], [f0[0], A[4] + 2.6, f0[1]], [f1[0], B[4] + 2.6, f1[1]], k * 2, k * 2 + len, 1.55);
          if (k % 2 === 0) box(post, f0[0], f0[1], 1, 0, 0.03, 0.03, A[4] + 1.0, A[4] + 2.62);
        }
      }
      // soffit (the underside you see from the freeway)
      for (let k = 0; k < prev.length - 1; k++) { const A = prev[k], B = prev[k + 1]; const y0 = A[4] - 0.4, y1 = B[4] - 0.4; quad(side, [A[0], y0, A[1]], [B[0], y1, B[1]], [A[2], y0, A[3]], [B[2], y1, B[3]], 0, 1, 1);
        const ng = Math.max(3, Math.round(w / 1.2));                                     // the girders under it
        for (let g = 1; g < ng; g++) { const f = g / ng, p = [A[0] + (A[2] - A[0]) * f, A[1] + (A[3] - A[1]) * f], q = [B[0] + (B[2] - B[0]) * f, B[1] + (B[3] - B[1]) * f], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; if (L > 0.05) { box(steelSide, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (q[0] - p[0]) / L, (q[1] - p[1]) / L, L / 2 + 0.02, 0.012, Math.min(y0, y1) - 0.92, Math.max(y0, y1)); box(steelSide, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (q[0] - p[0]) / L, (q[1] - p[1]) / L, L / 2 + 0.02, 0.17, Math.min(y0, y1) - 0.98, Math.min(y0, y1) - 0.92); } }
      }
      if (s.n && !/\b[IM] \d|Service/.test(s.n)) names.push({ n: s.n, a: prev[Math.floor((prev.length - 1) / 2)], b: prev[Math.floor((prev.length - 1) / 2) + 1] ?? prev[prev.length - 1] });
      // pier bents, as Detroit's 1950s girder overpasses stand: one in the median, and one at each embankment's toe (a wall side carries the girders on
      // the wall); each a cap beam under the girders on three columns down to the bed
      for (const l of o.lines) {
        if (!l.es && !l.med) continue;
        const lines: { off: number; si: number }[] = l.es ? [{ off: 0, si: -1 }, { off: l.half + 2.4, si: 0 }, { off: -(l.half + 2.4), si: 1 }] : [{ off: l.med! * (l.half + 3.1), si: -2 }];
        const ln = l.xz.length;
        const lnrm = (i: number): [number, number] => { const p = l.xz[Math.max(0, i - 1)], q = l.xz[Math.min(ln - 1, i + 1)]; const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
        for (const { off, si } of lines) {
          for (let i = 0; i < ln - 1; i++) {
            if (Math.min(l.depth[i], l.depth[i + 1]) < 5) continue;
            if (si >= 0 && !(l.es![i][si] > l.half + 2)) continue;                 // a wall side: no pier
            if (si === -2 && !((l.cut?.[i][l.med === 1 ? 0 : 1] ?? 0) > l.half + 5)) continue;   // no median there
            const [n0x, n0z] = lnrm(i), [n1x, n1z] = lnrm(i + 1);
            const c0 = [l.xz[i][0] + n0x * off, l.xz[i][1] + n0z * off], c1 = [l.xz[i + 1][0] + n1x * off, l.xz[i + 1][1] + n1z * off];
            if (Math.max(Math.abs(c0[0] - pts[a][0]), Math.abs(c0[1] - pts[a][1])) > 200) continue;
            for (let k = a; k < b; k++) {
              const h = segHit(pts[k], pts[k + 1], c0, c1);
              if (!h) continue;
              const px = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * h.t, pz = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * h.t;
              const yd = ya + (yb - ya) * ((k - a + h.t) / (b - a)), yBed = l.y[i] + (l.y[i + 1] - l.y[i]) * h.u;
              const dx = pts[k + 1][0] - pts[k][0], dz = pts[k + 1][1] - pts[k][1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;   // along the deck
              const capTop = yd - 1.4, capBot = capTop - 1.0;
              if (capBot - yBed < 2 || (si === -2 && bed.onOther(px, pz, l, 1.6))) continue;
              box(side, px, pz, ux, uz, 0.6, w, capBot, capTop);                         // cap beam across the deck's width
              for (const cw of [-w * 0.62, 0, w * 0.62]) {
                const cx = px - uz * cw, cz = pz + ux * cw;
                box(side, cx, cz, ux, uz, 0.45, 0.45, yBed - 0.3, capBot);
                solids.push({ x: cx, z: cz, hw: 0.5, hd: 0.5, rot: Math.atan2(ux, uz), y0: yBed - 0.5, y1: capBot });
              }
              piers++;
            }
          }
        }
      }
    }
  }
  const ovMesh = mesh(ov, asphalt, 'overpass-decks'); if (ovMesh) { surfaces.push(ovMesh); ovMesh.castShadow = true; }
  const sm = mesh(side, wallMat, 'overpass-structure'); if (sm) sm.castShadow = true;
  const gsm = mesh(steelSide, girderMat, 'overpass-steel-girders'); if (gsm) gsm.castShadow = true;
  const fm = mesh(mesh_, chainLink(), 'trench-fence'); if (fm) { fm.receiveShadow = false; fm.renderOrder = 3; }
  mesh(post, new THREE.MeshStandardMaterial({ color: 0x8d9294, metalness: 0.75, roughness: 0.5, side: THREE.DoubleSide }), 'trench-steel');
  mesh(lens, new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffe2b0, emissiveIntensity: 1.6, side: THREE.DoubleSide }), 'trench-lamps');
  const signs = nameSigns(names); if (signs) group.add(signs);
  return { group, surfaces, overpasses, piers, solids };
}

/** where segment ab crosses segment cd: t along ab, u along cd */
function segHit(a: number[], b: number[], c: number[], d: number[]): { t: number; u: number } | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}
type Buf = { pos: number[]; uv: number[]; idx: number[] };
function face(b: Buf, p: number[][]): void {
  const i = b.pos.length / 3;
  for (const q of p) b.pos.push(q[0], q[1], q[2]);
  b.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  b.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
}
/** a box centred on (x, z): `hl` half length along (ux, uz), `hw` half width across it, from y0 up to y1 (each face its own vertices, so it shades flat) */
function box(b: Buf, x: number, z: number, ux: number, uz: number, hl: number, hw: number, y0: number, y1: number): void {
  const vx = -uz, vz = ux;
  const c = (sl: number, sw: number, y: number): number[] => [x + ux * hl * sl + vx * hw * sw, y, z + uz * hl * sl + vz * hw * sw];
  const P = [c(-1, -1, y0), c(1, -1, y0), c(1, 1, y0), c(-1, 1, y0), c(-1, -1, y1), c(1, -1, y1), c(1, 1, y1), c(-1, 1, y1)];
  face(b, [P[0], P[1], P[5], P[4]]); face(b, [P[1], P[2], P[6], P[5]]); face(b, [P[2], P[3], P[7], P[6]]);
  face(b, [P[3], P[0], P[4], P[7]]); face(b, [P[4], P[5], P[6], P[7]]);
}
/** the New Jersey barrier's profile (81 cm tall, 61 cm at the foot, 15 cm at the top: 8 cm upright, the 55 degree lower face, the near-upright upper face) */
const NJ: [number, number][] = [[-0.305, 0], [-0.305, 0.076], [-0.127, 0.33], [-0.076, 0.81], [0.076, 0.81], [0.127, 0.33], [0.305, 0.076], [0.305, 0]];
/** a barrier swept along a run of points (each with its across-direction), and a solid box per segment for the car */
function jerseyRun(b: Buf, solids: TrenchSolid[], run: { x: number; z: number; y: number; nx: number; nz: number }[]): void {
  let dist = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const p = run[i], q = run[i + 1], L = Math.hypot(q.x - p.x, q.z - p.z);
    if (L < 0.01) continue;
    for (let k = 0; k < NJ.length - 1; k++) {
      const [a0, h0] = NJ[k], [a1, h1] = NJ[k + 1];
      const v = (r: typeof p, a: number, h: number): number[] => [r.x + r.nx * a, r.y + h, r.z + r.nz * a];
      const j = b.pos.length / 3;
      for (const vv of [v(p, a0, h0), v(q, a0, h0), v(p, a1, h1), v(q, a1, h1)]) b.pos.push(vv[0], vv[1], vv[2]);
      b.uv.push(dist / 4, h0, (dist + L) / 4, h0, dist / 4, h1, (dist + L) / 4, h1);
      b.idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
    dist += L;
    solids.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, hw: 0.32, hd: L / 2 + 0.05, rot: Math.atan2(q.x - p.x, q.z - p.z), y0: Math.min(p.y, q.y) - 0.5, y1: Math.max(p.y, q.y) + 0.85 });
  }
}

/** quads laid along a line, for the ground materials: aG = metres along, across, and the kind of surface; aDir = the line's direction */
interface Laid { pos: number[]; g: number[]; dir: number[]; idx: number[] }
function laid(b: Laid, a0: number[], b0: number[], b1: number[], a1: number[], s0: number, s1: number, v0: number, v1: number, kind: number, ux: number, uz: number): void {
  const j = b.pos.length / 3; b.pos.push(...a0, ...b0, ...b1, ...a1); b.g.push(s0, v0, kind, s1, v0, kind, s1, v1, kind, s0, v1, kind); for (let k = 0; k < 4; k++) b.dir.push(ux, uz); b.idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
}
/** the level of the freeway's floor anywhere in the cut, and whether a point lies on some other line's carriageway */
export function bedIndex(lines: TrenchLine[]): { y: (x: number, z: number) => number; onOther: (x: number, z: number, me: TrenchLine | null, pad: number) => boolean } {
  const C = 24, h = new Map<string, { l: TrenchLine; i: number }[]>();
  for (const l of lines) l.xz.forEach((p, i) => { if (l.depth[i] <= 0.3) return; const k = Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C); let a = h.get(k); if (!a) h.set(k, (a = [])); a.push({ l, i }); });
  const near = (x: number, z: number, r: number, f: (l: TrenchLine, i: number, d2: number) => void): void => { const R = Math.ceil(r / C), cx = Math.floor(x / C), cz = Math.floor(z / C); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const q of h.get((cx + a) + ',' + (cz + b)) ?? []) { const p = q.l.xz[q.i], d2 = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d2 < r * r) f(q.l, q.i, d2); } };
  return {
    y: (x, z) => {
      let w = 0, y = 0, rw = 0, ry = 0, low = Infinity;
      near(x, z, 46, (l, i, d2) => { const k = 1 / (d2 + 16) ** 2; if (l.c === 'freeway') { w += k; y += l.y[i] * k; } else { rw += k; ry += l.y[i] * k; } if (d2 < (l.half + 4) ** 2) low = Math.min(low, l.y[i]); });
      const v = w > 0 ? y / w : rw > 0 ? ry / rw : NaN; return Math.min(v, low);                  // never above a carriageway beside it
    },
    onOther: (x, z, me, pad) => {
      let hit = false;
      near(x, z, 18, (l, i) => {
        if (hit || l === me) return; const a = l.xz[i];
        for (const j of [i - 1, i + 1]) { const b = l.xz[j]; if (!b) continue; const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = ((x - a[0]) * dx + (z - a[1]) * dz) / L2; if (t < 0 || t > 1) continue; if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < l.half + pad) hit = true; }
      });
      return hit;
    },
  };
}
/** a chain-link fence: 50 mm diamonds of galvanised wire, one metre to a picture */
function chainLink(): THREE.Material {
  if (typeof document === 'undefined') return new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.3 });
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; g.strokeStyle = '#c4c9cb'; g.lineWidth = 3.2; const n = 12, d = 512 / n;
  for (let i = -n; i <= 2 * n; i++) { g.beginPath(); g.moveTo(i * d, 0); g.lineTo(i * d + 512, 512); g.stroke(); g.beginPath(); g.moveTo(i * d, 0); g.lineTo(i * d - 512, 512); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, metalness: 0.55, roughness: 0.55, side: THREE.DoubleSide });
}
/** the cross street's name on each overpass, green and white, facing both ways */
function nameSigns(list: { n: string; a: number[]; b: number[] }[]): THREE.Mesh | null {
  const uniq = [...new Set(list.map((q) => q.n))].slice(0, 64); if (!uniq.length || typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64 * uniq.length; const g = c.getContext('2d')!;
  uniq.forEach((n, i) => { const y = i * 64; g.fillStyle = '#0b5a37'; g.fillRect(0, y, 1024, 64); g.strokeStyle = '#eef2ee'; g.lineWidth = 3; g.strokeRect(5, y + 5, 1014, 54); g.fillStyle = '#f2f5f2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 40px "Overpass", "Arial Narrow", Arial, sans-serif'; g.fillText(n, 512, y + 34, 960); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const q of list) {
    const r = uniq.indexOf(q.n); if (r < 0) continue; const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, W = 3.4, v1 = 1 - r / uniq.length, v0 = 1 - (r + 1) / uniq.length;
    for (const [e, s] of [[0, 1], [2, -1]] as const) {                                         // each fascia, read from the freeway on that side
      const ox = q.a[e] - q.a[2 - e], oz = q.a[e + 1] - q.a[3 - e], ol = Math.hypot(ox, oz) || 1, nx = ox / ol, nz = oz / ol, X = q.a[e] + nx * 0.06, Z = q.a[e + 1] + nz * 0.06, rx = nz, rz = -nx, y = q.a[4] + 0.12, j = pos.length / 3; void s; void ux; void uz;
      pos.push(X - rx * W, y, Z - rz * W, X + rx * W, y, Z + rz * W, X + rx * W, y + 0.43 * 1.0, Z + rz * W, X - rx * W, y + 0.43, Z - rz * W); uv.push(0, v0, 1, v0, 1, v1, 0, v1); idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
    }
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setIndex(idx); G.computeVertexNormals();
  const m = new THREE.Mesh(G, new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.1, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.06 })); m.name = 'overpass-names'; return m;
}
