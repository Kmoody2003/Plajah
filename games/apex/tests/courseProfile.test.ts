import test from 'node:test';
import assert from 'node:assert/strict';
import { designClosedProfile, polishedProfile } from '../src/courseProfile';

// a 3.6 km loop (a circle of 6 m chords) over rolling ground with the 12 m height grid's ripple on it
const N = 600, R = (N * 6) / (2 * Math.PI);
const P = Array.from({ length: N }, (_, i) => ({ x: R * Math.cos((2 * Math.PI * i) / N), z: R * Math.sin((2 * Math.PI * i) / N) }));
const landAt = (i: number): number => 20 + 6 * Math.sin((2 * Math.PI * i) / N * 3);
const ripple = (i: number): number => 0.35 * Math.sin(i * 1.7) + 0.2 * Math.sin(i * 2.9 + 1);
const ground = (x: number, z: number): number => { const a = Math.atan2(z, x), i = ((a / (2 * Math.PI)) * N + N) % N; return landAt(i) + ripple(i); };
const curv = (y: number[]): number[] => y.map((_, i) => Math.abs(y[(i + 1) % N] - 2 * y[i] + y[(i - 1 + N) % N]) / 36);
const grade = (y: number[]): number[] => y.map((_, i) => Math.abs(y[(i + 1) % N] - y[i]) / 6);

test('the smoothing spline rides over the grid ripple and keeps the land', () => {
  const data = P.map((p) => ground(p.x, p.z));
  const y = designClosedProfile(P, data, [], { lambda: 1.2e5 });
  const rippleLeft = y.map((v, i) => Math.abs(v - landAt(i)));
  assert.ok(Math.max(...rippleLeft) < 0.12, `ripple left ${Math.max(...rippleLeft)}`);       // 0.55 m of ripple in the data
  assert.ok(Math.max(...curv(y)) < 0.002, `curvature ${Math.max(...curv(y))}`);
});

test('bridge and underpass levels hold, the floor holds, the ramps are vertical curves', () => {
  const at = (i: number): number[] => [P[i].x, P[i].z];
  const g = (i: number): number => ground(P[i].x, P[i].z);
  const feats = [
    { kind: 'bridge' as const, at: at(100), clear: 7.5, ramp: 150 },
    { kind: 'underpass' as const, at: at(400), clear: 6.8, ramp: 170 },
  ];
  const lifted = (x: number, z: number): number => Math.max(ground(x, z), 0) - (Math.hypot(x - P[250].x, z - P[250].z) < 40 ? 30 : 0);   // a gully to bridge
  const { ys, levels } = polishedProfile(P, feats, lifted);
  assert.ok(ys[100] >= levels[0] + 7.5 + 1.3 - 1e-6, 'bridge deck clears the rail');
  for (let i = 97; i <= 103; i++) assert.ok(ys[i] >= levels[0] + 8.8 - 1e-6);
  for (let i = 397; i <= 403; i++) assert.ok(ys[i] <= levels[1] - 6.8 - 1.4 + 1e-6, 'underpass floor under the rail');
  assert.ok(Math.min(...ys) >= 3.6 - 1e-6, 'never under the water level');
  assert.ok(ys[250] > g(250) - 30 + 10, 'the gully is bridged, not dived into');
  assert.ok(Math.max(...grade(ys)) < 0.11, `grade ${Math.max(...grade(ys))}`);
  assert.ok(Math.max(...curv(ys)) < 0.006, `curvature ${Math.max(...curv(ys))}`);
});
