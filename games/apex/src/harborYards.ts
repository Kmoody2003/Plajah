// The harbor's working yards behind the street-front plants (planned in tools/plan_harbor_yards.py): an inland container yard, blocks under gantry cranes with
// truck lanes between, and a bulk yard by the water, road salt and aggregate in bays beside a small tank farm and its pipe rack. Each has a concrete
// apron, a fence, light masts, a gatehouse and one gate road to a public street; the lane from the gate runs clear through the yard.
import * as THREE from 'three';
import { Kit, mat } from './library/kit';
import { containerBlock, pipeRack, storageTank } from './library/industrial';
import { floodMast, reachStacker, rtgCrane, yardTractor } from './library/port';
import { propField, ribbon, type Place } from './propField';

export interface Yard { kind: 'containers' | 'quay'; x: number; z: number; w: number; d: number; rot: number; gate: [number, number] }
export interface YardBuild { group: THREE.Group; decks: THREE.Mesh[]; solids: { x: number; z: number; hw: number; hd: number; rot: number }[]; counts: Record<string, number> }

/** 3 m of chain-link fence with its posts */
function fence(): THREE.Group { const k = new Kit('yard-fence'), st = mat(0x8b9298, 0.5, 0.6); k.slab(-1.5, 0, 0, 0.09, 2.5, 0.09, st); for (const y of [0.1, 1.2, 2.35]) k.slab(0, y, 0, 3, 0.05, 0.05, st); for (let x = -1.2; x < 1.5; x += 0.3) k.slab(x, 0.1, 0, 0.018, 2.3, 0.018, st); return k.g; }
function gatehouse(): THREE.Group { const k = new Kit('yard-gatehouse'); k.slab(0, 0, 0, 6, 0.25, 4, mat(0xa3a099, 0.9)); k.slab(0, 0.25, 0, 5, 2.7, 3, mat(0xd8d4c8, 0.8)); k.slab(0, 1.2, 1.52, 4.2, 1.1, 0.06, mat(0x2b3f4a, 0.1, 0.4)); k.slab(0, 2.95, 0, 6, 0.25, 4.2, mat(0x2f6f77, 0.7)); return k.g; }
/** a stockpile in a three-sided bay of concrete blocks, 26 x 20 m, open to +z */
function bay(colour: number): THREE.Group {
  const k = new Kit('yard-bay-' + colour), c = mat(0x9b978d, 0.95); k.slab(0, 0, -10, 27, 3.2, 1, c); for (const s of [-1, 1]) k.slab(s * 13, 0, 0, 1, 3.2, 20, c);
  const g = new THREE.ConeGeometry(1, 1, 22, 5), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), w = 1 + 0.07 * Math.sin(a * 5 + p.getY(i) * 7); p.setXYZ(i, p.getX(i) * w, p.getY(i), p.getZ(i) * w); } g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat(colour, 1)); m.scale.set(11.8, 6.4, 9); m.position.set(0, 3.2, -0.6); m.castShadow = m.receiveShadow = true; k.g.add(m); return k.g;
}

export function buildHarborYards(yards: Yard[], o: { ground: (x: number, z: number) => number; apron: THREE.Material }): YardBuild {
  const group = new THREE.Group(); group.name = 'harbor-yards'; const decks: THREE.Mesh[] = [], solids: YardBuild['solids'] = [], counts: Record<string, number> = {}, fences: Place[] = [];
  yards.forEach((q, qi) => {
    const c = Math.cos(q.rot), s = Math.sin(q.rot), L = (u: number, v: number): [number, number] => [q.x + u * c + v * s, q.z - u * s + v * c], [gu, gv] = q.gate, side = Math.abs(Math.abs(gv) - q.d / 2) < 1;      // a gate on a long (v) side or an end
    const put = (g: THREE.Object3D, u: number, v: number, turn: number, k: string, hw = 0, hd = 0): void => { const [x, z] = L(u, v); g.position.set(x, o.ground(x, z) + 0.1, z); g.rotation.y = q.rot + turn; group.add(g); counts[k] = (counts[k] ?? 0) + 1; if (hw) solids.push({ x, z, hw, hd, rot: q.rot + turn }); };
    const lane = (u: number, v: number, hw: number, hd: number): boolean => (side ? Math.abs(u - gu) < hw + 8 : Math.abs(v - gv) < hd + 8), inside = (u: number, v: number, hw: number, hd: number): boolean => Math.abs(u) + hw < q.w / 2 - 3 && Math.abs(v) + hd < q.d / 2 - 3;
    const st: [number, number, number][][] = [], nu = Math.ceil(q.w / 5), nv = Math.ceil(q.d / 5);
    for (let i = 0; i <= nu; i++) st.push(Array.from({ length: nv + 1 }, (_, j) => { const [x, z] = L(-q.w / 2 + q.w * i / nu, -q.d / 2 + q.d * j / nv); return [x, o.ground(x, z) + 0.09, z]; }));
    const ap = ribbon(st, o.apron, 7); if (ap) { ap.name = 'harbor-yard-apron'; ap.userData.keep = true; group.add(ap); decks.push(ap); }
    // the fence, open at the gate
    for (const [len, at, turn] of [[q.w, (t: number): [number, number] => [t, -q.d / 2], 0], [q.w, (t: number): [number, number] => [t, q.d / 2], 0], [q.d, (t: number): [number, number] => [-q.w / 2, t], Math.PI / 2], [q.d, (t: number): [number, number] => [q.w / 2, t], Math.PI / 2]] as [number, (t: number) => [number, number], number][]) {
      let a = -len / 2; const run = (b: number): void => { if (b - a > 2) { const [u, v] = at((a + b) / 2), [x, z] = L(u, v); solids.push({ x, z, hw: (b - a) / 2, hd: 0.2, rot: q.rot + turn }); } };
      for (let t = -len / 2 + 1.5; t < len / 2; t += 3) { const [u, v] = at(t); if (Math.hypot(u - gu, v - gv) < 7) { run(t - 1.5); a = t + 1.5; continue; } const [x, z] = L(u, v); fences.push([x, o.ground(x, z), z, q.rot + turn, 1]); }
      run(len / 2);
    }
    const gx = side ? gu + 9.5 : gu - Math.sign(gu) * 7, gz = side ? gv - Math.sign(gv) * 7 : gv + 9.5; put(gatehouse(), gx, gz, side ? Math.PI / 2 : 0, 'gatehouse', 3, 2);
    for (const e of [-1, 1]) for (const f of [-1, 1]) put(floodMast(28), e * (q.w / 2 - 5), f * (q.d / 2 - 5), 0, 'mast', 0.6, 0.6);
    if (q.kind === 'containers') {
      // blocks of 4 x 6 (50 x 16 m) in rows, a truck lane 11 m wide between rows, a gantry over every other block
      let k = 0; for (let v = -q.d / 2 + 17; v < q.d / 2 - 14; v += 27) for (let u = -q.w / 2 + 32; u < q.w / 2 - 26; u += 62) {
        const uu = side && lane(u, v, 25.5, 8.5) ? u + (u >= gu ? 1 : -1) * Math.max(0, 33.5 - Math.abs(u - gu)) : u; if (!inside(uu, v, 25.5, 8.5) || lane(uu, v, 25.5, 8.5)) continue;
        put(containerBlock(1100 + qi * 50 + k, 4, 6, 4), uu, v, 0, 'container block', 25.5, 8.3); if (k % 3 === 0) put(rtgCrane(k, 23.5), uu + 6, v, Math.PI / 2, 'gantry'); k++;
      }
      put(yardTractor(3), side ? gu + 3 : 0, side ? 0 : gv + 3, side ? 0 : Math.PI / 2, 'tractor', 0, 0); put(yardTractor(8, false), side ? gu - 3 : 30, side ? -gv * 0.5 : gv - 3, side ? Math.PI : -Math.PI / 2, 'tractor'); put(reachStacker(2), side ? gu - 5 : -20, side ? 20 : gv + 5, 0.6, 'stacker');
    } else {
      // stockpiles along the river side, their open ends to the lane; tanks and the pipe rack along the other
      const tones = [0xe8e6e0, 0xb7a78a, 0x6f6a63, 0xe8e6e0, 0xa0826a, 0x8c8a86, 0xe8e6e0]; let k = 0;
      for (let u = -q.w / 2 + 20; u < q.w / 2 - 16; u += 31) if (!lane(u, -q.d / 2 + 16, 14, 11) && inside(u, -q.d / 2 + 16, 13.5, 10.5)) put(bay(tones[k++ % tones.length]), u, -q.d / 2 + 16, 0, 'stockpile', 13.5, 10.5);
      const tv = q.d / 2 - 28; k = 0; for (let u = -q.w / 2 + 28; u < q.w / 2 - 22; u += 42) if (!lane(u, tv, 19, 19)) put(storageTank(20 + k, 12.5, 13 + (k % 2) * 3, k++ % 2 === 0), u, tv, 0, 'tank', 18.5, 18.5);
      for (const e of [-1, 1]) { const a = e < 0 ? -q.w / 2 + 10 : gu + 14, b = e < 0 ? gu - 14 : q.w / 2 - 10; if (side && b - a > 30) put(pipeRack(Math.floor((b - a) / 8) * 8), (a + b) / 2, tv - 24, 0, 'pipe rack', (b - a) / 2, 2.4); }
      // laydown for heavy lifts in the middle: containers of parts and the machines that move them
      for (const [u, n] of [[-q.w / 4, 1], [q.w / 4, 2]]) if (!lane(u, -20, 13, 6)) put(containerBlock(1300 + n, 2, 4, 2), u, -20, 0, 'laydown', 12.8, 5.4);
      put(reachStacker(5), -q.w / 4 + 24, -24, -1.2, 'stacker'); put(yardTractor(11), side ? gu + 4 : 0, 10, 0, 'tractor');
    }
  });
  group.add(propField('harbor-yard-fence', fence(), fences, { shadow: false })); counts.fence = fences.length;
  return { group, decks, solids, counts };
}
