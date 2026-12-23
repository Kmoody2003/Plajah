// Nothing floats: every part of the castle (and of each kit building) touches a part that touches ... the ground, and
// the turrets stand inside the rim. npx tsx scripts/eraclash3d/checkCastle.ts
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { bailey, CASTLE_HILL, keep, KEEP_FACE, RIM_DROP, rimDistance } from '../../games/era-clash-3d/src/castle';
import { ishigaki, irimoya, kirizuma, koraimon, moved, at, pent, rect, skirtRoof, wallCap, walls, yagura, yaguramon, type Sink } from '../../games/era-clash-3d/src/sengokuKit';

import { bridge, kura, toro, torii } from '../../games/era-clash-3d/src/outworksKit';

/** Parts whose boxes come within `gap` of each other are joined; every joined set must reach down to `ground`. */
function floating(build: (S: Sink) => void, ground: number, gap = 0.04) {
  const boxes: { b: T.Box3; s: string }[] = [];
  build((g, s) => { g.computeBoundingBox(); const b = g.boundingBox!.clone(); assert.ok(Number.isFinite(b.min.x + b.max.x + b.min.y + b.max.y), `${s}: broken geometry`); boxes.push({ b: b.expandByScalar(gap / 2), s }); });
  const n = boxes.length, seen = new Uint8Array(n), stack: number[] = [], cell = new Map<string, number[]>(), C = 4;
  const cells = (b: T.Box3) => { const r: string[] = []; for (let x = Math.floor(b.min.x / C); x <= Math.floor(b.max.x / C); x++) for (let z = Math.floor(b.min.z / C); z <= Math.floor(b.max.z / C); z++) r.push(`${x},${z}`); return r; };
  boxes.forEach(({ b }, i) => { for (const k of cells(b)) (cell.get(k) ?? cell.set(k, []).get(k)!).push(i); if (b.min.y <= ground + 0.15) { seen[i] = 1; stack.push(i); } });
  while (stack.length) { const { b } = boxes[stack.pop()!]; for (const k of cells(b)) for (const j of cell.get(k)!) if (!seen[j] && b.intersectsBox(boxes[j].b)) { seen[j] = 1; stack.push(j); } }
  return { n, loose: boxes.filter((_, i) => !seen[i]).map(({ b, s }) => `${s} at ${b.getCenter(new T.Vector3()).toArray().map((v) => v.toFixed(1))}`) };
}
const on = (name: string, build: (S: Sink) => void, ground = 0) => { const r = floating(build, ground); console.log(name, r.n, 'parts,', r.loose.length, 'loose'); assert.equal(r.loose.length, 0, `${name}: ${r.loose.slice(0, 6).join(' | ')}`); };
on('keep', keep); on('bailey', bailey, 0);
on('town gate', (S) => yaguramon(S, 6.4, { H: 5.95, sw: 5.1, sd: 6.2, foot: 1.4 }));
on('small gate', (S) => koraimon(S, 3.4));
on('turret', (S) => { ishigaki(S, rect(7.3, 7.3), 3.8, -1.2, 1.1); yagura(moved(S, at(0, 3.8, 0)), 7.3, 7.3, 2); });
const body: Parameters<typeof walls> = [() => {}, 6, 5, 0, 3];
on('house, boards', (S) => { walls(S, ...(body.slice(1) as [number, number, number, number])); kirizuma(S, 6, 5, 3, 0.9, 1.5, { stones: 3 }); pent(S, 6.5, 2.5, 2.86, 1.4, { stones: 3, brackets: 3 }); });
on('house, thatch', (S) => { walls(S, ...(body.slice(1) as [number, number, number, number])); kirizuma(S, 6, 5, 3, 0.9, 1.9, { thatch: 0.42, rolls: false }); });
on('hall', (S) => { walls(S, 13, 10, 0, 5); irimoya(S, 13, 10, 5, 2.3, 4.5, { soffit: 'timber', inset: 1.4 }); });
on('pagoda storey', (S) => { walls(S, 5, 5, 0, 2.6); skirtRoof(S, 5, 5, 2.6, 1.6, 0.4); });
on('wall cap', (S) => { S(new T.BoxGeometry(3, 2, 0.6).translate(0, 1, 0), 'plaster'); wallCap(S, 3, 0.6, 2); });

// the smaller structures (outworksKit.ts): each bridge in the game at its own span, the storehouses, the lantern, the gate
for (const [n, w, L, rise, pier, bed, big] of [['great bridge', 7.2, 10.6, 0.5, 1.62, -1.6, true], ['street bridge', 4.2, 10.6, 0.5, 1.62, -1.6, false], ['channel bridge', 3.6, 9.6, 0.75, 1.98, -1.9, false], ['river bridge', 4.6, 24, 1.4, 4.8, -3, false]] as const) {
  const y = (u: number) => rise * Math.cos(Math.PI * u / L);
  on(n, (S) => bridge(S, w, L, y, { piers: [-pier, pier], bed, foot: bed + 0.3, finials: big }), bed + 0.3);
  let worst = 0; bridge((g, s) => { if (s !== 'wood') return; g.computeBoundingBox(); const b = g.boundingBox!, u = (b.min.z + b.max.z) / 2; worst = Math.max(worst, Math.abs((b.max.y - y(u)))); }, w, L, y, { piers: [], bed, foot: bed });
  assert.ok(worst < 0.06, `${n}: the planks are ${worst.toFixed(3)} m off the deck you walk on`);
}
on('dock storehouse', (S) => kura(S, 9, 7, 5.2, { porch: true })); on('town storehouse', (S) => kura(S, 5, 4, 3.7));
on('stone lantern', (S) => toro(S)); on('shrine gate', (S) => torii(S));

// what stands above the yard stands over the hill, not over the drop
let over = 0;
const M = new T.Matrix4().makeRotationY(KEEP_FACE).setPosition(CASTLE_HILL.x, 0, CASTLE_HILL.z), v = new T.Vector3();
bailey((g, s) => { if (s !== 'stone' && s !== 'quoin') return; const p = g.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const y = v.y; v.applyMatrix4(M); if (y > 0.4 && rimDistance(v.x, v.z) > 1.2) over++; } });
assert.equal(over, 0, `${over} points of stonework stand out over the drop`);
assert.ok(RIM_DROP > 10);
console.log('castle: nothing floats');
