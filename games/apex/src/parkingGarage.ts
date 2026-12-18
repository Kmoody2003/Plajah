import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Multi-level parking structures and surface lots (Halcyon's McNamara and East Terminal garages, the rental car centre, the economy lots).
 * A garage is stacked concrete decks on a column grid with spandrel parapets, a helical ramp bay at one end, a stair/lift core with a sign,
 * and stall lines on every deck; it returns the stall positions on every level so the caller fills them with instanced cars.
 * Static meshes only (the caller merges them per 600 m cell); everything is in world coordinates on a site graded flat at `y`.
 */
export interface Stall { x: number; y: number; z: number; yaw: number; level: number }
export interface GarageSpec { name: string; x0: number; z0: number; x1: number; z1: number; levels: number; y: number; /** storey height */ storey?: number; sign?: string; colour?: number }

const LINE = new THREE.MeshBasicMaterial({ color: 0xf2f2ee, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
const CONCRETE = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.92 });
const DECK = new THREE.MeshStandardMaterial({ color: 0x8e8c86, roughness: 0.95 });
const ASPHALT = new THREE.MeshStandardMaterial({ color: 0x3a3c3f, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

function signTex(text: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128); g.fillStyle = '#fff'; g.font = '800 54px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66, 490);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** stall rows across a rectangle (bays 2.6 × 5.4 m, drive aisles 7 m), long side as the row direction */
function stallRows(x0: number, z0: number, x1: number, z1: number, y: number, level: number, out: Stall[], lines: number[]): void {
  const alongX = x1 - x0 >= z1 - z0, A0 = alongX ? x0 : z0, A1 = alongX ? x1 : z1, B0 = alongX ? z0 : x0, B1 = alongX ? z1 : x1;
  const module = 5.4 * 2 + 7;                                                 // two stall rows facing an aisle
  for (let b = B0 + 1; b + module <= B1 - 1; b += module) {
    for (const row of [0, 1]) {
      const rb = b + (row ? 5.4 + 7 : 0) + 2.7, yaw = alongX ? (row ? Math.PI : 0) : (row ? -Math.PI / 2 : Math.PI / 2);
      for (let a = A0 + 4; a + 2.6 <= A1 - 4; a += 2.6) {
        const cx = a + 1.3;
        out.push(alongX ? { x: cx, y, z: rb, yaw, level } : { x: rb, y, z: cx, yaw, level });
        // the stall's side line
        if (alongX) lines.push(a, y, rb - 2.7, a, y, rb + 2.7); else lines.push(rb - 2.7, y, a, rb + 2.7, y, a);
      }
    }
  }
}

/**
 * 12-17 perf: a garage was ~230 loose meshes (every column, parapet and deck its own draw), drawn whole wherever the airfield is within
 * 2.4 km (the cliff raceway's grid: ~320 of the race view's ~900 draws). The structure never moves, so its meshes are baked into one
 * mesh per material and shadow setting: same triangles, same materials, a handful of draws. Lines and anything instanced are left as they are.
 */
function mergeStatic(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, THREE.Mesh[]>();
  for (const c of group.children) {
    const m = c as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || !m.geometry.index) continue;
    const k = `${(m.material as THREE.Material).uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${Object.keys(m.geometry.attributes).sort().join(',')}`;
    const list = buckets.get(k); if (list) list.push(m); else buckets.set(k, [m]);
  }
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const merged = mergeGeometries(list.map((m) => m.geometry.clone().applyMatrix4(m.matrix)), false);
    if (!merged) continue;
    merged.computeBoundingSphere(); merged.computeBoundingBox();
    const out = new THREE.Mesh(merged, list[0].material); out.castShadow = list[0].castShadow; out.receiveShadow = list[0].receiveShadow; out.name = 'merged-static';
    for (const m of list) group.remove(m);
    group.add(out);
  }
}

function lineMesh(lines: number[]): THREE.LineSegments {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xe8e8e2 }));
}

export function buildParkingGarage(o: GarageSpec): { group: THREE.Group; stalls: Stall[] } {
  const group = new THREE.Group(); group.name = 'garage:' + o.name;
  const H = o.storey ?? 3.2, W = o.x1 - o.x0, D = o.z1 - o.z0, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
  const stalls: Stall[] = [], lines: number[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh; };
  const ramp = Math.min(36, W * 0.16);                                        // the ramp bay at the x1 end
  for (let k = 0; k < o.levels; k++) {
    const y = o.y + k * H;
    if (k > 0) add(new THREE.BoxGeometry(W - ramp, 0.35, D), DECK, cx - ramp / 2, y - 0.17, cz);
    else add(new THREE.BoxGeometry(W, 0.2, D), DECK, cx, y - 0.1, cz);
    stallRows(o.x0 + 2, o.z0 + 2, o.x1 - ramp - 2, o.z1 - 2, y + 0.03, k, stalls, lines);
    // spandrel parapets round the edge, open storey between
    const ph = 1.05, py = y + ph / 2;
    if (k > 0) {
      add(new THREE.BoxGeometry(W, ph, 0.3), CONCRETE, cx, py, o.z0); add(new THREE.BoxGeometry(W, ph, 0.3), CONCRETE, cx, py, o.z1);
      add(new THREE.BoxGeometry(0.3, ph, D), CONCRETE, o.x0, py, cz); add(new THREE.BoxGeometry(0.3, ph, D), CONCRETE, o.x1, py, cz);
    }
  }
  // roof parapet and light poles on the top deck
  const top = o.y + o.levels * H;
  add(new THREE.BoxGeometry(W - ramp, 0.35, D), DECK, cx - ramp / 2, top - 0.17, cz);
  stallRows(o.x0 + 2, o.z0 + 2, o.x1 - ramp - 2, o.z1 - 2, top + 0.03, o.levels, stalls, lines);
  for (const [w, d, x, z] of [[W, 0.3, cx, o.z0], [W, 0.3, cx, o.z1], [0.3, D, o.x0, cz], [0.3, D, o.x1, cz]]) add(new THREE.BoxGeometry(w, 1.1, d), CONCRETE, x, top + 0.55, z);
  // columns on a ~16 m grid
  const colGeo = new THREE.BoxGeometry(0.7, o.levels * H, 0.7);
  for (let x = o.x0 + 1; x <= o.x1 - 1; x += Math.max(12, (W - 2) / Math.round((W - 2) / 16))) for (let z = o.z0 + 1; z <= o.z1 - 1; z += Math.max(12, (D - 2) / Math.round((D - 2) / 16))) add(colGeo, CONCRETE, x, o.y + o.levels * H / 2, z);
  // the ramps: one sloped slab per storey in the ramp bay, alternating sides
  for (let k = 0; k < o.levels; k++) {
    const slab = new THREE.BoxGeometry(ramp - 2, 0.35, D * 0.48), side = k % 2 ? 1 : -1;
    const m = add(slab, DECK, o.x1 - ramp / 2, o.y + k * H + H / 2, cz + side * D * 0.25);
    m.rotation.z = Math.atan2(H, ramp - 2) * side;
  }
  // the stair and lift core with the sign
  add(new THREE.BoxGeometry(8, (o.levels + 1) * H + 3, 8), new THREE.MeshStandardMaterial({ color: o.colour ?? 0x2d5d9b, roughness: 0.6 }), o.x0 + 6, o.y + ((o.levels + 1) * H + 3) / 2, o.z0 + 6);
  if (o.sign) {
    const s = add(new THREE.PlaneGeometry(26, 6.5), new THREE.MeshBasicMaterial({ map: signTex(o.sign, '#123a6b') }), cx, top + 5.2, o.z0 - 0.4);
    s.rotation.y = Math.PI; s.castShadow = false;
    add(new THREE.BoxGeometry(0.4, 4, 0.4), CONCRETE, cx - 11, top + 2.1, o.z0 + 0.4); add(new THREE.BoxGeometry(0.4, 4, 0.4), CONCRETE, cx + 11, top + 2.1, o.z0 + 0.4);
  }
  mergeStatic(group);
  const lm = lineMesh(lines); lm.name = 'garage-lines'; group.add(lm);
  return { group, stalls };
}

/** an asphalt surface lot with stall lines and lamp posts; returns its stalls */
export function buildSurfaceLot(o: { name: string; x0: number; z0: number; x1: number; z1: number; y: number }): { group: THREE.Group; stalls: Stall[] } {
  const group = new THREE.Group(); group.name = 'lot:' + o.name;
  const W = o.x1 - o.x0, D = o.z1 - o.z0;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ASPHALT); pad.rotation.x = -Math.PI / 2; pad.position.set((o.x0 + o.x1) / 2, o.y + 0.06, (o.z0 + o.z1) / 2); pad.receiveShadow = true; group.add(pad);
  const stalls: Stall[] = [], lines: number[] = [];
  stallRows(o.x0 + 3, o.z0 + 3, o.x1 - 3, o.z1 - 3, o.y + 0.1, 0, stalls, lines);
  group.add(lineMesh(lines));
  const pole = new THREE.CylinderGeometry(0.15, 0.2, 10, 6), poleMat = new THREE.MeshStandardMaterial({ color: 0x777b80, metalness: 0.6, roughness: 0.4 });
  for (let x = o.x0 + 20; x < o.x1; x += 45) for (let z = o.z0 + 20; z < o.z1; z += 45) { const p = new THREE.Mesh(pole, poleMat); p.position.set(x, o.y + 5, z); group.add(p); }
  mergeStatic(group);
  void LINE;
  return { group, stalls };
}
