// Opus 8.4 — photoreal surface kit for the indoor halls.
//
// Procedural PBR texture sets (albedo, normal, roughness) painted once on canvas and cached for
// the life of the page: plaster, wood veneer, cedar slats, velvet, gold leaf, ashlar stone,
// patterned carpet, acoustic cell panelling and organ tin. Albedo is near-neutral so one set serves
// every hall: the hall's palette tints it through `material.color`. The scene's PMREM environment
// (orchestraHallStage.ts) supplies the reflections that make gilt, lacquer and tin read as real.
//
// `SurfaceMerger` collects detail geometry per material, projects metre-scaled box UVs from the
// world-space normal (so a 36 m wall and a 0.3 m baluster carry the same grain size) and merges
// each bucket into ONE mesh: hundreds of mouldings cost one draw call per material.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type SurfaceKind =
  | 'plaster' | 'wood' | 'cedar' | 'velvet' | 'gilt' | 'stone' | 'carpet' | 'acoustic' | 'tin';

interface SurfaceSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  /** metres covered by one texture tile */
  tileM: number;
}

const SIZE = 512;

// ── tileable noise ──────────────────────────────────────────────────────────
function ih(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise periodic in `period` lattice cells; u,v in tile units (0..1). */
function pn(u: number, v: number, period: number, seed: number): number {
  const x = u * period, y = v * period;
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  const m = (a: number) => ((a % period) + period) % period;
  const a = ih(m(xi), m(yi), seed), b = ih(m(xi + 1), m(yi), seed);
  const c = ih(m(xi), m(yi + 1), seed), d = ih(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function pfbm(u: number, v: number, period: number, seed: number, oct = 4): number {
  let s = 0, amp = 0.5, p = period;
  for (let i = 0; i < oct; i++) { s += amp * pn(u, v, p, seed + i * 31); p *= 2; amp *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── painting ────────────────────────────────────────────────────────────────
interface Pixel { r: number; g: number; b: number; h: number; rough: number }
type Painter = (u: number, v: number, out: Pixel) => void;

function paint(painter: Painter, normalStrength: number, tileM: number): SurfaceSet {
  const n = SIZE * SIZE;
  const alb = new Uint8ClampedArray(n * 4), rgh = new Uint8ClampedArray(n * 4), nrm = new Uint8ClampedArray(n * 4);
  const height = new Float32Array(n);
  const px: Pixel = { r: 1, g: 1, b: 1, h: 0, rough: 0.8 };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      px.r = px.g = px.b = 1; px.h = 0; px.rough = 0.8;
      painter((x + 0.5) / SIZE, (y + 0.5) / SIZE, px);
      const i = y * SIZE + x, o = i * 4;
      alb[o] = px.r * 255; alb[o + 1] = px.g * 255; alb[o + 2] = px.b * 255; alb[o + 3] = 255;
      const rv = clamp01(px.rough) * 255;
      rgh[o] = rv; rgh[o + 1] = rv; rgh[o + 2] = rv; rgh[o + 3] = 255;
      height[i] = px.h;
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const l = height[y * SIZE + ((x + SIZE - 1) % SIZE)], r = height[y * SIZE + ((x + 1) % SIZE)];
      const u = height[((y + SIZE - 1) % SIZE) * SIZE + x], d = height[((y + 1) % SIZE) * SIZE + x];
      let nx = (l - r) * normalStrength, ny = (d - u) * normalStrength, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      const o = (y * SIZE + x) * 4;
      nrm[o] = (nx * 0.5 + 0.5) * 255; nrm[o + 1] = (ny * 0.5 + 0.5) * 255; nrm[o + 2] = (nz * 0.5 + 0.5) * 255; nrm[o + 3] = 255;
    }
  }
  const tex = (data: Uint8ClampedArray, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = SIZE; c.height = SIZE;
    c.getContext('2d')!.putImageData(new ImageData(data, SIZE, SIZE), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(alb, true), normalMap: tex(nrm, false), roughnessMap: tex(rgh, false), tileM };
}

// Wood grain shared by veneer and cedar: rings warped by noise, running along v.
function grain(u: number, v: number, seed: number, rings: number): number {
  const w = pfbm(u, v, 4, seed, 3);
  const g = Math.sin((u * rings + w * 3.2 + pn(u, v, 32, seed + 5) * 0.4) * Math.PI * 2);
  return g * 0.5 + 0.5;
}

const PAINTERS: Record<SurfaceKind, () => SurfaceSet> = {
  plaster: () => paint((u, v, p) => {
    const mott = pfbm(u, v, 3, 11, 4);
    const stip = pfbm(u, v, 64, 12, 2);
    const k = 0.86 + 0.12 * mott - 0.04 * stip;
    p.r = k; p.g = k * 0.99; p.b = k * 0.97;
    p.h = stip * 0.6 + mott * 0.4;
    p.rough = 0.78 + 0.14 * stip;
  }, 2.2, 2.0),

  wood: () => paint((u, v, p) => {
    // 6 vertical veneer leaves per tile, each its own cut of the log, hairline seams between
    const leaves = 6;
    const li = Math.floor(u * leaves), lu = u * leaves - li;
    const tone = 0.82 + 0.18 * ih(li, 3, 21);
    const g = grain(lu * 0.35 + li * 0.37, v, 23 + li, 7);
    const fleck = pn(u, v, 96, 24);
    const seam = smooth(0.0, 0.012, lu) * smooth(0.0, 0.012, 1 - lu);
    const k = tone * (0.78 + 0.22 * g) * (0.96 + 0.04 * fleck) * (0.55 + 0.45 * seam);
    p.r = k; p.g = k * 0.93; p.b = k * 0.86;
    p.h = g * 0.25 + seam * 0.75;
    p.rough = 0.36 + 0.2 * (1 - g) + 0.3 * (1 - seam);
  }, 3.0, 1.4),

  cedar: () => paint((u, v, p) => {
    // horizontal slats with a shadow gap: the vineyard hall's warm cedar cladding
    const slats = 8;
    const si = Math.floor(v * slats), sv = v * slats - si;
    // boards are long: break the run at a staggered butt joint so rows are not endless stripes
    const butt = (u + ih(si, 9, 43)) % 1;
    const joint = smooth(0.0, 0.004, butt) * smooth(0.0, 0.004, 1 - butt);
    const g = grain(v * 0.5 + si * 0.21, u * 0.6, 41 + si, 4);
    const tone = 0.9 + 0.1 * ih(si, 7, 42);
    const gap = smooth(0.0, 0.035, sv) * smooth(0.0, 0.035, 1 - sv) * joint;
    const k = tone * (0.82 + 0.18 * g) * (0.62 + 0.38 * gap);
    p.r = k; p.g = k * 0.9; p.b = k * 0.8;
    p.h = gap;
    p.rough = 0.55 + 0.2 * (1 - g);
  }, 3.0, 2.4),

  velvet: () => paint((u, v, p) => {
    const nap = pfbm(u, v, 48, 51, 3);
    const crush = pfbm(u + 0.3 * pn(u, v, 3, 53), v, 5, 52, 3);
    const k = 0.78 + 0.16 * crush + 0.06 * nap;
    p.r = k; p.g = k; p.b = k;
    p.h = crush * 0.7 + nap * 0.3;
    p.rough = 0.88 + 0.08 * nap;
  }, 1.4, 0.8),

  gilt: () => paint((u, v, p) => {
    // gold leaf laid in squares: faint overlapping seams, burnish varies leaf to leaf
    const n = 6;
    const ox = (Math.floor(v * n) % 2) * 0.5;
    const lu = (u * n + ox) % 1, lv = (v * n) % 1;
    const leaf = ih(Math.floor(u * n + ox), Math.floor(v * n), 61);
    const seam = Math.min(smooth(0, 0.03, lu), smooth(0, 0.03, lv));
    const hammer = pfbm(u, v, 24, 62, 3);
    const k = 0.9 + 0.08 * leaf - 0.1 * (1 - seam);
    p.r = k; p.g = k * 0.97; p.b = k * 0.9;
    p.h = hammer * 0.5 + seam * 0.5;
    p.rough = 0.16 + 0.22 * leaf + 0.18 * hammer + 0.2 * (1 - seam);
  }, 1.2, 0.6),

  stone: () => paint((u, v, p) => {
    // ashlar: 3 courses x 2 blocks per tile, alternate courses offset half a block
    const courses = 3, blocks = 2;
    const ci = Math.floor(v * courses), cv = v * courses - ci;
    const off = (ci % 2) * 0.5;
    const bu = u * blocks + off, bi = Math.floor(bu), bv = bu - bi;
    const joint = Math.min(smooth(0, 0.025, cv), smooth(0, 0.025, 1 - cv), smooth(0, 0.018, bv), smooth(0, 0.018, 1 - bv));
    const block = ih(((bi % blocks) + blocks) % blocks, ci, 71);
    const mott = pfbm(u, v, 6, 72, 4);
    const pit = pfbm(u, v, 80, 73, 2);
    const k = (0.72 + 0.14 * block + 0.14 * mott) * (0.5 + 0.5 * joint) - 0.05 * smooth(0.7, 0.9, pit);
    p.r = k; p.g = k * 0.97; p.b = k * 0.91;
    p.h = joint * 0.75 + mott * 0.15 + (1 - pit) * 0.1;
    p.rough = 0.82 + 0.12 * pit;
  }, 3.4, 2.4),

  carpet: () => paint((u, v, p) => {
    // a quiet woven diamond with a small medallion, under a fibre texture
    const du = Math.abs(((u * 4) % 1) - 0.5), dv = Math.abs(((v * 4) % 1) - 0.5);
    const diamond = smooth(0.40, 0.44, du + dv) * (1 - smooth(0.46, 0.5, du + dv));
    const med = 1 - smooth(0.06, 0.1, Math.hypot(((u * 4) % 1) - 0.5, ((v * 4) % 1) - 0.5));
    const fibre = pfbm(u, v, 128, 81, 2);
    const k = (0.8 - 0.22 * diamond + 0.15 * med) * (0.9 + 0.1 * fibre);
    p.r = k; p.g = k; p.b = k;
    p.h = fibre;
    p.rough = 0.95;
  }, 1.0, 1.6),

  acoustic: () => paint((u, v, p) => {
    // the 'white skin': gypsum panels milled into a field of irregular shallow cells
    const cells = 7;
    let best = 9, second = 9;
    const cx = u * cells, cy = v * cells;
    const xi = Math.floor(cx), yi = Math.floor(cy);
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = xi + i, gy = yi + j;
        const wx = ((gx % cells) + cells) % cells, wy = ((gy % cells) + cells) % cells;
        const fx = gx + 0.2 + 0.6 * ih(wx, wy, 91), fy = gy + 0.2 + 0.6 * ih(wx, wy, 92);
        const d = Math.hypot(cx - fx, cy - fy);
        if (d < best) { second = best; best = d; } else if (d < second) second = d;
      }
    }
    const ridge = smooth(0.0, 0.12, second - best);
    const dish = 1 - best * best * 0.9;
    const k = 0.9 + 0.06 * pfbm(u, v, 8, 93, 3) - 0.12 * (1 - ridge);
    p.r = k; p.g = k * 0.99; p.b = k * 0.96;
    p.h = (1 - ridge) * 0.6 - dish * 0.4;
    p.rough = 0.62;
  }, 4.0, 1.6),

  tin: () => paint((u, v, p) => {
    // spotted organ metal: soft crystalline spangles in polished tin-lead
    const spots = pfbm(u, v, 20, 101, 2);
    const spangle = smooth(0.55, 0.7, spots);
    const k = 0.84 + 0.1 * spangle;
    p.r = k; p.g = k; p.b = k * 0.98;
    p.h = spangle * 0.3;
    p.rough = 0.16 + 0.16 * spangle;
  }, 0.8, 0.9),
};

const cache = new Map<SurfaceKind, SurfaceSet>();
export function surfaceSet(kind: SurfaceKind): SurfaceSet {
  let s = cache.get(kind);
  if (!s) { s = PAINTERS[kind](); cache.set(kind, s); }
  return s;
}

/** A PBR material for `kind`, tinted to `color`. Textures are shared and cached: dispose the
 *  material only, never its maps. */
export function surfaceMaterial(kind: SurfaceKind, color: number, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const s = surfaceSet(kind);
  const base: THREE.MeshPhysicalMaterialParameters = {
    color,
    map: s.map,
    normalMap: s.normalMap,
    roughnessMap: s.roughnessMap,
    roughness: 1,
    metalness: 0,
  };
  switch (kind) {
    case 'gilt': Object.assign(base, { metalness: 1, envMapIntensity: 1.2, normalScale: new THREE.Vector2(0.6, 0.6) }); break;
    case 'tin': Object.assign(base, { metalness: 1, envMapIntensity: 1.1 }); break;
    case 'wood': Object.assign(base, { clearcoat: 0.35, clearcoatRoughness: 0.35, normalScale: new THREE.Vector2(0.5, 0.5) }); break;
    case 'cedar': Object.assign(base, { normalScale: new THREE.Vector2(0.8, 0.8) }); break;
    case 'velvet': Object.assign(base, { sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35), normalScale: new THREE.Vector2(0.4, 0.4) }); break;
    case 'plaster': Object.assign(base, { normalScale: new THREE.Vector2(0.35, 0.35) }); break;
    case 'stone': Object.assign(base, { normalScale: new THREE.Vector2(0.9, 0.9) }); break;
    case 'carpet': Object.assign(base, { normalScale: new THREE.Vector2(0.3, 0.3) }); break;
    case 'acoustic': Object.assign(base, { normalScale: new THREE.Vector2(1.0, 1.0) }); break;
  }
  // Clearcoat (wood) and sheen (velvet) need the physical shader; walls, stone and metal do not,
  // and they fill most of the frame, so they use the cheaper standard one.
  const physical = kind === 'wood' || kind === 'velvet';
  const mat = physical
    ? new THREE.MeshPhysicalMaterial({ ...base, ...opts })
    : new THREE.MeshStandardMaterial({ ...(base as THREE.MeshStandardMaterialParameters), ...(opts as THREE.MeshStandardMaterialParameters) });
  mat.userData.tileM = s.tileM;
  return mat;
}

/** World-scaled box projection: each vertex takes UVs from the two axes across its normal. */
export function projectBoxUV(geo: THREE.BufferGeometry, tileM: number): void {
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u: number, v: number;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (az >= ay) { u = p.getX(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getZ(i); }
    uv[i * 2] = u / tileM; uv[i * 2 + 1] = v / tileM;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Collect detail pieces per material, then merge each bucket into one mesh. */
export class SurfaceMerger {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private v = new THREE.Vector3();

  /** Add `geo` (consumed) placed at x,y,z with euler rotation and optional scale. */
  add(mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    this.m4.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    const keepUV = Boolean(mat.userData.keepUV) && g.getAttribute('uv');
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && !(keepUV && name === 'uv')) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    g.applyMatrix4(this.m4);
    // `keepUV` materials (stained glass, artwork) keep the geometry's own 0..1 UVs
    if (!keepUV) projectBoxUV(g, (mat.userData.tileM as number | undefined) ?? 1);
    let list = this.buckets.get(mat);
    if (!list) { list = []; this.buckets.set(mat, list); }
    list.push(g);
  }

  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }

  /** Merge every bucket into one mesh each and add them to `group`. */
  build(group: THREE.Group, name: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    let i = 0;
    for (const [mat, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${name}_${i++}`;
      mesh.receiveShadow = true;
      group.add(mesh);
      out.push(mesh);
    }
    this.buckets.clear();
    return out;
  }
}

// ── reusable architectural pieces (unit-ish geometry, placed through SurfaceMerger.add) ──

/** Fluted column shaft: `flutes` concave channels, radius r, height h, centred at origin. */
export function flutedShaft(r: number, h: number, flutes = 12): THREE.BufferGeometry {
  const seg = flutes * 6;
  const g = new THREE.CylinderGeometry(r, r * 1.04, h, seg, 1, true);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const a = Math.atan2(z, x), rr = Math.hypot(x, z);
    const ch = Math.pow(Math.max(0, Math.cos(a * flutes)), 2);
    const k = 1 - 0.09 * ch;
    p.setX(i, Math.cos(a) * rr * k); p.setZ(i, Math.sin(a) * rr * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A turned baluster about 0.9 m tall, base at y=0. */
export function baluster(): THREE.BufferGeometry {
  const pts = [
    [0.0, 0.0], [0.075, 0.0], [0.075, 0.07], [0.055, 0.1], [0.05, 0.16], [0.085, 0.32], [0.09, 0.4],
    [0.06, 0.52], [0.035, 0.62], [0.045, 0.7], [0.03, 0.76], [0.055, 0.8], [0.07, 0.84], [0.07, 0.9], [0.0, 0.9],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 12);
}

/** Ceiling rosette: a low gilt boss with a petal ring, facing down, at origin. */
export function rosette(r: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = r * (1 - t);
    const y = -Math.sin(t * Math.PI * 0.5) * r * 0.35 - (i > 2 && i < 6 ? 0.02 : 0);
    pts.push(new THREE.Vector2(rad, y));
  }
  const g = new THREE.LatheGeometry(pts, 16);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const a = Math.atan2(z, x), rr = Math.hypot(x, z);
    const k = 1 + 0.12 * Math.cos(a * 8) * (rr / r);
    p.setX(i, Math.cos(a) * rr * k); p.setZ(i, Math.sin(a) * rr * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A moulded frame (four thin bars) of outer size w x h in the XY plane, bar width b, depth d. */
export function framePieces(m: SurfaceMerger, mat: THREE.Material, w: number, h: number, b: number, d: number,
  x: number, y: number, z: number, ry: number): void {
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx: number, ly: number, gw: number, gh: number) => {
    m.add(mat, new THREE.BoxGeometry(gw, gh, d), x + lx * c, y + ly, z - lx * s, 0, ry, 0);
  };
  at(0, h / 2 - b / 2, w, b);
  at(0, -h / 2 + b / 2, w, b);
  at(-w / 2 + b / 2, 0, b, h - 2 * b);
  at(w / 2 - b / 2, 0, b, h - 2 * b);
}
