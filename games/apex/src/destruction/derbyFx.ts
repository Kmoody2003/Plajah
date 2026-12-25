// What the derby's destruction looks like: rival bodies that fold where they are hit (a deformable copy of one LOD level per car, its loose
// panels split off as hinged parts), the player's car shell folding the same way, and the shrapnel field drawn in one instanced draw plus the
// torn panels as their own meshes. The physics (destruction/derbyPhysics.ts) decides everything; this only shows it.
//
// Budget (Intel iGPU, memory rift_realm_intel_perf): one deformable level per rival (lod1, or lod2 on the low tier), crush only touches vertices
// near the hit, normals are rebuilt at most every 0.2 s per car, shards are one InstancedMesh, torn panels are a handful of meshes.

import { onCar } from '../carKit';
import * as THREE from 'three/webgpu';
import type { VehicleModel } from '../vehicleModels';
import { crushPlane, DERBY_PARTS, splitByRegions, type PartSpec } from './crush';
import type { CrushEvent, DerbyPhysics } from './derbyPhysics';
import { Kind, type Shrapnel } from './shrapnel';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _d = new THREE.Vector3();

interface PartView { spec: PartSpec; pivot: THREE.Group; mesh: THREE.Mesh; attached: boolean }

/** one car's foldable meshes: the meshes, in which frame, and its parts */
export class Crushable {
  readonly parts: PartView[] = [];
  private dirty = new Set<THREE.BufferGeometry>();
  private nextNormals = 0;
  constructor(readonly root: THREE.Object3D, readonly meshes: THREE.Mesh[]) {}

  /** fold every mesh against the event's crush plane (the event is in the car frame) */
  crush(ev: CrushEvent, now: number): void {
    this.root.updateMatrixWorld(true);
    const rootInv = _m.copy(this.root.matrixWorld).invert();
    const list: THREE.Mesh[] = [...this.meshes, ...this.parts.filter((p) => p.attached).map((p) => p.mesh)];
    for (const m of list) {
      if (!onCar(m, this.root)) continue;
      const toMesh = new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld).invert();
      _p.set(ev.lx, ev.ly, ev.lz).applyMatrix4(toMesh);
      _d.set(ev.dx, 0, ev.dz).transformDirection(toMesh);
      const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      const moved = crushPlane(pos.array as Float32Array, { px: _p.x, py: _p.y, pz: _p.z, dx: _d.x, dy: _d.y, dz: _d.z, depth: ev.depth, radius: ev.radius });
      if (moved) { pos.needsUpdate = true; this.dirty.add(m.geometry); }
    }
    this.flush(now);
  }

  /** rebuild normals of folded meshes, at most every 0.2 s */
  flush(now: number, force = false): void {
    if (!this.dirty.size || (!force && now < this.nextNormals)) return;
    this.nextNormals = now + 0.2;
    for (const g of this.dirty) { g.computeVertexNormals(); g.computeBoundingSphere(); }
    this.dirty.clear();
  }

  /** bend the parts to the ledger's angles */
  bend(angles: number[]): void {
    this.parts.forEach((p, i) => { if (p.attached) p.pivot.setRotationFromAxisAngle(_d.fromArray(p.spec.axis), angles[i] ?? 0); });
  }

  /** take part i off the car (the shrapnel drives it from here) */
  detach(i: number, into: THREE.Object3D): THREE.Mesh | null {
    const p = this.parts[i];
    if (!p || !p.attached) return null;
    p.attached = false;
    // recentre the panel's geometry on its own middle so it tumbles about it
    const g = p.mesh.geometry; g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    g.translate(-c.x, -c.y, -c.z);
    p.pivot.remove(p.mesh);
    p.mesh.position.set(0, 0, 0); p.mesh.rotation.set(0, 0, 0);
    into.add(p.mesh);
    return p.mesh;
  }
}

const tyreGeo = new THREE.CylinderGeometry(1, 1, 1, 18), tyreMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }), rimMat = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.5, metalness: 0.6 });

/**
 * a derby rival that folds: one LOD level of the derby car, cloned per car, its loose panels split off onto hinge pivots; tinted to its paint;
 * plain wheels. Returns the group (car frame: x left, y up, z nose) and its Crushable.
 */
export function buildCrushableRival(model: VehicleModel, paint: number, level: number): { group: THREE.Group; crush: Crushable } {
  const g = new THREE.Group(); g.name = 'derby-rival';
  const lod = model.lod();
  const lv = lod.levels[Math.min(level, lod.levels.length - 1)].object;
  const tint = new THREE.Color(paint).lerp(new THREE.Color(0xffffff), 0.55);
  const meshes: THREE.Mesh[] = [];
  const crush = new Crushable(g, meshes);
  lv.traverse((o) => {
    const src = o as THREE.Mesh; if (!src.isMesh) return;
    const mat = (src.material as THREE.MeshStandardMaterial).clone(); mat.color.copy(tint);
    const geo = src.geometry.clone();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const idx = geo.getIndex();
    const split = splitByRegions(pos.array as Float32Array, idx ? (idx.array as ArrayLike<number>) : null, DERBY_PARTS.map((p) => p.region));
    geo.setIndex(new THREE.BufferAttribute(split.body, 1));
    const body = new THREE.Mesh(geo, mat); body.castShadow = true; body.receiveShadow = true; body.userData.keep = true;
    g.add(body); meshes.push(body);
    split.parts.forEach((sp, i) => {
      const spec = DERBY_PARTS[i];
      if (!sp.tris) return;
      const pg = new THREE.BufferGeometry();
      // copy every attribute the body has for the part's vertices
      for (const name of Object.keys(geo.attributes)) {
        const a = geo.getAttribute(name) as THREE.BufferAttribute, k = a.itemSize;
        const out = new Float32Array(sp.src.length * k);
        sp.src.forEach((v, j) => { for (let c = 0; c < k; c++) out[j * k + c] = a.array[v * k + c]; });
        pg.setAttribute(name, new THREE.BufferAttribute(out, k));
      }
      pg.setIndex(new THREE.BufferAttribute(sp.index, 1));
      // the part sits on a pivot at its hinge; its vertices stay in the car frame, offset by the hinge
      const pivot = new THREE.Group(); pivot.position.fromArray(spec.hinge); g.add(pivot);
      const pm = new THREE.Mesh(pg, mat); pm.position.set(-spec.hinge[0], -spec.hinge[1], -spec.hinge[2]); pm.castShadow = true; pm.userData.keep = true; pivot.add(pm);
      crush.parts[i] = { spec, pivot, mesh: pm, attached: true };
    });
  });
  for (const [end, sz] of [['front', 1], ['rear', -1]] as const) {
    const w = model.wheels?.[end] ?? { z: sz * 1.5, r: 0.39, x: 0.82 };
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(tyreGeo, tyreMat); t.scale.set(w.r, 0.24, w.r); t.rotation.z = Math.PI / 2; t.position.set(sx * w.x, w.r, w.z); t.castShadow = true; g.add(t);
      const h = new THREE.Mesh(tyreGeo, rimMat); h.scale.set(w.r * 0.55, 0.25, w.r * 0.55); h.rotation.z = Math.PI / 2; h.position.copy(t.position); g.add(h);
    }
  }
  return { group: g, crush };
}

/** the shrapnel field and torn panels, drawn from the physics' arrays */
export class ShrapnelView {
  readonly group = new THREE.Group();
  private im: THREE.InstancedMesh;
  private parts = new Map<number, THREE.Mesh>();
  private col = new THREE.Color();
  private seenColor = new Uint32Array(0);
  constructor(readonly S: Shrapnel) {
    this.group.name = 'derby-shrapnel';
    // a thin bent plate: scaled per piece into flakes, glass, bolts and trim
    const geo = new THREE.BoxGeometry(1, 1, 1, 2, 1, 1);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.abs(p.getX(i)) * -0.6);   // a crease down the middle
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.45 });
    this.im = new THREE.InstancedMesh(geo, mat, S.max);
    this.im.name = 'derby-shards'; this.im.frustumCulled = false; this.im.castShadow = false; this.im.count = 0;
    this.im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.im.setColorAt(0, this.col.setHex(0xffffff));
    this.seenColor = new Uint32Array(S.max).fill(0xffffffff);
    this.group.add(this.im);
  }
  /** a torn panel's mesh, driven by the piece with this tag */
  adopt(tag: number, mesh: THREE.Mesh): void { this.parts.set(tag, mesh); this.group.add(mesh); }
  update(): void {
    const S = this.S;
    let colors = false;
    for (let i = 0; i < S.n; i++) {
      _e.set(S.rx[i], S.ry[i], S.rz[i]); _q.setFromEuler(_e); _p.set(S.px[i], S.py[i], S.pz[i]);
      if (S.kind[i] === Kind.Part) {
        const m = this.parts.get(S.tag[i]);
        if (m) { m.position.copy(_p); m.quaternion.copy(_q); }
        this.im.setMatrixAt(i, _m.makeScale(0, 0, 0));
        continue;
      }
      const k = S.kind[i], z = S.size[i];
      if (k === Kind.Flake) _s.set(z, z * 0.06, z * 0.7);
      else if (k === Kind.Glass) _s.set(z, z * 0.5, z * 0.8);
      else if (k === Kind.Bolt) _s.set(z * 0.5, z * 0.5, z);
      else _s.set(z, z * 0.12, z * 0.35);
      this.im.setMatrixAt(i, _m.compose(_p, _q, _s));
      if (this.seenColor[i] !== S.color[i] + S.born[i]) { this.seenColor[i] = S.color[i] + S.born[i]; this.im.setColorAt(i, this.col.setHex(S.color[i])); colors = true; }
    }
    this.im.count = S.n;
    this.im.instanceMatrix.needsUpdate = true;
    if (colors && this.im.instanceColor) this.im.instanceColor.needsUpdate = true;
  }
  dispose(): void {
    this.group.removeFromParent();
    this.im.geometry.dispose(); (this.im.material as THREE.Material).dispose(); this.im.dispose();
    for (const m of this.parts.values()) m.geometry.dispose();
  }
}

/** pose a rival group from its body: yaw, then the pitch (nose up) and roll (left side up) the hits gave it, lifted by its heave */
export function poseFromBody(g: THREE.Object3D, b: DerbyPhysics['bodies'][number], groundY: number): void {
  g.position.set(b.x, groundY + b.heave + 0.02, b.z);
  g.rotation.order = 'YXZ';
  g.rotation.set(-b.pitch, b.yaw, b.roll);
}
