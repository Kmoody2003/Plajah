// Pure deterministic 3D Table Tennis physics, Magnus spin dynamics, ITTF rules, and AI engine.
// Zero DOM or Three.js dependencies so it runs identically in browser and Node unit tests.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Side = 0 | 1; // 0 = Near / Player (+Z), 1 = Far / Opponent (-Z)
export type ShotStyle = 'drive' | 'topspin' | 'backspin' | 'smash' | 'lob' | 'serve';
export type RallyPhase =
  | 'serve_ready'
  | 'serve_toss'
  | 'serve_flight'
  | 'rally'
  | 'point_over'
  | 'match_over';

export type TableTennisEvent =
  | { type: 'bounce'; side: Side; x: number; z: number; speed: number; onTable: boolean }
  | { type: 'paddle'; side: Side; x: number; y: number; z: number; speed: number; style: ShotStyle; spinMag: number }
  | { type: 'net'; x: number; y: number; speed: number; trickleOver: boolean }
  | { type: 'let'; server: Side }
  | { type: 'point'; winner: Side; reason: string; scores: [number, number]; games: [number, number] }
  | { type: 'game'; winner: Side; games: [number, number] }
  | { type: 'match'; winner: Side; games: [number, number] }
  | { type: 'target_hit'; index: number; x: number; z: number };

/** Regulation ITTF dimensions (meters, tabletop at y = 0, net at z = 0). */
export const TT_SPEC = {
  tableLength: 2.74,
  tableWidth: 1.525,
  halfL: 1.37,
  halfW: 0.7625,
  tableY: 0,
  tableHeight: 0.76,
  netHeight: 0.1525,
  netOverhang: 0.1525,
  netHalfW: 0.7625 + 0.1525,
  netThickness: 0.012,
  ballRadius: 0.02, // 40 mm ITTF 3-star ball
  gravity: 9.81,
  dragCoeff: 0.125, // 0.5 * rho * Cd * A / m for 2.7g 40mm sphere
  magnusCoeff: 0.0056, // a_magnus = magnusCoeff * (spin x v)
  spinAirDecay: 0.42, // exponential spin damping per second in flight
  tableRestitution: 0.86,
  tableFriction: 0.28,
  netRestitution: 0.34,
  paddleRadius: 0.085,
  paddleHalfThick: 0.014,
} as const;

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /** Angular velocity in rad/s. For ball moving in -Z: spin.x < 0 is topspin, spin.x > 0 is backspin. */
  spin: Vec3;
  active: boolean;
}

export interface PaddleState {
  pos: Vec3;
  vel: Vec3;
  targetPos: Vec3;
  swingTimer: number;
  swingStyle: ShotStyle;
  swingPower: number;
  tiltX: number;
  tiltY: number;
  /** Cooldown preventing double-hits on the same stroke */
  hitCooldown: number;
}

export interface ChallengeTarget {
  x: number;
  z: number;
  radius: number;
  active: boolean;
}

export interface TableTennisConfig {
  gamesToWin: number; // 1 = single game, 2 = best of 3, 3 = best of 5
  pointsToWin: number; // 11 standard ITTF
  mode: 'match' | 'practice' | 'rally15' | 'spin_ace' | 'corner_sniper';
  /** Seed for deterministic AI error / serve variation */
  seed?: number;
}

export interface AiProfile {
  skill: number; // 0..1
  errorSpread: number; // 0.1..1.0
  reactionSec: number;
  nerve: number; // 0..1
}

export interface TableTennisState {
  config: TableTennisConfig;
  phase: RallyPhase;
  ball: BallState;
  paddles: [PaddleState, PaddleState];
  scores: [number, number];
  games: [number, number];
  gameInitialServer: Side;
  server: Side;
  lastHitter: Side;
  /** Bounce counts since the last paddle hit: [side0Count, side1Count] */
  bouncesSinceHit: [number, number];
  /** Whether the ball clipped the net since the last paddle hit */
  clippedNetSinceHit: boolean;
  /** Consecutive legal returns in current rally */
  rallyCount: number;
  bestRally: number;
  /** Point-over pause timer before next serve */
  phaseTimer: number;
  /** Serve toss elapsed timer */
  tossTimer: number;
  /** Current shot style of ball in flight (for VFX trail tint) */
  flightStyle: ShotStyle;
  /** Point winner & reason for display */
  lastPointWinner: Side | null;
  lastPointReason: string;
  matchWinner: Side | null;
  /** Challenge metrics */
  challengeHits: number;
  challengeBallsLeft: number;
  challengeSpinPoints: number;
  targets: ChallengeTarget[];
  /** Deterministic PRNG state */
  rngState: number;
  /** AI internal reaction & target state */
  aiPlan: {
    decided: boolean;
    reactLeft: number;
    aimX: number;
    aimZ: number;
    style: ShotStyle;
    interceptX: number;
    interceptY: number;
    interceptZ: number;
    willWhiff: boolean;
    serveDelay: number;
  };
}

export interface StrikeInput {
  /** Normalized lateral aim (-1 = left sideline, +1 = right sideline) */
  aimX: number;
  /** Depth control (0 = short drop shot, 0.5 = mid table, 1 = deep baseline) */
  depth: number;
  /** Power 0..1 */
  power: number;
  style: ShotStyle;
  /** Lateral sidespin (-1..+1) */
  sideSpin: number;
}

function nextRand(state: TableTennisState): number {
  state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
  return state.rngState / 4294967296;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createPaddle(side: Side): PaddleState {
  const z = side === 0 ? TT_SPEC.halfL + 0.16 : -(TT_SPEC.halfL + 0.16);
  return {
    pos: { x: 0, y: 0.16, z },
    vel: { x: 0, y: 0, z: 0 },
    targetPos: { x: 0, y: 0.16, z },
    swingTimer: 0,
    swingStyle: 'drive',
    swingPower: 0,
    tiltX: 0,
    tiltY: 0,
    hitCooldown: 0,
  };
}

export function computeServer(
  scores: [number, number],
  gameInitialServer: Side,
  pointsToWin = 11,
): Side {
  const deuceThreshold = pointsToWin - 1;
  const total = scores[0] + scores[1];
  if (scores[0] >= deuceThreshold && scores[1] >= deuceThreshold) {
    // At deuce (10-10+), service alternates every 1 point
    return ((gameInitialServer + total) % 2) as Side;
  }
  // Standard ITTF: 2 serves each
  return ((gameInitialServer + Math.floor(total / 2)) % 2) as Side;
}

function makeCornerTargets(): ChallengeTarget[] {
  return [
    { x: -0.52, z: -1.04, radius: 0.21, active: true },
    { x: 0.52, z: -1.04, radius: 0.21, active: false },
    { x: -0.48, z: -0.52, radius: 0.2, active: false },
    { x: 0.48, z: -0.52, radius: 0.2, active: false },
  ];
}

export function createTableTennisState(partial?: Partial<TableTennisConfig>): TableTennisState {
  const config: TableTennisConfig = {
    gamesToWin: partial?.gamesToWin ?? 2,
    pointsToWin: partial?.pointsToWin ?? 11,
    mode: partial?.mode ?? 'match',
    seed: partial?.seed ?? 202607,
  };
  const state: TableTennisState = {
    config,
    phase: 'serve_ready',
    ball: {
      pos: { x: 0.12, y: 0.16, z: TT_SPEC.halfL + 0.08 },
      vel: { x: 0, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      active: false,
    },
    paddles: [createPaddle(0), createPaddle(1)],
    scores: [0, 0],
    games: [0, 0],
    gameInitialServer: 0,
    server: 0,
    lastHitter: 0,
    bouncesSinceHit: [0, 0],
    clippedNetSinceHit: false,
    rallyCount: 0,
    bestRally: 0,
    phaseTimer: 0,
    tossTimer: 0,
    flightStyle: 'serve',
    lastPointWinner: null,
    lastPointReason: '',
    matchWinner: null,
    challengeHits: 0,
    challengeBallsLeft: config.mode === 'corner_sniper' ? 14 : config.mode === 'spin_ace' ? 8 : 0,
    challengeSpinPoints: 0,
    targets: config.mode === 'corner_sniper' ? makeCornerTargets() : [],
    rngState: (config.seed ?? 202607) >>> 0,
    aiPlan: {
      decided: false,
      reactLeft: 0,
      aimX: 0,
      aimZ: 0.88,
      style: 'drive',
      interceptX: 0,
      interceptY: 0.16,
      interceptZ: -(TT_SPEC.halfL + 0.15),
      willWhiff: false,
      serveDelay: 0.85,
    },
  };
  positionBallForServe(state);
  return state;
}

export function positionBallForServe(state: TableTennisState): void {
  const s = state.server;
  const p = state.paddles[s];
  const zSign = s === 0 ? 1 : -1;
  p.targetPos.x = clamp(p.targetPos.x, -0.45, 0.45);
  p.pos.x = p.targetPos.x;
  p.pos.y = 0.16;
  p.pos.z = zSign * (TT_SPEC.halfL + 0.14);
  p.targetPos.y = 0.16;
  p.targetPos.z = p.pos.z;
  state.ball.pos = {
    x: clamp(p.pos.x - zSign * 0.08, -0.55, 0.55),
    y: 0.15,
    z: zSign * (TT_SPEC.halfL + 0.04),
  };
  state.ball.vel = { x: 0, y: 0, z: 0 };
  state.ball.spin = { x: 0, y: 0, z: 0 };
  state.ball.active = false;
  state.bouncesSinceHit = [0, 0];
  state.clippedNetSinceHit = false;
  state.rallyCount = 0;
  state.tossTimer = 0;
  state.phase = 'serve_ready';
  state.aiPlan.decided = false;
  state.aiPlan.serveDelay = 0.72;
}

/**
 * Pure 3D ballistic + Magnus spin + drag integration step for a single substep `dt`.
 * Exported directly so tests can verify Magnus topspin vs backspin & sidespin trajectories.
 */
export function integrateBallSubstep(ball: BallState, dt: number): void {
  const { gravity, dragCoeff, magnusCoeff, spinAirDecay } = TT_SPEC;
  const vx = ball.vel.x;
  const vy = ball.vel.y;
  const vz = ball.vel.z;
  const speed = Math.hypot(vx, vy, vz);

  // Quadratic aerodynamic drag
  const dragScale = dragCoeff * speed;
  let ax = -dragScale * vx;
  let ay = -gravity - dragScale * vy;
  let az = -dragScale * vz;

  // Magnus acceleration: a_magnus = magnusCoeff * (spin x v)
  const wx = ball.spin.x;
  const wy = ball.spin.y;
  const wz = ball.spin.z;
  ax += magnusCoeff * (wy * vz - wz * vy);
  ay += magnusCoeff * (wz * vx - wx * vz);
  az += magnusCoeff * (wx * vy - wy * vx);

  // Semi-implicit Euler (symplectic)
  ball.vel.x += ax * dt;
  ball.vel.y += ay * dt;
  ball.vel.z += az * dt;

  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;

  // Gentle air friction decay on spin
  const decay = Math.exp(-spinAirDecay * dt);
  ball.spin.x *= decay;
  ball.spin.y *= decay;
  ball.spin.z *= decay;
}

/**
 * Apply rigid hollow-sphere bounce against the horizontal tabletop (`y = 0`) with spin-friction coupling.
 * Topspin kicks forward; backspin brakes sharply; sidespin kicks laterally.
 */
export function applyTableBounce(ball: BallState): number {
  const R = TT_SPEC.ballRadius;
  const e = TT_SPEC.tableRestitution;
  const mu = TT_SPEC.tableFriction;
  const impactVy = Math.abs(ball.vel.y);

  ball.pos.y = R;
  ball.vel.y = impactVy * e;

  // Contact patch slip velocity: v_slip = v_horiz + spin x (0, -R, 0)
  // (spin x (0, -R, 0)) = (R * spin.z, 0, -R * spin.x)
  const slipX = ball.vel.x + R * ball.spin.z;
  const slipZ = ball.vel.z - R * ball.spin.x;
  const slipMag = Math.hypot(slipX, slipZ);

  if (slipMag > 1e-5) {
    const jn = (1 + e) * impactVy;
    // Hollow thin-walled sphere I = (2/3) m R^2 => no-slip tangential impulse = (2/5) * slip
    const maxJt = mu * jn;
    const noSlipJt = 0.4 * slipMag;
    const jt = Math.min(maxJt, noSlipJt);
    const jx = (slipX / slipMag) * jt;
    const jz = (slipZ / slipMag) * jt;

    ball.vel.x -= jx;
    ball.vel.z -= jz;

    // Spin change from table torque r x (-j) / ((2/3) R^2)
    const invFactor = 1.5 / R;
    ball.spin.x += invFactor * jz;
    ball.spin.z -= invFactor * jx;
  }

  // Slight damping of vertical-axis sidespin from contact patch twist
  ball.spin.y *= 0.9;
  return impactVy;
}

/**
 * Predict landing point (or trajectory) for ballistic launch solver using the exact same Magnus integrator.
 */
function simulateLanding(
  start: Vec3,
  vel: Vec3,
  spin: Vec3,
  targetZSign: -1 | 1,
): { landed: boolean; x: number; z: number; netY: number; hitNet: boolean } {
  const sim: BallState = {
    pos: { ...start },
    vel: { ...vel },
    spin: { ...spin },
    active: true,
  };
  let netY = 1;
  let hitNet = false;
  const dt = 0.004;
  for (let i = 0; i < 420; i++) {
    const prevZ = sim.pos.z;
    integrateBallSubstep(sim, dt);
    if ((prevZ > 0 && sim.pos.z <= 0) || (prevZ < 0 && sim.pos.z >= 0)) {
      const frac = Math.abs(prevZ) / Math.max(1e-6, Math.abs(sim.pos.z - prevZ));
      netY = sim.pos.y - (sim.pos.y - (sim.pos.y - sim.vel.y * dt)) * (1 - frac);
      if (netY < TT_SPEC.netHeight + TT_SPEC.ballRadius * 0.6) hitNet = true;
    }
    if (sim.pos.y <= TT_SPEC.ballRadius && sim.vel.y < 0) {
      const onTargetSide = sim.pos.z * targetZSign > 0;
      if (onTargetSide) {
        return { landed: true, x: sim.pos.x, z: sim.pos.z, netY, hitNet };
      }
      // Bounce on own side (only valid during serve!)
      applyTableBounce(sim);
    }
    if (sim.pos.y < -0.25 || Math.abs(sim.pos.z) > 2.6) break;
  }
  return { landed: false, x: sim.pos.x, z: sim.pos.z, netY, hitNet };
}

/**
 * Compute physically grounded initial ball velocity & spin for a paddle strike or serve.
 * Uses iterative ballistic solving against `integrateBallSubstep` so Magnus dip/lift & sidespin curve
 * genuinely determine the flight arc!
 */
export function strikeBall(
  state: TableTennisState,
  side: Side,
  input: StrikeInput,
  isServe = false,
): TableTennisEvent {
  const zDir: -1 | 1 = side === 0 ? -1 : 1; // Side 0 hits toward -Z; Side 1 hits toward +Z
  const pos = state.ball.pos;
  const power = clamp(input.power, 0.1, 1);
  const aimX = clamp(input.aimX, -1.12, 1.12);
  const depth = clamp(input.depth, 0.08, 1.08);

  // Spin vector according to shot style (right-hand rule: for zDir = -1, topspin has spin.x < 0)
  let topSpinMag = 0; // positive = topspin, negative = backspin
  let sideSpinMag = input.sideSpin * 165;
  let desiredFlightSpeed = 4.6;
  let arcBoost = 0.08;

  switch (input.style) {
    case 'topspin':
      topSpinMag = 210 + power * 190;
      desiredFlightSpeed = 4.9 + power * 3.1;
      arcBoost = 0.14 + power * 0.05;
      break;
    case 'backspin':
      topSpinMag = -(185 + power * 165);
      desiredFlightSpeed = 3.5 + power * 1.9;
      arcBoost = 0.06;
      break;
    case 'smash':
      topSpinMag = 95 + power * 110;
      desiredFlightSpeed = 7.4 + power * 3.8;
      arcBoost = 0.025;
      break;
    case 'lob':
      topSpinMag = 110;
      desiredFlightSpeed = 3.3 + power * 1.1;
      arcBoost = 0.62;
      break;
    case 'serve':
      topSpinMag = (power > 0.58 ? 140 : -110);
      sideSpinMag = input.sideSpin * 140;
      desiredFlightSpeed = 3.8 + power * 1.8;
      arcBoost = 0.05;
      break;
    default: // 'drive'
      topSpinMag = 80 + power * 100;
      desiredFlightSpeed = 4.5 + power * 2.5;
      arcBoost = 0.08;
      break;
  }

  // Incoming spin partially bleeds through if rubber doesn't overpower it
  const spin: Vec3 = {
    x: zDir * topSpinMag + state.ball.spin.x * 0.12,
    y: sideSpinMag + state.ball.spin.y * 0.15,
    z: input.sideSpin * 35 * zDir,
  };

  if (isServe) {
    // Authentic ITTF service toss height (~27cm above tabletop) so downward strike bounces high over the net
    pos.y = Math.max(pos.y, 0.27);
    const targetZ = zDir * (0.48 + depth * 0.62); // land on receiver's half
    const targetX = aimX * (TT_SPEC.halfW * 0.8);
    const ownBounceZ = -zDir * (0.76 + (1 - depth) * 0.24);
    const dzToOwn = ownBounceZ - pos.z;

    // Speed that carries from server bounce over net to receiver landing during the post-bounce hop (~0.45s)
    const spanAfterBounce = Math.abs(targetZ - ownBounceZ);
    const hopDuration = 0.44 + depth * 0.08;
    let vz = zDir * clamp((spanAfterBounce / hopDuration) * 1.18, 3.4, 5.4);
    const tOwn = Math.max(0.08, Math.abs(dzToOwn) / Math.abs(vz));
    // Choose initial vy so ball impacts server side hard enough to rebound over the 0.1525m net
    const desiredReboundVy = 2.25 + depth * 0.45;
    const neededImpactVy = -desiredReboundVy / TT_SPEC.tableRestitution;
    let vy = Math.min(
      (TT_SPEC.ballRadius - pos.y + 0.5 * TT_SPEC.gravity * tOwn * tOwn) / tOwn,
      neededImpactVy + TT_SPEC.gravity * tOwn,
    );
    let vx = (targetX - pos.x) / (tOwn + hopDuration);

    // Refine with the exact Magnus + bounce integrator so serve clears net and lands on target
    for (let iter = 0; iter < 5; iter++) {
      const res = simulateLanding(pos, { x: vx, y: vy, z: vz }, spin, zDir);
      if (res.hitNet || !res.landed) {
        vy -= 0.35; // steeper impact -> higher rebound clearance over net
        vz *= 1.05;
        continue;
      }
      const errZ = targetZ - res.z;
      const errX = targetX - res.x;
      if (Math.abs(errZ) < 0.05 && Math.abs(errX) < 0.04) break;
      vz += errZ * 1.25;
      vx += errX * 1.35;
    }

    state.ball.vel = {
      x: clamp(vx, -5.5, 5.5),
      y: clamp(vy, -4.4, -0.3),
      z: clamp(vz, -7.2, 7.2),
    };
    state.ball.spin = spin;
    state.ball.active = true;
    state.phase = 'serve_flight';
    state.lastHitter = side;
    state.bouncesSinceHit = [0, 0];
    state.clippedNetSinceHit = false;
    state.flightStyle = 'serve';
  } else {
    // Target point on opponent's half
    const targetZ = zDir * (0.34 + depth * (TT_SPEC.halfL - 0.42));
    const targetX = aimX * (TT_SPEC.halfW * 0.88);
    const dz = targetZ - pos.z;
    const dx = targetX - pos.x;

    // Initial flight time estimate
    const dist = Math.hypot(dx, dz);
    const baseT = clamp(dist / desiredFlightSpeed, 0.24, input.style === 'lob' ? 1.15 : 0.72);
    let vz = dz / baseT;
    let vx = dx / baseT;
    let vy = (TT_SPEC.ballRadius - pos.y + 0.5 * TT_SPEC.gravity * baseT * baseT) / baseT + arcBoost * 2.4;

    // 4 quick ballistic refinements accounting for exact drag + Magnus acceleration!
    for (let iter = 0; iter < 4; iter++) {
      const res = simulateLanding(pos, { x: vx, y: vy, z: vz }, spin, zDir);
      if (res.hitNet) {
        vy += 0.42;
        continue;
      }
      if (!res.landed) {
        // Overshot or dropped short
        if (Math.abs(res.z) > Math.abs(targetZ)) {
          vz *= 0.91;
          vy -= 0.12;
        } else {
          vy += 0.35;
          vz *= 1.06;
        }
        continue;
      }
      const errZ = targetZ - res.z;
      const errX = targetX - res.x;
      if (Math.abs(errZ) < 0.04 && Math.abs(errX) < 0.03) break;
      vz += errZ * 1.45;
      vx += errX * 1.65;
      // If we need more clearance over net
      if (res.netY < TT_SPEC.netHeight + 0.055 && input.style !== 'smash') {
        vy += 0.24;
      }
    }

    // Clamp extreme velocities so physics stays crisp and authentic
    state.ball.vel = {
      x: clamp(vx, -8.5, 8.5),
      y: clamp(vy, -3.2, 6.8),
      z: clamp(vz, -12.5, 12.5),
    };
    state.ball.spin = spin;
    state.ball.active = true;
    state.lastHitter = side;
    state.bouncesSinceHit = [0, 0];
    state.clippedNetSinceHit = false;
    state.flightStyle = input.style;
    state.rallyCount += 1;
    if (state.rallyCount > state.bestRally) state.bestRally = state.rallyCount;
    state.phase = 'rally';
    state.aiPlan.decided = false;
  }

  const paddle = state.paddles[side];
  paddle.swingTimer = 0.24;
  paddle.swingStyle = input.style;
  paddle.swingPower = power;
  paddle.hitCooldown = 0.18;

  const speed = Math.hypot(state.ball.vel.x, state.ball.vel.y, state.ball.vel.z);
  const spinMag = Math.hypot(spin.x, spin.y, spin.z);
  return {
    type: 'paddle',
    side,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    speed,
    style: input.style,
    spinMag,
  };
}

/** Award a point, advance games/match, and return generated events. */
export function awardPoint(
  state: TableTennisState,
  winner: Side,
  reason: string,
): TableTennisEvent[] {
  const events: TableTennisEvent[] = [];

  if (state.config.mode === 'rally15') {
    state.lastPointWinner = winner;
    state.lastPointReason = `Rally ended at ${state.rallyCount} hits`;
    state.phase = 'point_over';
    state.phaseTimer = 1.1;
    events.push({
      type: 'point',
      winner,
      reason: state.lastPointReason,
      scores: [state.scores[0], state.scores[1]],
      games: [state.games[0], state.games[1]],
    });
    return events;
  }

  if (state.config.mode === 'corner_sniper') {
    state.challengeBallsLeft = Math.max(0, state.challengeBallsLeft - 1);
    state.lastPointWinner = winner;
    state.lastPointReason = reason;
    state.phase = state.challengeBallsLeft <= 0 ? 'match_over' : 'point_over';
    state.phaseTimer = 0.95;
    if (state.phase === 'match_over') {
      state.matchWinner = state.challengeHits >= 4 ? 0 : 1;
    }
    events.push({
      type: 'point',
      winner,
      reason,
      scores: [state.challengeHits, state.challengeBallsLeft],
      games: [0, 0],
    });
    return events;
  }

  if (state.config.mode === 'spin_ace') {
    state.challengeBallsLeft = Math.max(0, state.challengeBallsLeft - 1);
    const heavySpin = Math.abs(state.ball.spin.x) > 120 || state.flightStyle === 'topspin' || state.flightStyle === 'backspin';
    if (winner === 0 && heavySpin) {
      state.challengeSpinPoints += 1;
      state.scores[0] = state.challengeSpinPoints;
    } else if (winner === 1) {
      state.scores[1] += 1;
    }
    state.lastPointWinner = winner;
    state.lastPointReason = winner === 0 && heavySpin ? 'Spin Ace! ' + reason : reason;
    state.phase = state.challengeBallsLeft <= 0 || state.challengeSpinPoints >= 5 ? 'match_over' : 'point_over';
    state.phaseTimer = 1.05;
    if (state.phase === 'match_over') {
      state.matchWinner = state.challengeSpinPoints >= 3 ? 0 : 1;
    }
    events.push({
      type: 'point',
      winner,
      reason: state.lastPointReason,
      scores: [state.scores[0], state.scores[1]],
      games: [state.games[0], state.games[1]],
    });
    return events;
  }

  state.scores[winner] += 1;
  state.lastPointWinner = winner;
  state.lastPointReason = reason;

  const pts = state.config.pointsToWin;
  const wScore = state.scores[winner];
  const lScore = state.scores[1 - winner];
  const wonGame = wScore >= pts && wScore - lScore >= 2;

  events.push({
    type: 'point',
    winner,
    reason,
    scores: [state.scores[0], state.scores[1]],
    games: [state.games[0], state.games[1]],
  });

  if (wonGame && state.config.mode === 'match') {
    state.games[winner] += 1;
    events.push({ type: 'game', winner, games: [state.games[0], state.games[1]] });

    if (state.games[winner] >= state.config.gamesToWin) {
      state.matchWinner = winner;
      state.phase = 'match_over';
      state.phaseTimer = 0;
      events.push({ type: 'match', winner, games: [state.games[0], state.games[1]] });
      return events;
    }

    // Prepare next game
    state.scores = [0, 0];
    state.gameInitialServer = (1 - state.gameInitialServer) as Side;
    state.server = state.gameInitialServer;
  } else if (state.config.mode === 'match') {
    state.server = computeServer(state.scores, state.gameInitialServer, pts);
  } else {
    state.server = 0;
  }

  state.phase = 'point_over';
  state.phaseTimer = 1.15;
  state.ball.active = false;
  return events;
}

/**
 * Predict where the ball will cross `targetZ` (for AI positioning and player visual aid).
 */
export function predictBallIntercept(
  ball: BallState,
  targetZ: number,
  maxTime = 1.3,
): { reaches: boolean; x: number; y: number; z: number; time: number } {
  const sim: BallState = {
    pos: { ...ball.pos },
    vel: { ...ball.vel },
    spin: { ...ball.spin },
    active: true,
  };
  const dt = 0.008;
  const steps = Math.ceil(maxTime / dt);
  for (let i = 0; i < steps; i++) {
    const prevZ = sim.pos.z;
    integrateBallSubstep(sim, dt);
    if (
      sim.pos.y <= TT_SPEC.ballRadius &&
      sim.vel.y < 0 &&
      Math.abs(sim.pos.x) <= TT_SPEC.halfW &&
      Math.abs(sim.pos.z) <= TT_SPEC.halfL
    ) {
      applyTableBounce(sim);
    }
    if ((prevZ > targetZ && sim.pos.z <= targetZ) || (prevZ < targetZ && sim.pos.z >= targetZ)) {
      return { reaches: true, x: sim.pos.x, y: clamp(sim.pos.y, 0.04, 0.72), z: targetZ, time: (i + 1) * dt };
    }
    if (sim.pos.y < -0.35) break;
  }
  return { reaches: false, x: sim.pos.x, y: 0.16, z: targetZ, time: maxTime };
}

/**
 * Check if a paddle can legally strike the ball right now (used for both player and AI).
 */
export function canPaddleHitBall(state: TableTennisState, side: Side, generousWindow = 1.0): boolean {
  if (!state.ball.active) return false;
  if (state.phase !== 'rally' && state.phase !== 'serve_flight') return false;
  if (state.lastHitter === side) return false;
  const p = state.paddles[side];
  if (p.hitCooldown > 0) return false;

  // Must have bounced once on this side's half (no volleying over the table in ITTF table tennis!)
  if (state.bouncesSinceHit[side] < 1) return false;

  const dx = state.ball.pos.x - p.pos.x;
  const dy = state.ball.pos.y - p.pos.y;
  const dz = state.ball.pos.z - p.pos.z;
  const reachX = 0.24 * generousWindow;
  const reachY = 0.26 * generousWindow;
  const reachZ = 0.34 * generousWindow;
  return Math.abs(dx) <= reachX && Math.abs(dy) <= reachY && Math.abs(dz) <= reachZ;
}

/**
 * Update the Blue Lantern opponent AI (side 1) — reads spin, anticipates trajectory, and hits human-like shots.
 */
export function stepAiPaddle(
  state: TableTennisState,
  ai: AiProfile,
  dt: number,
  events: TableTennisEvent[],
): void {
  const paddle = state.paddles[1];

  // Serve when it is opponent's turn
  if (state.phase === 'serve_ready' && state.server === 1) {
    state.aiPlan.serveDelay -= dt;
    const readyX = Math.sin(state.rngState * 0.001) * 0.24;
    paddle.targetPos.x = readyX;
    paddle.targetPos.y = 0.17;
    paddle.targetPos.z = -(TT_SPEC.halfL + 0.12);
    if (state.aiPlan.serveDelay <= 0) {
      const aimX = (nextRand(state) * 2 - 1) * (0.45 + ai.skill * 0.35);
      const sideSpin = (nextRand(state) * 2 - 1) * (0.2 + ai.skill * 0.65);
      const depth = 0.42 + nextRand(state) * 0.42;
      const power = 0.35 + ai.skill * 0.4;
      events.push(
        strikeBall(
          state,
          1,
          { aimX, depth, power, style: 'serve', sideSpin },
          true,
        ),
      );
    }
    return;
  }

  const ballComingToAi =
    state.ball.active &&
    (state.phase === 'rally' || state.phase === 'serve_flight') &&
    state.lastHitter === 0 &&
    state.ball.vel.z < -0.15;

  if (ballComingToAi) {
    if (!state.aiPlan.decided) {
      state.aiPlan.decided = true;
      state.aiPlan.reactLeft = ai.reactionSec * (0.65 + nextRand(state) * 0.55);

      const interceptZ = -(TT_SPEC.halfL + 0.06 + (1 - ai.skill) * 0.08);
      const pred = predictBallIntercept(state.ball, interceptZ, 1.3);

      // Lower skill opponents misread heavy sidespin / drop shots more often
      const spinDifficulty = Math.min(1, Math.hypot(state.ball.spin.x, state.ball.spin.y) / 340);
      const speedDifficulty = Math.min(1, Math.hypot(state.ball.vel.x, state.ball.vel.z) / 9.5);
      const whiffChance =
        state.config.mode === 'rally15'
          ? 0.01
          : clamp(
              ai.errorSpread * (0.04 + 0.14 * spinDifficulty + 0.14 * speedDifficulty) - ai.skill * 0.06,
              0.01,
              0.38,
            );
      state.aiPlan.willWhiff = nextRand(state) < whiffChance;

      const misread = (nextRand(state) * 2 - 1) * ai.errorSpread * (0.08 + 0.16 * spinDifficulty);
      state.aiPlan.interceptX = clamp(
        pred.x + (state.aiPlan.willWhiff ? (pred.x >= 0 ? -0.34 : 0.34) : misread),
        -TT_SPEC.halfW - 0.32,
        TT_SPEC.halfW + 0.32,
      );
      state.aiPlan.interceptY = clamp(pred.y, 0.08, 0.42);
      state.aiPlan.interceptZ = interceptZ;

      // Choose shot style & placement
      const playerX = state.paddles[0].pos.x;
      const awaySign = playerX >= 0 ? -1 : 1;
      const smartAim =
        state.config.mode === 'rally15'
          ? (nextRand(state) * 2 - 1) * 0.35
          : awaySign * (0.28 + ai.skill * 0.52) + (nextRand(state) * 2 - 1) * ai.errorSpread * 0.35;
      state.aiPlan.aimX = clamp(smartAim, -0.92, 0.92);
      state.aiPlan.aimZ = clamp(0.45 + nextRand(state) * 0.42, 0.3, 0.92);

      const r = nextRand(state);
      if (state.config.mode === 'rally15') {
        state.aiPlan.style = 'drive';
      } else if (pred.y > 0.34 && ai.nerve > 0.5 && r < 0.65) {
        state.aiPlan.style = 'smash';
      } else if (ai.skill > 0.65 && r < 0.55) {
        state.aiPlan.style = 'topspin';
      } else if (r < 0.78) {
        state.aiPlan.style = 'drive';
      } else {
        state.aiPlan.style = 'backspin';
      }
    }

    if (state.aiPlan.reactLeft > 0) {
      state.aiPlan.reactLeft -= dt;
    } else {
      paddle.targetPos.x = state.aiPlan.interceptX;
      paddle.targetPos.y = state.aiPlan.interceptY;
      paddle.targetPos.z = state.aiPlan.interceptZ;
    }

    // Trigger AI strike when ball bounces on AI side and reaches strike plane
    if (
      !state.aiPlan.willWhiff &&
      state.bouncesSinceHit[1] >= 1 &&
      paddle.hitCooldown <= 0 &&
      state.ball.pos.z <= -TT_SPEC.halfL + 0.14 &&
      state.ball.pos.z >= -(TT_SPEC.halfL + 0.48)
    ) {
      const distX = Math.abs(state.ball.pos.x - paddle.pos.x);
      if (distX <= 0.28 + ai.skill * 0.14) {
        // Snap paddle visually toward ball
        paddle.pos.x += (state.ball.pos.x - paddle.pos.x) * 0.65;
        paddle.pos.y += (state.ball.pos.y - paddle.pos.y) * 0.65;
        const missLong =
          state.config.mode !== 'rally15' && nextRand(state) < ai.errorSpread * 0.09;
        const power =
          state.config.mode === 'rally15'
            ? 0.36
            : clamp(0.38 + ai.skill * 0.48 + (nextRand(state) - 0.5) * 0.16, 0.25, 0.96);
        const depth = missLong ? 1.18 : state.aiPlan.aimZ;
        const sideSpin = (nextRand(state) * 2 - 1) * ai.skill * 0.6;
        events.push(
          strikeBall(
            state,
            1,
            {
              aimX: state.aiPlan.aimX,
              depth,
              power,
              style: state.aiPlan.style,
              sideSpin,
            },
            false,
          ),
        );
      }
    }
  } else {
    // Recover smoothly toward ready center stance
    paddle.targetPos.x = 0;
    paddle.targetPos.y = 0.17;
    paddle.targetPos.z = -(TT_SPEC.halfL + 0.16);
  }
}

/**
 * Step the full Table Tennis simulation forward by `dt` seconds (sub-stepped internally at <= 1/240 s).
 */
export function stepTableTennis(
  state: TableTennisState,
  dt: number,
  ai?: AiProfile | null,
): TableTennisEvent[] {
  const events: TableTennisEvent[] = [];
  const clampedDt = Math.min(dt, 0.05);

  // Update paddle smoothing & timers
  for (let s = 0 as Side; s <= 1; s = (s + 1) as Side) {
    const p = state.paddles[s];
    const follow = s === 0 ? 22 : ai ? 7 + ai.skill * 11 : 18;
    const alpha = 1 - Math.exp(-follow * clampedDt);
    const oldX = p.pos.x;
    const oldY = p.pos.y;
    const oldZ = p.pos.z;
    p.pos.x += (p.targetPos.x - p.pos.x) * alpha;
    p.pos.y += (p.targetPos.y - p.pos.y) * alpha;
    p.pos.z += (p.targetPos.z - p.pos.z) * alpha;
    if (clampedDt > 1e-5) {
      p.vel.x = (p.pos.x - oldX) / clampedDt;
      p.vel.y = (p.pos.y - oldY) / clampedDt;
      p.vel.z = (p.pos.z - oldZ) / clampedDt;
    }
    if (p.swingTimer > 0) p.swingTimer = Math.max(0, p.swingTimer - clampedDt);
    if (p.hitCooldown > 0) p.hitCooldown = Math.max(0, p.hitCooldown - clampedDt);
  }

  // Handle inter-point pause
  if (state.phase === 'point_over') {
    state.phaseTimer -= clampedDt;
    if (state.phaseTimer <= 0) {
      positionBallForServe(state);
    }
    return events;
  }

  if (state.phase === 'match_over') {
    return events;
  }

  // Keep held ball tracked to server paddle during serve_ready
  if (state.phase === 'serve_ready') {
    const zSign = state.server === 0 ? 1 : -1;
    const sp = state.paddles[state.server];
    state.ball.pos.x = clamp(sp.pos.x - zSign * 0.08, -0.58, 0.58);
    state.ball.pos.y = 0.15;
    state.ball.pos.z = zSign * (TT_SPEC.halfL + 0.04);
    if (ai) stepAiPaddle(state, ai, clampedDt, events);
    return events;
  }

  // Serve toss arc (ball tossed vertically; auto-strikes at peak if player didn't swing early)
  if (state.phase === 'serve_toss') {
    state.tossTimer += clampedDt;
    state.ball.vel.y -= TT_SPEC.gravity * clampedDt;
    state.ball.pos.y += state.ball.vel.y * clampedDt;
    if (state.ball.pos.y < 0.08) {
      // Missed toss — reset cleanly
      positionBallForServe(state);
    }
    return events;
  }

  // Active flight (serve_flight or rally)
  const substeps = Math.max(4, Math.ceil(clampedDt / (1 / 240)));
  const subDt = clampedDt / substeps;

  for (let i = 0; i < substeps; i++) {
    if (!state.ball.active || (state.phase !== 'rally' && state.phase !== 'serve_flight')) break;

    const prevX = state.ball.pos.x;
    const prevY = state.ball.pos.y;
    const prevZ = state.ball.pos.z;

    integrateBallSubstep(state.ball, subDt);

    const b = state.ball;
    const R = TT_SPEC.ballRadius;

    // 1. Net collision check (crossing z = 0 plane)
    const crossedNet =
      (prevZ > R && b.pos.z <= R) ||
      (prevZ < -R && b.pos.z >= -R) ||
      (Math.sign(prevZ) !== Math.sign(b.pos.z) && Math.abs(b.pos.z) <= R + 0.03);

    if (crossedNet && Math.abs(b.pos.x) <= TT_SPEC.netHalfW + R) {
      const topCordY = TT_SPEC.netHeight;
      if (b.pos.y - R < topCordY && b.pos.y + R > 0) {
        const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
        state.clippedNetSinceHit = true;

        // Top-cord clip: if ball center is near the white canvas top tape, it can trickle over!
        if (b.pos.y >= topCordY - R * 0.75) {
          const trickleOver = Math.abs(b.vel.z) > 1.8 || b.pos.y >= topCordY - 0.004;
          b.pos.y = topCordY + R + 0.002;
          if (trickleOver) {
            b.vel.z *= 0.48;
            b.vel.x *= 0.72;
            b.vel.y = Math.max(0.75, Math.abs(b.vel.y) * 0.55 + 0.55);
            b.spin.x *= 0.4;
          } else {
            b.vel.z = -b.vel.z * TT_SPEC.netRestitution;
            b.vel.y = Math.max(0.4, b.vel.y * 0.4);
          }
          events.push({ type: 'net', x: b.pos.x, y: b.pos.y, speed, trickleOver });
        } else {
          // Solid mesh stop — bounces weakly backward off the net
          const backSign = prevZ >= 0 ? 1 : -1;
          b.pos.z = backSign * (R + TT_SPEC.netThickness * 0.6);
          b.vel.z = backSign * Math.abs(b.vel.z) * TT_SPEC.netRestitution;
          b.vel.x *= 0.45;
          b.vel.y = Math.min(b.vel.y * 0.4, 0.4);
          b.spin.x *= 0.25;
          b.spin.y *= 0.25;
          events.push({ type: 'net', x: b.pos.x, y: b.pos.y, speed, trickleOver: false });
        }
      }
    }

    // 2. Tabletop bounce check (y <= R while descending)
    if (prevY >= R * 0.5 && b.pos.y <= R && b.vel.y < 0) {
      const onTable =
        Math.abs(b.pos.x) <= TT_SPEC.halfW + R * 0.45 &&
        Math.abs(b.pos.z) <= TT_SPEC.halfL + R * 0.45;

      if (onTable) {
        const impactSpeed = applyTableBounce(b);
        const bounceSide: Side = b.pos.z >= 0 ? 0 : 1;
        state.bouncesSinceHit[bounceSide] += 1;

        events.push({
          type: 'bounce',
          side: bounceSide,
          x: b.pos.x,
          z: b.pos.z,
          speed: impactSpeed,
          onTable: true,
        });

        // Corner Sniper challenge target check!
        if (state.config.mode === 'corner_sniper' && bounceSide === 1 && state.lastHitter === 0) {
          for (let ti = 0; ti < state.targets.length; ti++) {
            const t = state.targets[ti];
            if (!t.active) continue;
            if (Math.hypot(b.pos.x - t.x, b.pos.z - t.z) <= t.radius + R) {
              state.challengeHits += 1;
              events.push({ type: 'target_hit', index: ti, x: t.x, z: t.z });
              // Rotate active target to a new corner
              t.active = false;
              const nextIdx = (ti + 1 + Math.floor(nextRand(state) * (state.targets.length - 1))) % state.targets.length;
              state.targets[nextIdx].active = true;
              break;
            }
          }
        }

        const hitter = state.lastHitter;
        const receiver: Side = (1 - hitter) as Side;

        if (state.phase === 'serve_flight') {
          if (bounceSide === hitter) {
            if (state.bouncesSinceHit[hitter] >= 2) {
              events.push(...awardPoint(state, receiver, 'Double bounce on serve'));
              break;
            }
          } else {
            // Bounced on receiver's half during serve
            if (state.bouncesSinceHit[hitter] < 1) {
              events.push(...awardPoint(state, receiver, 'Fault: serve missed server side'));
              break;
            }
            if (state.clippedNetSinceHit) {
              // Authentic ITTF LET SERVE!
              events.push({ type: 'let', server: state.server });
              state.lastPointReason = 'Let! Replay serve';
              state.phase = 'point_over';
              state.phaseTimer = 0.85;
              state.ball.active = false;
              break;
            }
            // Legal serve bounce — now transitions cleanly into open rally!
            state.phase = 'rally';
          }
        } else {
          // Open rally bounce rulings
          if (bounceSide === hitter) {
            events.push(...awardPoint(state, receiver, 'Hit own side of table'));
            break;
          }
          if (state.bouncesSinceHit[receiver] >= 2) {
            events.push(...awardPoint(state, hitter, 'Double bounce — point!'));
            break;
          }
        }
      }
    }

    // 3. Out-of-bounds / below-table check
    if (
      b.pos.y < -0.32 ||
      Math.abs(b.pos.x) > 2.35 ||
      Math.abs(b.pos.z) > 2.85
    ) {
      const hitter = state.lastHitter;
      const receiver: Side = (1 - hitter) as Side;
      if (state.phase === 'serve_flight') {
        events.push(...awardPoint(state, receiver, 'Service fault (long/wide)'));
      } else if (state.bouncesSinceHit[receiver] >= 1) {
        events.push(...awardPoint(state, hitter, 'Clean winner!'));
      } else {
        events.push(...awardPoint(state, receiver, 'Out of bounds'));
      }
      break;
    }

    // Let AI step during the rally loop so it intercepts accurately
    if (ai && i === substeps - 1) {
      stepAiPaddle(state, ai, clampedDt, events);
    }

    // Keep unused prevX referenced cleanly
    void prevX;
  }

  return events;
}
