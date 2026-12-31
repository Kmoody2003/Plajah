import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * What stands along a city footway, each piece where it has a reason to be:
 *  - at a corner, where people wait to cross: a litter bin and news boxes, a signal cabinet back from the kerb;
 *  - along a shop front: benches with their backs to the traffic, cycle racks, planted tubs, parking meters at the kerb;
 *  - on an avenue: a bus shelter every few hundred metres, with its bin.
 * planStreetObjects decides (no three.js scene, so it can be tested); buildStreetObjects makes one instanced mesh per kind and map cell, plain enough for the Plajah renderer to take.
 */
export type StreetObjectKind = 'bin' | 'news' | 'cabinet' | 'bench' | 'racks' | 'tub' | 'meter' | 'shelter';
export const STREET_OBJECT_KINDS: readonly StreetObjectKind[] = ['bin', 'news', 'cabinet', 'bench', 'racks', 'tub', 'meter', 'shelter'];
export interface StreetObject { kind: StreetObjectKind; x: number; z: number; /** precomputed ground height (compiled world blocks) */ y?: number; /** its front looks along (sin, cos) of this */ rot: number }
export interface StreetObjectRules {
  /** half the carriageway, by street class; a class left out gets nothing */
  half: Record<string, number>;
  /** another street's middle line within `d` of here */
  nearOther: (run: number, x: number, z: number, d: number) => boolean;
  /** a building within `d`: a footway with nobody's door on it gets no furniture */
  front: (x: number, z: number, d: number) => boolean;
  /** may something `r` across stand here (off every road, course, building, tree and lamp) */
  free: (x: number, z: number, r: number) => boolean;
}
const SIZE: Record<StreetObjectKind, number> = { bin: 0.35, news: 0.8, cabinet: 0.6, bench: 1, racks: 1.2, tub: 0.8, meter: 0.15, shelter: 2.3 };

export function* planStreetObjects(runs: { c: string; p: number[][] }[], o: StreetObjectRules): Generator<void, StreetObject[]> {
  const out: StreetObject[] = [], near = new Map<string, StreetObject[]>();
  let seed = 90421; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const put = (kind: StreetObjectKind, x: number, z: number, rot: number): boolean => {
    const r = SIZE[kind], i = Math.floor(x / 6), j = Math.floor(z / 6);
    if (!o.free(x, z, r)) return false;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of near.get(a + ',' + b) ?? []) if (Math.hypot(q.x - x, q.z - z) < r + SIZE[q.kind] + 0.5) return false;
    const it = { kind, x, z, rot }, k = i + ',' + j, l = near.get(k); if (l) l.push(it); else near.set(k, [it]);
    out.push(it); return true;
  };
  let n = 0;
  for (const [ri, run] of runs.entries()) {
    const half = o.half[run.c]; if (!half) continue;
    for (const side of [-1, 1]) {
      let s = 0, left = 3, corner = -99, slot = Math.floor(rnd() * 4), bus = 40 + rnd() * 300;
      for (let i = 1; i < run.p.length; i++) {
        const a = run.p[i - 1], b = run.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz * side, nz = ux * side, away = Math.atan2(nx, nz), road = Math.atan2(-nx, -nz);
        for (; left < L; left += 6, s += 6) {
          if ((++n & 63) === 0) yield;
          const at = (off: number, al = 0): [number, number] => [a[0] + ux * (left + al) + nx * (half + off), a[1] + uz * (left + al) + nz * (half + off)];
          const [kx, kz] = at(1); if (o.nearOther(ri, kx, kz, 12)) continue;                          // in the crossing itself
          if (!o.front(kx, kz, 26)) continue;
          if (o.nearOther(ri, kx, kz, 21)) {
            if (s - corner < 30) continue; corner = s;
            put('bin', ...at(1.1), road); if (rnd() < 0.55) put('news', ...at(1.2, 2.2), away); if (rnd() < 0.4) put('cabinet', ...at(1.5, -2.6), road);
            continue;
          }
          bus -= 6;
          if (run.c === 'arterial' && bus <= 0) { if (put('shelter', ...at(2.5), road)) { bus = 340; put('bin', ...at(1.1, 3.6), road); continue; } }
          const k = slot++ % 8;
          if (k === 0) put('bench', ...at(1.5), away);
          else if (k === 2) put('racks', ...at(1.2), away);
          else if (k === 4) { put('tub', ...at(1.3, -1), away); put('tub', ...at(1.3, 1.4), away); }
          else if (k === 6) put('bin', ...at(1.1), road);
          else if (run.c === 'street') put('meter', ...at(0.95), road);
        }
        left -= L;
      }
    }
  }
  return out;
}

/** one shape out of coloured parts, the colour on the corners so a whole object is one draw */
class Shape {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): this {
    const p = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), n = p.getAttribute('position').count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    p.translate(x, y, z); p.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.parts.push(p); return this;
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): this { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z); }
  tube(r: number, h: number, color: number, x = 0, y = 0, z = 0, top = r, sides = 12): this { return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y, z); }
  done(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts.map((p) => { p.deleteAttribute('uv'); return p; }), false)!, w = mergeVertices(g, 1e-4); w.computeBoundingSphere(); return w;
  }
}
const IRON = 0x24282b, STEEL = 0x8d9499, TIMBER = 0x7a5437, STONE = 0x9b968c, LEAF = 0x35512a;
const SHAPES: Record<StreetObjectKind, () => THREE.BufferGeometry> = {
  bin: () => { const s = new Shape().tube(0.23, 0.06, IRON, 0, 0.03, 0, 0.23, 8).tube(0.2, 0.74, 0x33413a, 0, 0.43, 0, 0.24, 8).tube(0.26, 0.05, IRON, 0, 0.82, 0, 0.26, 8).tube(0.13, 0.03, 0x0c0d0e, 0, 0.855, 0, 0.13, 8);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; s.box(0.05, 0.72, 0.03, IRON, Math.cos(a) * 0.235, 0.43, Math.sin(a) * 0.235); } return s.done(); },
  news: () => { const s = new Shape(); [0x9c2b22, 0x24507a, 0xb58a25].forEach((c, i) => { const x = (i - 1) * 0.5; s.box(0.06, 0.4, 0.06, IRON, x, 0.2).box(0.42, 0.62, 0.4, c, x, 0.7).box(0.32, 0.3, 0.02, 0x101418, x, 0.78, 0.205).box(0.44, 0.05, 0.42, c, x, 1.03); }); return s.done(); },
  cabinet: () => new Shape().box(0.86, 0.12, 0.56, STONE, 0, 0.06).box(0.76, 1.35, 0.46, 0x7d857f, 0, 0.79).box(0.82, 0.05, 0.52, 0x6b736d, 0, 1.49).box(0.02, 1.2, 0.01, 0x4a504c, 0, 0.8, 0.235).box(0.03, 0.14, 0.03, IRON, 0.08, 0.85, 0.24).done(),
  bench: () => { const s = new Shape(); for (const x of [-0.78, 0, 0.78]) s.box(0.06, 0.44, 0.44, IRON, x, 0.22, 0.02).box(0.05, 0.46, 0.06, IRON, x, 0.66, -0.2);
    for (let i = 0; i < 4; i++) s.box(1.8, 0.035, 0.09, TIMBER, 0, 0.46, -0.14 + i * 0.115); for (let i = 0; i < 3; i++) s.box(1.8, 0.09, 0.03, TIMBER, 0, 0.6 + i * 0.12, -0.17); return s.done(); },
  racks: () => { const s = new Shape(); for (const x of [-0.8, 0, 0.8]) { s.add(new THREE.TorusGeometry(0.28, 0.025, 4, 7, Math.PI).rotateY(Math.PI / 2), STEEL, x, 0.58, 0);
      for (const z of [-0.28, 0.28]) s.tube(0.025, 0.58, STEEL, x, 0.29, z, 0.025, 5); } return s.done(); },
  tub: () => { const s = new Shape().tube(0.4, 0.55, STONE, 0, 0.275, 0, 0.52, 10).tube(0.55, 0.07, STONE, 0, 0.56, 0, 0.55, 10).tube(0.47, 0.03, 0x2c2118, 0, 0.6, 0, 0.47, 10);
    // clipped growth, lumpy: detail 1 keeps the organic crown at a quarter the triangle count
    for (const [x, y, z, r] of [[0, 0.92, 0, 0.38], [0.2, 0.76, 0.12, 0.26], [-0.2, 0.78, 0.1, 0.27], [0.02, 0.76, -0.22, 0.27]]) {
      const ball = new THREE.IcosahedronGeometry(r, 1); ball.deleteAttribute('uv'); ball.deleteAttribute('normal'); const g = mergeVertices(ball, 1e-3), p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const k = 1 + 0.16 * Math.sin(p.getX(i) * 41 + x * 9) * Math.sin(p.getY(i) * 37 + 1) * Math.sin(p.getZ(i) * 43 + 2); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
      g.computeVertexNormals(); s.add(g, LEAF, x, y, z);
    } return s.done(); },
  meter: () => new Shape().tube(0.035, 1.05, STEEL, 0, 0.525, 0, 0.035, 6).box(0.16, 0.26, 0.11, 0x3a4147, 0, 1.17).tube(0.08, 0.11, 0x3a4147, 0, 1.3, 0, 0.06, 6).box(0.1, 0.07, 0.01, 0x9fb09a, 0, 1.22, 0.06).done(),
  shelter: () => { const s = new Shape(); for (const x of [-1.9, 1.9]) for (const z of [-0.62, 0.55]) s.box(0.08, 2.4, 0.08, IRON, x, 1.2, z);
    s.box(4.2, 0.1, 1.6, 0x3b4247, 0, 2.45, 0).box(4.3, 0.16, 0.05, IRON, 0, 2.42, 0.8); for (const x of [-0.65, 0.65]) s.box(0.05, 2.2, 0.05, IRON, x, 1.25, -0.62);
    for (const y of [0.35, 2.3]) s.box(3.8, 0.05, 0.05, IRON, 0, y, -0.62);
    s.box(2.3, 0.05, 0.36, TIMBER, -0.4, 0.48, -0.36); for (const x of [-1.4, 0.6]) s.box(0.06, 0.46, 0.3, IRON, x, 0.23, -0.36);
    s.box(0.1, 1.75, 1.05, 0x2b3034, 1.9, 1.2, -0.03).box(0.02, 1.5, 0.85, 0xc9c2b2, 1.84, 1.22, -0.03); return s.done(); },
};
/** metres each kind is drawn to: a thin thing is gone from sight sooner */
const REACH: Record<StreetObjectKind, number> = { bin: 170, news: 200, cabinet: 220, bench: 200, racks: 150, tub: 220, meter: 110, shelter: 380 };
const CELL = 340;
let sharedMat: THREE.MeshStandardMaterial | null = null;
const sharedShapes = new Map<StreetObjectKind, THREE.BufferGeometry>();

export function* buildStreetObjects(list: StreetObject[], y: (x: number, z: number) => number, o: { reach?: number } = {}): Generator<void, THREE.Group> {
  const g = new THREE.Group(); g.name = 'street-objects';
  if (!sharedMat) { sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 }); sharedMat.name = 'street-objects'; }
  const material = sharedMat;
  const by = new Map<string, StreetObject[]>();
  for (const it of list) { const k = `${it.kind},${Math.floor(it.x / CELL)},${Math.floor(it.z / CELL)}`, l = by.get(k); if (l) l.push(it); else by.set(k, [it]); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (const l of by.values()) {
    const kind = l[0].kind; let geo = sharedShapes.get(kind); if (!geo) { geo = SHAPES[kind](); sharedShapes.set(kind, geo); }
    const im = new THREE.InstancedMesh(geo, material, l.length); im.name = 'street-' + kind;
    l.forEach((t, i) => im.setMatrixAt(i, m.compose(p.set(t.x, t.y ?? y(t.x, t.z), t.z), q.setFromAxisAngle(up, t.rot), one)));
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox();
    im.castShadow = kind !== 'meter'; im.receiveShadow = true; im.userData.maxDist = REACH[kind] * (o.reach ?? 1);
    g.add(im); yield;
  }
  return g;
}
