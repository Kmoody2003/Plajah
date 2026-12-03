/**
 * solveExpressions.ts — DEVELOPMENT: a look's expression clip, solved against the look's own head and rig.
 *
 *     npx tsx scripts/avatar/solveExpressions.ts <look> [--publish] [--neutral=0-5] [--kit-shapes]
 *
 * Needs heads/<look>-expr-lm.json (expressionTrack.py: the clip's 2D landmark tracks), heads/<look>-plajah.json
 * (fitHead.ts: the look's fitted head) and playkit/head/landmarkBinding.json. For every frame it finds the head's
 * pose and the rig channel weights that best explain how the landmarks moved from the clip's neutral face
 * (playkit/head/faceRig.ts; the channels carry their learned correctives unless --kit-shapes), and says how much of the movement the rig could not make (what correctives are for).
 * Writes heads/<look>-expr.json; --publish writes public/games/apex/avatar/performances/<look>.json and notes it in
 * playkit/avatar/wardrobe/lookHeads.json, so the Character Designer can play the person's own performance.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePerformance, smoothTrack, solveExpressionTrack } from '../../playkit/head/faceRig';
import type { RigCorrectives } from '../../playkit/head/rigCorrectives';
import { EYES, HEADS, channelDeltas, loadKit, loadTracks, lookBasis } from './exprBasis';
import correctives from '../../playkit/head/rigCorrectives.json';

const args = process.argv.slice(2), look = args.find((a) => !a.startsWith('--'))!, publish = args.includes('--publish');
const neutralArg = args.find((a) => a.startsWith('--neutral='))?.slice(10).split('-').map(Number);
const kit = loadKit(), channels = kit.channels;
const basis = lookBasis(kit, look, channelDeltas(kit, args.includes('--kit-shapes') ? null : (correctives as RigCorrectives)));
const clip = loadTracks(look);
if (!clip) throw new Error(`${look}: needs heads/${look}-expr-lm.json (expressionTrack.py) and ${look}-plajah.json (fitHead.ts)`);
const frames = clip.frames;
const neutral = neutralArg ? Array.from({ length: neutralArg[1] - neutralArg[0] + 1 }, (_, i) => neutralArg[0] + i) : undefined;
const t0 = Date.now();
const sol = solveExpressionTrack(basis, frames, { neutral, eyes: EYES });
const w = smoothTrack(sol.w), head = smoothTrack(sol.head, [0.25, 0.5, 0.25]), gaze = smoothTrack(sol.gaze, [0.25, 0.5, 0.25]);

let m2 = 0, r2 = 0; for (let f = 0; f < frames.length; f++) { m2 += sol.movedMm[f] ** 2; r2 += sol.residualMm[f] ** 2; }
const mean = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0) / a.length;
const peak = channels.map((n, k) => [n, Math.max(...w.map((r) => r[k]))] as [string, number]).filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]);
// where on the face the movement is, and where the rig leaves it unexplained (millimetres, rms over the clip)
const REGIONS: Record<string, number[]> = {
  brows: [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 46, 53, 52, 65, 55, 285, 295, 282, 283, 276],
  lids: [159, 160, 158, 145, 144, 153, 386, 385, 387, 374, 373, 380, 157, 161, 163, 154, 384, 388, 390, 381],
  lips: [61, 291, 0, 17, 13, 14, 37, 267, 39, 269, 40, 270, 84, 314, 91, 321, 78, 308, 81, 311, 82, 312, 87, 317, 178, 402, 88, 318],
  cheeks: [50, 280, 205, 425, 207, 427, 187, 411, 123, 352, 117, 346, 118, 347, 101, 330],
  chin: [152, 175, 199, 200, 18, 83, 313, 201, 421, 32, 262, 148, 377],
  nose: [1, 4, 5, 98, 327, 48, 278, 49, 279, 64, 294],
};
const rms = (ids: number[], a: Float32Array) => +Math.sqrt(ids.reduce((s, i) => s + a[i] ** 2, 0) / ids.length).toFixed(2);
const regions = Object.fromEntries(Object.entries(REGIONS).map(([k, ids]) => [k, [rms(ids, sol.pointMovedMm), rms(ids, sol.pointResidualMm)]]));
const report = {
  look, clip: clip.clip, frames: frames.length, fps: clip.fps, channels: channels.length,
  movedMm: +mean(sol.movedMm).toFixed(2), residualMm: +mean(sol.residualMm).toFixed(2), explained: +(1 - r2 / (m2 || 1)).toFixed(3),
  headDeg: [0, 1, 2].map((c) => +(Math.max(...head.map((h) => Math.abs(h[c]))) * 180 / Math.PI).toFixed(1)),
  gazeDeg: [0, 1].map((c) => +(Math.max(...gaze.map((g) => Math.abs(g[c]))) * 180 / Math.PI).toFixed(1)),
  regionsMovedResidualMm: regions, peaks: Object.fromEntries(peak.map(([n, v]) => [n, +v.toFixed(2)])), ms: Date.now() - t0,
};
writeFileSync(join(HEADS, `${look}-expr.json`), JSON.stringify({ ...report, movedMmFrames: Array.from(sol.movedMm, (v) => +v.toFixed(2)), residualMmFrames: Array.from(sol.residualMm, (v) => +v.toFixed(2)), w: w.map((r) => Array.from(r, (v) => +v.toFixed(3))), head: head.map((r) => Array.from(r, (v) => +v.toFixed(4))), gaze: gaze.map((r) => Array.from(r, (v) => +v.toFixed(4))) }));
console.log(JSON.stringify(report));

if (publish) {
  const dir = join(process.cwd(), 'public/games/apex/avatar/performances');
  mkdirSync(dir, { recursive: true });
  const used = channels.map((_, k) => k).filter((k) => w.some((r) => r[k] > 0.02));                // channels that never fire are left out
  const perf = encodePerformance(clip.fps, used.map((k) => channels[k]), w.map((r) => Float32Array.from(used, (k) => r[k])), head.map((h) => Array.from(h)), gaze.map((g) => Array.from(g)),
    { look, clip: clip.clip, residualMm: report.residualMm, explained: report.explained });
  writeFileSync(join(dir, `${look}.json`), JSON.stringify(perf));
  const out = join(process.cwd(), 'playkit/avatar/wardrobe/lookHeads.json');
  const all = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  if (all[look]) { all[look].perf = `${look}.json`; writeFileSync(out, `${JSON.stringify(all, null, 1)}\n`); }
  console.log(`published ${look}: ${perf.n} frames, ${perf.channels.length} channels`);
}
