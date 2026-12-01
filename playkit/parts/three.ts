// Built part → three.js objects. Takes the three namespace as an argument so the same code serves games on
// `three` (WebGL) and `three/webgpu` (TSL node materials) without two copies of three in one bundle.
//
// Materials are cached per library id and shared across every part a game builds (game_dev_canon: share
// materials, batch draws). Identical parts should be drawn with InstancedMesh by the game; `partGeometries`
// hands back the merged geometry per material for that.
import type { BuiltPart } from './build';
import { LOD_COVERAGE } from './budget';
import type { PartMaterial } from './materials';
import type { CollisionShape, MeshPrim } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Three = any;

export interface PartObjectOpts {
  /** Custom material maker (e.g. a TSL look on top). Defaults to MeshStandard(Node)Material. */
  material?: (m: PartMaterial, THREE: Three) => any;
  /** Distance (m) at which LOD1 takes over for a ~1 m part; LOD2 at 3×. Scaled by the part's size. */
  lodDistance?: number;
  castShadow?: boolean;
}

const cache = new WeakMap<object, Map<string, any>>();

export function defaultMaterial(m: PartMaterial, THREE: Three): any {
  const Ctor = THREE.MeshStandardNodeMaterial ?? THREE.MeshStandardMaterial;
  const mat = new Ctor({ color: m.color, roughness: m.roughness, metalness: m.metalness });
  if (m.emissive !== undefined && (m.emissiveIntensity ?? 0) > 0) { mat.emissive = new THREE.Color(m.emissive); mat.emissiveIntensity = m.emissiveIntensity; }
  if ((m.opacity ?? 1) < 1) { mat.transparent = true; mat.opacity = m.opacity; mat.depthWrite = false; }
  mat.name = m.id;
  return mat;
}

function materialFor(m: PartMaterial, THREE: Three, make: PartObjectOpts['material']): any {
  let byId = cache.get(THREE);
  if (!byId) { byId = new Map(); cache.set(THREE, byId); }
  let mat = byId.get(m.id);
  if (!mat) { mat = (make ?? defaultMaterial)(m, THREE); byId.set(m.id, mat); }
  return mat;
}

export function primGeometry(p: MeshPrim, THREE: Three, offset: [number, number, number] = [0, 0, 0]): any {
  const g = new THREE.BufferGeometry();
  let pos = p.positions;
  if (offset.some(v => v)) { pos = Float32Array.from(pos); for (let i = 0; i < pos.length; i += 3) { pos[i] -= offset[0]; pos[i + 1] -= offset[1]; pos[i + 2] -= offset[2]; } }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(p.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * A THREE.LOD holding the three levels; moving groups (lid, handle) are child pivots named after their socket,
 * and every socket is an empty Object3D named `socket_<name>`. `userData.part` keeps the recipe and hash.
 */
export function partObject(part: BuiltPart, THREE: Three, opts: PartObjectOpts = {}): any {
  const root = new THREE.LOD();
  root.name = part.name;
  root.userData.part = { recipe: part.recipe, hash: part.hash, family: part.family.id, collision: part.collision };
  const size = Math.max(...[0, 1, 2].map(k => part.bounds.max[k] - part.bounds.min[k]), 0.1);
  const base = (opts.lodDistance ?? 6) * size;
  const pivots = new Map(part.sockets.map(s => [s.name, s.pos]));
  part.lods.forEach((lod, li) => {
    const level = new THREE.Group();
    level.name = `LOD${li}`;
    for (const p of lod.prims) {
      const mat = materialFor(part.materials.find(m => m.id === p.mat)!, THREE, opts.material);
      if (!p.group) {
        const mesh = new THREE.Mesh(primGeometry(p, THREE), mat);
        mesh.castShadow = li === 0 && opts.castShadow !== false; mesh.receiveShadow = true;
        level.add(mesh);
      } else {
        const pivot = pivots.get(p.group) ?? [0, 0, 0];
        let node = level.getObjectByName(p.group);
        if (!node) { node = new THREE.Group(); node.name = p.group; node.position.set(...pivot); level.add(node); }
        const mesh = new THREE.Mesh(primGeometry(p, THREE, pivot), mat);
        mesh.castShadow = li === 0 && opts.castShadow !== false;
        node.add(mesh);
      }
    }
    root.addLevel(level, li === 0 ? 0 : base * (li === 1 ? 1 : 3) * (LOD_COVERAGE[0] / 0.25));
  });
  for (const s of part.sockets) {
    const o = new THREE.Object3D();
    o.name = `socket_${s.name}`;
    o.position.set(...s.pos);
    o.quaternion.set(...s.quat);
    o.userData.socket = s.kind;
    root.add(o);
  }
  return root;
}

/** Turn a moving part (chest lid, lantern hoop) about its pivot's X axis, on every LOD. */
export function setGroupAngle(obj: any, group: string, radians: number): void {
  obj.traverse((o: any) => { if (o.name === group && o.isGroup) o.rotation.x = radians; });
}

/** Line overlays for the collision shapes (lab, ?partsdebug). */
export function collisionHelper(shapes: CollisionShape[], THREE: Three, color = 0xd946ef): any {
  const g = new THREE.Group();
  g.name = 'collision';
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: false });
  for (const c of shapes) {
    let geo: any;
    const o = new THREE.Object3D();
    if (c.type === 'box') { geo = new THREE.BoxGeometry(c.half[0] * 2, c.half[1] * 2, c.half[2] * 2); o.position.set(...c.center); }
    else if (c.type === 'sphere') { geo = new THREE.SphereGeometry(c.r, 16, 10); o.position.set(...c.center); }
    else if (c.type === 'cylinder') { geo = new THREE.CylinderGeometry(c.r, c.r, c.halfHeight * 2, 20, 1); o.position.set(...c.center); }
    else {
      const a = new THREE.Vector3(...c.a), b = new THREE.Vector3(...c.b);
      const len = a.distanceTo(b);
      geo = new THREE.CapsuleGeometry(c.r, Math.max(1e-4, len), 4, 16);
      o.position.copy(a).add(b).multiplyScalar(0.5);
      if (len > 1e-6) o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    const lines = new THREE.LineSegments(new THREE.WireframeGeometry(geo), mat);
    lines.position.copy(o.position); lines.quaternion.copy(o.quaternion);
    lines.renderOrder = 10;
    g.add(lines);
  }
  return g;
}

/** Small axis gizmos at every socket: red X, green Y (up), blue Z (forward). */
export function socketHelper(part: BuiltPart, THREE: Three, size = 0.05): any {
  const g = new THREE.Group();
  g.name = 'sockets';
  for (const s of part.sockets) {
    const a = new THREE.AxesHelper(size);
    a.position.set(...s.pos); a.quaternion.set(...s.quat);
    a.material.depthTest = false; a.renderOrder = 11;
    a.name = s.name;
    g.add(a);
  }
  return g;
}

/** The world matrix that puts a part's `socketName` onto a target object (a hand bone, a slot): part = target · socket⁻¹. */
export function attachToSocket(part: any, socketName: string, target: any, THREE: Three): boolean {
  const s = part.getObjectByName(`socket_${socketName}`);
  if (!s) return false;
  const local = new THREE.Matrix4().compose(s.position, s.quaternion, new THREE.Vector3(1, 1, 1));
  const inv = local.clone().invert();
  target.add(part);
  part.matrix.copy(inv);
  part.matrix.decompose(part.position, part.quaternion, part.scale);
  return true;
}
