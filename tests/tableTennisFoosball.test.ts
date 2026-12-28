import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyTableBounce,
  awardPoint,
  computeServer,
  createTableTennisState,
  integrateBallSubstep,
  stepTableTennis,
  strikeBall,
  TT_SPEC,
  type BallState,
} from '../playkit/physics/tableTennis';

import {
  createFoosballState,
  FOOS_RODS,
  FOOS_SPEC,
  getFigureZPositions,
  getFootGeometry,
  setRodTargetSlide,
  setRodTilt,
  stepFoosball,
  TEAM_RODS,
  triggerRodKick,
} from '../playkit/physics/foosball';

describe('Table Tennis 3D Physics & ITTF Rules', () => {
  it('Magnus force makes topspin dip sharply, backspin float higher, and sidespin curve laterally', () => {
    const makeBall = (spin: { x: number; y: number; z: number }): BallState => ({
      pos: { x: 0, y: 0.35, z: 1.2 },
      vel: { x: 0, y: 0.9, z: -7.5 }, // moving toward -Z
      spin: { ...spin },
      active: true,
    });

    const flat = makeBall({ x: 0, y: 0, z: 0 });
    const top = makeBall({ x: -320, y: 0, z: 0 }); // topspin for -Z travel
    const back = makeBall({ x: 320, y: 0, z: 0 }); // backspin for -Z travel
    const side = makeBall({ x: 0, y: 260, z: 0 }); // sidespin curving left (-X)

    const dt = 0.002;
    for (let i = 0; i < 140; i++) {
      integrateBallSubstep(flat, dt);
      integrateBallSubstep(top, dt);
      integrateBallSubstep(back, dt);
      integrateBallSubstep(side, dt);
    }

    assert.ok(
      top.pos.y < flat.pos.y - 0.08,
      `Expected topspin (${top.pos.y.toFixed(3)}) to dip well below flat (${flat.pos.y.toFixed(3)})`,
    );
    assert.ok(
      back.pos.y > flat.pos.y + 0.08,
      `Expected backspin (${back.pos.y.toFixed(3)}) to float well above flat (${flat.pos.y.toFixed(3)})`,
    );
    assert.ok(
      side.pos.x < flat.pos.x - 0.06,
      `Expected +Y sidespin (${side.pos.x.toFixed(3)}) to curve laterally left vs flat (${flat.pos.x.toFixed(3)})`,
    );
  });

  it('Table bounce reflects vertically with restitution and couples spin into forward kick vs brake', () => {
    const topBall: BallState = {
      pos: { x: 0, y: TT_SPEC.ballRadius, z: -0.6 },
      vel: { x: 0, y: -3.2, z: -5.8 },
      spin: { x: -380, y: 0, z: 0 }, // heavy topspin moving -Z
      active: true,
    };
    const backBall: BallState = {
      pos: { x: 0, y: TT_SPEC.ballRadius, z: -0.6 },
      vel: { x: 0, y: -3.2, z: -5.8 },
      spin: { x: 380, y: 0, z: 0 }, // heavy backspin moving -Z
      active: true,
    };

    applyTableBounce(topBall);
    applyTableBounce(backBall);

    // Restitution upward velocity check
    assert.ok(Math.abs(topBall.vel.y - 3.2 * TT_SPEC.tableRestitution) < 1e-6);
    assert.ok(Math.abs(backBall.vel.y - 3.2 * TT_SPEC.tableRestitution) < 1e-6);

    // Topspin kicks forward (more negative vz), backspin brakes (less negative vz)
    assert.ok(
      topBall.vel.z < -5.8,
      `Heavy topspin should kick forward beyond -5.8 m/s, got ${topBall.vel.z.toFixed(3)}`,
    );
    assert.ok(
      backBall.vel.z > -5.0,
      `Heavy backspin should brake strongly from -5.8 m/s, got ${backBall.vel.z.toFixed(3)}`,
    );
  });

  it('Net collision blocks low shots and lets grazing net-cord clips trickle over', () => {
    // Low shot straight into the mesh
    const sLow = createTableTennisState({ mode: 'match' });
    sLow.phase = 'rally';
    sLow.lastHitter = 0;
    sLow.ball = {
      pos: { x: 0, y: 0.07, z: 0.14 },
      vel: { x: 0, y: 0, z: -5.2 },
      spin: { x: 0, y: 0, z: 0 },
      active: true,
    };
    const lowEvents = stepTableTennis(sLow, 0.05, null);
    const lowNet = lowEvents.find((e) => e.type === 'net');
    assert.ok(lowNet && lowNet.type === 'net', 'Expected net hit event on low shot');
    assert.equal(lowNet.trickleOver, false, 'Low net shot should rebound, not trickle over');
    assert.ok(sLow.ball.vel.z > 0, 'Ball hitting mesh from +Z should bounce back toward +Z');

    // Grazing top-cord clip
    const sClip = createTableTennisState({ mode: 'match' });
    sClip.phase = 'rally';
    sClip.lastHitter = 0;
    sClip.ball = {
      pos: { x: 0, y: TT_SPEC.netHeight + 0.002, z: 0.12 },
      vel: { x: 0, y: -0.05, z: -4.8 },
      spin: { x: -100, y: 0, z: 0 },
      active: true,
    };
    const clipEvents = stepTableTennis(sClip, 0.05, null);
    const clipNet = clipEvents.find((e) => e.type === 'net');
    assert.ok(clipNet && clipNet.type === 'net', 'Expected net-cord clip event');
    assert.equal(clipNet.trickleOver, true, 'Grazing net cord should trickle over');
    assert.ok(sClip.ball.vel.z < 0, 'Trickle-over ball should continue into opponent half (-Z)');
  });

  it('Enforces 11-point scoring, deuce win-by-2, and official ITTF 2-serve / deuce 1-serve alternation', () => {
    // Service alternation under regular scoring (2 each)
    assert.equal(computeServer([0, 0], 0), 0);
    assert.equal(computeServer([1, 0], 0), 0);
    assert.equal(computeServer([1, 1], 0), 1);
    assert.equal(computeServer([2, 1], 0), 1);
    assert.equal(computeServer([2, 2], 0), 0);
    assert.equal(computeServer([9, 9], 0), 1);
    assert.equal(computeServer([10, 9], 0), 1);

    // At deuce (10-10+), serve alternates every 1 point!
    assert.equal(computeServer([10, 10], 0), 0);
    assert.equal(computeServer([11, 10], 0), 1);
    assert.equal(computeServer([11, 11], 0), 0);
    assert.equal(computeServer([11, 12], 0), 1);

    // Match scoring through deuce
    const st = createTableTennisState({ gamesToWin: 2, pointsToWin: 11, mode: 'match' });
    st.scores = [10, 10];
    st.server = computeServer(st.scores, st.gameInitialServer);

    let evs = awardPoint(st, 0, 'Topspin winner');
    assert.deepEqual(st.scores, [11, 10]);
    assert.deepEqual(st.games, [0, 0], '11-10 must NOT win game at deuce');
    assert.equal(evs.some((e) => e.type === 'game'), false);
    assert.equal(st.server, 1, 'Server must flip every single point at deuce');

    evs = awardPoint(st, 0, 'Smash winner');
    assert.deepEqual(st.games, [1, 0], '12-10 must win the game by 2');
    assert.equal(evs.some((e) => e.type === 'game'), true);
    assert.deepEqual(st.scores, [0, 0], 'New game resets points to 0-0');
    assert.equal(st.gameInitialServer, 1, 'Initial server alternates between games');
    assert.equal(st.server, 1);
  });

  it('Calls a Let serve without awarding a point when a legal serve clips the net cord', () => {
    const st = createTableTennisState({ mode: 'match' });
    st.phase = 'serve_flight';
    st.server = 0;
    st.lastHitter = 0;
    st.bouncesSinceHit = [1, 0]; // already bounced legally on server side
    st.clippedNetSinceHit = true;
    st.ball = {
      pos: { x: 0.1, y: TT_SPEC.ballRadius + 0.03, z: -0.55 },
      vel: { x: 0, y: -2.2, z: -2.5 },
      spin: { x: 0, y: 0, z: 0 },
      active: true,
    };

    const events = stepTableTennis(st, 0.05, null);
    assert.ok(events.some((e) => e.type === 'let'), 'Expected ITTF Let serve call');
    assert.deepEqual(st.scores, [0, 0], 'Let serve must NOT change score');
  });

  it('Legal serve struck by strikeBall bounces on server side and lands on receiver side', () => {
    const st = createTableTennisState({ mode: 'match' });
    strikeBall(st, 0, { aimX: 0.2, depth: 0.65, power: 0.55, style: 'serve', sideSpin: 0.1 }, true);
    let sawOwnBounce = false;
    let sawOppBounce = false;
    for (let i = 0; i < 65; i++) {
      const evs = stepTableTennis(st, 0.02, null);
      for (const e of evs) {
        if (e.type === 'bounce' && e.side === 0) sawOwnBounce = true;
        if (e.type === 'bounce' && e.side === 1) sawOppBounce = true;
      }
      if (sawOwnBounce && sawOppBounce) break;
    }
    assert.equal(sawOwnBounce, true, 'Serve must bounce first on server half');
    assert.equal(sawOppBounce, true, 'Serve must clear net and bounce on receiver half');
  });
});

describe('Foosball 8-Rod 22-Figure Physics & Tournament Rules', () => {
  it('Models exact 8 interleaved rods (1-2-5-3 = 11 per side = 22 figures) and clamps slide inside walls', () => {
    assert.equal(FOOS_RODS.length, 8);
    const totalFigures = FOOS_RODS.reduce((sum, r) => sum + r.figureCount, 0);
    assert.equal(totalFigures, 22, 'Must have exactly 22 figures');

    const team0Count = TEAM_RODS[0].reduce((sum, idx) => sum + FOOS_RODS[idx].figureCount, 0);
    const team1Count = TEAM_RODS[1].reduce((sum, idx) => sum + FOOS_RODS[idx].figureCount, 0);
    assert.equal(team0Count, 11);
    assert.equal(team1Count, 11);

    const st = createFoosballState();
    for (const rod of st.rods) {
      setRodTargetSlide(st, rod.spec.index, 99);
      assert.equal(rod.targetSlide, rod.spec.maxSlide);
      rod.slide = rod.targetSlide;
      const figsPos = getFigureZPositions(rod);
      for (const z of figsPos) {
        assert.ok(
          Math.abs(z) <= FOOS_SPEC.halfZ - FOOS_SPEC.bumperMargin + 1e-6,
          `Figure on rod ${rod.spec.index} exceeded wall bumper clearance at z=${z}`,
        );
      }

      setRodTargetSlide(st, rod.spec.index, -99);
      assert.equal(rod.targetSlide, -rod.spec.maxSlide);
    }
  });

  it('Allows ball to pass cleanly underneath a tilted-up rod, while vertical/kicking rod strikes it hard', () => {
    // 1. Pass clearance under tilted-up 5-bar (rod index 3 at x = -0.075); tilt rod 4 out of way too
    const stPass = createFoosballState();
    stPass.phase = 'playing';
    setRodTilt(stPass, 3, true);
    stPass.rods[3].angle = 1.29; // tilted up ~74 deg
    setRodTilt(stPass, 4, true);
    stPass.rods[4].angle = -1.29;
    const geomUp = getFootGeometry(stPass.rods[3].angle);
    assert.equal(geomUp.canHitBall, false, 'Tilted-up foot must clear ball height');
    assert.ok(geomUp.footBottomY > FOOS_SPEC.ballTopY, 'Foot bottom must be above ball top');

    stPass.ball.x = -0.14;
    stPass.ball.z = 0; // directly aligned with center 5-bar figure
    stPass.ball.vx = 1.4;
    stPass.ball.vz = 0;
    stPass.ball.y = FOOS_SPEC.ballRadius;
    stPass.ball.vy = 0;

    let hitRod3 = false;
    for (let i = 0; i < 14; i++) {
      const evs = stepFoosball(stPass, 0.01, null);
      if (evs.some((e) => e.type === 'kick' && e.rodIndex === 3)) hitRod3 = true;
    }
    assert.equal(hitRod3, false, 'Ball should pass cleanly under tilted rod 3');
    assert.ok(stPass.ball.x > 0, `Ball should have crossed rod 3 cleanly (x=${stPass.ball.x.toFixed(3)})`);

    // 2. Vertical / kicking impact on rod 3
    const stKick = createFoosballState();
    stKick.phase = 'playing';
    const geomDown = getFootGeometry(0);
    assert.equal(geomDown.canHitBall, true, 'Vertical foot must engage ball');

    stKick.ball.x = FOOS_RODS[3].x + 0.018;
    stKick.ball.z = 0;
    stKick.ball.vx = 0;
    stKick.ball.vz = 0;
    stKick.ball.y = FOOS_SPEC.ballRadius;
    stKick.ball.vy = 0;
    triggerRodKick(stKick, 3, 0.9);

    let kicked = false;
    for (let i = 0; i < 12; i++) {
      const evs = stepFoosball(stKick, 0.01, null);
      if (evs.some((e) => e.type === 'kick' && e.rodIndex === 3)) kicked = true;
    }
    assert.equal(kicked, true, 'Kicking rod 3 must strike ball right in front of its figure');
    assert.ok(stKick.ball.vx > 1.2, `Expected blistering forward kick vx > 1.2 m/s, got ${stKick.ball.vx.toFixed(3)}`);
  });

  it('Rebounds elastically off side walnut walls and tracks bank bounces', () => {
    const st = createFoosballState();
    st.phase = 'playing';
    // Put ball near +Z side rail between rods, moving diagonally into rail
    st.ball.x = 0.0;
    st.ball.z = FOOS_SPEC.halfZ - 0.05;
    st.ball.vx = 0.2;
    st.ball.vz = 1.6;
    st.ball.y = FOOS_SPEC.ballRadius;
    st.ball.vy = 0;
    st.ball.wallBanksSinceKick = 0;

    let sawWall = false;
    for (let i = 0; i < 10; i++) {
      const evs = stepFoosball(st, 0.01, null);
      if (evs.some((e) => e.type === 'wall')) sawWall = true;
    }

    assert.equal(sawWall, true, 'Expected wall collision event');
    assert.ok(st.ball.vz < -1.0, `Expected elastic Z reflection, got vz=${st.ball.vz.toFixed(3)}`);
    assert.ok(st.ball.wallBanksSinceKick >= 1, 'Expected wallBanksSinceKick to increment');
  });

  it('Sloped corners accelerate a dead corner ball smoothly back into play (never stalls)', () => {
    const st = createFoosballState();
    st.phase = 'playing';
    // Move all rods out of the way
    for (const r of st.rods) setRodTilt(st, r.spec.index, true);
    for (const r of st.rods) r.angle = r.targetAngle;

    const startX = FOOS_SPEC.halfX - 0.025;
    const startZ = FOOS_SPEC.halfZ - 0.025;
    st.ball.x = startX;
    st.ball.z = startZ;
    st.ball.vx = 0;
    st.ball.vz = 0;
    st.ball.y = FOOS_SPEC.ballRadius;
    st.ball.vy = 0;

    for (let i = 0; i < 25; i++) {
      stepFoosball(st, 0.016, null);
    }

    const movedDist = Math.hypot(st.ball.x - startX, st.ball.z - startZ);
    assert.ok(movedDist > 0.08, `Corner ramp should roll ball away from corner, moved ${movedDist.toFixed(3)}m`);
    assert.ok(st.ball.x < startX && st.ball.z < startZ, 'Ball must roll inward toward center of pitch');
  });

  it('Detects goal mouth entry, increments score, and declares match winner at targetGoals', () => {
    const st = createFoosballState({ targetGoals: 2, mode: 'match' });
    st.phase = 'playing';
    // Tilt opponent goalie up so shot sails cleanly into right goal (+X)
    setRodTilt(st, 7, true);
    st.rods[7].angle = -1.29;
    st.scores = [1, 0];

    st.ball.x = FOOS_SPEC.halfX - 0.06;
    st.ball.z = 0.02; // inside ±0.1025m goal mouth
    st.ball.vx = 2.4;
    st.ball.vz = 0;
    st.ball.y = FOOS_SPEC.ballRadius;
    st.ball.vy = 0;

    let goalEvent = false;
    let matchEvent = false;
    for (let i = 0; i < 15; i++) {
      const evs = stepFoosball(st, 0.01, null);
      if (evs.some((e) => e.type === 'goal' && e.scorer === 0)) goalEvent = true;
      if (evs.some((e) => e.type === 'match' && e.winner === 0)) matchEvent = true;
    }

    assert.equal(goalEvent, true, 'Expected goal event for Team 0');
    assert.deepEqual(st.scores, [2, 0]);
    assert.equal(matchEvent, true, 'Expected match win event at targetGoals = 2');
    assert.equal(st.phase, 'match_over');
    assert.equal(st.matchWinner, 0);
  });
});
