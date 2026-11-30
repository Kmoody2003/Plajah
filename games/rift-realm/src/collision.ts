// BVH collision world for capsule movement and hitscan raycasting.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

/** Mark an object (and its descendants) as solid world geometry. */
export function collide<T extends THREE.Object3D>(obj: T): T {
  obj.traverse((c) => { c.userData.collide = true; });
  return obj;
}

/** A big open world's ground and tree trunks, answered from a height grid and a trunk grid instead of the BVH
 *  (a 2 km terrain as triangles would be millions of them). A level puts one on its group's userData.terrain.
 *  The interface lives in the shared terrain service. */
import type { TerrainField } from '../../../services/terrain/field';
export type { TerrainField };

/** Visual meshes that never block (soft or see-through stuff) — the auto-collider pass skips them by name. */
const SOFT = /plant|fung|grass|fern|bush|vine|leaf|leaves|canopy|crown|foliage|flower|moss|water|river|sky|cloud|fog|mist|glow|light|ray|spore|thorn|decal|particle|vfx|beam|wisp|petal|cobweb|rope/i;

/** A cutting dug into the ground under (x, z) (Game Studio road grading): the dug surface and the ground that was there. */
export type GroundCut = (x: number, z: number) => { top: number; ground: number } | null;

export class CollisionWorld {
  private bvh: MeshBVH | null = null;
  terrain: TerrainField | null = null;
  private rawTerrain: TerrainField | null = null;
  /** Cuttings: the level's own floor between a cutting's dug surface and a little above the ground it had is not
   *  solid there (the cutting's own mesh is the ground instead), so players walk down into it. */
  private cut: GroundCut | null = null;
  /** Trunk columns found automatically on instanced trees (x, z, r, y0, y1), hashed in 8 m cells. */
  private cols = new Map<number, number[][]>();
  /** Moving solid columns [x, z, r, y0, y1] (a tree ent's legs and body), refilled by their owner every frame. */
  readonly movers: number[][] = [];
  readonly stats = { autoTrunks: 0, autoMeshes: 0 };

  constructor(private root: THREE.Object3D) {}

  private colKey(cx: number, cz: number) { return (cx + 4096) * 8192 + (cz + 4096); }
  private addCol(c: number[]) {
    const x0 = Math.floor((c[0] - c[2]) / 8), x1 = Math.floor((c[0] + c[2]) / 8), z0 = Math.floor((c[1] - c[2]) / 8), z1 = Math.floor((c[1] + c[2]) / 8);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = this.colKey(x, z); const a = this.cols.get(k); if (a) a.push(c); else this.cols.set(k, [c]); }
  }
  private colsNear(x: number, z: number, r: number, out: Set<number[]>) {
    out.clear();
    for (let cx = Math.floor((x - r) / 8); cx <= Math.floor((x + r) / 8); cx++) for (let cz = Math.floor((z - r) / 8); cz <= Math.floor((z + r) / 8); cz++) {
      const a = this.cols.get(this.colKey(cx, cz)); if (a) for (const c of a) out.add(c);
    }
    return out;
  }
  private near = new Set<number[]>();

  /** Instanced trees carry no collider of their own: give each instance a trunk column measured from its mesh
   *  (the spread of the vertices 0.4-1.8 m above its base). A mesh with no vertices down there (a crown on its own)
   *  is skipped, so only real trunks block. */
  private autoTrunks(m: THREE.InstancedMesh) {
    const g = m.geometry, pa = g.attributes.position as THREE.BufferAttribute | undefined;
    if (!pa || m.count === 0 || SOFT.test(m.name) || SOFT.test(m.parent?.name ?? '')) return;
    g.computeBoundingBox();
    const bb = g.boundingBox!, h = bb.max.y - bb.min.y;
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    m.getMatrixAt(0, m4); m4.premultiply(m.matrixWorld).decompose(p, q, sc);
    if (h * sc.y < 3.5) return; // not a tree
    let cx = 0, cz = 0, n = 0;
    const lo = bb.min.y + 0.4 / sc.y, hi = bb.min.y + 1.8 / sc.y;
    for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); if (y < lo || y > hi) continue; cx += pa.getX(i); cz += pa.getZ(i); n++; }
    if (n < 6) return;
    cx /= n; cz /= n;
    const ds: number[] = [];
    for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); if (y < lo || y > hi) continue; ds.push(Math.hypot(pa.getX(i) - cx, pa.getZ(i) - cz)); }
    ds.sort((a, b) => a - b);
    const rLocal = ds[Math.floor(ds.length * 0.8)];
    if (!(rLocal > 0) || rLocal * Math.max(sc.x, sc.z) > 3) return; // too wide to be a trunk (a bush, a hedge)
    const c = new THREE.Vector3();
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, m4); m4.premultiply(m.matrixWorld).decompose(p, q, sc);
      if (sc.x === 0 && sc.y === 0) continue; // hidden instance
      c.set(cx, bb.min.y, cz).multiply(sc).applyQuaternion(q).add(p);
      const r = rLocal * Math.max(sc.x, sc.z) * 0.9;
      this.addCol([c.x, c.z, Math.max(0.15, r), c.y - 0.5, c.y + Math.min(h * sc.y * 0.6, 12)]);
      this.stats.autoTrunks++;
    }
  }

  /** Set (or clear) the level's cuttings. */
  setCut(cut: GroundCut | null) { this.cut = cut; this.terrain = this.wrapTerrain(this.rawTerrain); }

  /** A point on the level's floor that a cutting has dug away. */
  private cutAway(x: number, y: number, z: number): boolean {
    const c = this.cut?.(x, z);
    return !!c && y > c.top + 0.05 && y < c.ground + 0.3;
  }

  /** The height field with its cuttings dug out. */
  private wrapTerrain(t: TerrainField | null): TerrainField | null {
    const cut = this.cut;
    if (!t || !cut) return t;
    const w: TerrainField = {
      heightAt: (x, z, y) => { const h = t.heightAt(x, z, y); const c = cut(x, z); return c && h > c.top + 0.05 && h < c.ground + 0.3 ? c.top : h; },
      step: t.step,
    };
    if (t.trunksNear) w.trunksNear = (x, z, r) => t.trunksNear!(x, z, r);
    return w;
  }

  /** The nearest BVH hit along a ray, skipping floor a cutting has dug away. */
  private firstHit(ray: THREE.Ray) {
    if (!this.bvh) return null;
    if (!this.cut) return this.bvh.raycastFirst(ray, THREE.DoubleSide);
    let best: THREE.Intersection | null = null;
    for (const h of this.bvh.raycast(ray, THREE.DoubleSide)) if ((!best || h.distance < best.distance) && !this.cutAway(h.point.x, h.point.y, h.point.z)) best = h;
    return best;
  }

  rebuild() {
    this.rawTerrain = (this.root.userData.terrain as TerrainField | undefined) ?? null;
    this.terrain = this.wrapTerrain(this.rawTerrain);
    this.root.updateMatrixWorld(true);
    const geos: THREE.BufferGeometry[] = [];
    this.cols.clear(); this.stats.autoTrunks = this.stats.autoMeshes = 0;
    // trunk columns a level lists itself (its planted trees: [x, z, r, y0, y1] each)
    for (const c of (this.root.userData.trunkColumns as number[][] | undefined) ?? []) { this.addCol(c); this.stats.autoTrunks++; }
    // a level marks its solid geometry with collide(); visual meshes it forgot (structure models whose kit
    // collider doesn't cover them, instanced trees) get colliders here so nothing solid can be walked through.
    // userData.noCollide on a mesh or a parent opts out.
    const marked = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q.userData.collide || q.userData.noCollide) return true; return false; };
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if ((m as unknown as THREE.InstancedMesh).isInstancedMesh) {
        const im = m as unknown as THREE.InstancedMesh;
        if (marked(m) || !m.visible || im.count === 0) return;
        // a handful of big set-piece instances (the giant trees' trunks, buttress roots, boulders): collide with
        // their real shape; a forest of hundreds: a trunk column each
        const pa = im.geometry.attributes.position, tris = (im.geometry.index ? im.geometry.index.count : pa?.count ?? 0) / 3;
        if (pa && im.count <= 64 && tris * im.count <= 400000 && !SOFT.test(im.name) && !SOFT.test(im.parent?.name ?? '')) {
          im.geometry.computeBoundingBox();
          const bb = im.geometry.boundingBox!, m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
          im.getMatrixAt(0, m4); sc.setFromMatrixScale(m4);
          if ((bb.max.y - bb.min.y) * sc.y >= 1.0) {
            for (let i = 0; i < im.count; i++) {
              im.getMatrixAt(i, m4); m4.premultiply(im.matrixWorld);
              const g = new THREE.BufferGeometry();
              g.setAttribute('position', pa.clone());
              if (im.geometry.index) g.setIndex(im.geometry.index.clone());
              g.applyMatrix4(m4);
              geos.push(g.index ? g.toNonIndexed() : g);
              this.stats.autoMeshes++;
            }
            return;
          }
        }
        this.autoTrunks(im);
        return;
      }
      let auto = false;
      if (!m.userData.collide) {
        if (marked(m) || !m.visible || !m.geometry?.attributes.position) return;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material & { alphaTest?: number };
        if (!mat || mat.transparent || (mat.alphaTest ?? 0) > 0 || mat.blending === THREE.AdditiveBlending) return;
        if (SOFT.test(m.name) || SOFT.test(mat.name ?? '') || SOFT.test(m.parent?.name ?? '')) return;
        const tris = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        if (tris > 150000) return;
        const bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
        if (sz.y < 1.0 || Math.max(sz.x, sz.z) > 80) return; // flat dressing, or ground/sky scale
        auto = true;
      }
      const src = m.geometry;
      if (!src?.attributes.position) return;
      if (auto) this.stats.autoMeshes++;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', src.attributes.position.clone());
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      geos.push(g.index ? g.toNonIndexed() : g);
    });
    this.bvh = null;
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    if (merged) this.bvh = new MeshBVH(merged);
  }

  groundAt(x: number, z: number, fromY: number, maxDrop = 50): number | null {
    let best: number | null = null;
    if (this.bvh) {
      const hit = this.firstHit(new THREE.Ray(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0)));
      if (hit && hit.distance <= maxDrop) best = hit.point.y;
    }
    if (this.terrain) {
      const h = this.terrain.heightAt(x, z, fromY);
      if (h <= fromY + 0.05 && fromY - h <= maxDrop && (best === null || h > best)) best = h;
    }
    return best;
  }

  /**
   * The floor under (x, z): the first upward-facing surface within `maxDrop` below `fromY` (a slab's underside or a
   * wall's edge isn't one). The Studio's terrain sculpt raises hills on this.
   */
  floorAt(x: number, z: number, fromY: number, maxDrop = 80): number | null {
    let best: number | null = null;
    if (this.bvh) {
      let near = Infinity;
      for (const hit of this.bvh.raycast(new THREE.Ray(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0)), THREE.DoubleSide)) {
        if (hit.distance <= maxDrop && hit.distance < near && (hit.face?.normal.y ?? 1) > 0.3 && !this.cutAway(hit.point.x, hit.point.y, hit.point.z)) { near = hit.distance; best = hit.point.y; }
      }
    }
    if (this.terrain) {
      const h = this.terrain.heightAt(x, z, fromY);
      if (h <= fromY + 0.05 && fromY - h <= maxDrop && (best === null || h > best)) best = h;
    }
    return best;
  }

  rayDistance(origin: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    let d = max;
    if (this.bvh) {
      const hit = this.firstHit(new THREE.Ray(origin, dir));
      if (hit && hit.distance < d) d = hit.distance;
    }
    // auto trunk columns
    if (this.cols.size) {
      const hl = Math.hypot(dir.x, dir.z);
      if (hl > 1e-4) {
        const ux = dir.x / hl, uz = dir.z / hl;
        for (let s = 0; s < d * hl + 4; s += 6) {
          for (const tr of this.colsNear(origin.x + ux * s, origin.z + uz * s, 6, this.near)) {
            const ox = origin.x - tr[0], oz = origin.z - tr[1];
            const b = ox * ux + oz * uz, c = ox * ox + oz * oz - tr[2] * tr[2], disc = b * b - c;
            if (disc < 0) continue;
            const hd = -b - Math.sqrt(disc);
            if (hd < 0) continue;
            const td = hd / hl, y = origin.y + dir.y * td;
            if (td < d && y > tr[3] && y < tr[4]) d = td;
          }
        }
      }
    }
    // moving columns (2D ray-circle, within each column's height)
    if (this.movers.length) {
      const hl = Math.hypot(dir.x, dir.z);
      if (hl > 1e-4) {
        const ux = dir.x / hl, uz = dir.z / hl;
        for (const tr of this.movers) {
          const ox = origin.x - tr[0], oz = origin.z - tr[1];
          const b = ox * ux + oz * uz, c = ox * ox + oz * oz - tr[2] * tr[2], disc = b * b - c;
          if (disc < 0) continue;
          const hd = -b - Math.sqrt(disc);
          if (hd < 0) continue;
          const td = hd / hl, y = origin.y + dir.y * td;
          if (td < d && y > tr[3] && y < tr[4]) d = td;
        }
      }
    }
    const t = this.terrain;
    if (t) {
      // march the ground in 1 m steps (finer near), then refine the crossing
      let prev = 0;
      for (let s = 0.25; s < d; s += s < 6 ? 0.25 : 1) {
        if (origin.y + dir.y * s < t.heightAt(origin.x + dir.x * s, origin.z + dir.z * s, origin.y + dir.y * s)) {
          let a = prev, b = s;
          for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (origin.y + dir.y * m < t.heightAt(origin.x + dir.x * m, origin.z + dir.z * m, origin.y + dir.y * m)) b = m; else a = m; }
          d = Math.min(d, a); break;
        }
        prev = s;
      }
      // trunks the ray passes (2D ray-circle in the cells along it, within each trunk's height)
      if (t.trunksNear && d > 0.5) {
        const hl = Math.hypot(dir.x, dir.z);
        if (hl > 1e-4) {
          const ux = dir.x / hl, uz = dir.z / hl;
          for (let s = 0; s < d * hl; s += 6) {
            for (const tr of t.trunksNear(origin.x + ux * s, origin.z + uz * s, 8)) {
              const ox = origin.x - tr[0], oz = origin.z - tr[1];
              const b = ox * ux + oz * uz, c = ox * ox + oz * oz - tr[2] * tr[2], disc = b * b - c;
              if (disc < 0) continue;
              const hd = -b - Math.sqrt(disc);
              if (hd < 0) continue;
              const td = hd / hl, y = origin.y + dir.y * td;
              if (td < d && y > tr[3] && y < tr[4]) d = td;
            }
          }
        }
      }
    }
    return d;
  }

  /**
   * Raycast returning the exact closest hit distance, world point, outward surface normal, and hit source.
   * Used by rock-face / cliff climbing and the retracting grappling hook.
   */
  raycastHit(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    max: number,
  ): { distance: number; point: THREE.Vector3; normal: THREE.Vector3; kind: 'bvh' | 'terrain' | 'trunk' } | null {
    let bestD = max;
    const bestN = new THREE.Vector3(0, 1, 0);
    let bestKind: 'bvh' | 'terrain' | 'trunk' | null = null;

    if (this.bvh) {
      const hit = this.firstHit(new THREE.Ray(origin, dir));
      if (hit && hit.distance < bestD) {
        bestD = hit.distance;
        if (hit.face?.normal) {
          bestN.copy(hit.face.normal).normalize();
          if (bestN.dot(dir) > 0) bestN.negate();
        } else {
          bestN.copy(dir).negate();
        }
        bestKind = 'bvh';
      }
    }

    // Check trunk columns & moving columns (radial outward cylinder normal)
    const testCols = (list: Iterable<ArrayLike<number>>) => {
      const hl = Math.hypot(dir.x, dir.z);
      if (hl <= 1e-4) return;
      const ux = dir.x / hl, uz = dir.z / hl;
      for (const tr of list) {
        const ox = origin.x - tr[0], oz = origin.z - tr[1];
        const b = ox * ux + oz * uz, c = ox * ox + oz * oz - tr[2] * tr[2], disc = b * b - c;
        if (disc < 0) continue;
        const hd = -b - Math.sqrt(disc);
        if (hd < 0) continue;
        const td = hd / hl, y = origin.y + dir.y * td;
        if (td < bestD && y > tr[3] && y < tr[4]) {
          bestD = td;
          const hx = origin.x + dir.x * td - tr[0], hz = origin.z + dir.z * td - tr[1];
          const l = Math.hypot(hx, hz) || 1;
          bestN.set(hx / l, 0, hz / l);
          bestKind = 'trunk';
        }
      }
    };

    if (this.cols.size) {
      const hl = Math.hypot(dir.x, dir.z);
      if (hl > 1e-4) {
        const ux = dir.x / hl, uz = dir.z / hl;
        for (let s = 0; s < bestD * hl + 4; s += 6) {
          testCols(this.colsNear(origin.x + ux * s, origin.z + uz * s, 6, this.near));
        }
      }
    }
    if (this.movers.length) testCols(this.movers);

    const t = this.terrain;
    if (t) {
      let prev = 0;
      for (let s = 0.25; s < bestD; s += s < 6 ? 0.25 : 0.9) {
        const px = origin.x + dir.x * s, py = origin.y + dir.y * s, pz = origin.z + dir.z * s;
        if (py < t.heightAt(px, pz, py)) {
          let a = prev, b = s;
          for (let k = 0; k < 6; k++) {
            const m = (a + b) / 2;
            const mx = origin.x + dir.x * m, my = origin.y + dir.y * m, mz = origin.z + dir.z * m;
            if (my < t.heightAt(mx, mz, my)) b = m; else a = m;
          }
          if (a < bestD) {
            bestD = a;
            const hx = origin.x + dir.x * a, hy = origin.y + dir.y * a, hz = origin.z + dir.z * a;
            const e = 0.55;
            const nx = t.heightAt(hx - e, hz, hy + 1) - t.heightAt(hx + e, hz, hy + 1);
            const nz = t.heightAt(hx, hz - e, hy + 1) - t.heightAt(hx, hz + e, hy + 1);
            const ny = 2 * e;
            const nl = Math.hypot(nx, ny, nz) || 1;
            bestN.set(nx / nl, ny / nl, nz / nl);
            bestKind = 'terrain';
          }
          break;
        }
        prev = s;
      }
      if (t.trunksNear && bestD > 0.5) {
        const hl = Math.hypot(dir.x, dir.z);
        if (hl > 1e-4) {
          const ux = dir.x / hl, uz = dir.z / hl;
          for (let s = 0; s < bestD * hl; s += 6) {
            testCols(t.trunksNear(origin.x + ux * s, origin.z + uz * s, 8));
          }
        }
      }
    }

    if (!bestKind) return null;
    return {
      distance: bestD,
      point: origin.clone().addScaledVector(dir, bestD),
      normal: bestN.clone(),
      kind: bestKind,
    };
  }

  /** Push a capsule out of the terrain and the trunks. Returns whether it stands on walkable ground. */
  private resolveTerrain(pos: THREE.Vector3, radius: number, height: number): boolean {
    const t = this.terrain!;
    const step = t.step ?? 0.55;
    // walls: ground rising more than a step within the capsule's radius pushes it back (cliff faces, gorge walls)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      const qy = pos.y + 1;
      if (t.heightAt(pos.x + dx * radius, pos.z + dz * radius, qy) <= pos.y + step) continue;
      let lo = 0, hi = radius;
      for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (t.heightAt(pos.x + dx * m, pos.z + dz * m, qy) > pos.y + step) hi = m; else lo = m; }
      const push = radius - hi;
      if (push > 1e-3) { pos.x -= dx * push * 0.5; pos.z -= dz * push * 0.5; }
    }
    let ground = false;
    const qy = pos.y + 1, h = t.heightAt(pos.x, pos.z, qy);
    if (pos.y < h) {
      const e = 0.6, nx = t.heightAt(pos.x - e, pos.z, qy) - t.heightAt(pos.x + e, pos.z, qy), nz = t.heightAt(pos.x, pos.z - e, qy) - t.heightAt(pos.x, pos.z + e, qy);
      const ny = 2 * e, nl = Math.hypot(nx, ny, nz), uy = ny / nl;
      if (uy >= 0.5 || h - pos.y > 2.5) { pos.y = h; ground = true; }
      else { const p = (h - pos.y) * uy; pos.x += (nx / nl) * p; pos.y += uy * p; pos.z += (nz / nl) * p; }
    } else if (pos.y - h < 0.04) ground = true;
    if (t.trunksNear) {
      for (const tr of t.trunksNear(pos.x, pos.z, radius + 3)) {
        if (pos.y > tr[4] || pos.y + height < tr[3]) continue;
        const dx = pos.x - tr[0], dz = pos.z - tr[1], d = Math.hypot(dx, dz), min = tr[2] + radius;
        if (d >= min || d < 1e-5) continue;
        pos.x += (dx / d) * (min - d); pos.z += (dz / d) * (min - d);
      }
    }
    return ground;
  }

  private seg = new THREE.Line3();
  private box = new THREE.Box3();
  private triPt = new THREE.Vector3();
  private capPt = new THREE.Vector3();

  resolve(pos: THREE.Vector3, radius: number, height: number): { pos: THREE.Vector3; onGround: boolean } {
    if (!this.bvh) { const g = this.terrain ? this.resolveTerrain(pos, radius, height) : true; this.resolveCols(pos, radius, height); return { pos, onGround: g }; }
    const seg = this.seg;
    seg.start.set(pos.x, pos.y + radius, pos.z);
    seg.end.set(pos.x, pos.y + height - radius, pos.z);
    let pushedUp = 0;

    for (let iter = 0; iter < 3; iter++) {
      this.box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(radius);
      let moved = false;
      this.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(this.box),
        intersectsTriangle: (tri) => {
          const d = tri.closestPointToSegment(seg, this.triPt, this.capPt);
          if (d >= radius || d === 0) return false;
          if (this.cut && this.cutAway(this.triPt.x, this.triPt.y, this.triPt.z)) return false; // floor dug away by a cutting
          const push = radius - d;
          const n = this.capPt.sub(this.triPt).normalize();
          seg.start.addScaledVector(n, push);
          seg.end.addScaledVector(n, push);
          pos.addScaledVector(n, push);
          if (n.y > 0.45) pushedUp = Math.max(pushedUp, n.y);
          moved = true;
          return false;
        },
      });
      if (!moved) break;
    }

    const onTerrain = this.terrain ? this.resolveTerrain(pos, radius, height) : false;
    this.resolveCols(pos, radius, height);
    return { pos, onGround: pushedUp > 0.45 || onTerrain };
  }

  private resolveCols(pos: THREE.Vector3, radius: number, height: number) {
    for (const tr of this.movers) {
      if (pos.y > tr[4] || pos.y + height < tr[3]) continue;
      const dx = pos.x - tr[0], dz = pos.z - tr[1], d = Math.hypot(dx, dz), min = tr[2] + radius;
      if (d >= min) continue;
      const ux = d > 1e-5 ? dx / d : 1, uz = d > 1e-5 ? dz / d : 0;
      pos.x += ux * (min - d); pos.z += uz * (min - d);
    }
    if (!this.cols.size) return;
    for (const tr of this.colsNear(pos.x, pos.z, radius + 3, this.near)) {
      if (pos.y > tr[4] || pos.y + height < tr[3]) continue;
      const dx = pos.x - tr[0], dz = pos.z - tr[1], d = Math.hypot(dx, dz), min = tr[2] + radius;
      if (d >= min || d < 1e-5) continue;
      pos.x += (dx / d) * (min - d); pos.z += (dz / d) * (min - d);
    }
  }
}
