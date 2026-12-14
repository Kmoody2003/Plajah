/**
 * publishDetail.ts — DEVELOPMENT: a look's likeness on the game level of the head, with the face's fine shape added.
 *
 *     npx tsx scripts/avatar/publishDetail.ts <look> [gain=1]
 *
 * fitHead.ts --publish stores the likeness per CAGE vertex; games wear the head one level up (headRefine.ts, level 1)
 * and smooth it there. This writes the likeness per level-1 vertex instead — the cage fit brought up to level 1, plus
 * faceDepth.py's detail (heads/<look>-detail.json) along the fitted surface's normals. Level-1 vertices are named the
 * way refineBody.ts names them (cage vertices by their body id, the new ones after the body's own), so dress.ts takes
 * the likeness as it is, without smoothing it again. Run fitHead.ts --publish to go back to the cage-only likeness.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb } from './glbRead';
import { buildHeadLevels, cageDeltas, extractHeadCage, upsample } from '../../playkit/head/headMesh';
import { smoothNormals } from '../../playkit/head/subdiv';
import { bodyShapeWeights } from '../../playkit/avatar/bodyKit';
import { LOOK_BY_ID } from '../../playkit/avatar/wardrobe/catalog';

const RUNTIME = 'D:/Plajah Runtime', HEADS = join(RUNTIME, 'avatar/bases/heads');
const look = process.argv[2], gain = +(process.argv[3] ?? 1);
const glb = readGlb(join(RUNTIME, 'avatar/kit/neutral/body.glb'));
const mesh = glb.json.meshes.find((m: any) => m.primitives[0].attributes._REGION !== undefined), prim = mesh.primitives[0], A = prim.attributes;
const position = glb.accessor(A.POSITION);
const cage = extractHeadCage({
  position, index: Uint32Array.from(glb.accessor(prim.indices)), uv: glb.accessor(A.TEXCOORD_0), region: Uint8Array.from(glb.accessor(A._REGION)),
  skinIndex: Uint16Array.from(glb.accessor(A.JOINTS_0)), skinWeight: glb.accessor(A.WEIGHTS_0), boneNames: glb.json.skins[0].joints.map((n: number) => glb.json.nodes[n].name as string),
});
const sliders = LOOK_BY_ID.get(look)?.body;
if (sliders) {                                                      // as fitHead.ts: the look's own head under the fit
  const names: string[] = mesh.extras?.targetNames ?? [], pos = Float32Array.from(cage.position);
  for (const [name, wk] of Object.entries(bodyShapeWeights(sliders))) {
    const k = names.indexOf(name);
    if (k < 0 || Math.abs(wk) < 1e-4) continue;
    const d = cageDeltas(cage, glb.accessor(prim.targets[k].POSITION));
    for (let i = 0; i < pos.length; i++) pos[i] += wk * d[i];
  }
  cage.position = pos;
}
const L1 = buildHeadLevels(cage, 1)[1];
const fit = JSON.parse(readFileSync(join(HEADS, `${look}-plajah.json`), 'utf8'));
const delta = upsample(L1, Float32Array.from(fit.delta));
const n1 = L1.position.length / 3;
const detailFile = join(HEADS, `${look}-detail.json`);
const detail = existsSync(detailFile) ? JSON.parse(readFileSync(detailFile, 'utf8')) : null;
if (detail && detail.disp.length !== n1) throw new Error(`detail has ${detail.disp.length} vertices, level 1 has ${n1}`);
if (detail) {
  const p = Float32Array.from(L1.position, (v, i) => v + delta[i]), nrm = smoothNormals(p, L1.index);
  for (let i = 0; i < n1; i++) for (let c = 0; c < 3; c++) delta[i * 3 + c] += gain * detail.disp[i] * nrm[i * 3 + c];
}
const bodyCount = position.length / 3, nCage = cage.bodyVertex.length;
const v: number[] = [], bytes: number[] = [];
for (let i = 0; i < n1; i++) {
  const q = [0, 1, 2].map((c) => Math.max(-127, Math.min(127, Math.round(delta[i * 3 + c] / 0.00025))));
  if (!q[0] && !q[1] && !q[2]) continue;
  v.push(i < nCage ? cage.bodyVertex[i] : bodyCount + (i - nCage)); bytes.push(...q.map((x) => (x + 256) % 256));
}
const path = join(process.cwd(), 'playkit/avatar/wardrobe/lookHeads.json');
const all = JSON.parse(readFileSync(path, 'utf8'));
if (!all[look]) throw new Error(`no ${look} in lookHeads.json: run fitHead.ts --publish first`);
all[look].likeness = { v, d: Buffer.from(bytes).toString('base64'), level: 1, ...(all[look].likeness?.eye ? { eye: all[look].likeness.eye } : {}) };
writeFileSync(path, `${JSON.stringify(all, null, 1)}\n`);
console.log(`published ${look}: level-1 likeness, ${v.length} vertices${detail ? `, detail ×${gain} (rms ${detail.report.rmsMm} mm)` : ''}`);
