import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayEnvTrack, ReplayTrack, REPLAY_HZ, STRIDE, type ReplayRecordFrame } from '../src/replayTrack';
import { REPLAY_FLAG_DISCONTINUITY } from '../src/replayDirector';
import { makeBarrierQuery } from '../src/barrierLine';
import { isSegmentClear3D, solveStaticRigAnchor, towerLift, type DirectorWorld, type ReplaySample } from '../src/replayDirector';

/** a car on a gentle S-bend at 30 m/s, with the suspension breathing; t in seconds */
function poseAt(t: number): ReplayRecordFrame {
  const x = 30 * t, z = 6 * Math.sin(t * 0.8);
  const yaw = Math.atan2(30, 6 * 0.8 * Math.cos(t * 0.8));
  return {
    t, x, y: 0.4 + 0.05 * Math.sin(t * 2), z, yaw, pitch: 0.02 * Math.sin(t * 3), roll: 0.03 * Math.cos(t * 2.5),
    speed: 30, steerAngle: 0.1 * Math.cos(t * 0.8), brake: 0, wetNight: 0, latSpeed: 0,
    wheelComp: [0.02 * Math.sin(t * 7), 0.03 * Math.cos(t * 5), -0.01 + 0.04 * Math.sin(t * 3), 0.05 * Math.sin(t * 4 + 1)],
  };
}

/** records poseAt over `secs` with a jittery frame time (8-70 ms, a hitch every so often) */
function recordJittery(tr: ReplayTrack, secs: number, seed = 7): void {
  let r = seed, t = 0;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  while (t < secs) {
    tr.record(poseAt(t), [{ ...poseAt(t), z: poseAt(t).z + 4, wheelComp: [0.01, 0.02, 0.03, 0.04] }]);
    t += rnd() < 0.05 ? 0.07 : 0.008 + rnd() * 0.03;
  }
}

test('recording is resampled onto a fixed 60 Hz grid whatever the frame time was', () => {
  const tr = new ReplayTrack();
  recordJittery(tr, 6);
  assert.ok(tr.n > 6 * REPLAY_HZ - 5 && tr.n < 6 * REPLAY_HZ + 5, `frames ${tr.n}`);
  for (let i = 1; i < tr.n; i++) {
    const dt = tr.frameTime(i) - tr.frameTime(i - 1);
    assert.ok(Math.abs(dt - 1 / REPLAY_HZ) < 2e-4, `frame ${i} dt ${dt}`);
  }
});

test('sampling is smooth: no velocity steps along the path at 240 Hz playback', () => {
  const tr = new ReplayTrack();
  recordJittery(tr, 6);
  const dt = 1 / 240;
  let prevV = -1, worstJerk = 0;
  for (let t = 0.2; t < tr.length - 0.2; t += dt) {
    const a = tr.sampleAt(t), b = tr.sampleAt(t + dt);
    const v = Math.hypot(b.x - a.x, b.z - a.z) / dt;
    if (prevV >= 0) worstJerk = Math.max(worstJerk, Math.abs(v - prevV));
    prevV = v;
    // the sample stays on the true path (resampling + Hermite error, cm)
    const truth = poseAt(tr.startTime + t);
    assert.ok(Math.hypot(a.x - truth.x, a.z - truth.z) < 0.03, `off path at ${t}`);
  }
  // speed changes by well under 1 m/s between consecutive 4 ms steps (a 60 Hz linear/filtered playback stepped several m/s)
  assert.ok(worstJerk < 0.5, `speed step ${worstJerk}`);
});

test('sampling is monotone: position and time never run backwards, rotation stays continuous', () => {
  const tr = new ReplayTrack();
  recordJittery(tr, 5);
  let px = -Infinity, prevYaw = tr.sampleAt(0).yaw;
  for (let t = 0; t <= tr.length; t += 1 / 500) {
    const s = tr.sampleAt(t);
    assert.ok(s.x >= px - 1e-6, `x went back at ${t}`);
    px = s.x;
    assert.ok(Math.abs(s.yaw - prevYaw) < 0.01, `yaw jump at ${t}`);
    prevYaw = s.yaw;
  }
});

test('wheel compression round-trips through record and playback', () => {
  const tr = new ReplayTrack();
  for (let i = 0; i <= 120; i++) tr.record(poseAt(i / REPLAY_HZ), [{ ...poseAt(i / REPLAY_HZ), wheelComp: [0.01, -0.02, 0.03, 0.04] }]);
  for (const t of [0, 0.25, 0.5 + 1 / 120, 1.9]) {
    const s = tr.sampleAt(t), truth = poseAt(t).wheelComp!;
    assert.ok(s.wheelComp, 'sample carries wheelComp');
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(s.wheelComp![k] - truth[k]) < 2e-3, `wheel ${k} at ${t}: ${s.wheelComp![k]} vs ${truth[k]}`);
  }
  const opp = tr.sampleOpponents(1)[0];
  assert.deepEqual(opp.wheelComp?.map((v) => Math.round(v * 1000) / 1000), [0.01, -0.02, 0.03, 0.04]);
});

test('opponents without a suspension stay without one; a teleport is never interpolated', () => {
  const tr = new ReplayTrack();
  for (let i = 0; i <= 60; i++) {
    if (i === 30) tr.markDiscontinuity();
    const p = poseAt(i / REPLAY_HZ);
    tr.record(i >= 30 ? { ...p, x: p.x + 500 } : p, [{ x: i, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }]);
  }
  assert.equal(tr.sampleOpponents(0.3)[0].wheelComp, null);
  const disc = Array.from({ length: tr.n }, (_, i) => tr.data[i * STRIDE + 15]).findIndex((f) => (f & REPLAY_FLAG_DISCONTINUITY) !== 0);
  assert.ok(disc > 0);
  const tA = tr.frameTime(disc - 1) - tr.startTime, tB = tr.frameTime(disc) - tr.startTime;
  for (let k = 1; k < 10; k++) {
    const s = tr.sampleAt(tA + ((tB - tA) * k) / 10);
    assert.ok(s.x < 100 || s.x > 400, `interpolated across the teleport: ${s.x}`);
  }
});

test('env track: start conditions are the first keyframe, ~1 Hz keys, rewind restores, hour wraps the short way', () => {
  const env = new ReplayEnvTrack(1, new Set([2]), new Map([[0, 24]]));
  // [hour, rain, weatherIdx]: 23.5 h, dry, partly cloudy at the start; the rain comes at 3 s, the clock passes midnight
  const live = { hour: 23.5, rain: 0, wi: 1 };
  for (let t = 0; t <= 8.001; t += 1 / 60) {
    live.hour = (23.5 + t * 0.1) % 24;
    live.rain = t > 3 ? Math.min(1, (t - 3) / 2) : 0;
    live.wi = t > 3 ? 4 : 1;
    env.record(t, () => [live.hour, live.rain, live.wi], env.size === 0);
  }
  assert.ok(env.size >= 8 && env.size <= 10, `keys ${env.size}`);
  const start = env.sampleAt(0)!;
  assert.ok(Math.abs(start[0] - 23.5) < 1e-4 && start[1] === 0 && start[2] === 1, 'rewind = start conditions');
  const later = env.sampleAt(7.5)!;
  assert.ok(later[1] > 0.99 && later[2] === 4);
  const midnight = env.sampleAt(5.5)!;                                   // 24.05 h -> 0.05, never lerped back through noon
  assert.ok(midnight[0] < 0.2 || midnight[0] > 23.9, `hour ${midnight[0]}`);
  // and back to the start again after a playthrough
  assert.ok(Math.abs(env.sampleAt(0)![0] - 23.5) < 1e-4);
});

test('trackside rigs stand on towers above the barrier and never look through it', () => {
  // a straight course along +x, a 0.92 m wall 6.9 m out and a 4.4 m catch fence 3.2 m behind it, flat ground at y = 0
  const P = Array.from({ length: 200 }, (_, i) => ({ x: i * 5 - 500, z: 0 }));
  const q = makeBarrierQuery(P, { offset: 6.9, topAbove: 0.92, fence: { off: 3.2, topAbove: 4.4 }, surfaceY: () => 0 });
  assert.ok(q.at(0, 0)!.off < -6, 'centre is inside');
  assert.ok(Math.abs(q.at(0, 6.9)!.off) < 1e-6, 'barrier line');
  assert.ok(q.at(0, 12)!.off > 4, 'behind it');
  const world: DirectorWorld = { groundY: () => 0, blocked2D: () => false, deckY: () => 0, barrierAt: (x, z) => q.at(x, z) };
  // a camera 2 m up behind the fence cannot see a car on the track (nor one 0.5 m up behind the wall); one on a 7 m tower clears the fence top
  assert.equal(isSegmentClear3D(world, 0, 2, 14, 20, 0.8, 0), false);
  assert.equal(isSegmentClear3D(world, 0, 0.5, 8, 20, 0.8, 0), false);
  assert.equal(isSegmentClear3D(world, 0, 7, 14, 20, 0.8, 0), true);
  const samples: ReplaySample[] = Array.from({ length: 7 }, (_, i) => ({
    t: i * 0.6, x: i * 18 - 40, y: 0.4, z: 0, yaw: Math.PI / 2, pitch: 0, roll: 0, speed: 30, steerAngle: 0, brake: 0, wetNight: 0, latSpeed: 0, rpm: 0, gear: 4, hit: 0, flags: 0,
  }));
  for (const seed of [0, 0.5, 1]) {
    const rig = solveStaticRigAnchor(world, 'trackside', samples, 1, seed);
    assert.ok(rig, 'a rig was found');
    const b = q.at(rig!.start.x, rig!.start.z)!;
    assert.ok(b.off > 0.9, 'behind the barrier, not on the track');
    const tallest = b.off > b.fenceOff! ? b.fenceTop! : b.top;
    assert.ok(rig!.start.y >= tallest + towerLift(seed) - 1e-6, `tower height ${rig!.start.y}`);
    assert.ok(rig!.start.y - tallest <= 4.0 + 1e-6, 'a tower, not a crane');
  }
});

test('slow frames: recording on the physics-step clock (dt capped at 0.05 s) keeps the speed even; the frame clock made a staircase', () => {
  // the live loop: dt up to 0.1 s, but the car physics only advances min(dt, 0.05) per frame
  const run = (clock: (dt: number) => number): number => {
    const tr = new ReplayTrack();
    let x = 0, t = 0, r = 3;
    const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 400; i++) {
      const dt = 0.03 + rnd() * 0.07;                          // a struggling iGPU: 14-33 fps
      x += 24 * Math.min(dt, 0.05);
      t += clock(dt);
      tr.record({ t, x, y: 0.4, z: 0, yaw: Math.PI / 2, pitch: 0, roll: 0, speed: 24, steerAngle: 0, brake: 0, wetNight: 0, latSpeed: 0 });
    }
    let worst = 0;
    for (let i = 2; i < tr.n; i++) {
      const v1 = (tr.data[(i - 1) * STRIDE + 1] - tr.data[(i - 2) * STRIDE + 1]) / (tr.frameTime(i - 1) - tr.frameTime(i - 2));
      const v2 = (tr.data[i * STRIDE + 1] - tr.data[(i - 1) * STRIDE + 1]) / (tr.frameTime(i) - tr.frameTime(i - 1));
      worst = Math.max(worst, Math.abs(v2 - v1));
    }
    return worst;
  };
  const frameClock = run((dt) => dt), physicsClock = run((dt) => Math.min(dt, 0.05));
  assert.ok(frameClock > 5, `the frame clock staircase reproduces (${frameClock})`);
  assert.ok(physicsClock < 0.05, `physics clock is even (${physicsClock})`);
});

test('replay preserves engine load and discrete shifts across an uneven recording', () => {
  const track = new ReplayTrack();
  track.record({ ...poseAt(0), throttle: 0, rpm: 3000, gear: 2 }, []);
  track.record({ ...poseAt(0.1), throttle: 1, rpm: 5000, gear: 3 }, []);
  const s = track.sampleAt(0.025);
  assert.ok(Math.abs((s.throttle ?? -1) - 0.25) < 0.001);
  assert.ok(Math.abs(s.rpm - 3500) < 1);
  assert.equal(s.gear, 2);
  assert.equal(track.sampleAt(0.1).gear, 3);
});

test('long recordings retain the green flag and opponents after compaction', () => {
  const track = new ReplayTrack();
  for (let i=0;i<=70000;i++) {
    const p=poseAt(i/60);
    track.record(p,[{...p,steer:0}]);
  }
  assert.equal(track.startTime,0);
  assert.ok(Math.abs(track.sampleOpponents(400)[0].x-12000)<0.1);
  assert.ok(track.endTime>1166);
  assert.ok(Math.abs(track.sampleAt(400).x-12000)<0.1);
});
