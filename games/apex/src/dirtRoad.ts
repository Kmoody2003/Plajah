/**
 * dirtRoad.ts: the shape of an unpaved road. Two wheel ruts that wander and deepen, the soil pushed up beside them, a crown, a windrow of loose stone near each
 * edge: real geometry, laid in the drive mesh itself, so the light, the car's wheels and the stones all sit on the same surface. tsl/worldTsl.ts
 * (createApexDirtRoadTslMaterial) paints the same ruts from the same wander, so change dirtWander and RUT_T in both. Pure data but for DirtStones.
 */
import * as THREE from 'three';

/** a rut's centre as a share of the half width: about 0.85 m either side on a 5.2 m lane, a car's track */
export const RUT_T = 0.32;
const ROW_M = 2.5;
const COLS = [-1, -0.82, -0.7, -0.47, -0.39, -0.32, -0.25, -0.16, 0, 0.16, 0.25, 0.32, 0.39, 0.47, 0.7, 0.82, 1];
const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** how far the ruts (and all between them) sit off the centreline `s` metres along, as a share of the half width */
export const dirtWander = (s: number): number => 0.045 * Math.sin(s * 0.11) + 0.035 * Math.sin(s * 0.043 + 1.3);

/** metres above the plain cross-section at `t` (-1..1 across) and `s` metres along; 0 at the edges, and never more than 2 cm under the plain section, so the
 *  ground beneath can't show through */
export function dirtRelief(t: number, s: number): number {
  const u = t - dirtWander(s) * (1 - smooth(0.7, 1, Math.abs(t))), a = Math.abs(u), side = u < 0 ? 0 : 2.1;
  const g = (c: number, w: number): number => Math.exp(-(((a - c) / w) ** 2));
  const deep = 0.72 + 0.28 * Math.sin(s * 0.071 + side) * Math.sin(s * 0.19 + side * 2);
  const plate = 0.065 * (1 - smooth(0.78, 1, Math.abs(t)));
  const lumps = 0.009 * Math.sin(s * 0.9 + t * 7) * Math.sin(s * 0.53 - t * 4) * (1 - smooth(0.8, 1, Math.abs(t)));
  return Math.max(-0.02, plate - 0.075 * deep * g(RUT_T, 0.085) + 0.022 * deep * (g(RUT_T + 0.15, 0.06) + g(RUT_T - 0.15, 0.06)) + 0.02 * g(0, 0.12) + 0.03 * g(0.76, 0.09) * (1 - smooth(0.85, 1, Math.abs(t))) + lumps);
}

export interface DirtStation { l: [number, number, number]; m: [number, number, number]; r: [number, number, number]; /** metres along */ s: number; /** 0 = plain (another road's mouth), 1 = full shape */ k: number }
export interface DirtMesh { pos: number[]; uv: number[]; idx: number[] }

const at = (a: DirtStation, b: DirtStation, f: number, t: number): [number, number, number] => {
  const e = t < 0 ? 'l' : 'r', w = Math.abs(t), q = (i: number): number => {
    const A = a.m[i] + (a[e][i] - a.m[i]) * w, B = b.m[i] + (b[e][i] - b.m[i]) * w; return A + (B - A) * f;
  };
  return [q(0), q(1), q(2)];
};

/** the drive surface over a road's stations: uv.x 0..1 left to right, uv.y = metres along / 8 */
export function layDirt(st: DirtStation[]): DirtMesh {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], C = COLS.length; let rows = 0;
  const row = (a: DirtStation, b: DirtStation, f: number): void => {
    const s = a.s + (b.s - a.s) * f, k = a.k + (b.k - a.k) * f, w = dirtWander(s);
    for (const c of COLS) {
      const t = c + w * (1 - smooth(0.7, 1, Math.abs(c))), p = at(a, b, f, t);
      pos.push(p[0], p[1] + k * dirtRelief(t, s), p[2]); uv.push(0.5 + t / 2, s / 8);
    }
    rows++;
  };
  for (let i = 0; i + 1 < st.length; i++) { const n = Math.max(1, Math.round((st[i + 1].s - st[i].s) / ROW_M)); for (let j = 0; j < n; j++) row(st[i], st[i + 1], j / n); }
  if (st.length > 1) row(st[st.length - 2], st[st.length - 1], 1);
  if (rows < 2) return { pos, uv, idx };
  // facing up whichever way round the caller's left and right are
  const a = st[0], b = st[1], up = (b.m[2] - a.m[2]) * (a.r[0] - a.l[0]) - (b.m[0] - a.m[0]) * (a.r[2] - a.l[2]) > 0;
  for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < C; c++) { const q = r * C + c; if (up) idx.push(q, q + C, q + 1, q + 1, q + C, q + C + 1); else idx.push(q, q + 1, q + C, q + 1, q + C + 1, q + C); }
  return { pos, uv, idx };
}

const hash = (n: number): number => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

/** Loose stones on the dirt roads near the camera: real little rocks, thick in the windrows and on the crown, few in the ruts. Always the same stones in the
 *  same places; only those within REACH are in the draw. */
export class DirtStones {
  private cells = new Map<string, { a: DirtStation; b: DirtStation; id: number }[]>();
  private n = 0; private lastX = 1e9; private lastZ = 1e9;
  readonly mesh: THREE.InstancedMesh;
  static readonly REACH = 46;
  constructor(max = 2600) {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position as THREE.BufferAttribute;
    // the same corner always moves the same way (the faces share no vertices), so the stone stays closed
    for (let i = 0; i < p.count; i++) { const h = 0.72 + 0.5 * hash(Math.round(p.getX(i) * 50) * 7 + Math.round(p.getY(i) * 50) * 13 + Math.round(p.getZ(i) * 50) * 29); p.setXYZ(i, p.getX(i) * h, p.getY(i) * h * 0.62, p.getZ(i) * h); }
    g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93 }), max);
    this.mesh.name = 'dirt-stones'; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.count = 0;
    for (let i = 0; i < max; i++) { const v = 0.15 + 0.17 * hash(i + 0.5), warm = hash(i + 0.9); this.mesh.setColorAt(i, new THREE.Color(v * (1.1 + warm * 0.18), v, v * (0.84 - warm * 0.2))); }
  }
  add(st: DirtStation[]): void {
    for (let i = 0; i + 1 < st.length; i++) { const k = `${Math.floor(st[i].m[0] / 40)},${Math.floor(st[i].m[2] / 40)}`, l = this.cells.get(k), e = { a: st[i], b: st[i + 1], id: this.n++ }; if (l) l.push(e); else this.cells.set(k, [e]); }
    this.lastX = 1e9;
  }
  update(x: number, y: number, z: number, wet: number): void {
    (this.mesh.material as THREE.MeshStandardMaterial).color.setScalar(1 - 0.45 * Math.min(1, wet)); (this.mesh.material as THREE.MeshStandardMaterial).roughness = 0.93 - 0.45 * Math.min(1, wet);
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 5) return;
    this.lastX = x; this.lastZ = z;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), R = DirtStones.REACH, max = this.mesh.instanceMatrix.count;
    let c = 0; const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const e of this.cells.get(`${cx + i},${cz + j}`) ?? []) {
      if (Math.abs(e.a.m[1] - y) > 40) continue;
      const len = e.b.s - e.a.s, cnt = Math.round(len * 11);
      for (let q = 0; q < cnt && c < max; q++) {
        const h = e.id * 61.7 + q * 3.13, f = hash(h), s = e.a.s + len * f, k = e.a.k + (e.b.k - e.a.k) * f, pick = hash(h + 1), o = hash(h + 2) - 0.5, sg = hash(h + 3) < 0.5 ? -1 : 1;
        const t = dirtWander(s) + (pick < 0.58 ? sg * (0.77 + o * 0.3) : pick < 0.88 ? o * 0.34 : o * 1.7);
        if (Math.abs(t) > 0.97 || k < 0.3) continue;
        const p = at(e.a, e.b, f, t), d = Math.hypot(p[0] - x, p[2] - z); if (d > R) continue;
        const r = (0.008 + 0.030 * hash(h + 4) ** 3 + (hash(h + 5) > 0.97 ? 0.025 : 0)) * (1 - smooth(R * 0.6, R, d));
        if (r < 0.004) continue;
        P.set(p[0], p[1] + k * dirtRelief(t, s) + r * 0.2, p[2]); Q.setFromEuler(E.set((hash(h + 6) - 0.5) * 0.7, hash(h + 7) * 6.283, (hash(h + 8) - 0.5) * 0.7)); S.set(r * (0.8 + hash(h + 9) * 0.6), r, r);
        this.mesh.setMatrixAt(c++, M.compose(P, Q, S));
      }
    }
    this.mesh.count = c; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
/** the one set of stones for the whole map: the road builders add their stations, region.ts draws and follows the camera */
export const dirtStones = new DirtStones();
