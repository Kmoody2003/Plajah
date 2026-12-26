// The city's curbs and sidewalks, laid out the way American streets are (tools/bake_city_edges.py, region/city_edges.json): a concrete gutter pan and a 6 inch curb along
// the exact edge of the carriageway with true corner radii, then
//   downtown        two rows of 6 ft slabs from the curb back
//   neighbourhoods  a grass strip, then a 5 ft walk, one slab wide
// The joints run square to the street, and at every corner a ramp with a red tactile panel comes down to the gutter.
import * as THREE from 'three';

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
interface St { x: number; z: number; nx: number; nz: number; h: number; s: number; y: number; ok: boolean }

/** `chunks`: the pieces so far, when the lines come a batch at a time */
export function buildCurbBuffers(lines: CurbLine[], o: CurbOpts, chunks = new Map<string, CurbBuf>()): { chunks: Map<string, CurbBuf>; metres: number; ramps: number } {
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
    const D = L.z === 0 ? DOWNTOWN : HOOD, scale = 1.7 / D.slab;                              // the sidewalk picture's joints are 1.7 m apart: stretch metres to slabs
    for (let i = 0; i < st.length - 1; i++) {
      const A = st[i], B = st[i + 1], len = Math.hypot(B.x - A.x, B.z - A.z);
      if (!A.ok || !B.ok || len < 0.02 || len > STEP * 3 || Math.abs(B.y - A.y) / len > 0.24) continue;     // a bank no city lays a sidewalk on
      metres += len;
      const key = Math.floor(A.x / CHUNK) + ',' + Math.floor(A.z / CHUNK); let b = chunks.get(key); if (!b) chunks.set(key, (b = { pos: [], uv: [], g: [], dir: [], idx: [] }));
      const ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
      const at = (S: St, d: number): [number, number] => [S.x + S.nx * d, S.z + S.nz * d];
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
      const gA = o.ground(...at(A, -GUTTER)) + 0.018, gB = o.ground(...at(B, -GUTTER)) + 0.018, fA = A.y + 0.012, fB = B.y + 0.012;
      strip(-GUTTER, 0, gA, fA, gB, fB, CURB, 0.55, 1.0);
      strip(0, 0.012, fA - 0.03, fA + hA, fB - 0.03, fB + hB, CURB, 0.4, 0.4 + H); strip(0.012, TOP, fA + hA, fA + hA, fB + hB, fB + hB, CURB, 0.6, 0.6 + TOP);
      const [w0, w1] = D.walk, back = (S: St, f: number): number => {
        // the back edge clears the ground there and half way, so a bank behind the walk never comes up through the slab
        const g = Math.max(o.ground(...at(S, w1)) + 0.09, f + H + (o.ground(...at(S, (TOP + w1) / 2)) + 0.05 - f - H) * 2);
        return Math.max(f + H - 0.2, Math.min(f + H + 0.8, g));
      };
      const yA = back(A, fA), yB = back(B, fB), on = (S: St, y: number, f: number, d: number): number => f + H + (y - f - H) * Math.max(0, (d - TOP) / (w1 - TOP));   // the cross slope from the curb to the back edge
      const ramp = A.h > 0.01 || B.h > 0.01;
      if (ramp) {
        // the ramp (or its flare): from the lowered curb up to the walk, concrete right across, whatever lies either side of it
        strip(TOP, TOP + RAMP_IN, fA + hA, on(A, yA, fA, TOP + RAMP_IN), fB + hB, on(B, yB, fB, TOP + RAMP_IN), SLAB, 0, RAMP_IN, 1.7 / RAMP_IN);
        if (A.h > 0.97 && B.h > 0.97) {
          const up = (S: St, f: number, h: number, y: number, d: number): number => f + h + (on(S, y, f, TOP + RAMP_IN) - f - h) * (d - TOP) / RAMP_IN + 0.012;
          strip(0.22, 0.83, up(A, fA, hA, yA, 0.22), up(A, fA, hA, yA, 0.83), up(B, fB, hB, yB, 0.22), up(B, fB, hB, yB, 0.83), DOMES, 0, 0.61); if (st[i - 1] && st[i - 1].h <= 0.97) ramps++;
        }
        strip(TOP + RAMP_IN, w1, on(A, yA, fA, TOP + RAMP_IN), yA, on(B, yB, fB, TOP + RAMP_IN), yB, SLAB, TOP + RAMP_IN - w0, w1 - w0, scale);
      } else {
        if (L.z === 1) strip(TOP, w0, fA + H - 0.025, on(A, yA, fA, w0) - 0.025, fB + H - 0.025, on(B, yB, fB, w0) - 0.025, GRASS, TOP, w0);
        strip(w0, w1, on(A, yA, fA, w0), yA, on(B, yB, fB, w0), yB, SLAB, 0, w1 - w0, scale);
      }
      const eA = o.ground(...at(A, w1 + 0.02)) - 0.05, eB = o.ground(...at(B, w1 + 0.02)) - 0.05;
      if (yA - eA > 0.02 || yB - eB > 0.02) strip(w1, w1 + 0.01, yA, Math.min(yA, eA), yB, Math.min(yB, eB), CURB, 0.3, 0.45);     // the slab's back edge, down to the ground
    }
  }
  return { chunks, metres, ramps };
}

export function curbMeshes(chunks: Map<string, CurbBuf>, mat: THREE.Material): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const [k, b] of chunks) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('aG', new THREE.Float32BufferAttribute(b.g, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(b.dir, 2)); g.setIndex(b.idx); g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
    const c = new Float32Array(b.pos.length); for (let i = 0; i < c.length / 3; i++) { const kd = b.g[i * 3 + 2], t = kd === DOMES ? [0.55, 0.2, 0.15] : kd === GRASS ? [0.3, 0.38, 0.17] : kd === CURB ? [0.72, 0.71, 0.68] : [0.8, 0.79, 0.76]; c.set(t, i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));                                  // the plain material's colours; the node material reads aG
    const m = new THREE.Mesh(g, mat); m.name = 'city-curbs ' + k; m.receiveShadow = true; m.castShadow = false; out.push(m);
  }
  return out;
}

/** How far curbs and sidewalks are drawn. From the street a sidewalk 600 m off is thinner than a pixel and hidden behind the city; from above it can be seen,
 *  so the reach grows with the eye's height over it, and with zoom (`zoom` = the projection's vertical scale; 1.9 is the 55 degree game camera). */
export const CURB_REACH = 600, CURB_REACH_PER_METRE_UP = 40;
export const curbReach = (up: number, zoom = 1.9): number => Math.max(CURB_REACH, up * CURB_REACH_PER_METRE_UP) * Math.max(1, zoom / 1.9);

/** The city's curb chunks: hides three's far ones, and says how far the Plajah renderer has to draw its own (0 = any distance) */
export class CurbRange {
  on = true;
  /** the chunks that have a twin in the Plajah renderer stay hidden while it draws them */
  twinsHidden = false;
  stats = { chunks: 0, near: 0, reach: 0 };
  private list: { x: number; y: number; z: number; r: number; low: number; mesh: THREE.Mesh | null; twin: boolean }[] = [];
  /** Measure `g` (curbMeshes does) before its arrays are handed to a build worker: afterwards it is empty.
   *  `mesh`: three's own mesh of the chunk, when there is one; `twin`: the Plajah renderer has it too */
  add(g: THREE.BufferGeometry, mesh: THREE.Mesh | null, twin: boolean): void {
    if (!g.boundingSphere) g.computeBoundingSphere(); if (!g.boundingBox) g.computeBoundingBox();
    const s = g.boundingSphere!; let low = g.boundingBox!.min.y; if (!(s.radius >= 0)) return;                  // an empty chunk
    if (!Number.isFinite(low)) { low = -Infinity; console.warn('curbs: a chunk was measured after its arrays were given away; it is drawn at any distance'); }
    this.list.push({ x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, low, mesh, twin }); this.stats.chunks = this.list.length;
  }
  update(eye: { x: number; y: number; z: number }, zoom: number): number {
    let far = CURB_REACH, near = 0;
    for (const c of this.list) {
      const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) - c.r, seen = !this.on || d < curbReach(eye.y - c.low, zoom);
      if (seen) { near++; if (d > far) far = d; }
      if (c.mesh) c.mesh.visible = seen && !(c.twin && this.twinsHidden);
    }
    this.stats.near = near; return (this.stats.reach = this.on ? far + 1 : 0);
  }
}
