/**
 * fitHead.ts — DEVELOPMENT: shape the Plajah head to a look's measurements and write it at every level.
 *
 *     npx tsx scripts/avatar/fitHead.ts <look> [stiffness=40] [--landmarks] [--publish]
 *
 * Needs heads/<look>-lm3d.json (turntableShape.py) and playkit/head/landmarkBinding.json (headLandmarkBinding.py);
 * uses heads/<look>-outline.json (turntableOutline.py) when it is there, unless --landmarks.
 * The head that is fitted is the LOOK's own: the kit head with the look's body sliders on (sex, age, build move the
 * head and the neck it sits on), so the answer is exactly the likeness shape the Character Designer adds to it.
 * Writes heads/<look>-plajah.L<k>.glb and <look>-plajah.json. --publish also writes the likeness (and the texture's
 * details from <look>-albedo.json) into playkit/avatar/wardrobe/lookHeads.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb } from './glbRead';
import { staticGlb } from './buildHead';
import { buildHeadLevels, cageDeltas, extractHeadCage, upsample } from '../../playkit/head/headMesh';
import { smoothNormals } from '../../playkit/head/subdiv';
import { fitCageRobust, fitCageWithOutlines, type OutlineFrame } from '../../playkit/head/headFit';
import { bodyShapeWeights } from '../../playkit/avatar/bodyKit';
import { LOOK_BY_ID } from '../../playkit/avatar/wardrobe/catalog';
import binding from '../../playkit/head/landmarkBinding.json';

const RUNTIME = process.env.PLAJAH_RUNTIME ?? 'D:/Plajah Runtime', HEADS = join(RUNTIME, 'avatar/bases/heads');
const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--'))), plain = args.filter((a) => !a.startsWith('--'));
const look = plain[0], stiffness = +(plain[1] ?? 40);
const glb = readGlb(join(RUNTIME, 'avatar/kit/neutral/body.glb'));
const mesh = glb.json.meshes.find((m: any) => m.primitives[0].attributes._REGION !== undefined), prim = mesh.primitives[0], A = prim.attributes;
const cage = extractHeadCage({
  position: glb.accessor(A.POSITION), index: Uint32Array.from(glb.accessor(prim.indices)), uv: glb.accessor(A.TEXCOORD_0), region: Uint8Array.from(glb.accessor(A._REGION)),
  skinIndex: Uint16Array.from(glb.accessor(A.JOINTS_0)), skinWeight: glb.accessor(A.WEIGHTS_0), boneNames: glb.json.skins[0].joints.map((n: number) => glb.json.nodes[n].name as string),
});
// the look's own head: its body sliders' shapes on the cage
const sliders = LOOK_BY_ID.get(look)?.body;
if (sliders) {
  const names: string[] = mesh.extras?.targetNames ?? [], w = bodyShapeWeights(sliders), pos = Float32Array.from(cage.position);
  for (const [name, wk] of Object.entries(w)) {
    const k = names.indexOf(name);
    if (k < 0 || Math.abs(wk) < 1e-4) continue;
    const d = cageDeltas(cage, glb.accessor(prim.targets[k].POSITION));
    for (let i = 0; i < pos.length; i++) pos[i] += wk * d[i];
  }
  cage.position = pos;
} else console.warn(`no look "${look}" in the catalog: fitting the neutral head`);
const levels = buildHeadLevels(cage, 3);
const lm = JSON.parse(readFileSync(join(HEADS, `${look}-lm3d.json`), 'utf8'));
const pts = (lm.points as number[][]).flat(), outlineFile = join(HEADS, `${look}-outline.json`);
// outlines are made against a landmark-only fit: run this with --landmarks, then turntableOutline.py, then this again.
// A frame whose turn was only estimated (a swing's furthest frame) colours the texture but does not shape the head.
const outline = existsSync(outlineFile) && !flags.has('--landmarks') ? JSON.parse(readFileSync(outlineFile, 'utf8')) : null;
const frames: OutlineFrame[] = outline ? outline.frames.filter((f: any) => !f.approx) : [];
const fit = frames.length ? fitCageWithOutlines(cage, levels, binding, pts, lm.weights, frames, { stiffness }) : { ...fitCageRobust(cage, levels, binding, pts, lm.weights, { stiffness }), outlineMm: [] as number[] };
let maxMm = 0, sumMm = 0;
for (let i = 0; i < fit.delta.length; i += 3) { const d = Math.hypot(fit.delta[i], fit.delta[i + 1], fit.delta[i + 2]) * 1000; maxMm = Math.max(maxMm, d); sumMm += d; }
for (const L of levels) {
  const d = upsample(L, fit.delta), p = Float32Array.from(L.position, (v, i) => v + d[i]);
  writeFileSync(join(HEADS, `${look}-plajah.L${L.level}.glb`), staticGlb(p, smoothNormals(p, L.index), L.uv, L.index));
}
const report = { look, clip: lm.clip, landmarks: fit.used, dropped: fit.dropped, outlineFrames: frames.length, outlineMm: fit.outlineMm, beforeMm: fit.beforeMm, afterMm: fit.afterMm, scale: +fit.scale.toFixed(4), cageMoveMeanMm: +(sumMm / (fit.delta.length / 3)).toFixed(2), cageMoveMaxMm: +maxMm.toFixed(2), stiffness };
writeFileSync(join(HEADS, `${look}-plajah.json`), JSON.stringify({ ...report, sim: { s: fit.scale, R: fit.R, t: fit.t }, delta: Array.from(fit.delta, (v) => +v.toFixed(5)) }));
console.log(JSON.stringify(report));

if (flags.has('--publish')) {
  // the likeness in the Character Designer's form: body vertex ids + deltas in 0.25 mm steps (one signed byte each)
  const v: number[] = [], bytes: number[] = [];
  for (let i = 0; i < cage.bodyVertex.length; i++) {
    const q = [0, 1, 2].map((c) => Math.max(-127, Math.min(127, Math.round(fit.delta[i * 3 + c] / 0.00025))));
    if (!q[0] && !q[1] && !q[2]) continue;
    v.push(cage.bodyVertex[i]); bytes.push(...q.map((x) => (x + 256) % 256));
  }
  // where the photograph has each iris & eyelid aperture: seat each eyeball from iris X/Y and the
  // fitted 3D eyelid ring Z (recessed 1.8 mm behind the lid margin) with bilateral corneal depth symmetry
  // so noisy monocular/SfM iris Z never causes one eyeball to protrude past the lower eyelid.
  const eyeAt: Record<string, [number, number, number]> = {};
  const sw = sliders ? bodyShapeWeights(sliders) : {};
  const sim = (k: number) => [0, 1, 2].map((r) => fit.scale * (fit.R[r][0] * pts[k * 3] + fit.R[r][1] * pts[k * 3 + 1] + fit.R[r][2] * pts[k * 3 + 2]) + fit.t[r]);
  const meanPts = (ids: number[]) => {
    const acc = [0, 0, 0];
    for (const id of ids) { const q = sim(id); for (let c = 0; c < 3; c++) acc[c] += q[c] / ids.length; }
    return acc;
  };
  const R_EYE_RING = [33, 133, 159, 145, 160, 144, 158, 153];
  const L_EYE_RING = [362, 263, 386, 374, 385, 380, 387, 373];
  const eyeTargets = [
    { iris: sim(468), lid: meanPts(R_EYE_RING) },
    { iris: sim(473), lid: meanPts(L_EYE_RING) },
  ];
  // Enforce bilateral corneal Z symmetry (blend 75% toward symmetric mean depth)
  const symLidZ = (eyeTargets[0].lid[2] + eyeTargets[1].lid[2]) * 0.5;
  for (const et of eyeTargets) {
    et.lid[2] = et.lid[2] * 0.25 + symLidZ * 0.75;
  }
  for (const node of glb.json.nodes as any[]) {
    if (!/^Eye/.test(node.name ?? '') || node.mesh === undefined) continue;
    const em = glb.json.meshes[node.mesh], ep = em.primitives[0], P = glb.accessor(ep.attributes.POSITION), n = P.length / 3;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i * 3 + c]); hi[c] = Math.max(hi[c], P[i * 3 + c]); }
    const centre = lo.map((v, c) => (v + hi[c]) / 2), names: string[] = em.extras?.targetNames ?? [];
    for (const [name, wk] of Object.entries(sw)) {
      const k = names.indexOf(name);
      if (k < 0 || Math.abs(wk) < 1e-4 || !ep.targets?.[k]) continue;
      const d = glb.accessor(ep.targets[k].POSITION);
      for (let c = 0; c < 3; c++) { let m = 0; for (let i = 0; i < n; i++) m += d[i * 3 + c]; centre[c] += wk * m / n; }
    }
    const target = eyeTargets.find((q) => Math.sign(q.iris[0]) === Math.sign(centre[0]));
    if (!target) continue;
    const { iris, lid } = target;
    // X: iris centre; Y: blend iris & mid-lid height; Z: cornea recessed 1.8 mm behind the eyelid margin plane
    const targetY = iris[1] * 0.65 + lid[1] * 0.35;
    const targetFrontZ = Math.min(iris[2], lid[2]) - 0.0018;
    const mv: [number, number, number] = [+(iris[0] - centre[0]).toFixed(5), +(targetY - centre[1]).toFixed(5), +(targetFrontZ - (centre[2] + (hi[0] - lo[0]) / 2)).toFixed(5)];
    if (Math.hypot(mv[0], mv[1], mv[2]) < 0.015) eyeAt[centre[0] > 0 ? 'L' : 'R'] = mv;
    console.log(`eye ${node.name}: centre ${centre.map((v) => v.toFixed(4))} iris ${iris.map((v) => v.toFixed(4))} lidZ ${lid[2].toFixed(4)} move mm ${mv.map((v) => (v * 1000).toFixed(1))}`);
  }
  const out = join(process.cwd(), 'playkit/avatar/wardrobe/lookHeads.json');
  const all = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  const albedoFile = join(HEADS, `${look}-albedo.json`), albedo = existsSync(albedoFile) ? JSON.parse(readFileSync(albedoFile, 'utf8')) : null;
  all[look] = { likeness: { v, d: Buffer.from(bytes).toString('base64'), ...(eyeAt.L && eyeAt.R ? { eye: eyeAt } : {}) }, ...(all[look]?.perf ? { perf: all[look].perf } : {}), ...(albedo ? { tex: `${look}.webp`, rect: albedo.uvRect, skin: albedo.neckTone, ...(albedo.eyes?.iris ? { eyes: albedo.eyes } : {}), ...(albedo.hair ? { hair: albedo.hair } : {}) } : {}) };
  writeFileSync(out, `${JSON.stringify(all, null, 1)}\n`);
  console.log(`published ${look}: ${v.length} vertices${albedo ? `, texture ${look}.webp, skin ${albedo.neckTone}` : ''}`);
}
