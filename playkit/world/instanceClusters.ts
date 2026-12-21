/** Static XZ instances. A sparse page contains up to 16 smaller clusters.
 * Queries reject whole bounds before touching individual instance records.
 * The caller owns the reusable result array and applies the exact point test.
 */
type Bucket<T> = { minX: number; maxX: number; minZ: number; maxZ: number; items: T[] };
export class InstanceClusters<T extends { x: number; z: number }> {
  private rows = new Map<number, Map<number, Bucket<T>[]>>();
  constructor(private readonly size = 80) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('invalid page size');
  }

  add(item: T): void {
    const { x, z } = item, s = this.size;
    const i = Math.floor(x / s), j = Math.floor(z / s);
    let row = this.rows.get(i);
    if (!row) this.rows.set(i, row = new Map());
    let page = row.get(j);
    if (!page) row.set(j, page = []);
    const slot = (Math.floor(x / s * 4) - i * 4) * 4 + Math.floor(z / s * 4) - j * 4;
    const b = page[slot] ??= { minX: x, maxX: x, minZ: z, maxZ: z, items: [] };
    b.minX = Math.min(x, b.minX); b.maxX = Math.max(x, b.maxX);
    b.minZ = Math.min(z, b.minZ); b.maxZ = Math.max(z, b.maxZ);
    b.items.push(item);
  }

  query(x: number, z: number, radius: number, out: T[][]): void {
    out.length = 0;
    if (!Number.isFinite(x + z + radius) || radius < 0) return;
    const s = this.size, r2 = radius * radius;
    const endX = Math.floor((x + radius) / s), endZ = Math.floor((z + radius) / s);
    for (let i = Math.floor((x - radius) / s); i <= endX; i++) {
      const row = this.rows.get(i);
      if (!row) continue;
      for (let j = Math.floor((z - radius) / s); j <= endZ; j++) {
        const page = row.get(j);
        if (!page) continue;
        for (const b of page) {
          if (!b) continue;
          const dx = Math.max(0, b.minX - x, x - b.maxX);
          const dz = Math.max(0, b.minZ - z, z - b.maxZ);
          if (dx * dx + dz * dz <= r2) out.push(b.items);
        }
      }
    }
  }
}
