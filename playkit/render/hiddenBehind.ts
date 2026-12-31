// playkit/render/hiddenBehind.ts
//
// Things that stand behind buildings are not drawn. In a city most of what is within reach of the camera is behind the nearest row of houses, and each
// piece still costs the game thread a draw.
//
// The buildings are given as upright boxes that nothing can be seen through (`Solid`). From the camera's place a ring of narrow directions is filled in:
// how high the buildings reach in that direction, up to each distance. A thing is hidden when every one of its small boxes lies, in all of its directions,
// farther than a building and lower than that building's skyline. Several buildings side by side hide what none of them hides alone.
//
// It never guesses in favour of hiding: boxes are drawn in by `slack`, so one ring of directions is right for every place within `slack` of where it was
// made, and it is made anew as soon as the camera leaves that. Only the given camera skips things: shadows and reflections still see everything.
import * as THREE from 'three';

/** an upright box: middle, half sizes, turn about the vertical (three's rotation.y), how high it is solid */
export interface Solid { x: number; z: number; hw: number; hd: number; rot: number; top: number }

const WAYS = 1024, RINGS = 64, NEAR = 6, GROW = 1.09, LOG = 1 / Math.log(GROW), PER = WAYS / 4;
/** a direction as a number from 0 to 4, once round: grows with the angle, half a turn is 2, and needs no arctangent */
const wayTo = (x: number, z: number): number => { const s = Math.abs(x) + Math.abs(z) || 1; return x >= 0 ? (z >= 0 ? z / s : 4 + z / s) : 2 - z / s; };
const near2 = (d: number): number => (d > 2 ? d - 4 : d < -2 ? d + 4 : d);
/** the unit vector of each direction's edge */
const WX = new Float64Array(WAYS), WZ = new Float64Array(WAYS);
for (let i = 0; i < WAYS; i++) { const d = i / PER, x = d <= 2 ? 1 - d : d - 3, z = d <= 1 ? d : d <= 3 ? 2 - d : d - 4, l = Math.hypot(x, z); WX[i] = x / l; WZ[i] = z / l; }

export class Skyline {
  /** highest rise over distance, by direction and ring */
  private readonly rise = new Float32Array(WAYS * RINGS);
  /** the solids near `from`, as numbers: x, z, hw, hd, cos, sin, top */
  private near = new Float64Array(0); private of: readonly Solid[] | null = null; private nx = 0; private nz = 0; private reach = 0;
  x = 0; y = 0; z = 0;
  /** the ring as numbers, for the graphics card (plantField.ts): 1024 directions, 64 rings each */
  get values(): Float32Array { return this.rise; }
  private gather(solids: readonly Solid[], x: number, z: number, reach: number): void {
    if (solids === this.of && reach === this.reach && Math.hypot(x - this.nx, z - this.nz) < 60) return;
    this.of = solids; this.reach = reach; this.nx = x; this.nz = z; const l: number[] = [];
    for (const s of solids) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (reach + 60) ** 2) l.push(s.x, s.z, s.hw, s.hd, Math.cos(s.rot), Math.sin(s.rot), s.top);
    this.near = Float64Array.from(l);
  }
  /** looks round from a place; right for every place within `slack` of it */
  look(solids: readonly Solid[], x: number, y: number, z: number, slack: number, reach: number): void {
    this.gather(solids, x, z, reach); const rise = this.rise, q = this.near; rise.fill(-Infinity); this.x = x; this.y = y; this.z = z;
    for (let i = 0; i < q.length; i += 7) {
      const hw = q[i + 2] - slack, hd = q[i + 3] - slack, up = q[i + 6] - y - slack; if (hw <= 0.5 || hd <= 0.5 || up <= 0) continue;
      const dx = q[i] - x, dz = q[i + 1] - z; if (dx * dx + dz * dz > reach * reach) continue;
      const c = q[i + 4], n = q[i + 5], ox = -(dx * c - dz * n), oz = -(dx * n + dz * c);                                 // the eye, as the box sees it
      if (Math.abs(ox) <= hw && Math.abs(oz) <= hd) continue;                                                             // inside it: it hides nothing
      const mid = wayTo(dx, dz); let lo = 0, hi = 0;
      for (let k = 0; k < 4; k++) { const lx = k & 1 ? hw : -hw, lz = k & 2 ? hd : -hd, d = near2(wayTo(dx + lx * c + lz * n, dz - lx * n + lz * c) - mid); if (d < lo) lo = d; if (d > hi) hi = d; }
      const a = Math.ceil((mid + lo) * PER), b = Math.floor((mid + hi) * PER); if (b <= a) continue;
      let last = this.enter(ox, oz, hw, hd, c, n, a);
      for (let k = a; k < b; k++) {                                                                                        // only directions it fills from edge to edge
        const next = this.enter(ox, oz, hw, hd, c, n, k + 1), far = Math.max(last, next); last = next; if (!(far < 1e9)) continue;
        const ring = far <= NEAR ? 0 : Math.ceil(Math.log(far / NEAR) * LOG); if (ring >= RINGS) continue;
        const at = (k & (WAYS - 1)) * RINGS + ring, r = up / Math.max(far, 0.1); if (r > rise[at]) rise[at] = r;
      }
    }
    for (let w = 0; w < WAYS; w++) for (let i = w * RINGS + 1, e = (w + 1) * RINGS; i < e; i++) if (rise[i - 1] > rise[i]) rise[i] = rise[i - 1];
  }
  /** metres to the box's face in a direction */
  private enter(ox: number, oz: number, hw: number, hd: number, c: number, n: number, way: number): number {
    const w = way & (WAYS - 1), wx = WX[w], wz = WZ[w], lx = wx * c - wz * n, lz = wx * n + wz * c;
    let x1 = -Infinity, x2 = Infinity, z1 = -Infinity, z2 = Infinity;
    if (lx !== 0) { const h = lx > 0 ? hw : -hw; x1 = (-h - ox) / lx; x2 = (h - ox) / lx; } else if (Math.abs(ox) > hw) return Infinity;
    if (lz !== 0) { const h = lz > 0 ? hd : -hd; z1 = (-h - oz) / lz; z2 = (h - oz) / lz; } else if (Math.abs(oz) > hd) return Infinity;
    const t = Math.max(x1, z1); return t > 0 && t <= Math.min(x2, z2) + 1e-6 ? t : Infinity;
  }
  /** is a box (min x, z, max x, z, top) wholly behind buildings? */
  hides(x0: number, z0: number, x1: number, z1: number, top: number): boolean {
    x0 -= this.x; x1 -= this.x; z0 -= this.z; z1 -= this.z;
    const nx = Math.max(x0, 0, -x1), nz = Math.max(z0, 0, -z1), near = Math.sqrt(nx * nx + nz * nz); if (near <= NEAR) return false;
    const ring = Math.min(RINGS - 1, Math.floor(Math.log(near / NEAR) * LOG)), up = top - this.y, rise = up > 0 ? up / near : up / Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1));
    const mid = wayTo(x0 + x1, z0 + z1); let lo = 0, hi = 0;
    for (let i = 0; i < 4; i++) { const d = near2(wayTo(i & 1 ? x1 : x0, i & 2 ? z1 : z0) - mid); if (d < lo) lo = d; if (d > hi) hi = d; }
    for (let k = Math.floor((mid + lo) * PER), e = Math.floor((mid + hi) * PER); k <= e; k++) if (!(this.rise[(k & (WAYS - 1)) * RINGS + ring] > rise)) return false;
    return true;
  }
}

/** the small boxes a mesh fills, seen from above: min x, z, max x, z, top for each. Null: too many corners missing to tell */
export function boxesOf(mesh: THREE.Mesh, cell = 12, pad = 1, most = 600): Float32Array | null {
  const g = mesh.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute | undefined; if (!pos || !pos.count) return null;
  const inst = mesh as THREE.InstancedMesh, found = new Map<number, number[]>();
  const put = (x0: number, y1: number, z0: number, x1: number, z1: number, size: number): void => {
    for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++) for (let k = Math.floor(z0 / size); k <= Math.floor(z1 / size); k++) {
      const key = (i + 32768) * 65536 + k + 32768, b = found.get(key), ax = Math.max(x0, i * size), az = Math.max(z0, k * size), bx = Math.min(x1, (i + 1) * size), bz = Math.min(z1, (k + 1) * size);
      if (!b) found.set(key, [ax, az, bx, bz, y1]); else { if (ax < b[0]) b[0] = ax; if (az < b[1]) b[1] = az; if (bx > b[2]) b[2] = bx; if (bz > b[3]) b[3] = bz; if (y1 > b[4]) b[4] = y1; }
    }
  };
  for (let size = cell; ; size *= 2) {
    found.clear();
    if (inst.isInstancedMesh) {
      if (!g.boundingBox) g.computeBoundingBox(); const m = new THREE.Matrix4(), b = new THREE.Box3();
      for (let i = 0; i < inst.count && found.size <= most; i++) { inst.getMatrixAt(i, m); b.copy(g.boundingBox!).applyMatrix4(m.premultiply(mesh.matrixWorld)); if (b.max.x - b.min.x > 0 || b.max.y - b.min.y > 0) put(b.min.x, b.max.y, b.min.z, b.max.x, b.max.z, size); }
    } else {
      const e = mesh.matrixWorld.elements, ix = g.index, n = ix ? ix.count : pos.count;
      // huge non-instanced merged ribbons (multi-km rail/harbor meshes) cannot be hidden by a single building and burn 30+ ms to voxelize
      if (n > 18000) return null;
      const e0 = e[0], e1 = e[1], e2 = e[2], e4 = e[4], e5 = e[5], e6 = e[6], e8 = e[8], e9 = e[9], e10 = e[10], e12 = e[12], e13 = e[13], e14 = e[14];
      const pArr = !(pos as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute ? pos.array : null;
      const ixArr = ix && !(ix as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute ? ix.array : null;
      for (let t = 0; t + 2 < n && found.size <= most; t += 3) {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let c = 0; c < 3; c++) {
          const i = ixArr ? ixArr[t + c] : ix ? ix.getX(t + c) : t + c;
          const px = pArr ? pArr[i * 3] : pos.getX(i), py = pArr ? pArr[i * 3 + 1] : pos.getY(i), pz = pArr ? pArr[i * 3 + 2] : pos.getZ(i);
          const x = e0 * px + e4 * py + e8 * pz + e12, y = e1 * px + e5 * py + e9 * pz + e13, z = e2 * px + e6 * py + e10 * pz + e14;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y > y1) y1 = y;
        }
        if (!(x1 - x0 < 1e5)) return null;                                                                                 // corners that are not numbers
        put(x0, y1, z0, x1, z1, size);
      }
    }
    if (found.size <= most) break; if (size > 400) return null;
  }
  const out = new Float32Array(found.size * 5); let o = 0;
  for (const b of found.values()) { out[o++] = b[0] - pad; out[o++] = b[1] - pad; out[o++] = b[2] + pad; out[o++] = b[3] + pad; out[o++] = b[4] + pad; }
  return out.length ? out : null;
}

interface Piece { boxes: Float32Array; count: number; /** round all of them */ whole: Float32Array; geometry: THREE.BufferGeometry; version: number; instances: number; place: Float64Array; /** the box that was in sight last time: asked first */ last: number; /** the look its answer belongs to */ look: number; /** in sight: not asked again before this look */ again: number; hidden: boolean; bad: boolean }
export interface HiddenBehindOptions {
  /** everything under these may be skipped, except what moves, bends or is a batch */
  roots: () => readonly THREE.Object3D[];
  solids: () => readonly Solid[];
  camera: THREE.Camera;
  /** false: everything is drawn */
  on: () => boolean;
  /** metres the camera may move before the ring is made anew, and how far off buildings still count */
  slack?: number; reach?: number;
  /** milliseconds a frame for sorting pieces seen for the first time into boxes */
  budget?: number;
}

let live: HiddenBehind | null = null;
function install(): void {
  const proto = THREE.Frustum.prototype as unknown as { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean; __playkitBehind?: boolean }; if (proto.__playkitBehind) return; proto.__playkitBehind = true;
  const stock = proto.intersectsObject;
  proto.intersectsObject = function (this: THREE.Frustum, o: THREE.Object3D, c?: THREE.Camera): boolean { return stock.call(this, o, c) && !(live !== null && c === live.camera && live.skips(o as THREE.Mesh)); };
}

/** call update() once a frame, when the camera has its place. A piece is only looked at when it is in the picture, and then once for each new ring. The last one made is in charge */
export class HiddenBehind {
  enabled = true;
  readonly camera: THREE.Camera;
  /** of the frame before: how many were left out and asked, how many still wait to be sorted, and the milliseconds the ring and the sorting took */
  readonly stats = { hidden: 0, asked: 0, waiting: 0, pieces: 0, boxes: 0, looks: 0, ms: 0 };
  /** the ring round the camera; `stats.looks` counts how often it was made */
  readonly sky = new Skyline(); private readonly known = new WeakMap<THREE.Object3D, Piece | false>(); private from: readonly Solid[] = [];
  private look = 0; private left = 0; private now = { hidden: 0, asked: 0, waiting: 0, ms: 0 };
  /** review: set to a list and what is left out is written to it */
  record: { mesh: THREE.Mesh; piece: Piece }[] | null = null;
  constructor(private readonly o: HiddenBehindOptions) { this.camera = o.camera; install(); }
  /** the ring is right for this frame */
  get active(): boolean { return live === this; }
  update(): void {
    Object.assign(this.stats, this.now); this.now = { hidden: 0, asked: 0, waiting: 0, ms: 0 };
    if (!this.enabled || !this.o.on()) { if (live === this) live = null; return; }
    live = this; this.left = this.o.budget ?? 1.5; const t = performance.now(), s = this.o.slack ?? 2.5, p = this.camera.position, k = this.sky, solids = this.o.solids();
    if (!this.look || solids !== this.from || Math.hypot(p.x - k.x, p.z - k.z) > s || Math.abs(p.y - k.y) > s) { this.look++; this.from = solids; k.look(solids, p.x, p.y, p.z, s, this.o.reach ?? 700); this.stats.looks++; this.now.ms += performance.now() - t; }
  }
  /** is this mesh, which is in the picture's field, behind buildings? */
  skips(m: THREE.Mesh): boolean {
    let p = this.known.get(m); if (p === false) return false;
    if (p === undefined) { if (this.left <= 0) { this.now.waiting++; return false; } const t = performance.now(); p = this.sorted(m); this.known.set(m, p); const d = performance.now() - t; this.left -= d; this.now.ms += d; if (!p) return false; }
    if (p.look !== this.look && (p.hidden || this.look >= p.again)) { p.look = this.look; p.hidden = this.behind(p); if (!p.hidden) p.again = this.look + 6 + (this.now.asked & 3); this.now.asked++; }   // what is in sight may be drawn for some looks more without asking
    if (!p.hidden || p.bad) return false;
    if (this.moved(m, p)) { this.known.set(m, false); return false; }                                                    // it moves after all
    this.now.hidden++; this.record?.push({ mesh: m, piece: p }); return true;
  }
  private moved(m: THREE.Mesh, p: Piece): boolean {
    const e = m.matrixWorld.elements, w = p.place, inst = m as THREE.InstancedMesh;
    return m.geometry !== p.geometry || e[12] !== w[0] || e[13] !== w[1] || e[14] !== w[2] || e[0] !== w[3] || e[10] !== w[4] || (inst.isInstancedMesh === true && (inst.instanceMatrix.version !== p.version || inst.count !== p.instances));
  }
  private behind(p: Piece): boolean {
    const b = p.boxes, w = p.whole, k = this.sky; let o = p.last * 5; if (!k.hides(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4])) return false;
    if (p.count === 1 || k.hides(w[0], w[1], w[2], w[3], w[4])) return true;
    for (let i = 0; i < p.count; i++) { o = i * 5; if (!k.hides(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4])) { p.last = i; return false; } }
    return true;
  }
  private sorted(m: THREE.Mesh): Piece | false {
    const inst = m as THREE.InstancedMesh, roots = this.o.roots(); let under = false; for (let o: THREE.Object3D | null = m; o && !under; o = o.parent) under = roots.includes(o);
    if (!under || !m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh || m.morphTargetInfluences) return false;
    const boxes = boxesOf(m, 12, 1, 200); if (!boxes) return false; const e = m.matrixWorld.elements, whole = Float32Array.of(Infinity, Infinity, -Infinity, -Infinity, -Infinity);
    for (let i = 0; i < boxes.length; i += 5) { whole[0] = Math.min(whole[0], boxes[i]); whole[1] = Math.min(whole[1], boxes[i + 1]); whole[2] = Math.max(whole[2], boxes[i + 2]); whole[3] = Math.max(whole[3], boxes[i + 3]); whole[4] = Math.max(whole[4], boxes[i + 4]); }
    this.stats.pieces++; this.stats.boxes += boxes.length / 5;
    return { boxes, count: boxes.length / 5, whole, geometry: m.geometry, version: inst.isInstancedMesh ? inst.instanceMatrix.version : 0, instances: inst.isInstancedMesh ? inst.count : 0, place: Float64Array.of(e[12], e[13], e[14], e[0], e[10]), last: 0, look: 0, again: 0, hidden: false, bad: false };
  }
}
