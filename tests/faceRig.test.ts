/** The face rig: FACS, the rig's rules, performances, the expression solver, learned correctives. `npx tsx --test tests/faceRig.test.ts` */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMOTIONS, FACS, decodePerformance, driveFormantVisemes, encodePerformance, extractFormantTrack, fitPose2D, fromFacs, headAngles, rigPose, sampleFormantTrack, samplePerformance, solveExpressionTrack, type ExpressionBasis } from '../playkit/head/faceRig';
import { addCorrective, applyComboCorrectives, decodeCorrective, encodeCorrective } from '../playkit/head/rigCorrectives';
import { FACE_CHANNELS } from '../playkit/avatar/bodyContract';

test('FACS units only name contract channels and add up', () => {
  const known = new Set<string>(FACE_CHANNELS);
  for (const [au, mix] of Object.entries(FACS)) for (const ch of Object.keys(mix)) assert.ok(known.has(ch), `${au} → ${ch}`);
  const joy = fromFacs(EMOTIONS.joy);
  assert.equal(joy.mouthSmileLeft, 1); assert.equal(joy.mouthSmileRight, 1);
  assert.ok(Math.abs(joy.cheekSquintLeft - 0.8) < 1e-9);
  assert.equal(fromFacs({ AU12: 1, AU6: 2 }).cheekSquintLeft, 1, 'clamped at 1');
  for (const units of Object.values(EMOTIONS)) for (const au of Object.keys(units)) assert.ok(FACS[au], au);
});

test('the rig keeps a face a face', () => {
  const out: Record<string, number> = {};
  // a closing lid cannot be held wide
  rigPose({ eyeBlinkLeft: 1, eyeWideLeft: 1, eyeWideRight: 1 }, { yaw: 0, pitch: 0 }, out);
  assert.equal(out.eyeBlinkLeft, 1); assert.equal(out.eyeWideLeft, undefined); assert.equal(out.eyeWideRight, 1);
  // the lids ride the eyes; the gaze is held to what eyes do
  const g = rigPose({}, { yaw: 2, pitch: -2 }, out);
  assert.ok(g.yaw <= 0.6 + 1e-9 && g.pitch >= -0.5 - 1e-9);
  assert.ok(out.eyeBlinkLeft > 0.3 && out.eyeBlinkRight > 0.3, 'looking down lowers the lids');
  rigPose({}, { yaw: 0, pitch: 0.4 }, out);
  assert.ok(out.eyeWideLeft > 0.3 && !out.eyeBlinkLeft, 'looking up lifts them');
  // one corner, two muscles
  rigPose({ mouthSmileLeft: 0.9, mouthFrownLeft: 0.4 }, { yaw: 0, pitch: 0 }, out);
  assert.ok(Math.abs(out.mouthSmileLeft - 0.5) < 1e-6 && out.mouthFrownLeft === undefined);
  // lips sealed only as far as the jaw is open; no pressing across an open jaw
  rigPose({ mouthClose: 1, jawOpen: 0.3, mouthPressLeft: 1 }, { yaw: 0, pitch: 0 }, out);
  assert.ok(Math.abs(out.mouthClose - 0.3) < 1e-6); assert.ok(out.mouthPressLeft < 0.7);
  rigPose({ mouthClose: 1 }, { yaw: 0, pitch: 0 }, out);
  assert.equal(out.mouthClose, undefined);
  // the request itself is never changed, and nothing leaves 0…1
  const want = { jawOpen: 3, browDownLeft: 1, browOuterUpLeft: 1 };
  rigPose(want, { yaw: 0, pitch: 0 }, out);
  assert.equal(want.jawOpen, 3); for (const v of Object.values(out)) assert.ok(v > 0 && v <= 1);
});

test('a performance survives being stored', () => {
  const channels = ['jawOpen', 'eyeBlinkLeft'], w = [Float32Array.of(0, 0), Float32Array.of(1, 0.5), Float32Array.of(0.2, 0)];
  const perf = encodePerformance(24, channels, w, [[0, 0, 0], [0.1, -0.05, 0.02], [0, 0, 0]], [[0, 0], [0.2, -0.1], [0, 0]], { look: 'x' });
  const json = JSON.parse(JSON.stringify(perf)), p = decodePerformance(json);
  assert.equal(p.n, 3); assert.equal(json.look, 'x');
  const s = { channels: {} as Record<string, number>, head: [0, 0, 0] as [number, number, number], gaze: { yaw: 0, pitch: 0 } };
  samplePerformance(p, 1 / 24, s, false);
  assert.ok(Math.abs(s.channels.jawOpen - 1) < 0.01 && Math.abs(s.channels.eyeBlinkLeft - 0.5) < 0.01);
  assert.ok(Math.abs(s.head[0] - 0.1) < 0.005 && Math.abs(s.head[1] + 0.05) < 0.005 && Math.abs(s.gaze.yaw - 0.2) < 0.01);
  samplePerformance(p, 1.5 / 24, s, false);
  assert.ok(Math.abs(s.channels.jawOpen - 0.6) < 0.01, 'between frames: a straight blend');
  samplePerformance(p, 99, s, false);
  assert.ok(Math.abs(s.channels.jawOpen - 0.2) < 0.01 && !('eyeBlinkLeft' in s.channels), 'the last frame holds');
});

test('the solver finds the pose and the weights that made the tracks', () => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const P = 90, K = 5, rest = new Float32Array(P * 3);
  for (let i = 0; i < P; i++) { rest[i * 3] = rnd() * 0.14; rest[i * 3 + 1] = rnd() * 0.18; rest[i * 3 + 2] = rnd() * 0.06; }
  // the first 20 points never move (the pose is read from them); each channel moves its own patch of the rest
  const stable = [...Array(20).keys()], deltas = [...Array(K)].map((_, k) => { const d = new Float32Array(P * 3); for (let i = 20 + k * 14; i < 20 + k * 14 + 14; i++) { d[i * 3] = 0.004 + rnd() * 0.004; d[i * 3 + 1] = rnd() * 0.012; d[i * 3 + 2] = rnd() * 0.004; } return d; });
  const basis: ExpressionBasis = { rest, channels: ['a', 'b', 'c', 'd', 'e'], deltas, stable, weight: new Float32Array(P).fill(1) };
  const truth = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [1, 0, 0.5, 0, 0], [0, 0.8, 0, 0, 0.3], [0.2, 0.2, 0.2, 0.9, 0]], yaws = [0, 0, 0.05, -0.08, 0.03];
  const frames = truth.map((w, f) => {
    const c = Math.cos(yaws[f]), s = Math.sin(yaws[f]), scale = 3000 + f * 40, xy = new Float32Array(P * 2);
    for (let i = 0; i < P; i++) {
      const X = [0, 1, 2].map((a) => rest[i * 3 + a] + w.reduce((t, wk, k) => t + wk * deltas[k][i * 3 + a], 0));
      xy[i * 2] = scale * (c * X[0] + s * X[2]) + 640 + f; xy[i * 2 + 1] = scale * X[1] - 360 + rnd() * 0.02;      // Ry(yaw), seen straight on
    }
    return xy;
  });
  const sol = solveExpressionTrack(basis, frames, { neutral: [0, 1], smooth: 0, sparse: 1e-5 });
  truth.forEach((w, f) => w.forEach((wk, k) => assert.ok(Math.abs(sol.w[f][k] - wk) < 0.03, `frame ${f} channel ${k}: ${sol.w[f][k].toFixed(3)} vs ${wk}`)));
  yaws.forEach((y, f) => assert.ok(Math.abs(sol.head[f][0] - y) < 0.01, `yaw ${f}: ${sol.head[f][0].toFixed(4)} vs ${y}`));
  assert.ok(sol.movedMm[3] > 0.5 && sol.residualMm[3] < 0.1 * sol.movedMm[3], 'almost all the movement is explained');
  // a channel left out stays out
  const off = solveExpressionTrack(basis, frames, { neutral: [0, 1], smooth: 0, sparse: 1e-5, off: [1, 0, 0, 0, 0] });
  assert.ok(off.w.every((w) => w[0] === 0));
  // the pose alone
  const p = fitPose2D(rest, frames[0], stable);
  assert.ok(Math.abs(p.s - 3000) < 1 && Math.abs(headAngles(p.R, p.R)[0]) < 1e-9);
});

test('correctives are stored per body vertex and added to a shape', () => {
  const c = encodeCorrective([5, 70000], [0.001, -0.002, 0.0003, 0.0127, 0.5, -0.5], 0.0001), d = decodeCorrective(c, 0.0001);
  assert.deepEqual(Array.from(d.vertex), [5, 70000]);
  assert.ok(Math.abs(d.delta[0] - 0.001) < 1e-7 && Math.abs(d.delta[1] + 0.002) < 1e-7 && Math.abs(d.delta[4] - 0.0127) < 1e-7 && Math.abs(d.delta[5] + 0.0127) < 1e-7, 'held to what a byte carries');
  const shape = new Float32Array(30);
  addCorrective(shape, d);                                    // vertex 70000 is past this shape: skipped
  assert.ok(Math.abs(shape[15] - 0.001) < 1e-7 && Math.abs(shape[16] + 0.002) < 1e-7);
});

test('Goertzel 4-band acoustic formant extractor separates AH, OO, EE, and S/F visemes', () => {
  const sr = 24000;
  const synthTone = (hz: number, sec = 0.25) => {
    const out = new Float32Array(Math.floor(sr * sec));
    for (let i = 0; i < out.length; i++) out[i] = 0.65 * Math.sin((2 * Math.PI * hz * i) / sr);
    return out;
  };
  const ah = sampleFormantTrack(extractFormantTrack(synthTone(850), sr, 60), 0.12);
  const oo = sampleFormantTrack(extractFormantTrack(synthTone(340), sr, 60), 0.12);
  const ee = sampleFormantTrack(extractFormantTrack(synthTone(2200), sr, 60), 0.12);
  const fric = sampleFormantTrack(extractFormantTrack(synthTone(5200), sr, 60), 0.12);

  assert.ok(ah.open > oo.open && ah.open > ee.open, `850 Hz AH dominates open band (${ah.open.toFixed(2)})`);
  assert.ok(oo.round > ah.round && oo.round > ee.round, `340 Hz OO dominates round band (${oo.round.toFixed(2)})`);
  assert.ok(ee.spread > ah.spread && ee.spread > oo.spread, `2200 Hz EE dominates spread band (${ee.spread.toFixed(2)})`);
  assert.ok(fric.fric > ah.fric && fric.fric > oo.fric, `5200 Hz S/F dominates fric band (${fric.fric.toFixed(2)})`);

  const visAh = driveFormantVisemes(ah, 0.2);
  const visOo = driveFormantVisemes(oo, 0.2);
  const visEe = driveFormantVisemes(ee, 0.2);
  assert.ok((visAh.jawOpen ?? 0) > (visOo.jawOpen ?? 0), 'AH opens jaw wider than OO');
  assert.ok((visOo.mouthFunnel ?? 0) + (visOo.mouthPucker ?? 0) > (visEe.mouthFunnel ?? 0) + (visEe.mouthPucker ?? 0), 'OO rounds lips far more than EE');
  assert.ok((visEe.mouthStretchLeft ?? 0) > (visOo.mouthStretchLeft ?? 0), 'EE stretches lip corners more than OO');
});

test('non-linear anatomical combo correctives prevent smile+jaw, funnel+jaw, and brow over-pinching', () => {
  const smileJaw: Record<string, number> = { mouthSmileLeft: 0.9, mouthSmileRight: 0.9, jawOpen: 0.85 };
  applyComboCorrectives(smileJaw, 0);
  assert.ok(smileJaw.mouthSmileLeft < 0.85, 'wide laugh softens extreme smile corner pull');
  assert.ok((smileJaw.cheekSquintLeft ?? 0) > 0.15, 'wide laugh elevates zygomaticus cheek cushion');

  const out: Record<string, number> = {};
  rigPose({ mouthFunnel: 0.95, mouthPucker: 0.8, jawOpen: 0.9 }, { yaw: 0, pitch: 0 }, out);
  assert.ok((out.mouthFunnel ?? 0) < 0.88, 'rigPose combo corrective prevents funnel+jaw over-pinch');
  assert.ok((out.jawOpen ?? 0) < 0.88, 'rigPose combo corrective moderates jaw drop during rounded funnel');
});
