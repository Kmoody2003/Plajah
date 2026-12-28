// The real, textured cars on the street: parked cars and traffic within NEAR metres are drawn as the generated models (car/<id>_hy: 12,000 triangles with
// colour, normal and roughness maps, plus wheels), the rest as carLibraryInstancer's light ones. One draw per model for the parked and one for the moving,
// however many there are. A car keeps its place in the batch while it stays near, so its motion vectors are its own.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadKtxOrPlain } from './ktx2';
import { isRegionWebGpuActive } from './tsl/webgpuRuntime';
import { detailCarMaterial, type DetailLook } from './tsl/libraryCarTsl';
import type { LibraryVehicleRole } from './carLibraryInstancer';

export interface DetailDef { id: string; paint: DetailLook['paint']; boxy?: boolean; /** the model's own colour, worn by its light twin too, so it does not change colour as you drive up */ own?: number }
/** which model stands for each kind of street car */
export const DETAIL_CARS: Partial<Record<LibraryVehicleRole, DetailDef>> = {
  sedan: { id: 'nexis_strada', paint: 'tint' }, hatch: { id: 'nexis_city', paint: 'tint' }, suv: { id: 'aurelia_solstice_cuv', paint: 26 }, coupe: { id: 'kairos_kx', paint: 'tint' },
  pickup: { id: 'ironport_work_pickup', paint: 'tint' }, crew: { id: 'titan_1500_crew', paint: 'tint' }, estate: { id: 'velox_estate', paint: 'tint' }, luxsuv: { id: 'zephyr_ecrossover', paint: 'tint' },
  ev_sedan: { id: 'zephyr_emotion', paint: 'tint' }, overland: { id: 'overland_suv', paint: 'as-is', own: 0x4a5148 }, muscle: { id: 'ironhide', paint: 'as-is', own: 0x24406e }, sport_gt: { id: 'sidewinder', paint: 'as-is', own: 0xe8cf2e },
  taxi: { id: 'apex_taxi', paint: 'as-is', own: 0xe0b030 }, police: { id: 'vernon_police', paint: 'as-is', own: 0x2f4668 }, van: { id: 'swiftpack_van', paint: 'as-is', boxy: true, own: 0xe6e6e4 }, truck: { id: 'metropost_truck', paint: 'as-is', boxy: true, own: 0xe6e6e4 },
};

type Wheels = Record<'front' | 'rear', { z: number; r: number; x: number }>;
/** a road wheel of about 500 triangles: tyre, rim, five spokes, hub. Axis along x, centred, outside toward +x */
function wheelGeometry(r: number, width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry, c: [number, number, number], rough: number): void => {
    const n = g.index ? g.toNonIndexed() : g, k = n.getAttribute('position').count, a = new Float32Array(k * 4);
    for (let i = 0; i < k; i++) a.set([...c, rough], i * 4);
    n.setAttribute('aPart', new THREE.BufferAttribute(a, 4)); n.deleteAttribute('uv'); parts.push(n);
  };
  const w = width / 2, R = r * 0.68, tyre = [[R, -w], [r * 0.95, -w], [r, -w * 0.7], [r, w * 0.7], [r * 0.95, w], [R, w]].map(([a, b]) => new THREE.Vector2(a, b));
  const lathe = (pts: THREE.Vector2[]): THREE.BufferGeometry => new THREE.LatheGeometry(pts, 24).rotateZ(-Math.PI / 2);
  add(lathe(tyre), [0.012, 0.012, 0.013], 0.9);
  add(lathe([new THREE.Vector2(R, w), new THREE.Vector2(R * 0.93, w * 0.9), new THREE.Vector2(R * 0.9, w * 0.2), new THREE.Vector2(0.001, w * 0.15)]), [0.03, 0.031, 0.034], 0.6);
  for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(w * 0.25, R * 0.86, R * 0.2).translate(w * 0.72, R * 0.5, 0).rotateX((i * Math.PI * 2) / 5), [0.42, 0.43, 0.45], 0.32);
  add(lathe([new THREE.Vector2(R, w * 1.01), new THREE.Vector2(R * 0.9, w * 0.96)]), [0.42, 0.43, 0.45], 0.32);
  add(new THREE.CylinderGeometry(R * 0.2, R * 0.2, w * 0.3, 12).rotateZ(Math.PI / 2).translate(w * 0.78, 0, 0), [0.3, 0.31, 0.33], 0.35);
  return mergeGeometries(parts, false)!;
}
/** shell and four wheels as one geometry; aPart is 0 on the shell */
export function assembleCar(shell: THREE.BufferGeometry, wheels: Wheels): THREE.BufferGeometry {
  const g = shell.index ? shell.toNonIndexed() : shell.clone(), n = g.getAttribute('position').count, out: THREE.BufferGeometry[] = [];
  const plain = (name: string, size: number): THREE.BufferAttribute => { const s = g.getAttribute(name), a = new Float32Array(n * size); for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) a[i * size + c] = s.getComponent(i, c); return new THREE.BufferAttribute(a, size); };
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const uv = plain('uv', 2); for (let i = 0; i < n; i++) uv.setY(i, 1 - uv.getY(i));     // the maps are not flipped on upload
  const s = new THREE.BufferGeometry(); s.setAttribute('position', plain('position', 3)); s.setAttribute('normal', plain('normal', 3)); s.setAttribute('uv', uv); s.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  out.push(s);
  for (const end of ['front', 'rear'] as const) for (const side of [1, -1]) {
    const { x, z, r } = wheels[end], w = wheelGeometry(r, r * 0.66);
    if (side < 0) w.rotateY(Math.PI);
    w.translate(side * (x - r * 0.33 + 0.01), r, z);                                     // x is the wheel's outer face
    w.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(w.getAttribute('position').count * 2), 2)); out.push(w);
  }
  const m = mergeGeometries(out, false)!; m.computeBoundingBox(); m.computeBoundingSphere(); return m;
}

export interface DetailCar { geometry: THREE.BufferGeometry; parked: THREE.Material; moving: THREE.Material; length: number }
const cache = new Map<string, Promise<DetailCar | null>>();
export function loadDetailCar(def: DetailDef, normals = true): Promise<DetailCar | null> {
  let p = cache.get(def.id); if (p) return p;
  const dir = `/games/apex/car/${def.id}_hy/`;
  const tex = (name: string, color: boolean): Promise<THREE.Texture> => new Promise((ok, no) => loadKtxOrPlain(`${dir}${name}_1024.jpg`, (t) => { t.flipY = false; t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true; ok(t); }, () => no(new Error(name))));
  p = (async () => {
    try {
      const [gltf, wheels, base, mr, normal] = await Promise.all([new GLTFLoader().loadAsync(dir + 'lod2.glb'), fetch(dir + 'wheels.json').then((r) => r.json() as Promise<Wheels>), tex('base', true), tex('mr', false), normals ? tex('nrm', false) : null]);
      const shells: THREE.BufferGeometry[] = []; gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) shells.push(m.geometry.clone().applyMatrix4(m.matrixWorld)); });
      const geometry = assembleCar(shells.length > 1 ? mergeGeometries(shells, false)! : shells[0], wheels), bb = geometry.boundingBox!;
      const look: DetailLook = { paint: def.paint, boxy: def.boxy, height: bb.max.y, halfLen: (bb.max.z - bb.min.z) / 2, wheelR: wheels.front.r, frontZ: wheels.front.z, rearZ: wheels.rear.z };
      return { geometry, parked: detailCarMaterial({ base, mr, normal }, look, false) as unknown as THREE.Material, moving: detailCarMaterial({ base, mr, normal }, look, true) as unknown as THREE.Material, length: look.halfLen * 2 };
    } catch (e) { console.warn('[streetCars]', def.id, e); return null; }
  })();
  cache.set(def.id, p); return p;
}

/** a batch whose cars hold their slot until they leave */
export class CarSlots {
  readonly slot = new Map<number, number>(); private free: number[] = []; top = 0;
  constructor(readonly cap: number) {}
  take(id: number): number { let s = this.slot.get(id); if (s !== undefined) return s; if (this.free.length) s = this.free.pop()!; else if (this.top < this.cap) s = this.top++; else return -1; this.slot.set(id, s); return s; }
  drop(id: number): number { const s = this.slot.get(id); if (s === undefined) return -1; this.slot.delete(id); this.free.push(s); return s; }
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0), _c = new THREE.Color();
class Batch {
  readonly mesh: THREE.InstancedMesh; readonly shadow: THREE.InstancedMesh; readonly slots: CarSlots; private spin: THREE.InstancedBufferAttribute | null = null; private seen = new Map<number, number>();
  constructor(car: DetailCar, light: THREE.BufferGeometry, moving: boolean, cap: number) {
    let geo = car.geometry;
    if (moving) { geo = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(car.geometry.attributes)) geo.setAttribute(k, a); geo.setAttribute('aSpin', this.spin = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1)); this.spin.setUsage(THREE.DynamicDrawUsage); }
    this.slots = new CarSlots(cap);
    const m = this.mesh = new THREE.InstancedMesh(geo, moving ? car.moving : car.parked, cap); m.name = moving ? 'street-cars-moving' : 'street-cars-parked';
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (!moving) m.userData.staticInstances = true;   // parked: only which car is in a slot changes
    m.setColorAt(0, _c.set(1, 1, 1)); m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.visible = false;
    // the light car casts the shadow: a twentieth of the triangles in every cascade
    const s = this.shadow = new THREE.InstancedMesh(light, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), cap);
    s.instanceMatrix = m.instanceMatrix; s.name = m.name + '-shadow'; s.castShadow = true; s.frustumCulled = false; s.count = 0; s.visible = false; s.userData.staticInstances = m.userData.staticInstances;
  }
  set(id: number, matrix: THREE.Matrix4, color: number): boolean {
    const s = this.slots.take(id); if (s < 0) return false;
    if (this.spin) {
      // how far it rolled since the last frame, along its own heading
      const e = matrix.elements, a = this.mesh.instanceMatrix.array, known = this.seen.has(id), d = known ? (e[12] - a[s * 16 + 12]) * e[8] + (e[14] - a[s * 16 + 14]) * e[10] : 0;
      this.spin.array[s] = known ? (this.spin.array[s] + d / 0.34) % (Math.PI * 2) : 0; this.spin.needsUpdate = true; this.seen.set(id, 1);
    }
    this.mesh.setMatrixAt(s, matrix); this.mesh.setColorAt(s, _c.setHex(color)); this.touch(); return true;
  }
  drop(id: number): void { const s = this.slots.drop(id); this.seen.delete(id); if (s >= 0) { this.mesh.setMatrixAt(s, HIDDEN); this.touch(); } }
  private touch(): void { const m = this.mesh; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; m.count = this.shadow.count = this.slots.top; m.visible = this.shadow.visible = this.slots.slot.size > 0; }
}

interface Parked { x: number; z: number; role: LibraryVehicleRole; far: THREE.InstancedMesh | THREE.BatchedMesh; index: number; matrix: THREE.Matrix4; color: number }
const CELL = 60;
export class StreetCars {
  readonly group = new THREE.Group();
  private parked: Parked[] = []; private grid = new Map<string, number[]>(); private shown = new Set<number>(); private at = new THREE.Vector3(1e9, 0, 0); private dirty = false;
  private homes = new Set<THREE.Object3D>(); private open = new Set<THREE.Object3D>(); private homeSig = '';
  private cars = new Map<LibraryVehicleRole, { parked: Batch; moving: Batch }>(); private moving = new Map<number, LibraryVehicleRole>(); private live = new Set<number>();
  near = 60; maxParked = 36;
  constructor() { this.group.name = 'street-cars-detail'; }
  get ready(): number { return this.cars.size; }
  /** one model at a time, the common ones first, so it never competes with the city's own downloads */
  async load(light: (r: LibraryVehicleRole) => THREE.BufferGeometry | undefined, lean: boolean): Promise<void> {
    if (lean) { this.near = 32; this.maxParked = 12; }
    for (const role of (Object.keys(DETAIL_CARS) as LibraryVehicleRole[]).slice(0, lean ? 5 : undefined)) {
      const far = light(role), car = far && await loadDetailCar(DETAIL_CARS[role]!, !lean); if (!far || !car) continue;
      const b = { parked: new Batch(car, far, false, 24), moving: new Batch(car, far, true, 16) };
      this.cars.set(role, b); this.group.add(b.parked.mesh, b.parked.shadow, b.moving.mesh, b.moving.shadow); this.dirty = true;
    }
  }
  addParked(p: Parked): void { const i = this.parked.push(p) - 1, k = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(i); this.dirty = true; if (p.far.parent) this.homes.add(p.far.parent); }
  /** the parked cars nearest the camera are the real ones; each one's light twin is folded away meanwhile */
  updateParked(cam: THREE.Vector3): void {
    // a race hides the parked cars (their group, or a parent): the detailed ones go with them
    let sig = ''; for (const h of this.homes) { let v = true; for (let o: THREE.Object3D | null = h; o; o = o.parent) v &&= o.visible; sig += v ? '1' : '0'; if (v) this.open.add(h); else this.open.delete(h); }
    if (sig !== this.homeSig) { this.homeSig = sig; this.dirty = true; }
    if (!this.cars.size || (!this.dirty && this.at.distanceToSquared(cam) < 9)) return;
    this.at.copy(cam); this.dirty = false;
    const cx = Math.floor(cam.x / CELL), cz = Math.floor(cam.z / CELL), list: [number, number][] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of this.grid.get(cx + a + ',' + (cz + b)) ?? []) { const p = this.parked[i], d = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2, r = this.near + (this.shown.has(i) ? 6 : 0); if (d < r * r && this.cars.has(p.role) && this.open.has(p.far.parent!)) list.push([d, i]); }
    list.sort((a, b) => a[0] - b[0]);
    const want = new Set(list.slice(0, this.maxParked).map((l) => l[1]));
    for (const i of this.shown) if (!want.has(i)) { const p = this.parked[i]; this.cars.get(p.role)!.parked.drop(i); this.fold(p, false); this.shown.delete(i); }
    for (const i of want) if (!this.shown.has(i)) { const p = this.parked[i]; if (this.cars.get(p.role)!.parked.set(i, p.matrix, p.color)) { this.fold(p, true); this.shown.add(i); } }
  }
  private fold(p: Parked, away: boolean): void { p.far.setMatrixAt(p.index, away ? HIDDEN : p.matrix); if ('instanceMatrix' in p.far) p.far.instanceMatrix.needsUpdate = true; }
  /** traffic, between beginMoving and endMoving: true when the car is drawn here (the caller then leaves its light one out) */
  beginMoving(): void { this.live.clear(); }
  putMoving(id: number, role: LibraryVehicleRole, matrix: THREE.Matrix4, color: number, dist2: number): boolean {
    const r = this.near + (this.moving.has(id) ? 6 : 0), b = this.cars.get(role); if (!b || dist2 > r * r) return false;
    const was = this.moving.get(id); if (was && was !== role) this.cars.get(was)!.moving.drop(id);
    if (!b.moving.set(id, matrix, color)) return false;
    this.moving.set(id, role); this.live.add(id); return true;
  }
  endMoving(): void { for (const [id, role] of this.moving) if (!this.live.has(id)) { this.cars.get(role)!.moving.drop(id); this.moving.delete(id); } }
}
let one: StreetCars | null = null;
/** the world's detailed street cars; null on the WebGL renderer, whose light cars have their own shader. ?streetcars=0 leaves only the light ones */
export function streetCars(): StreetCars | null {
  if (one || !isRegionWebGpuActive() || (typeof location !== 'undefined' && location.search.includes('streetcars=0'))) return one;
  return (one = new StreetCars());
}
