/**
 * Moving parts of one machine in one draw (WebGL2: phones, Android XR, Meta Quest).
 *
 * A car's four wheels were 28 draws on a Quest 3S: the same seven small meshes four times over, apart only because each wheel turns by itself. Here the
 * parts that look alike become one mesh and every vertex follows its own node, as a skin follows bones. The nodes stay in the scene and whoever turns
 * them goes on doing so.
 */
import * as THREE from 'three';

export interface RigidPart { geometry: THREE.BufferGeometry; /** the node this part moves with */ node: THREE.Object3D; /** from the part's own space to the node's */ toNode: THREE.Matrix4 }

const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();

/** Bones are plain nodes under `machine` (not `frame`: three.js keeps a number there). Matrices are taken relative to it on the processor, so a machine 10 km from the origin does not tremble. */
export class NodeSkeleton extends THREE.Skeleton {
  constructor(private readonly parts: THREE.Object3D[], private readonly machine: THREE.Object3D) { super(parts as THREE.Bone[], parts.map(() => new THREE.Matrix4())); }
  override update(): void {
    const out = this.boneMatrices as Float32Array;
    _inv.copy(this.machine.matrixWorld).invert();
    this.parts.forEach((n, i) => {
      let shown = true;
      for (let o: THREE.Object3D | null = n; o && o !== this.machine; o = o.parent) if (!o.visible) { shown = false; break; }
      if (shown) _m.multiplyMatrices(_inv, n.matrixWorld).toArray(out, i * 16);
      else out.fill(0, i * 16, i * 16 + 16);          // a hidden node takes its parts with it
    });
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** One mesh of `parts`, to be added to the skeleton's frame. All parts need the same attributes. `reach`: a sphere in the frame's space that always holds them. */
export function rigidSkin(parts: RigidPart[], skeleton: NodeSkeleton, material: THREE.Material, reach: THREE.Sphere): THREE.SkinnedMesh {
  const names = Object.keys(parts[0].geometry.attributes), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let verts = 0, tris = 0;
  for (const { geometry: g } of parts) { verts += g.attributes.position.count; tris += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry(), index = new (verts > 65535 ? Uint32Array : Uint16Array)(tris), bone = new Uint16Array(verts * 4), weight = new Float32Array(verts * 4);
  for (const name of names) {
    const size = parts[0].geometry.attributes[name].itemSize, dst = new Float32Array(verts * size);
    let o = 0;
    for (const { geometry, toNode } of parts) {
      const src = geometry.attributes[name]; nm.getNormalMatrix(toNode);
      for (let i = 0; i < src.count; i++, o++) {
        if (name === 'position' || name === 'normal') {
          v.fromBufferAttribute(src as THREE.BufferAttribute, i);
          if (name === 'position') v.applyMatrix4(toNode); else v.applyMatrix3(nm).normalize();
          v.toArray(dst, o * size);
        } else for (let c = 0; c < size; c++) dst[o * size + c] = src.getComponent(i, c);
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(dst, size));
  }
  let o = 0, base = 0;
  for (const { geometry: g, node, toNode } of parts) {
    const n = g.attributes.position.count, count = g.index ? g.index.count : n, b = (skeleton.bones as THREE.Object3D[]).indexOf(node), flip = toNode.determinant() < 0;
    if (b < 0) throw new Error('rigidSkin: a part follows a node the skeleton does not have');
    for (let i = 0; i < n; i++) { bone[(base + i) * 4] = b; weight[(base + i) * 4] = 1; }
    for (let i = 0; i < count; i++) { const k = flip ? i - (i % 3) + (2 - (i % 3)) : i; index[o++] = base + (g.index ? g.index.getX(k) : k); }
    base += n;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(bone, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  out.boundingSphere = reach.clone();
  const mesh = new THREE.SkinnedMesh(out, material);
  mesh.bindMode = THREE.DetachedBindMode; mesh.bind(skeleton, new THREE.Matrix4());
  mesh.boundingSphere = reach.clone();
  return mesh;
}
