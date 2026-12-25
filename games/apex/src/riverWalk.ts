// The built edge of the Civic Riverfront: a stone river wall, a timber boardwalk along it with a rail over the water, a stone walk behind, lamps, benches and
// palms, unbroken from the marina to downtown and round the quays of the two old freight basins; and the urban beach, where the wall stops and sand runs
// down into the river. The lines are planned with the ground they stand on (tools/plan_seawall.py -> civic_riverfront.json `quays`).
// It is one structure with a level of its own, not slabs laid on the ground: the wall stands past the foot of the slope, so no bank shows in front of it.
import * as THREE from 'three';
import { Kit, mat } from './library/kit';
import { bench, palmTree, promenadeLamp } from './library/civic';
import { propField, ribbon, type Place } from './propField';

type P3 = [number, number, number];
export interface RiverWalkOpts {
  /** each line every ~6 m: [x, z, the way inland x, z]; the first is the river wall, the others basin quays */
  lines: number[][][];
  ground: (x: number, z: number) => number;
  /** a road or a building stands within r */
  blocked: (x: number, z: number, r: number) => boolean;
  /** where the rail opens onto an overlook: [x, z] on the river wall's line */
  overlooks: number[][];
  /** gaps in the rail for the marina's gangways: [x, z] on the rail */
  gates?: number[][];
  /** the beach, by z */
  beach: [number, number];
  stone: THREE.Material; wall: THREE.Material; timber: THREE.Material; sand: THREE.Material;
}
export interface RiverWalk { group: THREE.Group; counts: Record<string, number>; decks: THREE.Mesh[]; solids: { x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }[]; lamps: { x: number; y: number; z: number }[] }

/** metres from the line: the wall's face, the timber's inner edge, the stone walk's inner edge */
export const WALL = -6.4, TIMBER = 2.2, WALK = 15;

/** 11 m of timber out from the wall on piles, railed on its three river sides, benches either side (front +z = the river) */
function overlook(): THREE.Group {
  const k = new Kit('river-overlook'), wd = mat(0x9b7652, 0.85), rl = mat(0x2a2d30, 0.5, 0.6), pl = mat(0x4b3d30, 0.9);
  k.slab(0, -0.3, 0, 16, 0.3, 11, wd); for (const x of [-7, 0, 7]) for (const z of [-3, 1.5, 5]) k.cyl(x, -9, z, 0.24, 8.8, pl, 8);
  for (const y of [0.45, 0.8, 1.12]) { k.slab(0, y, 5.4, 16, 0.05, 0.05, rl); for (const s of [-7.95, 7.95]) k.slab(s, y, 0, 0.05, 0.05, 11, rl); }
  for (let x = -8; x <= 8; x += 2) k.slab(x, 0, 5.4, 0.07, 1.15, 0.07, rl);
  for (const s of [-7.95, 7.95]) for (let z = -5.4; z < 5; z += 2) k.slab(s, 0, z, 0.07, 1.15, 0.07, rl);
  for (const s of [-1, 1]) { const b = bench(); b.position.set(s * 6.4, 0, 0.5); b.rotation.y = -s * Math.PI / 2; k.g.add(b); }
  return k.g;
}
/** 2 m of rail: a post, three bars, a timber handrail (along local x) */
function railPiece(): THREE.Group { const k = new Kit('riverwalk-rail'), ir = mat(0x2a2d30, 0.5, 0.6); k.slab(-1, 0, 0, 0.09, 1.1, 0.09, ir); for (const y of [0.25, 0.5, 0.75]) k.slab(0, y, 0, 2.02, 0.035, 0.035, ir); k.slab(0, 1.08, 0, 2.04, 0.07, 0.16, mat(0x8a6844, 0.8)); return k.g; }

export function buildRiverWalk(o: RiverWalkOpts): RiverWalk {
  const group = new THREE.Group(); group.name = 'riverwalk';
  const counts: Record<string, number> = {}, decks: THREE.Mesh[] = [], solids: RiverWalk['solids'] = [], lamps: RiverWalk['lamps'] = [], sets: Record<string, Place[]> = {};
  const n = (k: string, c = 1): void => { counts[k] = Math.round((counts[k] ?? 0) + c); }, put = (k: string, p: Place): void => { (sets[k] ??= []).push(p); n(k); };
  const add = (st: P3[][], m: THREE.Material, tile: number, name: string, drive: boolean): void => {
    for (let i = 0; i + 1 < st.length; i += 60) { const r = ribbon(st.slice(i, i + 61), m, tile); if (r) {
      const p = r.geometry.getAttribute('position'), uv = r.geometry.getAttribute('uv');
      if (m === o.wall) for (let k = 0; k < p.count; k++) uv.setX(k, p.getY(k) / tile);                                       // a wall's courses run by height, not by the metres across it
      if (m === o.sand) { const c: number[] = []; for (let k = 0; k < p.count; k++) { const w = Math.max(0.5, Math.min(1, 0.5 + (p.getY(k) - 0.15) * 0.42)); c.push(w, w * 0.985, w * 0.95); } r.geometry.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); }      // wet and dark at the water's edge
      r.name = name; group.add(r); if (drive) decks.push(r); } }        // ~360 m at a time, so what is out of view is not drawn
  };
  o.lines.forEach((line, li) => {
    const river = li === 0, at = (i: number, d: number): [number, number] => [line[i][0] + line[i][2] * d, line[i][1] + line[i][3] * d];
    // a wall stands where there is water in front of it, ground behind it, and no road across it
    const beach = (i: number): boolean => river && line[i][1] > o.beach[0] && line[i][1] < o.beach[1];
    const land = line.map((_, i) => o.ground(...at(i, 8)) > 1.6 && o.ground(...at(i, WALK)) > 1.6 && ![WALL, 0, 7, WALK].some((d) => o.blocked(...at(i, d), 1.5)));
    const ok = line.map((_, i) => land[i] && !beach(i) && o.ground(...at(i, WALL - 2)) < 1);
    for (let a = 0; a < line.length; a++) {
      if (!ok[a]) continue;
      let b = a; while (b + 1 < line.length && ok[b + 1]) b++;
      if (b - a >= 3) section(a, b);
      a = b;
    }
    // downtown's end of the bank, where the river lies further out: the same lamps, palms and benches on the paving there
    if (river) for (let i = 0; i < line.length; i++) if (land[i] && !ok[i] && !beach(i) && line[i][1] > 0) {
      const g = (d: number): number => o.ground(...at(i, d)), [lx, lz] = at(i, 3), [px, pz] = at(i, WALK), [bx, bz] = at(i, 6), f = Math.atan2(-line[i][2], -line[i][3]);
      if (i % 5 === 0) put('lamp', [lx, g(3), lz, f]); if (i % 4 === 2) put('palm', [px, g(WALK), pz, i]); if (i % 8 === 4) put('bench', [bx, g(6), bz, f]);
    }

    function section(a: number, b: number): void {
      // its level: over the highest ground under it, eased along its length
      const top = (i: number): number => Math.max(2.7, ...[3, 6, 9, 12].map((d) => o.ground(...at(i, d)) + 0.1)), raw: number[] = []; for (let i = a; i <= b; i++) raw.push(top(i));
      const hi = raw.map((_, i) => Math.max(...raw.slice(Math.max(0, i - 3), i + 4))), Y = hi.map((_, i) => { const w = hi.slice(Math.max(0, i - 3), i + 4); return w.reduce((s, v) => s + v, 0) / w.length - (river ? 0 : 0.02); });
      const boards: P3[][] = [], coping: P3[][] = [], paving: P3[][] = [], face: P3[][] = [], p = (i: number, d: number, y: number): P3 => { const [x, z] = at(i, d); return [x, y, z]; };
      const open = (i: number): boolean => river && o.overlooks.some((q) => Math.hypot(q[0] - line[i][0], q[1] - line[i][1]) < 8.5);
      for (let i = a; i <= b; i++) {
        const y = Y[i - a], in_ = Math.min(y, o.ground(...at(i, WALK)) + 0.1);
        face.push([p(i, WALL, -5), p(i, WALL, y + 0.16)]); coping.push([p(i, WALL, y + 0.16), p(i, WALL + 0.7, y + 0.16), p(i, WALL + 0.72, y)]);
        boards.push([p(i, WALL + 0.7, y), p(i, -2, y), p(i, TIMBER, y)]);
        paving.push([TIMBER, 4.8, 7.4, 10, 12.5, WALK].map((d) => p(i, d, Math.max(y + (in_ - y) * ((d - TIMBER) / (WALK - TIMBER)) ** 2, d > TIMBER ? o.ground(...at(i, d)) + 0.08 : y))));
        paving[paving.length - 1].push(p(i, WALK + 0.5, o.ground(...at(i, WALK + 0.5)) - 0.3));
        const f = Math.atan2(-line[i][2], -line[i][3]), k = i - a, op = open(i);
        if (k % 5 === 2 && !op) { const [x, z] = at(i, WALL + 1.3); put('lamp', [x, y, z, f]); lamps.push({ x, y: y + 4.6, z }); }
        if (k % 8 === 5 && !op) { const [x, z] = at(i, -3.4); put('bench', [x, y, z, f]); }
        if (k % 4 === 0 && river) { const [x, z] = at(i, 12.4); put('palm', [x, paving[paving.length - 1][4][1] - 0.05, z, i * 1.7, 0.92 + (i % 5) * 0.05]); }
        if (i < b) {
          const q0 = p(i, WALL + 0.35, y + 0.16), q1 = p(i + 1, WALL + 0.35, Y[i + 1 - a] + 0.16), L = Math.hypot(q1[0] - q0[0], q1[2] - q0[2]), rot = Math.atan2(-(q1[2] - q0[2]), q1[0] - q0[0]);
          if (op && open(i + 1)) continue;
          const m = Math.max(1, Math.round(L / 2)); for (let j = 0; j < m; j++) { const t = (j + 0.5) / m, rx = q0[0] + (q1[0] - q0[0]) * t, rz = q0[2] + (q1[2] - q0[2]) * t; if (o.gates?.some((g) => Math.hypot(g[0] - rx, g[1] - rz) < 1.9)) continue; (sets.rail ??= []).push([rx, q0[1] + (q1[1] - q0[1]) * t, rz, rot, 1]); }
          solids.push({ x: (q0[0] + q1[0]) / 2, z: (q0[2] + q1[2]) / 2, hw: L / 2 + 0.1, hd: 0.25, rot, y0: y - 1, y1: y + 1.4 });
        }
      }
      // the wall turns inland at each end of a run
      for (const i of [a, b]) { const y = Y[i - a], st: P3[][] = []; for (let d = WALL; d <= 8; d += 2.4) st.push([p(i, d, -5), p(i, d, y + (d > 2 ? 0 : 0.0))]); add(st, o.wall, 3, 'riverwalk-wall', false); }
      add(face, o.wall, 3, 'riverwalk-wall', false); add(coping, o.stone, 3, 'riverwalk-coping', false); add(boards, o.timber, 3.4, 'riverwalk-boardwalk', true); add(paving, o.stone, 6, 'riverwalk-paving', true);
      n('walk m', (b - a) * 6);
      if (river) for (const q of o.overlooks) {
        let i = a; for (let k = a; k <= b; k++) if (Math.hypot(q[0] - line[k][0], q[1] - line[k][1]) < Math.hypot(q[0] - line[i][0], q[1] - line[i][1])) i = k;
        if (Math.hypot(q[0] - line[i][0], q[1] - line[i][1]) > 8) continue;
        const [x, z] = at(i, WALL - 5.1), rot = Math.atan2(-line[i][2], -line[i][3]), y = Y[i - a] + 0.17; put('overlook', [x, y, z, rot]);
        const c = Math.cos(rot), s = Math.sin(rot), st = [-8, 0, 8].map((u): P3[] => [-5.5, 5.5].map((v): P3 => [x + u * c + v * s, y + 0.005, z - u * s + v * c])), dk = ribbon(st, o.timber, 3.4); if (dk) { dk.name = 'riverwalk-overlook-deck'; group.add(dk); decks.push(dk); }
        for (const [u, v, hw, hd] of [[0, 5.4, 8, 0.2], [-7.95, 0, 0.2, 5.5], [7.95, 0, 0.2, 5.5]]) solids.push({ x: x + u * c + v * s, z: z - u * s + v * c, hw, hd, rot, y0: y - 1, y1: y + 1.3 });
      }
    }
    // the beach: sand from the lawn down under the water
    if (river) { const st: P3[][] = []; for (let i = 0; i < line.length; i++) if (beach(i)) st.push(Array.from({ length: 12 }, (_, j) => { const d = -16 + j * 5; return p3(i, d); })); add(st, o.sand, 5, 'urban-beach', false); if (st.length) n('beach m', st.length * 6); }
    function p3(i: number, d: number): P3 { const [x, z] = at(i, d); return [x, o.ground(x, z) + 0.12, z]; }
  });
  const pieces: Record<string, () => THREE.Object3D> = { lamp: promenadeLamp, bench, palm: () => palmTree(5, 9.5), rail: railPiece, overlook };
  for (const [k, list] of Object.entries(sets)) group.add(propField('riverwalk-' + k, pieces[k](), list));
  return { group, counts, decks, solids, lamps };
}
