// What a replay camera cannot see through: tree trunks and crowns, and tall grass near the lens. The director's sight-line test
// (replayDirector.ts isSegmentClear3D) already rejects terrain, buildings and barriers; on the forest circuits the picked cameras still
// framed the car through trunks, canopies and verge grass. Trees are kept as points (the same lists the tree fields draw) with the
// size the fields give them, in a coarse grid; a sight line is tested against a trunk cylinder and a crown ellipsoid per tree.
export interface TreePt { x: number; z: number; h: number; conifer: boolean }

/** a tree field's point layout: [x, z, conifer?, k, s] (ezforest.ts / trees.ts); height as the fields draw it */
export function treeHeight(conifer: boolean, k: number, s: number): number {
  return (conifer ? 14 + k * 8 : 10 + k * 6) * s;
}

/** closest approach between segment a->b and point c in 3D, after scaling y by `ys`; returns the squared distance and the segment parameter */
function closest(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, ys: number): [number, number] {
  const dx = bx - ax, dy = (by - ay) * ys, dz = bz - az;
  const px = cx - ax, py = (cy - ay) * ys, pz = cz - az;
  const L = dx * dx + dy * dy + dz * dz;
  const u = L > 1e-9 ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / L)) : 0;
  const ex = px - dx * u, ey = py - dy * u, ez = pz - dz * u;
  return [ex * ex + ey * ey + ez * ez, u];
}

export class TreeOcclusion {
  private grid = new Map<number, TreePt[]>();
  private readonly cell = 32;
  count = 0;

  add(pts: readonly (readonly number[])[]): void {
    for (const p of pts) {
      const t: TreePt = { x: p[0], z: p[1], conifer: !!p[2], h: treeHeight(!!p[2], p[3] ?? 0.5, p[4] ?? 1) };
      if (!Number.isFinite(t.x) || !Number.isFinite(t.z) || !(t.h > 0)) continue;
      const k = Math.floor(t.x / this.cell) * 65536 + Math.floor(t.z / this.cell);
      let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); }
      a.push(t);
      this.count++;
    }
  }

  /** the trees within `r` metres */
  near(x: number, z: number, r: number): TreePt[] {
    const out: TreePt[] = [], c = this.cell;
    for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++) for (let gz = Math.floor((z - r) / c); gz <= Math.floor((z + r) / c); gz++) for (const t of this.grid.get(gx * 65536 + gz) ?? []) if (Math.hypot(t.x - x, t.z - z) <= r) out.push(t);
    return out;
  }

  clear(): void { this.grid.clear(); this.count = 0; }

  /**
   * true when a tree stands in the sight line a (camera) -> b (car). `groundY` gives the tree's foot. The last `keepEnd` of the line
   * (by length fraction) is not tested, so a tree just beyond the car does not veto it.
   */
  blocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number, groundY: (x: number, z: number) => number, keepEnd = 0.03): boolean {
    if (!this.count) return false;
    const reach = 16;                                                            // the widest crown radius a cell lookup must catch
    const x0 = Math.floor((Math.min(ax, bx) - reach) / this.cell), x1 = Math.floor((Math.max(ax, bx) + reach) / this.cell);
    const z0 = Math.floor((Math.min(az, bz) - reach) / this.cell), z1 = Math.floor((Math.max(az, bz) + reach) / this.cell);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) return false;                     // a very long line (aerial): leave it to the terrain test
    const sx = bx - ax, sz = bz - az, len2 = sx * sx + sz * sz;
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const a = this.grid.get(gx * 65536 + gz);
        if (!a) continue;
        for (const t of a) {
          // quick 2D reject: farther from the line than any crown
          const u2 = len2 > 1e-9 ? Math.max(0, Math.min(1, ((t.x - ax) * sx + (t.z - az) * sz) / len2)) : 0;
          const qx = ax + sx * u2 - t.x, qz = az + sz * u2 - t.z;
          const crownR = t.h * (t.conifer ? 0.2 : 0.27);
          if (qx * qx + qz * qz > (crownR + 0.6) * (crownR + 0.6)) continue;
          const g = groundY(t.x, t.z);
          // trunk: a vertical cylinder from the foot to the crown base
          const trunkR = Math.max(0.22, t.h * 0.03) + 0.12, trunkTop = g + t.h * (t.conifer ? 0.22 : 0.38);
          if (u2 < 1 - keepEnd && qx * qx + qz * qz < trunkR * trunkR) {
            const y = ay + (by - ay) * u2;
            if (y > g - 0.2 && y < trunkTop) return true;
          }
          // crown: an ellipsoid (radius crownR across, half the crown height up), tested at 80% of its size so a sight line through the thin edge passes
          const cy = g + t.h * (t.conifer ? 0.55 : 0.64), rv = t.h * (t.conifer ? 0.42 : 0.32);
          const [d2, u] = closest(ax, ay, az, bx, by, bz, t.x, cy, t.z, crownR / rv);
          if (u < 1 - keepEnd && d2 < (crownR * 0.8) * (crownR * 0.8)) return true;
        }
      }
    }
    return false;
  }
}

/**
 * tall grass at the lens: a sight line that runs low (under `grassH` above the ground) over grass for more than a short stretch near the
 * camera looks through blades. `grassy(x, z)` says whether grass grows there (off the road). Tested over the first `nearM` metres.
 */
export function grassBlocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number, groundY: (x: number, z: number) => number, grassy: (x: number, z: number) => boolean, grassH = 0.85, nearM = 9): boolean {
  const dist = Math.hypot(bx - ax, by - ay, bz - az);
  if (dist < 1) return false;
  const span = Math.min(nearM, dist * 0.6), steps = Math.max(3, Math.ceil(span / 0.75));
  let low = 0;
  for (let i = 0; i <= steps; i++) {
    const u = (span * i) / steps / dist;
    const x = ax + (bx - ax) * u, y = ay + (by - ay) * u, z = az + (bz - az) * u;
    if (y - groundY(x, z) < grassH && grassy(x, z)) { if (++low >= 2) return true; } else low = 0;
  }
  return false;
}
