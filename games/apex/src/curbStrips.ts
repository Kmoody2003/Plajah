// The geometry of the city's curbs and sidewalks (cityCurbs.ts puts it on screen). No three.js here: the game thread, the World Compiler and the level worker share it.
import { boundsOf, normalsOf, type MeshBounds } from '../../../playkit/world/compiler/bakedMesh';
import type { Block } from '../../../playkit/world/compiler/blockCodec';

export interface CurbLine { /** 0 downtown, 1 neighbourhood */ z: number; /** x, z, normal to the sidewalk x, z, ramp 0..1, repeated */ p: number[] }
export interface CurbOpts {
  ground: (x: number, z: number) => number;
  /** how far back from its line the curb stands here (the race circuit's barriers own some edges), or null where there is none */
  shift: (x: number, z: number, nx: number, nz: number, tx: number, tz: number) => number | null;
}
/** what a vertex is made of (aG.z): concrete slab, curb and gutter, tactile panel, grass */
export const SLAB = 0, CURB = 1, DOMES = 2, GRASS = 3;
export const H = 0.152, TOP = 0.15, GUTTER = 0.45, STEP = 5, CHUNK = 300;
/** bands back from the curb face: [from, to, slabs across]; downtown 6 ft slabs, the neighbourhoods' 5 ft walk behind its grass */
const DOWNTOWN = { walk: [TOP, 3.81], slab: 1.83 }, HOOD = { walk: [1.98, 3.5], slab: 1.52 };
const RAMP_IN = 1.5;

export interface CurbBuf { pos: number[]; uv: number[]; g: number[]; dir: number[]; idx: number[] }
/** a place along a curb line: where it stands, which way the sidewalk lies, how far the curb is down (a ramp), the distance along the line, and the ground's height
 *  at the curb face (y), the gutter's edge (gG), the middle of the walk (gM), its back edge (gW) and just behind it (gE) */
export interface St { x: number; z: number; nx: number; nz: number; h: number; s: number; y: number; ok?: boolean; gG?: number; gM?: number; gW?: number; gE?: number }
const at = (S: St, d: number): [number, number] => [S.x + S.nx * d, S.z + S.nz * d];
const bands = (zone: number): typeof DOWNTOWN => (zone === 0 ? DOWNTOWN : HOOD);
function measure(S: St, zone: number, ground: CurbOpts['ground']): void {
  if (S.gG !== undefined) return; const w1 = bands(zone).walk[1];
  S.gG = ground(...at(S, -GUTTER)); S.gW = ground(...at(S, w1)); S.gM = ground(...at(S, (TOP + w1) / 2)); S.gE = ground(...at(S, w1 + 0.02));
}

/** `chunks`: the pieces so far, when the lines come a batch at a time; `seen`: told of every length of curb laid (the World Compiler keeps them) */
export function buildCurbBuffers(lines: CurbLine[], o: CurbOpts, chunks = new Map<string, CurbBuf>(), seen?: (zone: number, A: St, B: St) => void): { chunks: Map<string, CurbBuf>; metres: number; ramps: number } {
  let metres = 0, ramps = 0;
  for (const L of lines) {
    const p = L.p, n = p.length / 5, st: St[] = []; if (n < 2) continue;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const a = i * 5, b = Math.min(n - 1, i + 1) * 5, len = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]), k = i < n - 1 ? Math.max(1, Math.ceil(len / STEP)) : 1;
      const q = Math.max(0, i - 1) * 5, tx0 = p[b] - p[i < n - 1 ? a : q], tz0 = p[b + 1] - p[(i < n - 1 ? a : q) + 1], tl = Math.hypot(tx0, tz0) || 1;
      for (let j = 0; j < k; j++) {
        const t = j / k, x = p[a] + (p[b] - p[a]) * t, z = p[a + 1] + (p[b + 1] - p[a + 1]) * t;
        let nx = p[a + 2] + (p[b + 2] - p[a + 2]) * t, nz = p[a + 3] + (p[b + 3] - p[a + 3]) * t; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
        const sh = o.shift(x, z, nx, nz, tx0 / tl, tz0 / tl), X = x + nx * (sh ?? 0), Z = z + nz * (sh ?? 0);
        st.push({ x: X, z: Z, nx, nz, h: p[a + 4] + (p[b + 4] - p[a + 4]) * t, s: s + len * t, y: sh === null ? 0 : o.ground(X, Z), ok: sh !== null });
      }
      s += i < n - 1 ? len : 0;
    }
    for (let i = 0; i < st.length - 1; i++) {
      const A = st[i], B = st[i + 1], len = Math.hypot(B.x - A.x, B.z - A.z);
      if (!A.ok || !B.ok || len < 0.02 || len > STEP * 3 || Math.abs(B.y - A.y) / len > 0.24) continue;     // a bank no city lays a sidewalk on
      metres += len; measure(A, L.z, o.ground); measure(B, L.z, o.ground); layCurb(chunks, L.z, A, B); seen?.(L.z, A, B);
      if (A.h > 0.97 && B.h > 0.97 && st[i - 1] && st[i - 1].h <= 0.97) ramps++;
    }
  }
  return { chunks, metres, ramps };
}
/** the gutter, curb, walk and back edge between two measured places */
export function layCurb(chunks: Map<string, CurbBuf>, zone: number, A: St, B: St): void {
  const D = bands(zone), scale = 1.7 / D.slab, len = Math.hypot(B.x - A.x, B.z - A.z);        // the sidewalk picture's joints are 1.7 m apart: stretch metres to slabs
  const key = Math.floor(A.x / CHUNK) + ',' + Math.floor(A.z / CHUNK); let b = chunks.get(key); if (!b) chunks.set(key, (b = { pos: [], uv: [], g: [], dir: [], idx: [] }));
  const ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
  /** one strip between two distances from the curb face, with its height at each end and side */
  const strip = (d0: number, d1: number, yA0: number, yA1: number, yB0: number, yB1: number, kind: number, v0: number, v1: number, k = 1): void => {
    const a0 = at(A, d0), a1 = at(A, d1), b0 = at(B, d0); let b1 = at(B, d1), ya = yA1, a1u = a1;
    if ((b1[0] - a1[0]) * ux + (b1[1] - a1[1]) * uz < 0) { const m: [number, number] = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2]; a1u = m; b1 = m; ya = yB1 = (yA1 + yB1) / 2; }   // inside a sharp corner the back edges would cross: meet in a point
    const q = b!.pos.length / 3;
    b!.pos.push(a0[0], yA0, a0[1], b0[0], yB0, b0[1], b1[0], yB1, b1[1], a1u[0], ya, a1u[1]);
    for (const [sv, v] of [[A.s, v0], [B.s, v0], [B.s, v1], [A.s, v1]]) { b!.g.push(sv * k, v * k, kind); b!.uv.push(sv * k / 3.4, v * k / 3.4); b!.dir.push(ux, uz); }
    b!.idx.push(q, q + 1, q + 2, q, q + 2, q + 3);
  };
  const hA = H * (1 - A.h * 0.96), hB = H * (1 - B.h * 0.96);                               // the curb comes down at a ramp
  const gA = A.gG! + 0.018, gB = B.gG! + 0.018, fA = A.y + 0.012, fB = B.y + 0.012;
  strip(-GUTTER, 0, gA, fA, gB, fB, CURB, 0.55, 1.0);
  strip(0, 0.012, fA - 0.03, fA + hA, fB - 0.03, fB + hB, CURB, 0.4, 0.4 + H); strip(0.012, TOP, fA + hA, fA + hA, fB + hB, fB + hB, CURB, 0.6, 0.6 + TOP);
  const [w0, w1] = D.walk, back = (S: St, f: number): number => {
    // the back edge clears the ground there and half way, so a bank behind the walk never comes up through the slab
    const g = Math.max(S.gW! + 0.09, f + H + (S.gM! + 0.05 - f - H) * 2);
    return Math.max(f + H - 0.2, Math.min(f + H + 0.8, g));
  };
  const yA = back(A, fA), yB = back(B, fB), on = (S: St, y: number, f: number, d: number): number => f + H + (y - f - H) * Math.max(0, (d - TOP) / (w1 - TOP));   // the cross slope from the curb to the back edge
  const ramp = A.h > 0.01 || B.h > 0.01;
  if (ramp) {
    // the ramp (or its flare): from the lowered curb up to the walk, concrete right across, whatever lies either side of it
    strip(TOP, TOP + RAMP_IN, fA + hA, on(A, yA, fA, TOP + RAMP_IN), fB + hB, on(B, yB, fB, TOP + RAMP_IN), SLAB, 0, RAMP_IN, 1.7 / RAMP_IN);
    if (A.h > 0.97 && B.h > 0.97) {
      const up = (S: St, f: number, h: number, y: number, d: number): number => f + h + (on(S, y, f, TOP + RAMP_IN) - f - h) * (d - TOP) / RAMP_IN + 0.012;
      strip(0.22, 0.83, up(A, fA, hA, yA, 0.22), up(A, fA, hA, yA, 0.83), up(B, fB, hB, yB, 0.22), up(B, fB, hB, yB, 0.83), DOMES, 0, 0.61);
    }
    strip(TOP + RAMP_IN, w1, on(A, yA, fA, TOP + RAMP_IN), yA, on(B, yB, fB, TOP + RAMP_IN), yB, SLAB, TOP + RAMP_IN - w0, w1 - w0, scale);
  } else {
    if (zone === 1) strip(TOP, w0, fA + H - 0.025, on(A, yA, fA, w0) - 0.025, fB + H - 0.025, on(B, yB, fB, w0) - 0.025, GRASS, TOP, w0);
    strip(w0, w1, on(A, yA, fA, w0), yA, on(B, yB, fB, w0), yB, SLAB, 0, w1 - w0, scale);
  }
  const eA = A.gE! - 0.05, eB = B.gE! - 0.05;
  if (yA - eA > 0.02 || yB - eB > 0.02) strip(w1, w1 + 0.01, yA, Math.min(yA, eA), yB, Math.min(yB, eB), CURB, 0.3, 0.45);     // the slab's back edge, down to the ground
}

/** what the Plajah renderer takes for a curb: metres along and across the line in uv, what the vertex is made of in aux, the line's direction in the colour */
export interface CurbLook { uvs: Float32Array; aux: Float32Array; colors: Float32Array }
export function curbLook(G: ArrayLike<number>, D: ArrayLike<number>): CurbLook {
  const n = G.length / 3, uvs = new Float32Array(n * 2), aux = new Float32Array(n), colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { uvs[i * 2] = G[i * 3]; uvs[i * 2 + 1] = G[i * 3 + 1]; aux[i] = G[i * 3 + 2]; const l = Math.hypot(D[i * 2], D[i * 2 + 1]) || 1; colors[i * 3] = D[i * 2] / l * 0.5 + 0.5; colors[i * 3 + 1] = D[i * 2 + 1] / l * 0.5 + 0.5; }
  return { uvs, aux, colors };
}
/** the plain material's colours; the node material reads aG */
export function curbColours(g: ArrayLike<number>): Float32Array {
  const c = new Float32Array(g.length); for (let i = 0; i < c.length / 3; i++) { const kd = g[i * 3 + 2], t = kd === DOMES ? [0.55, 0.2, 0.15] : kd === GRASS ? [0.3, 0.38, 0.17] : kd === CURB ? [0.72, 0.71, 0.68] : [0.8, 0.79, 0.76]; c.set(t, i * 3); } return c;
}

// ---------- compiled (playkit/world/compiler) ----------
export const KERB_TABLES = { places: ['x', 'z', 'nx', 'nz', 'h', 's', 'y', 'gG', 'gM', 'gW', 'gE', 'zone', 'join'] };
const mm = (v: number): number => (Math.round(v * 1000) || 0) / 1000;
/** gathers what buildCurbBuffers lays (its `seen`), by cell: the places of each line in order, `join` = curb from this place to the next. Heights and places to the millimetre */
export function kerbKeeper(cell: number): { seen: (zone: number, A: St, B: St) => void; cells: Record<string, { places: number[][] }> } {
  const cells: Record<string, { places: number[][] }> = {}, last = new Map<string, St>();
  const row = (S: St, zone: number, join: number): number[] => [mm(S.x), mm(S.z), Math.fround(S.nx), Math.fround(S.nz), mm(S.h), mm(S.s), mm(S.y), mm(S.gG!), mm(S.gM!), mm(S.gW!), mm(S.gE!), zone, join];
  return { cells, seen: (zone, A, B) => {
    const id = Math.floor(mm(A.x) / cell) + ',' + Math.floor(mm(A.z) / cell), rows = (cells[id] ??= { places: [] }).places;
    if (last.get(id) === A) rows[rows.length - 1][12] = 1; else rows.push(row(A, zone, 1));
    rows.push(row(B, zone, 0)); last.set(id, B);
  } };
}
export interface MadeKerb extends MeshBounds { key: string; position: Float32Array; normal: Float32Array; aG: Float32Array; aDir: Float32Array; index: Uint32Array; look?: CurbLook; /** for a plain material */ uv?: Float32Array; colour?: Float32Array }
/** `plain`: with the texture coordinates and colours a plain material reads; `look`: with what the Plajah renderer takes */
export interface KerbSpec { plain?: boolean; look?: boolean }
/** the level worker's side: a cell's places to its finished chunks */
export function makeKerbs(b: Block, spec: unknown): { made: MadeKerb[]; hand: ArrayBuffer[] } {
  const c = b.places.columns, chunks = new Map<string, CurbBuf>(), { plain, look } = (spec ?? {}) as KerbSpec;
  const st = (i: number): St => ({ x: c.x[i], z: c.z[i], nx: c.nx[i], nz: c.nz[i], h: c.h[i], s: c.s[i], y: c.y[i], gG: c.gG[i], gM: c.gM[i], gW: c.gW[i], gE: c.gE[i] });
  for (let i = 0; i < b.places.count - 1; i++) if (c.join[i]) layCurb(chunks, c.zone[i], st(i), st(i + 1));
  const made = [...chunks].map(([key, q]): MadeKerb => {
    const position = Float32Array.from(q.pos), index = Uint32Array.from(q.idx), aG = Float32Array.from(q.g), aDir = Float32Array.from(q.dir);
    return { key, position, normal: normalsOf(position, index), aG, aDir, index, ...(plain ? { uv: Float32Array.from(q.uv), colour: curbColours(aG) } : {}), ...(look ? { look: curbLook(aG, aDir) } : {}), ...boundsOf(position) };
  });
  const hand: ArrayBuffer[] = []; for (const m of made) for (const a of [m.position, m.normal, m.aG, m.aDir, m.index, m.uv, m.colour, m.look?.uvs, m.look?.aux, m.look?.colors]) if (a) hand.push(a.buffer as ArrayBuffer);
  return { made, hand };
}
