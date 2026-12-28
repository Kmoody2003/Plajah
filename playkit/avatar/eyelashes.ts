// playkit/avatar/eyelashes.ts
// Eyelashes: fine curved hairs along the rims of the lids. Without them an eye is a hole with a ball in it; they are what gives a lid an edge and shades the
// top of the eye. Each hair stands on the very edge of the lid (found from the face's own blink), wears that point's bones and shapes, and turns down with the lid in a blink.
import * as THREE from 'three';
import { bindBrowCardsToBody } from './anatomicalBrows';
import type { BodyMap } from './wardrobe/bodyMap';

const isLining = (u: number, v: number): boolean => u < 0.165 && v > 0.33 && v < 0.49;
const NEAR = [0.07, 0.18, 0.25, 0.25, 0.18, 0.07];
interface Uv { getX(i: number): number; getY(i: number): number }
interface Rim { side: 1 | -1; upper: number[]; lower: number[]; ball: [number, number, number] }

/**
 * The lids' edges, inner corner to outer, as body points. (Neither line the mesh offers is the edge: the skin's open rim and the seam to the lining both lie 3 mm
 * back, inside the lid, and hardly move.) The upper edge is the skin that travels furthest in a blink; the lower is the front corner of the lid that stays.
 */
export function lidRims(map: Pick<BodyMap, 'count' | 'pos' | 'head'>, uv: Uv, blink: (side: 1 | -1, i: number) => number): Rim[] {
  const out: Rim[] = [], BIN = 0.0011;
  for (const e of [map.head.eyeL, map.head.eyeR]) {
    const side = e.x >= 0 ? 1 : -1, up = new Map<number, [number, number]>(), low = new Map<number, [number, number]>();
    for (let i = 0; i < map.count; i++) {
      const x = (map.pos[i * 3] - e.x) * side, y = map.pos[i * 3 + 1] - e.y, z = map.pos[i * 3 + 2] - e.z; if (Math.abs(x) > 0.016 || Math.abs(y) > 0.014 || z < 0.002 || isLining(uv.getX(i), uv.getY(i))) continue;
      const bin = Math.round(x / BIN), down = -blink(side, i), was = up.get(bin), low0 = low.get(bin);
      if (down > 0.0025 && (!was || down > was[1])) up.set(bin, [i, down]);
      if (y < -0.002 && Math.abs(down) < 0.0003 && (!low0 || y + z > low0[1])) low.set(bin, [i, y + z]);
    }
    const line = (m: Map<number, [number, number]>): number[] => [...m.entries()].sort((a, b) => a[0] - b[0]).map((q) => q[1][0]), upper = line(up); if (upper.length < 8) continue;
    const from = Math.min(...up.keys()), to = Math.max(...up.keys()); for (const k of [...low.keys()]) if (k < from || k > to) low.delete(k);
    out.push({ side, upper, lower: line(low), ball: [e.x, e.y, e.z] });
  }
  return out;
}

/** `sex` 0 a woman, 1 a man: his are shorter. Null where the body has no blink to find the lids by (an older export). */
export function buildEyelashes(map: BodyMap, color: string | null, sex = 0.5): THREE.SkinnedMesh | null {
  const body = map.body as THREE.SkinnedMesh, g = body.geometry, uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined, P0 = g.getAttribute('position'); if (!uv) return null;
  const dict0 = body.morphTargetDictionary ?? {}, shape = (n: string) => g.morphAttributes.position?.[dict0[n] ?? -1], L = shape('eyeBlinkLeft'), R = shape('eyeBlinkRight'); if (!L || !R) return null;
  const rims = lidRims(map, uv, (_side, i) => Math.min(L.getY(i), R.getY(i))); if (!rims.length) return null;
  let seed = 41; const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pos: number[] = [], src: number[] = [], tris: number[] = [], off: number[] = [], near: number[][] = [], SEG = 4, long = 0.0084 - 0.0024 * Math.min(1, Math.max(0, sex));
  for (const r of rims) for (const up of [true, false]) {
    const line = up ? r.upper : r.lower, at = (i: number): THREE.Vector3 => new THREE.Vector3(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]), run = [0]; if (line.length < 4) continue;
    // the points are a few tenths of a millimetre off a clean curve: the hairs stand on the curve
    let edge = line.map(at); for (let r = 0; r < 3; r++) edge = edge.map((p, i) => (i && i < edge.length - 1 ? p.clone().multiplyScalar(0.5).addScaledVector(edge[i - 1], 0.25).addScaledVector(edge[i + 1], 0.25) : p));
    for (let i = 1; i < edge.length; i++) run.push(run[i - 1] + edge[i].distanceTo(edge[i - 1]));
    const total = run[run.length - 1], many = up ? 110 : 46;
    for (let k = 0; k < many; k++) {
      const t = up ? 0.05 + 0.94 * (k + rnd()) / many : 0.22 + 0.74 * (k + rnd()) / many, s = t * total; let j = 1; while (j < run.length - 1 && run[j] < s) j++;
      const f = (s - run[j - 1]) / Math.max(1e-6, run[j] - run[j - 1]), root = edge[j - 1].clone().lerp(edge[j], f), anchor = f < 0.5 ? line[j - 1] : line[j], home = at(anchor);
      // out from the ball, fanned toward the corners, sagging a little before it curls away from the eye
      const out = root.clone().sub(new THREE.Vector3(...r.ball)); out.y *= 0.35; out.normalize(); const fan = (t - 0.42) * 0.95 + (rnd() - 0.5) * 0.28;
      const L = (up ? long * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.08))) : long * 0.46) * (0.72 + 0.4 * rnd()), curl = (up ? 0.62 : -0.34) * (0.85 + 0.3 * rnd()), sag = up ? -0.16 : 0.02;
      const wide = (up ? 0.00010 : 0.00007) * (0.85 + 0.3 * rnd()), first = pos.length / 3, about = [-3, -2, -1, 0, 1, 2].map((d) => line[Math.max(0, Math.min(line.length - 1, j + d))]), along = edge[j].clone().sub(edge[j - 1]).normalize();
      for (let q = 0; q <= SEG; q++) {
        const u = q / SEG, p = root.clone().addScaledVector(out, L * u * (1 - 0.18 * u)); p.x += r.side * fan * L * u; p.y += L * (sag * u + curl * u * u);
        const w = wide * (1 - u * 0.92);
        for (const s2 of [-1, 1]) { const v = p.clone().addScaledVector(along, s2 * w).sub(home); pos.push(P0.getX(anchor) + v.x, P0.getY(anchor) + v.y, P0.getZ(anchor) + v.z); off.push(...p.clone().sub(root).toArray()); src.push(anchor); near.push(about); }
        if (q) { const c = first + q * 2; tris.push(c - 2, c - 1, c, c, c - 1, c + 1); }
      }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(tris); geo.computeVertexNormals();
  const dark = new THREE.Color(color || '#1a1210').lerp(new THREE.Color('#0b0706'), 0.8);
  const mesh = bindBrowCardsToBody(body, geo, src, new THREE.MeshStandardMaterial({ color: dark, roughness: 0.62, side: THREE.DoubleSide }), 'lash:hairs', 1);
  // only the shapes that move a lid are kept; where one takes the rim down or up, the hairs turn with it
  const shapes = geo.morphAttributes.position as THREE.BufferAttribute[] | undefined, dict = mesh.morphTargetDictionary, inf = mesh.morphTargetInfluences;
  if (shapes && dict && inf) {
    const keep: THREE.BufferAttribute[] = [], names: Record<string, number> = {}, now: number[] = [];
    for (const [name, i] of Object.entries(dict)) {
      // a hair moves as the stretch of lid about it does: on one point's word alone, neighbours part in a blink
      const a = shapes[i], whole = shape(name); if (whole) for (let v = 0; v < a.count; v++) { let x = 0, y = 0, z = 0; near[v].forEach((p, q) => { const w = NEAR[q]; x += whole.getX(p) * w; y += whole.getY(p) * w; z += whole.getZ(p) * w; }); a.setXYZ(v, x, y, z); }
      let most = 0; for (let v = 0; v < a.array.length; v++) most = Math.max(most, Math.abs(a.array[v])); if (most < 4e-5 && !name.startsWith('body_')) continue;
      if (name.startsWith('eye')) for (let v = 0; v < a.count; v++) { const turn = Math.max(-0.35, Math.min(1.15, -a.getY(v) / 0.0095)), y = off[v * 3 + 1], z = off[v * 3 + 2], c = Math.cos(turn), s = Math.sin(turn); a.setXYZ(v, a.getX(v), a.getY(v) + y * c - z * s - y, a.getZ(v) + y * s + z * c - z); }
      names[name] = keep.length; now.push(inf[i] ?? 0); keep.push(a);
    }
    geo.morphAttributes.position = keep; mesh.morphTargetDictionary = names; mesh.morphTargetInfluences = now;
  }
  mesh.castShadow = false; mesh.receiveShadow = true;
  return mesh;
}
