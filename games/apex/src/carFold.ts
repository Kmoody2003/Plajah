// Rivals and traffic: the player's car build in a third of the draws.
//
// An opponent is the same rig the player drives, with working doors, hood and trunk. While those are shut (all race long) it still cost ~80 draws a
// car (Ironport grid, 2026-12-22): 44 were wheel hardware (11 meshes a wheel, one material each, some of 56 triangles) and ~35 the shell, cut into
// four shut panels that each brought their own paint, lining, trim, chrome, glass and seal. Eleven rivals were three quarters of the main scene.
//   - shell: while every panel is shut, body and panels draw as one mesh per material at each LOD level. Same triangles, same materials.
//     The real panels stay in the rig, hidden. The moment one is told to open (another player getting out, a trunk, a hood) they are back and the
//     joined shell is hidden, before that frame draws; once everything has swung shut the joined shell returns. Nothing about panels is lost.
//   - wheels: the plain (untextured) metals of a wheel become one mesh whose colour / roughness / metalness / clearcoat are per vertex. The tyre and the
//     brake disc (maps, heat glow) stay as they are, and the wheel still spins and steers.
// A replay swaps every LOD's best level for the full build (ShotDetail) and puts these back after; dents go to the real panels and are copied over.
import * as THREE from 'three';
import type { CarRig } from './car';
import { NodeSkeleton, rigidSkin, type RigidPart } from '../../../playkit/render/rigidSkin';

export interface WheelNodes { spin: THREE.Object3D; steer: THREE.Object3D; discMat: THREE.Material }
type Surf = THREE.MeshPhysicalMaterial;

const NO_PATCH = THREE.Material.prototype.onBeforeCompile;
const FLOAT_ATTR = new Set(['position', 'normal', 'tangent']);

export interface Joined { geo: THREE.BufferGeometry; used: number[][] }
/** the geometries as one indexed geometry holding only the vertices their triangles use; all must have the same attributes. Matrices place each one. */
export function joinGeometries(list: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[]): Joined | null {
  const names = Object.keys(list[0].geo.attributes);
  const maps: { used: number[]; tri: number[]; flip: boolean }[] = [];
  let verts = 0, tris = 0;
  for (const { geo, m } of list) {
    const count = geo.getAttribute('position').count, idx = geo.index, at = new Int32Array(count).fill(-1), used: number[] = [], tri: number[] = [];
    const start = Math.max(0, geo.drawRange.start), end = Math.min(idx ? idx.count : count, start + geo.drawRange.count);
    for (let i = start; i < end; i++) { const v = idx ? idx.getX(i) : i; if (at[v] < 0) { at[v] = used.length; used.push(v); } tri.push(at[v] + verts); }
    maps.push({ used, tri, flip: m.determinant() < 0 }); verts += used.length; tris += tri.length;
  }
  if (!tris) return null;
  const out = new THREE.BufferGeometry(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const name of names) {
    const a0 = list[0].geo.getAttribute(name) as THREE.BufferAttribute, size = a0.itemSize, float = FLOAT_ATTR.has(name);
    const Arr = (float ? Float32Array : a0.array.constructor) as new (n: number) => Float32Array;
    const dst = new THREE.BufferAttribute(new Arr(verts * size), size, float ? false : a0.normalized);
    let o = 0;
    list.forEach(({ geo, m }, k) => {
      const src = geo.getAttribute(name) as THREE.BufferAttribute; nm.getNormalMatrix(m);
      for (const i of maps[k].used) {
        if (float) {
          v.fromBufferAttribute(src, i);
          if (name === 'position') v.applyMatrix4(m); else if (name === 'normal') v.applyMatrix3(nm).normalize(); else v.transformDirection(m);
          dst.setXYZ(o, v.x, v.y, v.z);
          if (size > 3) dst.setComponent(o, 3, src.getComponent(i, 3));
        } else for (let c = 0; c < size; c++) dst.setComponent(o, c, src.getComponent(i, c));
        o++;
      }
    });
    out.setAttribute(name, dst);
  }
  const index = new (verts > 65535 ? Uint32Array : Uint16Array)(tris);
  let o = 0;
  for (const { tri, flip } of maps) for (let i = 0; i < tri.length; i += 3) { index[o++] = tri[i]; index[o++] = tri[i + (flip ? 2 : 1)]; index[o++] = tri[i + (flip ? 1 : 2)]; }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return { geo: out, used: maps.map((x) => x.used) };
}

const attrsOf = (g: THREE.BufferGeometry): string => Object.entries(g.attributes).map(([n, a]) => `${n}${a.itemSize}${FLOAT_ATTR.has(n) ? '' : `${a.normalized}${a.array.constructor.name}`}`).sort().join();
const plainMesh = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = o as THREE.Mesh;
  return m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material) && !m.children.length && !!m.geometry.getAttribute('position');
};
/** panel reveals and door cards make a fresh, identical material per panel; every other shell material is one object per car */
const lookKey = (mat: THREE.Material): string => {
  const s = mat as THREE.MeshStandardMaterial & { isNodeMaterial?: boolean };
  if (s.name || s.isNodeMaterial || s.type !== 'MeshStandardMaterial' || s.map || s.normalMap || s.transparent || s.onBeforeCompile !== NO_PATCH) return mat.uuid;
  return ['std', s.color.getHex(), s.roughness, s.metalness, s.emissive.getHex(), s.emissiveIntensity, s.vertexColors, s.side, s.envMapIntensity].join();
};

interface Shell { mesh: THREE.Mesh; src: THREE.Mesh[]; m: THREE.Matrix4[]; used: number[][]; off: number[]; ver: number[] }

/** `meshes` as one mesh per material (and flags), in `frame`'s space */
function* joinMeshes(meshes: THREE.Mesh[], frame: THREE.Object3D): Generator<void, Shell[]> {
  const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert(), groups = new Map<string, THREE.Mesh[]>(), out: Shell[] = [];
  for (const m of meshes) {
    const k = [lookKey(m.material as THREE.Material), m.castShadow, m.receiveShadow, m.renderOrder, m.frustumCulled, !!m.userData.lining, !!m.userData.cabinLiner, attrsOf(m.geometry)].join('|');
    const g = groups.get(k); if (g) g.push(m); else groups.set(k, [m]);
  }
  for (const src of groups.values()) {
    yield;
    const m = src.map((x) => new THREE.Matrix4().multiplyMatrices(inv, x.matrixWorld));
    const j = joinGeometries(src.map((x, i) => ({ geo: x.geometry, m: m[i] })));
    if (!j) continue;
    const a = src[0], mesh = new THREE.Mesh(j.geo, a.material);
    mesh.name = 'shut-shell'; mesh.castShadow = a.castShadow; mesh.receiveShadow = a.receiveShadow; mesh.renderOrder = a.renderOrder; mesh.frustumCulled = a.frustumCulled;
    for (const f of ['lining', 'cabinLiner', 'zone']) if (a.userData[f] !== undefined) mesh.userData[f] = a.userData[f];
    const off: number[] = [];
    let curOff = 0;
    for (let i = 0; i < j.used.length; i++) { off.push(curOff); curOff += j.used[i].length; }
    const ver = src.map((x) => (x.geometry.getAttribute('position') as THREE.BufferAttribute).version);
    out.push({ mesh, src, m, used: j.used, off, ver });
  }
  return out;
}

/** a rig's shell, joined while every panel is shut */
export class PanelFold {
  joined = false;
  private seen = -1;
  private inside = false;
  private held = false;
  private wanted = new Set<string>();
  private constructor(private shells: Shell[], private pivots: THREE.Object3D[]) {}

  /** null when the car has no panels to join, or its LODs do not line up. Every panel must be shut. */
  static create(car: THREE.Group): PanelFold | null { const it = PanelFold.steps(car); for (;;) { const r = it.next(); if (r.done) return r.value; } }
  /** the same a material at a time, for a car made while something plays (all of it at once was 100 ms and more a car) */
  static *steps(car: THREE.Group): Generator<void, PanelFold | null> {
    const body = car.children.find((o) => (o as THREE.LOD).isLOD && /-body$/.test(o.name)) as THREE.LOD | undefined;
    const pivots = car.children.filter((o) => o.name.startsWith('pivot-'));
    if (!body) return null;
    const lods = pivots.flatMap((p) => p.children.filter((c) => (c as THREE.LOD).isLOD)) as THREE.LOD[];
    if (lods.some((l) => l.levels.length !== body.levels.length)) return null;
    car.updateMatrixWorld(true);
    const shells: Shell[] = [];
    for (const [i, lv] of body.levels.entries()) {
      const src: THREE.Mesh[] = [];
      for (const root of [lv.object, ...lods.map((l) => l.levels[i].object)]) root.traverse((o) => { if (plainMesh(o) && o.visible) src.push(o); });
      const made = yield* joinMeshes(src, lv.object);
      lv.object.add(...made.map((s) => s.mesh)); shells.push(...made);
    }
    const cards = yield* joinMeshes(pivots.flatMap((p) => p.children.filter((c) => plainMesh(c) && c.visible)) as THREE.Mesh[], car);
    if (cards.length) { car.add(...cards.map((s) => s.mesh)); shells.push(...cards); }
    const f = new PanelFold(shells, pivots);
    f.show(true);
    return f;
  }

  private show(joined: boolean): void {
    this.joined = joined;
    if (joined) this.follow();
    for (const s of this.shells) {
      const on = !(this.inside && s.mesh.userData.cabinLiner);
      s.mesh.visible = joined && on; for (const m of s.src) m.visible = !joined && on;
    }
  }

  /** a panel was told where to go: the real panels are back at once when it is to open */
  want(name: string, open: boolean): void {
    if (open) this.wanted.add(name); else this.wanted.delete(name);
    if (open && this.joined) this.show(false);
  }

  /** after the rig moved its panels: joined again once they are all shut */
  settle(): void {
    if (this.joined) { this.follow(); return; }
    if (this.wanted.size || this.held) return;
    for (const p of this.pivots) if (Math.abs(p.quaternion.w) < 1 - 1e-7) return;      // (under 0.05 degrees counts as shut)
    this.show(true);
  }

  /** the player's in-car views hide the panel linings */
  setInside(on: boolean): void { this.inside = on; this.show(this.joined); }
  /** a view that works on the real panels (the x-ray) keeps them out while it is on */
  hold(on: boolean): void { this.held = on; if (on && this.joined) this.show(false); }

  /** dents (carKit), the simulation's crush (crashFx) and a repair all write the real panels' vertices: when any has, only the changed panel slice is copied over */
  private follow(): void {
    let v = 0;
    for (let si = 0; si < this.shells.length; si++) {
      const src = this.shells[si].src;
      for (let k = 0; k < src.length; k++) v += (src[k].geometry.getAttribute('position') as THREE.BufferAttribute).version;
    }
    if (v === this.seen) return;
    const first = this.seen < 0; this.seen = v;
    if (first) {
      for (const s of this.shells) for (let k = 0; k < s.src.length; k++) s.ver[k] = (s.src[k].geometry.getAttribute('position') as THREE.BufferAttribute).version;
      return;
    }
    this.refreshDirty();
  }

  private refreshDirty(): void {
    const nm = new THREE.Matrix3();
    for (let si = 0; si < this.shells.length; si++) {
      const s = this.shells[si];
      let minVert = Infinity, maxVert = -1;
      let P: THREE.BufferAttribute | null = null, N: THREE.BufferAttribute | undefined;
      let pDst: Float32Array | null = null, nDst: Float32Array | null = null;
      for (let k = 0; k < s.src.length; k++) {
        const m = s.src[k];
        const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
        if (p.version === s.ver[k]) continue;
        s.ver[k] = p.version;
        if (!P) {
          P = s.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
          N = s.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
          pDst = P.array instanceof Float32Array ? P.array : null;
          nDst = N && N.array instanceof Float32Array ? N.array : null;
        }
        const used = s.used[k];
        const off = s.off[k];
        if (!used.length) continue;
        if (off < minVert) minVert = off;
        if (off + used.length - 1 > maxVert) maxVert = off + used.length - 1;
        const me = s.m[k].elements;
        const m0 = me[0], m1 = me[1], m2 = me[2], m4 = me[4], m5 = me[5], m6 = me[6], m8 = me[8], m9 = me[9], m10 = me[10], m12 = me[12], m13 = me[13], m14 = me[14];
        const n = N ? (m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined) : undefined;
        let n0 = 1, n1 = 0, n2 = 0, n3 = 0, n4 = 1, n5 = 0, n6 = 0, n7 = 0, n8 = 1;
        if (N && n) {
          nm.getNormalMatrix(s.m[k]);
          const ne = nm.elements;
          n0 = ne[0]; n1 = ne[1]; n2 = ne[2]; n3 = ne[3]; n4 = ne[4]; n5 = ne[5]; n6 = ne[6]; n7 = ne[7]; n8 = ne[8];
        }
        const pSrc = !p.isInterleavedBufferAttribute && p.array instanceof Float32Array ? p.array : null;
        const nSrc = n && !n.isInterleavedBufferAttribute && n.array instanceof Float32Array ? n.array : null;
        if (pDst && pSrc && (!N || !n || (nDst && nSrc))) {
          for (let j = 0; j < used.length; j++) {
            const idx3 = used[j] * 3, dst3 = (off + j) * 3;
            const px = pSrc[idx3], py = pSrc[idx3 + 1], pz = pSrc[idx3 + 2];
            pDst[dst3] = m0 * px + m4 * py + m8 * pz + m12;
            pDst[dst3 + 1] = m1 * px + m5 * py + m9 * pz + m13;
            pDst[dst3 + 2] = m2 * px + m6 * py + m10 * pz + m14;
            if (nDst && nSrc) {
              const nx = nSrc[idx3], ny = nSrc[idx3 + 1], nz = nSrc[idx3 + 2];
              let rx = n0 * nx + n3 * ny + n6 * nz;
              let ry = n1 * nx + n4 * ny + n7 * nz;
              let rz = n2 * nx + n5 * ny + n8 * nz;
              const invLen = 1 / (Math.hypot(rx, ry, rz) || 1);
              nDst[dst3] = rx * invLen; nDst[dst3 + 1] = ry * invLen; nDst[dst3 + 2] = rz * invLen;
            }
          }
        } else {
          for (let j = 0; j < used.length; j++) {
            const i = used[j], o = off + j;
            const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
            P.setXYZ(o, m0 * px + m4 * py + m8 * pz + m12, m1 * px + m5 * py + m9 * pz + m13, m2 * px + m6 * py + m10 * pz + m14);
            if (N && n) {
              const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
              const rx = n0 * nx + n3 * ny + n6 * nz, ry = n1 * nx + n4 * ny + n7 * nz, rz = n2 * nx + n5 * ny + n8 * nz;
              const invLen = 1 / (Math.hypot(rx, ry, rz) || 1);
              N.setXYZ(o, rx * invLen, ry * invLen, rz * invLen);
            }
          }
        }
      }
      if (P && maxVert >= minVert) {
        const span = (maxVert - minVert + 1) * 3;
        P.clearUpdateRanges(); P.addUpdateRange(minVert * 3, span); P.needsUpdate = true;
        if (N) { N.clearUpdateRanges(); N.addUpdateRange(minVert * 3, span); N.needsUpdate = true; }
      }
    }
  }
}

const plainMetal = (o: THREE.Object3D, disc: THREE.Material): o is THREE.Mesh => {
  if (!plainMesh(o) || !o.visible || o.userData.keep) return false;
  const m = o.material as Surf;
  return m !== disc && !!m.isMeshPhysicalMaterial && !m.transparent && !m.vertexColors && !m.map && !m.normalMap && !m.bumpMap && !m.roughnessMap && !m.emissiveMap
    && m.onBeforeCompile === NO_PATCH && !!o.geometry.getAttribute('normal');
};

/** a wheel's plain metals as one mesh on the group they move with. `mat` reads `color` (vec3) and `surf` (roughness, metalness, clearcoat, its roughness) */
export function foldWheels(wheels: WheelNodes[], mat: THREE.Material): void {
  for (const w of wheels) for (const node of [w.spin, w.steer]) {
    const src: THREE.Mesh[] = [];
    const walk = (o: THREE.Object3D): void => { for (const c of o.children) { if (c === w.spin) continue; if (plainMetal(c, w.discMat)) src.push(c); else walk(c); } };
    walk(node);
    if (src.length < 2) continue;
    node.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const joined = joinGeometries(src.map((me) => {
      const s = me.material as Surf, g = new THREE.BufferGeometry(), n = me.geometry.getAttribute('position').count, col = new Float32Array(n * 3), surf = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { s.color.toArray(col, i * 3); surf.set([s.roughness, s.metalness, s.clearcoat, s.clearcoatRoughness], i * 4); }
      g.setAttribute('position', me.geometry.getAttribute('position')); g.setAttribute('normal', me.geometry.getAttribute('normal'));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
      g.setIndex(me.geometry.index);
      return { geo: g, m: new THREE.Matrix4().multiplyMatrices(inv, me.matrixWorld) };
    }));
    if (!joined) continue;
    const mesh = new THREE.Mesh(joined.geo, mat);
    mesh.name = 'wheel-metal'; mesh.castShadow = src.some((m) => m.castShadow); mesh.receiveShadow = src.some((m) => m.receiveShadow);
    for (const m of src) m.removeFromParent();
    node.add(mesh);
  }
}

/** a wheel's plain metals on WebGL, each vertex carrying its own finish (the WebGPU one is createWheelMetalTslMaterial) */
function wheelMetalGl(coated: boolean): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 1, metalness: 1, clearcoat: coated ? 1 : 0 });
  mat.name = 'wheel-metal';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf; varying vec4 vSurf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vSurf;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoat = clearcoat;', 'material.clearcoat = vSurf.z;').replace('material.clearcoatRoughness = clearcoatRoughness;', 'material.clearcoatRoughness = vSurf.w;'));
  };
  mat.customProgramCacheKey = () => 'wheel-metal-gl-v1';
  return mat;
}

/** the four brake discs in one draw: the same material, each wheel with its own heat */
function discGl(src: THREE.MeshPhysicalMaterial, heat: THREE.Color[]): THREE.MeshPhysicalMaterial {
  const mat = src.clone();
  mat.emissive.setRGB(1, 1, 1); mat.emissiveIntensity = 1;                 // (a black glow would leave the heat picture out of the shader)
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDiscHeat = { value: heat };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uDiscHeat[4]; attribute float wheelNo; varying vec3 vDiscHeat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDiscHeat = uDiscHeat[int(wheelNo + 0.5)];');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vDiscHeat;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vDiscHeat;\n#include <emissivemap_fragment>');
  };
  mat.customProgramCacheKey = () => 'wheel-discs-gl-v1';
  return mat;
}

/**
 * WebGL (phones, headsets): all four wheels of a car in about four draws, where they were 28: plain metals, tyres, discs and the spin blur each become one
 * mesh whose vertices follow the wheel they belong to (playkit/render/rigidSkin.ts). Wheels still spin, steer, ride up and glow one by one. Once a rig, before its
 * `update` is handed on. Returns the meshes left on the wheels, 0 when all of them joined.
 */
export function joinWheels(rig: CarRig): number {
  const wheels = rig.wheelNodes, car = rig.group;
  if (!FOLD || !wheels || wheels.length !== 4 || car.userData.wheelsInOne) return -1;
  car.userData.wheelsInOne = true;                                         // (not wheelsJoined: the panels are still to be folded)
  car.updateMatrixWorld(true);
  const nodes = wheels.flatMap((w) => [w.spin, w.steer]), skeleton = new NodeSkeleton(nodes, car), box = new THREE.Box3(), inv = new THREE.Matrix4(), v = new THREE.Vector3();
  const groups = new Map<string, { part: RigidPart; mesh: THREE.Mesh; wheel: number }[]>();
  let left = 0;
  wheels.forEach((w, wheel) => { for (const node of [w.spin, w.steer]) {
    inv.copy(node.matrixWorld).invert();
    const walk = (o: THREE.Object3D): void => { for (const c of o.children) {
      if (c === w.spin) continue;
      const m = c as THREE.Mesh, s = m.material as Surf;
      if (!m.isMesh) { walk(c); continue; }
      if (!plainMesh(c) || m.userData.keep || !m.geometry.getAttribute('normal') || s.vertexColors || (s.onBeforeCompile !== NO_PATCH) || (!m.visible && m.name !== 'spin-blur')) { left++; walk(c); continue; }
      const metal: boolean = plainMetal(c, w.discMat), kind = s === w.discMat && s.emissiveMap ? 'disc' : metal ? 'metal' : ['look', s.type, s.name, s.map?.uuid, s.roughnessMap?.uuid, s.normalMap?.uuid, s.color?.getHex(), s.roughness, s.metalness, s.side, s.transparent, m.renderOrder].join();
      const at = groups.get(kind), it = { part: { geometry: m.geometry, node, toNode: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) }, mesh: m, wheel };
      if (at) at.push(it); else groups.set(kind, [it]);
    } };
    walk(node);
  } });
  const toCar = new THREE.Matrix4().copy(car.matrixWorld).invert();
  for (const g of groups.values()) for (const { mesh } of g) { mesh.geometry.computeBoundingBox(); box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toCar, mesh.matrixWorld))); }
  const reach = box.getBoundingSphere(new THREE.Sphere()); reach.radius += 0.4;                    // steered, ridden up
  const heat = wheels.map(() => new THREE.Color(0, 0, 0)); let glows = false; const follow: { mesh: THREE.Mesh; src: THREE.Mesh }[] = [];
  for (const [kind, g] of groups) {
    if (g.length < 2) { left += g.length; continue; }
    const parts = g.map(({ part, mesh, wheel }) => {
      const s = mesh.material as Surf, from = part.geometry, n = from.getAttribute('position').count, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', from.getAttribute('position')); geo.setAttribute('normal', from.getAttribute('normal')); geo.setIndex(from.index);
      if (kind === 'metal') {
        const col = new Float32Array(n * 3), surf = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { s.color.toArray(col, i * 3); surf.set([s.roughness, s.metalness, s.clearcoat, s.clearcoatRoughness], i * 4); }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
      } else geo.setAttribute('uv', from.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      if (kind === 'disc') geo.setAttribute('wheelNo', new THREE.BufferAttribute(new Float32Array(n).fill(wheel), 1));
      return { ...part, geometry: geo };
    });
    const first = g[0].mesh, mat = first.material as Surf;
    if (kind === 'disc') glows = true;
    const joined = rigidSkin(parts, skeleton, kind === 'metal' ? wheelMetalGl(g.some((x) => (x.mesh.material as Surf).clearcoat > 0)) : kind === 'disc' ? discGl(mat, heat) : mat, reach);
    joined.name = 'wheels-joined'; joined.castShadow = g.some((x) => x.mesh.castShadow); joined.receiveShadow = g.some((x) => x.mesh.receiveShadow); joined.renderOrder = first.renderOrder;
    if (first.name === 'spin-blur') { follow.push({ mesh: joined, src: first }); joined.visible = first.visible; }
    for (const { mesh } of g) mesh.removeFromParent();
    car.add(joined);
  }
  const update = rig.update;
  rig.update = (...a: Parameters<CarRig['update']>) => {
    update(...a);
    for (const f of follow) f.mesh.visible = f.src.visible;
    if (glows) wheels.forEach((w, i) => { const m = w.discMat as THREE.MeshPhysicalMaterial; heat[i].copy(m.emissive).multiplyScalar(m.emissiveIntensity); });
  };
  return left;
}

const FOLD = typeof location === 'undefined' || !location.search.includes('carfold=0');
/** an opponent's rig, once, with its panels shut. Its panels keep working (rig.panels). `wheelMat`: null leaves the wheels as they are (WebGL) */
export function foldOpponent(rig: CarRig, wheelMat: (() => THREE.Material) | null): PanelFold | null {
  if (!FOLD || rig.group.userData.wheelsJoined) return null;
  rig.group.userData.wheelsJoined = true;
  if (rig.wheelNodes && wheelMat) foldWheels(rig.wheelNodes, wheelMat());
  return foldRigPanels(rig);
}
/** the same in small steps, `breathe` between them */
export async function foldOpponentPaced(rig: CarRig, wheelMat: (() => THREE.Material) | null, breathe: () => Promise<void> | undefined): Promise<PanelFold | null> {
  if (!FOLD || rig.group.userData.wheelsJoined) return null;
  rig.group.userData.wheelsJoined = true;
  if (rig.wheelNodes && wheelMat) { const mat = wheelMat(); for (const w of rig.wheelNodes) { await breathe(); foldWheels([w], mat); } }
  if (rig.group.userData.panelFold) return null;
  const it = PanelFold.steps(rig.group); let r = it.next();
  while (!r.done) { await breathe(); r = it.next(); }
  return foldRigPanels(rig, r.value);
}

/** the joined panels of a car, or of the rig inside a holder group */
export const panelFoldOf = (car: THREE.Object3D): PanelFold | undefined =>
  (car.userData.panelFold ?? car.children.find((c) => c.userData.panelFold)?.userData.panelFold) as PanelFold | undefined;

/** any rig's panels, once (the player's too, off the high tier): group.userData.panelFold */
export function foldRigPanels(rig: CarRig, made?: PanelFold | null): PanelFold | null {
  const car = rig.group;
  if (!FOLD || car.userData.panelFold) return null;
  const fold = made !== undefined ? made : PanelFold.create(car), panels = rig.panels, update = rig.update;
  if (!fold) return null;
  Object.defineProperty(car.userData, 'panelFold', { value: fold, enumerable: false });       // (userData is copied as JSON by clone())
  if (panels) {
    const { set, toggle } = panels, open = new Map<string, boolean>();
    const tell = (k: string, on: boolean): void => { if (!panels.names.includes(k)) return; open.set(k, on); fold.want(k, on); };
    panels.set = (k, t) => { set(k, t); tell(k, t > 0); };
    panels.toggle = (k) => { toggle(k); tell(k, !open.get(k)); };
  }
  rig.update = (...a: Parameters<CarRig['update']>) => { update(...a); fold.settle(); };
  return fold;
}
