import * as THREE from 'three';
import { buildCurvedBladeClusterGeo } from '../../../services/realtimeSim/strandFurEngine';
import { TRACK_HALF, indexTrack, type TrackDesign, type TrackIndex } from './circuits/cliffTrack';
import { liveFadeVec } from './tsl/worldTsl';
import { Vegetation, buildLeafyShrubGeo, type VegLayer, type VegLayerKind } from './vegetation';

/**
 * Ground cover for the Great Lakes Cliff Raceway: meadow grass, wide tufts, wildflower patches and scrub that run from just past the
 * shoulder (a clean strip is kept beside it) out to the bluff, plus tree clusters further back on the inland side.
 *
 * It is a corridor layer on the shared vegetation system (vegetation.ts): the same instanced materials, wind, wake and dithered fades,
 * one draw call per species. Nothing is stored per plant: only the 24 m world cells that lie within reach of the track exist, and a cell's
 * plants come from a hash of its address, the lateral distance to the engineered centreline (cliffTrack.ts), the drawn ground and the
 * region's own grass test (no road, pit, building or water). Cells near the camera are made a few at a time inside a small budget.
 * ?clifffoliage=0 leaves it out.
 */
export interface CliffFoliageOpts {
  design: TrackDesign;
  exag: number;
  ground: (x: number, z: number) => number;               // the drawn terrain
  ok: (x: number, z: number) => boolean;                  // may grass grow here (the region's grass test)
  treeOk?: (x: number, z: number) => boolean;             // may a tree stand here
  avoid?: THREE.Object3D;                                 // the circuit's group: its stands, garages, gantry and signs are kept clear
  tier: () => string;                                     // 'low' | 'mid' | 'high'
  addTrees?: (pts: number[][]) => void;                   // [x, z, conifer, rnd, scale] into the region's tree system
}

export interface CliffFoliageStats { cells: number; instances: Record<string, number>; drawCalls: number; genMs: number; trees: number; lakePts: number; cellMsMax: number; packMs: number }

const CELL = 24;
const WATER_Y = 1.6;                    // the drawn shore: nothing grows below this (the region's grass test stops at 1.55)
const STRIP = TRACK_HALF + 1.8 + 0.5;   // the shoulder ends 1.8 m past the asphalt (cliffRaceway.ts SHOULDER_OUT): keep 0.5 m clean past it

function ihash(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number, s: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = ihash(ix, iz, s), b = ihash(ix + 1, iz, s), c = ihash(ix, iz + 1, s), d = ihash(ix + 1, iz + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** what the rule sees at a candidate point */
interface Spot { lat: number; inside: boolean; lake: boolean; y: number; slope: number }
type Rule = (x: number, z: number, gi: number, gj: number, s: Spot) => null | { scale: number; col: [number, number, number] };
interface GenJob { sp: Species; ci: number; cj: number; key: number; row: number; out: number[]; cand?: number[] }

interface Species {
  name: string;
  kind: VegLayerKind;
  spread: number;
  geo: THREE.BufferGeometry;
  spacing: number;
  latMin: number; latMax: number;
  maxSlope: number;
  radius: number;
  fade: [number, number, number, number];
  cap: number;
  seed: number;
  rule: Rule;
  cells: Map<number, Float32Array>;
  mesh?: THREE.Mesh;
  geoI?: THREE.InstancedBufferGeometry;
  buf?: THREE.InstancedInterleavedBuffer;
  total: number;
}

class CliffFoliage implements VegLayer {
  readonly group = new THREE.Group();
  readonly stats: CliffFoliageStats = { cells: 0, instances: {}, drawCalls: 0, genMs: 0, trees: 0, lakePts: 0, cellMsMax: 0, packMs: 0 };
  private ix: TrackIndex;
  private n: number;
  private tunnelFrom: number;
  private tunnelTo: number;
  private lakeSide: Uint8Array;         // per design point: bit 0 the -normal side runs down to the lake, bit 1 the +normal side
  private corridor: { ci: number; cj: number; cx: number; cz: number }[] = [];
  private boxes: THREE.Box3[] = [];
  private species: Species[] = [];
  private veg: Vegetation | null = null;
  private last = new THREE.Vector2(1e9, 1e9);
  private lastFx = 0; private lastFz = 1;
  private fx = 0; private fz = 1;
  private pending = true;
  private dirty = false;
  private lastPack = 0;
  private job: GenJob | null = null;
  private okCells = new Map<number, Int8Array>();      // the region's grass test on a 2 m lattice per cell (-1 not asked yet), shared by the species

  constructor(private o: CliffFoliageOpts) {
    this.group.name = 'cliff-foliage';
    this.group.userData.cliffFoliage = this;                                         // review scripts read the stats
    this.ix = indexTrack(o.design);
    const P = o.design.pts;
    this.n = P.length;
    this.tunnelFrom = o.design.tunnelFrom; this.tunnelTo = o.design.tunnelTo;
    // which side looks over the lake: the ground falls to the water within ~400 m (the bluff stands well back from the road)
    this.lakeSide = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const [tx, tz] = this.tan(i);
      for (const [bit, sd] of [[1, -1], [2, 1]] as const) {
        for (let lat = 40; lat <= 400; lat += 30) { const x = P[i].x - tz * lat * sd, z = P[i].z + tx * lat * sd; if (o.ground(x, z) < WATER_Y) { this.lakeSide[i] |= bit; break; } }
      }
    }
    for (let i = 0; i < this.n; i++) this.stats.lakePts += this.lakeSide[i] ? 1 : 0;
    // the world cells within reach of the track (the outermost species' band)
    const seen = new Set<number>(), REACH = 128;
    for (let i = 0; i < this.n; i++) {
      if (this.inTunnel(i)) continue;
      const p = P[i], r = Math.ceil(REACH / CELL);
      const c0 = Math.floor(p.x / CELL), c1 = Math.floor(p.z / CELL);
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        const ci = c0 + a, cj = c1 + b, key = this.key(ci, cj);
        if (seen.has(key)) continue;
        const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL;
        if (Math.hypot(cx - p.x, cz - p.z) > REACH + CELL * 0.71) continue;
        seen.add(key); this.corridor.push({ ci, cj, cx, cz });
      }
    }
    // the circuit's buildings and signs (each a group of its own): plants keep clear of their footprints; the long runs (fence, tunnel) are left to the lateral rule
    if (o.avoid) {
      o.avoid.updateMatrixWorld(true);
      for (const ch of o.avoid.children) {
        if (!(ch as THREE.Group).isGroup) continue;
        const b = new THREE.Box3().setFromObject(ch);
        if (b.isEmpty() || b.max.x - b.min.x > 140 || b.max.z - b.min.z > 140) continue;
        b.expandByScalar(1.2); this.boxes.push(b);
      }
    }
  }

  private key(ci: number, cj: number): number { return (ci + 32768) * 65536 + (cj + 32768); }
  private tan(i: number): [number, number] {
    const P = this.o.design.pts, a = P[(i - 1 + this.n) % this.n], b = P[(i + 1) % this.n];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  private inTunnel(i: number, pad = 0): boolean { return this.tunnelFrom >= 0 && i >= this.tunnelFrom - pad && i <= this.tunnelTo + pad; }
  private blocked(x: number, z: number): boolean {
    for (const b of this.boxes) if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) return true;
    return false;
  }

  /** the species, sized by tier (built when the vegetation system first updates this layer: its materials are needed) */
  private build(veg: Vegetation): void {
    const tier = this.o.tier(), low = tier === 'low', high = tier === 'high';
    const pick = (l: number, m: number, h: number): number => (low ? l : high ? h : m);
    const grassCol = (x: number, z: number, s: Spot, k: number): [number, number, number] => {
      // Great Lakes summer: olive meadow, straw swathes on the dry crests, a sandier fescue toward the lake
      const m1 = vnoise(x / 52, z / 52, 41), dry = Math.max(0, Math.min(1, (vnoise(x / 26, z / 26, 43) - 0.45) * 1.8)) * 0.45 + (s.lake ? 0.12 : 0);
      const v = 0.82 + k * 0.3;
      return [(0.13 + m1 * 0.08 + dry * 0.24) * v, (0.31 + m1 * 0.12 + dry * 0.1) * v, (0.06 + dry * 0.04) * v];
    };
    const meadowR = pick(40, 54, 66), tuftR = pick(120, 150, 175);
    const meadow: Species = {
      name: 'meadow', kind: 'strand', spread: 2.7, geo: buildCurvedBladeClusterGeo(low ? 4 : 5, low ? 2 : 3),
      spacing: pick(1.15, 0.95, 0.82), latMin: STRIP, latMax: 48, maxSlope: 1.1, radius: meadowR, fade: [-1, 0, meadowR * 0.7, meadowR],
      cap: pick(4000, 9000, 15000), seed: 61, cells: new Map(), total: 0,
      rule: (x, z, gi, gj, s) => {
        const patch = vnoise(x / 9, z / 9, 62);
        if (0.86 + patch * 0.2 < ihash(gi, gj, 3)) return null;
        // a mown verge for the first couple of metres, then the meadow stands taller
        const verge = s.lat < STRIP + 2.2;
        const h = verge ? 0.2 + ihash(gi, gj, 4) * 0.12 : (0.36 + ihash(gi, gj, 4) * 0.26 + patch * 0.22) * (s.lake ? 0.85 : 1);
        return { scale: h, col: grassCol(x, z, s, ihash(gi, gj, 5)) };
      },
    };
    const tufts: Species = {
      name: 'tufts', kind: 'strand', spread: 4.2, geo: buildCurvedBladeClusterGeo(4, 2),
      spacing: pick(2.3, 1.95, 1.7), latMin: STRIP + 0.4, latMax: 125, maxSlope: 1.2, radius: tuftR, fade: [meadowR * 0.55, meadowR * 0.85, tuftR * 0.78, tuftR],
      cap: pick(3000, 6000, 9500), seed: 63, cells: new Map(), total: 0,
      rule: (x, z, gi, gj, s) => {
        if (!s.lake && s.lat > 80) return null;                                         // out to the bluff on the lake side, to the trees inland
        const patch = vnoise(x / 15, z / 15, 64);
        if (0.84 + patch * 0.2 < ihash(gi, gj, 3)) return null;
        return { scale: 0.42 + ihash(gi, gj, 4) * 0.3 + patch * 0.2, col: grassCol(x, z, s, ihash(gi, gj, 5) * 0.8) };
      },
    };
    const flowers: Species = {
      name: 'flowers', kind: 'flowers', spread: 1, geo: buildLeafyShrubGeo(),
      spacing: pick(3.0, 2.6, 2.3), latMin: STRIP + 1.6, latMax: 56, maxSlope: 0.8, radius: pick(64, 80, 96), fade: [-1, 0, pick(48, 62, 74), pick(64, 80, 96)],
      cap: pick(800, 1800, 2600), seed: 65, cells: new Map(), total: 0,
      rule: (x, z, gi, gj, s) => {
        const patch = vnoise(x / 13, z / 13, 66);                                       // drifts of flowers, not an even sprinkle
        if (patch < 0.5 || (patch - 0.5) * 2.2 < ihash(gi, gj, 3)) return null;
        const t = 0.86 + ihash(gi, gj, 6) * 0.22;
        return { scale: 0.34 + ihash(gi, gj, 4) * 0.26, col: [t, t, t * 0.95] };
      },
    };
    const scrub: Species = {
      name: 'scrub', kind: 'shrubs', spread: 1, geo: buildLeafyShrubGeo(),
      spacing: pick(5.2, 4.6, 4.1), latMin: STRIP + 3.5, latMax: 115, maxSlope: 0.85, radius: pick(150, 190, 230), fade: [-1, 0, pick(118, 150, 182), pick(150, 190, 230)],
      cap: pick(900, 1800, 2700), seed: 67, cells: new Map(), total: 0,
      rule: (x, z, gi, gj, s) => {
        const clump = vnoise(x / 22, z / 22, 68);                                       // thickets with open meadow between
        const dens = 0.1 + Math.max(0, clump - 0.42) * 1.6 + Math.min(0.25, (s.lat - 20) * 0.006);
        if (dens < ihash(gi, gj, 3)) return null;
        let sc = 0.8 + ihash(gi, gj, 4) * 1.1 + clump * 0.5;
        if (s.inside && s.lat < 34) sc = Math.min(sc, 1.0);                             // the inside of a bend: the driver sees across it
        if (s.lake) sc = Math.min(sc, s.lat < 44 ? 1.0 : 1.4);                         // and the lake from the road
        const g = 0.42 + ihash(gi, gj, 6) * 0.26;
        return { scale: sc, col: [0.24 + ihash(gi, gj, 7) * 0.12 + (s.lake ? 0.08 : 0), g * 1.18, 0.13 + ihash(gi, gj, 8) * 0.07] };
      },
    };
    // low leafy ground cover between the tufts: wide fern-leaf clumps that still read as a planted verge from a replay drone, where blades thin out
    const cover: Species = {
      name: 'cover', kind: 'ferns', spread: 1, geo: buildLeafyShrubGeo(),
      spacing: pick(2.9, 2.5, 2.2), latMin: STRIP + 2.0, latMax: 120, maxSlope: 0.95, radius: pick(130, 160, 190), fade: [-1, 0, pick(100, 126, 150), pick(130, 160, 190)],
      cap: pick(1600, 3400, 5200), seed: 69, cells: new Map(), total: 0,
      rule: (x, z, gi, gj, s) => {
        if (!s.lake && s.lat > 85) return null;
        const patch = vnoise(x / 18, z / 18, 70);
        if (0.35 + patch * 0.55 < ihash(gi, gj, 3)) return null;
        const c = grassCol(x, z, s, ihash(gi, gj, 5)), k = 2.3;                       // the fern texture is bright: tint it to the meadow
        return { scale: 0.55 + ihash(gi, gj, 4) * 0.45 + patch * 0.25, col: [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)] };
      },
    };
    this.species = [meadow, tufts, cover, flowers, scrub];
    for (const sp of this.species) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = sp.geo.index;
      for (const k of Object.keys(sp.geo.attributes)) g.setAttribute(k, sp.geo.attributes[k]);
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      sp.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(sp.cap * 8), 8);
      sp.buf.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aPos', new THREE.InterleavedBufferAttribute(sp.buf, 3, 0));
      g.setAttribute('aRS', new THREE.InterleavedBufferAttribute(sp.buf, 2, 3));
      g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(sp.buf, 3, 5));
      g.instanceCount = 0;
      sp.geoI = g;
      const m = new THREE.Mesh(g, veg.layerMaterial(sp.kind, sp.fade, sp.spread));
      m.frustumCulled = false; m.castShadow = false; m.receiveShadow = high && sp.name === 'meadow';                      // shadow lookups on the grass: high tier only m.visible = false; m.name = 'cliff-' + sp.name;
      sp.mesh = m;
      this.group.add(m);
    }
    veg.group.add(this.group);                                                        // hidden with the rest of the vegetation (map mode)
    this.plantTrees(low ? 0.55 : high ? 1 : 0.8);
  }

  /** clusters of trees back from the inland verge (never on the lake side, never close inside a bend), handed to the region's tree system */
  private plantTrees(k: number): void {
    if (!this.o.addTrees) return;
    const P = this.o.design.pts, pts: number[][] = [];
    for (let i = 0; i < this.n; i += 8) {
      if (this.inTunnel(i, 10)) continue;
      const [tx, tz] = this.tan(i);
      for (const sd of [-1, 1]) {
        if (this.lakeSide[i] & (sd < 0 ? 1 : 2)) continue;
        if (ihash(i, sd, 71) > 0.62 * k + 0.05) continue;
        const inside = (P[i].curv ?? 0) * sd > 0.0035;
        const lat = (inside ? 50 : 30) + ihash(i, sd, 72) * 40, along = (ihash(i, sd, 73) - 0.5) * 30;
        const cx = P[i].x - tz * lat * sd + tx * along, cz = P[i].z + tx * lat * sd + tz * along;
        const m = Math.round((3 + ihash(i, sd, 74) * 5) * (0.6 + 0.4 * k)), conifers = ihash(i, sd, 75) < 0.45;
        for (let t = 0; t < m; t++) {
          const a = ihash(i * 31 + t, sd, 76) * 6.283, r = 3 + Math.sqrt(ihash(i * 31 + t, sd, 77)) * 12;
          const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          const hit = this.ix.near(x, z, 40);
          if (hit && (Math.abs(hit.lat) < 24 || (this.inTunnel(hit.i, 6)))) continue;
          const y = this.o.ground(x, z);
          if (y < 3.4 || Math.abs(this.o.ground(x + 2, z) - y) > 1.6 || Math.abs(this.o.ground(x, z + 2) - y) > 1.6) continue;
          if (this.blocked(x, z) || (this.o.treeOk && !this.o.treeOk(x, z))) continue;
          if (pts.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < 20)) continue;
          pts.push([x, z, (conifers ? ihash(t, i, 78) < 0.8 : ihash(t, i, 78) < 0.2) ? 1 : 0, ihash(t, i, 79), 0.75 + ihash(t, i, 80) * 0.45]);
        }
      }
    }
    this.stats.trees = pts.length;
    if (pts.length) this.o.addTrees(pts);
  }

  /** a cell's plants, row by row: it stops at `until` (performance.now) and the next update carries on (a dense cell is up to ~30 ms on an iGPU laptop's CPU) */
  private genCell(job: GenJob, until: number): boolean {
    const { sp, ci, cj, out } = job, P = this.o.design.pts, n = this.n;
    // the design points that can be nearest to anything in this cell (a short list: the track index's wide search was most of the cost)
    if (!job.cand) {
      const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL, r = CELL * 0.71 + sp.latMax + 12, r2 = r * r;
      job.cand = [];
      for (let i = 0; i < n; i++) { const dx = P[i].x - cx, dz = P[i].z - cz; if (dx * dx + dz * dz < r2) job.cand.push(i); }
    }
    const cand = job.cand;
    if (!cand.length) { sp.cells.set(job.key, new Float32Array(0)); return true; }
    const nn = Math.max(1, Math.round(CELL / sp.spacing)), step = CELL / nn, i0 = ci * nn, j0 = cj * nn;
    const s: Spot = { lat: 0, inside: false, lake: false, y: 0, slope: 0 };
    for (; job.row < nn; job.row++) {
      if (job.row > 0 && performance.now() > until) return false;
      const a = job.row;
      for (let b = 0; b < nn; b++) {
        const gi = i0 + a, gj = j0 + b;
        const x = ci * CELL + (a + ihash(gi, gj, sp.seed * 17 + 1)) * step, z = cj * CELL + (b + ihash(gi, gj, sp.seed * 17 + 2)) * step;
        let hi = -1, bd = Infinity;
        for (const i of cand) { const dx = P[i].x - x, dz = P[i].z - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; hi = i; } }
        if (hi < 0 || this.inTunnel(hi, 2)) continue;
        const hq = P[(hi + 1) % n], ho = P[(hi - 1 + n) % n], htl = Math.hypot(hq.x - ho.x, hq.z - ho.z) || 1;
        const hlat = ((x - P[hi].x) * -(hq.z - ho.z) + (z - P[hi].z) * (hq.x - ho.x)) / htl;
        const hit = { i: hi };
        const lat = Math.abs(hlat), sd = hlat < 0 ? -1 : 1;
        if (lat < sp.latMin || lat > sp.latMax) continue;
        s.lat = lat; s.inside = (P[hit.i].curv ?? 0) * sd > 0.0035; s.lake = !!(this.lakeSide[hit.i] & (sd < 0 ? 1 : 2));
        const r = sp.rule(x, z, gi, gj, s);
        if (!r) continue;
        const y = this.o.ground(x, z);
        if (y < WATER_Y) continue;
        s.y = y; s.slope = Math.max(Math.abs(this.o.ground(x + 1.2, z) - y), Math.abs(this.o.ground(x, z + 1.2) - y)) / 1.2;
        if (s.slope > sp.maxSlope) continue;
        if (this.blocked(x, z) || !(lat < STRIP + 5 ? this.o.ok(x, z) : this.okLattice(ci, cj, x, z))) continue;
        out.push(x, y - 0.03, z, ihash(gi, gj, 6) * 6.2832, r.scale, r.col[0], r.col[1], r.col[2]);
      }
    }
    sp.cells.set(job.key, new Float32Array(out));
    return true;
  }

  /**
   * the region's grass test is ~20 lookups (roads, pavements, buildings, pits, ports...) and was most of a cell's cost in game: away from the
   * raceway's own edge a plant asks the 4 corners of its 2 m lattice square instead (each asked once per cell, shared by every species), so
   * anything 2 m or wider that the test refuses still keeps every plant off it, and its edge a little wider
   */
  private okLattice(ci: number, cj: number, x: number, z: number): boolean {
    const L = 2, M = CELL / L + 1, key = this.key(ci, cj);
    let g = this.okCells.get(key);
    if (!g) { if (this.okCells.size > 4000) this.okCells.clear(); g = new Int8Array(M * M).fill(-1); this.okCells.set(key, g); }
    const u = Math.min(M - 2, Math.max(0, Math.floor((x - ci * CELL) / L))), v = Math.min(M - 2, Math.max(0, Math.floor((z - cj * CELL) / L)));
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const k = (v + b) * M + u + a;
      if (g[k] < 0) g[k] = this.o.ok(ci * CELL + (u + a) * L, cj * CELL + (v + b) * L) ? 1 : 0;
      if (!g[k]) return false;
    }
    return true;
  }

  private prio(cx: number, cz: number, cam: THREE.Vector3): number {
    const dx = cx - cam.x, dz = cz - cam.z, d = Math.hypot(dx, dz);
    if (d < CELL * 0.75) return d;
    const cos = (dx * this.fx + dz * this.fz) / d;
    return cos > 0.57 ? d : d * (1 + (0.57 - cos) * 2.3);                              // the frame first (as vegetation.ts cellPriority)
  }

  vegUpdate(veg: Vegetation, cam: THREE.Vector3, fwdX: number, fwdZ: number, quality: number): void {
    if (this.veg !== veg) { if (this.veg) return; this.veg = veg; this.build(veg); }
    this.fx = fwdX; this.fz = fwdZ;
    const moved = Math.hypot(cam.x - this.last.x, cam.z - this.last.y), turned = fwdX * this.lastFx + fwdZ * this.lastFz < 0.9;
    const now = performance.now();
    if (moved < 5 && !turned && !this.pending && !(this.dirty && now - this.lastPack > 300)) return;
    if (moved >= 5 || turned) { this.last.set(cam.x, cam.z); this.lastFx = fwdX; this.lastFz = fwdZ; this.pending = true; }
    const t0 = now, budget = moved > 60 ? 6 : this.o.tier() === 'low' ? 1.5 : 2.2;
    const qk = Math.max(0.6, Math.min(1, quality / 0.38));                               // a city race's lean quality (0.16) thins it too
    let remaining = false;
    for (const sp of this.species) {
      const r = sp.radius;
      for (const key of sp.cells.keys()) {
        const ci = Math.floor(key / 65536) - 32768, cj = key - (ci + 32768) * 65536 - 32768;
        if (Math.hypot((ci + 0.5) * CELL - cam.x, (cj + 0.5) * CELL - cam.z) > r + CELL * 1.5) { sp.cells.delete(key); this.dirty = true; }
      }
    }
    // the corridor cells in reach, nearest in frame first, round-robin over the species
    const need: { sp: Species; ci: number; cj: number; key: number; p: number }[] = [];
    for (const c of this.corridor) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z);
      for (const sp of this.species) {
        if (d > sp.radius + CELL * 0.71) continue;
        const key = this.key(c.ci, c.cj);
        if (!sp.cells.has(key)) need.push({ sp, ci: c.ci, cj: c.cj, key, p: this.prio(c.cx, c.cz, cam) * (sp.spacing < 1.5 ? 1 : 1.6) });
      }
    }
    need.sort((a, b) => a.p - b.p);
    // a cell left half made carries on first (if it is still wanted)
    // the ground right round the camera still bare (a replay cut, a restart): twice the budget until it is filled
    const until = t0 + (need.length && need[0].p < 40 ? budget * 2 : budget);
    if (this.job && !need.some((q) => q.sp === this.job!.sp && q.key === this.job!.key)) this.job = null;
    for (let k = -1; k < need.length; k++) {
      const c0 = performance.now();
      if (k >= 0 && c0 > until) { remaining = true; break; }
      if (k >= 0) { const q = need[k]; if (this.job && q.sp === this.job.sp && q.key === this.job.key) continue; this.job = { sp: q.sp, ci: q.ci, cj: q.cj, key: q.key, row: 0, out: [] }; }
      if (!this.job) continue;
      const done = this.genCell(this.job, until);
      this.stats.cellMsMax = Math.max(this.stats.cellMsMax, performance.now() - c0);
      if (!done) { remaining = true; break; }
      this.job = null; this.dirty = true;
    }
    this.pending = remaining;
    this.stats.genMs = performance.now() - t0;
    if (this.dirty && (performance.now() - this.lastPack > 300 || moved > 60)) { const p0 = performance.now(); this.pack(cam, qk); this.dirty = false; this.lastPack = performance.now(); this.stats.packMs = Math.max(this.stats.packMs, this.lastPack - p0); }
  }

  private pack(cam: THREE.Vector3, qk: number): void {
    let cells = 0, draws = 0;
    for (const sp of this.species) {
      const arr = sp.buf!.array as Float32Array, cap = Math.round(sp.cap * qk);
      const list = [...sp.cells.entries()].map(([key, data]) => {
        const ci = Math.floor(key / 65536) - 32768, cj = key - (ci + 32768) * 65536 - 32768;
        return { data, p: this.prio((ci + 0.5) * CELL, (cj + 0.5) * CELL, cam) };
      }).sort((a, b) => a.p - b.p);
      let n = 0, cutD = Infinity;
      for (const c of list) {
        const m = c.data.length / 8;
        if (n + m > cap && cutD === Infinity) cutD = c.p;
        const take = Math.min(m, cap - n);
        if (take > 0) { arr.set(c.data.subarray(0, take * 8), n * 8); n += take; }
      }
      // end the species where the cap cut it, dissolving over its own fade band (as vegetation.ts rebuild)
      const lv = liveFadeVec(sp.fade), span = Math.max(8, sp.fade[3] - sp.fade[2]);
      const end = Math.max(sp.fade[1] + 6, Math.min(sp.fade[3], cutD - CELL * 0.6));
      lv.w = end; lv.z = Math.max(sp.fade[1] + 2, Math.min(sp.fade[2], end - span));
      sp.total = n; sp.geoI!.instanceCount = n; sp.buf!.needsUpdate = true; sp.mesh!.visible = n > 0;
      this.stats.instances[sp.name] = n; cells += sp.cells.size; if (n > 0) draws++;
    }
    this.stats.cells = cells; this.stats.drawCalls = draws;
  }
}

/** the Cliff Raceway's ground cover, attached to the region's vegetation system (vegetation.ts Vegetation.layers); null with ?clifffoliage=0 */
export function buildCliffFoliage(o: CliffFoliageOpts): CliffFoliage | null {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('clifffoliage') === '0') return null;
  const f = new CliffFoliage(o);
  const prev = Vegetation.layers.findIndex((l) => l instanceof CliffFoliage);           // the circuit was rebuilt: the old layer goes (its trees stay)
  if (prev >= 0) { (Vegetation.layers[prev] as CliffFoliage).group.removeFromParent(); Vegetation.layers.splice(prev, 1); }
  Vegetation.layers.push(f);
  (globalThis as unknown as { cliffFoliage?: CliffFoliage }).cliffFoliage = f;          // review hook
  return f;
}
