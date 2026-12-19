// Capsule-vs-world collision on a BVH of every mesh tagged `userData.collide`.
// Handles walls, floors, ramps and stairs (steps ≤ ~0.35 m are climbed by the
// capsule's rounded base plus an explicit step-up probe).
import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';

/** Mark an object (and its descendants) as world collision. */
export function collide<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { c.userData.collide = true; });
  return o;
}

/**
 * A collider that moves (a ship's deck and bulwarks): its own BVH in the object's local space, queried through the
 * object's current world matrix. Call `sync()` after the object moves each frame. Small tilts (a ship's roll) are
 * fine: capsules resolve in the deck's frame, which is what standing on a rolling deck should feel like.
 */
export class Mover {
  readonly bvh: MeshBVH;
  readonly inv = new THREE.Matrix4();
  readonly centre = new THREE.Vector3();
  /** Reach of the collider from its origin (for the cheap distance test). */
  readonly radius: number;
  enabled = true;
  constructor(geo: THREE.BufferGeometry, readonly object: THREE.Object3D) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    this.bvh = new MeshBVH(g);
    g.computeBoundingSphere();
    this.radius = (g.boundingSphere?.radius ?? 10) + (g.boundingSphere?.center.length() ?? 0);
    this.sync();
  }
  sync() { this.object.updateMatrixWorld(true); this.inv.copy(this.object.matrixWorld).invert(); this.centre.setFromMatrixPosition(this.object.matrixWorld); }
}

export class CollisionWorld {
  private bvh: MeshBVH | null = null;
  readonly debugMesh: THREE.Mesh;
  /** Moving colliders (ships' decks): consulted with the static world by every query. */
  readonly movers: Mover[] = [];
  addMover(m: Mover) { if (!this.movers.includes(m)) this.movers.push(m); return m; }
  removeMover(m: Mover) { const i = this.movers.indexOf(m); if (i >= 0) this.movers.splice(i, 1); }
  private near(m: Mover, x: number, z: number, pad: number) { return m.enabled && Math.hypot(m.centre.x - x, m.centre.z - z) < m.radius + pad; }
  private _o = new THREE.Vector3(); private _d = new THREE.Vector3(); private _ray = new THREE.Ray();

  constructor(private root: THREE.Object3D) {
    this.debugMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicNodeMaterial({ wireframe: true, color: 0x33ff88 }));
    this.debugMesh.visible = false;
  }

  /** (Re)build from the current scene graph. Call after async props finish loading. */
  rebuild() {
    this.root.updateMatrixWorld(true);
    // Keep shared terrain vertices. Expanding every triangle, cloning and
    // merging them again created a large transient allocation at boot.
    const meshes: THREE.Mesh[] = [];
    let vertexCount = 0, indexCount = 0;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.userData.collide || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
      const src = m.geometry;
      if (!src?.attributes.position) return;
      meshes.push(m);
      vertexCount += src.attributes.position.count;
      indexCount += src.index?.count ?? src.attributes.position.count;
    });
    if (!meshes.length) return;
    const points = new Float32Array(vertexCount * 3), indices = new Uint32Array(indexCount);
    let base = 0, cursor = 0;
    const v = new THREE.Vector3();
    for (const mesh of meshes) {
      const { attributes: { position }, index } = mesh.geometry;
      for (let i = 0; i < position.count; ++i) {
        v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(points, (base + i) * 3);
      }
      const count = index?.count ?? position.count;
      for (let i = 0; i < count; ++i) indices[cursor++] = base + (index ? index.getX(i) : i);
      base += position.count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(points, 3));
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    this.bvh = new MeshBVH(merged);
    this.debugMesh.geometry = merged;
  }

  /** Down-ray for ground height under a point (null if nothing within range). */
  groundAt(x: number, z: number, fromY: number, maxDrop = 50): number | null {
    let best: number | null = null;
    if (this.bvh) {
      const ray = new THREE.Ray(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
      const hit = this.bvh.raycastFirst(ray, THREE.DoubleSide);
      if (hit && hit.distance <= maxDrop) best = hit.point.y;
    }
    for (const m of this.movers) {
      if (!this.near(m, x, z, 1)) continue;
      this._ray.origin.set(x, fromY, z).applyMatrix4(m.inv);
      this._ray.direction.set(0, -1, 0).transformDirection(m.inv);
      const hit = m.bvh.raycastFirst(this._ray, THREE.DoubleSide);
      if (!hit) continue;
      const y = hit.point.applyMatrix4(m.object.matrixWorld).y;
      if (fromY - y <= maxDrop && fromY - y >= -1e-3 && (best === null || y > best)) best = y;
    }
    return best;
  }

  /**
   * First hit along a ray, with the surface's world normal (facing back along the ray): what traversal reads to
   * know a wall from a ledge. Static world and moving decks both. null when nothing is hit within `max`.
   */
  rayHit(origin: THREE.Vector3, dir: THREE.Vector3, max: number): { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null {
    let best: { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
    if (this.bvh) {
      const hit = this.bvh.raycastFirst(new THREE.Ray(origin, dir), THREE.DoubleSide);
      if (hit && hit.distance <= max && hit.face) {
        const n = hit.face.normal.clone();
        if (n.dot(dir) > 0) n.negate();
        best = { distance: hit.distance, point: hit.point.clone(), normal: n };
      }
    }
    for (const m of this.movers) {
      if (!m.enabled || !this.near(m, origin.x, origin.z, max)) continue;
      this._ray.origin.copy(origin).applyMatrix4(m.inv);
      this._ray.direction.copy(dir).transformDirection(m.inv);
      const hit = m.bvh.raycastFirst(this._ray, THREE.DoubleSide);
      if (!hit || !hit.face) continue;
      const pt = hit.point.clone().applyMatrix4(m.object.matrixWorld), d = pt.distanceTo(origin);
      if (d > max || (best && d >= best.distance)) continue;
      const n = hit.face.normal.clone().transformDirection(m.object.matrixWorld);
      if (n.dot(dir) > 0) n.negate();
      best = { distance: d, point: pt, normal: n };
    }
    return best;
  }

  /** First hit distance along a ray (camera boom collision). */
  rayDistance(origin: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    let best = max;
    if (this.bvh) {
      const hit = this.bvh.raycastFirst(new THREE.Ray(origin, dir), THREE.DoubleSide);
      if (hit && hit.distance < best) best = hit.distance;
    }
    for (const m of this.movers) {
      if (!this.near(m, origin.x, origin.z, max)) continue;
      this._ray.origin.copy(origin).applyMatrix4(m.inv);
      this._ray.direction.copy(dir).transformDirection(m.inv);
      const hit = m.bvh.raycastFirst(this._ray, THREE.DoubleSide);
      if (!hit) continue;
      const d = this._o.copy(hit.point).applyMatrix4(m.object.matrixWorld).distanceTo(origin);
      if (d < best) best = d;
    }
    return best;
  }

  private seg = new THREE.Line3();
  private box = new THREE.Box3();
  private triPt = new THREE.Vector3();
  private capPt = new THREE.Vector3();

  /**
   * Resolve a capsule (feet at `pos`, given radius/height) out of the world.
   * Returns the corrected position and whether it is standing on ground.
   */
  resolve(pos: THREE.Vector3, radius: number, height: number): { pos: THREE.Vector3; onGround: boolean } {
    let out = this.bvh ? this.resolveIn(this.bvh, pos, radius, height) : { pos, onGround: true };
    for (const m of this.movers) {
      if (!this.near(m, out.pos.x, out.pos.z, radius + 1)) continue;
      const local = this._d.copy(out.pos).applyMatrix4(m.inv);
      const r = this.resolveIn(m.bvh, local, radius, height);
      out = { pos: r.pos.applyMatrix4(m.object.matrixWorld), onGround: out.onGround || r.onGround };
    }
    return out;
  }

  private resolveIn(bvh: MeshBVH, pos: THREE.Vector3, radius: number, height: number): { pos: THREE.Vector3; onGround: boolean } {
    const seg = this.seg;
    seg.start.set(pos.x, pos.y + radius, pos.z);
    seg.end.set(pos.x, pos.y + height - radius, pos.z);
    let pushedUp = 0;
    for (let iter = 0; iter < 3; iter++) {
      this.box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(radius);
      let moved = false;
      bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(this.box),
        intersectsTriangle: (tri) => {
          const d = tri.closestPointToSegment(seg, this.triPt, this.capPt);
          if (d < radius) {
            const depth = radius - d;
            const dir = this.capPt.clone().sub(this.triPt).normalize();
            seg.start.addScaledVector(dir, depth);
            seg.end.addScaledVector(dir, depth);
            if (dir.y > 0.5) pushedUp += depth;
            moved = true;
          }
          return false;
        },
      });
      if (!moved) break;
    }
    const out = new THREE.Vector3(seg.start.x, seg.start.y - radius, seg.start.z);
    return { pos: out, onGround: pushedUp > 1e-4 };
  }
}
