/**
 * carInterior.ts — closed wheel arches and a code-built cabin for the textured scan cars (scancar.ts loadTexturedScanCar).
 *
 * The generated shells are a single painted skin: the wheel cut (game_ready.py) leaves each arch an open hole, so a low
 * camera looked straight through the car (and at the seated avatar). Every car now gets:
 *
 *   - wheel-arch liners: a dark fibre tub per wheel, fitted to the shell's own arch lip (measured from the shell), clear of
 *     the tyre over the whole travel (-0.15 .. +0.16 m) and steering lock, closed by an inner bulkhead inboard of the
 *     suspension kit's pickups (carKit poseCorner) so nothing shows across the car or into the cabin.
 *   - an interior fitted to the shell (door cards follow the skin, the headliner follows the roof, everything is clamped
 *     inside the measured envelope): dash with an instrument binnacle (dial faces glow at night), centre stack, console and
 *     shifter, seats with bolsters around the avatar's seated pose (playerAvatar SEAT), pedal box, headliner, rear bench
 *     or bulkhead, a roll cage on track / rally cars, and a steering wheel that turns with the sim's steer.
 *   - a stand-in driver for the AI / traffic cars (the player's avatar hides it: playerAvatar seat() hides the group's children).
 *
 * Cost: two shared materials (vertex colour, one 256x128 atlas for the dial faces and the liner fibre). Per car: 3 draws near
 * (soft + liners, hard trim, steering wheel), 1 draw mid (a low cabin fill + the liners), nothing far; the driver figure 1 draw
 * near. Geometry is built once per car model and shared by every copy. Per frame: one rotation (the steering wheel).
 *
 * Car frame (scancar.ts): +x left, +y up from the ground, +z nose, metres; the driver sits on the left (+x).
 */
import * as THREE from 'three';
import { installScreenSizeLod } from './carLodShare';

export type InteriorClass = 'track' | 'gt' | 'muscle' | 'classic' | 'luxury' | 'rally' | 'ev' | 'street';

/** class per textured car (spec ids); anything unlisted is a street car */
const CLASS_OF: Record<string, InteriorClass> = {
  apex_tcr: 'track', solstice_r: 'track', vesper_51: 'track', vortex_f27: 'track', vortex_gt42: 'track', apex_sw08: 'track', kinetix_r33: 'track',
  aurelia: 'gt', kuronuma: 'gt', sidewinder: 'gt', solstice: 'gt', sovereign: 'gt', kestrel: 'gt', vanguard: 'gt', veloce: 'gt', corsair: 'gt',
  aureon_seraph: 'luxury', aureon_luxury_suv: 'luxury', aureon_prestige: 'luxury', aureon_lx750: 'luxury',
  aurelia_monarch: 'luxury', vanguard_pinnacle: 'luxury', vanguard_sovereign_xl: 'luxury', velox_estate: 'luxury',
  zephyr_majestic_ev: 'luxury', zephyr_titan_ev: 'luxury', kestrel_vantage: 'luxury', vanguard_crest: 'luxury',
  continental: 'classic', legacy_gtr: 'classic', transam_19: 'classic',
  ironhide: 'muscle',
  dunerunner: 'rally', terracorsa: 'rally', stratos_wrc: 'rally', badlands: 'rally', kronos_88: 'rally', vortex_wrc05: 'rally',
  nexis_e03: 'ev', voltstrike: 'ev', zephyr_ecrossover: 'ev', zephyr_emotion: 'ev', zephyr_terra: 'ev', nexis_city: 'ev',
};
export function interiorClassOf(id: string): InteriorClass { return CLASS_OF[id] ?? 'street'; }

// ---------------------------------------------------------------- shell probe

/** the shell's outer envelope on coarse grids, from its own triangles (car frame) */
export interface ShellProbe {
  dz: number; z0: number; nz: number;
  dy: number; ny: number;
  dax: number; nax: number;
  /** outer half width per (z, y) cell, -1 unknown */
  halfW: Float32Array;
  /** highest / lowest skin point per (z, |x|) cell, NaN unknown */
  top: Float32Array; bot: Float32Array;
  /** sample points near the axles (x, y, z flat), for the arch lips */
  arch: Float32Array;
  zMin: number; zMax: number; yMax: number;
}

const DZ = 0.04, DY = 0.04, DAX = 0.04, Z0 = -3.4, NZ = 171, NY = 70, NAX = 36;

export function measureShell(geos: THREE.BufferGeometry[], axleZ: number[]): ShellProbe {
  const halfW = new Float32Array(NZ * NY).fill(-1);
  const top = new Float32Array(NZ * NAX).fill(NaN), bot = new Float32Array(NZ * NAX).fill(NaN);
  const arch: number[] = [];
  let zMin = 9, zMax = -9, yMax = 0;
  const put = (x: number, y: number, z: number): void => {
    const iz = Math.round((z - Z0) / DZ), iy = Math.round(y / DY), ia = Math.round(Math.abs(x) / DAX);
    if (iz < 0 || iz >= NZ) return;
    if (iy >= 0 && iy < NY) { const k = iz * NY + iy; if (Math.abs(x) > halfW[k]) halfW[k] = Math.abs(x); }
    if (ia < NAX) {
      const k = iz * NAX + ia;
      if (!(top[k] >= y)) top[k] = y;
      if (!(bot[k] <= y)) bot[k] = y;
    }
    if (z < zMin) zMin = z; if (z > zMax) zMax = z; if (y > yMax) yMax = y;
    if (Math.abs(x) > 0.2 && y < 1.4) for (const az of axleZ) if (Math.abs(z - az) < 0.95) { arch.push(x, y, z); break; }
  };
  for (const g of geos) {
    const p = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!p) continue;
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : p.count;
    for (let i = 0; i < p.count; i++) put(p.getX(i), p.getY(i), p.getZ(i));
    for (let t = 0; t + 2 < n; t += 3) {                                   // centroids fill the sparse (decimated) faces
      const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
      put((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getY(a) + p.getY(b) + p.getY(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3);
    }
  }
  // fill gaps between known cells (never past the outermost known one)
  const fill = (arr: Float32Array, rows: number, cols: number, unknown: (v: number) => boolean): void => {
    for (let r = 0; r < rows; r++) {
      let last = -1;
      for (let c = 0; c < cols; c++) {
        const v = arr[r * cols + c];
        if (unknown(v)) continue;
        if (last >= 0 && c - last > 1) {
          const a = arr[r * cols + last];
          for (let k = last + 1; k < c; k++) arr[r * cols + k] = a + (v - a) * ((k - last) / (c - last));
        }
        last = c;
      }
    }
  };
  fill(halfW, NZ, NY, (v) => v < 0);
  fill(top, NZ, NAX, (v) => !(v === v));
  fill(bot, NZ, NAX, (v) => !(v === v));
  return { dz: DZ, z0: Z0, nz: NZ, dy: DY, ny: NY, dax: DAX, nax: NAX, halfW, top, bot, arch: new Float32Array(arch), zMin, zMax, yMax };
}

/** outer half width of the skin at (z, y); NaN when the shell has nothing there */
export function hwAt(P: ShellProbe, z: number, y: number): number {
  const iz = Math.round((z - P.z0) / P.dz), iy = Math.round(y / P.dy);
  if (iz < 0 || iz >= P.nz || iy < 0) return NaN;
  const k = iz * P.ny + Math.min(P.ny - 1, iy);
  return P.halfW[k] >= 0 ? P.halfW[k] : NaN;
}
/** highest skin point over (z, |x|) */
export function topAt(P: ShellProbe, z: number, ax: number): number {
  const iz = Math.round((z - P.z0) / P.dz), ia = Math.min(P.nax - 1, Math.round(Math.abs(ax) / P.dax));
  if (iz < 0 || iz >= P.nz) return NaN;
  return P.top[iz * P.nax + ia];
}

// ---------------------------------------------------------------- materials + atlas (shared by every car)

let _mats: { soft: THREE.MeshStandardMaterial; hard: THREE.MeshStandardMaterial } | null = null;
/** atlas texel centres: white (plain parts), fibre patch (liners), the two dial faces, the screen */
const UV_WHITE: [number, number] = [200.5 / 256, 100.5 / 128];
const FIBRE = { u0: 2 / 256, u1: 126 / 256, v0: 2 / 128, v1: 126 / 128 };
const DIAL = [{ u0: 128 / 256, u1: 192 / 256, v0: 0, v1: 64 / 128 }, { u0: 192 / 256, u1: 1, v0: 0, v1: 64 / 128 }];
const SCREEN = { u0: 132 / 256, u1: 188 / 256, v0: 70 / 128, v1: 90 / 128 };

function buildAtlas(): { map: THREE.DataTexture; glow: THREE.DataTexture } {
  const W = 256, H = 128;
  const a = new Uint8Array(W * H * 4), e = new Uint8Array(W * H * 4);
  const set = (buf: Uint8Array, x: number, y: number, r: number, g: number, b: number): void => { const o = (y * W + x) * 4; buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { set(a, x, y, 255, 255, 255); set(e, x, y, 0, 0, 0); }
  // fibre patch: moulded felt / PP liner, a fine random grain plus a few brushed streaks (values ~0.62..1)
  let s = 1234567;
  const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const grain = new Float32Array(128 * 128);
  for (let i = 0; i < grain.length; i++) grain[i] = rnd();
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const g0 = grain[y * 128 + x], g1 = grain[y * 128 + ((x + 1) & 127)], g2 = grain[((y + 1) & 127) * 128 + x];
    const streak = 0.5 + 0.5 * Math.sin(x * 0.9 + Math.sin(y * 0.21) * 3.0);
    const v = 0.66 + 0.22 * ((g0 + g1 + g2) / 3) + 0.1 * streak * grain[(y * 7 + x * 3) & 16383];
    const c = Math.round(Math.min(1, v) * 255);
    set(a, x, y, c, c, c);
  }
  // dial faces (64x64): near-black face, a bezel ring, a 270 deg tick sweep with a red arc, a needle near idle
  for (let d = 0; d < 2; d++) {
    const ox = 128 + d * 64, cx = 31.5, cy = 31.5;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      let ang = Math.atan2(dy, dx);                                           // canvas-like: y down
      let t = (ang - Math.PI * 0.75) / (Math.PI * 1.5); while (t < 0) t += 4 / 3; t %= 4 / 3;
      const inSweep = t <= 1;
      let col: [number, number, number] = r > 31 ? [255, 255, 255] : r > 29 ? [70, 72, 78] : [10, 11, 13];
      let glow: [number, number, number] = [0, 0, 0];
      if (r <= 29) {
        const tick = inSweep && r > 22 && r < 28 && Math.abs(((t * (d ? 14 : 9)) % 1) - 0.5) > 0.42;
        const red = inSweep && d === 0 && t > 0.8 && r > 24.5 && r < 28;
        if (tick) { col = [225, 228, 232]; glow = [255, 214, 170]; }
        if (red) { col = [200, 30, 34]; glow = [255, 40, 30]; }
        // needle at ~0.22 of the sweep
        const na = Math.PI * 0.75 + Math.PI * 1.5 * 0.22, nx = Math.cos(na), ny = Math.sin(na);
        const along = dx * nx + dy * ny, across = Math.abs(-dx * ny + dy * nx);
        if (along > -3 && along < 24 && across < 1.1) { col = [255, 92, 40]; glow = [255, 110, 40]; }
        if (r < 3) { col = [40, 40, 44]; glow = [0, 0, 0]; }
        if (!tick && !red && r > 6 && r < 20 && glow[0] === 0) glow = [10, 9, 8];  // the face's own faint backlight
      }
      set(a, ox + x, 63 - y, ...col); set(e, ox + x, 63 - y, ...glow);   // texture row 0 is the bottom (v = 0)
    }
  }
  // screen: a dark glass with a cool UI gradient that glows
  for (let y = 66; y < 94; y++) for (let x = 130; x < 190; x++) {
    const fx = (x - 130) / 60, fy = (y - 66) / 28;
    const tile = (Math.floor(fx * 4) + Math.floor(fy * 3)) % 2;
    set(a, x, y, 14, 18, 24);
    set(e, x, y, Math.round(30 + 40 * fy), Math.round(70 + 60 * fx * (tile ? 1 : 0.7)), Math.round(120 + 80 * (1 - fy)));
  }
  const mk = (buf: Uint8Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(buf, W, H, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.needsUpdate = true; return t;
  };
  return { map: mk(a), glow: mk(e) };
}

function materials(): { soft: THREE.MeshStandardMaterial; hard: THREE.MeshStandardMaterial } {
  if (_mats) return _mats;
  const atlas = buildAtlas();
  // soft: fabrics, leather, plastics, carpet and the arch liners (one draw with the dial faces through the atlas)
  const soft = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, map: atlas.map, emissiveMap: atlas.glow, emissive: 0xffffff, emissiveIntensity: 0.3, side: THREE.DoubleSide });
  soft.name = 'apex-interior-soft';
  // hard: carbon, aluminium, chrome, the cage
  const hard = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.62 });
  hard.name = 'apex-interior-hard';
  for (const m of [soft, hard]) m.userData.allowCarProbe = true;
  _mats = { soft, hard };
  return _mats;
}

/** night lighting of every interior's gauges (shared material): 0 day .. 1 night (lights on) */
export function setInteriorNight(k: number): void {
  const m = materials().soft;
  const want = 0.3 + 1.6 * Math.max(0, Math.min(1, k));
  if (Math.abs(m.emissiveIntensity - want) > 0.01) m.emissiveIntensity = want;
}

// ---------------------------------------------------------------- mesh building

type UVRect = { u0: number; u1: number; v0: number; v1: number };
const _c = new THREE.Color();

/** accumulates triangles of one material: position, normal, colour (linear), uv */
class Bin {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = []; clamp: number[] = [];
  get count(): number { return this.pos.length / 3; }
  /** add `g` through `m`, one colour; `uv` a fixed texel or a rect the geometry's own uvs map into; `clamp` fits it inside the shell later */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: number, uv: [number, number] | UVRect = UV_WHITE, clamp = true, shade = 1): void {
    const p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute | undefined, u = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), nv = new THREE.Vector3();
    const base = this.count;
    _c.setHex(color).convertSRGBToLinear().multiplyScalar(shade);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      if (n) nv.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); else nv.set(0, 1, 0);
      this.nor.push(nv.x, nv.y, nv.z);
      this.col.push(_c.r, _c.g, _c.b);
      if (Array.isArray(uv)) this.uv.push(uv[0], uv[1]);
      else { const uu = u ? u.getX(i) : 0.5, vv = u ? u.getY(i) : 0.5; this.uv.push(uv.u0 + (uv.u1 - uv.u0) * uu, uv.v0 + (uv.v1 - uv.v0) * vv); }
      this.clamp.push(clamp ? 1 : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }
  /** raw strip grid: rows x cols vertices given by `at(r, c)` -> [x, y, z, colourHex, u, v]; normals computed */
  grid(rows: number, cols: number, at: (r: number, c: number) => [number, number, number, number, number, number], clamp = true, flip = false): void {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [], uv: number[] = [], cols3: number[] = [], idx: number[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const q = at(r, c);
      pos.push(q[0], q[1], q[2]); uv.push(q[4], q[5]);
      _c.setHex(q[3]).convertSRGBToLinear(); cols3.push(_c.r, _c.g, _c.b);
    }
    for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      if (flip) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const base = this.count, nA = g.getAttribute('normal');
    for (let i = 0; i < pos.length / 3; i++) {
      this.pos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); this.nor.push(nA.getX(i), nA.getY(i), nA.getZ(i));
      this.col.push(cols3[i * 3], cols3[i * 3 + 1], cols3[i * 3 + 2]); this.uv.push(uv[i * 2], uv[i * 2 + 1]); this.clamp.push(clamp ? 1 : 0);
    }
    for (const i of idx) this.idx.push(base + i);
  }
  /** a flat polygon (contour in 3D, roughly planar, star-shaped round `centre`), one colour */
  fan(centre: THREE.Vector3, ring: THREE.Vector3[], color: number, normal: THREE.Vector3, uv: [number, number] = UV_WHITE, clamp = true): void {
    const base = this.count;
    _c.setHex(color).convertSRGBToLinear();
    for (const q of [centre, ...ring]) { this.pos.push(q.x, q.y, q.z); this.nor.push(normal.x, normal.y, normal.z); this.col.push(_c.r, _c.g, _c.b); this.uv.push(uv[0], uv[1]); this.clamp.push(clamp ? 1 : 0); }
    // wind so the face looks along `normal`
    const e1 = ring[0].clone().sub(centre), e2 = ring[1].clone().sub(centre), ok = e1.cross(e2).dot(normal) > 0;
    for (let i = 0; i + 1 < ring.length; i++) if (ok) this.idx.push(base, base + 1 + i, base + 2 + i); else this.idx.push(base, base + 2 + i, base + 1 + i);
  }
  append(b: Bin): void {
    const base = this.count;
    this.pos.push(...b.pos); this.nor.push(...b.nor); this.col.push(...b.col); this.uv.push(...b.uv); this.clamp.push(...b.clamp);
    for (const i of b.idx) this.idx.push(base + i);
  }
  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** a box with rounded edges (radius r, 2 segments per quarter round), true rounded normals */
function roundBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, _boxSeg, _boxSeg, _boxSeg);   // 4: two segments per quarter round; 2 (lean): one
  const p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute;
  const hx = Math.max(1e-4, w / 2 - r), hy = Math.max(1e-4, h / 2 - r), hz = Math.max(1e-4, d / 2 - r);
  const snap = (x: number, half: number, inner: number): number => (Math.abs(Math.abs(x) - half / 2) < 1e-6 ? Math.sign(x) * inner : x);
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(snap(p.getX(i), w / 2, hx), snap(p.getY(i), h / 2, hy), snap(p.getZ(i), d / 2, hz));
    c.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const dv = v.clone().sub(c), len = dv.length();
    if (len > 1e-6) { dv.multiplyScalar(1 / len); v.copy(c).addScaledVector(dv, r); n.setXYZ(i, dv.x, dv.y, dv.z); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  return g;
}

const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const UPV = new THREE.Vector3(0, 1, 0);
/** a round tube from a to b (open ends) */
function tube(bin: Bin, a: THREE.Vector3, b: THREE.Vector3, r: number, color: number, seg = 8, clamp = true): void {
  const len = a.distanceTo(b);
  if (len < 1e-4) return;
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(UPV, b.clone().sub(a).normalize());
  bin.add(g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)), color, UV_WHITE, clamp);
}

// ---------------------------------------------------------------- themes

interface Theme {
  seat: number; seatInsert: number; bolster: number; dash: number; dashTop: number; door: number; carpet: number; headliner: number;
  trim: number; trimHard: number; console: number; stitch: number; cage: number | null; harness: number | null; wood: number | null;
  seatKind: 'bucket' | 'sport' | 'comfort' | 'vintage'; shifter: 'seq' | 'paddle' | 'auto' | 'stick' | 'none'; screen: boolean; rearSeats: boolean;
}
function themeFor(cls: InteriorClass, accent: number): Theme {
  const a = accent;
  switch (cls) {
    case 'track': return { seat: 0x151517, seatInsert: 0x2a2a2e, bolster: 0x1b1b1e, dash: 0x141416, dashTop: 0x1c1c1f, door: 0x17181a, carpet: 0x121214, headliner: 0x2c2d30, trim: 0x121315, trimHard: 0x1a1b1e, console: 0x121315, stitch: a, cage: 0x6f7378, harness: a, wood: null, seatKind: 'bucket', shifter: 'seq', screen: false, rearSeats: false };
    case 'rally': return { seat: 0x1a1d24, seatInsert: 0x283246, bolster: 0x1a1d24, dash: 0x1b1c1f, dashTop: 0x232427, door: 0x8a8c90, carpet: 0x3a342c, headliner: 0x9a9b9d, trim: 0x1a1b1e, trimHard: 0x5c5f64, console: 0x1a1b1e, stitch: a, cage: 0xd8d6cc, harness: 0x1f4fbf, wood: null, seatKind: 'bucket', shifter: 'seq', screen: false, rearSeats: false };
    case 'gt': return { seat: 0x3b2116, seatInsert: 0x4a2a1c, bolster: 0x2e1a12, dash: 0x1a1717, dashTop: 0x221d1b, door: 0x2c1912, carpet: 0x141312, headliner: 0x1d1d1f, trim: 0x8e9299, trimHard: 0x131416, console: 0x151618, stitch: a, cage: null, harness: null, wood: null, seatKind: 'sport', shifter: 'paddle', screen: true, rearSeats: false };
    case 'classic': return { seat: 0x3b2618, seatInsert: 0x4f3422, bolster: 0x2c1b10, dash: 0x5c3318, dashTop: 0x1c1714, door: 0x2a1d16, carpet: 0x1e1814, headliner: 0x9c9282, trim: 0xd4d8de, trimHard: 0x171412, console: 0x261c16, stitch: 0xb8864b, cage: null, harness: null, wood: 0x6b3b1a, seatKind: 'vintage', shifter: 'stick', screen: true, rearSeats: true };
    case 'luxury': return { seat: 0xcab092, seatInsert: 0xdcc6aa, bolster: 0xb89c7c, dash: 0x4d311c, dashTop: 0x251c17, door: 0x8f6b4e, carpet: 0x38281c, headliner: 0xd8cfc2, trim: 0xc8aa74, trimHard: 0x1f1813, console: 0x3b2619, stitch: 0xf4cf84, cage: null, harness: null, wood: 0x54341d, seatKind: 'comfort', shifter: 'auto', screen: true, rearSeats: true };
    case 'muscle': return { seat: 0x161515, seatInsert: 0x232120, bolster: 0x161515, dash: 0x171616, dashTop: 0x1e1c1b, door: 0x1a1918, carpet: 0x1c1a19, headliner: 0x8d8a84, trim: 0xc8ccd2, trimHard: 0x101012, console: 0x1a1918, stitch: 0x4a4542, cage: null, harness: null, wood: 0x5a3418, seatKind: 'vintage', shifter: 'stick', screen: true, rearSeats: true };
    case 'ev': return { seat: 0xd6d2ca, seatInsert: 0xe4e1da, bolster: 0xc8c4bb, dash: 0x2a2b2e, dashTop: 0x1c1d20, door: 0xcbc6bd, carpet: 0x2b2c2f, headliner: 0xc9c6bf, trim: 0xa8acb2, trimHard: 0x1b1c1f, console: 0xd0ccc4, stitch: 0x9a958c, cage: null, harness: null, wood: 0x6e5236, seatKind: 'comfort', shifter: 'none', screen: true, rearSeats: true };
    default: return { seat: 0x34363a, seatInsert: 0x44474c, bolster: 0x2c2e31, dash: 0x222326, dashTop: 0x1b1c1e, door: 0x2e3033, carpet: 0x1e1f21, headliner: 0xaaa79f, trim: 0x8e9299, trimHard: 0x1c1d20, console: 0x232427, stitch: 0x3a3c40, cage: null, harness: null, wood: null, seatKind: 'comfort', shifter: 'auto', screen: true, rearSeats: true };
  }
}

// ---------------------------------------------------------------- arch liners

export interface ArchWheel { front: boolean; left: boolean; x: number; z: number; hubY: number; R: number; halfW: number }
export interface ArchFit { lip: number[]; lipX: number[]; r: number[]; theta: number[]; xIn: number; minClear: number }

const BUMP = 0.16, DROOP = 0.15, CLEAR = 0.025;
/** the smallest radius (from the static hub, at angle th from +z toward +y) that clears a tyre of radius reff over the travel */
export function travelClearRadius(th: number, reff: number): number {
  const c = Math.cos(th), s = Math.sin(th), need = reff + CLEAR;
  let lo = 0, hi = 2;
  for (let i = 0; i < 40; i++) {
    const r = (lo + hi) / 2, z = r * c, y = r * s;
    const d = y > BUMP ? Math.hypot(z, y - BUMP) : y < -DROOP ? Math.hypot(z, y + DROOP) : Math.abs(z);
    if (d >= need) hi = r; else lo = r;
  }
  return hi;
}

const ARCH_N = 26, ARCH_A0 = -0.42, ARCH_A1 = Math.PI + 0.42;

/** fit one arch: the shell's lip radius / x per angle, the tub radius, the bulkhead x */
export function fitArch(P: ShellProbe, w: ArchWheel): ArchFit {
  const sx = w.left ? 1 : -1, wx = Math.abs(w.x);
  const reff = w.front ? Math.hypot(w.R, w.halfW) : w.R;
  const theta: number[] = [], lip: number[] = [], lipX: number[] = [];
  // one pass over this wheel's skin points: each lands in the angle bins within 0.09 rad of it; the lip is the nearest point per bin,
  // its x the outermost point within 5 cm of that radius
  const pts = P.arch, step = (ARCH_A1 - ARCH_A0) / (ARCH_N - 1);
  const best = new Array<number>(ARCH_N).fill(Infinity), bx = new Array<number>(ARCH_N).fill(-1);
  const near: number[] = [];                                                  // (bin, r, x) of the candidates
  for (let k = 0; k < pts.length; k += 3) {
    const x = pts[k] * sx; if (x < wx - 0.03) continue;                      // the outer skin only (the generator's inner leftovers sit further in)
    const dz = pts[k + 2] - w.z; if (dz > 0.95 || dz < -0.95) continue;
    const dy = pts[k + 1] - w.hubY, r = Math.hypot(dz, dy);
    if (r > 0.95 || r < w.R * 0.75) continue;
    let a = Math.atan2(dy, dz); if (a < ARCH_A0 - 0.2) a += 2 * Math.PI;
    const f = (a - ARCH_A0) / step;
    for (let i = Math.max(0, Math.ceil(f - 0.09 / step)); i <= Math.min(ARCH_N - 1, Math.floor(f + 0.09 / step)); i++) {
      if (r < best[i]) best[i] = r;
      near.push(i, r, x);
    }
  }
  for (let k = 0; k < near.length; k += 3) { const i = near[k]; if (near[k + 1] <= best[i] + 0.05 && near[k + 2] > bx[i]) bx[i] = near[k + 2]; }
  for (let i = 0; i < ARCH_N; i++) {
    theta.push(ARCH_A0 + step * i);
    lip.push(best[i] < Infinity ? best[i] : NaN); lipX.push(bx[i] > 0 ? bx[i] : NaN);
  }
  // fill unknown angles from neighbours, then smooth (the scan's lip is noisy)
  const fillSmooth = (a: number[], dflt: number): number[] => {
    const known = a.map((v, i) => [i, v] as [number, number]).filter(([, v]) => v === v);
    const out = a.map((v, i) => {
      if (v === v) return v;
      if (!known.length) return dflt;
      let lo: [number, number] | null = null, hi: [number, number] | null = null;
      for (const k of known) { if (k[0] < i) lo = k; else if (!hi) hi = k; }
      if (lo && hi) return lo[1] + (hi[1] - lo[1]) * ((i - lo[0]) / (hi[0] - lo[0]));
      return (lo ?? hi)![1];
    });
    return out.map((_, i) => { let s = 0, n = 0; for (let k = -1; k <= 1; k++) { const j = i + k; if (j >= 0 && j < out.length) { s += out[j] * (k ? 1 : 2); n += k ? 1 : 2; } } return s / n; });
  };
  const lipS = fillSmooth(lip, reff + 0.04), lipXS = fillSmooth(lipX, wx + w.halfW + 0.04).map((x) => Math.max(x, wx + w.halfW * 0.6));
  const r = theta.map((th, i) => Math.max(travelClearRadius(th, reff), lipS[i] + 0.01));
  // inner bulkhead: inboard of the kit's subframe pickups (carKit poseCorner inX = max(0.26, wx - 0.5)) and of the tyre's inner corner at full lock
  const xIn = Math.max(0.2, Math.min(wx - 0.5, wx - reff) - 0.035);
  return { lip: lipS, lipX: lipXS, r, theta, xIn, minClear: 0 };
}

/** build the four liner tubs (+ bulkheads) into `bin`; returns the smallest tyre clearance after the shell clamp */
function buildLiners(bin: Bin, P: ShellProbe, wheels: ArchWheel[], sillY = 0): { fits: ArchFit[]; minClear: number; bumpRoom: number; lipRoom: number } {
  const fits: ArchFit[] = [];
  let minClear = Infinity, bumpRoom = Infinity, lipRoom = Infinity;
  const XS = 6;
  for (const w of wheels) {
    const f = fitArch(P, w), sx = w.left ? 1 : -1;
    const reff = w.front ? Math.hypot(w.R, w.halfW) : w.R;
    const pt = (i: number, xr: number, row: number): THREE.Vector3 => {
      const th = f.theta[i];
      // row 0 meets the skin's lip; the rest run in at the tub radius
      let x = row === 0 ? f.lipX[i] - 0.018 : f.lipX[i] - 0.05 + (f.xIn - (f.lipX[i] - 0.05)) * xr;
      let rr = row === 0 ? f.lip[i] + 0.004 : f.r[i];
      let y = w.hubY + rr * Math.sin(th), z = w.z + rr * Math.cos(th);
      // Refine along the ray since shrinking the tub also moves z.
      // An outer lip radius can exceed the height of the inboard bonnet.
      for (let pass = 0; pass < 3; pass++) {
        const width = hwAt(P, z, y);
        if (width > f.xIn) x = Math.max(f.xIn, Math.min(x, width - 0.035));
        if (Math.sin(th) <= 0.05) break;
        let ceiling = Infinity;
        for (const dz of [-P.dz, 0, P.dz]) {
          for (const ax of [x, x - P.dax]) {
            const top = topAt(P, z + dz, ax);
            if (top > w.hubY + 0.4 * w.R) ceiling = Math.min(ceiling, top - 0.035);
          }
        }
        if (y <= ceiling) break;
        const limit = (ceiling - w.hubY) / Math.sin(th);
        // Keep the tyre envelope free. When the bonnet drops below the
        // tyre, terminate the liner beside the tread instead of through it.
        if (row && limit < f.lip[i] + 0.004) {
          x = Math.min(x, Math.max(f.xIn, Math.abs(w.x) - w.halfW - (w.front ? 0.075 : 0.025)));
        }
        rr = Math.max(w.R * 0.98, limit);
        y = w.hubY + rr * Math.sin(th);
        z = w.z + rr * Math.cos(th);
      }
      if (row > 0) minClear = Math.min(minClear, rr - travelClearRadius(th, reff) + CLEAR);
      // how far the wheel can rise before its tyre (steered: reff) first touches this point; row 0 is the shell's own lip
      const zr = z - w.z, yr = y - w.hubY;
      // (only points the tread, or a steered front, can reach)
      if (Math.abs(zr) < w.R && yr > 0 && Math.abs(x - Math.abs(w.x)) < w.halfW + (w.front ? 0.06 : 0.01)) { const d = yr - Math.sqrt(w.R * w.R - zr * zr); if (row > 0) { if (d < bumpRoom) { bumpRoom = d; } } else lipRoom = Math.min(lipRoom, d); }
      return new THREE.Vector3(sx * x, Math.max(sillY, y), z);
    };
    const rows = XS + 1;
    bin.grid(rows, ARCH_N, (r, c) => {
      const p = pt(c, r === 0 ? 0 : (r - 1) / (XS - 1), r);
      // grime: road film thickest low at the leading / trailing ends and toward the lip, cleaner up in the crown
      const th = f.theta[c], low = 1 - Math.max(0, Math.sin(th));
      const spray = w.front ? Math.max(0, -Math.cos(th)) : Math.max(0, Math.cos(th));
      const n = Math.sin(c * 12.9898 + r * 78.233) * 43758.5453, rnd = n - Math.floor(n);
      const k = 0.42 * low + 0.35 * spray * (1 - r / rows) + 0.15 * rnd;
      const base = new THREE.Color(0x141517).lerp(new THREE.Color(0x4a4339), Math.min(1, k * 0.55));
      return [p.x, p.y, p.z, base.getHex(), FIBRE.u0 + (FIBRE.u1 - FIBRE.u0) * (c / (ARCH_N - 1)), FIBRE.v0 + (FIBRE.v1 - FIBRE.v0) * (r / rows)];
    }, false, !w.left);
    // inner bulkhead at xIn: the tub's inner edge, closed down to the lower arm's level
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < ARCH_N; i++) ring.push(pt(i, 1, 1));
    const yBot = Math.max(sillY, 0.1, w.hubY - w.R * 0.8);
    ring.push(new THREE.Vector3(sx * f.xIn, yBot, ring[ring.length - 1].z), new THREE.Vector3(sx * f.xIn, yBot, ring[0].z), ring[0].clone());
    for (const q of ring) q.x = sx * f.xIn;
    bin.fan(new THREE.Vector3(sx * f.xIn, w.hubY, w.z), ring, 0x121315, new THREE.Vector3(sx, 0, 0), [FIBRE.u0 + 0.1, FIBRE.v0 + 0.1], false);
    fits.push(f);
  }
  return { fits, minClear, bumpRoom, lipRoom };
}

// ---------------------------------------------------------------- the cabin

export interface InteriorInput {
  id: string;
  probe: ShellProbe;
  wheels: { frontZ: number; rearZ: number; frontX: number; rearX: number; centreY: number; tyreR?: number; scale?: number; style?: string };
  fitHelmet?: boolean;
  cabin?: { xOffset?: number; yOffset?: number; zOffset?: number; cowlZ?: number; cowlY?: number };
  belt?: number;
  accent: number;
  /** skip the cabin (the car brings its own: panel cars' buildCabin) */
  noCabin?: boolean;
  movingCards?: boolean;
  lean?: boolean;
}

export interface InteriorParts {
  soft: THREE.BufferGeometry | null; hard: THREE.BufferGeometry | null; wheel: THREE.BufferGeometry | null;
  fill: THREE.BufferGeometry | null; driver: THREE.BufferGeometry | null;
  wheelPos: THREE.Vector3; wheelTilt: number;
  info: { cls: InteriorClass; belt: number; floorY: number; cabinZ: [number, number]; archClear: number; bumpRoom: number; lipRoom: number; tris: { near: number; mid: number; wheel: number; driver: number } };
}

const triCount = (g: THREE.BufferGeometry | null): number => (g ? (g.index ? g.index.count : g.getAttribute('position').count) / 3 : 0);

/** rounded-box tessellation for the build in progress (the lean tiers take the coarser one) */
let _boxSeg = 4;

export function buildInteriorParts(I: InteriorInput): InteriorParts {
  _boxSeg = I.lean ? 2 : 4;
  const P = I.probe, W = I.wheels, cls = interiorClassOf(I.id), T = themeFor(cls, I.accent);
  const soft = new Bin(), hard = new Bin(), fill = new Bin(), sw = new Bin(), drv = new Bin();
  const scale = W.scale ?? 1, R = W.tyreR ?? 0.352 * scale;
  const style = W.style ?? 'forged';
  const tw = (front: boolean): number => (style === 'offroad' ? 0.325 : style === 'heavy' ? 0.295 : style === 'street' ? 0.235 : front ? 0.285 : 0.315) / 2 * scale;
  const wheels: ArchWheel[] = [];
  for (const front of [true, false]) for (const left of [true, false]) wheels.push({ front, left, x: (left ? 1 : -1) * (front ? W.frontX : W.rearX), z: front ? W.frontZ : W.rearZ, hubY: W.centreY, R, halfW: tw(front) });
  const lin = new Bin();
  const liners = buildLiners(lin, P, wheels, I.id === 'legacy_gtr' ? 0.232 : 0);
  soft.append(lin); fill.append(lin);                                      // the mid level keeps the liners too

  const yOff = I.cabin?.yOffset ?? 0, zOff = I.cabin?.zOffset ?? 0;
  const D = new THREE.Vector3(I.cabin?.xOffset ?? 0, -0.06 + yOff, zOff);
  if(I.fitHelmet){
    // Keep the entire helmet under the measured roof, including on fastbacks.
    // Lower the seat, steering column and avatar mount together.
    for(const dz of [-.10,0,.10])for(const dx of [-.085,0,.085]){
      const roof=topAt(P,D.z-.47+dz,D.x+.4+dx);
      if(Number.isFinite(roof)&&roof>.89)
        D.y=Math.min(D.y,Math.max(-.37,roof-1.328+1.8*(dx*dx+dz*dz)));
    }
  }
  const dp = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(D.x + x, D.y + y, D.z + z);
  const height = P.yMax;
  const cowlZ = I.cabin?.cowlZ ?? 0.9, cowlY = I.cabin?.cowlY ?? 0;
  const belt = I.belt ?? (I.id === 'terracorsa' ? 0.82 : cowlY > 0.55 ? cowlY - 0.03 : height * 0.71);
  const floorY = Math.max(D.y + 0.3, 0.16);
  const pelvis = dp(0.4, 0.53, -0.22);
  const wheelPos = dp(0.4, 0.9, 0.38), wheelTilt = -0.36;
  const dashRear = wheelPos.z + 0.13;
  const dashFront = Math.max(dashRear + 0.28, Math.min(cowlZ + 0.02, dashRear + 0.75));
  // the greenhouse: where the roof stands clear above the belt; the cabin's rear wall sits at its end (or behind the seats)
  let maxTop = 0, zTop = 0;
  for (let z = -2.2; z <= 1.6; z += 0.04) { const t = topAt(P, z, 0); if (t === t && t > maxTop) { maxTop = t; zTop = z; } }
  let zRearG = pelvis.z - 0.6;
  for (let z = zTop; z > P.zMin + 0.1; z -= 0.04) { const t = topAt(P, z, 0); if (!(t === t) || t < belt + 0.16) break; zRearG = z; }
  let zRoofF = zTop, zRoofR = zTop;
  for (let z = zTop; z < dashFront; z += 0.04) { const t = topAt(P, z, 0); if (!(t === t) || t < maxTop - 0.1) break; zRoofF = z; }
  for (let z = zTop; z > zRearG; z -= 0.04) { const t = topAt(P, z, 0); if (!(t === t) || t < maxTop - 0.1) break; zRoofR = z; }
  const cabinRear = Math.min(pelvis.z - 0.5, zRearG + 0.04);
  const rearSeats = T.rearSeats && cabinRear < pelvis.z - 1.05;
  const backWallZ = rearSeats ? Math.max(cabinRear, pelvis.z - 1.75) : Math.max(cabinRear, pelvis.z - 0.62);
  // the cabin's side limit: the skin, and inboard of a wheel tub where one rises into the cabin (a short car's rear tubs sit beside the seats)
  const tubs = liners.fits.map((f, i) => ({ z: wheels[i].z, y: wheels[i].hubY, r: Math.max(...f.r) + 0.02, x: f.xIn - 0.025 }));
  const limitHW = (z: number, y: number): number => {
    // Take the tightest body width across z ± 0.12 m above the beltline so a wing mirror stub never inflates cabin/dash width past the fender or A-pillar.
    let h = hwAt(P, z, y);
    if (y > 0.78 && z > 0.25 && z < 1.05) {
      for (const dz of [-0.12, -0.06, 0.06, 0.12]) {
        const b = hwAt(P, z + dz, y);
        if (b === b) h = h === h ? Math.min(h, b) : b;
      }
      const hi = hwAt(P, z, y + 0.08);
      if (hi === hi && y > 0.86) h = h === h ? Math.min(h, hi + 0.04) : hi + 0.04;
    }
    for (const t of tubs) { const dz = z - t.z; if (Math.abs(dz) < t.r && y < t.y + Math.sqrt(t.r * t.r - dz * dz) && y > t.y - t.r) h = h === h ? Math.min(h, t.x) : t.x; }
    return h;
  };
  const innerHW = (z: number, y: number, inset = 0.055): number => { const h = limitHW(z, y); return Math.max(0.2, (h === h ? h : 0.72) - inset); };

  // --- floor, tunnel, firewall, back wall
  const floorHW = (z: number): number => Math.min(innerHW(z, floorY + 0.12), 0.85);
  soft.grid(2, 10, (r, c) => { const z = dashFront - (dashFront - backWallZ) * (c / 9), w = floorHW(z); return [(r ? -1 : 1) * w, floorY, z, T.carpet, ...UV_WHITE]; }, true, true);
  soft.add(roundBox(0.26, 0.17, Math.max(0.3, dashFront - pelvis.z - 0.05), 0.05), M(0, floorY + 0.07, (dashFront + pelvis.z + 0.05) / 2), T.carpet);
  soft.grid(2, 2, (r, c) => { const w = floorHW(dashFront); return [(c ? -1 : 1) * w, r ? belt - 0.1 : floorY, dashFront + (r ? 0.05 : 0), 0x101012, ...UV_WHITE]; }, true, false);
  // back wall (behind the last row): floor to the roof (or the parcel shelf under a sloping rear glass)
  const rearSkin = topAt(P, backWallZ, 0);
  const wallTop = Math.min((Number.isFinite(rearSkin) ? rearSkin : belt) - 0.04, I.id === 'legacy_gtr' ? 0.965 : rearSeats ? belt + 0.08 : maxTop - 0.04);
  soft.grid(2, 2, (r, c) => { const y = r ? wallTop : floorY, w = innerHW(backWallZ, Math.min(y, belt)); return [(c ? 1 : -1) * w, y, backWallZ, T.door, ...UV_WHITE]; }, true, false);
  if (I.id === 'legacy_gtr' || rearSeats || zRearG < backWallZ - 0.2) {
    // parcel shelf / boot cover from the wall back to the rear glass base
    const zEnd = I.id === 'legacy_gtr' ? -1.762 : Math.max(zRearG - 0.25, backWallZ - 0.6);
    soft.grid(2, 2, (r, c) => { const z = r ? zEnd : backWallZ; return [(c ? -1 : 1) * innerHW(z, belt), I.id === 'legacy_gtr' ? 0.965 - 0.045 * r : belt + 0.06, z, 0x111113, ...UV_WHITE]; }, true, true);
  }

  // --- door cards: follow the skin from the dash back to the wall, floor to the belt; armrest, pull, sill trim
  if (!I.movingCards) for (const s of [1, -1]) {
    const z0 = dashFront - 0.05, z1 = backWallZ + 0.02, rowsY = 5, colsZ = 12;
    soft.grid(rowsY, colsZ, (r, c) => {
      const y = floorY + (belt - floorY) * (r / (rowsY - 1)), z = z0 + (z1 - z0) * (c / (colsZ - 1));
      const col = r === rowsY - 1 ? T.dashTop : r >= 2 ? T.door : T.carpet;
      return [s * innerHW(z, y, 0.04), y, z, col, ...UV_WHITE];
    }, true, s > 0);
    const armZ = pelvis.z + 0.12, armY = pelvis.y + 0.16;
    soft.add(roundBox(0.07, 0.05, 0.42, 0.02), M(s * (innerHW(armZ, armY) - 0.04), armY, armZ), T.bolster);
    hard.add(roundBox(0.02, 0.025, 0.14, 0.008), M(s * (innerHW(armZ + 0.32, armY + 0.12) - 0.03), armY + 0.12, armZ + 0.32), T.trim);
    hard.add(new THREE.BoxGeometry(0.03, 0.012, Math.max(0.2, z0 - z1 - 0.1)), M(s * (innerHW((z0 + z1) / 2, belt) - 0.03), belt + 0.006, (z0 + z1) / 2), T.trim);
    if (T.wood) soft.add(new THREE.BoxGeometry(0.012, 0.035, 0.5), M(s * (innerHW(armZ + 0.1, belt - 0.08) - 0.035), belt - 0.08, armZ + 0.1), T.wood);
  }

  // --- dashboard: a swept profile across the cabin, clamped strictly inside the windscreen / A-pillar skin
  {
    const beltD = belt - 0.04;
    const prof: [number, number][] = [[dashFront + 0.01, beltD - 0.02], [dashFront - 0.05, beltD + 0.015], [dashRear + 0.12, beltD + 0.02], [dashRear + 0.02, beltD], [dashRear - 0.01, beltD - 0.05],
      [dashRear + 0.01, beltD - 0.22], [dashRear + 0.1, Math.max(floorY + 0.3, beltD - 0.36)], [dashFront, Math.max(floorY + 0.22, beltD - 0.4)]];
    const xs = 13;
    const dashHW = Math.min(innerHW(dashFront, beltD - 0.04, 0.075), innerHW(dashRear + 0.1, beltD - 0.04, 0.075), 0.72);
    soft.grid(prof.length, xs, (r, c) => {
      const x = -dashHW + 2 * dashHW * (c / (xs - 1)), [z, y] = prof[r];
      return [x * Math.min(1, innerHW(z, y, 0.075) / Math.max(0.2, dashHW)), y, z, r <= 2 ? T.dashTop : r <= 4 ? T.dash : T.trimHard, ...UV_WHITE];
    }, true, true);
    for (const s of [1, -1]) {                                              // end caps strictly inside the door / A-pillar skin
      const ring = prof.map(([z, y]) => new THREE.Vector3(s * Math.min(dashHW, innerHW(z, y, 0.075)), y, z));
      const cz = ring.reduce((a, q) => a + q.z, 0) / ring.length, cy = ring.reduce((a, q) => a + q.y, 0) / ring.length;
      const cx = Math.min(dashHW, innerHW(cz, cy, 0.075));
      soft.fan(new THREE.Vector3(s * cx, cy, cz), [...ring, ring[0].clone()], T.dash, new THREE.Vector3(s, 0, 0));
    }
    // accent stitch line + trim inlay across the fascia
    hard.add(new THREE.BoxGeometry(dashHW * 2 - 0.1, 0.022, 0.012), M(0, beltD - 0.07, dashRear - 0.012), T.wood ?? T.trim);
    soft.add(new THREE.BoxGeometry(dashHW * 2 - 0.12, 0.004, 0.004), M(0, beltD - 0.045, dashRear - 0.016), T.stitch);
    // vents
    for (const vx of [-dashHW + 0.12, -0.12, 0.12, dashHW - 0.12]) hard.add(roundBox(0.1, 0.035, 0.02, 0.008), M(vx, beltD - 0.11, dashRear - 0.012), 0x2a2b2e, UV_WHITE, true, 0.8);
    // binnacle over the dials, tucked low enough to stay clear of the driver's chin and side glass
    const bz = dashRear + 0.07, by = beltD + 0.015;
    soft.add(roundBox(0.38, 0.09, 0.16, 0.035), M(wheelPos.x, by, bz, -0.12), T.dashTop);
    const dialG = new THREE.PlaneGeometry(0.13, 0.13);
    for (let d = 0; d < 2; d++) {
      const g = dialG.clone();
      soft.add(g, M(wheelPos.x + (d ? -0.075 : 0.075), by - 0.03, bz - 0.081, 0.32, Math.PI, 0), 0xffffff, DIAL[d], false);
    }
    // centre stack + screen
    if (T.screen) {
      const big = cls === 'ev';
      const sw2 = big ? 0.34 : 0.22, sh2 = big ? 0.2 : 0.12;
      hard.add(roundBox(sw2 + 0.03, sh2 + 0.03, 0.03, 0.01), M(0, belt - 0.06 + (big ? 0.07 : 0), dashRear - 0.02, -0.2), T.trimHard);
      soft.add(new THREE.PlaneGeometry(sw2, sh2), M(0, belt - 0.06 + (big ? 0.07 : 0), dashRear - 0.037, -0.2, Math.PI, 0), 0xffffff, SCREEN, false);
    } else {
      hard.add(roundBox(0.22, 0.16, 0.05, 0.01), M(0, belt - 0.15, dashRear + 0.0, -0.15), T.trimHard);   // switch panel
      for (let i = 0; i < 6; i++) hard.add(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 8), M(-0.06 + (i % 3) * 0.06, belt - 0.13 - Math.floor(i / 3) * 0.05, dashRear - 0.03, Math.PI / 2), i === 0 ? 0xc0201a : 0x9a9da3);
    }
  }

  // --- centre console + shifter
  {
    const cz0 = dashRear - 0.02, cz1 = pelvis.z - 0.05, cy = floorY + 0.24;
    if (cls === 'ev') {
      soft.add(roundBox(0.24, 0.06, cz0 - cz1, 0.025), M(0, pelvis.y + 0.08, (cz0 + cz1) / 2), T.console);   // floating console
      hard.add(new THREE.BoxGeometry(0.04, pelvis.y + 0.05 - floorY, 0.04), M(0, (pelvis.y + 0.05 + floorY) / 2, cz0 - 0.08), T.trim);
      if (T.wood) soft.add(new THREE.BoxGeometry(0.2, 0.006, (cz0 - cz1) * 0.5), M(0, pelvis.y + 0.112, (cz0 + cz1) / 2 + 0.05), T.wood);
    } else {
      soft.add(roundBox(0.24, cy - floorY + 0.08, cz0 - cz1, 0.04), M(0, (cy + floorY) / 2, (cz0 + cz1) / 2), T.console);
      soft.add(roundBox(0.2, 0.04, 0.26, 0.018), M(0, cy + 0.06, cz1 + 0.15), T.bolster);                 // armrest lid
    }
    const sz = (cz0 + cz1) / 2 + 0.08;
    if (T.shifter === 'stick') {
      hard.add(new THREE.CylinderGeometry(0.008, 0.011, 0.26, 8), M(0, cy + 0.17, sz, -0.15), T.trim);
      soft.add(new THREE.SphereGeometry(0.03, 12, 9), M(0, cy + 0.3, sz + 0.02), 0x111111);
      soft.add(new THREE.CylinderGeometry(0.06, 0.07, 0.03, 12), M(0, cy + 0.055, sz), 0x0c0c0c);
    } else if (T.shifter === 'seq') {
      hard.add(new THREE.BoxGeometry(0.06, 0.03, 0.12), M(0, cy + 0.055, sz), T.trimHard);
      hard.add(new THREE.CylinderGeometry(0.009, 0.009, 0.24, 8), M(0, cy + 0.17, sz + 0.03, 0.25), 0xb8bcc2);
      soft.add(roundBox(0.035, 0.08, 0.035, 0.012), M(0, cy + 0.3, sz + 0.06, 0.25), 0x101010);
      if (cls === 'rally') hard.add(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 8), M(-0.03, cy + 0.2, sz - 0.18, 0.5), 0x2050c0);   // hydraulic handbrake
    } else if (T.shifter === 'auto') {
      soft.add(roundBox(0.05, 0.08, 0.07, 0.02), M(0, cy + 0.1, sz), 0x141414);
      hard.add(new THREE.BoxGeometry(0.1, 0.008, 0.16), M(0, cy + 0.06, sz), T.trim);
    } else if (T.shifter === 'paddle') {
      soft.add(roundBox(0.06, 0.05, 0.09, 0.02), M(0, cy + 0.085, sz), 0x141414);
      hard.add(new THREE.BoxGeometry(0.12, 0.008, 0.2), M(0, cy + 0.06, sz), T.trim);
    }
  }

  // --- pedal box + footrest (driver frame: feet at (0.4 +- 0.1, 0.3..0.4, 0.46..0.7))
  for (const [px, w] of [[0.48, 0.05], [0.4, 0.07], [0.31, 0.1]] as [number, number][]) {
    const q = dp(px, 0.36, 0.72);
    hard.add(roundBox(w, 0.09, 0.012, 0.004), M(q.x, Math.max(q.y, floorY + 0.08), q.z, -0.5), cls === 'track' || cls === 'rally' ? 0xa8acb2 : 0x1e1f22);
  }

  // --- seats (front pair around the avatar's pose; bench behind when the cabin has room)
  const seat = (sx: number, driver: boolean): void => {
    const c = dp(sx * 0.4, 0, 0), sy = pelvis.y - 0.065, z = pelvis.z;
    const kind = T.seatKind, bolsterH = kind === 'bucket' ? 0.11 : kind === 'sport' ? 0.08 : kind === 'vintage' ? 0.03 : 0.05;
    const rec = 0.3;
    // cushion
    soft.add(roundBox(0.48, 0.1, 0.5, 0.04), M(c.x, sy - 0.03, z + 0.13, 0.08), T.seatInsert);
    for (const b of [1, -1]) soft.add(roundBox(0.08, 0.1 + bolsterH, 0.48, 0.04), M(c.x + b * 0.235, sy - 0.02 + bolsterH * 0.5, z + 0.12, 0.08), T.bolster);
    // backrest, reclined about the hip
    const hip = new THREE.Vector3(c.x, sy + 0.02, z - 0.1);
    const back = (h: number, w: number, t: number, along: number, side: number, col: number, fwd = 0): void => {
      const pos = hip.clone().add(new THREE.Vector3(side, Math.cos(rec) * along, -Math.sin(rec) * along - Math.cos(rec) * fwd)).add(new THREE.Vector3(0, Math.sin(rec) * fwd, 0));
      soft.add(roundBox(w, h, t, Math.min(0.045, t * 0.45)), M(pos.x, pos.y, pos.z - 0.06, -rec), col);
    };
    back(0.6, 0.46, 0.1, 0.32, 0, T.seatInsert);
    for (const b of [1, -1]) back(0.56, 0.08, 0.12 + bolsterH * 0.8, 0.3, b * 0.235, T.bolster, bolsterH * 0.35);
    soft.add(new THREE.BoxGeometry(0.035, 0.5, 0.004), M(c.x, hip.y + Math.cos(rec) * 0.3, hip.z - Math.sin(rec) * 0.3 - 0.008, -rec), T.stitch);
    if (kind === 'bucket') {
      back(0.22, 0.3, 0.1, 0.72, 0, T.bolster);                            // integrated head support with harness slots
      for (const b of [1, -1]) back(0.06, 0.05, 0.11, 0.6, b * 0.09, 0x050505);
    } else if (kind === 'vintage') {
      back(0.1, 0.4, 0.09, 0.66, 0, T.seat);
    } else {
      back(0.16, 0.24, 0.09, 0.78, 0, T.seat);                              // separate headrest on two posts
      for (const b of [1, -1]) { const a = hip.clone().add(new THREE.Vector3(b * 0.07, Math.cos(rec) * 0.6, -Math.sin(rec) * 0.6 - 0.06)); tube(hard, a, a.clone().add(new THREE.Vector3(0, Math.cos(rec) * 0.1, -Math.sin(rec) * 0.1)), 0.006, T.trim, 6); }
    }
    // runners / base
    hard.add(new THREE.BoxGeometry(0.4, 0.05, 0.42), M(c.x, sy - 0.11, z + 0.12), 0x1a1b1d);
    // harness on the driver's bucket (the AI's stand-in sits in it; the player's avatar wears it)
    if (T.harness !== null && driver) {
      for (const b of [1, -1]) soft.add(new THREE.BoxGeometry(0.045, 0.5, 0.006), M(c.x + b * 0.085, hip.y + 0.42, hip.z - 0.2, -rec - 0.9), T.harness);
      soft.add(new THREE.BoxGeometry(0.4, 0.045, 0.006), M(c.x, sy + 0.04, z + 0.02, -1.2), T.harness);
    }
  };
  seat(1, true); if(I.id!=='vesper_51')seat(-1, false);
  if (rearSeats) {
    const bz = pelvis.z - 0.85, by = Math.max(pelvis.y - 0.02, floorY + 0.25), bw = Math.min(innerHW(bz, by + 0.1) - 0.06, 0.66);
    if (bw > 0.3) {
      soft.add(roundBox(bw * 2, 0.11, 0.46, 0.04), M(0, by - 0.05, bz + 0.1, 0.06), T.seatInsert);
      soft.add(roundBox(bw * 2, Math.max(0.3, Math.min(0.56, (topAt(P, bz - 0.25, 0) || 1.3) - by - 0.12)), 0.11, 0.04), M(0, by + 0.27, bz - 0.2, -0.22), T.seatInsert);
      for (const b of [-0.4, 0, 0.4]) soft.add(roundBox(0.2, 0.1, 0.07, 0.03), M(b * bw / 0.66, by + 0.6, bz - 0.27, -0.22), T.seat);
    }
  }

  // --- headliner: the roof's inside from the windscreen header to the rear glass
  {
    const zf = Math.min(zRoofF, dashFront - 0.25), zr = Math.max(zRoofR, backWallZ + 0.02);
    if (zf - zr > 0.3) {
      const cols = 12, rows = 7;
      soft.grid(rows, cols, (r, c) => {
        const z = zf - (zf - zr) * (c / (cols - 1));
        let ax = 0; for (let a = 0; a < 1.0; a += 0.04) { const t = topAt(P, z, a); if (t === t && t > maxTop - 0.16) ax = a; else break; }
        const x = (-1 + 2 * (r / (rows - 1))) * Math.max(0.2, ax - 0.06);
        const y = (topAt(P, z, x) || maxTop) - 0.035;
        return [x, y, z, T.headliner, ...UV_WHITE];
      }, true, true);
      // rear-view mirror under the header
      soft.add(roundBox(0.22, 0.06, 0.03, 0.015), M(0, (topAt(P, zf, 0) || maxTop) - 0.1, zf - 0.03, 0.1), 0x111112);
    }
  }

  // --- roll cage (track, rally): main hoop behind the seats, A-pillar bars, roof rails, door bars, a diagonal
  if (T.cage !== null) {
    const r = 0.021, col = T.cage, inset = 0.075;
    const hoopZ = pelvis.z - 0.42, frontZ = Math.min(dashFront - 0.2, zRoofF);
    // the tubes are rigid: their axis points are fitted inside the shell (a tube's own vertices are never squashed)
    const inside = (v: THREE.Vector3, m: number): THREE.Vector3 => {
      for (let k = 0; k < 2; k++) {
        const hw = limitHW(v.z, v.y); if (hw === hw && Math.abs(v.x) > hw - m) v.x = Math.sign(v.x) * Math.max(0, hw - m);
        const tp = topAt(P, v.z, v.x); if (tp === tp && v.y > tp - m) v.y = tp - m;
      }
      return v;
    };
    const bar = (a: THREE.Vector3, b: THREE.Vector3, rr: number): void => {
      // bent to the body: every ~20 cm of the run is fitted inside the shell, like a cage tube formed to the roof and pillars
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.2));
      let prev = inside(a.clone(), rr + 0.035);
      for (let k = 1; k <= n; k++) { const q = inside(a.clone().lerp(b, k / n), rr + 0.035); tube(hard, prev, q, rr, col, 8, false); prev = q; }
    };
    const roofAt = (z: number): number => (topAt(P, z, 0) || maxTop) - 0.06;
    const side = (s: number, z: number, y: number): THREE.Vector3 => new THREE.Vector3(s * Math.max(0.2, innerHW(z, y, inset)), y, z);
    const hoop = (z: number): THREE.Vector3[] => {
      const yTop = roofAt(z), pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) { const y = floorY + (yTop - 0.06 - floorY) * (k / 4); pts.push(side(1, z, y)); }
      const tl = pts[pts.length - 1];
      pts.push(new THREE.Vector3(tl.x * 0.6, yTop, z), new THREE.Vector3(-tl.x * 0.6, yTop, z));
      for (let k = 4; k >= 0; k--) { const y = floorY + (yTop - 0.06 - floorY) * (k / 4); pts.push(side(-1, z, y)); }
      return pts;
    };
    const main = hoop(hoopZ);
    for (let i = 0; i + 1 < main.length; i++) bar(main[i], main[i + 1], r);
    bar(main[1], main[main.length - 3], r * 0.9);                 // harness bar / diagonal
    bar(main[0], main[6], r * 0.9);
    for (const s of [1, -1]) {
      // A-pillar bar: from the dash foot up the screen's edge to the roof, then a roof rail back to the hoop
      const a0 = side(s, dashFront - 0.05, floorY + 0.05), a1 = side(s, dashFront - 0.05, belt), a2 = side(s, frontZ, roofAt(frontZ) - 0.06), top = main[s > 0 ? 5 : 6];
      bar(a0, a1, r); bar(a1, a2, r); bar(a2, new THREE.Vector3(top.x, top.y, hoopZ), r);
      // door bars (an X)
      const h0 = main[s > 0 ? 0 : main.length - 1], h2 = main[s > 0 ? 2 : main.length - 3];
      const d0 = side(s, dashFront - 0.08, floorY + 0.08), d1 = side(s, dashFront - 0.08, belt - 0.12);
      bar(h0, d1, r * 0.9); bar(h2, d0, r * 0.9);
      // rear stays down to the rear floor
      if (backWallZ < hoopZ - 0.25) bar(main[s > 0 ? 4 : main.length - 5], side(s, backWallZ + 0.05, floorY + 0.1), r * 0.9);
    }
    // fire extinguisher on the passenger floor
    hard.add(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 10), M(-0.4, floorY + 0.06, pelvis.z + 0.45, Math.PI / 2), 0xb3171a);
  }

  // --- the steering wheel (own mesh: it turns), in the wheel's frame (rim in the xy plane, the driver looks down +z)
  {
    const rimR = 0.175, rimT = cls === 'track' || cls === 'rally' ? 0.019 : 0.017;
    const flat = cls === 'track' || cls === 'gt' || cls === 'rally';
    const rim = new THREE.TorusGeometry(rimR, rimT, I.lean ? 6 : 8, I.lean ? 24 : 32);
    if (flat) {                                                               // flat-bottom
      const p = rim.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < -rimR * 0.78) p.setY(i, -rimR * 0.78 + (p.getY(i) + rimR) * 0.15);
    }
    sw.add(rim, new THREE.Matrix4(), cls === 'ev' ? 0x2a2b2e : 0x111112, UV_WHITE, false);
    for (const a of [0, Math.PI, -Math.PI / 2]) sw.add(new THREE.BoxGeometry(rimR * 0.9, 0.028, 0.014).translate(rimR * 0.46, 0, 0), new THREE.Matrix4().makeRotationZ(a), cls === 'muscle' ? 0xb8bcc2 : 0x1c1d20, UV_WHITE, false);
    sw.add(new THREE.CylinderGeometry(0.062, 0.066, 0.045, 14).rotateX(Math.PI / 2), new THREE.Matrix4(), 0x18191b, UV_WHITE, false);
    if (cls !== 'street' && cls !== 'ev') sw.add(new THREE.BoxGeometry(0.02, 0.034, 0.04), M(0, rimR, 0), I.accent, UV_WHITE, false);
    if (cls === 'track' || cls === 'rally') for (const s of [1, -1]) sw.add(new THREE.BoxGeometry(0.035, 0.012, 0.012), M(s * 0.04, -0.02, -0.024), [0xc0201a, 0x1f6fd0][s > 0 ? 0 : 1], UV_WHITE, false);
    // column + shroud from the wheel into the dash (static, so it goes in the cabin)
    const colEnd = wheelPos.clone().add(new THREE.Vector3(0, Math.sin(-wheelTilt) * 0.3 * 0, 0.3)).add(new THREE.Vector3(0, -0.1, 0));
    tube(hard, wheelPos.clone().add(new THREE.Vector3(0, -0.01, 0.04)), colEnd, 0.03, 0x111214, 10);
    soft.add(roundBox(0.12, 0.09, 0.2, 0.03), M(wheelPos.x, wheelPos.y - 0.06, wheelPos.z + 0.17, wheelTilt), 0x141416);
  }

  // --- the mid level: a dark low cabin (floor, dash block, seat blocks, back wall) so the tinted glass never shows straight through
  {
    const hw = Math.min(innerHW(pelvis.z, belt - 0.12, 0.07), innerHW(dashFront, belt - 0.12, 0.08), 0.72);
    fill.add(new THREE.BoxGeometry(hw * 2, 0.05, dashFront - backWallZ), M(0, floorY, (dashFront + backWallZ) / 2), 0x161618);
    fill.add(new THREE.BoxGeometry(hw * 2, Math.max(0.12, belt - floorY - 0.24), Math.max(0.2, dashFront - dashRear)), M(0, (belt - 0.04 + floorY + 0.2) / 2, (dashFront + dashRear) / 2), 0x18191b);
    for (const s of [1, -1]) {
      fill.add(new THREE.BoxGeometry(0.48, 0.12, 0.5), M(s * 0.4 + D.x, pelvis.y - 0.08, pelvis.z + 0.12), T.seat);
      fill.add(new THREE.BoxGeometry(0.46, 0.7, 0.12), M(s * 0.4 + D.x, pelvis.y + 0.3, pelvis.z - 0.2, -0.3), T.seat);
    }
    fill.add(new THREE.BoxGeometry(hw * 2, Math.max(0.2, wallTop - floorY), 0.04), M(0, (wallTop + floorY) / 2, backWallZ), 0x141416);
  }

  // --- the stand-in driver (driver group frame, scancar buildDriver): suit or street clothes, helmet or a head of hair
  {
    const race = cls === 'track' || cls === 'rally' || cls === 'gt';
    const h = [...I.id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const shirt = race ? 0x1a1b20 : [0x2f4a6b, 0x6b2f2f, 0x3d3d3d, 0x5a5f3a, 0xd8d8d2, 0x23324a][h % 6];
    const skin = [0xc89a7a, 0x8d5a3b, 0xe2b496, 0x5b3a26][(h >> 3) % 4];
    const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, col: number): void => {
      const len = a.distanceTo(b);
      const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), I.lean ? 2 : 3, I.lean ? 6 : 8);
      drv.add(g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UPV, b.clone().sub(a).normalize()), V(1, 1, 1)), col, UV_WHITE, false);
    };
    const X = 0.4;
    limb(V(X, 0.58, -0.22), V(X, 0.88, -0.4), 0.14, shirt);
    const wheelLocal = V(X, 0.9, 0.38);
    for (const s of [1, -1]) {
      const sh = V(X + s * 0.19, 0.9, -0.4), el = V(X + s * 0.25, 0.8, 0.0), hd = wheelLocal.clone().add(V(s * 0.15, 0.06, -0.05));
      limb(sh, el, 0.048, shirt); limb(el, hd, 0.042, race ? shirt : skin);
      drv.add(new THREE.SphereGeometry(0.045, 8, 6), M(hd.x, hd.y, hd.z), race ? 0x0c0c0e : skin, UV_WHITE, false);
      const hip = V(X + s * 0.1, 0.55, -0.15), knee = V(X + s * 0.11, 0.62, 0.22), ank = V(X + s * 0.1, 0.42, 0.62);
      limb(hip, knee, 0.072, race ? shirt : 0x24262b); limb(knee, ank, 0.058, race ? shirt : 0x24262b);
    }
    limb(V(X, 0.98, -0.44), V(X, 1.05, -0.45), 0.055, race ? shirt : skin);
    if (race) {
      drv.add(new THREE.SphereGeometry(0.152, I.lean ? 10 : 14, I.lean ? 7 : 10), M(X, 1.14, -0.47, 0, 0, 0, 0.92, 1, 1.1), 0xeeeeef, UV_WHITE, false);
      drv.add(new THREE.SphereGeometry(0.156, 12, 6, Math.PI / 2 - 0.95, 1.9, 1.2, 0.5), M(X, 1.14, -0.47, 0.05, 0, 0, 0.93, 1, 1.11), 0x0a1018, UV_WHITE, false);
      drv.add(new THREE.BoxGeometry(0.03, 0.02, 0.3), M(X, 1.29, -0.47), I.accent, UV_WHITE, false);
    } else {
      drv.add(new THREE.SphereGeometry(0.105, 12, 9), M(X, 1.13, -0.44, 0, 0, 0, 0.9, 1.05, 1.0), skin, UV_WHITE, false);
      drv.add(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), M(X, 1.145, -0.46, -0.35, 0, 0, 0.92, 1, 1.02), [0x1b1410, 0x3a2a1c, 0x0d0d0d, 0x6b5a45][h % 4], UV_WHITE, false);
    }
  }

  // fit the cabin inside the measured shell: pull every vertex in from the skin and down from the roof / glass
  const clampBin = (b: Bin): void => {
    for (let i = 0; i < b.count; i++) {
      if (!b.clamp[i]) continue;
      const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2];
      const hw = limitHW(z, y);
      let nx = x, ny = y;
      const sport = cls === 'gt' || cls === 'track' || I.id === 'ironhide' || I.id === 'terracorsa';
      const sideMargin = sport ? 0.095 : y > 0.72 ? 0.065 : 0.045;
      // Door scoops and side intakes can sit well inside the widest skin.
      if (sport) nx = Math.sign(x) * Math.min(Math.abs(x), I.id === 'terracorsa' ? 0.53 : I.id === 'ironhide' ? 0.57 : 0.69);
      if (hw === hw && Math.abs(nx) > hw - sideMargin) nx = Math.sign(x) * Math.max(0, hw - sideMargin);
      const tp = topAt(P, z, nx);
      if (tp === tp && tp > belt - 0.25 && ny > tp - 0.035) ny = tp - 0.035;              // (lower tops are holes in the scan's skin)
      b.pos[i * 3] = nx; b.pos[i * 3 + 1] = ny;
    }
  };
  clampBin(soft); clampBin(hard); clampBin(fill);
  // a cheap ambient term baked in: footwells and the lower door cards darker than the dash top
  const ao = (b: Bin, roof: number): void => {
    for (let i = 0; i < b.count; i++) {
      if (!b.clamp[i]) continue;
      const k = 0.62 + 0.38 * Math.max(0, Math.min(1, (b.pos[i * 3 + 1] - floorY) / Math.max(0.3, roof - floorY)));
      b.col[i * 3] *= k; b.col[i * 3 + 1] *= k; b.col[i * 3 + 2] *= k;
    }
  };
  ao(soft, belt + 0.05); ao(hard, belt + 0.05);

  const softG = I.noCabin ? lin.build() : soft.build();
  const out: InteriorParts = {
    soft: softG, hard: I.noCabin ? null : hard.build(), wheel: I.noCabin ? null : sw.build(), fill: fill.build(), driver: I.noCabin ? null : drv.build(),
    wheelPos, wheelTilt,
    info: { cls, belt, floorY, cabinZ: [dashFront, backWallZ], archClear: +liners.minClear.toFixed(3), bumpRoom: +liners.bumpRoom.toFixed(3), lipRoom: +liners.lipRoom.toFixed(3), tris: { near: 0, mid: 0, wheel: 0, driver: 0 } },
  };
  out.info.tris = { near: triCount(out.soft) + triCount(out.hard), mid: triCount(out.fill), wheel: triCount(out.wheel), driver: triCount(out.driver) };
  return out;
}

// ---------------------------------------------------------------- per car

const _partsCache = new Map<string, InteriorParts>();

export interface CarInterior {
  /** the LOD (near cabin + liners / mid fill + liners / nothing): add it to the car group */
  lod: THREE.LOD;
  /** the stand-in driver (add it to the car's 'driver' group) or null */
  driver: THREE.Object3D | null;
  steeringWheel: THREE.Object3D | null;
  wheelPos: THREE.Vector3; wheelTilt: number;
  info: InteriorParts['info'] & { draws: { near: number; mid: number; far: number } };
  /** per frame: the steering wheel follows the road-wheel angle (same ratio as the cockpit, carKit) */
  update: (steer: number) => void;
}

/** build (or reuse per model) the interior of one car; `key` identifies the model + probe source */
export function createCarInterior(key: string, lean: boolean, make: () => InteriorInput): CarInterior {
  key = `${key}${lean ? ':lean' : ''}`;
  let parts = _partsCache.get(key);
  if (!parts) { parts = buildInteriorParts(make()); _partsCache.set(key, parts); }
  const { soft, hard } = materials();
  const lod = installScreenSizeLod(new THREE.LOD());
  lod.name = 'apex-interior';
  lod.userData.apexInterior = true;
  const near = new THREE.Group(), mid = new THREE.Group(), far = new THREE.Group();
  near.name = 'interior-near'; mid.name = 'interior-mid';
  const mesh = (g: THREE.BufferGeometry | null, m: THREE.Material, parent: THREE.Object3D, name: string): THREE.Mesh | null => {
    if (!g) return null;
    const me = new THREE.Mesh(g, m); me.name = name; me.receiveShadow = true; me.matrixAutoUpdate = false; me.updateMatrix();
    // never into the shadow map (region.ts turns castShadow on for every big mesh of the player's car; the shell already shadows the cabin)
    Object.defineProperty(me, 'castShadow', { get: () => false, set: () => undefined });
    parent.add(me); return me;
  };
  mesh(parts.soft, soft, near, 'interior-soft');
  mesh(parts.hard, hard, near, 'interior-hard');
  let wheel: THREE.Object3D | null = null;
  if (parts.wheel) {
    const col = new THREE.Group();
    col.position.copy(parts.wheelPos); col.rotation.x = parts.wheelTilt;
    const w = new THREE.Mesh(parts.wheel, soft); w.name = 'interior-steering-wheel'; w.receiveShadow = true;
    col.add(w); near.add(col); wheel = w;
  }
  mesh(parts.fill, soft, mid, 'interior-fill');
  lod.addLevel(near, 0);
  lod.addLevel(mid, lean ? 16 : 34);
  lod.addLevel(far, lean ? 110 : 220);
  // the cabin hides in the in-car views like the panel liners (region.ts: userData.cabinLiner): the cockpit kit takes over there
  // (on the LOD itself: the LOD switches its levels' own visibility every frame)
  lod.userData.cabinLiner = true;
  let driver: THREE.Object3D | null = null;
  if (parts.driver) {
    const dl = installScreenSizeLod(new THREE.LOD());
    dl.name = 'interior-driver';
    const fig = new THREE.Mesh(parts.driver, soft); fig.receiveShadow = true;
    dl.addLevel(fig, 0); dl.addLevel(new THREE.Group(), lean ? 40 : 90);
    driver = dl;
  }
  let lastSteer = NaN;
  return {
    lod, driver, steeringWheel: wheel, wheelPos: parts.wheelPos.clone(), wheelTilt: parts.wheelTilt,
    info: { ...parts.info, draws: { near: (parts.soft ? 1 : 0) + (parts.hard ? 1 : 0) + (parts.wheel ? 1 : 0), mid: parts.fill ? 1 : 0, far: 0 } },
    update(steer: number): void {
      if (!wheel || steer === lastSteer) return;
      lastSteer = steer;
      wheel.rotation.z = -Math.max(-2.6, Math.min(2.6, steer * 14));
    },
  };
}
