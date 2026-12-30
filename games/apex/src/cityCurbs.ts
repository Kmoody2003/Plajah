// The city's curbs and sidewalks, laid out the way American streets are (tools/bake_city_edges.py, region/city_edges.json): a concrete gutter pan and a 6 inch curb along
// the exact edge of the carriageway with true corner radii, then
//   downtown        two rows of 6 ft slabs from the curb back
//   neighbourhoods  a grass strip, then a 5 ft walk, one slab wide
// The joints run square to the street, and at every corner a ramp with a red tactile panel comes down to the gutter.
import * as THREE from 'three';

import { curbColours, type CurbBuf, type MadeKerb } from './curbStrips';
export { buildCurbBuffers, SLAB, CURB, DOMES, GRASS, H, TOP, GUTTER, STEP, CHUNK, type CurbLine, type CurbOpts, type CurbBuf } from './curbStrips';

/** Phones and headsets on WebGL: 28 bytes a corner instead of 64 (the city's kerbs were 171 MB on a Quest 3S). Bytes hold the normal and the colour,
 *  and what only the node material reads (aG, aDir) is left out. */
let packed = false;
export function setPackedKerbs(on: boolean): void { packed = on; }
export function packKerb(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.normal, c = g.attributes.color, count = g.attributes.position.count;
  if (n && !(n.array instanceof Int8Array)) { const a = new Int8Array(count * 4); for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, n.array[i * 3 + k])) * 127); g.setAttribute('normal', new THREE.BufferAttribute(a, 4, true)); }
  if (c && !(c.array instanceof Uint8Array)) { const a = new Uint8Array(count * 4); for (let i = 0; i < count; i++) { for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.round(Math.max(0, Math.min(1, c.array[i * 3 + k])) * 255); a[i * 4 + 3] = 255; } g.setAttribute('color', new THREE.BufferAttribute(a, 4, true)); }
  g.deleteAttribute('aG'); g.deleteAttribute('aDir'); return g;
}

/** a compiled chunk (curbStrips.ts makeKerbs) as the mesh curbMeshes would have made */
export function madeKerbMesh(k: MadeKerb, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry(), put = (n: string, a: Float32Array | undefined, size: number): void => { if (a) g.setAttribute(n, new THREE.BufferAttribute(a, size)); };
  put('position', k.position, 3); put('uv', k.uv, 2); put('aG', k.aG, 3); put('aDir', k.aDir, 2); put('normal', k.normal, 3); put('color', k.colour, 3); g.setIndex(new THREE.BufferAttribute(k.index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...k.centre), k.radius); g.boundingBox = new THREE.Box3(new THREE.Vector3(k.box[0], k.box[1], k.box[2]), new THREE.Vector3(k.box[3], k.box[4], k.box[5]));
  if (k.look) g.userData.curbLook = k.look;
  if (packed) packKerb(g);
  const m = new THREE.Mesh(g, mat); m.name = 'city-curbs ' + k.key; m.receiveShadow = true; m.castShadow = false; return m;
}
export function curbMeshes(chunks: Map<string, CurbBuf>, mat: THREE.Material): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const [k, b] of chunks) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('aG', new THREE.Float32BufferAttribute(b.g, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(b.dir, 2)); g.setIndex(b.idx); g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
    g.setAttribute('color', new THREE.BufferAttribute(curbColours(b.g), 3));                                  // the plain material's colours; the node material reads aG
    if (packed) packKerb(g);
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
