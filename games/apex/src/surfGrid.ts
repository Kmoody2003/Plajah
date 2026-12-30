// Every drivable surface's triangles in a 2D grid of 5 m cells: the height of the road, kerb or deck at a point.
// The grid is kept as surfaces are added: a sync appends only the new meshes. It starts over only if a mesh it holds was removed, reordered,
// moved or given other geometry, so a query always answers as if the grid had just been built from the whole list.
import * as THREE from 'three';

const CELL = 5;
const key = (gx: number, gz: number): number => (gx + 32768) * 65536 + gz + 32768;

interface Held { mesh: THREE.Mesh; matrix: Float64Array; geometry: THREE.BufferGeometry; position: unknown; version: number; index: unknown }

export class SurfGrid {
  private map = new Map<number, number[]>();
  private tris = new Float32Array(9 * 4096);
  private count = 0;                                    // triangles held
  private held: Held[] = [];
  private dirty = true;
  private changes = 0;
  readonly stats = { rebuilds: 0, added: 0 };

  /** the surface list changed: the next query (or sync) takes it in */
  invalidate(): void { this.dirty = true; this.changes++; }
  get ready(): boolean { return !this.dirty; }

  /** bring the grid up to date in one go */
  sync(meshes: readonly THREE.Mesh[]): void { for (const _ of this.steps(meshes)) { /* all at once */ } }

  /** the same, yielding after each mesh; a query between steps finishes the work itself */
  *steps(meshes: readonly THREE.Mesh[]): Generator<void> {
    const at = this.changes;
    if (!this.holdsPrefixOf(meshes)) this.clear();
    while (this.held.length < meshes.length) { this.append(meshes[this.held.length]); yield; }
    if (this.changes === at) this.dirty = false;         // the list changed between steps (a road may have gone): the next query checks it again
  }

  private clear(): void { this.map = new Map(); this.count = 0; this.held = []; this.stats.rebuilds++; }

  private holdsPrefixOf(meshes: readonly THREE.Mesh[]): boolean {
    if (this.held.length > meshes.length) return false;
    return this.held.every((h, i) => {
      const m = meshes[i];
      if (h.mesh !== m || h.geometry !== m.geometry || h.index !== m.geometry.index) return false;
      const p = m.geometry.attributes.position as THREE.BufferAttribute;
      if (h.position !== p || h.version !== p.version) return false;
      m.updateMatrixWorld(true);
      const e = m.matrixWorld.elements;
      for (let k = 0; k < 16; k++) if (e[k] !== h.matrix[k]) return false;
      return true;
    });
  }

  private append(m: THREE.Mesh): void {
    m.updateMatrixWorld(true);
    const pos = m.geometry.attributes.position as THREE.BufferAttribute, idx = m.geometry.index;   // a non-indexed mesh (the verges) is its triangles in order
    this.held.push({ mesh: m, matrix: Float64Array.from(m.matrixWorld.elements), geometry: m.geometry, position: pos, version: pos.version, index: idx });
    this.stats.added++;
    const v = new THREE.Vector3(), P = new Float64Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    const n = idx ? idx.count : pos.count, map = this.map;
    const need = (this.count + Math.floor(n / 3)) * 9;
    if (need > this.tris.length) { const t = new Float32Array(Math.max(need, Math.ceil(this.tris.length * 1.25))); t.set(this.tris.subarray(0, this.count * 9)); this.tris = t; }
    const T = this.tris;
    for (let t = 0; t + 2 < n; t += 3) {
      const a = 3 * (idx ? idx.getX(t) : t), b = 3 * (idx ? idx.getX(t + 1) : t + 1), c = 3 * (idx ? idx.getX(t + 2) : t + 2);
      const id = this.count++, o = id * 9;
      for (let k = 0; k < 3; k++) { T[o + k] = P[a + k]; T[o + 3 + k] = P[b + k]; T[o + 6 + k] = P[c + k]; }
      const x0 = Math.floor(Math.min(P[a], P[b], P[c]) / CELL), x1 = Math.floor(Math.max(P[a], P[b], P[c]) / CELL);
      const z0 = Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / CELL), z1 = Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) { const q = key(gx, gz), l = map.get(q); if (l) l.push(id); else map.set(q, [id]); }
    }
  }

  /** the highest surface at x,z no higher than maxY, or -1e9 */
  top(meshes: readonly THREE.Mesh[], x: number, z: number, maxY = Infinity): number {
    if (!meshes.length) return -1e9;
    if (this.dirty) this.sync(meshes);
    const l = this.map.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return -1e9;
    const T = this.tris;
    let top = -1e9;
    for (const id of l) {
      const o = id * 9;
      const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-9) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const y = l1 * T[o + 1] + l2 * T[o + 4] + l3 * T[o + 7];
      if (y > top && y <= maxY) top = y;
    }
    return top;
  }

  /** Review check: compares this grid with one built from scratch, cell by cell. Returns the first differences. */
  compareWithRebuild(meshes: readonly THREE.Mesh[]): { triangles: number; cells: number; differences: number } {
    this.sync(meshes);
    const g = new SurfGrid(); g.sync(meshes);
    let differences = Math.abs(g.count - this.count) + Math.abs(g.map.size - this.map.size);
    for (let i = 0; i < g.count * 9; i++) if (!Object.is(g.tris[i], this.tris[i])) differences++;
    for (const [k, l] of g.map) { const h = this.map.get(k); if (!h || h.length !== l.length || l.some((id, i) => id !== h[i])) differences++; }
    return { triangles: g.count, cells: g.map.size, differences };
  }
}
