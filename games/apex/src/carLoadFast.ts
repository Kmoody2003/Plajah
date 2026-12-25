/**
 * carLoadFast.ts — the heavy sums of building a textured car, cheap, and the pacing that gives each stage of a rival's build a frame of its own.
 *
 * Measured 2026-12-24 (a drive on the Grand Circuit's streets while the grid's cars came in): rivals whose files were already in memory were built back to
 * back on resolved promises, with no frame between them: one six-second freeze. A third of it was four ray casts per car (Raycaster walks every triangle
 * through Vector3s), a tenth the sort behind a median of bytes.
 */
import * as THREE from 'three';

/** the nearest hit's world z, or null: Raycaster.intersectObjects(meshes, false)[0].point.z for plain (not skinned, not morphed) meshes */
export function firstHitZ(meshes: THREE.Mesh[], origin: THREE.Vector3, dir: THREE.Vector3, far: number): number | null {
  const inv = new THREE.Matrix4(), o = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3();
  let best = Infinity, bestZ: number | null = null;
  for (const m of meshes) {
    const geo = m.geometry, pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, mat = m.material as THREE.Material;
    if (!pos || !mat) continue;
    let P: ArrayLike<number> = pos.array;
    if ((pos as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || pos.normalized || pos.itemSize !== 3) {
      const f = new Float64Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { f[i * 3] = pos.getX(i); f[i * 3 + 1] = pos.getY(i); f[i * 3 + 2] = pos.getZ(i); } P = f;
    }
    inv.copy(m.matrixWorld).invert(); o.copy(origin).applyMatrix4(inv); d.copy(dir).transformDirection(inv);
    const ox = o.x, oy = o.y, oz = o.z, dx = d.x, dy = d.y, dz = d.z, I = geo.index?.array, dr = geo.drawRange;
    const from = Math.max(0, dr.start), to = Math.min(I ? I.length : pos.count, dr.start + dr.count), cull = mat.side === THREE.FrontSide, flip = mat.side === THREE.BackSide;
    for (let t = from; t + 2 < to; t += 3) {
      const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, c = (I ? I[t + 2] : t + 2) * 3;
      const ax = P[a], ay = P[a + 1], az = P[a + 2], e1x = P[b] - ax, e1y = P[b + 1] - ay, e1z = P[b + 2] - az, e2x = P[c] - ax, e2y = P[c + 1] - ay, e2z = P[c + 2] - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      let dn = dx * nx + dy * ny + dz * nz, s: number;
      if (dn > 0) { if (cull) continue; s = 1; } else if (dn < 0) { if (flip) continue; s = -1; dn = -dn; } else continue;
      const qx = ox - ax, qy = oy - ay, qz = oz - az;
      const u = s * (dx * (qy * e2z - qz * e2y) + dy * (qz * e2x - qx * e2z) + dz * (qx * e2y - qy * e2x)); if (u < 0) continue;
      const v = s * (dx * (e1y * qz - e1z * qy) + dy * (e1z * qx - e1x * qz) + dz * (e1x * qy - e1y * qx)); if (v < 0 || u + v > dn) continue;
      const q = -s * (qx * nx + qy * ny + qz * nz); if (q < 0) continue;
      p.set(ox + dx * q / dn, oy + dy * q / dn, oz + dz * q / dn).applyMatrix4(m.matrixWorld);
      const dist = p.distanceTo(origin); if (dist <= far && dist < best) { best = dist; bestZ = p.z; }
    }
  }
  return bestZ;
}

/** the upper median of bytes counted into 256 bins: what sorting them and taking [n >> 1] gives (0 for none) */
export function byteMedian(bins: Uint32Array, n: number): number {
  let left = n >> 1;
  if (n) for (let i = 0; i < 256; i++) { if (left < bins[i]) return i; left -= bins[i]; }
  return 0;
}

const nextFrame = (): Promise<void> => new Promise((done) => {
  let over = false; const end = (): void => { if (!over) { over = true; clearTimeout(late); setTimeout(done, 0); } };
  const late = setTimeout(end, 120);                                            // a hidden tab has no frames: the build still finishes
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(end); else end();
});
let line: Promise<void> = Promise.resolve();
/** Wait for a frame of one's own: every caller, whichever car it builds, is let through one per frame. */
export function ownFrame(): Promise<void> { return (line = line.then(nextFrame)); }
