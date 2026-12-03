/**
 * fitHead.ts — DEVELOPMENT: shape the Plajah head to a look's measured landmarks and write it at every level.
 *
 *     npx tsx scripts/avatar/fitHead.ts <look> [stiffness=1]
 *
 * Needs heads/<look>-lm3d.json (turntableShape.py) and playkit/head/landmarkBinding.json (headLandmarkBinding.py).
 * Writes heads/<look>-plajah.L<k>.glb and <look>-plajah.json (the cage delta's size and the landmark error).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb } from './glbRead';
import { staticGlb } from './buildHead';
import { buildHeadLevels, extractHeadCage, upsample } from '../../playkit/head/headMesh';
import { smoothNormals } from '../../playkit/head/subdiv';
import { fitCageRobust } from '../../playkit/head/headFit';
import binding from '../../playkit/head/landmarkBinding.json';

const RUNTIME = process.env.PLAJAH_RUNTIME ?? 'D:/Plajah Runtime', HEADS = join(RUNTIME, 'avatar/bases/heads');
const look = process.argv[2], stiffness = +(process.argv[3] ?? 40);
const glb = readGlb(join(RUNTIME, 'avatar/kit/neutral/body.glb'));
const mesh = glb.json.meshes.find((m: any) => m.primitives[0].attributes._REGION !== undefined), prim = mesh.primitives[0], A = prim.attributes;
const cage = extractHeadCage({
  position: glb.accessor(A.POSITION), index: Uint32Array.from(glb.accessor(prim.indices)), uv: glb.accessor(A.TEXCOORD_0), region: Uint8Array.from(glb.accessor(A._REGION)),
  skinIndex: Uint16Array.from(glb.accessor(A.JOINTS_0)), skinWeight: glb.accessor(A.WEIGHTS_0), boneNames: glb.json.skins[0].joints.map((n: number) => glb.json.nodes[n].name as string),
});
const levels = buildHeadLevels(cage, 3);
const lm = JSON.parse(readFileSync(join(HEADS, `${look}-lm3d.json`), 'utf8'));
const fit = fitCageRobust(cage, levels, binding, (lm.points as number[][]).flat(), lm.weights, { stiffness });
let maxMm = 0, sumMm = 0;
for (let i = 0; i < fit.delta.length; i += 3) { const d = Math.hypot(fit.delta[i], fit.delta[i + 1], fit.delta[i + 2]) * 1000; maxMm = Math.max(maxMm, d); sumMm += d; }
for (const L of levels) {
  const d = upsample(L, fit.delta), p = Float32Array.from(L.position, (v, i) => v + d[i]);
  writeFileSync(join(HEADS, `${look}-plajah.L${L.level}.glb`), staticGlb(p, smoothNormals(p, L.index), L.uv, L.index));
}
const report = { look, clip: lm.clip, landmarks: fit.used, dropped: fit.dropped, beforeMm: fit.beforeMm, afterMm: fit.afterMm, scale: +fit.scale.toFixed(4), cageMoveMeanMm: +(sumMm / (fit.delta.length / 3)).toFixed(2), cageMoveMaxMm: +maxMm.toFixed(2), stiffness };
writeFileSync(join(HEADS, `${look}-plajah.json`), JSON.stringify({ ...report, delta: Array.from(fit.delta, (v) => +v.toFixed(5)) }));
console.log(JSON.stringify(report));
