// Pure deterministic continuous Air Hockey physics & tournament rules engine.
// Zero DOM or Three.js dependencies — runs identically in browser and Node tests.

export const AIR_HOCKEY_SPEC = {
  /** Regulation tournament table interior length (Z: -1.07 .. +1.07 m) */
  length: 2.14,
  halfLength: 1.07,
  /** Regulation tournament table interior width (X: -0.535 .. +0.535 m) */
  width: 1.07,
  halfWidth: 0.535,
  /** Goal slot opening width (0.26 m -> X: -0.13 .. +0.13 m) */
  goalWidth: 0.26,
  goalHalfWidth: 0.13,
  /** Steel goal-post corner radius for crisp post bounces */
  goalPostRadius: 0.008,
  /** Distance past end rail center where a goal triggers cleanly */
  goalLineDepth: 0.014,
  /** Tournament resin puck radius (36 mm) */
  puckRadius: 0.036,
  /** Tournament striker mallet radius (52 mm) */
  malletRadius: 0.052,
  /** Center-line safety clearance so mallets never cross center ice */
  centerClearance: 0.004,
  /** Puck mass (kg) & effective hand-held mallet mass (kg) */
  puckMass: 0.032,
  malletMass: 0.24,
  /** Elastic rebound restitution against aluminum rails */
  wallRestitution: 0.92,
  /** Elastic rebound restitution against striker mallet */
  malletRestitution: 0.88,
  /** Low viscous air-cushion drag (1/s) */
  airDrag: 0.16,
  /** Spin decay (1/s) */
  spinDecay: 0.9,
  /** Maximum puck speed (m/s) */
  maxPuckSpeed: 8.6,
  /** Maximum mallet swing speed (m/s) */
  maxMalletSpeed: 5.8,
  /** Default substeps per frame for zero-tunneling collision solving */
  substeps: 8,
} as const;

export type AirHockeyMode = 'first7' | 'first11' | 'blitz';
export type PlayerSide = 0 | 1;

export interface PuckState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Angular spin (rad/s) around +Y for subtle wall-spin tangents */
  spin: number;
  /** Last side that struck the puck (null before first touch) */
  lastTouch: PlayerSide | null;
  /** Side-rail bounces since last mallet touch (for bank-shot detection) */
  railBouncesSinceTouch: number;
  /** Whether the puck is currently in active play on the ice */
  active: boolean;
}

export interface MalletState {
  side: PlayerSide;
  x: number;
  z: number;
  vx: number;
  vz: number;
  targetX: number;
  targetZ: number;
}

export type AirHockeyEvent =
  | { kind: 'mallet'; side: PlayerSide; x: number; z: number; speed: number; isSlap: boolean }
  | { kind: 'wall'; wall: 'left' | 'right' | 'top' | 'bottom' | 'post'; x: number; z: number; speed: number }
  | { kind: 'goal'; scorer: PlayerSide; x: number; z: number; bankShot: boolean; shotSpeed: number }
  | { kind: 'overtime' }
  | { kind: 'matchOver'; winner: PlayerSide };

export interface AirHockeyState {
  mode: AirHockeyMode;
  targetScore: number;
  /** Seconds remaining in Blitz mode (0 in sudden-death overtime) */
  clockSec: number;
  overtime: boolean;
  scores: [number, number];
  phase: 'faceoff' | 'playing' | 'goalPause' | 'over';
  winner: PlayerSide | null;
  pauseTimer: number;
  /** Who gets the next face-off drop (null = center ice) */
  nextDropSide: PlayerSide | null;
  puck: PuckState;
  mallets: [MalletState, MalletState];
  /** Match telemetry */
  maxShotSpeed: number;
  bankGoals: [number, number];
  saves: [number, number];
}

export interface AirHockeyAiProfile {
  skill: number;
  errorSpread: number;
  reactionSec: number;
  nerve: number;
}

export interface AirHockeyAiMemory {
  aimX: number;
  aimZ: number;
  thinkTimer: number;
  attackCooldown: number;
  biasX: number;
}

/** Clamp a mallet strictly inside its legal half of the rink (never crossing center ice!). */
export function clampMalletPosition(
  side: PlayerSide,
  x: number,
  z: number,
): { x: number; z: number } {
  const S = AIR_HOCKEY_SPEC;
  const maxX = S.halfWidth - S.malletRadius;
  const clampedX = Math.max(-maxX, Math.min(maxX, x));

  const nearCenter = S.malletRadius + S.centerClearance;
  const nearEnd = S.halfLength - S.malletRadius;
  const clampedZ =
    side === 0
      ? Math.max(nearCenter, Math.min(nearEnd, z))
      : Math.max(-nearEnd, Math.min(-nearCenter, z));

  return { x: clampedX, z: clampedZ };
}

/** Create a fresh regulation Air Hockey match state. */
export function createAirHockeyMatch(opts?: {
  mode?: AirHockeyMode;
  targetScore?: number;
  blitzSeconds?: number;
}): AirHockeyState {
  const mode: AirHockeyMode = opts?.mode ?? 'first7';
  const targetScore =
    opts?.targetScore ?? (mode === 'first11' ? 11 : mode === 'first7' ? 7 : 999);
  const clockSec = mode === 'blitz' ? (opts?.blitzSeconds ?? 120) : 0;

  const state: AirHockeyState = {
    mode,
    targetScore,
    clockSec,
    overtime: false,
    scores: [0, 0],
    phase: 'playing',
    winner: null,
    pauseTimer: 0,
    nextDropSide: null,
    puck: {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      spin: 0,
      lastTouch: null,
      railBouncesSinceTouch: 0,
      active: true,
    },
    mallets: [
      { side: 0, x: 0, z: 0.72, vx: 0, vz: 0, targetX: 0, targetZ: 0.72 },
      { side: 1, x: 0, z: -0.72, vx: 0, vz: 0, targetX: 0, targetZ: -0.72 },
    ],
    maxShotSpeed: 0,
    bankGoals: [0, 0],
    saves: [0, 0],
  };
  return state;
}

/** Drop the puck cleanly at center ice (`side === null`) or on a player's face-off dot. */
export function dropPuck(
  state: AirHockeyState,
  side: PlayerSide | null = null,
  initialVx = 0,
  initialVz = 0,
): void {
  state.puck.x = 0;
  state.puck.z = side === null ? 0 : side === 0 ? 0.36 : -0.36;
  state.puck.vx = initialVx;
  state.puck.vz = initialVz;
  state.puck.spin = 0;
  state.puck.lastTouch = null;
  state.puck.railBouncesSinceTouch = 0;
  state.puck.active = true;
  state.phase = 'playing';
  state.pauseTimer = 0;
}

/** Set desired target coordinates for a player's mallet (auto-clamped to legal half). */
export function setMalletTarget(
  state: AirHockeyState,
  side: PlayerSide,
  x: number,
  z: number,
): void {
  const c = clampMalletPosition(side, x, z);
  state.mallets[side].targetX = c.x;
  state.mallets[side].targetZ = c.z;
}

/** Resolve elastic collision between the puck and a single steel goal post corner. */
function collideGoalPost(
  puck: PuckState,
  postX: number,
  postZ: number,
): { hit: boolean; speed: number } {
  const S = AIR_HOCKEY_SPEC;
  const dx = puck.x - postX;
  const dz = puck.z - postZ;
  const distSq = dx * dx + dz * dz;
  const minD = S.puckRadius + S.goalPostRadius;
  if (distSq >= minD * minD || distSq < 1e-12) return { hit: false, speed: 0 };

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  puck.x = postX + nx * (minD + 0.0004);
  puck.z = postZ + nz * (minD + 0.0004);

  const vn = puck.vx * nx + puck.vz * nz;
  if (vn < 0) {
    const j = -(1 + S.wallRestitution) * vn;
    puck.vx += j * nx;
    puck.vz += j * nz;
    return { hit: true, speed: Math.abs(vn) };
  }
  return { hit: false, speed: 0 };
}

/**
 * Advance Air Hockey simulation by `dt` seconds using continuous sub-stepping (minimum 8 substeps,
 * automatically scaling up for ultra-fast shots so tunneling is mathematically impossible).
 */
export function stepAirHockey(
  state: AirHockeyState,
  dt: number,
  opts?: { substeps?: number; disableRulesClock?: boolean },
): AirHockeyEvent[] {
  const events: AirHockeyEvent[] = [];
  const safeDt = Math.max(0, Math.min(0.05, dt));
  if (safeDt <= 0) return events;

  const S = AIR_HOCKEY_SPEC;

  // Handle post-goal celebration pause before next face-off drop
  if (state.phase === 'goalPause') {
    state.pauseTimer -= safeDt;
    // Allow mallets to keep sliding smoothly back to defensive stance during pause
    for (const m of state.mallets) {
      const clamped = clampMalletPosition(m.side, m.targetX, m.targetZ);
      const dx = clamped.x - m.x;
      const dz = clamped.z - m.z;
      const dist = Math.hypot(dx, dz);
      const stepMax = S.maxMalletSpeed * safeDt;
      if (dist > stepMax && dist > 1e-6) {
        m.x += (dx / dist) * stepMax;
        m.z += (dz / dist) * stepMax;
      } else {
        m.x = clamped.x;
        m.z = clamped.z;
      }
      m.vx = 0;
      m.vz = 0;
    }
    if (state.pauseTimer <= 0) {
      dropPuck(state, state.nextDropSide);
    }
    return events;
  }

  if (state.phase === 'over') return events;

  // Timed Blitz countdown + Sudden Death overtime
  if (state.mode === 'blitz' && !opts?.disableRulesClock && !state.overtime) {
    state.clockSec = Math.max(0, state.clockSec - safeDt);
    if (state.clockSec <= 0) {
      if (state.scores[0] !== state.scores[1]) {
        state.phase = 'over';
        state.winner = state.scores[0] > state.scores[1] ? 0 : 1;
        state.puck.active = false;
        events.push({ kind: 'matchOver', winner: state.winner });
        return events;
      }
      state.overtime = true;
      events.push({ kind: 'overtime' });
    }
  }

  const puck = state.puck;
  const puckSpeed = Math.hypot(puck.vx, puck.vz);
  const baseSub = opts?.substeps ?? S.substeps;
  // Adaptive substepping guarantees puck moves < 25% of its radius per substep even at extreme speed
  const adaptiveSub = Math.ceil((puckSpeed * safeDt) / (S.puckRadius * 0.25));
  const substeps = Math.max(baseSub, Math.min(48, adaptiveSub));
  const subDt = safeDt / substeps;

  let malletEmitMask = 0;
  let wallEmitCount = 0;

  for (let step = 0; step < substeps; step++) {
    // 1. Advance mallets smoothly toward targets with real bounded velocity
    for (let s = 0; s < 2; s++) {
      const m = state.mallets[s];
      const clamped = clampMalletPosition(m.side, m.targetX, m.targetZ);
      const dx = clamped.x - m.x;
      const dz = clamped.z - m.z;
      const dist = Math.hypot(dx, dz);
      const maxMove = S.maxMalletSpeed * subDt;
      const prevX = m.x;
      const prevZ = m.z;

      if (dist > 1e-6) {
        // Snappy response for crisp 1:1 mouse/touch feel while preserving physical velocity ceiling
        const frac = Math.min(1, 1 - Math.exp(-36 * subDt));
        let moveX = dx * frac;
        let moveZ = dz * frac;
        const moveDist = Math.hypot(moveX, moveZ);
        if (moveDist > maxMove) {
          moveX = (moveX / moveDist) * maxMove;
          moveZ = (moveZ / moveDist) * maxMove;
        }
        const nextPos = clampMalletPosition(m.side, m.x + moveX, m.z + moveZ);
        m.x = nextPos.x;
        m.z = nextPos.z;
      }
      m.vx = (m.x - prevX) / subDt;
      m.vz = (m.z - prevZ) / subDt;
    }

    if (!puck.active) continue;

    // 2. Integrate puck on low-friction air cushion
    const damp = Math.exp(-S.airDrag * subDt);
    puck.vx *= damp;
    puck.vz *= damp;
    puck.spin *= Math.exp(-S.spinDecay * subDt);
    puck.x += puck.vx * subDt;
    puck.z += puck.vz * subDt;

    // 3. Exact elastic Puck-vs-Mallet collisions with genuine velocity momentum transfer
    const minDist = S.puckRadius + S.malletRadius;
    for (let s = 0; s < 2; s++) {
      const m = state.mallets[s];
      const dx = puck.x - m.x;
      const dz = puck.z - m.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-6 ? dx / dist : 0;
        const nz = dist > 1e-6 ? dz / dist : m.side === 0 ? -1 : 1;

        // Separate puck cleanly outside mallet
        puck.x = m.x + nx * (minDist + 0.0005);
        puck.z = m.z + nz * (minDist + 0.0005);

        const rvx = puck.vx - m.vx;
        const rvz = puck.vz - m.vz;
        const rvn = rvx * nx + rvz * nz;

        // Detect defensive save (stopping an opponent shot moving toward own goal)
        const wasThreat =
          puck.lastTouch !== null &&
          puck.lastTouch !== m.side &&
          ((m.side === 0 && puck.vz > 1.2) || (m.side === 1 && puck.vz < -1.2));

        if (rvn < 0) {
          // Hand-braced mallet has high effective inertia so slap shots snap crisply
          const invMp = 1 / S.puckMass;
          const invMm = 1 / (S.malletMass * 3.0);
          const j = (-(1 + S.malletRestitution) * rvn) / (invMp + invMm);
          puck.vx += j * invMp * nx;
          puck.vz += j * invMp * nz;

          // Subtle tangential friction imparts realistic cut-shot English & spin
          const tx = -nz;
          const tz = nx;
          const rvt = rvx * tx + rvz * tz;
          puck.vx -= rvt * 0.14 * tx;
          puck.vz -= rvt * 0.14 * tz;
          puck.spin = Math.max(-28, Math.min(28, puck.spin - rvt * 6.5));
        } else {
          // Mallet gently pushing a slower/stationary puck forward
          const malletNormSpeed = m.vx * nx + m.vz * nz;
          if (malletNormSpeed > 0.05) {
            puck.vx += nx * malletNormSpeed * 0.5;
            puck.vz += nz * malletNormSpeed * 0.5;
          }
        }

        // Anti-pinning escape: if puck is simultaneously squeezed against a rail, pop cleanly along rail!
        const hitLeft = puck.x < -S.halfWidth + S.puckRadius;
        const hitRight = puck.x > S.halfWidth - S.puckRadius;
        const hitTop = puck.z < -S.halfLength + S.puckRadius && Math.abs(puck.x) >= S.goalHalfWidth;
        const hitBot = puck.z > S.halfLength - S.puckRadius && Math.abs(puck.x) >= S.goalHalfWidth;
        if (hitLeft || hitRight || hitTop || hitBot) {
          const escapeDirX = hitLeft ? 1 : hitRight ? -1 : 0;
          const escapeDirZ = hitTop ? 1 : hitBot ? -1 : 0;
          // Push puck tangentially out of the pinch toward open ice
          const pushZ = hitLeft || hitRight ? (puck.z >= m.z ? 1 : -1) : escapeDirZ;
          const pushX = hitTop || hitBot ? (puck.x >= m.x ? 1 : -1) : escapeDirX;
          puck.vx += pushX * 0.95;
          puck.vz += pushZ * 0.95;
          puck.x = Math.max(-S.halfWidth + S.puckRadius + 0.001, Math.min(S.halfWidth - S.puckRadius - 0.001, puck.x));
          if (hitTop) puck.z = -S.halfLength + S.puckRadius + 0.001;
          if (hitBot) puck.z = S.halfLength - S.puckRadius - 0.001;
        }

        // Clamp puck speed
        const spd = Math.hypot(puck.vx, puck.vz);
        if (spd > S.maxPuckSpeed) {
          puck.vx = (puck.vx / spd) * S.maxPuckSpeed;
          puck.vz = (puck.vz / spd) * S.maxPuckSpeed;
        }
        if (spd > state.maxShotSpeed) state.maxShotSpeed = spd;

        if (wasThreat) state.saves[m.side] += 1;
        puck.lastTouch = m.side;
        puck.railBouncesSinceTouch = 0;

        const bit = 1 << s;
        if ((malletEmitMask & bit) === 0) {
          malletEmitMask |= bit;
          const impactSpeed = Math.abs(rvn) + Math.hypot(m.vx, m.vz) * 0.35;
          events.push({
            kind: 'mallet',
            side: m.side,
            x: puck.x,
            z: puck.z,
            speed: impactSpeed,
            isSlap: impactSpeed > 2.4,
          });
        }
      }
    }

    // 4. Side rebound rail collisions (with subtle spin-tangent English)
    const maxPx = S.halfWidth - S.puckRadius;
    if (puck.x < -maxPx) {
      const imp = Math.abs(puck.vx);
      puck.x = -maxPx;
      puck.vx = Math.abs(puck.vx) * S.wallRestitution;
      puck.vz += puck.spin * 0.012;
      puck.spin *= 0.65;
      puck.railBouncesSinceTouch += 1;
      if (wallEmitCount < 2 && imp > 0.15) {
        wallEmitCount++;
        events.push({ kind: 'wall', wall: 'left', x: -S.halfWidth, z: puck.z, speed: imp });
      }
    } else if (puck.x > maxPx) {
      const imp = Math.abs(puck.vx);
      puck.x = maxPx;
      puck.vx = -Math.abs(puck.vx) * S.wallRestitution;
      puck.vz -= puck.spin * 0.012;
      puck.spin *= 0.65;
      puck.railBouncesSinceTouch += 1;
      if (wallEmitCount < 2 && imp > 0.15) {
        wallEmitCount++;
        events.push({ kind: 'wall', wall: 'right', x: S.halfWidth, z: puck.z, speed: imp });
      }
    }

    // 5. Goal-post corner bounces (all 4 corners of the two goal mouths)
    const posts: Array<[number, number]> = [
      [-S.goalHalfWidth, -S.halfLength],
      [S.goalHalfWidth, -S.halfLength],
      [-S.goalHalfWidth, S.halfLength],
      [S.goalHalfWidth, S.halfLength],
    ];
    for (const [gx, gz] of posts) {
      const res = collideGoalPost(puck, gx, gz);
      if (res.hit && wallEmitCount < 2 && res.speed > 0.15) {
        wallEmitCount++;
        events.push({ kind: 'wall', wall: 'post', x: gx, z: gz, speed: res.speed });
      }
    }

    // 6. End rails & Goal Slot Detection
    const inGoalX = Math.abs(puck.x) < S.goalHalfWidth - S.goalPostRadius * 0.5;
    const maxPz = S.halfLength - S.puckRadius;

    if (!inGoalX) {
      if (puck.z < -maxPz) {
        const imp = Math.abs(puck.vz);
        puck.z = -maxPz;
        puck.vz = Math.abs(puck.vz) * S.wallRestitution;
        puck.vx -= puck.spin * 0.012;
        puck.spin *= 0.65;
        if (wallEmitCount < 2 && imp > 0.15) {
          wallEmitCount++;
          events.push({ kind: 'wall', wall: 'top', x: puck.x, z: -S.halfLength, speed: imp });
        }
      } else if (puck.z > maxPz) {
        const imp = Math.abs(puck.vz);
        puck.z = maxPz;
        puck.vz = -Math.abs(puck.vz) * S.wallRestitution;
        puck.vx += puck.spin * 0.012;
        puck.spin *= 0.65;
        if (wallEmitCount < 2 && imp > 0.15) {
          wallEmitCount++;
          events.push({ kind: 'wall', wall: 'bottom', x: puck.x, z: S.halfLength, speed: imp });
        }
      }
    } else {
      // Puck is entering one of the goal slots — keep inside slot sidewalls
      if (puck.z < -maxPz || puck.z > maxPz) {
        const slotMaxX = S.goalHalfWidth - S.puckRadius;
        if (puck.x < -slotMaxX) {
          puck.x = -slotMaxX;
          puck.vx = Math.abs(puck.vx) * 0.8;
        } else if (puck.x > slotMaxX) {
          puck.x = slotMaxX;
          puck.vx = -Math.abs(puck.vx) * 0.8;
        }
      }

      // Check goal plane crossing
      const goalDepth = S.halfLength + S.goalLineDepth;
      if (puck.z < -goalDepth || puck.z > goalDepth) {
        const scorer: PlayerSide = puck.z < -goalDepth ? 0 : 1;
        const conceded: PlayerSide = scorer === 0 ? 1 : 0;
        const shotSpeed = Math.hypot(puck.vx, puck.vz);
        const bankShot = puck.railBouncesSinceTouch >= 1 && puck.lastTouch === scorer;

        state.scores[scorer] += 1;
        if (bankShot) state.bankGoals[scorer] += 1;
        puck.active = false;
        puck.vx = 0;
        puck.vz = 0;

        events.push({
          kind: 'goal',
          scorer,
          x: puck.x,
          z: scorer === 0 ? -S.halfLength : S.halfLength,
          bankShot,
          shotSpeed,
        });

        // Match win condition (Target Score or Sudden-Death Overtime)
        if (state.overtime || state.scores[scorer] >= state.targetScore) {
          state.phase = 'over';
          state.winner = scorer;
          events.push({ kind: 'matchOver', winner: scorer });
        } else {
          state.phase = 'goalPause';
          state.pauseTimer = 1.25;
          state.nextDropSide = conceded;
        }
        return events;
      }
    }
  }

  return events;
}

// ---------------------------------------------------------------------------
// Smart Reactive Blue Lantern Club AI (Junie, Otis, Carmen, Deacon)
// ---------------------------------------------------------------------------

export function createAiMemory(): AirHockeyAiMemory {
  return {
    aimX: 0,
    aimZ: -0.78,
    thinkTimer: 0,
    attackCooldown: 0,
    biasX: 0,
  };
}

/** Predict puck X coordinate when it reaches `targetZ`, including side-rail bank bounces! */
export function predictPuckXAtZ(
  px: number,
  pz: number,
  vx: number,
  vz: number,
  targetZ: number,
): number {
  const S = AIR_HOCKEY_SPEC;
  if (Math.abs(vz) < 0.08) return px;
  const dt = (targetZ - pz) / vz;
  if (dt <= 0 || dt > 2.2) return px;

  const limit = S.halfWidth - S.puckRadius;
  let predX = px + vx * dt;
  // Reflect cleanly across side rails up to 3 bank bounces
  for (let b = 0; b < 3; b++) {
    if (predX > limit) predX = 2 * limit - predX;
    else if (predX < -limit) predX = -2 * limit - predX;
    else break;
  }
  return Math.max(-limit, Math.min(limit, predX));
}

/**
 * Compute reactive AI mallet target for Player 1 (defending -Z end) scaled by ClubRegular stats.
 * Defends the goal crease, reads bank angles, and unleashes counter-slaps on Carmen/Deacon.
 */
export function computeAirHockeyAiTarget(
  state: AirHockeyState,
  profile: AirHockeyAiProfile,
  memory: AirHockeyAiMemory,
  dt: number,
  rng: () => number = Math.random,
): { x: number; z: number } {
  const S = AIR_HOCKEY_SPEC;
  const puck = state.puck;
  const mallet = state.mallets[1];

  memory.thinkTimer -= dt;
  memory.attackCooldown = Math.max(0, memory.attackCooldown - dt);

  if (state.phase !== 'playing' || !puck.active) {
    return clampMalletPosition(1, 0, -0.78);
  }

  // Refresh reaction/decision cadence scaled by ClubRegular.reactionSec
  const cadence = Math.max(0.035, profile.reactionSec * 0.45);
  if (memory.thinkTimer <= 0) {
    memory.thinkTimer = cadence;
    memory.biasX = (rng() - 0.5) * 0.14 * profile.errorSpread;
  }

  const creaseZ = -S.halfLength + 0.20;
  const puckInAiHalf = puck.z < -0.02;
  const headingToAi = puck.vz < -0.15;

  let wantX = 0;
  let wantZ = creaseZ;

  if (puckInAiHalf) {
    const puckBehindMallet = puck.z < mallet.z - 0.015;
    if (puckBehindMallet) {
      // Never hit puck into own goal! Loop around the wider side first
      const sideSign = puck.x >= 0 ? -1 : 1;
      wantX = puck.x + sideSign * (S.malletRadius + S.puckRadius + 0.04);
      wantZ = Math.max(-S.halfLength + S.malletRadius + 0.02, puck.z - 0.09);
    } else if (memory.attackCooldown <= 0 && (puck.vz > -2.8 || profile.nerve > 0.55)) {
      // Attack / Counter-Slap!
      // Pick aim point: straight to goal center, or angled bank shot for Carmen/Deacon!
      let goalAimX = 0;
      if (profile.nerve > 0.65 && Math.abs(state.mallets[0].x) < 0.14) {
        // Player is guarding center — aim for an angled corner or 1-cushion bank shot!
        const bankSide = puck.x >= 0 ? 1 : -1;
        goalAimX = bankSide * (S.halfWidth * (0.72 + profile.skill * 0.35));
      } else {
        goalAimX = (state.mallets[0].x >= 0 ? -1 : 1) * S.goalHalfWidth * 0.68;
      }

      const toGoalX = goalAimX - puck.x;
      const toGoalZ = S.halfLength - puck.z;
      const len = Math.hypot(toGoalX, toGoalZ) || 1;
      const dirX = toGoalX / len;
      const dirZ = toGoalZ / len;

      // Strike right through the puck center along the shot line
      const distToPuck = Math.hypot(puck.x - mallet.x, puck.z - mallet.z);
      const strikeAhead = distToPuck < 0.24 ? 0.045 : -0.065;
      wantX = puck.x + dirX * strikeAhead + memory.biasX * 0.45;
      wantZ = puck.z + dirZ * strikeAhead;

      if (distToPuck < S.malletRadius + S.puckRadius + 0.02) {
        memory.attackCooldown = Math.max(0.14, 0.34 - profile.skill * 0.18);
      }
    } else {
      // Defensive intercept inside AI half
      const interceptZ = Math.max(creaseZ, Math.min(-0.18, puck.z - 0.06));
      const predX = predictPuckXAtZ(puck.x, puck.z, puck.vx, puck.vz, interceptZ);
      wantX = predX + memory.biasX * 0.5;
      wantZ = interceptZ;
    }
  } else if (headingToAi) {
    // Puck flying toward AI from player's half — predict bank-aware X crossing!
    const useBankPrediction = profile.skill >= 0.45;
    const rawPredX = useBankPrediction
      ? predictPuckXAtZ(puck.x, puck.z, puck.vx, puck.vz, creaseZ)
      : puck.x;
    const blend = 0.42 + profile.skill * 0.58;
    wantX = rawPredX * blend + memory.biasX;
    // Stay centered near goal crease arc
    wantX = Math.max(-S.goalHalfWidth * 1.45, Math.min(S.goalHalfWidth * 1.45, wantX));
    wantZ = creaseZ + (1 - Math.min(1, Math.abs(wantX) / S.halfWidth)) * 0.08;
  } else {
    // Puck on player's side moving away — shadow loosely near the crease
    wantX = puck.x * (0.35 + profile.skill * 0.25) + memory.biasX * 0.4;
    wantX = Math.max(-S.goalHalfWidth * 1.15, Math.min(S.goalHalfWidth * 1.15, wantX));
    wantZ = -S.halfLength + 0.26 + profile.nerve * 0.08;
  }

  // Smooth tracking speed scaled by skill (Junie feels friendly, Deacon feels razor sharp)
  const followRate = 4.2 + profile.skill * 11.5;
  const alpha = 1 - Math.exp(-followRate * dt);
  memory.aimX += (wantX - memory.aimX) * alpha;
  memory.aimZ += (wantZ - memory.aimZ) * alpha;

  return clampMalletPosition(1, memory.aimX, memory.aimZ);
}
