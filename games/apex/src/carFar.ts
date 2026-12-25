// Cars that are small on screen draw as one mesh.
//
// A finished car is ~42 draws (paint, glass, trim, lamps, cabin, wheels), and its LODs lower the triangles but not the draws: on 2026-12-22 the 18
// free-roam traffic cars were 762 of the 1,870 draws in an Ironport view, at ~50 µs of CPU each. Past a set size on screen the car's lightest LOD is
// baked into a single vertex-coloured mesh with four plain wheels, plus one mesh for its lit lamps after dark. Judged by size on screen, not distance,
// so a long lens still gets the real car.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { screenSizeDistance } from './carLodShare';

/** metres at the normal lens: one mesh from FAR (a car is ~35 px long at 1080p), the real car again inside NEAR, nothing at all past GONE (~3 px) */
export const CAR_FAR = 120, CAR_NEAR = 104, CAR_GONE = 1500;

interface Far { mesh: THREE.Mesh; lamps: THREE.Mesh; source: THREE.Object3D | null; hidden: Set<THREE.Object3D>; on: boolean }
export interface WheelSpots { x: number[]; y: number[]; z: number[]; r: number[] }

let bodyMat: THREE.MeshStandardMaterial | null = null, lampMat: THREE.MeshBasicMaterial | null = null;
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _c = new THREE.Color();

/** what a zone looks like from far away (its maps are not readable here) */
function zoneColor(mat: THREE.MeshStandardMaterial, paint: THREE.Color): THREE.Color | null {
  const n = mat.name;
  if (/lining/.test(n)) return null;
  if (/paint/.test(n)) return _c.copy(paint);
  if (/glass/.test(n)) return _c.setHex(0x0b0e13);
  if (/tail/.test(n)) return _c.setHex(0x5a0508);
  if (/head|lens/.test(n)) return _c.setHex(0xaab2ba);
  if (/chrome/.test(n)) return _c.setHex(0x8d9196);
  if (mat.transparent || mat.blending !== THREE.NormalBlending) return null;
  return /trim/.test(n) || mat.map ? _c.setHex(0x17181b) : _c.copy(mat.color ?? _c.setHex(0x17181b));
}

/** position + normal only, unindexed, in the car's frame, one flat colour; in steps of a few thousand corners */
function* plainInSteps(src: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color): Generator<void, THREE.BufferGeometry | null> {
  const p = src.getAttribute('position'), nrm = src.getAttribute('normal'), idx = src.index;
  if (!p || !nrm || !(p as THREE.BufferAttribute).array?.length) return null;
  const n = idx ? idx.count : p.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const e = m.elements, k = new THREE.Matrix3().getNormalMatrix(m).elements, { r, g, b } = color;
  for (let i = 0; i < n; i++) {
    const v = idx ? idx.getX(i) : i, o = i * 3, x = p.getX(v), y = p.getY(v), z = p.getZ(v), nx = nrm.getX(v), ny = nrm.getY(v), nz = nrm.getZ(v);
    pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const a = k[0] * nx + k[3] * ny + k[6] * nz, c = k[1] * nx + k[4] * ny + k[7] * nz, d = k[2] * nx + k[5] * ny + k[8] * nz, l = 1 / (Math.hypot(a, c, d) || 1);
    nor[o] = a * l; nor[o + 1] = c * l; nor[o + 2] = d * l;
    col[o] = r; col[o + 1] = g; col[o + 2] = b;
    if ((i & 4095) === 4095) yield;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
function plain(src: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color): THREE.BufferGeometry | null {
  const s = plainInSteps(src, m, color); let r = s.next(); while (!r.done) r = s.next();
  return r.value;
}

/** the car's lightest LOD as one geometry in `car`'s frame, in steps (a whole car at once was 60-90 ms of a race frame); null when it has no LODs (a stand-in still loading) */
export function* bakeFarCar(car: THREE.Object3D, paint: THREE.Color, wheels: WheelSpots): Generator<void, THREE.BufferGeometry | null> {
  car.updateMatrixWorld(true);
  _inv.copy(car.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [], jobs: { g: THREE.BufferGeometry; m: THREE.Matrix4; c: THREE.Color }[] = [];
  const walk = (o: THREE.Object3D): void => {
    const lod = o as THREE.LOD;
    if (lod.isLOD) {
      if (/interior|cabin/i.test(o.name)) return;
      lod.levels[lod.levels.length - 1]?.object.traverse((x) => {
        const me = x as THREE.Mesh;
        if (!me.isMesh || !me.visible || (me as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(me.material)) return;
        const col = zoneColor(me.material as THREE.MeshStandardMaterial, paint);
        if (col) jobs.push({ g: me.geometry, m: new THREE.Matrix4().multiplyMatrices(_inv, me.matrixWorld), c: col.clone() });   // where it sits in the car, before the car moves on
      });
      return;
    }
    for (const c of o.children) if (c.userData.farCar !== true) walk(c);
  };
  walk(car);
  for (const j of jobs) { const g = yield* plainInSteps(j.g, j.m, j.c); if (g) parts.push(g); yield; }
  if (!parts.length) return null;
  const rubber = new THREE.Color(0x101012);
  for (let i = 0; i < wheels.x.length; i++) {
    const w = new THREE.CylinderGeometry(wheels.r[i], wheels.r[i], 0.26, 12);
    w.rotateZ(Math.PI / 2);
    const g = plain(w, _m.makeTranslation(wheels.x[i], wheels.y[i], wheels.z[i]), rubber);
    if (g) parts.push(g);
  }
  return mergeGeometries(parts, false);
}

/** head and tail lamps as four small one-sided faces at the ends of the car (+z is the nose): a tail lamp never shows from the front */
function bakeLamps(box: THREE.Box3): THREE.BufferGeometry {
  const x = Math.max(Math.abs(box.min.x), box.max.x) * 0.68, y = box.min.y + (box.max.y - box.min.y) * 0.5, parts: THREE.BufferGeometry[] = [];
  const white = new THREE.Color(2.2, 2.15, 2.0), red = new THREE.Color(1.5, 0.05, 0.03);
  for (const s of [-1, 1]) {
    parts.push(plain(new THREE.PlaneGeometry(0.34, 0.12), _m.makeTranslation(s * x, y, box.max.z - 0.09), white)!);
    parts.push(plain(new THREE.PlaneGeometry(0.36, 0.09), _m.makeRotationY(Math.PI).setPosition(s * x, y, box.min.z + 0.02), red)!);
  }
  return mergeGeometries(parts, false)!;
}

export class FarCars {
  enabled = true;
  private cars = new WeakMap<THREE.Object3D, Far>();
  /** milliseconds a frame for making stand-ins */
  budgetMs = 1.5;
  private until = 0;
  /** the stand-in being made, one at a time, over as many frames as it needs */
  private job: { car: THREE.Object3D; source: THREE.Object3D | null; steps: ReturnType<typeof bakeFarCar>; asked: boolean } | null = null;
  counts = { near: 0, far: 0, gone: 0 };

  /** once a frame, before `step` for each car */
  begin(): void { this.until = performance.now() + this.budgetMs; if (this.job) { if (this.job.asked) this.job.asked = false; else this.job = null; } this.counts = { near: 0, far: 0, gone: 0 }; }

  /** show the real car, its one-mesh stand-in or nothing. `keep`: always the real car (replays, a car on camera) */
  step(car: THREE.Object3D, camera: THREE.PerspectiveCamera, paintHex: number | string, wheels: (car: THREE.Object3D) => WheelSpots, lit: boolean, keep = false): void {
    let f = this.cars.get(car);
    const d = screenSizeDistance(camera.position.distanceTo(car.position), camera.fov, camera.zoom);
    if (!this.enabled || keep || d < (f?.on ? CAR_NEAR : CAR_FAR)) { if (f?.on) this.restore(f); this.counts.near++; return; }
    const source = car.children.find((c) => c.userData.farCar !== true) ?? null;
    if (!f || f.source !== source) {                                   // first time out here, or its real body arrived since
      if (f?.on) this.restore(f);
      if (this.job?.car === car && this.job.source !== source) this.job = null;
      if (this.job ? this.job.car !== car : performance.now() > this.until) { this.counts.near++; return; }
      const job = this.job ??= { car, source, steps: bakeFarCar(car, new THREE.Color(paintHex), wheels(car)), asked: true };
      job.asked = true;
      let r = job.steps.next();
      while (!r.done) { if (performance.now() > this.until) { this.counts.near++; return; } r = job.steps.next(); }
      this.job = null;
      if (f) this.drop(f);
      const geo = r.value;
      if (!geo) { this.cars.delete(car); this.counts.near++; return; }
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      bodyMat ??= Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12 }), { name: 'far-car' });
      lampMat ??= Object.assign(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'far-car-lamps' });
      const mesh = new THREE.Mesh(geo, bodyMat), lamps = new THREE.Mesh(bakeLamps(geo.boundingBox!), lampMat);
      mesh.name = 'far-car'; lamps.name = 'far-car-lamps';
      for (const m of [mesh, lamps]) { m.userData.farCar = true; m.matrixAutoUpdate = false; m.castShadow = false; }
      mesh.receiveShadow = true;
      car.add(mesh, lamps);
      this.cars.set(car, f = { mesh, lamps, source, hidden: new Set(), on: false });
    }
    f.on = true;
    for (const c of car.children) if (c.userData.farCar !== true && c.visible) { c.visible = false; f.hidden.add(c); }
    const gone = d > CAR_GONE;
    f.mesh.visible = !gone; f.lamps.visible = !gone && lit;
    if (gone) this.counts.gone++; else this.counts.far++;
  }

  private restore(f: Far): void {
    for (const c of f.hidden) c.visible = true;
    f.hidden.clear(); f.mesh.visible = f.lamps.visible = false; f.on = false;
  }
  private drop(f: Far): void { for (const m of [f.mesh, f.lamps]) { m.removeFromParent(); m.geometry.dispose(); } }
}
