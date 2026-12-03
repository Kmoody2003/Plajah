/**
 * learnCorrectives.ts — DEVELOPMENT: teach the rig's channels what real faces do, from the looks' expression clips.
 *
 *     npx tsx scripts/avatar/learnCorrectives.ts [rounds=3]
 *
 * Every look that has an expression clip (expressionTrack.py) and a fitted head (fitHead.ts) is solved with the rig
 * as it stands (playkit/head/faceRig.ts). Whatever the landmarks did that the channels could not make is then laid
 * at the door of the channels that were on at the time: for each landmark, the movement per unit of each nearby
 * channel that best accounts for what was left over, across all the people (a ridge regression — a channel that was
 * rarely on learns little). Solve again with the wider channels, learn again, a few rounds.
 *
 * The answer is lifted from the landmarks to the head cage (a smooth field that fades away from the face, slides
 * along the skin rather than through it, and is the same on both sides) and written to
 * playkit/head/rigCorrectives.json — added to the kit's shapes when a body loads (playkit/avatar/headRefine.ts).
 * Eyelid channels are left as the kit made them (a smooth field crumples lids), and no channel's corrective moves
 * the lid margins, the teeth or the tongue.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solveExpressionTrack } from '../../playkit/head/faceRig';
import { smoothNormals } from '../../playkit/head/subdiv';
import { encodeCorrective, type RigCorrectives } from '../../playkit/head/rigCorrectives';
import { EYES, FACE_POINTS, LIDS, OVAL, channelDeltas, loadKit, loadTracks, lookBasis } from './exprBasis';
import { LOOKS } from '../../playkit/avatar/wardrobe/catalog';

const rounds = +(process.argv[2] ?? 3), RIDGE = 30, REACH = 0.04, SIGMA = 0.009, MAX = 0.008, STEP = 0.0001;
const kit = loadKit(), K = kit.channels.length, Dkit = channelDeltas(kit, null), P = Dkit[0].length / 3;
const q = kit.at(Float32Array.from(kit.cage.position));             // the landmarks on the kit's own head
const looks = LOOKS.map((l) => l.id).filter((id) => loadTracks(id));
console.log(`${looks.length} clips: ${looks.join(', ')}`);

// which landmarks each channel may learn at: near where its own shape moves, on its own side, never the lids or outline
const oval = new Set(OVAL), lids = new Set(LIDS);
const mask: Uint8Array[] = kit.channels.map((name, k) => {
  const m = new Uint8Array(P);
  if (/^eye/.test(name)) return m;
  const D = Dkit[k], mag = Float32Array.from({ length: P }, (_, i) => Math.hypot(D[i * 3], D[i * 3 + 1], D[i * 3 + 2])), top = Math.max(...mag);
  const active = [...mag.keys()].filter((i) => i < FACE_POINTS && mag[i] > 0.3 * top);
  const side = /Left$/.test(name) ? 1 : /Right$/.test(name) ? -1 : 0;
  for (let i = 0; i < FACE_POINTS; i++) {
    if (oval.has(i) || lids.has(i) || (side && q[i * 3] * side < -0.01)) continue;
    if (active.some((j) => Math.hypot(q[i * 3] - q[j * 3], q[i * 3 + 1] - q[j * 3 + 1], q[i * 3 + 2] - q[j * 3 + 2]) < REACH)) m[i] = 1;
  }
  return m;
});

// the small finishing shapes (a dimple, a lip roll, a chin shrug) are cheap for a solver to lean on for movement that
// belongs to the big muscles; they sit out while the big ones learn, and keep the kit's own shape
const MINOR = /^mouth(Dimple|Roll|Shrug)/;
const off = Uint8Array.from(kit.channels, (n) => (MINOR.test(n) ? 1 : 0));
for (let k = 0; k < K; k++) if (off[k]) mask[k].fill(0);
const tracks = new Map(looks.map((id) => [id, loadTracks(id)!]));
const C = kit.channels.map(() => new Float32Array(P * 2));          // the correctives at the landmarks (x, y; metres)
const withC = (): Float32Array[] => Dkit.map((D, k) => Float32Array.from(D, (v, n) => (n % 3 === 2 ? v : v + C[k][(n / 3 | 0) * 2 + (n % 3)])));
function solveAll(deltas: Float32Array[], keep: boolean, majorOnly = false) {
  let m2 = 0, r2 = 0; const per: Record<string, number> = {}, sols = [] as Array<ReturnType<typeof solveExpressionTrack>>;
  for (const id of looks) {
    const sol = solveExpressionTrack(lookBasis(kit, id, deltas), tracks.get(id)!.frames, { eyes: EYES, keep, off: majorOnly ? off : undefined });
    let a = 0, b = 0; for (let f = 0; f < sol.movedMm.length; f++) { a += sol.movedMm[f] ** 2; b += sol.residualMm[f] ** 2; }
    per[id] = +(1 - b / a).toFixed(3); m2 += a; r2 += b; sols.push(sol);
  }
  return { explained: +(1 - r2 / m2).toFixed(3), per, sols };
}

const before = solveAll(Dkit, false);
console.log(`kit shapes: explained ${before.explained}`, JSON.stringify(before.per));
let frames = 0; const evidence = new Float64Array(K);
for (let round = 0; round < rounds; round++) {
  const { sols, explained } = solveAll(withC(), true, true);
  console.log(`round ${round}: main channels alone explain ${explained}`);
  const G = new Float64Array(K * K), rhs = kit.channels.map(() => new Float64Array(P * 2)), left = new Float32Array(P * 2);
  frames = 0;
  for (const sol of sols) for (let f = 0; f < sol.w.length; f++) {
    const w = sol.w[f], moved = sol.moved![f]; frames++;
    left.set(moved);                                                // what the kit's own shapes leave over at these weights
    for (let k = 0; k < K; k++) if (w[k]) { const D = Dkit[k]; for (let i = 0; i < FACE_POINTS; i++) { left[i * 2] -= w[k] * D[i * 3]; left[i * 2 + 1] -= w[k] * D[i * 3 + 1]; } }
    for (let k = 0; k < K; k++) {
      if (!w[k]) continue;
      for (let j = 0; j < K; j++) G[k * K + j] += w[k] * w[j];
      const r = rhs[k], m = mask[k];
      for (let i = 0; i < FACE_POINTS; i++) if (m[i]) { r[i * 2] += w[k] * left[i * 2]; r[i * 2 + 1] += w[k] * left[i * 2 + 1]; }
    }
  }
  for (let k = 0; k < K; k++) evidence[k] = G[k * K + k];
  for (let i = 0; i < FACE_POINTS; i++) {
    const S = [...Array(K).keys()].filter((k) => mask[k][i]);
    if (!S.length) continue;
    for (let r = 0; r < 2; r++) {
      const n = S.length, A = S.map((k, a) => S.map((j, b) => G[k * K + j] + (a === b ? RIDGE : 0))), y = S.map((k) => rhs[k][i * 2 + r]);
      for (let a = 0; a < n; a++) {                                 // Gaussian elimination (symmetric, ridge keeps it well posed)
        let p = a; for (let b = a + 1; b < n; b++) if (Math.abs(A[b][a]) > Math.abs(A[p][a])) p = b;
        [A[a], A[p]] = [A[p], A[a]]; [y[a], y[p]] = [y[p], y[a]];
        for (let b = a + 1; b < n; b++) { const t = A[b][a] / A[a][a]; if (!t) continue; for (let c = a; c < n; c++) A[b][c] -= t * A[a][c]; y[b] -= t * y[a]; }
      }
      for (let a = n - 1; a >= 0; a--) { let s = y[a]; for (let c = a + 1; c < n; c++) s -= A[a][c] * y[c]; y[a] = s / A[a][a]; }
      S.forEach((k, a) => { C[k][i * 2 + r] = y[a]; });
    }
    for (const k of S) { const l = Math.hypot(C[k][i * 2], C[k][i * 2 + 1]); if (l > MAX) { C[k][i * 2] *= MAX / l; C[k][i * 2 + 1] *= MAX / l; } }
  }
}
console.log('evidence (frames at full weight):', JSON.stringify(Object.fromEntries(kit.channels.map((n, k) => [n, Math.round(evidence[k])]))));
const learnedAtLandmarks = solveAll(withC(), false);
console.log(`at the landmarks: explained ${learnedAtLandmarks.explained}`);

// ── lift to the cage ────────────────────────────────────────────────────────────────────────────────────────
const cage = kit.cage, nC = cage.bodyVertex.length, normal = smoothNormals(cage.position, cage.index);
const src = [...Array(FACE_POINTS).keys()].filter((i) => !oval.has(i));
const FADE = Math.exp(-(2.2 ** 2) / 2);
/** the corrective field of channel k at a place on the kit head: [dx, dy] */
function field(k: number, x: number, y: number, z: number): [number, number] {
  let sx = 0, sy = 0, sw = FADE; const c = C[k];
  for (const i of src) {
    const d2 = (x - q[i * 3]) ** 2 + (y - q[i * 3 + 1]) ** 2 + (z - q[i * 3 + 2]) ** 2;
    if (d2 > 9 * 4.5 * SIGMA * SIGMA) continue;
    const g = Math.exp(-d2 / (2 * SIGMA * SIGMA)); sx += g * c[i * 2]; sy += g * c[i * 2 + 1]; sw += g;
  }
  return [sx / sw, sy / sw];
}
const twin = kit.channels.map((n) => { const m = /Left$/.test(n) ? n.replace(/Left$/, 'Right') : /Right$/.test(n) ? n.replace(/Right$/, 'Left') : n; return kit.channels.indexOf(m); });
const out: RigCorrectives = { step: STEP, channels: {} };
const HOLD = new Set([12, 13]);                                     // bodyMap REGION: teeth, tongue
const sizes: Record<string, string> = {};
kit.channels.forEach((name, k) => {
  if (!mask[k].some(Boolean)) return;
  const ids: number[] = [], ds: number[] = []; let top = 0;
  for (let v = 0; v < nC; v++) {
    if (HOLD.has(cage.region[v]) || cage.pinned[v]) continue;
    const x = cage.position[v * 3], y = cage.position[v * 3 + 1], z = cage.position[v * 3 + 2];
    const a = field(k, x, y, z), b = twin[k] >= 0 ? field(twin[k], -x, y, z) : a;
    const dx = twin[k] >= 0 ? (a[0] - b[0]) / 2 : a[0], dy = twin[k] >= 0 ? (a[1] + b[1]) / 2 : a[1];
    // along the skin: the depth that keeps the vertex on its own tangent plane (not on skin that faces sideways)
    const nx = normal[v * 3], ny = normal[v * 3 + 1], nz = normal[v * 3 + 2], lim = 1.5 * Math.hypot(dx, dy);
    const dz = nz > 0.2 ? Math.max(-lim, Math.min(lim, -(dx * nx + dy * ny) / Math.max(nz, 0.4))) : 0;
    const l = Math.hypot(dx, dy, dz);
    if (l < 0.00015) continue;
    top = Math.max(top, l); ids.push(cage.bodyVertex[v]); ds.push(dx, dy, dz);
  }
  if (!ids.length) return;
  out.channels[name] = encodeCorrective(ids, ds, STEP);
  sizes[name] = `${ids.length}v ${(top * 1000).toFixed(1)}mm`;
});
const after = solveAll(channelDeltas(kit, out), false);
out.learned = { clips: looks.length, frames, rounds, ridge: RIDGE, explainedKit: before.explained, explained: after.explained, perLook: after.per };
writeFileSync(join(process.cwd(), 'playkit/head/rigCorrectives.json'), `${JSON.stringify(out)}\n`);
console.log(`on the head: explained ${before.explained} -> ${after.explained}`, JSON.stringify(after.per));
console.log(JSON.stringify(sizes));
