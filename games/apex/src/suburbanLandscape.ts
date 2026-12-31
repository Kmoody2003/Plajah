// Suburban landscaping, placed by purpose (URBAN-LANDSCAPE-COUNCIL.md at the game's root): foundation planting along facades, a mirrored
// pair at each front entry, brick retaining walls only where a town street's bank needs holding (with the hedge its terrace is for), low
// gateway beds at town corners, contour bands of brush on banks too steep to mow. Lawns stay open. Streamed round the camera in 96 m cells
// (deterministic). Plants are six instanced meshes for the whole layer; the mulch and brick are one merged mesh each per cell.
import * as THREE from 'three';
import { buildLeafyShrubGeo } from './vegetation';
import { getMeadowWildflowerPbr } from './botanicalTextures';
import { sharedPbrTex } from './library/kit';

export interface LandscapeOpts {
  /** the drawn terrain surface */
  ground(x: number, z: number): number;
  /** open turf: not a road, walk, building, lot, water or course */
  ok(x: number, z: number): boolean;
  /** suburban / town ground: near the town's buildings */
  populated(x: number, z: number): boolean;
  /** a street or road within `pad` m */
  roadNear(x: number, z: number, pad: number): boolean;
  /** a building within `margin` m */
  buildingNear(x: number, z: number, margin: number): boolean;
  /** the town's buildings whose centres fall in the box: centre, footprint w (local x) by d (local z), yaw (local x = (cos, -sin), local z = (sin, cos)) */
  buildings(x0: number, z0: number, x1: number, z1: number): { x: number; z: number; w: number; d: number; rot: number }[];
  /** the town streets (one direction of each) touching the box: centreline and half width */
  streets(x0: number, z0: number, x1: number, z1: number): { pts: number[][]; half: number }[];
  /** town junctions in the box: where three or more streets meet, each leg's unit direction, the widest half width */
  junctions(x0: number, z0: number, x1: number, z1: number): { x: number; z: number; half: number; legs: number[][] }[];
  /** unit direction from a point toward its nearest street (a building's front faces it) */
  frontDir(x: number, z: number): number[] | null;
}

const CELL = 96, RADIUS = 330, KEEP = 520;
const hash = (a: number, b: number, c: number): number => {
  let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const vnoise = (x: number, z: number, s: number): number => {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi, s), b = hash(xi + 1, zi, s), c = hash(xi, zi + 1, s), d = hash(xi + 1, zi + 1, s);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
};

/** one plant: x y z, yaw, scale xz, scale y, r g b */
type Plant = number[];
interface CellData {
  key: number;
  bush: Plant[]; flower: Plant[]; bloom: Plant[]; brush: Plant[]; rock: Plant[];
  mulch: THREE.Mesh | null; brick: THREE.Mesh | null;
  stats: { beds: number; walls: number; planters: number };
}

class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], uvs: number[][], shade = 1): void {
    const v0 = this.pos.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]] as [number[], number[]][]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); this.uv.push(t[0], t[1]); this.col.push(shade, shade, shade); }
    this.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; m.userData.noCull = true;
    return m;
  }
}

/** a leaf cluster with a cut-out edge (canvas): small pointed leaves in several greens on a transparent ground, denser at the middle */
export function leafClusterTex(seed: number, palette: string[], leafLen: number): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d')!; g.clearRect(0, 0, S, S);
  let k = 0; const r = (): number => hash(seed, k++, 9);
  for (let i = 0; i < 900; i++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.65) * S * 0.47, x = S / 2 + Math.cos(a) * d, y = S * 0.55 + Math.sin(a) * d * 0.9;
    if (y < 4 || y > S - 2) continue;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
    const L = leafLen * (0.7 + r() * 0.6), W = L * (0.38 + r() * 0.2);
    g.fillStyle = palette[Math.floor(r() * palette.length)]; g.globalAlpha = 1;
    g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -W, L / 2, 0); g.quadraticCurveTo(0, W, -L / 2, 0); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(-L / 2, -0.5, L, 1);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; return t;
}

export class SuburbanLandscape {
  readonly group = new THREE.Group();
  private cells = new Map<number, CellData>();
  private lastX = 1e9; private lastZ = 1e9;
  private dirty = false;
  private fillCooldown = 0;
  private readonly _m4 = new THREE.Matrix4();
  private readonly _q = new THREE.Quaternion();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _p = new THREE.Vector3();
  private readonly _s = new THREE.Vector3();
  private brickMat: THREE.MeshStandardMaterial; private mulchMat: THREE.MeshStandardMaterial;
  private inst: Record<'bush' | 'shell' | 'flower' | 'bloom' | 'brush' | 'rock', THREE.InstancedMesh>;
  private caps = { bush: 14000, flower: 18000, bloom: 56000, brush: 18000, rock: 2600 };
  readonly totals = { cells: 0, beds: 0, walls: 0, planters: 0, bush: 0, flower: 0, brush: 0, slowestMs: 0 };

  constructor(private o: LandscapeOpts) {
    this.group.name = 'suburban-landscape';
    const brick = sharedPbrTex('tex-shared-01-red-brick', 'base'), brickN = sharedPbrTex('tex-shared-01-red-brick', 'nrm');
    this.brickMat = new THREE.MeshStandardMaterial({ map: brick, normalMap: brickN, vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
    const mulch = new THREE.TextureLoader().load('/games/apex/tex/ground_forest_floor.png'); mulch.colorSpace = THREE.SRGBColorSpace; mulch.wrapS = mulch.wrapT = THREE.RepeatWrapping; mulch.anisotropy = 4;
    this.mulchMat = new THREE.MeshStandardMaterial({ map: mulch, color: 0xb08a68, vertexColors: true, roughness: 0.97, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const leaf = leafClusterTex(11, ['#3f6b2a', '#4d7d33', '#2f5522', '#5e8c3c', '#365f27', '#6f9a46'], 15);
    const leafCore = leafClusterTex(12, ['#2c4a1e', '#365a25', '#24401a', '#3f6a2c'], 12); leafCore.wrapS = leafCore.wrapT = THREE.RepeatWrapping;
    const wild = getMeadowWildflowerPbr();
    // the shrub: a dense rounded core (80 tris, wrapped completely by the leafy shell — 4x fewer tris than subdiv-2!)
    const core = new THREE.IcosahedronGeometry(0.5, 1); { const p = core.getAttribute('position'); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 0.86 + vnoise(x * 6 + 9, z * 6 + y * 4, 7) * 0.28; p.setXYZ(i, x * f, Math.max(-0.05, y * f * 0.82) + 0.42, z * f); } core.computeVertexNormals(); }
    const shell = buildLeafyShrubGeo();
    const ico = new THREE.IcosahedronGeometry(0.5, 1); { const p = ico.getAttribute('position'); for (let i = 0; i < p.count; i++) { const f = 0.78 + hash(Math.round(p.getX(i) * 97), Math.round(p.getY(i) * 97), Math.round(p.getZ(i) * 97)) * 0.42; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.6, p.getZ(i) * f); } ico.computeVertexNormals(); }
    const bloomGeo = new THREE.IcosahedronGeometry(0.07, 0);
    const rockTex = sharedPbrTex('tex-shared-24-stone-rubble', 'base');
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.visible = false; m.name = name; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.userData.noCull = true;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.group.add(m); return m;
    };
    this.inst = {
      bush: mk(core, new THREE.MeshStandardMaterial({ map: leafCore, color: 0x9fb48a, roughness: 0.82, metalness: 0 }), this.caps.bush, 'landscape-shrub-core'),
      shell: mk(shell, new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0 }), this.caps.bush, 'landscape-shrub-leaves'),
      flower: mk(shell, new THREE.MeshStandardMaterial({ map: wild.map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.55, metalness: 0 }), this.caps.flower, 'landscape-flowers'),
      bloom: mk(bloomGeo, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 }), this.caps.bloom, 'landscape-blooms'),
      brush: mk(shell, new THREE.MeshStandardMaterial({ map: wild.map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }), this.caps.brush, 'landscape-brush'),
      rock: mk(ico, new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.9, metalness: 0 }), this.caps.rock, 'landscape-boulders'),
    };
    // Shrubs receive ground/building shadows & AO; skipping shadow-casting on an unculled 14k-instance bush cloud saves ~300k shadow tris/frame
    this.inst.bush.castShadow = false;
  }

  /** call each frame with the camera position: grows the cells coming into range (a few a frame), drops the far ones */
  update(cam: THREE.Vector3, budgetMs = 1.6): void {
    if (Math.hypot(cam.x - this.lastX, cam.z - this.lastZ) > 12) {
      this.lastX = cam.x; this.lastZ = cam.z;
      for (const [k, c] of this.cells) {
        const ci = Math.floor(k / 65536) - 32768, cj = (k % 65536) - 32768;
        if (Math.hypot((ci + 0.5) * CELL - cam.x, (cj + 0.5) * CELL - cam.z) > KEEP) {
          const hadPlants = (c.bush.length | c.flower.length | c.bloom.length | c.brush.length | c.rock.length) > 0;
          this.drop(c); this.cells.delete(k);
          if (hadPlants) this.dirty = true;
        }
      }
    }
    const t0 = performance.now();
    const i0 = Math.floor((cam.x - RADIUS) / CELL), i1 = Math.floor((cam.x + RADIUS) / CELL), j0 = Math.floor((cam.z - RADIUS) / CELL), j1 = Math.floor((cam.z + RADIUS) / CELL);
    const want: [number, number, number][] = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const d = Math.hypot((i + 0.5) * CELL - cam.x, (j + 0.5) * CELL - cam.z);
      if (d <= RADIUS && !this.cells.has((i + 32768) * 65536 + (j + 32768))) want.push([d, i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    let grewMore = false;
    for (let wi = 0; wi < want.length; wi++) {
      if (performance.now() - t0 > budgetMs) { grewMore = true; break; }
      const [, i, j] = want[wi];
      const tg = performance.now(), c = this.grow(i, j); this.cells.set(c.key, c); this.totals.slowestMs = Math.max(this.totals.slowestMs, Math.round(performance.now() - tg));
      if (c.mulch) this.group.add(c.mulch);
      if (c.brick) this.group.add(c.brick);
      if ((c.bush.length | c.flower.length | c.bloom.length | c.brush.length | c.rock.length) > 0) this.dirty = true;
    }
    if (this.dirty) {
      if (budgetMs >= 1e6 || !grewMore || ++this.fillCooldown >= 8) {
        this.dirty = false;
        this.fillCooldown = 0;
        this.fill();
      }
    }
  }

  /** every cell now in range, grown at once (review scripts and the pre-warm) */
  warm(cam: THREE.Vector3): void { this.update(cam, 1e9); }

  private drop(c: CellData): void {
    for (const m of [c.mulch, c.brick]) if (m) { this.group.remove(m); m.geometry.dispose(); }
  }

  private fill(): void {
    const m4 = this._m4, q = this._q, up = this._up, p = this._p, s = this._s;
    const upload = (im: THREE.InstancedMesh, n: number): number => {
      im.count = n;
      im.visible = n > 0;
      if (n > 0) {
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, n * 16);
        im.instanceMatrix.needsUpdate = true;
        const ic = im.instanceColor!;
        ic.clearUpdateRanges();
        ic.addUpdateRange(0, n * 3);
        ic.needsUpdate = true;
      }
      return n;
    };
    const putField = (im: THREE.InstancedMesh, cs: CellData[], field: 'bush' | 'flower' | 'bloom' | 'brush' | 'rock', cap: number): number => {
      let n = 0; const ca = im.instanceColor!.array as Float32Array;
      for (let ci = 0; ci < cs.length && n < cap; ci++) {
        const L = cs[ci][field];
        for (let j = 0; j < L.length && n < cap; j++) {
          const a = L[j];
          q.setFromAxisAngle(up, a[3]); p.set(a[0], a[1], a[2]); s.set(a[4], a[5], a[4]);
          im.setMatrixAt(n, m4.compose(p, q, s)); ca[n * 3] = a[6]; ca[n * 3 + 1] = a[7]; ca[n * 3 + 2] = a[8]; n++;
        }
      }
      return upload(im, n);
    };
    const putShell = (im: THREE.InstancedMesh, cs: CellData[], cap: number): number => {
      let n = 0; const ca = im.instanceColor!.array as Float32Array;
      for (let ci = 0; ci < cs.length && n < cap; ci++) {
        const L = cs[ci].bush;
        for (let j = 0; j < L.length && n < cap; j++) {
          const a = L[j];
          q.setFromAxisAngle(up, a[3] + 0.7); p.set(a[0], a[1], a[2]); s.set(a[4] * 1.18, a[5] * 1.08, a[4] * 1.18);
          im.setMatrixAt(n, m4.compose(p, q, s));
          ca[n * 3] = Math.min(1, a[6] * 1.25); ca[n * 3 + 1] = Math.min(1, a[7] * 1.2); ca[n * 3 + 2] = Math.min(1, a[8] * 1.2);
          n++;
        }
      }
      return upload(im, n);
    };
    const cs = [...this.cells.values()].sort((a, b) => this.dist(a.key) - this.dist(b.key));
    const nb = putField(this.inst.bush, cs, 'bush', this.caps.bush);
    putShell(this.inst.shell, cs, this.caps.bush);
    const nf = putField(this.inst.flower, cs, 'flower', this.caps.flower);
    putField(this.inst.bloom, cs, 'bloom', this.caps.bloom);
    const nr = putField(this.inst.brush, cs, 'brush', this.caps.brush);
    putField(this.inst.rock, cs, 'rock', this.caps.rock);
    let beds = 0, walls = 0, planters = 0; for (const c of cs) { beds += c.stats.beds; walls += c.stats.walls; planters += c.stats.planters; }
    Object.assign(this.totals, { cells: cs.length, beds, walls, planters, bush: nb, flower: nf, brush: nr });
  }
  private dist(k: number): number { const ci = Math.floor(k / 65536) - 32768, cj = (k % 65536) - 32768; return Math.hypot((ci + 0.5) * CELL - this.lastX, (cj + 0.5) * CELL - this.lastZ); }

  // ---------------------------------------------------------------- one cell
  // Placed by purpose (URBAN-LANDSCAPE-COUNCIL.md): foundation strips along facades, a mirrored pair at each front entry, retaining walls only where a
  // street's bank needs holding, low gateway beds at town corners, contour bands of brush on banks too steep to mow. Lawns stay open. Variation is
  // only inside an element (a shrub's size, a flower's colour); positions come from the buildings' and streets' own lines.
  private grow(ci: number, cj: number): CellData {
    const o = this.o, key = (ci + 32768) * 65536 + (cj + 32768);
    const c: CellData = { key, bush: [], flower: [], bloom: [], brush: [], rock: [], mulch: null, brick: null, stats: { beds: 0, walls: 0, planters: 0 } };
    const x0 = ci * CELL, z0 = cj * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    const own = (x: number, z: number): boolean => x >= x0 && x < x1 && z >= z0 && z < z1;
    let any = false; for (const [a, b] of [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]]) if (o.populated(x0 + a * CELL, z0 + b * CELL)) { any = true; break; }
    if (!any) return c;
    const mulch = new Builder(), brick = new Builder();
    const taken: number[][] = [];
    const free = (x: number, z: number, r: number): boolean => !taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + r);
    const G = (x: number, z: number): number => o.ground(x, z);
    const slopeAt = (x: number, z: number): [number, number, number] => { const gx = (G(x + 1.5, z) - G(x - 1.5, z)) / 3, gz = (G(x, z + 1.5) - G(x, z - 1.5)) / 3; return [Math.hypot(gx, gz), gx, gz]; };
    const clearDisc = (x: number, z: number, r: number): boolean => {
      if (!o.ok(x, z)) return false;
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (!o.ok(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false; }
      return true;
    };
    const greens = (h: number): number[] => { const g = 0.62 + h * 0.3; return h < 0.33 ? [0.36 * g, 0.55 * g, 0.26 * g] : h < 0.66 ? [0.30 * g, 0.50 * g, 0.24 * g] : [0.46 * g, 0.56 * g, 0.28 * g]; };
    const FLOWER_COL = [[0.95, 0.30, 0.42], [0.98, 0.82, 0.25], [0.72, 0.42, 0.90], [0.98, 0.96, 0.92], [0.98, 0.55, 0.22], [0.92, 0.45, 0.70]];
    const shrub = (x: number, z: number, sc: number, h: number, yOff = 0, yaw = h * 6.28): void => { c.bush.push([x, G(x, z) - 0.12 + yOff, z, yaw, sc, sc * (0.82 + h * 0.3), ...greens(h)]); };
    const flowerClump = (x: number, z: number, h: number, yOff = 0): void => {
      const fc = FLOWER_COL[Math.floor(h * FLOWER_COL.length) % FLOWER_COL.length], y = G(x, z) + yOff;
      c.flower.push([x, y - 0.04, z, h * 6.28, 0.42 + h * 0.2, 0.40 + h * 0.18, 0.7 + fc[0] * 0.3, 0.75 + fc[1] * 0.25, 0.7 + fc[2] * 0.3]);
      for (let b = 0; b < 7; b++) { const a = b * 0.9 + h * 6, r = 0.08 + hash(Math.round(x * 10), Math.round(z * 10), b) * 0.2; c.bloom.push([x + Math.cos(a) * r, y + 0.26 + hash(b, Math.round(x), Math.round(z)) * 0.12, z + Math.sin(a) * r, a, 1, 0.8, fc[0], fc[1], fc[2]]); }
    };
    /** a mulch strip beside a line a..b (unit normal n), from w0 to w1 out from it, draped every ~2 m */
    const strip = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number, w0: number, w1: number): void => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 2));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n, pa = [ax + (bx - ax) * t0, az + (bz - az) * t0], pb = [ax + (bx - ax) * t1, az + (bz - az) * t1];
        const P = (p: number[], w: number): number[] => { const x = p[0] + nx * w, z = p[1] + nz * w; return [x, G(x, z) + 0.06, z]; };
        const a0 = P(pa, w0), a1 = P(pa, w1), b0 = P(pb, w0), b1 = P(pb, w1);
        mulch.quad(a0, b0, b1, a1, [[a0[0] / 2, a0[2] / 2], [b0[0] / 2, b0[2] / 2], [b1[0] / 2, b1[2] / 2], [a1[0] / 2, a1[2] / 2]]);
      }
    };
    /** a low brick edging course along a line (ground-following, 0.22 m up) */
    const edging = (ax: number, az: number, bx: number, bz: number): void => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 2)), dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1), nx = -dz * 0.11, nz = dx * 0.11;
      for (let k = 0; k < n; k++) {
        const t0 = k / n * L, t1 = (k + 1) / n * L, A = [ax + dx * t0, az + dz * t0], B = [ax + dx * t1, az + dz * t1], ga = G(A[0], A[1]), gb = G(B[0], B[1]);
        for (const s of [1, -1]) brick.quad([B[0] + nx * s, gb - 0.1, B[1] + nz * s], [A[0] + nx * s, ga - 0.1, A[1] + nz * s], [A[0] + nx * s, ga + 0.22, A[1] + nz * s], [B[0] + nx * s, gb + 0.22, B[1] + nz * s], [[t1 / 1.2, 0], [t0 / 1.2, 0], [t0 / 1.2, 0.27], [t1 / 1.2, 0.27]]);
        brick.quad([A[0] + nx, ga + 0.22, A[1] + nz], [B[0] + nx, gb + 0.22, B[1] + nz], [B[0] - nx, gb + 0.22, B[1] - nz], [A[0] - nx, ga + 0.22, A[1] - nz], [[0, 0], [0.5, 0], [0.5, 0.08], [0, 0.08]], 0.78);
      }
    };
    /** a raised brick planter (w x d, yaw ry) with a shrub and four flower clumps */
    const planter = (x: number, z: number, w: number, d: number, ry: number, h: number): void => {
      const cs = Math.cos(ry), sn = Math.sin(ry), corner = (u: number, v: number): number[] => [x + u * cs + v * sn, z - u * sn + v * cs];
      const gs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const [px, pz] = corner(u * w / 2, v * d / 2); return G(px, pz); });
      const top = Math.max(...gs) + 0.5, base = Math.min(...gs) - 0.3, T = 0.22, ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let e = 0; e < 4; e++) {
        const [u0, v0] = ring[e], [u1, v1] = ring[(e + 1) % 4];
        const A = corner(u0 * w / 2, v0 * d / 2), B = corner(u1 * w / 2, v1 * d / 2), len = Math.hypot(B[0] - A[0], B[1] - A[1]);
        const Ai = corner(u0 * (w / 2 - T), v0 * (d / 2 - T)), Bi = corner(u1 * (w / 2 - T), v1 * (d / 2 - T));
        brick.quad([B[0], base, B[1]], [A[0], base, A[1]], [A[0], top, A[1]], [B[0], top, B[1]], [[len / 1.2, base / 1.2], [0, base / 1.2], [0, top / 1.2], [len / 1.2, top / 1.2]]);
        brick.quad([A[0], top, A[1]], [B[0], top, B[1]], [Bi[0], top, Bi[1]], [Ai[0], top, Ai[1]], [[0, 0], [len / 1.2, 0], [len / 1.2, 0.18], [0, 0.18]], 0.8);
        brick.quad([Ai[0], top, Ai[1]], [Bi[0], top, Bi[1]], [Bi[0], top - 0.12, Bi[1]], [Ai[0], top - 0.12, Ai[1]], [[0, 0], [1, 0], [1, 0.1], [0, 0.1]]);
      }
      const S = ring.map(([u, v]) => corner(u * (w / 2 - T), v * (d / 2 - T)));
      mulch.quad([S[0][0], top - 0.1, S[0][1]], [S[3][0], top - 0.1, S[3][1]], [S[2][0], top - 0.1, S[2][1]], [S[1][0], top - 0.1, S[1][1]], [[0, 0], [0, d / 2], [w / 2, d / 2], [w / 2, 0]]);
      shrub(x, z, 0.8, h, top - 0.1 - G(x, z));
      for (let k = 0; k < 4; k++) { const [px, pz] = corner((k % 2 ? 1 : -1) * (w / 2 - 0.4), (k < 2 ? 1 : -1) * (d / 2 - 0.35)); flowerClump(px, pz, h, top - 0.1 - G(px, pz)); }
      taken.push([x, z, Math.hypot(w, d) / 2 + 0.4]); c.stats.planters++;
    };
    /** a mounded round bed (radius R, aspect ar, yaw ry): a shrub group, flowers at the rim, optional brick edging; `low` keeps it under sight-line height */
    const bed = (x: number, z: number, R: number, ar: number, ry: number, h: number, low: boolean, edge: boolean): void => {
      const cs = Math.cos(ry), sn = Math.sin(ry), SEG = 18, RINGS = 4, mound = low ? 0.15 : 0.18 + Math.min(0.3, R * 0.07);
      const P = (k: number, t: number): number[] => {
        const ang = (k % SEG) / SEG * Math.PI * 2, r = R * (1 - t), u = Math.cos(ang) * r, v = Math.sin(ang) * r * ar;
        const px = x + u * cs + v * sn, pz = z - u * sn + v * cs;
        return [px, G(px, pz) + 0.03 + mound * Math.sin(t * Math.PI / 2) ** 1.4, pz];
      };
      for (let rr = 0; rr < RINGS; rr++) for (let k = 0; k < SEG; k++) {
        const a0 = P(k, rr / RINGS), a1 = P(k + 1, rr / RINGS), b1 = P(k + 1, (rr + 1) / RINGS), b0 = P(k, (rr + 1) / RINGS);
        mulch.quad(a0, b0, b1, a1, [[a0[0] / 2, a0[2] / 2], [b0[0] / 2, b0[2] / 2], [b1[0] / 2, b1[2] / 2], [a1[0] / 2, a1[2] / 2]], 0.9 + rr * 0.03);
      }
      if (edge) for (let k = 0; k < SEG; k++) {
        const A = P(k, 0), B = P(k + 1, 0), len = Math.hypot(B[0] - A[0], B[2] - A[2]);
        brick.quad([B[0], B[1] - 0.12, B[2]], [A[0], A[1] - 0.12, A[2]], [A[0], A[1] + 0.13, A[2]], [B[0], B[1] + 0.13, B[2]], [[(k + 1) * len / 1.2, 0], [k * len / 1.2, 0], [k * len / 1.2, 0.2], [(k + 1) * len / 1.2, 0.2]]);
        const Ai = P(k, 0.06), Bi = P(k + 1, 0.06);
        brick.quad([A[0], A[1] + 0.13, A[2]], [B[0], B[1] + 0.13, B[2]], [Bi[0], B[1] + 0.13, Bi[2]], [Ai[0], A[1] + 0.13, Ai[2]], [[0, 0], [0.5, 0], [0.5, 0.08], [0, 0.08]], 0.75);
      }
      // a centre plant and a ring of three to five round it (evenly spaced: a designed group), flowers at the rim
      shrub(x, z, (low ? 0.6 : 1.0) + R * 0.08, h, mound * 0.9, 0);
      const nRing = Math.max(3, Math.min(6, Math.round(R * 1.6)));
      for (let k = 0; k < nRing; k++) {
        const ang = k / nRing * Math.PI * 2 + 0.3, r = R * 0.5, u = Math.cos(ang) * r, v = Math.sin(ang) * r * ar;
        shrub(x + u * cs + v * sn, z - u * sn + v * cs, (low ? 0.45 : 0.75) + R * 0.05, h, mound * 0.5, ang);
      }
      const nF = Math.round(R * 4);
      for (let k = 0; k < nF; k++) { const q = P(Math.floor(k / nF * SEG), 0.14); flowerClump(q[0], q[2], h, q[1] - G(q[0], q[2]) - 0.03); }
      taken.push([x, z, R + 0.6]); c.stats.beds++;
    };
    /** a retaining wall along pts, each point's ns pointing uphill (the bank it holds), its face rising H above the low ground */
    const wall = (pts: number[][], ns: number[][], H: number): void => {
      const T = 0.32, tops = pts.map(([px, pz], k) => Math.max(G(px + ns[k][0] * T, pz + ns[k][1] * T) + 0.14, G(px, pz) + H));
      const st = tops.map((t) => Math.round(t / 0.15) * 0.15);
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[k + 1], [nax, naz] = ns[k], [nbx, nbz] = ns[k + 1], top = Math.max(st[k], st[k + 1]);
        const fa = G(ax, az) - 0.35, fb = G(bx, bz) - 0.35, Au = [ax + nax * T, az + naz * T], Bu = [bx + nbx * T, bz + nbz * T];
        brick.quad([bx, fb, bz], [ax, fa, az], [ax, top, az], [bx, top, bz], [[k + 1, fb], [k, fa], [k, top], [k + 1, top]].map(([u, v]) => [u / 1.2, v / 1.2]));
        const ga = G(Au[0], Au[1]) - 0.3, gb = G(Bu[0], Bu[1]) - 0.3;
        brick.quad([Au[0], ga, Au[1]], [Bu[0], gb, Bu[1]], [Bu[0], top, Bu[1]], [Au[0], top, Au[1]], [[k, ga], [k + 1, gb], [k + 1, top], [k, top]].map(([u, v]) => [u / 1.2, v / 1.2]));
        brick.quad([ax - nax * 0.04, top + 0.07, az - naz * 0.04], [bx - nbx * 0.04, top + 0.07, bz - nbz * 0.04], [Bu[0] + nbx * 0.04, top + 0.07, Bu[1] + nbz * 0.04], [Au[0] + nax * 0.04, top + 0.07, Au[1] + naz * 0.04], [[k / 1.2, 0], [(k + 1) / 1.2, 0], [(k + 1) / 1.2, 0.25], [k / 1.2, 0.25]], 0.78);
        brick.quad([ax - nax * 0.04, top, az - naz * 0.04], [bx - nbx * 0.04, top, bz - nbz * 0.04], [bx - nbx * 0.04, top + 0.07, bz - nbz * 0.04], [ax - nax * 0.04, top + 0.07, az - naz * 0.04], [[0, 0], [1, 0], [1, 0.05], [0, 0.05]], 0.7);
        if (st[k] !== st[k + 1]) { const [sx, sz, sn] = st[k] > st[k + 1] ? [bx, bz, ns[k + 1]] : [ax, az, ns[k]], lo = Math.min(st[k], st[k + 1]); brick.quad([sx, lo, sz], [sx + sn[0] * T, lo, sz + sn[1] * T], [sx + sn[0] * T, top, sz + sn[1] * T], [sx, top, sz], [[0, lo], [0.3, lo], [0.3, top], [0, top]]); }
      }
      for (const e of [0, pts.length - 1]) {
        const [ex, ez] = pts[e], [nx, nz] = ns[e], y1 = st[e], y0 = G(ex, ez) - 0.35;
        brick.quad([ex, y0, ez], [ex + nx * T, y0, ez + nz * T], [ex + nx * T, y1, ez + nz * T], [ex, y1, ez], [[0, y0], [0.3, y0], [0.3, y1], [0, y1]]);
      }
      // the hedge the wall's terrace is for: along the top, evenly spaced
      for (let k = 1; k < pts.length - 1; k += 2) { const [px, pz] = pts[k], hx = px + ns[k][0] * 1.05, hz = pz + ns[k][1] * 1.05; if (o.ok(hx, hz)) shrub(hx, hz, 1.0, 0.45, 0, k * 1.7); }
      for (const [px, pz] of pts) taken.push([px, pz, 1.2]);
      c.stats.walls++;
    };

    // ---- 1. retaining walls: at the back of a town street's walk, where the bank across it is steeper than 1:6 ----
    for (const s of o.streets(x0, z0, x1, z1)) {
      // sampled every metre from the edge's start (every cell walks it the same way); a run belongs to the cell holding its first sample
      const P = s.pts, samples: number[][] = [];
      let carry = 0;
      for (let i = 0; i + 1 < P.length; i++) {
        const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L;
        const far = Math.max(ax, bx) < x0 - 60 || Math.min(ax, bx) > x1 + 60 || Math.max(az, bz) < z0 - 60 || Math.min(az, bz) > z1 + 60;
        let u = carry; if (far) { u += Math.ceil((L - u) / 1) * 1; samples.push([NaN, NaN, 0, 0]); } else for (; u < L; u += 1) samples.push([ax + tx * u, az + tz * u, tx, tz]);
        carry = u - L;
      }
      for (const side of [1, -1]) {
        const off = s.half + 3.6;
        let run: number[][] = [], ns: number[][] = [], sign = 0, rise = 0;
        const flush = (): void => {
          if (run.length >= 6 && own(run[0][0], run[0][1])) { wall(run, ns, Math.max(0.6, Math.min(1.6, rise / run.length))); }
          run = []; ns = []; sign = 0; rise = 0;
        };
        for (const [px, pz, tx, tz] of samples) {
          const nx = -tz * side, nz = tx * side, qx = px + nx * off, qz = pz + nz * off;
          if (!(qx >= x0 - 40 && qx <= x1 + 40 && qz >= z0 - 40 && qz <= z1 + 40)) { flush(); continue; }   // only this cell's stretch (a run starting here may reach 40 m on)
          if (!o.populated(qx, qz) || !o.ok(qx, qz) || o.roadNear(qx, qz, 1.4) || o.buildingNear(qx, qz, 2.5) || !free(qx, qz, 0.6)) { flush(); continue; }
          const d = G(qx + nx * 5, qz + nz * 5) - G(qx, qz), sl = d / 5;
          if (Math.abs(sl) < 1 / 6) { flush(); continue; }
          const sg = Math.sign(sl);
          if (sign && sg !== sign) flush();
          sign = sg; rise += Math.abs(d) * 0.6;
          run.push([qx, qz]); ns.push(sg > 0 ? [nx, nz] : [-nx, -nz]);
        }
        flush();
      }
      // the frontage rhythm: a low bed aligned with the street every 14 m along its front lawns, at the same setback on both sides (where the lawn is open)
      samples.forEach(([px, pz, tx, tz], si) => {
        if (si % 14 !== 7 || Number.isNaN(px)) return;
        for (const side of [1, -1]) {
          const nx = -tz * side, nz = tx * side, off = s.half + 6.5, qx = px + nx * off, qz = pz + nz * off;
          if (!own(qx, qz) || !o.populated(qx, qz) || !clearDisc(qx, qz, 2.4) || o.roadNear(qx, qz, 2.2) || o.buildingNear(qx, qz, 3) || !free(qx, qz, 2.2)) continue;
          if (slopeAt(qx, qz)[0] > 0.25) continue;
          bed(qx, qz, 2.1, 0.5, Math.atan2(-tz, tx), hash(Math.round(px), Math.round(pz), 850), true, false);
        }
      });
    }

    // ---- 2. foundation planting and the entry pair, per building (each building belongs to the cell holding its centre) ----
    for (const b of o.buildings(x0 - 1, z0 - 1, x1 + 1, z1 + 1)) {
      if (!own(b.x, b.z) || !o.populated(b.x, b.z) || b.w < 5 || b.d < 5 || b.w * b.d > 9000) continue;
      const cr = Math.cos(b.rot), sr = Math.sin(b.rot), ux = [cr, -sr], uz = [sr, cr];
      const hb = hash(Math.round(b.x), Math.round(b.z), 801);
      const facades = [
        { n: uz, t: ux, half: b.w / 2, off: b.d / 2 }, { n: [-uz[0], -uz[1]], t: ux, half: b.w / 2, off: b.d / 2 },
        { n: ux, t: uz, half: b.d / 2, off: b.w / 2 }, { n: [-ux[0], -ux[1]], t: uz, half: b.d / 2, off: b.w / 2 },
      ];
      const fd = o.frontDir(b.x, b.z);
      let front = 0; if (fd) { let best = -2; facades.forEach((f, i) => { const d = f.n[0] * fd[0] + f.n[1] * fd[1]; if (d > best) { best = d; front = i; } }); }
      facades.forEach((f, fi) => {
        const isFront = fi === front, Fx = b.x + f.n[0] * f.off, Fz = b.z + f.n[1] * f.off;
        // a facade on a paved plaza or hard against a street has no lawn to plant: three probes decide before the metre-by-metre walk
        if (![-0.7, 0, 0.7].some((t) => o.ok(Fx + f.t[0] * f.half * t + f.n[0] * 1.5, Fz + f.t[1] * f.half * t + f.n[1] * 1.5))) return;
        let run: number[] = [];
        const flush = (): void => {
          if (run.length >= 3) {
            const u0 = run[0] - 0.85, u1 = run[run.length - 1] + 0.85;
            const ax = Fx + f.t[0] * u0, az = Fz + f.t[1] * u0, bx = Fx + f.t[0] * u1, bz = Fz + f.t[1] * u1;
            strip(ax, az, bx, bz, f.n[0], f.n[1], 0.45, 2.45);
            run.forEach((u, k) => {
              const px = Fx + f.t[0] * u + f.n[0] * 1.5, pz = Fz + f.t[1] * u + f.n[1] * 1.5;
              shrub(px, pz, 0.85 + hb * 0.3 + hash(Math.round(px * 3), Math.round(pz * 3), 5) * 0.12, hb, 0, Math.atan2(f.n[0], f.n[1]) + k * 1.3);
              if (k % 2 === 0) flowerClump(px + f.n[0] * 0.75, pz + f.n[1] * 0.75, (hb * 7 + fi * 0.13) % 1);
              taken.push([px, pz, 1.0]);
            });
            if (isFront) edging(ax + f.n[0] * 2.5, az + f.n[1] * 2.5, bx + f.n[0] * 2.5, bz + f.n[1] * 2.5);
            c.stats.beds++;
          }
          run = [];
        };
        for (let u = -f.half + 1; u <= f.half - 1 + 1e-6; u += 1.7) {
          if (isFront && Math.abs(u) < 1.8) { flush(); continue; }                        // the entrance
          const px = Fx + f.t[0] * u + f.n[0] * 1.5, pz = Fz + f.t[1] * u + f.n[1] * 1.5;
          const okHere = o.ok(px, pz) && o.ok(px + f.n[0] * 1.1, pz + f.n[1] * 1.1) && !o.roadNear(px, pz, 1.4) && free(px, pz, 0.5);
          if (okHere) run.push(u); else flush();
        }
        flush();
        if (isFront) {
          // the entry pair: mirrored either side of the door, 3.8 m out from the facade
          const u = Math.min(f.half * 0.45, 3.4), out = f.off + 3.8;
          const P2 = [-1, 1].map((sg) => [b.x + f.t[0] * u * sg + f.n[0] * out, b.z + f.t[1] * u * sg + f.n[1] * out]);
          const flat = P2.every(([px, pz]) => slopeAt(px, pz)[0] < 0.08);
          const fits = P2.every(([px, pz]) => clearDisc(px, pz, 1.5) && !o.roadNear(px, pz, 2) && free(px, pz, 1.2));
          if (fits) for (const [px, pz] of P2) { if (flat && hb > 0.4) planter(px, pz, 1.6, 1.1, b.rot, hb); else bed(px, pz, 1.4, 1, b.rot, hb, true, true); }
        }
      });
    }

    // ---- 3. gateway beds at town corners: low, set back from both kerbs ----
    for (const j of o.junctions(x0, z0, x1, z1)) {
      if (!own(j.x, j.z) || !o.populated(j.x, j.z) || j.legs.length < 3) continue;
      const angs = j.legs.map(([dx, dz]) => Math.atan2(dz, dx)).sort((p, q) => p - q);
      for (let k = 0; k < angs.length; k++) {
        const a0 = angs[k], a1 = k + 1 < angs.length ? angs[k + 1] : angs[0] + Math.PI * 2, gap = a1 - a0;
        if (gap > Math.PI * 0.85 || gap < 0.6) continue;                                   // a real corner, not a straight-through side
        const bis = a0 + gap / 2, r = (j.half + 7) / Math.sin(gap / 2), px = j.x + Math.cos(bis) * r, pz = j.z + Math.sin(bis) * r;
        if (!clearDisc(px, pz, 1.8) || o.roadNear(px, pz, 2.5) || o.buildingNear(px, pz, 1.5) || !free(px, pz, 1.4)) continue;
        bed(px, pz, 1.6, 0.8, -bis, hash(Math.round(px), Math.round(pz), 820), true, true);
      }
    }

    // ---- 4. banks too steep to mow, away from the buildings: brush and grass in bands along the contour (erosion planting) ----
    const N = 12;
    for (let a = 0; a < N; a++) for (let bb = 0; bb < N; bb++) {
      const gi = ci * N + a, gj = cj * N + bb;
      const x = x0 + (a + 0.5) * CELL / N, z = z0 + (bb + 0.5) * CELL / N;
      if (!o.populated(x, z) || !o.ok(x, z)) continue;
      const [sl, gx, gz] = slopeAt(x, z);
      if (sl < 0.25 || o.buildingNear(x, z, 12) || o.roadNear(x, z, 4) || !free(x, z, 1)) continue;
      const tx = -gz / sl, tz = gx / sl;
      for (let k = -3; k <= 3; k++) {
        const px = x + tx * k * 1.15, pz = z + tz * k * 1.15; if (!o.ok(px, pz)) continue;
        const hk = hash(gi * 7 + k, gj, 830), dry = (k & 1) === 0;
        c.brush.push([px, G(px, pz) - 0.05, pz, hk * 6.28, 0.75 + hk * 0.4, 0.85 + hk * 0.6, dry ? 0.72 : 0.42, dry ? 0.66 : 0.58, dry ? 0.40 : 0.30]);
      }
      if (hash(gi, gj, 840) > 0.92) { const r = 0.5 + hash(gi, gj, 841) * 0.7; c.rock.push([x, G(x, z) - r * 0.15, z, hash(gi, gj, 842) * 6.28, r * 2, r * 2, 0.78, 0.74, 0.68]); }
    }
    c.mulch = mulch.mesh(this.mulchMat, 'landscape-mulch');
    c.brick = brick.mesh(this.brickMat, 'landscape-brick');
    return c;
  }
}
