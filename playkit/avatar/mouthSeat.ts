// playkit/avatar/mouthSeat.ts
// The tongue where a tongue is: in the floor of the mouth, behind the lower teeth, and going down with them.
//
// The kit's tongue lies on top of the lower teeth, and its opening shapes leave it hanging in mid air while the jaw drops away under it. Here it is seated
// once, and every shape that moves the lower teeth moves the tongue as if the same bone carried it: all of it at the tip, less toward the root, which is
// tied to the throat.
import * as THREE from 'three';

/** the separate pieces among `ids` (joined by triangles that lie wholly inside them), highest first */
export function piecesOf(ids: number[], index: ArrayLike<number>, y: (i: number) => number): number[][] {
  const par = new Map<number, number>(ids.map((i) => [i, i])), find = (a: number): number => { let r = a; while (par.get(r) !== r) r = par.get(r)!; par.set(a, r); return r; };
  for (let t = 0; t + 2 < index.length; t += 3) { const a = index[t], b = index[t + 1], c = index[t + 2]; if (par.has(a) && par.has(b) && par.has(c)) { par.set(find(a), find(b)); par.set(find(b), find(c)); } }
  const out = new Map<number, number[]>(); for (const i of ids) { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r)!.push(i); }
  const mean = (m: number[]): number => m.reduce((s, i) => s + y(i), 0) / m.length;
  return [...out.values()].filter((m) => m.length > 8).sort((a, b) => mean(b) - mean(a));
}

/** Seats the tongue `down` and `back` (metres) and ties it to the lower teeth. `regionTeeth`, `regionTongue`: values of the geometry's region attribute. Once per geometry; returns how many shapes were tied. */
export function seatTongue(g: THREE.BufferGeometry, regionTeeth: number, regionTongue: number, down = 0.006, back = 0.012): number {
  const reg = g.getAttribute('_region') ?? g.getAttribute('_REGION'), P = g.getAttribute('position'), index = g.getIndex(); if (!reg || !index || g.userData.tongueSeated) return 0;
  const teeth: number[] = [], tongue: number[] = []; for (let i = 0; i < P.count; i++) { const r = reg.getX(i); if (r === regionTeeth) teeth.push(i); else if (r === regionTongue) tongue.push(i); }
  const arches = piecesOf(teeth, index.array, (i) => P.getY(i)); if (arches.length < 2 || !tongue.length) return 0;
  g.userData.tongueSeated = true;
  const low = arches[arches.length - 1], n = low.length, cy = low.reduce((s, i) => s + P.getY(i), 0) / n, cz = low.reduce((s, i) => s + P.getZ(i), 0) / n;
  let tip = -Infinity, root = Infinity; for (const i of tongue) { tip = Math.max(tip, P.getZ(i)); root = Math.min(root, P.getZ(i)); }
  const carried = tongue.map((i) => { const t = Math.min(1, Math.max(0, (P.getZ(i) - root) / Math.max(1e-6, (tip - root) * 0.55))); return 0.25 + 0.75 * t * t * (3 - 2 * t); });
  for (const i of tongue) P.setXYZ(i, P.getX(i), P.getY(i) - down, P.getZ(i) - back); P.needsUpdate = true;
  let tied = 0; if (!g.morphTargetsRelative) return 0;
  for (const M of g.morphAttributes.position ?? []) {
    // the lower teeth's own movement as a jaw's: a shift and a turn about the axis from ear to ear
    let tx = 0, ty = 0, tz = 0, turn = 0, size = 0, most = 0;
    for (const i of low) { tx += M.getX(i) / n; ty += M.getY(i) / n; tz += M.getZ(i) / n; most = Math.max(most, Math.hypot(M.getX(i), M.getY(i), M.getZ(i))); }
    if (most < 0.0003) continue;
    for (const i of low) { const y = P.getY(i) - cy, z = P.getZ(i) - cz; turn += y * M.getZ(i) - z * M.getY(i); size += y * y + z * z; } turn /= Math.max(1e-9, size);
    tongue.forEach((i, k) => { const w = carried[k], y = P.getY(i) - cy, z = P.getZ(i) - cz; M.setXYZ(i, tx * w, (ty - turn * z) * w, (tz + turn * y) * w); }); M.needsUpdate = true; tied++;
  }
  return tied;
}
