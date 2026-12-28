// Pure deterministic 2D/3D Tournament Foosball physics, 8-rod 22-figure mechanics, and AI engine.
// Zero DOM or Three.js dependencies so it runs identically in browser and Node unit tests.

export type FoosTeam = 0 | 1; // 0 = Blue / Player (defends -X, attacks +X), 1 = Crimson / Opponent (defends +X, attacks -X)
export type RodRole = 'goalie' | 'defense' | 'midfield' | 'attack';
export type FoosPhase = 'kickoff' | 'playing' | 'goal_pause' | 'match_over';

export type FoosEvent =
  | { type: 'kick'; rodIndex: number; team: FoosTeam; speed: number; x: number; z: number }
  | { type: 'wall'; speed: number; x: number; z: number }
  | { type: 'bumper'; rodIndex: number; speed: number }
  | { type: 'goal'; scorer: FoosTeam; scores: [number, number] }
  | { type: 'match'; winner: FoosTeam; scores: [number, number] }
  | { type: 'nudge'; x: number; z: number }
  | { type: 'serve'; x: number; z: number };

/** Regulation tournament foosball pitch & hardware geometry (meters, pitch surface y = 0). */
export const FOOS_SPEC = {
  length: 1.2, // X: -0.60 .. +0.60
  width: 0.68, // Z: -0.34 .. +0.34
  halfX: 0.6,
  halfZ: 0.34,
  goalWidth: 0.205, // Z: -0.1025 .. +0.1025
  goalHalfW: 0.1025,
  goalDepth: 0.115,
  cornerRamp: 0.115, // 45-degree sloped corner triangles so ball never stalls
  ballRadius: 0.0175, // 35mm tournament urethane/resin ball
  rodY: 0.084, // rod centerline above pitch
  footLen: 0.072, // distance from rod axis to bottom of figure foot
  footHalfThickX: 0.011,
  footHalfWidthZ: 0.013,
  bumperMargin: 0.036,
  /** Minimum foot clearance above ball top (2*R = 0.035m) to let ball roll cleanly underneath */
  ballTopY: 0.035,
  wallRestitution: 0.84,
  footRestitution: 0.78,
  rollingFriction: 0.42, // per-second linear damping on smooth laminate pitch
  maxBallSpeed: 4.4,
} as const;

export interface RodSpec {
  index: number;
  team: FoosTeam;
  role: RodRole;
  x: number;
  figureCount: number;
  /** Spacing along Z between adjacent figures on this rod */
  spacing: number;
  /** Maximum lateral slide magnitude |slide| <= maxSlide */
  maxSlide: number;
}

/**
 * 8 Authentic interleaved tournament rods (1-2-5-3 per side = 11 figures/side = 22 figures total).
 * Team 0 rods: indices 0 (goalie), 1 (defense), 3 (midfield 5-bar), 5 (attack 3-bar).
 * Team 1 rods: indices 7 (goalie), 6 (defense), 4 (midfield 5-bar), 2 (attack 3-bar).
 */
export const FOOS_RODS: readonly RodSpec[] = [
  { index: 0, team: 0, role: 'goalie', x: -0.525, figureCount: 1, spacing: 0, maxSlide: 0.145 },
  { index: 1, team: 0, role: 'defense', x: -0.375, figureCount: 2, spacing: 0.24, maxSlide: 0.184 },
  { index: 2, team: 1, role: 'attack', x: -0.225, figureCount: 3, spacing: 0.185, maxSlide: 0.119 },
  { index: 3, team: 0, role: 'midfield', x: -0.075, figureCount: 5, spacing: 0.122, maxSlide: 0.06 },
  { index: 4, team: 1, role: 'midfield', x: 0.075, figureCount: 5, spacing: 0.122, maxSlide: 0.06 },
  { index: 5, team: 0, role: 'attack', x: 0.225, figureCount: 3, spacing: 0.185, maxSlide: 0.119 },
  { index: 6, team: 1, role: 'defense', x: 0.375, figureCount: 2, spacing: 0.24, maxSlide: 0.184 },
  { index: 7, team: 1, role: 'goalie', x: 0.525, figureCount: 1, spacing: 0, maxSlide: 0.145 },
] as const;

export const TEAM_RODS: readonly [readonly number[], readonly number[]] = [
  [0, 1, 3, 5],
  [7, 6, 4, 2],
];

export interface FoosRodState {
  spec: RodSpec;
  slide: number;
  targetSlide: number;
  slideVel: number;
  /** Angle in radians: 0 = straight down; +angle = foot swung toward +X; -angle = foot swung toward -X */
  angle: number;
  targetAngle: number;
  omega: number;
  /** Active kick whip animation state */
  kickTimer: number;
  kickPower: number;
  /** Tilted up defensively / to let passes slide underneath */
  tiltedUp: boolean;
}

export interface FoosBallState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Visual roll spin (rad/s) for 3D ball rotation */
  spinX: number;
  spinZ: number;
  /** Height drop during serve */
  y: number;
  vy: number;
  /** Last team & rod that touched the ball */
  lastTouchTeam: FoosTeam | null;
  lastTouchRod: number;
  /** Count of wall bank bounces since last rod touch (for Bank Shot challenge) */
  wallBanksSinceKick: number;
}

export interface FoosAiProfile {
  skill: number; // 0..1
  errorSpread: number; // 0.1..1.0
  reactionSec: number;
  nerve: number; // 0..1
}

export interface FoosConfig {
  targetGoals: number; // 5, 7, or 10
  mode: 'match' | 'practice' | 'five_bar' | 'bank_master' | 'shutout';
  seed?: number;
}

export interface FoosballState {
  config: FoosConfig;
  phase: FoosPhase;
  ball: FoosBallState;
  rods: FoosRodState[];
  scores: [number, number];
  serveSide: FoosTeam;
  pauseTimer: number;
  stallTimer: number;
  matchWinner: FoosTeam | null;
  /** Stats & challenge counters */
  shotsOnGoal: [number, number];
  bankGoals: number;
  fiveBarGoals: number;
  saves: number;
  rngState: number;
  /** AI timers per opponent rod */
  aiKickCooldown: [number, number, number, number];
  aiJitterPhase: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function nextRand(state: FoosballState): number {
  state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
  return state.rngState / 4294967296;
}

/** Return the world Z coordinates of all figures on a given rod. */
export function getFigureZPositions(rod: FoosRodState): number[] {
  const { figureCount, spacing } = rod.spec;
  const out: number[] = [];
  const halfSpan = ((figureCount - 1) * spacing) / 2;
  for (let i = 0; i < figureCount; i++) {
    out.push(rod.slide - halfSpan + i * spacing);
  }
  return out;
}

/** Compute foot bottom height above pitch and foot X offset from rod center for a given rod angle. */
export function getFootGeometry(angle: number): { footOffsetX: number; footBottomY: number; canHitBall: boolean } {
  const footOffsetX = FOOS_SPEC.footLen * Math.sin(angle);
  const footBottomY = FOOS_SPEC.rodY - FOOS_SPEC.footLen * Math.cos(angle);
  // Ball top sits at 2*R = 0.035m; when footBottomY >= 0.036m, ball rolls freely underneath!
  const canHitBall = footBottomY < FOOS_SPEC.ballTopY - 0.001;
  return { footOffsetX, footBottomY, canHitBall };
}

export function createFoosballState(partial?: Partial<FoosConfig>): FoosballState {
  const config: FoosConfig = {
    targetGoals: partial?.targetGoals ?? 5,
    mode: partial?.mode ?? 'match',
    seed: partial?.seed ?? 90421,
  };
  const rods: FoosRodState[] = FOOS_RODS.map((spec) => ({
    spec,
    slide: 0,
    targetSlide: 0,
    slideVel: 0,
    angle: 0,
    targetAngle: 0,
    omega: 0,
    kickTimer: 0,
    kickPower: 0,
    tiltedUp: false,
  }));

  const state: FoosballState = {
    config,
    phase: 'kickoff',
    ball: {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      spinX: 0,
      spinZ: 0,
      y: FOOS_SPEC.ballRadius,
      vy: 0,
      lastTouchTeam: null,
      lastTouchRod: -1,
      wallBanksSinceKick: 0,
    },
    rods,
    scores: [0, 0],
    serveSide: 0,
    pauseTimer: 0.45,
    stallTimer: 0,
    matchWinner: null,
    shotsOnGoal: [0, 0],
    bankGoals: 0,
    fiveBarGoals: 0,
    saves: 0,
    rngState: (config.seed ?? 90421) >>> 0,
    aiKickCooldown: [0, 0, 0, 0],
    aiJitterPhase: 0,
  };

  dropBallServe(state, 0);
  return state;
}

/** Drop the ball from the side serving hole toward midfield with a subtle curve. */
export function dropBallServe(state: FoosballState, favorTeam: FoosTeam): FoosEvent {
  state.serveSide = favorTeam;
  const fromTop = nextRand(state) < 0.5 ? -1 : 1;
  const biasX = favorTeam === 0 ? -0.04 : 0.04;

  // For specific skill challenges, place ball cleanly at the starting bar
  if (state.config.mode === 'five_bar') {
    state.ball.x = FOOS_RODS[3].x + 0.024;
    state.ball.z = (nextRand(state) - 0.5) * 0.24;
    state.ball.vx = 0.05;
    state.ball.vz = (nextRand(state) - 0.5) * 0.25;
  } else if (state.config.mode === 'bank_master') {
    state.ball.x = FOOS_RODS[5].x - 0.02;
    state.ball.z = (nextRand(state) < 0.5 ? -1 : 1) * 0.14;
    state.ball.vx = 0.04;
    state.ball.vz = -Math.sign(state.ball.z) * 0.18;
  } else {
    state.ball.x = biasX + (nextRand(state) - 0.5) * 0.025;
    state.ball.z = fromTop * (FOOS_SPEC.halfZ - 0.045);
    state.ball.vx = (favorTeam === 0 ? -0.14 : 0.14) + (nextRand(state) - 0.5) * 0.08;
    state.ball.vz = -fromTop * (0.48 + nextRand(state) * 0.18);
  }

  state.ball.y = 0.09;
  state.ball.vy = -0.3;
  state.ball.spinX = 0;
  state.ball.spinZ = 0;
  state.ball.lastTouchTeam = null;
  state.ball.lastTouchRod = -1;
  state.ball.wallBanksSinceKick = 0;
  state.stallTimer = 0;
  state.phase = 'playing';

  return { type: 'serve', x: state.ball.x, z: state.ball.z };
}

/** Set a rod's desired slide position (automatically clamped to its physical bumper limits). */
export function setRodTargetSlide(state: FoosballState, rodIndex: number, slide: number): void {
  const rod = state.rods[rodIndex];
  if (!rod) return;
  rod.targetSlide = clamp(slide, -rod.spec.maxSlide, rod.spec.maxSlide);
}

/** Trigger a crisp wrist-flick kick (or rollover power-shot) on a rod. */
export function triggerRodKick(
  state: FoosballState,
  rodIndex: number,
  power = 0.78,
  backhand = false,
): void {
  const rod = state.rods[rodIndex];
  if (!rod) return;
  const p = clamp(power, 0.25, 1.0);
  const dir = (rod.spec.team === 0 ? 1 : -1) * (backhand ? -1 : 1);
  rod.tiltedUp = false;
  rod.kickTimer = 0.21;
  rod.kickPower = p;
  // Wind up slightly back if near vertical, then whip forward with crisp angular velocity
  rod.angle = -dir * (0.42 + p * 0.25);
  rod.omega = dir * (22 + p * 18);
  rod.targetAngle = dir * 0.72;
}

/** Set whether a rod is tilted up (foot raised above ball height so passes roll freely underneath). */
export function setRodTilt(state: FoosballState, rodIndex: number, tiltedUp: boolean): void {
  const rod = state.rods[rodIndex];
  if (!rod) return;
  rod.tiltedUp = tiltedUp;
  if (tiltedUp) {
    // Tilt feet up toward attacking direction (~74 degrees = 1.29 rad -> footBottomY = 0.064m >> 0.035m)
    const dir = rod.spec.team === 0 ? 1 : -1;
    rod.targetAngle = dir * 1.29;
  } else if (rod.kickTimer <= 0) {
    rod.targetAngle = 0;
  }
}

/** Choose the best rod index for a team based on current ball position (smart auto-select). */
export function selectBestRodForTeam(state: FoosballState, team: FoosTeam): number {
  const rodIds = TEAM_RODS[team];
  const bx = state.ball.x;
  const bvx = state.ball.vx;
  // Look slightly ahead along ball velocity
  const lookX = bx + bvx * 0.08;
  let best = rodIds[0];
  let bestScore = Infinity;
  for (const id of rodIds) {
    const rx = FOOS_RODS[id].x;
    const dist = Math.abs(lookX - rx);
    // Slight preference for rods just behind the ball on the team's defensive side so you can strike forward
    const behindBonus = team === 0 ? (rx <= bx + 0.035 ? -0.025 : 0.03) : (rx >= bx - 0.035 ? -0.025 : 0.03);
    const score = dist + behindBonus;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

/** Pick the slide value that puts the closest figure on `rod` right onto `targetZ`. */
export function slideForClosestFigure(rod: FoosRodState, targetZ: number): number {
  const { figureCount, spacing, maxSlide } = rod.spec;
  const halfSpan = ((figureCount - 1) * spacing) / 2;
  let bestSlide = 0;
  let bestDist = Infinity;
  for (let i = 0; i < figureCount; i++) {
    const figOffset = -halfSpan + i * spacing;
    const desiredSlide = clamp(targetZ - figOffset, -maxSlide, maxSlide);
    const actualZ = desiredSlide + figOffset;
    const d = Math.abs(actualZ - targetZ);
    if (d < bestDist) {
      bestDist = d;
      bestSlide = desiredSlide;
    }
  }
  return bestSlide;
}

/**
 * Update the Blue Lantern opponent AI controlling all 4 Crimson rods (indices 7, 6, 4, 2).
 */
export function stepFoosballAi(state: FoosballState, ai: FoosAiProfile, dt: number): void {
  if (state.phase !== 'playing') return;
  state.aiJitterPhase += dt * (1.8 + ai.skill * 2.2);

  const b = state.ball;
  const oppRods = TEAM_RODS[1]; // [7 goalie, 6 defense, 4 midfield, 2 attack]

  oppRods.forEach((rodIdx, slot) => {
    const rod = state.rods[rodIdx];
    if (state.aiKickCooldown[slot] > 0) {
      state.aiKickCooldown[slot] = Math.max(0, state.aiKickCooldown[slot] - dt);
    }

    const dx = b.x - rod.spec.x;
    // Predict Z slightly ahead if ball is traveling toward this rod
    const approaching = (dx < 0 && b.vx > 0.08) || (dx > 0 && b.vx < -0.08);
    const tLead = approaching ? clamp(Math.abs(dx) / Math.max(0.4, Math.abs(b.vx)), 0, 0.28) : 0.04;
    const leadZ = clamp(b.z + b.vz * tLead * (0.4 + ai.skill * 0.55), -FOOS_SPEC.halfZ + 0.04, FOOS_SPEC.halfZ - 0.04);

    // Human imperfection / defensive opening scaled by errorSpread
    const wobble = Math.sin(state.aiJitterPhase + slot * 1.9) * ai.errorSpread * 0.045;
    let aimZ = leadZ + wobble;

    // Goalie stays disciplined inside the goal mouth
    if (rod.spec.role === 'goalie') {
      aimZ = clamp(aimZ, -FOOS_SPEC.goalHalfW * 1.05, FOOS_SPEC.goalHalfW * 1.05);
    }

    const desiredSlide = slideForClosestFigure(rod, aimZ);
    const trackRate = 3.5 + ai.skill * 9.5;
    rod.targetSlide += (desiredSlide - rod.targetSlide) * Math.min(1, trackRate * dt);
    rod.targetSlide = clamp(rod.targetSlide, -rod.spec.maxSlide, rod.spec.maxSlide);

    // If ball is directly behind this rod (on +X side for Team 1) and moving fast toward goal, tilt out of the way so AI doesn't own-goal
    if (dx > 0.015 && dx < 0.075 && b.vx < -0.35 && rod.spec.role !== 'goalie') {
      setRodTilt(state, rodIdx, true);
      return;
    } else if (rod.tiltedUp) {
      setRodTilt(state, rodIdx, false);
    }

    // Strike when ball enters kicking window in front/under this rod!
    if (state.aiKickCooldown[slot] <= 0 && dx <= 0.045 && dx >= -0.068) {
      const figs = getFigureZPositions(rod);
      const minZDist = figs.reduce((m, fz) => Math.min(m, Math.abs(fz - b.z)), Infinity);
      if (minZDist <= FOOS_SPEC.footHalfWidthZ + FOOS_SPEC.ballRadius + 0.022) {
        const power = clamp(0.55 + ai.skill * 0.35 + ai.nerve * 0.12, 0.45, 0.98);
        triggerRodKick(state, rodIdx, power, false);
        state.aiKickCooldown[slot] = Math.max(0.2, 0.58 - ai.skill * 0.34);
      }
    }
  });
}

/**
 * Step the full Foosball simulation forward by `dt` seconds using continuous sub-stepping.
 */
export function stepFoosball(
  state: FoosballState,
  dt: number,
  ai?: FoosAiProfile | null,
): FoosEvent[] {
  const events: FoosEvent[] = [];
  const clampedDt = Math.min(dt, 0.05);

  if (state.phase === 'match_over') return events;

  if (state.phase === 'goal_pause' || state.phase === 'kickoff') {
    state.pauseTimer -= clampedDt;
    // Gently damp ball inside goal pan during celebration
    state.ball.vx *= Math.exp(-5 * clampedDt);
    state.ball.vz *= Math.exp(-5 * clampedDt);
    state.ball.x += state.ball.vx * clampedDt;
    state.ball.z += state.ball.vz * clampedDt;
    if (state.pauseTimer <= 0) {
      events.push(dropBallServe(state, state.serveSide));
    }
    return events;
  }

  if (ai) {
    stepFoosballAi(state, ai, clampedDt);
  }

  const substeps = Math.max(8, Math.ceil(clampedDt / (1 / 480)));
  const subDt = clampedDt / substeps;
  const {
    halfX,
    halfZ,
    goalHalfW,
    goalDepth,
    cornerRamp,
    ballRadius: R,
    footLen,
    footHalfThickX,
    footHalfWidthZ,
    wallRestitution,
    footRestitution,
    rollingFriction,
    maxBallSpeed,
  } = FOOS_SPEC;

  for (let step = 0; step < substeps; step++) {
    if (state.phase !== 'playing') break;

    // 1. Update all 8 rods (slide + angular dynamics)
    for (let rIdx = 0; rIdx < state.rods.length; rIdx++) {
      const rod = state.rods[rIdx];
      const oldSlide = rod.slide;
      const slideAlpha = 1 - Math.exp(-26 * subDt);
      rod.slide += (rod.targetSlide - rod.slide) * slideAlpha;

      // Bumper impact check when slamming against slide limit
      const clampedSlide = clamp(rod.slide, -rod.spec.maxSlide, rod.spec.maxSlide);
      if (Math.abs(rod.slide - clampedSlide) > 1e-4) {
        rod.slide = clampedSlide;
      }
      rod.slideVel = (rod.slide - oldSlide) / subDt;

      // Angular motion: kick whip vs return spring
      if (rod.kickTimer > 0) {
        rod.kickTimer = Math.max(0, rod.kickTimer - subDt);
        rod.angle += rod.omega * subDt;
        rod.omega *= Math.exp(-9.5 * subDt);
        if (rod.angle > 1.35) {
          rod.angle = 1.35;
          rod.omega *= -0.25;
        } else if (rod.angle < -1.35) {
          rod.angle = -1.35;
          rod.omega *= -0.25;
        }
        if (rod.kickTimer <= 0) {
          rod.targetAngle = rod.tiltedUp ? (rod.spec.team === 0 ? 1.29 : -1.29) : 0;
        }
      } else {
        const diff = rod.targetAngle - rod.angle;
        const springOmega = diff * 18;
        rod.omega += (springOmega - rod.omega) * Math.min(1, 22 * subDt);
        rod.angle += rod.omega * subDt;
      }
    }

    // 2. Ball motion (drop Y bounce if newly served + horizontal rolling + corner ramp slope)
    const b = state.ball;
    if (b.y > R || Math.abs(b.vy) > 0.01) {
      b.vy -= 9.81 * subDt;
      b.y += b.vy * subDt;
      if (b.y <= R) {
        b.y = R;
        b.vy = Math.abs(b.vy) > 0.35 ? -b.vy * 0.32 : 0;
      }
    }

    // Sloped corner anti-stall gravity!
    const cornerStartX = halfX - cornerRamp;
    const cornerStartZ = halfZ - cornerRamp;
    const axAbs = Math.abs(b.x);
    const azAbs = Math.abs(b.z);
    if (axAbs > cornerStartX && azAbs > cornerStartZ) {
      const penetration = (axAbs - cornerStartX) + (azAbs - cornerStartZ) - cornerRamp * 0.15;
      if (penetration > 0) {
        // Sloped wedge accelerates ball smoothly inward toward center of table
        const slopeAccel = 3.6;
        b.vx -= Math.sign(b.x) * slopeAccel * 0.7071 * subDt;
        b.vz -= Math.sign(b.z) * slopeAccel * 0.7071 * subDt;
      }
    }

    // Smooth rolling friction
    const damp = Math.exp(-rollingFriction * subDt);
    b.vx *= damp;
    b.vz *= damp;

    // Speed clamp
    const spd = Math.hypot(b.vx, b.vz);
    if (spd > maxBallSpeed) {
      const scale = maxBallSpeed / spd;
      b.vx *= scale;
      b.vz *= scale;
    }

    b.x += b.vx * subDt;
    b.z += b.vz * subDt;
    b.spinX = b.vz / R;
    b.spinZ = -b.vx / R;

    // 3. Ball vs 22 Figure Feet Collisions (with true 3D height clearance!)
    for (let rIdx = 0; rIdx < state.rods.length; rIdx++) {
      const rod = state.rods[rIdx];
      const { footOffsetX, canHitBall } = getFootGeometry(rod.angle);
      if (!canHitBall) continue;

      const footCenterX = rod.spec.x + footOffsetX;
      // Quick X broadphase
      if (Math.abs(b.x - footCenterX) > R + footHalfThickX + 0.008) continue;

      const figs = getFigureZPositions(rod);
      const footVx = footLen * rod.omega * Math.cos(rod.angle);
      const footVz = rod.slideVel;

      for (let f = 0; f < figs.length; f++) {
        const fz = figs[f];
        // Closest point on foot OBB (aligned in X-Z) to ball center
        const cx = clamp(b.x, footCenterX - footHalfThickX, footCenterX + footHalfThickX);
        const cz = clamp(b.z, fz - footHalfWidthZ, fz + footHalfWidthZ);
        const dx = b.x - cx;
        const dz = b.z - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq < R * R) {
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let nz = 0;
          if (dist > 1e-6) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            // Deep overlap fallback: push out along rod swing direction or nearest X side
            nx = footVx !== 0 ? Math.sign(footVx) : b.x >= footCenterX ? 1 : -1;
            nz = 0;
          }

          // Separate ball cleanly from foot
          const overlap = R - dist + 0.0005;
          b.x += nx * overlap;
          b.z += nz * overlap;

          // Relative velocity along contact normal
          const rvx = b.vx - footVx;
          const rvz = b.vz - footVz;
          const relNormal = rvx * nx + rvz * nz;

          if (relNormal < 0) {
            const j = -(1 + footRestitution) * relNormal;
            b.vx += j * nx;
            b.vz += j * nz;

            // Active kick boost + lateral pull-shot / push-shot angle transfer!
            if (rod.kickTimer > 0 && Math.abs(rod.omega) > 5) {
              const kickDir = Math.sign(footVx || (rod.spec.team === 0 ? 1 : -1));
              const extraKick = (0.85 + rod.kickPower * 1.45) * kickDir;
              b.vx += extraKick * Math.abs(nx);
              // Pull/push shot lateral cut + subtle edge deflection off foot corner
              const edgeCut = clamp((b.z - fz) / (footHalfWidthZ + R), -1, 1);
              b.vz += footVz * 0.58 + edgeCut * (0.45 + rod.kickPower * 0.45);
            } else {
              // Passive trapping / lateral dragging while sliding
              b.vz += footVz * 0.28;
            }

            const hitSpeed = Math.hypot(b.vx, b.vz);
            // Track saves when goalie blocks a fast shot headed toward their goal
            if (
              rod.spec.role === 'goalie' &&
              b.lastTouchTeam !== null &&
              b.lastTouchTeam !== rod.spec.team &&
              Math.abs(rvx) > 0.7
            ) {
              if (rod.spec.team === 0) state.saves += 1;
            }

            b.lastTouchTeam = rod.spec.team;
            b.lastTouchRod = rod.spec.index;
            b.wallBanksSinceKick = 0;

            if (hitSpeed > 0.14) {
              events.push({
                type: 'kick',
                rodIndex: rod.spec.index,
                team: rod.spec.team,
                speed: hitSpeed,
                x: b.x,
                z: b.z,
              });
            }
          }
        }
      }
    }

    // 4. Side Walls (Z = ±halfZ)
    if (b.z > halfZ - R) {
      b.z = halfZ - R;
      if (b.vz > 0) {
        const imp = b.vz;
        b.vz = -b.vz * wallRestitution;
        b.wallBanksSinceKick += 1;
        if (imp > 0.12) events.push({ type: 'wall', speed: imp, x: b.x, z: b.z });
      }
    } else if (b.z < -halfZ + R) {
      b.z = -halfZ + R;
      if (b.vz < 0) {
        const imp = -b.vz;
        b.vz = -b.vz * wallRestitution;
        b.wallBanksSinceKick += 1;
        if (imp > 0.12) events.push({ type: 'wall', speed: imp, x: b.x, z: b.z });
      }
    }

    // 5. End Walls (X = ±halfX) & Goal Mouths (|z| < goalHalfW)
    const insideGoalMouth = Math.abs(b.z) < goalHalfW - R * 0.35;

    // Goal post circle collisions at (±halfX, ±goalHalfW)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * halfX;
        const pz = sz * goalHalfW;
        const pdx = b.x - px;
        const pdz = b.z - pz;
        const dSq = pdx * pdx + pdz * pdz;
        const postR = R + 0.008;
        if (dSq < postR * postR && dSq > 1e-8) {
          const d = Math.sqrt(dSq);
          const nx = pdx / d;
          const nz = pdz / d;
          b.x = px + nx * postR;
          b.z = pz + nz * postR;
          const vn = b.vx * nx + b.vz * nz;
          if (vn < 0) {
            b.vx -= (1 + wallRestitution) * vn * nx;
            b.vz -= (1 + wallRestitution) * vn * nz;
            events.push({ type: 'wall', speed: -vn, x: b.x, z: b.z });
          }
        }
      }
    }

    if (!insideGoalMouth) {
      if (b.x > halfX - R) {
        b.x = halfX - R;
        if (b.vx > 0) {
          const imp = b.vx;
          b.vx = -b.vx * wallRestitution;
          b.wallBanksSinceKick += 1;
          if (imp > 0.12) events.push({ type: 'wall', speed: imp, x: b.x, z: b.z });
        }
      } else if (b.x < -halfX + R) {
        b.x = -halfX + R;
        if (b.vx < 0) {
          const imp = -b.vx;
          b.vx = -b.vx * wallRestitution;
          b.wallBanksSinceKick += 1;
          if (imp > 0.12) events.push({ type: 'wall', speed: imp, x: b.x, z: b.z });
        }
      }
    } else {
      // Ball entered goal mouth! Check if completely across goal line
      if (b.x > halfX + R * 0.65) {
        // Team 0 (Player) scored in Team 1's goal (+X)!
        b.x = Math.min(b.x, halfX + goalDepth - R);
        scoreGoal(state, 0, events);
        break;
      } else if (b.x < -(halfX + R * 0.65)) {
        // Team 1 (Opponent) scored in Team 0's goal (-X)!
        b.x = Math.max(b.x, -(halfX + goalDepth - R));
        scoreGoal(state, 1, events);
        break;
      }
    }

    // 6. Dead-ball anti-stall check (if ball stops between unreachable rods)
    if (Math.hypot(b.vx, b.vz) < 0.03) {
      const nearAnyRod = state.rods.some((r) => Math.abs(b.x - r.spec.x) <= 0.068);
      state.stallTimer += subDt * (nearAnyRod ? 0.45 : 1.0);
      if (state.stallTimer >= 1.6) {
        state.stallTimer = 0;
        const nudgeX = b.x === 0 ? (nextRand(state) < 0.5 ? -0.35 : 0.35) : -Math.sign(b.x) * 0.32;
        const nudgeZ = b.z === 0 ? 0.22 : -Math.sign(b.z) * 0.26;
        b.vx += nudgeX;
        b.vz += nudgeZ;
        events.push({ type: 'nudge', x: b.x, z: b.z });
      }
    } else {
      state.stallTimer = 0;
    }
  }

  return events;
}

function scoreGoal(state: FoosballState, scorer: FoosTeam, events: FoosEvent[]): void {
  const b = state.ball;
  if (scorer === 0) {
    if (b.wallBanksSinceKick >= 1) state.bankGoals += 1;
    if (b.lastTouchRod === 3) state.fiveBarGoals += 1;
  }

  // Challenge-specific scoring
  if (state.config.mode === 'five_bar') {
    if (scorer === 0 && b.lastTouchRod === 3) {
      state.scores[0] += 1;
    } else if (scorer === 1) {
      state.scores[1] += 1;
    }
  } else if (state.config.mode === 'bank_master') {
    if (scorer === 0 && b.wallBanksSinceKick >= 1) {
      state.scores[0] += 1;
    } else if (scorer === 1) {
      state.scores[1] += 1;
    }
  } else {
    state.scores[scorer] += 1;
  }

  // Conceding side receives the next serve
  state.serveSide = (1 - scorer) as FoosTeam;
  events.push({ type: 'goal', scorer, scores: [state.scores[0], state.scores[1]] });

  // Check match end (or shutout failure)
  if (state.config.mode === 'shutout' && scorer === 1) {
    state.matchWinner = 1;
    state.phase = 'match_over';
    events.push({ type: 'match', winner: 1, scores: [state.scores[0], state.scores[1]] });
    return;
  }

  if (state.scores[scorer] >= state.config.targetGoals && state.config.mode !== 'practice') {
    state.matchWinner = scorer;
    state.phase = 'match_over';
    events.push({ type: 'match', winner: scorer, scores: [state.scores[0], state.scores[1]] });
    return;
  }

  state.phase = 'goal_pause';
  state.pauseTimer = 1.35;
}
