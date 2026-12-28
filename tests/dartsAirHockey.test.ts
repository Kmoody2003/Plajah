import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOARD_SPEC,
  WEDGE_ORDER,
  applyDartThrow,
  createDartsMatch,
  createSeededRng,
  distanceToSpiderWire,
  parseBedLabel,
  planAiDartThrow,
  scoreBoardHit,
  simulateDartThrow,
  suggestCheckout,
  targetPointForBed,
} from '../playkit/physics/darts';

import {
  AIR_HOCKEY_SPEC,
  clampMalletPosition,
  computeAirHockeyAiTarget,
  createAiMemory,
  createAirHockeyMatch,
  dropPuck,
  predictPuckXAtZ,
  setMalletTarget,
  stepAirHockey,
} from '../playkit/physics/airHockey';

// ============================================================================
// 1. DARTS TESTS
// ============================================================================

test('Darts: exact wedge angle & ring scoring (T20, D16, Bull, Outer Bull, Miss, cardinal wedges)', () => {
  const t20 = targetPointForBed(20, 3);
  const hitT20 = scoreBoardHit(t20.x, t20.y);
  assert.equal(hitT20.score, 60);
  assert.equal(hitT20.ring, 'triple');
  assert.equal(hitT20.sector, 20);
  assert.equal(hitT20.multiplier, 3);
  assert.equal(hitT20.label, 'T20');

  const d16 = targetPointForBed(16, 2);
  const hitD16 = scoreBoardHit(d16.x, d16.y);
  assert.equal(hitD16.score, 32);
  assert.equal(hitD16.ring, 'double');
  assert.equal(hitD16.sector, 16);
  assert.equal(hitD16.isDouble, true);
  assert.equal(hitD16.label, 'D16');

  const hitBull = scoreBoardHit(0, 0);
  assert.equal(hitBull.score, 50);
  assert.equal(hitBull.ring, 'innerBull');
  assert.equal(hitBull.isDouble, true);
  assert.equal(hitBull.label, 'Bull');

  const hitOuterBull = scoreBoardHit(0, 0.011);
  assert.equal(hitOuterBull.score, 25);
  assert.equal(hitOuterBull.ring, 'outerBull');
  assert.equal(hitOuterBull.isDouble, false);

  const hitOuterMiss = scoreBoardHit(0.195, 0);
  assert.equal(hitOuterMiss.score, 0);
  assert.equal(hitOuterMiss.ring, 'outerMiss');

  const hitFarMiss = scoreBoardHit(0.3, 0.1);
  assert.equal(hitFarMiss.score, 0);
  assert.equal(hitFarMiss.ring, 'miss');

  // Verify authentic clockwise cardinal wedges: 12 o'clock = 20, 3 = 6, 6 = 3, 9 = 11
  assert.equal(scoreBoardHit(0, 0.135).sector, 20);
  assert.equal(scoreBoardHit(0.135, 0).sector, 6);
  assert.equal(scoreBoardHit(0, -0.135).sector, 3);
  assert.equal(scoreBoardHit(-0.135, 0).sector, 11);
  assert.equal(WEDGE_ORDER.length, 20);
});

test('Darts: 501 Double-Out bust rules & legal double win', () => {
  const m = createDartsMatch({
    mode: '501',
    playerNames: ['You', 'Otis'],
    doubleOut: true,
    legsToWin: 1,
  });

  // Set player 0 to 40 remaining at turn start
  m.players[0].score = 40;
  m.turnStartScore = 40;

  // Hitting Single 20 -> 20 left, then Single 19 -> leaves 1 (BUST!)
  const s20 = scoreBoardHit(targetPointForBed(20, 1).x, targetPointForBed(20, 1).y);
  const out1 = applyDartThrow(m, s20);
  assert.equal(out1.busted, false);
  assert.equal(m.players[0].score, 20);

  const s19 = scoreBoardHit(targetPointForBed(19, 1).x, targetPointForBed(19, 1).y);
  const outBust = applyDartThrow(m, s19);
  assert.equal(outBust.busted, true);
  assert.equal(outBust.visitEnded, true);
  assert.equal(m.players[0].score, 40, 'Score must revert to turnStartScore on bust');
  assert.equal(m.currentPlayer, 1, 'Turn advances to opponent after bust');

  // Skip Otis's 3 misses to return to player 0
  const miss = scoreBoardHit(0.21, 0);
  applyDartThrow(m, miss);
  applyDartThrow(m, miss);
  applyDartThrow(m, miss);
  assert.equal(m.currentPlayer, 0);

  // Hitting Single 20 twice to reach 0 without a double -> BUST!
  applyDartThrow(m, s20);
  const outNonDoubleZero = applyDartThrow(m, s20);
  assert.equal(outNonDoubleZero.busted, true);
  assert.equal(m.players[0].score, 40);

  // Return to player 0 and hit D20 for exact Double-Out win!
  applyDartThrow(m, miss);
  applyDartThrow(m, miss);
  applyDartThrow(m, miss);

  const d20 = scoreBoardHit(targetPointForBed(20, 2).x, targetPointForBed(20, 2).y);
  const outWin = applyDartThrow(m, d20);
  assert.equal(outWin.busted, false);
  assert.equal(outWin.wonLeg, true);
  assert.equal(outWin.wonMatch, true);
  assert.equal(m.players[0].score, 0);
  assert.equal(m.phase, 'matchOver');
  assert.equal(m.winner, 0);
});

test('Darts: Checkout Suggester handles pro finishes & bogey numbers accurately', () => {
  assert.deepEqual(suggestCheckout(170, 3, true), ['T20', 'T20', 'Bull']);
  assert.deepEqual(suggestCheckout(40, 1, true), ['D20']);
  assert.deepEqual(suggestCheckout(50, 1, true), ['Bull']);
  assert.equal(suggestCheckout(169, 3, true), null);
  assert.equal(suggestCheckout(159, 3, true), null);
  assert.equal(suggestCheckout(1, 3, true), null);
  assert.equal(suggestCheckout(99, 2, true), null);

  // Verify 121 checkout sums to 121 and finishes on a valid double
  const co121 = suggestCheckout(121, 3, true);
  assert.ok(co121 && co121.length <= 3, '121 must have a valid 3-dart checkout');
  let sum = 0;
  for (let i = 0; i < co121.length; i++) {
    const bed = parseBedLabel(co121[i]);
    assert.ok(bed, `Valid bed label: ${co121[i]}`);
    const pts = bed.sector === 25 ? (bed.multiplier === 2 ? 50 : 25) : bed.sector * bed.multiplier;
    sum += pts;
    if (i === co121.length - 1) {
      assert.equal(bed.multiplier, 2, 'Final dart of Double-Out checkout must be a double or Bull');
    }
  }
  assert.equal(sum, 121);
});

test('Darts: Cricket 3-mark closing, scoring on unclosed numbers, and win condition', () => {
  const m = createDartsMatch({
    mode: 'cricket',
    playerNames: ['You', 'Carmen'],
    legsToWin: 1,
  });

  const t20 = scoreBoardHit(targetPointForBed(20, 3).x, targetPointForBed(20, 3).y);
  // First T20 gives 3 marks (closes 20), 0 points
  const r1 = applyDartThrow(m, t20);
  assert.equal(m.players[0].cricketMarks[20], 3);
  assert.equal(r1.pointsScored, 0);
  assert.equal(m.players[0].score, 0);

  // Second T20 while Carmen hasn't closed 20 -> scores 60 points!
  const r2 = applyDartThrow(m, t20);
  assert.equal(r2.pointsScored, 60);
  assert.equal(m.players[0].score, 60);

  // Third dart miss to pass turn to Carmen
  applyDartThrow(m, scoreBoardHit(0.21, 0));
  assert.equal(m.currentPlayer, 1);

  // Carmen hits T20 to close 20
  applyDartThrow(m, t20);
  assert.equal(m.players[1].cricketMarks[20], 3);
  applyDartThrow(m, scoreBoardHit(0.21, 0));
  applyDartThrow(m, scoreBoardHit(0.21, 0));

  // Now You hit T20 again: both closed -> 0 points!
  const rClosed = applyDartThrow(m, t20);
  assert.equal(rClosed.pointsScored, 0);
  assert.equal(m.players[0].score, 60);

  // Close remaining numbers 19, 18, 17, 16, 15, Bull to verify win
  for (const num of [19, 18, 17, 16, 15] as const) {
    m.players[0].cricketMarks[num] = 3;
  }
  m.players[0].cricketMarks[25] = 1;
  const bull = scoreBoardHit(0, 0);
  const winOut = applyDartThrow(m, bull);
  assert.equal(m.players[0].cricketMarks[25], 3);
  assert.equal(winOut.wonMatch, true);
  assert.equal(m.winner, 0);
});

test('Darts: 3D ballistic landing accuracy, velocity pitch alignment, wire proximity & AI scatter', () => {
  const targets = [
    { label: 'T20', pt: targetPointForBed(20, 3), expectedScore: 60 },
    { label: 'D16', pt: targetPointForBed(16, 2), expectedScore: 32 },
    { label: 'Bull', pt: targetPointForBed(25, 2), expectedScore: 50 },
  ];

  for (const t of targets) {
    const res = simulateDartThrow({
      aimX: t.pt.x,
      aimY: t.pt.y,
      releaseError: 0,
      allowWireEffects: false,
    });
    assert.equal(res.releasePos.z, BOARD_SPEC.ocheDistance);
    const errMm = Math.hypot(res.hit.x - t.pt.x, res.hit.y - t.pt.y) * 1000;
    assert.ok(errMm < 0.5, `${t.label} landing error ${errMm.toFixed(3)} mm should be < 0.5 mm`);
    assert.equal(res.hit.score, t.expectedScore);
    assert.ok(res.flightTime > 0.08 && res.flightTime < 0.35);
    assert.ok(res.samples.length >= 10);
    // Gravity causes downward arc near arrival: final pitch should be slightly below initial pitch
    assert.ok(res.samples[res.samples.length - 1].pitch < res.samples[0].pitch);
  }

  // Wire proximity check within 1.0 mm of doubleOuter wire (0.170 m)
  const w = distanceToSpiderWire(0, BOARD_SPEC.doubleOuter + 0.0004);
  assert.ok(w.distance <= BOARD_SPEC.wireTolerance);

  // AI dispersion check: Deacon's scatter should be much tighter than Junie's
  const m = createDartsMatch({ mode: '501', playerNames: ['You', 'Bot'] });
  m.currentPlayer = 1;
  const rng1 = createSeededRng(101);
  const rng2 = createSeededRng(101);
  let junieSum = 0;
  let deaconSum = 0;
  for (let i = 0; i < 60; i++) {
    const pj = planAiDartThrow(m, 1.0, 0.35, rng1);
    const pd = planAiDartThrow(m, 0.14, 0.76, rng2);
    junieSum += Math.hypot(pj.scatterX, pj.scatterY);
    deaconSum += Math.hypot(pd.scatterX, pd.scatterY);
  }
  assert.ok(deaconSum < junieSum * 0.35, 'Deacon must have significantly tighter scatter than Junie');
});

// ============================================================================
// 2. AIR HOCKEY TESTS
// ============================================================================

test('Air Hockey: mallet-to-puck velocity transfer (slap shot vs soft block)', () => {
  const s = createAirHockeyMatch({ mode: 'first7' });
  // Move opponent mallet aside so the slap shot glides uninterrupted
  s.mallets[1].x = 0.42;
  s.mallets[1].z = -0.85;
  setMalletTarget(s, 1, 0.42, -0.85);

  dropPuck(s, 0, 0, 0); // Puck stationary at (0, 0.36)
  // Place Player 0 mallet just behind puck and drive rapidly forward (-Z)
  s.mallets[0].x = 0;
  s.mallets[0].z = 0.52;
  setMalletTarget(s, 0, 0, 0.15);

  let hitMallet = false;
  let postImpactVz = 0;
  for (let i = 0; i < 12; i++) {
    const evs = stepAirHockey(s, 1 / 60);
    if (evs.some((e) => e.kind === 'mallet' && e.side === 0)) {
      hitMallet = true;
      postImpactVz = s.puck.vz;
      break;
    }
  }

  assert.equal(hitMallet, true, 'Mallet must collide with puck');
  assert.ok(postImpactVz < -2.2, `Slap shot should propel puck strongly toward -Z (got vz=${postImpactVz.toFixed(2)})`);
  assert.equal(s.puck.lastTouch, 0);

  // Soft stationary block: incoming puck at +2.0 m/s rebounds below incoming speed (energy conserved)
  const sBlock = createAirHockeyMatch({ mode: 'first7' });
  sBlock.mallets[0].x = 0;
  sBlock.mallets[0].z = 0.60;
  setMalletTarget(sBlock, 0, 0, 0.60);
  sBlock.puck.x = 0;
  sBlock.puck.z = 0.42;
  sBlock.puck.vx = 0;
  sBlock.puck.vz = 2.0;
  for (let i = 0; i < 15; i++) {
    const evs = stepAirHockey(sBlock, 1 / 60);
    if (evs.some((e) => e.kind === 'mallet' && e.side === 0)) break;
  }
  assert.ok(sBlock.puck.vz < -0.5 && Math.abs(sBlock.puck.vz) <= 2.05, 'Stationary block rebounds cleanly without phantom energy');
});

test('Air Hockey: high-speed rail reflection with zero tunneling', () => {
  const s = createAirHockeyMatch({ mode: 'first7' });
  // Move mallets out of center path
  s.mallets[0].x = 0.42;
  s.mallets[0].z = 0.92;
  setMalletTarget(s, 0, 0.42, 0.92);
  s.mallets[1].x = -0.42;
  s.mallets[1].z = -0.92;
  setMalletTarget(s, 1, -0.42, -0.92);

  // Fire puck at extreme lateral speed (18 m/s X, 0.35 m/s Z) well above normal play
  s.puck.x = 0;
  s.puck.z = 0;
  s.puck.vx = 18.0;
  s.puck.vz = 0.35;
  s.puck.active = true;

  let wallHits = 0;
  const maxX = AIR_HOCKEY_SPEC.halfWidth - AIR_HOCKEY_SPEC.puckRadius + 1e-4;
  for (let frame = 0; frame < 90; frame++) {
    const evs = stepAirHockey(s, 1 / 60);
    for (const e of evs) {
      if (e.kind === 'wall') wallHits++;
    }
    assert.equal(s.puck.active, true, 'Puck should stay active in center corridor');
    assert.ok(
      Math.abs(s.puck.x) <= maxX,
      `Puck tunneled through side rail at frame ${frame}: x=${s.puck.x}`,
    );
  }
  assert.ok(wallHits >= 10, `Expected many crisp rail reflections with zero tunneling (got ${wallHits})`);
});

test('Air Hockey: mallet center-line & side-wall clamping', () => {
  const S = AIR_HOCKEY_SPEC;
  // Player 0 tries to cross center ice into -Z and past right wall
  const p0 = clampMalletPosition(0, 1.5, -0.6);
  assert.equal(p0.x, S.halfWidth - S.malletRadius);
  assert.ok(p0.z >= S.malletRadius + S.centerClearance, 'Player 0 cannot cross center line');

  // Player 1 tries to cross center ice into +Z and past left wall
  const p1 = clampMalletPosition(1, -1.5, 0.6);
  assert.equal(p1.x, -(S.halfWidth - S.malletRadius));
  assert.ok(p1.z <= -(S.malletRadius + S.centerClearance), 'Player 1 cannot cross center line');

  // Also test through setMalletTarget + stepAirHockey
  const s = createAirHockeyMatch({ mode: 'first7' });
  setMalletTarget(s, 0, 0, -0.9);
  setMalletTarget(s, 1, 0, 0.9);
  for (let i = 0; i < 30; i++) stepAirHockey(s, 1 / 60);
  assert.ok(s.mallets[0].z >= S.malletRadius + S.centerClearance - 1e-6);
  assert.ok(s.mallets[1].z <= -(S.malletRadius + S.centerClearance) + 1e-6);
});

test('Air Hockey: goal slot detection, bank-shot scoring, end-rail rebound, and AI bank prediction', () => {
  const s = createAirHockeyMatch({ mode: 'first7' });
  // Park opponent mallet far from goal mouth
  s.mallets[1].x = 0.42;
  s.mallets[1].z = -0.7;
  setMalletTarget(s, 1, 0.42, -0.7);

  // 1. Shot aimed outside goal mouth (x = 0.30) must rebound off top end rail, NOT score
  s.puck.x = 0.3;
  s.puck.z = -0.8;
  s.puck.vx = 0;
  s.puck.vz = -4.5;
  s.puck.lastTouch = 0;
  s.puck.active = true;

  let scoredOffWall = false;
  for (let i = 0; i < 15; i++) {
    const evs = stepAirHockey(s, 1 / 60);
    if (evs.some((e) => e.kind === 'goal')) scoredOffWall = true;
  }
  assert.equal(scoredOffWall, false, 'Shot outside goal slot width must rebound');
  assert.ok(s.puck.vz > 0, 'Puck should bounce back toward +Z');

  // 2. Bank shot off left rail aimed squarely into center of Goal 1 (z < -halfLength, x ≈ 0)
  s.puck.x = -0.35;
  s.puck.z = -0.25;
  s.puck.vx = -3.37;
  s.puck.vz = -4.0;
  s.puck.lastTouch = 0;
  s.puck.railBouncesSinceTouch = 0;
  s.puck.active = true;

  let goalEvent: { scorer: 0 | 1; bankShot: boolean } | null = null;
  for (let i = 0; i < 40; i++) {
    const evs = stepAirHockey(s, 1 / 60);
    const g = evs.find((e) => e.kind === 'goal');
    if (g && g.kind === 'goal') {
      goalEvent = { scorer: g.scorer, bankShot: g.bankShot };
      break;
    }
  }
  assert.ok(goalEvent, 'Bank shot into goal mouth must register a goal');
  assert.equal(goalEvent.scorer, 0);
  assert.equal(goalEvent.bankShot, true);
  assert.equal(s.scores[0], 1);
  assert.equal(s.bankGoals[0], 1);

  // 3. Bank angle predictor & AI target stays strictly in Player 1 legal half
  const pred = predictPuckXAtZ(0.4, 0, 2.0, -4.0, -0.8);
  assert.ok(pred >= -AIR_HOCKEY_SPEC.halfWidth && pred <= AIR_HOCKEY_SPEC.halfWidth);
  const mem = createAiMemory();
  const aiTarget = computeAirHockeyAiTarget(
    s,
    { skill: 0.94, errorSpread: 0.14, reactionSec: 0.1, nerve: 0.76 },
    mem,
    1 / 60,
  );
  assert.ok(aiTarget.z < 0, 'AI mallet target must stay on opponent half');
});
