import type { CadMesh } from './model';

/** Broad phase only. Touching faces and parts of the same element are excluded. */
export function findOverlaps(meshes: CadMesh[], limit = 50) {
  const boxes = meshes.map(mesh => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const index of mesh.indices) {
      for (let axis = 0; axis < 3; axis++) {
        const v = mesh.positions[index * 3 + axis];
        if (v < min[axis]) min[axis] = v;
        if (v > max[axis]) max[axis] = v;
      }
    }
    return { mesh, min, max };
  }).filter(b => b.min.every((n, i) => Number.isFinite(n) && Number.isFinite(b.max[i]) && n < b.max[i]))
    .sort((a, b) => a.min[0] - b.min[0]);
  const pairs: { a: CadMesh; b: CadMesh; depth: number[] }[] = [];
  const seen = new Set<string>();
  let comparisons = 0;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].min[0] < a.max[0]; j++) {
      if (++comparisons > 500000) return { pairs, truncated: true };
      const b = boxes[j];
      const left = a.mesh.elementId || a.mesh.id, right = b.mesh.elementId || b.mesh.id;
      if (left === right) continue;
      const depth = a.min.map((n, k) => Math.min(a.max[k], b.max[k]) - Math.max(n, b.min[k]));
      if (depth.some(n => n <= 0)) continue;
      const key = JSON.stringify([left, right].sort());
      if (seen.has(key)) continue;
      if (pairs.length >= limit) return { pairs, truncated: true };
      seen.add(key);
      pairs.push({ a: a.mesh, b: b.mesh, depth });
    }
  }
  return { pairs, truncated: false };
}
