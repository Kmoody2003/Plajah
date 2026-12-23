// The town's share of the building kit (sengokuKit.ts): every builder of the chapter puts its roofs, gates and turrets
// here, and they are merged by surface over 120 m of town, the close-up relief (tile rolls, rafters, studs, roof
// stones) in batches of its own that are drawn only near the camera.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { collide } from './core/collision';
import type { Sink, Surf } from './sengokuKit';

type Kind = 'far' | 'near';
const CHUNK = 120, NEAR = 40;
export class TownKit {
  readonly group = new THREE.Group();
  /** The close-up batches, for the light bake (architectureLight.ts); build() hangs them in their LODs after it. */
  readonly relief = new THREE.Group();
  /** What stops a body: one unseen mesh a chunk, so the drawn parts need not be split for it. */
  private stops = new Map<string, THREE.BufferGeometry[]>();
  private parts = new Map<string, { kind: Kind; mat: THREE.Material; list: THREE.BufferGeometry[] }>();
  constructor(readonly surf: Record<Surf, THREE.Material>, private heightAt: (x: number, z: number) => number, private near = true) { this.group.name = 'townKit'; this.relief.name = 'townRelief'; }
  /** A sink whose parts land in the frame F (world), in other materials where `over` names them. */
  at(F: THREE.Matrix4, over: Partial<Record<Surf, THREE.Material>> = {}): Sink {
    const y0 = F.elements[13];
    return (g, surf, o) => {
      const kind: Kind = o?.near ? 'near' : 'far', mat = over[surf] ?? this.surf[surf];
      if (kind === 'near' && !this.near) return;
      const c = (g.index ? g.toNonIndexed() : g).applyMatrix4(F); c.clearGroups();
      for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k);
      const p = c.attributes.position, gr = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y - y0 < 2.5) gr[i] = Math.min(1, Math.max(0, 1 - (y - this.heightAt(p.getX(i), p.getZ(i))) / 1.3)); }
      c.setAttribute('grime', new THREE.BufferAttribute(gr, 1));
      const S = kind === 'near' ? NEAR : CHUNK, key = `${kind}|${mat.uuid}|${Math.floor(F.elements[12] / S)},${Math.floor(F.elements[14] / S)}`;
      (this.parts.get(key) ?? this.parts.set(key, { kind, mat, list: [] }).get(key)!).list.push(c);
      if (o?.solid) { const s = new THREE.BufferGeometry(); s.setAttribute('position', c.attributes.position); const at = key.slice(key.lastIndexOf('|')); (this.stops.get(at) ?? this.stops.set(at, []).get(at)!).push(s); }
    };
  }
  /** Merge what has been put in so far. */
  merge() {
    for (const [key, { kind, mat, list }] of this.parts) {
      const g = mergeGeometries(list, false); if (!g) throw new Error('townKit: parts do not merge');
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = kind !== 'near'; m.name = `kit:${kind}`;
      if (kind === 'near') { m.userData.cell = key.split('|')[2]; this.relief.add(m); } else this.group.add(m);
    }
    const unseen = new THREE.MeshBasicNodeMaterial();
    for (const list of this.stops.values()) { const m = new THREE.Mesh(mergeGeometries(list, false)!, unseen); m.visible = false; m.name = 'kit:stop'; this.group.add(collide(m)); }
    this.stops.clear();
    this.parts.clear();
  }
  /** After the light bake: the relief goes into one LOD a cell, drawn within `reach` metres of its edge. */
  finish(reach = 32) {
    const cells = new Map<string, THREE.Mesh[]>();
    for (const m of [...this.relief.children] as THREE.Mesh[]) (cells.get(m.userData.cell) ?? cells.set(m.userData.cell, []).get(m.userData.cell)!).push(m);
    for (const list of cells.values()) {
      const b = new THREE.Box3(); for (const m of list) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox!); }
      const c = b.getCenter(new THREE.Vector3()), d = new THREE.Group(), lod = new THREE.LOD(); d.position.copy(c).negate(); d.add(...list);
      lod.position.copy(c); lod.addLevel(d, 0); lod.addLevel(new THREE.Object3D(), reach + b.getSize(new THREE.Vector3()).length() / 2, 0.06); this.group.add(lod);
    }
  }
}
