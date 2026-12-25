import * as THREE from 'three';
import { Kit, mat } from './library/kit';
import { bench, promenadeLamp, yacht } from './library/civic';
import { createUsRoadTexture, loadPbr1K } from './roadpbr';

/**
 * The opera hall and the marina as real places (Kenne, 2026-12-17: "no parking lot, no way for anyone to reach it, no landscaping"). Around the pieces
 * civicDistrict.ts places, this lays:
 *  - an access road from the nearest street (a two-lane road with kerbs, a sidewalk, street lamps and street trees), joined to the network at a T;
 *  - a surface parking lot at the road's end (striped bays by parkingLots.ts, a textured asphalt pad, a kerbed and planted edge, end islands with
 *    trees, tall lot lamps, a perimeter drive aisle);
 *  - the opera hall's forecourt (stone paving down to the promenade, a reflecting pool on the axis, planters, benches, bollards, flag masts, a lit name
 *    monolith), its facade (a cantilevered entrance canopy with a lit soffit, lit entrance doors, rusticated podium bands, the name over the canopy)
 *    and its night lighting (uplight washes on the podium, light pools under every lamp: both follow the night);
 *  - footpaths from the lots to the doors, lawns with mottled grass, clipped hedges, shrub beds and trees (ez-tree, through region.ts) everywhere
 *    the ground is free;
 *  - the marina: gangways, floats, T-heads, lit dock bollards, power pedestals, cleats, sailboats at the T-heads, a harbourmaster's office with its
 *    lookout and flag mast, its own lot and road.
 * Every piece keeps off roads, courses, buildings and the water (blocked / solid / water), and reserves what it covers so the later landmarks keep clear.
 * Kit pieces share the library's materials (mergeByMaterial makes them a handful of draws per cell); foliage and light pools are instanced.
 */
type XZ = [number, number];
export interface VenueOpts {
  ground: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** roads, courses, buildings (the civic keep-out) */
  blocked: (x: number, z: number, r: number) => boolean;
  /** buildings only (a road may cross nothing else) */
  solid?: (x: number, z: number, r: number) => boolean;
  /** the nearest point of a public road the access road may join (its centre line) and that road's half width */
  road?: (x: number, z: number) => { x: number; z: number; half: number } | null;
  /** something civicDistrict already placed is there */
  taken: (x: number, z: number, r: number) => boolean;
  reserve: (x: number, z: number, r: number) => void;
  rnd: () => number;
}
export interface Lot { x: number; z: number; w: number; d: number; rot: number }

// ---------- shared materials (one each, so every venue piece batches with the rest) ----------
let M: {
  pave: THREE.MeshStandardMaterial; band: THREE.MeshStandardMaterial; road: THREE.MeshStandardMaterial; asph: THREE.MeshStandardMaterial;
  lawn: THREE.MeshStandardMaterial; leaf: THREE.MeshStandardMaterial; pool: THREE.MeshBasicMaterial; wash: THREE.MeshBasicMaterial;
} | null = null;
function radialTex(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.35, 'rgba(255,196,120,0.55)'); gr.addColorStop(1, 'rgba(255,180,100,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function washTex(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 256, 0, 0); gr.addColorStop(0, 'rgba(255,220,170,0.95)'); gr.addColorStop(0.5, 'rgba(255,205,150,0.35)'); gr.addColorStop(1, 'rgba(255,200,140,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
  const h = g.createLinearGradient(0, 0, 64, 0); h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.3, 'rgba(0,0,0,0)'); h.addColorStop(0.7, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = h; g.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** a clipped-leaf texture for hedges and shrubs: thousands of small leaves in a dozen greens over a dark core */
export function leafTex(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = '#22361a'; g.fillRect(0, 0, 256, 256);
  let s = 77; const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5200; i++) {
    const x = r() * 256, y = r() * 256, l = 2 + r() * 3.5, a = r() * Math.PI, lum = 22 + r() * 30;
    g.fillStyle = `hsl(${88 + r() * 34},${38 + r() * 26}%,${lum}%)`;
    g.beginPath(); g.ellipse(x, y, l, l * 0.45, a, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function mats(): NonNullable<typeof M> {
  if (M) return M;
  const off = (m: THREE.MeshStandardMaterial, f: number): THREE.MeshStandardMaterial => { m.polygonOffset = true; m.polygonOffsetFactor = f; m.polygonOffsetUnits = f; return m; };
  const tex = (file: string, srgb: boolean, hex: number): THREE.Texture => loadPbr1K(file, srgb, hex, 512);
  M = {
    pave: off(new THREE.MeshStandardMaterial({ color: 0xf2e9da, map: tex('ground_concrete_sidewalk.png', true, 0xb8b2a6), normalMap: tex('ground_concrete_sidewalk_normal.png', false, 0x8080ff), roughnessMap: tex('ground_concrete_sidewalk_roughness.png', false, 0xc0c0c0), roughness: 0.9 }), -3),
    band: off(new THREE.MeshStandardMaterial({ color: 0xc8c0b4, map: tex('ground_cobblestone.png', true, 0x7a746c), normalMap: tex('ground_cobblestone_normal.png', false, 0x8080ff), roughness: 0.92 }), -4),
    road: off(new THREE.MeshStandardMaterial({ map: createUsRoadTexture('2lane'), roughness: 0.85 }), -4),
    asph: off(new THREE.MeshStandardMaterial({ color: 0xb8b8b8, map: tex('ground_asphalt_dry.png', true, 0x35373c), normalMap: tex('ground_asphalt_dry_normal.png', false, 0x8080ff), roughness: 0.88 }), -2),
    lawn: off(new THREE.MeshStandardMaterial({ vertexColors: true, map: tex('ground_grass_meadow.png', true, 0x3f642c), normalMap: tex('ground_grass_meadow_normal.png', false, 0x8080ff), roughness: 0.96 }), -1),
    leaf: new THREE.MeshStandardMaterial({ map: leafTex(), roughness: 0.82 }),
    pool: new THREE.MeshBasicMaterial({ map: radialTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
    wash: new THREE.MeshBasicMaterial({ map: washTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, side: THREE.DoubleSide }),
  };
  for (const m of [M.pave, M.band, M.road, M.asph, M.lawn]) for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return M;
}
/** a lit name: light lettering on a transparent card (alpha-tested, so it batches as an opaque) */
function nameCard(lines: string[], w: number, h: number, colour = '#fff3dc'): THREE.Mesh {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const g = c.getContext('2d')!;
  g.fillStyle = colour; g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((t, i) => {
    let px = i === 0 ? c.height / (n > 1 ? 2.2 : 1.5) : c.height / 4.6;
    g.font = `${i === 0 ? 600 : 500} ${px}px "Cormorant Garamond", "Times New Roman", serif`;
    while (g.measureText(t).width > c.width * 0.94 && px > 8) { px *= 0.92; g.font = `${i === 0 ? 600 : 500} ${px}px "Cormorant Garamond", "Times New Roman", serif`; }
    if (i === 0) (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '6px';
    g.fillText(t, c.width / 2, n > 1 ? (i === 0 ? c.height * 0.4 : c.height * 0.8) : c.height / 2);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.4, toneMapped: false, color: 0xd8cfc0 }));
  m.userData.keep = true; return m;
}

/** the library's lamps and furniture that are new here (metres, standing on y = 0) */
function lotLamp(): THREE.Group {
  const k = new Kit('lib:lot-lamp'), steel = mat(0x4b5157, 0.5, 0.6), head = mat(0xfff4dc, 0.4, 0, 0xffe4b0);
  k.cyl(0, 0, 0, 0.45, 0.7, mat(0xc9ccc9, 0.9), 12); k.cyl(0, 0.7, 0, 0.12, 9, steel, 8, 0.08);
  for (const s of [-1, 1]) { k.slab(s * 0.9, 9.55, 0, 1.8, 0.12, 0.16, steel); k.slab(s * 1.75, 9.42, 0, 0.9, 0.16, 0.42, steel); k.slab(s * 1.75, 9.36, 0, 0.82, 0.06, 0.36, head); }
  return k.g;
}
function streetLamp(): THREE.Group {
  const k = new Kit('lib:street-lamp'), steel = mat(0x4b5157, 0.5, 0.6), head = mat(0xfff4dc, 0.4, 0, 0xffe4b0);
  k.cyl(0, 0, 0, 0.13, 8.2, steel, 8, 0.09); k.beam([0, 8.1, 0], [0, 8.45, 1.9], 0.06, steel);
  k.slab(0, 8.25, 2.2, 0.42, 0.18, 0.95, steel); k.slab(0, 8.2, 2.2, 0.34, 0.05, 0.8, head);
  return k.g;
}

export class VenueDresser {
  readonly group = new THREE.Group();
  readonly lots: Lot[] = [];
  /** ez-tree points for region.ts: [x, z, conifer, variety, scale] */
  readonly trees: number[][] = [];
  readonly counts: Record<string, number> = {};
  readonly spots: Record<string, [number, number, number]> = {};
  private k = new Kit('civic-venues');
  private paved: { ax: number; az: number; bx: number; bz: number; r: number }[] = [];
  private rects: { x: number; z: number; c: number; s: number; hw: number; hd: number }[] = [];
  private geo: Record<'pave' | 'band' | 'road' | 'asph' | 'lawn', { p: number[]; uv: number[]; c: number[]; i: number[] }> = {
    pave: { p: [], uv: [], c: [], i: [] }, band: { p: [], uv: [], c: [], i: [] }, road: { p: [], uv: [], c: [], i: [] }, asph: { p: [], uv: [], c: [], i: [] }, lawn: { p: [], uv: [], c: [], i: [] },
  };
  private shrubs: { x: number; y: number; z: number; s: number; sy: number; ry: number; c: number }[] = [];
  private hedges: { x: number; y: number; z: number; L: number; ry: number; h: number; w: number }[] = [];
  private pools: { x: number; y: number; z: number; r: number }[] = [];
  private washes: { x: number; y: number; z: number; ry: number; w: number; h: number }[] = [];
  constructor(private o: VenueOpts) { this.group.name = 'civic-venues'; this.group.add(this.k.g); }
  private count(kind: string, n = 1): void { this.counts[kind] = (this.counts[kind] ?? 0) + n; }

  // ---------- where things may go ----------
  private inRect(x: number, z: number, pad: number): boolean {
    for (const r of this.rects) { const dx = x - r.x, dz = z - r.z, u = dx * r.c - dz * r.s, v = dx * r.s + dz * r.c; if (Math.abs(u) < r.hw + pad && Math.abs(v) < r.hd + pad) return true; }
    return false;
  }
  private onPaved(x: number, z: number, pad: number): boolean {
    for (const s of this.paved) {
      const ex = s.bx - s.ax, ez = s.bz - s.az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / L2));
      if (Math.hypot(s.ax + ex * t - x, s.az + ez * t - z) < s.r + pad) return true;
    }
    return false;
  }
  /** free land: not water, no road/course/building, nothing of ours, nothing civicDistrict placed */
  landOk(x: number, z: number, pad = 0.5): boolean {
    return !this.o.water(x, z) && !this.o.blocked(x, z, pad) && !this.inRect(x, z, pad) && !this.onPaved(x, z, pad) && !this.o.taken(x, z, pad);
  }
  /** a rotated rectangle (local u along cos/-sin, v along sin/cos, the three.js rotation.y convention) that nothing else may use */
  claimRect(x: number, z: number, rot: number, hw: number, hd: number): void {
    this.rects.push({ x, z, c: Math.cos(rot), s: Math.sin(rot), hw, hd });
    // the later landmarks (civicDistrict's free()) see it as circles over the rectangle
    this.o.reserve(x, z, Math.min(hw, hd));
    for (let u = -hw; u <= hw; u += Math.max(8, hw / 4)) for (let v = -hd; v <= hd; v += Math.max(8, hd / 4)) { const [wx, wz] = this.local(x, z, rot, u, v); this.o.reserve(wx, wz, 6); }
  }
  local(x: number, z: number, rot: number, u: number, v: number): XZ { const c = Math.cos(rot), s = Math.sin(rot); return [x + u * c + v * s, z - u * s + v * c]; }

  // ---------- draped surfaces ----------
  /** a strip along a polyline, `half` wide either side, `lift` above the ground; u across 0..1 (road) or world metres / tile */
  private strip(kind: keyof VenueDresser['geo'], pts: XZ[], half: number, lift: number, tile: number, roadUv = false, yAt?: (x: number, z: number, s: number) => number): void {
    const G = this.geo[kind], across = half > 4 ? 4 : 2;
    let s0 = 0, prev = -1;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      // the cross direction: the mean of this segment's and its neighbours' normals at the joints, so the strip turns without a gap
      const nAt = (j: number): XZ => { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
      const n0 = nAt(i), n1 = nAt(i + 1), steps = Math.max(1, Math.ceil(L / 3));
      for (let k = prev < 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t, s = s0 + L * t, b0 = G.p.length / 3;
        let nx = n0[0] + (n1[0] - n0[0]) * t, nz = n0[1] + (n1[1] - n0[1]) * t; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
        for (let j = 0; j <= across; j++) {
          const f = j / across, d = -half + 2 * half * f, px = x + nx * d, pz = z + nz * d, y = yAt ? yAt(px, pz, s) : this.o.ground(px, pz) + lift;
          G.p.push(px, y, pz); G.uv.push(roadUv ? f : px / tile, roadUv ? s / 8 : pz / tile); G.c.push(1, 1, 1);
        }
        if (prev >= 0) for (let j = 0; j < across; j++) { const a = prev + j, b = b0 + j; G.i.push(a, a + 1, b, a + 1, b + 1, b); }   // wound to face up
        prev = b0;
      }
      this.paved.push({ ax, az, bx, bz, r: half });
      s0 += L;
    }
  }
  /** a grid patch over a local rectangle (cell metres), each cell kept by `keep` at its centre; lawn cells get a mottled colour */
  private patch(kind: keyof VenueDresser['geo'], x: number, z: number, rot: number, u0: number, u1: number, v0: number, v1: number, cell: number, lift: number, tile: number, keep: (wx: number, wz: number) => boolean, yAt?: (x: number, z: number) => number): number {
    const G = this.geo[kind], nu = Math.max(1, Math.round((u1 - u0) / cell)), nv = Math.max(1, Math.round((v1 - v0) / cell)), du = (u1 - u0) / nu, dv = (v1 - v0) / nv;
    const id = new Map<number, number>(); let cells = 0;
    const vert = (iu: number, iv: number): number => {
      const key = iu * 100003 + iv; let n = id.get(key); if (n !== undefined) return n;
      const [wx, wz] = this.local(x, z, rot, u0 + iu * du, v0 + iv * dv); n = G.p.length / 3; id.set(key, n);
      G.p.push(wx, yAt ? yAt(wx, wz) : this.o.ground(wx, wz) + lift, wz); G.uv.push(wx / tile, wz / tile);
      if (kind === 'lawn') { const m = 0.5 + 0.5 * Math.sin(wx * 0.11 + Math.sin(wz * 0.07) * 2.3) * Math.cos(wz * 0.09 - wx * 0.03), j = ((Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1 + 1) % 1; G.c.push(0.78 + m * 0.2 + j * 0.06, 0.86 + m * 0.14, 0.7 + m * 0.12); }
      else G.c.push(1, 1, 1);
      return n;
    };
    for (let iu = 0; iu < nu; iu++) for (let iv = 0; iv < nv; iv++) {
      const [cx, cz] = this.local(x, z, rot, u0 + (iu + 0.5) * du, v0 + (iv + 0.5) * dv);
      if (!keep(cx, cz)) continue;
      const a = vert(iu, iv), b = vert(iu + 1, iv), c = vert(iu, iv + 1), d = vert(iu + 1, iv + 1);
      G.i.push(a, c, b, b, c, d); cells++;
    }
    return cells;
  }

  // ---------- planting ----------
  private shrub(x: number, z: number, s: number, y?: number): void {
    const r = this.o.rnd;
    this.shrubs.push({ x, y: (y ?? this.o.ground(x, z)) + s * 0.35, z, s, sy: 0.7 + r() * 0.35, ry: r() * 6.28, c: [0x6f8a52, 0x5d7d45, 0x7e9358, 0x8a6f9a, 0x9a8a4a, 0x587a48][Math.floor(r() * 6)] });
    this.count('shrub');
  }
  private hedgeLine(pts: XZ[], h = 1.2, w = 1.1): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 6));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        if (!this.landOk(mx, mz, w * 0.5)) continue;
        this.hedges.push({ x: mx, y: Math.min(this.o.ground(x0, z0), this.o.ground(x1, z1), this.o.ground(mx, mz)) - 0.1, z: mz, L: L / n + 0.15, ry: Math.atan2(bx - ax, bz - az), h, w });
        this.count('hedge m', L / n);
      }
    }
  }
  private tree(x: number, z: number, scale = 0.75): boolean {
    if (!this.landOk(x, z, 2.5) || this.trees.some((t) => (t[0] - x) ** 2 + (t[1] - z) ** 2 < 36)) return false;
    this.trees.push([x, z, 0, this.o.rnd(), scale]); this.o.reserve(x, z, 2.5); this.count('tree'); return true;
  }
  /** lawn over a local rectangle wherever the land is free, trees and shrub beds scattered on it */
  private lawn(x: number, z: number, rot: number, u0: number, u1: number, v0: number, v1: number, riverward: XZ | null, treeEvery = 16): void {
    const ok = (wx: number, wz: number): boolean => this.landOk(wx, wz, 1.2) && (!riverward || !this.o.water(wx + riverward[0] * 20, wz + riverward[1] * 20));
    const cells = this.patch('lawn', x, z, rot, u0, u1, v0, v1, 4, 0.09, 4.5, ok);
    this.count('lawn m2', cells * 16);
    const r = this.o.rnd;
    for (let u = u0 + treeEvery / 2; u < u1; u += treeEvery) for (let v = v0 + treeEvery / 2; v < v1; v += treeEvery) {
      const [wx, wz] = this.local(x, z, rot, u + (r() - 0.5) * treeEvery * 0.6, v + (r() - 0.5) * treeEvery * 0.6);
      if (!ok(wx, wz)) continue;
      if (r() < 0.55) this.tree(wx, wz, 0.65 + r() * 0.35);
      else if (r() < 0.6) for (let q = 0; q < 4 + r() * 5; q++) { const sx = wx + (r() - 0.5) * 6, sz = wz + (r() - 0.5) * 6; if (ok(sx, sz)) this.shrub(sx, sz, 0.8 + r() * 0.9); }
    }
  }
  private put(obj: THREE.Object3D, x: number, z: number, ry: number, kind: string, y?: number): void {
    obj.position.set(x, y ?? this.o.ground(x, z) - 0.04, z); obj.rotation.y = ry; this.group.add(obj); this.count(kind);
  }
  private lampAt(x: number, z: number, ry: number, kind: 'promenade' | 'street' | 'lot', y?: number): void {
    const g = y ?? this.o.ground(x, z);
    this.put(kind === 'promenade' ? promenadeLamp() : kind === 'street' ? streetLamp() : lotLamp(), x, z, ry, kind + ' lamp', g - 0.04);
    if (kind === 'street') { const [px, pz] = [x + Math.sin(ry) * 2.2, z + Math.cos(ry) * 2.2]; this.pools.push({ x: px, y: this.o.ground(px, pz), z: pz, r: 9 }); }
    else if (kind === 'lot') { for (const s of [-1, 1]) { const px = x + Math.cos(ry) * 1.75 * s, pz = z - Math.sin(ry) * 1.75 * s; this.pools.push({ x: px, y: g, z: pz, r: 11 }); } }
    else this.pools.push({ x, y: g, z, r: 6 });
  }
  private bollard(x: number, z: number, y?: number): void {
    const g = y ?? this.o.ground(x, z); this.k.cyl(x, g - 0.05, z, 0.11, 1.0, mat(0x2a2d30, 0.5, 0.6), 8); this.k.cyl(x, g + 0.93, z, 0.12, 0.06, mat(0xc8ccd0, 0.3, 0.8), 8); this.count('bollard');
  }
  private kerbLine(pts: XZ[], yAt?: (x: number, z: number) => number, h = 0.18): void {
    const km = mat(0xd3d2cc, 0.85);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4));
      for (let k = 0; k < n; k++) {
        const x0 = ax + (bx - ax) * (k / n), z0 = az + (bz - az) * (k / n), x1 = ax + (bx - ax) * ((k + 1) / n), z1 = az + (bz - az) * ((k + 1) / n), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const top = yAt ? yAt(mx, mz) + h : Math.max(this.o.ground(x0, z0), this.o.ground(x1, z1)) + 0.12 + h, bot = Math.min(this.o.ground(x0, z0), this.o.ground(x1, z1)) - 0.25;
        this.k.slab(mx, bot, mz, 0.24, Math.max(0.2, top - bot), L / n + 0.02, km, Math.atan2(bx - ax, bz - az));
      }
      this.count('kerb m', L);
    }
  }

  // ---------- roads and lots ----------
  /** a road from `from` (a lot's gate), heading `dir` first, to the nearest public road; false if no clean way exists */
  accessRoad(from: XZ, dir: XZ, startY: number | null, half = 3.6, dry = false): boolean {
    const R = this.o.road?.(from[0] + dir[0] * 30, from[1] + dir[1] * 30);
    if (!R) return false;
    const solid = this.o.solid ?? ((): boolean => false);
    const clean = (pts: XZ[]): boolean => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s <= L; s += 3) {
          const x = ax + (bx - ax) * (s / L), z = az + (bz - az) * (s / L), toEnd = Math.hypot(x - R.x, z - R.z);
          if (i === 0 && s < 7) continue;                                     // the gate stands at the lot's own claimed edge
          if (this.o.water(x, z) || solid(x, z, half + 1) || this.inRect(x, z, half + 0.5) || this.o.taken(x, z, half)) return false;
          if (toEnd > R.half + half + 10 && this.o.blocked(x, z, half + 0.5)) return false;
        }
      }
      return true;
    };
    // the road ends at the far road's edge (it joins there: a T junction), not on its centre line
    const trim = (pts: XZ[]): XZ[] => {
      const a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), cut = Math.min(L - 1, R.half + 0.5);
      return [...pts.slice(0, -1), [b[0] - (b[0] - a[0]) / L * cut, b[1] - (b[1] - a[1]) / L * cut]];
    };
    const cands: XZ[][] = [[from, [R.x, R.z]]];
    for (const t of [16, 30, 50, 80]) { const c: XZ = [from[0] + dir[0] * t, from[1] + dir[1] * t]; cands.push([from, c, [R.x, R.z]]); }
    // an L: along `dir`, then square to the road
    for (const t of [20, 40, 70]) {
      const c: XZ = [from[0] + dir[0] * t, from[1] + dir[1] * t], px = -dir[1], pz = dir[0], q = (R.x - c[0]) * px + (R.z - c[1]) * pz, c2: XZ = [c[0] + px * q, c[1] + pz * q];
      cands.push([from, c, c2, [R.x, R.z]]);
    }
    const route = cands.find((p) => Math.hypot(p[p.length - 1][0] - from[0], p[p.length - 1][1] - from[1]) < 700 && clean(p));
    if (dry) return !!route;                                                  // only asking whether a road could reach it
    if (!route) { this.count('access road: no clean route'); return false; }
    const pts = trim(route), total = pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    const yAt = (x: number, z: number, s: number): number => { const g = this.o.ground(x, z) + 0.11; return startY !== null && s < 12 ? startY + (g - startY) * (s / 12) : g; };
    this.strip('road', pts, half, 0.11, 8, true, yAt);
    this.count('access road m', total);
    // kerbs, a sidewalk on the left, lamps on the left, street trees on the right
    const side = (d: number): XZ[] => {
      const out: XZ[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        out.push([pts[i][0] + nx * d, pts[i][1] + nz * d]);
      }
      return out;
    };
    const cut = (line: XZ[], fromEnd: number): XZ[] => {                // keep the kerb back from the junction mouth
      const out = [...line], a = out[out.length - 2], b = out[out.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > fromEnd + 1) out[out.length - 1] = [b[0] - (b[0] - a[0]) / L * fromEnd, b[1] - (b[1] - a[1]) / L * fromEnd]; return out;
    };
    this.kerbLine(cut(side(half + 0.12), 4)); this.kerbLine(cut(side(-half - 0.12), 4));
    this.strip('pave', cut(side(half + 1.35), 5), 1.1, 0.2, 3);
    let acc = 12;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      for (let s = 0; s < L; s += 3) {
        acc += 3; const x = ax + tx * s, z = az + tz * s;
        if (Math.hypot(x - R.x, z - R.z) < R.half + 8) continue;
        if (acc % 30 < 3) { const lx = x + nx * (half + 0.6), lz = z + nz * (half + 0.6); if (!this.o.water(lx, lz)) this.lampAt(lx, lz, Math.atan2(-nx, -nz), 'street'); }
        if (acc % 15 < 3) this.tree(x - nx * (half + 3.2), z - nz * (half + 3.2), 0.6 + this.o.rnd() * 0.25);
      }
    }
    return true;
  }
  /** does a lot (stalls w x d, its drive aisle `aisle` wide on +a, a 5 m planted margin) fit at (x, z, rot)? */
  /** the ground's rise across the lot if it fits there (every point free land), else -1 */
  private lotFits(x: number, z: number, rot: number, w: number, d: number, aisle: number): number {
    let lo = Infinity, hi = -Infinity;
    for (let a = -w / 2 - 6; a <= w / 2 + aisle + 5; a += 5) for (let b = -d / 2 - 5; b <= d / 2 + 5; b += 5) {
      const [wx, wz] = this.local(x, z, rot, a, b);
      if (!this.landOk(wx, wz, 0.5)) {
        const why = this.o.water(wx, wz) ? 'water' : this.o.blocked(wx, wz, 0.5) ? 'road/building' : this.inRect(wx, wz, 0.5) || this.onPaved(wx, wz, 0.5) ? 'venue' : 'landmark';
        this.count('lot misfit: ' + why); return -1;
      }
      const g = this.o.ground(wx, wz); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    return hi - lo;
  }
  /** the first of `cands` (centre and rotation) where a lot fits: builds it and its road; returns the lot or null */
  parking(cands: { x: number; z: number; rot: number }[], w: number, d: number, name: string): Lot | null {
    const aisle = 8;
    // the flattest free spot, earlier candidates (nearer the door) preferred; the pad is graded level and held by a kerbed retaining edge, so up to 5 m of rise
    // its gate: on the drive aisle at -b; else from the aisle's side along +a; else at the aisle's other end
    const gateOf = (c: { x: number; z: number; rot: number }, dry: boolean, y: number | null = null): boolean => {
      const G = (a: number, b: number): XZ => this.local(c.x, c.z, c.rot, a, b), s = Math.sin(c.rot), k = Math.cos(c.rot);
      return this.accessRoad(G(w / 2 + aisle / 2, -d / 2), [-s, -k], y, 3.6, dry) || this.accessRoad(G(w / 2 + aisle, 0), [k, -s], y, 3.6, dry) || this.accessRoad(G(w / 2 + aisle / 2, d / 2), [s, k], y, 3.6, dry);
    };
    let at: (typeof cands)[number] | null = null, best = Infinity;
    for (let i = 0; i < cands.length; i++) { const c = cands[i], rise = this.lotFits(c.x, c.z, c.rot, w, d, aisle), cost = rise + i * 0.12; if (rise < 0 || rise >= 5 || cost >= best) continue; const all = cost + (gateOf(c, true) ? 0 : 50); if (all < best) { best = all; at = c; } }   // a lot no car can drive into is the last resort
    if (!at) { this.count(name + ': no room'); return null; }
    const { x, z, rot } = at, L = (a: number, b: number): XZ => this.local(x, z, rot, a, b);
    // the same pad height parkingLots.ts uses
    const y = Math.max(this.o.ground(x, z), ...[[w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2]].map(([a, b]) => this.o.ground(...L(a, b)))) + 0.14;
    // the stalls (parkingLots.ts) sit on w x d; the textured pad covers them and the drive aisle on +a
    const [sx, sz] = L(aisle / 2, 0);
    this.patch('asph', sx, sz, rot, -w / 2 - aisle / 2, w / 2 + aisle / 2, -d / 2, d / 2, 6, 0, 6, () => true, () => y + 0.012);
    this.lots.push({ x, z, w, d, rot });
    this.claimRect(sx, sz, rot, (w + aisle) / 2 + 1.5, d / 2 + 1.5);
    // the kerb round it (open at the gate on +a, -b), a planted margin with a hedge, end islands with trees at -a, tall lamps on the module seams
    const g0 = L(w / 2 + aisle, -d / 2), corners: XZ[] = [L(w / 2 + aisle, -d / 2 + 9), L(w / 2 + aisle, d / 2), L(-w / 2, d / 2), L(-w / 2, -d / 2), L(w / 2, -d / 2)];
    this.kerbLine(corners, () => y);
    const mods = Math.max(1, Math.floor(d / 18)), m0 = -d / 2 + (d - mods * 18) / 2;
    for (let m = 0; m <= mods; m++) {
      const b = m0 + m * 18;
      for (let a = -w / 2 + 14; a < w / 2 - 6; a += 28) { const [lx, lz] = L(a, b); this.lampAt(lx, lz, rot, 'lot', y); }
    }
    for (let m = 0; m < mods; m++) {                                          // an island at the -a end of each module: kerbed, a tree and shrubs
      const b = m0 + m * 18 + 9, [ix, iz] = L(-w / 2 - 3.2, b);
      this.kerbLine([L(-w / 2 - 0.2, b - 7.8), L(-w / 2 - 6, b - 7.8), L(-w / 2 - 6, b + 7.8), L(-w / 2 - 0.2, b + 7.8)], () => y);
      this.trees.push([ix, iz, 0, this.o.rnd(), 0.62 + this.o.rnd() * 0.2]); this.count('tree');
      for (let q = 0; q < 6; q++) { const [px, pz] = L(-w / 2 - 1.2 - this.o.rnd() * 4.2, b + (this.o.rnd() - 0.5) * 13); this.shrub(px, pz, 0.6 + this.o.rnd() * 0.6, y); }
    }
    // the hedge round the outside (except the gate side)
    this.hedgeLine([L(w / 2 + aisle + 2.2, -d / 2 + 10), L(w / 2 + aisle + 2.2, d / 2 + 2.2), L(-w / 2 - 8.2, d / 2 + 2.2), L(-w / 2 - 8.2, -d / 2 - 2.2), L(w / 2 - 2, -d / 2 - 2.2)], 1.3, 1.2);
    this.spots[name] = [x, y, z];
    void g0;
    // the gate: on the drive aisle at -b, the road leaving along -b; else from the aisle's side along +a
    if (!gateOf(at, false, y)) this.count(name + ': not connected');
    return { x, z, w, d, rot };
  }
  /** a footpath (paved, kerb-less, lamps every ~22 m) along a polyline; segments over water or a road are left out */
  path(pts: XZ[], half = 1.8): void {
    const ok = pts.every((p) => !this.o.water(p[0], p[1]));
    if (!ok) return;
    this.strip('pave', pts, half, 0.15, 3);
    // a hedge the path runs through opens for it
    const segs = this.paved.slice(-(pts.length - 1));
    this.hedges = this.hedges.filter((h) => !segs.some((sg) => { const ex = sg.bx - sg.ax, ez = sg.bz - sg.az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((h.x - sg.ax) * ex + (h.z - sg.az) * ez) / L2)); return Math.hypot(sg.ax + ex * t - h.x, sg.az + ez * t - h.z) < half + h.L / 2 + 0.3; }));
    let acc = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let s = 4; s < L; s += 4) {
        acc += 4; const x = ax + tx * s, z = az + tz * s;
        if (acc % 24 < 4) { const lx = x - tz * (half + 0.5), lz = z + tx * (half + 0.5); if (this.landOk(lx, lz, 0.4)) this.lampAt(lx, lz, 0, 'promenade'); }
        if (acc % 48 < 4) { const bx2 = x + tz * (half + 0.9), bz2 = z - tx * (half + 0.9); if (this.landOk(bx2, bz2, 0.6)) this.put(bench(), bx2, bz2, Math.atan2(-tz, tx), 'bench'); }
      }
      this.count('footpath m', L);
    }
  }

  // ---------- the opera hall ----------
  /** (ox, oz) the hall's centre, ry its rotation (local +z toward the river): forecourt, facade, lighting, lot, paths, landscaping */
  opera(ox: number, oz: number, ry: number): void {
    const oy = this.o.ground(ox, oz) - 0.05, L = (u: number, v: number): XZ => this.local(ox, oz, ry, u, v), riverward: XZ = [Math.sin(ry), Math.cos(ry)];
    this.claimRect(ox, oz, ry, 92, 64);                                       // the podium (180 x 120) and the grand stair's foot
    this.spots['opera dir'] = [riverward[0], 0, riverward[1]];
    // ---- facade: in the hall's own frame ----
    const f = new Kit('opera-dressing'); f.g.position.set(ox, oy, oz); f.g.rotation.y = ry;
    const white = mat(0xf4f2ec, 0.32, 0.08), bronze = mat(0x73553c, 0.37, 0.56), lime = mat(0xcbc2b0, 0.85), doors = mat(0xffe7bf, 0.5, 0, 0xc89a58), soffit = mat(0xfff4e0, 0.5, 0, 0xffd8a0);
    // the entrance canopy over the stair head: a thin white blade cantilevered from the foyers, slender bronze columns, a lit soffit
    // two blades, one each side of the small entrance sail (library/civic.ts: centred on the axis, about 23 m wide), so no canopy runs through the shell
    for (const sx of [-1, 1]) {
      f.slab(sx * 18.5, 13.2, 47, 12, 0.7, 22, white); f.slab(sx * 18.5, 13.05, 47, 11, 0.14, 20, soffit);
      for (const u of [14, 23]) f.cyl(sx * u, 6, 57, 0.28, 7.2, bronze, 12);
    }
    // lit entrance doors along both foyers' glass fronts, a lit band over them
    for (const [cx, w] of [[-35, 46], [35, 40]] as const) {
      for (let u = -w / 2 + 3; u <= w / 2 - 3; u += 3.2) f.slab(cx + u, 6.05, 38.32, 2.3, 3.3, 0.08, doors);
      f.slab(cx, 9.6, 38.4, w - 2, 0.12, 0.1, soffit);
    }
    // rusticated podium: stone bands and pilasters either side of the stair, a dark plinth, uplight washes
    for (const s of [-1, 1]) {
      const u0 = 36, u1 = 90, mid = s * (u0 + u1) / 2, len = u1 - u0;
      for (const y of [1.4, 2.9, 4.4]) f.slab(mid, y, 60.12, len, 0.16, 0.3, lime);
      f.slab(mid, 5.6, 60.25, len, 0.4, 0.6, lime);
      f.slab(mid, -0.4, 60.2, len, 0.5, 0.5, mat(0x7d7c78, 0.8));
      for (let u = u0 + 3; u <= u1 - 2; u += 6) {
        f.slab(s * u, 0, 60.3, 0.9, 5.6, 0.45, lime);
        const [wx, wz] = L(s * u, 60.9); this.washes.push({ x: wx, y: oy, z: wz, ry, w: 4.6, h: 7.5 });
        f.slab(s * u, 0, 61.0, 0.5, 0.22, 0.4, soffit);
      }
    }
    // the hall's name: bronze-lit letters on a dressed limestone panel set into the west podium wing, at eye level beside the stair (over the canopy the
    // entrance sail cut through it)
    f.slab(-63, 1.0, 60.95, 36, 3.6, 0.3, lime);
    const nm = nameCard(['GRAND OPERA HALL'], 32, 2.6); nm.position.set(-63, 2.8, 61.13); f.g.add(nm);
    this.group.add(f.g); this.count('opera facade');
    // ---- the forecourt: from the stair's foot to the promenade ----
    const v0 = 72.8; let v1 = v0;
    for (let v = v0 + 4; v < v0 + 90; v += 4) {
      const [cx, cz] = L(0, v);
      if (this.o.water(cx, cz) || this.o.water(cx + riverward[0] * 18, cz + riverward[1] * 18) || this.o.blocked(cx, cz, 3)) break;
      v1 = v;
    }
    const fu = 82;
    const plazaOk = (wx: number, wz: number): boolean => !this.o.water(wx, wz) && !this.o.water(wx + riverward[0] * 17, wz + riverward[1] * 17) && !this.o.blocked(wx, wz, 0.8);
    const plazaY = (wx: number, wz: number): number => this.o.ground(wx, wz) + 0.16;
    if (v1 - v0 >= 10) {
      // the forecourt reaches to where the promenade starts, and wraps round the stair's sides to the podium
      this.patch('pave', ox, oz, ry, -fu, fu, 58, v1, 4, 0.16, 3.2, (wx, wz) => plazaOk(wx, wz) && !this.inRect(wx, wz, -0.5));
      // a band of setts along the axis and across the front
      this.patch('band', ox, oz, ry, -4, 4, v0, v1, 2, 0.2, 2, plazaOk, (x, z) => plazaY(x, z) + 0.03);
      this.patch('band', ox, oz, ry, -fu, fu, v1 - 4, v1, 2, 0.2, 2, plazaOk, (x, z) => plazaY(x, z) + 0.03);
      this.claimRect(...L(0, (58 + v1) / 2), ry, fu, (v1 - 58) / 2);
      const depth = v1 - v0;
      // a long reflecting pool on the axis, either side of the band
      if (depth > 26) {
        for (const s of [-1, 1]) {
          const [px, pz] = L(s * 13, v0 + depth * 0.48), py = plazaY(px, pz), pl = Math.min(depth * 0.55, 48);
          this.k.slab(px, py - 0.2, pz, 14, 0.62, pl, mat(0xe8e2d4, 0.75), ry);
          this.k.slab(px, py + 0.12, pz, 13, 0.2, pl - 1, mat(0x4f7f95, 0.05, 0.2), ry);
          this.count('reflecting pool');
        }
      }
      // planters with clipped shrubs in rows down both sides, benches between, trees at the outer edge
      for (const s of [-1, 1]) {
        for (let v = v0 + 6; v < v1 - 6; v += 9) {
          for (const u of [34, 58]) {
            const [px, pz] = L(s * u, v); if (!plazaOk(px, pz)) continue;
            const py = plazaY(px, pz);
            this.k.slab(px, py - 0.1, pz, 2.6, 0.75, 2.6, mat(0xd9d2c3, 0.8), ry); this.k.slab(px, py + 0.6, pz, 2.3, 0.08, 2.3, mat(0x3c2c20, 1), ry);
            this.shrub(px, pz, 1.1, py + 0.55); this.count('planter');
            const [bx, bz] = L(s * u, v + 4.5); if (plazaOk(bx, bz)) this.put(bench(), bx, bz, ry + (s > 0 ? -Math.PI / 2 : Math.PI / 2), 'bench', py - 0.15);
          }
          const [tx, tz] = L(s * 74, v + 4); if (plazaOk(tx, tz)) { this.trees.push([tx, tz, 0, this.o.rnd(), 0.7 + this.o.rnd() * 0.15]); this.count('tree'); }
        }
        // lamps down the plaza, flag masts with crimson banners at the front, the name monolith
        for (let v = v0 + 2; v < v1; v += 16) { const [lx, lz] = L(s * 22, v); if (plazaOk(lx, lz)) this.lampAt(lx, lz, ry, 'promenade', plazaY(lx, lz) - 0.12); }
        for (const u of [10, 18, 26]) {
          const [fx, fz] = L(s * u, v1 - 7); if (!plazaOk(fx, fz)) continue;
          const fy = plazaY(fx, fz);
          this.k.cyl(fx, fy - 0.1, fz, 0.09, 12, mat(0xc8ccd0, 0.3, 0.8), 8);
          this.k.slab(fx + Math.cos(ry) * 0.75 * s, fy + 7.6, fz - Math.sin(ry) * 0.75 * s, 1.3, 3.8, 0.04, mat(0x7a1c22, 0.7), ry);
          this.count('flag mast');
        }
        // bollards across the front, a gap on the axis
        for (let u = 6; u < fu; u += 2.4) { const [bx, bz] = L(s * u, v1 - 0.8); if (plazaOk(bx, bz)) this.bollard(bx, bz, plazaY(bx, bz) - 0.1); }
      }
      const [mx, mz] = L(-44, v1 - 9);
      if (plazaOk(mx, mz)) {
        const my = plazaY(mx, mz);
        this.k.slab(mx, my - 0.2, mz, 11, 2.6, 1.4, mat(0x7d7c78, 0.6), ry);
        const card = nameCard(['GRAND OPERA HALL', 'IRONPORT CIVIC RIVERFRONT'], 9.6, 2.0); card.position.set(mx + Math.sin(ry) * 0.72, my + 1.15, mz + Math.cos(ry) * 0.72); card.rotation.y = ry; this.group.add(card);
        this.count('name monolith');
      }
      this.spots['opera forecourt'] = [L(0, v1)[0], oy, L(0, v1)[1]];
    } else this.count('opera forecourt: no room');
    // ---- parking behind or beside the hall, its road, and paths to the doors ----
    const lw = 96, ld = 54;
    const lot = this.parking([
      { x: L(0, -64 - 6 - ld / 2)[0], z: L(0, -64 - 6 - ld / 2)[1], rot: ry },
      { x: L(0, -64 - 26 - ld / 2)[0], z: L(0, -64 - 26 - ld / 2)[1], rot: ry },
      { x: L(92 + 10 + ld / 2, 0)[0], z: L(92 + 10 + ld / 2, 0)[1], rot: ry - Math.PI / 2 },
      { x: L(-92 - 10 - ld / 2, 0)[0], z: L(-92 - 10 - ld / 2, 0)[1], rot: ry + Math.PI / 2 },
      { x: L(40, -64 - 10 - ld / 2)[0], z: L(40, -64 - 10 - ld / 2)[1], rot: ry },
      { x: L(-40, -64 - 10 - ld / 2)[0], z: L(-40, -64 - 10 - ld / 2)[1], rot: ry },
    ], lw, ld, 'opera parking');
    if (lot) {
      // the walk from the lot's side facing the hall (its +b edge) round the hall's flank to the forecourt
      const dx = lot.x - ox, dz = lot.z - oz, lu = dx * Math.cos(ry) - dz * Math.sin(ry);
      const side = Math.abs(lu) > 60;
      for (const s of side ? [Math.sign(lu)] : [-1, 1]) {
        const start = this.local(lot.x, lot.z, lot.rot, side ? 0 : s * (lw / 2 - 10), ld / 2 + 2.6);
        const pts: XZ[] = side ? [start, L(s * 98, 30), L(s * 80, 66)] : [start, L(s * 98, -70), L(s * 98, 30), L(s * 80, 66)];
        const mid = pts.slice(1, -1);
        if (mid.every((p) => this.landOk(p[0], p[1], 0.5))) this.path(pts);
        else this.count('opera footpath: blocked');
      }
    }
    // ---- landscaping: lawns, trees, shrub beds and a clipped hedge round the hall's flanks and back ----
    this.lawn(ox, oz, ry, -150, -93, -120, 70, riverward);
    this.lawn(ox, oz, ry, 93, 150, -120, 70, riverward);
    this.lawn(ox, oz, ry, -92, 92, -150, -65, riverward);
    this.hedgeLine([L(-93, 58), L(-93, -64), L(93, -64), L(93, 58)], 1.1, 1.0);
    // shrub beds along the podium's flanks
    for (const s of [-1, 1]) for (let v = -56; v < 56; v += 3.5) { const [px, pz] = L(s * 95.2, v); if (this.landOk(px, pz, 0.4)) this.shrub(px, pz, 0.7 + this.o.rnd() * 0.5); }
  }

  // ---------- the marina ----------
  /** pontoons as civicDistrict laid them (centre, rotation: local +z out over the water, length); f the shore frame at the marina's middle */
  marina(pontoons: { x: number; z: number; ry: number; len: number }[], f: { x: number; z: number; nx: number; nz: number; tx: number; tz: number }): void {
    const deckY = 1.3 + 0.5, wood = mat(0xb08a5e, 0.8), float = mat(0x7d7c78, 0.8), steel = mat(0x2a2d30, 0.5, 0.6), white = mat(0xe6e4de, 0.5), litCap = mat(0xfff4dc, 0.4, 0, 0xffe4b0), rope = mat(0xd8d6cf, 0.9);
    const r = this.o.rnd;
    this.spots['marina shore'] = [f.x, this.o.ground(f.x, f.z), f.z]; this.spots['marina axis'] = [f.tx, 0, f.tz]; this.spots['marina out'] = [-f.nx, 0, -f.nz];
    for (const p of pontoons) {
      const k = new Kit('marina-dressing'); k.g.position.set(p.x, 0, p.z); k.g.rotation.y = p.ry;
      const L = (u: number, v: number): XZ => this.local(p.x, p.z, p.ry, u, v);
      k.slab(0, 1.0, 0, 3.4, 0.32, p.len, float);                                  // the floats under the walkway
      for (let z = -p.len / 2 + 4; z < p.len / 2 - 2; z += 6) for (const s of [-1, 1]) {
        k.slab(s * 1.75, deckY, z, 0.24, 0.12, 0.24, steel);                    // a cleat at each finger root
        if (Math.round((z + p.len / 2) / 6) % 2 === 0) { k.slab(s * 1.2, deckY, z + 1.5, 0.34, 1.05, 0.26, white); k.slab(s * 1.2, deckY + 1.05, z + 1.5, 0.3, 0.12, 0.22, litCap); this.count('power pedestal'); }
      }
      for (let z = -p.len / 2 + 2; z < p.len / 2; z += 12) for (const s of [-1, 1]) { k.cyl(s * 1.35, deckY, z, 0.09, 0.85, steel, 8); k.cyl(s * 1.35, deckY + 0.85, z, 0.1, 0.1, litCap, 8); const [px, pz] = L(s * 1.35, z); this.pools.push({ x: px, y: deckY + 0.02, z: pz, r: 3.2 }); }
      // the T-head and its sailboats, where the water is open beyond the pontoon's end
      const [hx, hz] = L(0, p.len / 2 + 2), [ox2, oz2] = L(0, p.len / 2 + 12);
      if (this.o.water(hx, hz) && this.o.water(ox2, oz2) && this.o.water(...L(14, p.len / 2 + 8)) && this.o.water(...L(-14, p.len / 2 + 8))) {
        k.slab(0, deckY - 0.5, p.len / 2 + 1.5, 26, 0.5, 3, wood); k.slab(0, 1.0, p.len / 2 + 1.5, 26.2, 0.32, 3.2, float);
        for (const s of [-1, 1]) {
          const len = 11 + r() * 4, b = yacht(Math.floor(r() * 9999), len), [bx, bz] = L(s * 6.5, p.len / 2 + 6.2);
          const mh = len * 1.35, mastY = len * 0.072 + 2.6;
          const m = new Kit('lib:sailboat-rig'); m.cyl(0, mastY, len * 0.08, 0.09, mh, white, 8, 0.06); m.cylZ(0, mastY + 1.4, -len * 0.14, 0.08, len * 0.44, white, 8);
          m.cylZ(0, mastY + 1.62, -len * 0.14, 0.22, len * 0.4, mat(0x2c5c8a, 0.8), 10);      // the furled main under its blue cover
          m.beam([0, mastY + mh, len * 0.08], [0, mastY - 0.2, len * 0.46], 0.025, rope); m.beam([0, mastY + mh, len * 0.08], [0, mastY - 0.2, -len * 0.46], 0.025, rope);
          for (const q of [-1, 1]) m.beam([0, mastY + mh * 0.8, len * 0.08], [q * len * 0.1, mastY - 0.4, len * 0.04], 0.02, rope);
          b.add(m.g); b.position.set(bx, 1.0, bz); b.rotation.y = p.ry + Math.PI / 2 * (s > 0 ? 1 : -1); this.group.add(b); this.count('sailboat');
        }
        for (let u = -12; u <= 12; u += 6) { k.cyl(u, deckY, p.len / 2 + 2.8, 0.09, 0.85, steel, 8); k.cyl(u, deckY + 0.85, p.len / 2 + 2.8, 0.1, 0.1, litCap, 8); }
      }
      // the gangway from the embankment down to the pontoon, railed both sides
      const sy = this.o.ground(...L(0, -p.len / 2 - 22));                      // the riverwalk's level: its edge stands 6.4 m out from the bank line (riverWalk.ts)
      if (sy > 1.5) {
        const top = Math.max(sy, 2.7) + 0.12, run = 9, rise = top - (deckY + 0.5), ang = Math.atan2(rise, run);
        const gw = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, Math.hypot(run, rise)), mat(0x8b9298, 0.6, 0.4)); gw.position.set(0, (top + deckY + 0.5) / 2, -p.len / 2 - run / 2); gw.rotation.x = ang; gw.castShadow = gw.receiveShadow = true; k.g.add(gw);
        for (const s of [-1, 1]) { k.beam([s * 1.1, top + 1.05, -p.len / 2 - run], [s * 1.1, deckY + 1.55, -p.len / 2], 0.035, white); for (let q = 0; q <= 3; q++) { const t = q / 3; k.beam([s * 1.1, top + (deckY + 0.5 - top) * t, -p.len / 2 - run + run * t], [s * 1.1, top + 1.05 + (deckY + 1.55 - top - 1.05) * t, -p.len / 2 - run + run * t], 0.03, white); } }
        this.count('gangway');
      }
      this.group.add(k.g);
    }
    // ---- ashore: the harbourmaster's office, its lot and road, a planted edge ----
    const ry = Math.atan2(-f.nx, -f.nz);                                      // front toward the water
    for (const d of [30, 40, 52, 66]) for (const t of [0, 30, -30, 60, -60]) {
      const hx = f.x + f.nx * d + f.tx * t, hz = f.z + f.nz * d + f.tz * t;
      let fits = true;
      for (let u = -13; u <= 13 && fits; u += 4) for (let v = -10; v <= 10 && fits; v += 4) { const [wx, wz] = this.local(hx, hz, ry, u, v); if (!this.landOk(wx, wz, 0.5)) fits = false; }
      if (!fits) continue;
      const gy = Math.max(...[[-9, -6], [9, -6], [-9, 6], [9, 6]].map(([u, v]) => this.o.ground(...this.local(hx, hz, ry, u, v)))) ;
      const k = new Kit('lib:harbourmaster'); k.g.position.set(hx, gy - 0.1, hz); k.g.rotation.y = ry;
      const stone = mat(0xe8e2d4, 0.8), glass = mat(0x8fb3c4, 0.12, 0.38), roof = mat(0xf4f2ec, 0.32, 0.08), lit = mat(0xffe7bf, 0.5, 0, 0xc89a58), bronze = mat(0x73553c, 0.37, 0.56);
      k.slab(0, -0.6, 0, 20, 0.9, 14, mat(0xcbc2b0, 0.85));                    // the plinth
      k.slab(0, 0.3, -1, 18, 4, 11, stone);                                      // the ground floor
      for (let u = -7.5; u <= 7.5; u += 2.5) k.slab(u, 0.3, 4.55, 2.0, 3.2, 0.08, lit);   // its lit shopfront toward the water
      k.slab(0, 4.3, -0.5, 16, 3.4, 10, glass);                                  // the glazed upper floor
      for (let u = -8; u <= 8; u += 2) k.slab(u, 4.3, 4.55, 0.12, 3.4, 0.14, bronze);
      k.slab(0, 7.7, 0, 21, 0.45, 15, roof);                                     // the roof, deep eaves
      k.slab(5, 8.15, -1, 4.5, 4.2, 4.5, glass); k.slab(5, 12.35, -1, 5.6, 0.35, 5.6, roof);   // the lookout
      k.slab(0, 4.0, 5.4, 18.4, 0.2, 2.2, roof);                                 // a balcony slab over the shopfront
      for (let u = -9; u <= 9; u += 1.5) k.slab(u, 4.2, 6.45, 0.05, 1.05, 0.05, bronze); k.slab(0, 5.22, 6.45, 18.2, 0.06, 0.08, bronze);
      k.cyl(-8.5, 0.3, 6.8, 0.1, 15, mat(0xc8ccd0, 0.3, 0.8), 8); k.slab(-8.5, 12.6, 6.8, 4.2, 0.08, 0.08, mat(0xc8ccd0, 0.3, 0.8));
      k.slab(-7.6, 13.0, 6.8, 1.8, 1.1, 0.03, mat(0x2c5c8a, 0.7));               // the marina's flag
      const sign = nameCard(['HARBOURMASTER', 'IRONPORT CIVIC MARINA'], 8, 1.6); sign.position.set(-3.5, 3.4, 4.62); k.g.add(sign);
      this.group.add(k.g); this.claimRect(hx, hz, ry, 11, 8); this.count('harbourmaster');
      this.spots.harbourmaster = [hx, gy, hz];
      for (const s of [-1, 1]) { const [lx, lz] = this.local(hx, hz, ry, s * 11.5, 8); if (this.landOk(lx, lz, 0.4)) this.lampAt(lx, lz, ry, 'promenade'); }
      // the lot behind it (inland), square to the bank
      const back = (dd: number, tt = 0): { x: number; z: number; rot: number } => ({ x: hx + f.nx * dd + f.tx * tt, z: hz + f.nz * dd + f.tz * tt, rot: ry });
      const cands: { x: number; z: number; rot: number }[] = [];
      for (const dd of [34, 44, 56, 70, 86]) for (const tt of [0, 40, -40, 80, -80, 120, -120, 160, -160]) cands.push(back(dd, tt));
      const lot = this.parking(cands, 60, 36, 'marina parking');
      if (lot) this.path([this.local(hx, hz, ry, 0, -9), [lot.x + Math.sin(lot.rot) * (lot.d / 2 + 3), lot.z + Math.cos(lot.rot) * (lot.d / 2 + 3)]]);
      this.lawn(hx, hz, ry, -70, 70, -90, -10, [-f.nx, -f.nz], 14);
      return;
    }
    this.count('harbourmaster: no room');
  }

  /** build the draped surfaces and the instanced planting, returns the group; setNight(0..1) lights the washes and light pools */
  finish(): { group: THREE.Group; setNight: (n: number) => void } {
    const mm = mats();
    for (const kind of Object.keys(this.geo) as (keyof VenueDresser['geo'])[]) {
      const G = this.geo[kind]; if (!G.i.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      if (kind === 'lawn') g.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3));
      g.setIndex(G.i); g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mm[kind]); m.receiveShadow = true; m.name = 'civic-venue-' + kind; m.userData.keep = true; this.group.add(m);
    }
    const e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color();
    if (this.shrubs.length) {
      const geo = new THREE.IcosahedronGeometry(1, 2), pos = geo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), n = 1 + 0.12 * Math.sin(x * 7.1 + y * 5.3) * Math.cos(z * 6.7 - y * 3.1); pos.setXYZ(i, x * n, y * n * 0.85, z * n); }
      geo.computeVertexNormals();
      const im = new THREE.InstancedMesh(geo, mm.leaf, this.shrubs.length);
      this.shrubs.forEach((it, i) => { e.set(0, it.ry, 0); q.setFromEuler(e); im.setMatrixAt(i, m4.compose(p.set(it.x, it.y, it.z), q, s.set(it.s, it.s * it.sy, it.s))); im.setColorAt(i, col.setHex(it.c).lerp(new THREE.Color(0xffffff), 0.35)); });
      im.castShadow = true; im.receiveShadow = true; im.name = 'civic-shrubs'; im.computeBoundingSphere(); this.group.add(im);
    }
    if (this.hedges.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1, 1, 2, 4); geo.translate(0, 0.5, 0);
      const pos = geo.getAttribute('position'); for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > 0.99) { pos.setX(i, pos.getX(i) * 0.9); } }
      geo.computeVertexNormals();
      const im = new THREE.InstancedMesh(geo, mm.leaf, this.hedges.length);
      this.hedges.forEach((it, i) => { e.set(0, it.ry, 0); q.setFromEuler(e); im.setMatrixAt(i, m4.compose(p.set(it.x, it.y, it.z), q, s.set(it.w, it.h + 0.1, it.L))); im.setColorAt(i, col.setHex(0x9fb08a)); });
      im.castShadow = true; im.receiveShadow = true; im.name = 'civic-hedges'; im.computeBoundingSphere(); this.group.add(im);
    }
    if (this.pools.length) {
      const geo = new THREE.PlaneGeometry(2, 2); geo.rotateX(-Math.PI / 2);
      const im = new THREE.InstancedMesh(geo, mm.pool, this.pools.length);
      this.pools.forEach((it, i) => im.setMatrixAt(i, m4.compose(p.set(it.x, it.y + 0.25, it.z), q.identity(), s.set(it.r, 1, it.r))));
      im.renderOrder = 3; im.name = 'civic-light-pools'; im.computeBoundingSphere(); im.visible = false; this.group.add(im);
    }
    if (this.washes.length) {
      const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
      const im = new THREE.InstancedMesh(geo, mm.wash, this.washes.length);
      this.washes.forEach((it, i) => { e.set(0, it.ry, 0); q.setFromEuler(e); im.setMatrixAt(i, m4.compose(p.set(it.x, it.y, it.z), q, s.set(it.w, it.h, 1))); });
      im.renderOrder = 3; im.name = 'civic-light-washes'; im.computeBoundingSphere(); im.visible = false; this.group.add(im);
    }
    const lit = this.group.children.filter((c) => c.name === 'civic-light-pools' || c.name === 'civic-light-washes');
    return {
      group: this.group,
      setNight: (n: number) => {
        const v = Math.max(0, Math.min(1, (n - 0.15) / 0.55));
        mm.pool.opacity = v * 0.85; mm.wash.opacity = v * 0.75;
        for (const c of lit) c.visible = v > 0.01;
      },
    };
  }
}
