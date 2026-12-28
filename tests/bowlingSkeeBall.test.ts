import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOWLING_LANE,
  POCKET_STRIKE_RELEASE,
  chooseAiBowlingRelease,
  computeBowlingPreviewPath,
  createPinRack,
  laneGripAtZ,
  scoreFrames,
  simulateBowlingRoll,
} from '../playkit/physics/bowling';

import {
  SKEE_LANE,
  SKEE_POCKETS,
  applySkeeScore,
  chooseAiSkeeThrow,
  createSkeeMatch,
  rampProfile,
  simulateSkeeThrow,
  solveSkeeThrowForPocket,
} from '../playkit/physics/skeeBall';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('Bowling Physics & 10-Frame Scoring', () => {
  it('scores a 300 perfect game (12 consecutive strikes)', () => {
    const rolls = Array(12).fill(10);
    const sb = scoreFrames(rolls);
    assert.equal(sb.isGameOver, true);
    assert.equal(sb.totalScore, 300);
    assert.equal(sb.frames.length, 10);
    assert.equal(sb.frames[0].cumulative, 30);
    assert.equal(sb.frames[8].cumulative, 270);
    assert.equal(sb.frames[9].cumulative, 300);
    assert.deepEqual(sb.frames[9].symbols, ['X', 'X', 'X']);
  });

  it('scores an all-spare game (21 rolls of 5 = 150)', () => {
    const rolls = Array(21).fill(5);
    const sb = scoreFrames(rolls);
    assert.equal(sb.isGameOver, true);
    assert.equal(sb.totalScore, 150);
    assert.equal(sb.frames[0].isSpare, true);
    assert.equal(sb.frames[0].cumulative, 15);
    assert.deepEqual(sb.frames[9].symbols, ['5', '/', '5']);
  });

  it('scores open frames and 10th-frame bonus combinations accurately', () => {
    // 9 frames of [9, 0] (= 81), then 10th frame [7, 3, 10] (+20 = 101)
    const rolls = [...Array.from({ length: 9 }, () => [9, 0]).flat(), 7, 3, 10];
    const sb = scoreFrames(rolls);
    assert.equal(sb.isGameOver, true);
    assert.equal(sb.totalScore, 101);
    assert.deepEqual(sb.frames[9].symbols, ['7', '/', 'X']);

    // 10th frame open [4, 3] ends after 2 rolls with no 3rd roll
    const openRolls = [...Array.from({ length: 9 }, () => [4, 3]).flat(), 4, 3];
    const openSb = scoreFrames(openRolls);
    assert.equal(openSb.isGameOver, true);
    assert.equal(openSb.totalScore, 70);
    assert.equal(openSb.frames[9].rolls.length, 2);

    // Mid-game 10th frame after strike requires full rack reset for ball 2
    const mid10 = [...Array.from({ length: 9 }, () => [5, 0]).flat(), 10];
    const midSb = scoreFrames(mid10);
    assert.equal(midSb.isGameOver, false);
    assert.equal(midSb.currentFrame, 9);
    assert.equal(midSb.rollInFrame, 1);
    assert.equal(midSb.needsFullReset, true);
    assert.equal(midSb.pinsRemaining, 10);
  });

  it('exhibits low lateral curve in the oil zone and pronounced hook divergence on the dry backend', () => {
    assert.ok(laneGripAtZ(-4.0) < 0.1, 'oil zone should have low lateral friction');
    assert.ok(laneGripAtZ(-15.5) > 0.9, 'dry backend should have high lateral friction');

    const straight = simulateBowlingRoll({ startX: 0.18, aimAngle: 0, speed: 8.0, hook: 0 });
    const hooked = simulateBowlingRoll({ startX: 0.18, aimAngle: 0, speed: 8.0, hook: -0.8 });

    const sampleAtZ = (path: typeof straight.ballPath, targetZ: number) =>
      path.reduce((best, p) => (Math.abs(p.z - targetZ) < Math.abs(best.z - targetZ) ? p : best));

    const oilStraight = sampleAtZ(straight.ballPath, -9.0);
    const oilHooked = sampleAtZ(hooked.ballPath, -9.0);
    const dryStraight = sampleAtZ(straight.ballPath, -18.0);
    const dryHooked = sampleAtZ(hooked.ballPath, -18.0);

    const oilDiv = Math.abs(oilHooked.x - oilStraight.x);
    const dryDiv = Math.abs(dryHooked.x - dryStraight.x);

    assert.ok(oilDiv < 0.08, `expected modest drift on oil (<0.08m), got ${oilDiv.toFixed(4)}m`);
    assert.ok(
      dryDiv > oilDiv * 3.0 && dryDiv > 0.2,
      `expected strong backend hook divergence (>0.20m and >3x oil drift), got dry=${dryDiv.toFixed(4)}m vs oil=${oilDiv.toFixed(4)}m`,
    );
    assert.ok(dryHooked.x < dryStraight.x, 'negative hook should curve left (-X)');
  });

  it('captures gutter balls smoothly when |x| > 0.525 without knocking pins', () => {
    const res = simulateBowlingRoll({ startX: 0.42, aimAngle: 0.06, speed: 7.5, hook: 0.35 });
    assert.equal(res.gutter, true);
    assert.equal(res.knockedCount, 0);
    assert.equal(res.standingIds.length, 10);
    assert.ok(res.events.some((e) => e.kind === 'gutter'));
  });

  it('produces multi-pin strike scatter when hooking cleanly into the 1-3 pocket', () => {
    const rack = createPinRack();
    assert.equal(rack.length, 10);
    assert.equal(rack[0].x, 0);
    assert.equal(rack[0].z, BOWLING_LANE.headPinZ);

    const res = simulateBowlingRoll(POCKET_STRIKE_RELEASE);
    assert.equal(res.gutter, false);
    assert.ok(res.pinHitCount >= 2, `expected ball to impact multiple pins, got ${res.pinHitCount}`);
    assert.equal(
      res.knockedCount,
      10,
      `expected 1-3 pocket release to strike all 10 pins, knocked ${res.knockedCount} (standing: ${res.standingIds.join(',')})`,
    );
  });

  it('provides preview trajectory and sensible AI releases for full rack and spare leaves', () => {
    const preview = computeBowlingPreviewPath(POCKET_STRIKE_RELEASE);
    assert.ok(preview.length > 20);
    assert.equal(preview.at(-1)!.gutter, false);

    const rng = seededRng(42);
    const aiFirst = chooseAiBowlingRelease([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { skill: 0.94, errorSpread: 0.14, nerve: 0.76 }, rng);
    assert.ok(aiFirst.hook < -0.25, 'skilled AI should hook on first ball');

    const aiSpare10 = chooseAiBowlingRelease([10], { skill: 0.94, errorSpread: 0.14, nerve: 0.76 }, rng);
    assert.ok(aiSpare10.startX < 0, 'cross-lane spare shot at 10-pin should start on left side');
    assert.ok(aiSpare10.aimAngle > 0, 'cross-lane spare shot at 10-pin should angle right toward +X');
  });
});

describe('Skee-Ball Physics & Match Progression', () => {
  it('launches ball cleanly off curved wooden ramp into parabolic airborne flight', () => {
    const r0 = rampProfile(SKEE_LANE.rampStartZ);
    const r1 = rampProfile(SKEE_LANE.rampEndZ);
    assert.equal(r0.y, 0);
    assert.ok(r1.y > 0.13 && r1.slope > 0.7, 'ramp lip should elevate and pitch upward');

    const shot = solveSkeeThrowForPocket('50');
    const res = simulateSkeeThrow(shot);
    assert.equal(res.reachedAirborne, true);
    assert.ok(res.maxApexY > SKEE_LANE.rampHeight + 0.35, `expected clear parabolic arc apex, got ${res.maxApexY.toFixed(3)}m`);
    assert.ok(res.events.some((e) => e.kind === 'launch'));
  });

  it('rebounds cleanly off the brass side walls for bank shots', () => {
    const bankRes = simulateSkeeThrow({
      startX: -0.2,
      aimAngle: 0.24,
      speed: 5.5,
    });
    assert.equal(bankRes.banked, true, 'steep cross-lane throw should bank off side rail');
    assert.ok(bankRes.events.some((e) => e.kind === 'bank'));
    assert.ok(bankRes.points >= 10, `banked ball should still reach board and score, got ${bankRes.points}`);
  });

  it('accurately scores concentric center pockets (10..50) and corner 100-point pockets', () => {
    assert.equal(SKEE_POCKETS.length, 6);

    const targets: Array<{ id: '100L' | '100R' | '50' | '40' | '30' | '20'; expected: number }> = [
      { id: '100L', expected: 100 },
      { id: '100R', expected: 100 },
      { id: '50', expected: 50 },
      { id: '40', expected: 40 },
      { id: '30', expected: 30 },
      { id: '20', expected: 20 },
    ];

    for (const t of targets) {
      const solved = solveSkeeThrowForPocket(t.id);
      const res = simulateSkeeThrow(solved);
      assert.equal(
        res.points,
        t.expected,
        `solved throw for ${t.id} expected ${t.expected} pts, landed in ${res.pocketId} (${res.points} pts)`,
      );
    }

    // Gentle low-speed roll that clears ramp lands in outer 10 apron
    const lowRes = simulateSkeeThrow({ startX: 0.22, aimAngle: 0, speed: 3.1 });
    assert.equal(lowRes.points, 10, `expected soft edge roll to drop in 10 apron, got ${lowRes.points}`);
  });

  it('progresses classic 9-ball match and high-roller double-100 shootout cleanly', () => {
    const match = createSkeeMatch('classic', true);
    assert.equal(match.ballsPerPlayer, 9);
    assert.equal(match.turn, 0);

    // 3 balls per frame alternating between P0 and P1 (18 total throws)
    for (let i = 0; i < 18; i++) {
      const shooter = match.turn;
      const pts = shooter === 0 ? 50 : 30;
      const { awarded, switchedTurn } = applySkeeScore(match, pts);
      assert.equal(awarded, pts);
      if (i % 3 === 2 && i < 17) {
        assert.equal(switchedTurn, true);
      }
    }
    assert.equal(match.isOver, true);
    assert.equal(match.scores[0], 450);
    assert.equal(match.scores[1], 270);
    assert.equal(match.winner, 0);

    // High-Roller Shootout: 5 balls, 100s worth double (200)
    const hr = createSkeeMatch('highroller', false);
    const { awarded } = applySkeeScore(hr, 100);
    assert.equal(awarded, 200);
    assert.equal(hr.scores[0], 200);

    // AI throw smoke test
    const rng = seededRng(77);
    const aiThrow = chooseAiSkeeThrow({ skill: 0.9, errorSpread: 0.14, nerve: 0.8 }, 'classic', rng);
    const aiRes = simulateSkeeThrow(aiThrow);
    assert.ok(aiRes.points >= 10, `expected skilled AI to score on board, got ${aiRes.points}`);
  });
});
