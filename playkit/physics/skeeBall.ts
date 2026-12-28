// Pure deterministic 3D Skee-Ball lane, curved launch ramp, parabolic flight & brass target-pocket engine.
// Zero DOM or Three.js imports so it runs identically in browsers and Node unit tests.

export const SKEE_LANE = {
  /** Interior lane width in meters */
  width: 0.62,
  halfWidth: 0.31,
  /** Wooden skee-ball radius (~3.25 in diameter) */
  ballRadius: 0.041,
  /** Release line Z coordinate */
  deckStartZ: 0.0,
  /** Flat cork rolling deck ends and curved maple ramp begins */
  rampStartZ: -2.80,
  /** Ramp launch lip Z coordinate */
  rampEndZ: -3.15,
  /** Ramp vertical rise at lip (meters) */
  rampHeight: 0.145,
  /** Launch exit slope angle at lip (~42 deg lifts ball gracefully into parabolic arc) */
  rampExitAngleRad: (42 * Math.PI) / 180,
  /** Angled target board bottom edge Z & Y */
  boardStartZ: -3.25,
  boardEndZ: -4.45,
  boardStartY: 0.14,
  /** Target board tilt angle from horizontal (30 degrees) */
  boardTiltRad: Math.PI / 6,
  /** Target board slanted length (meters along slope from s=0 to s=boardLength) */
  boardLength: 1.38564,
  /** Raised brass rim lip height above board plane */
  rimHeight: 0.022,
  /** Gravity (m/s^2) */
  gravity: 9.81,
} as const;

export const BOARD_COS = Math.cos(SKEE_LANE.boardTiltRad); // 0.866025
export const BOARD_SIN = Math.sin(SKEE_LANE.boardTiltRad); // 0.5

export interface SkeePocketSpec {
  id: string;
  points: number;
  /** Center X on board (-0.31..+0.31) */
  x: number;
  /** Center slanted distance s of the brass ring circle along tilted target board (0..1.385) */
  s: number;
  /** Center slanted distance s of the open capture zone (crescent center for 20/30/40) */
  aimS: number;
  /** Raised brass ring radius in board plane (meters) */
  radius: number;
  /** World 3D center of brass ring on board surface */
  worldY: number;
  worldZ: number;
  /** True for the elevated corner 100-point pockets */
  isCorner100: boolean;
}

/** Convert board local coordinates (x, s, heightAboveBoard) to 3D world (x, y, z). */
export function boardLocalToWorld(
  x: number,
  s: number,
  h = 0,
): { x: number; y: number; z: number } {
  // Board outward normal N = (0, BOARD_COS, BOARD_SIN)
  return {
    x,
    y: SKEE_LANE.boardStartY + s * BOARD_SIN + h * BOARD_COS,
    z: SKEE_LANE.boardStartZ - s * BOARD_COS + h * BOARD_SIN,
  };
}

/** Convert world 3D (x, y, z) to board local coordinates: s (along slope) and h (signed height above board). */
export function worldToBoardLocal(
  x: number,
  y: number,
  z: number,
): { x: number; s: number; h: number } {
  const dy = y - SKEE_LANE.boardStartY;
  const dz = z - SKEE_LANE.boardStartZ;
  // Unit tangent up the board: T = (0, BOARD_SIN, -BOARD_COS)
  // Unit normal out of the board: N = (0, BOARD_COS, BOARD_SIN)
  const s = dy * BOARD_SIN - dz * BOARD_COS;
  const h = dy * BOARD_COS + dz * BOARD_SIN;
  return { x, s, h };
}

function makePocket(
  id: string,
  points: number,
  x: number,
  s: number,
  aimS: number,
  radius: number,
  isCorner100 = false,
): SkeePocketSpec {
  const w = boardLocalToWorld(x, s, 0);
  return { id, points, x, s, aimS, radius, worldY: w.y, worldZ: w.z, isCorner100 };
}

/**
 * Authentic Skee-Ball pocket geometry in tilted board-plane coordinates:
 * - Concentric nested center rings (50 inner -> 40 -> 30 -> 20) + outer 10 apron
 * - Two iconic elevated corner 100-point pockets tucked cleanly at top-left & top-right
 */
export const SKEE_POCKETS: readonly SkeePocketSpec[] = [
  makePocket('100L', 100, -0.228, 1.245, 1.245, 0.062, true),
  makePocket('100R', 100, 0.228, 1.245, 1.245, 0.062, true),
  makePocket('50', 50, 0, 1.035, 1.035, 0.066, false),
  makePocket('40', 40, 0, 0.965, 0.898, 0.136, false),
  makePocket('30', 30, 0, 0.895, 0.758, 0.206, false),
  makePocket('20', 20, 0, 0.825, 0.618, 0.276, false),
];

/** Smooth curved wooden launch ramp profile y(z) and slope dy/d(-z) for z in [rampEndZ, rampStartZ]. */
export function rampProfile(z: number): { y: number; slope: number } {
  if (z >= SKEE_LANE.rampStartZ) return { y: 0, slope: 0 };
  const len = SKEE_LANE.rampStartZ - SKEE_LANE.rampEndZ; // 0.35 m
  const u = Math.max(0, Math.min(1, (SKEE_LANE.rampStartZ - z) / len));
  // Smooth cubic ramp with zero slope at u=0 and tan(42 deg) ≈ 0.9004 at u=1
  const tanExit = Math.tan(SKEE_LANE.rampExitAngleRad);
  const H = SKEE_LANE.rampHeight;
  // y(u) = a*u^2 + b*u^3 where y(1)=H and y'(1)/len = tanExit => 2a + 3b = tanExit * len, a + b = H
  const targetSlopeU = tanExit * len;
  const b = targetSlopeU - 2 * H;
  const a = H - b;
  const y = a * u * u + b * u * u * u;
  const dydu = 2 * a * u + 3 * b * u * u;
  return { y, slope: dydu / len };
}

export interface SkeeThrow {
  /** Starting lateral position on lane (-0.25..+0.25 m) */
  startX: number;
  /** Release aim angle in radians (negative = aim left -X, positive = aim right +X) */
  aimAngle: number;
  /** Initial rolling speed in m/s (typical 3.0..7.2 m/s) */
  speed: number;
  /** Subtle lateral spin (-1..+1) */
  spin?: number;
}

export type SkeeBallPhase = 'lane' | 'ramp' | 'air' | 'board' | 'pocket' | 'short';

export interface SkeeEvent {
  kind: 'launch' | 'bank' | 'rim' | 'backboard' | 'score' | 'short';
  t: number;
  x: number;
  y: number;
  z: number;
  intensity: number;
  points?: number;
  pocketId?: string;
}

export interface SkeeSim {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  rollAngle: number;
  yawSpin: number;
  phase: SkeeBallPhase;
  /** True if the ball banked off a left/right brass side rail */
  banked: boolean;
  /** Number of rim rattles before dropping */
  rimHits: number;
  /** Highest apex Y reached during airborne flight */
  maxApexY: number;
  /** Pocket scored once captured (null while still in motion) */
  scoredPocketId: string | null;
  scoredPoints: number;
  /** Pocket drop animation progress */
  pocketDropT: number;
  pocketCenter: { x: number; y: number; z: number } | null;
  settled: boolean;
  events: SkeeEvent[];
}

export interface SkeeThrowResult {
  points: number;
  pocketId: string | null;
  banked: boolean;
  rimHits: number;
  maxApexY: number;
  reachedAirborne: boolean;
  duration: number;
  path: Array<{ t: number; x: number; y: number; z: number; phase: SkeeBallPhase }>;
  events: SkeeEvent[];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function sanitizeSkeeThrow(t: SkeeThrow): Required<SkeeThrow> {
  const maxX = SKEE_LANE.halfWidth - SKEE_LANE.ballRadius - 0.012;
  return {
    startX: clamp(t.startX, -maxX, maxX),
    aimAngle: clamp(t.aimAngle, -0.34, 0.34),
    speed: clamp(t.speed, 2.2, 7.6),
    spin: clamp(t.spin ?? 0, -1, 1),
  };
}

export function createSkeeSim(input: SkeeThrow): SkeeSim {
  const r = sanitizeSkeeThrow(input);
  return {
    t: 0,
    x: r.startX,
    y: SKEE_LANE.ballRadius,
    z: SKEE_LANE.deckStartZ,
    vx: Math.sin(r.aimAngle) * r.speed,
    vy: 0,
    vz: -Math.cos(r.aimAngle) * r.speed,
    spin: r.spin,
    rollAngle: 0,
    yawSpin: r.spin * 6,
    phase: 'lane',
    banked: false,
    rimHits: 0,
    maxApexY: SKEE_LANE.ballRadius,
    scoredPocketId: null,
    scoredPoints: 0,
    pocketDropT: 0,
    pocketCenter: null,
    settled: false,
    events: [],
  };
}

/** Determine which pocket owns board point (x, s): highest-value containing ring, or '10' apron. */
export function classifyBoardPocket(x: number, s: number): { id: string; points: number; cx: number; cs: number } {
  // Check corner 100s first, then 50 -> 40 -> 30 -> 20
  for (const p of SKEE_POCKETS) {
    const d = Math.hypot(x - p.x, s - p.s);
    if (d <= p.radius - 0.004) {
      return { id: p.id, points: p.points, cx: p.x, cs: p.aimS };
    }
  }
  return { id: '10', points: 10, cx: clamp(x, -0.22, 0.22), cs: 0.22 };
}

function capturePocket(
  sim: SkeeSim,
  pocketId: string,
  points: number,
  cx: number,
  cs: number,
  outEvents: SkeeEvent[],
): void {
  sim.phase = 'pocket';
  sim.scoredPocketId = pocketId;
  sim.scoredPoints = points;
  sim.pocketDropT = 0;
  sim.pocketCenter = boardLocalToWorld(cx, cs, 0);
  sim.vx *= 0.25;
  sim.vy = 0;
  sim.vz *= 0.25;
  const ev: SkeeEvent = {
    kind: 'score',
    t: sim.t,
    x: sim.pocketCenter.x,
    y: sim.pocketCenter.y,
    z: sim.pocketCenter.z,
    intensity: points >= 100 ? 1 : points >= 50 ? 0.9 : 0.68,
    points,
    pocketId,
  };
  sim.events.push(ev);
  outEvents.push(ev);
}

function stepSkeeFixed(sim: SkeeSim, dt: number, outEvents: SkeeEvent[]): void {
  sim.t += dt;
  const R = SKEE_LANE.ballRadius;
  const maxX = SKEE_LANE.halfWidth - R;

  if (sim.phase === 'pocket') {
    sim.pocketDropT += dt;
    if (sim.pocketCenter) {
      // Pull ball smoothly into pocket cup and drop down out of view
      const k = Math.min(1, 16 * dt);
      sim.x += (sim.pocketCenter.x - sim.x) * k;
      sim.z += (sim.pocketCenter.z - sim.z) * k;
      const dropDepth = Math.min(0.11, sim.pocketDropT * 0.48);
      sim.y = sim.pocketCenter.y + R * 0.45 - dropDepth;
    }
    if (sim.pocketDropT >= 0.42) {
      sim.settled = true;
    }
    return;
  }

  if (sim.phase === 'short') {
    sim.vz *= Math.exp(-2.2 * dt);
    sim.vx *= Math.exp(-2.5 * dt);
    sim.x += sim.vx * dt;
    sim.z += sim.vz * dt;
    if (Math.hypot(sim.vx, sim.vz) < 0.08 || sim.z > 0.2 || sim.t > 4.2) {
      sim.settled = true;
    }
    return;
  }

  // ---- 1. Rolling along cork lane ----
  if (sim.phase === 'lane') {
    // Gentle cork rolling resistance & subtle lateral spin curve
    const drag = 0.095;
    sim.vx += sim.spin * 0.14 * dt;
    sim.vx *= Math.exp(-drag * dt);
    sim.vz *= Math.exp(-drag * dt);
    sim.x += sim.vx * dt;
    sim.z += sim.vz * dt;
    sim.y = R;
    sim.rollAngle += (-sim.vz / R) * dt;

    // Brass side rail bank bounce
    if (Math.abs(sim.x) > maxX) {
      const side = Math.sign(sim.x);
      sim.x = side * maxX;
      const impact = Math.abs(sim.vx);
      sim.vx = -sim.vx * 0.76;
      sim.banked = true;
      const ev: SkeeEvent = {
        kind: 'bank',
        t: sim.t,
        x: sim.x,
        y: sim.y,
        z: sim.z,
        intensity: clamp(impact / 2.2, 0.2, 0.95),
      };
      sim.events.push(ev);
      outEvents.push(ev);
    }

    if (sim.z <= SKEE_LANE.rampStartZ) {
      sim.phase = 'ramp';
    } else if (-sim.vz < 0.18) {
      sim.phase = 'short';
      const ev: SkeeEvent = { kind: 'short', t: sim.t, x: sim.x, y: sim.y, z: sim.z, intensity: 0.35 };
      sim.events.push(ev);
      outEvents.push(ev);
    }
    return;
  }

  // ---- 2. Climbing curved maple launch ramp ----
  if (sim.phase === 'ramp') {
    const prof = rampProfile(sim.z);
    // Tangent forward speed along curved ramp
    const pitch = Math.atan(prof.slope);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    // True tangent speed along curved ramp preserves mechanical energy as slope steepens
    const vTang = Math.hypot(sim.vz, sim.vy);
    const nextVTang = vTang - (SKEE_LANE.gravity * sinP + 0.12) * dt;

    if (nextVTang <= 0.15) {
      // Ball didn't have enough speed to clear the ramp -> rolls back down
      sim.phase = 'short';
      sim.vz = 0.85;
      sim.vy = 0;
      const ev: SkeeEvent = { kind: 'short', t: sim.t, x: sim.x, y: sim.y, z: sim.z, intensity: 0.4 };
      sim.events.push(ev);
      outEvents.push(ev);
      return;
    }

    sim.vz = -nextVTang * cosP;
    sim.vy = nextVTang * sinP;
    sim.x += sim.vx * dt;
    sim.z += sim.vz * dt;
    const nextProf = rampProfile(sim.z);
    sim.y = nextProf.y + R;
    sim.rollAngle += (nextVTang / R) * dt;

    // Side rail bank still active on the ramp
    if (Math.abs(sim.x) > maxX) {
      const side = Math.sign(sim.x);
      sim.x = side * maxX;
      sim.vx = -sim.vx * 0.76;
      sim.banked = true;
      const ev: SkeeEvent = {
        kind: 'bank',
        t: sim.t,
        x: sim.x,
        y: sim.y,
        z: sim.z,
        intensity: clamp(Math.abs(sim.vx) / 2, 0.25, 0.9),
      };
      sim.events.push(ev);
      outEvents.push(ev);
    }

    // Launch off ramp lip into true 3D parabolic flight!
    if (sim.z <= SKEE_LANE.rampEndZ) {
      const exitAngle = SKEE_LANE.rampExitAngleRad;
      const launchSpeed = Math.max(1.2, nextVTang);
      sim.vz = -launchSpeed * Math.cos(exitAngle);
      sim.vy = launchSpeed * Math.sin(exitAngle);
      sim.y = SKEE_LANE.rampHeight + R;
      sim.phase = 'air';
      const ev: SkeeEvent = {
        kind: 'launch',
        t: sim.t,
        x: sim.x,
        y: sim.y,
        z: sim.z,
        intensity: clamp(launchSpeed / 5.5, 0.3, 1),
      };
      sim.events.push(ev);
      outEvents.push(ev);
    }
    return;
  }

  // ---- 3. Parabolic airborne flight & angled target board / brass rim interaction ----
  sim.vy -= SKEE_LANE.gravity * dt;
  sim.x += sim.vx * dt;
  sim.y += sim.vy * dt;
  sim.z += sim.vz * dt;
  sim.rollAngle += (Math.hypot(sim.vz, sim.vy) / R) * dt * 0.65;
  if (sim.y > sim.maxApexY) sim.maxApexY = sim.y;

  // Upper side cage / wood walls
  if (Math.abs(sim.x) > maxX) {
    const side = Math.sign(sim.x);
    sim.x = side * maxX;
    const impact = Math.abs(sim.vx);
    sim.vx = -sim.vx * 0.65;
    sim.banked = true;
    const ev: SkeeEvent = {
      kind: 'bank',
      t: sim.t,
      x: sim.x,
      y: sim.y,
      z: sim.z,
      intensity: clamp(impact / 2.2, 0.2, 0.85),
    };
    sim.events.push(ev);
    outEvents.push(ev);
  }

  // Upper cushioned leather backboard behind the top of the rings
  const local = worldToBoardLocal(sim.x, sim.y, sim.z);
  const maxS = SKEE_LANE.boardLength - R;
  if (local.s > maxS && local.h < 0.42) {
    // Rebound off top cushioned backboard down onto the target board
    const backPos = boardLocalToWorld(sim.x, maxS, Math.max(R, local.h));
    sim.y = backPos.y;
    sim.z = backPos.z;
    // Reflect velocity along board tangent T = (0, BOARD_SIN, -BOARD_COS)
    const vTang = sim.vy * BOARD_SIN - sim.vz * BOARD_COS;
    if (vTang > 0) {
      const impulse = 1.42 * vTang;
      sim.vy -= impulse * BOARD_SIN;
      sim.vz += impulse * BOARD_COS;
      sim.vx *= 0.78;
      const ev: SkeeEvent = {
        kind: 'backboard',
        t: sim.t,
        x: sim.x,
        y: sim.y,
        z: sim.z,
        intensity: clamp(vTang / 4.2, 0.25, 0.95),
      };
      sim.events.push(ev);
      outEvents.push(ev);
    }
  }

  // Check brass ring rim lips and board plane landing when over the target deck
  if (local.s >= -0.04 && local.s <= SKEE_LANE.boardLength + 0.05) {
    const vNormal = sim.vy * BOARD_COS + sim.vz * BOARD_SIN;

    // Rim lip bounce check when ball approaches within rim height of any ring edge
    if (local.h <= R + SKEE_LANE.rimHeight && local.h >= R * 0.25 && vNormal < 0.2) {
      for (const p of SKEE_POCKETS) {
        const dx = local.x - p.x;
        const ds = local.s - p.s;
        const d = Math.hypot(dx, ds);
        const rimDelta = Math.abs(d - p.radius);
        // Only rim-deflect if hitting the raised ring lip itself (not cleanly centered inside the hole)
        if (rimDelta < 0.016 && d > 1e-4) {
          const rnx = dx / d;
          const rns = ds / d;
          // Radial kick in board plane + upward hop off brass lip
          const kick = clamp(Math.abs(vNormal) * 0.42, 0.22, 1.35);
          sim.vx += rnx * kick * 0.75;
          // Push along T = (0, sin, -cos) and N = (0, cos, sin)
          sim.vy += rns * kick * BOARD_SIN + kick * 0.55 * BOARD_COS;
          sim.vz += -rns * kick * BOARD_COS + kick * 0.55 * BOARD_SIN;
          // Push out of rim overlap slightly
          const push = 0.017 - rimDelta;
          const nudged = boardLocalToWorld(local.x + rnx * push, local.s + rns * push, local.h + 0.008);
          sim.x = nudged.x;
          sim.y = nudged.y;
          sim.z = nudged.z;
          sim.rimHits += 1;
          sim.phase = 'board';
          const ev: SkeeEvent = {
            kind: 'rim',
            t: sim.t,
            x: sim.x,
            y: sim.y,
            z: sim.z,
            intensity: clamp(Math.abs(vNormal) / 3.8, 0.25, 0.95),
            pocketId: p.id,
          };
          sim.events.push(ev);
          outEvents.push(ev);
          break;
        }
      }
    }

    // Contact with tilted target board surface
    const localAfter = worldToBoardLocal(sim.x, sim.y, sim.z);
    if (localAfter.h <= R) {
      sim.phase = 'board';
      const vN = sim.vy * BOARD_COS + sim.vz * BOARD_SIN;
      const vT = sim.vy * BOARD_SIN - sim.vz * BOARD_COS;
      const pocket = classifyBoardPocket(localAfter.x, localAfter.s);

      // Capture directly inside any recessed pocket cup (20..100) when ball drops into the opening
      const insideRing = pocket.id !== '10';
      if (insideRing && Math.abs(vN) < 4.8 && Math.hypot(sim.vx, vT) < 5.2) {
        capturePocket(sim, pocket.id, pocket.points, pocket.cx, pocket.cs, outEvents);
        return;
      }

      // Snap to board surface and bounce/roll
      const snapped = boardLocalToWorld(localAfter.x, clamp(localAfter.s, 0.02, maxS), R);
      sim.x = snapped.x;
      sim.y = snapped.y;
      sim.z = snapped.z;

      if (vN < -0.55) {
        // Wooden board bounce (energy loss on cork/wood target face)
        const e = 0.34;
        const nextVN = -vN * e;
        const nextVT = vT * 0.72;
        sim.vx *= 0.78;
        sim.vy = nextVN * BOARD_COS + nextVT * BOARD_SIN;
        sim.vz = nextVN * BOARD_SIN - nextVT * BOARD_COS;
        const ev: SkeeEvent = {
          kind: 'rim',
          t: sim.t,
          x: sim.x,
          y: sim.y,
          z: sim.z,
          intensity: clamp(Math.abs(vN) / 4.2, 0.18, 0.75),
        };
        sim.events.push(ev);
        outEvents.push(ev);
      } else {
        // Rolling on board -> check pocket drop or slide down to 10-point apron trough
        if (insideRing) {
          capturePocket(sim, pocket.id, pocket.points, pocket.cx, pocket.cs, outEvents);
          return;
        }
        // In 10-point apron: rolls down slope into the 10-point catch trough
        const nextVT = vT * 0.96 - SKEE_LANE.gravity * BOARD_SIN * dt;
        sim.vx *= Math.exp(-1.2 * dt);
        sim.vy = nextVT * BOARD_SIN;
        sim.vz = -nextVT * BOARD_COS;
        if (localAfter.s <= 0.28 || (Math.hypot(sim.vx, nextVT) < 0.25 && sim.t > 1.2)) {
          capturePocket(sim, '10', 10, clamp(localAfter.x, -0.22, 0.22), 0.18, outEvents);
          return;
        }
      }
    }
  } else if (sim.y < -0.05) {
    // Fell into gap between ramp lip and target board (very weak launch -> counts as 10 apron or short)
    if (sim.z < SKEE_LANE.boardStartZ + 0.05) {
      capturePocket(sim, '10', 10, clamp(sim.x, -0.2, 0.2), 0.14, outEvents);
    } else {
      sim.phase = 'short';
      const ev: SkeeEvent = { kind: 'short', t: sim.t, x: sim.x, y: 0, z: sim.z, intensity: 0.4 };
      sim.events.push(ev);
      outEvents.push(ev);
    }
  }

  // Safety timeout fallback
  if (sim.t > 5.0 && !sim.settled) {
    const loc = worldToBoardLocal(sim.x, sim.y, sim.z);
    if (loc.s > -0.1) {
      const p = classifyBoardPocket(loc.x, clamp(loc.s, 0.15, SKEE_LANE.boardLength));
      capturePocket(sim, p.id, p.points, p.cx, p.cs, outEvents);
    } else {
      sim.phase = 'short';
      sim.settled = true;
    }
  }
}

/** Step a live 3D Skee-Ball simulation using deterministic 240 Hz substeps. */
export function stepSkeeSim(sim: SkeeSim, dt: number): SkeeEvent[] {
  if (sim.settled) return [];
  const out: SkeeEvent[] = [];
  const sub = 1 / 240;
  let rem = Math.min(dt, 0.08);
  while (rem > 1e-6 && !sim.settled) {
    const h = Math.min(sub, rem);
    stepSkeeFixed(sim, h, out);
    rem -= h;
  }
  return out;
}

/** Synchronously simulate a full Skee-Ball throw until pocket capture or settle. */
export function simulateSkeeThrow(input: SkeeThrow): SkeeThrowResult {
  const sim = createSkeeSim(input);
  const path: SkeeThrowResult['path'] = [];
  let reachedAirborne = false;
  let accum = 0;

  while (!sim.settled && sim.t < 5.5) {
    stepSkeeSim(sim, 1 / 60);
    if (sim.phase === 'air') reachedAirborne = true;
    accum += 1 / 60;
    if (accum >= 1 / 30 || sim.settled) {
      accum = 0;
      path.push({ t: sim.t, x: sim.x, y: sim.y, z: sim.z, phase: sim.phase });
    }
  }

  return {
    points: sim.scoredPoints,
    pocketId: sim.scoredPocketId,
    banked: sim.banked,
    rimHits: sim.rimHits,
    maxApexY: sim.maxApexY,
    reachedAirborne,
    duration: sim.t,
    path,
    events: sim.events,
  };
}

/** Solve exact release parameters to land cleanly inside a target pocket (for AI & tests). */
export function solveSkeeThrowForPocket(
  pocketId: '100L' | '100R' | '50' | '40' | '30' | '20',
  startX?: number,
  bankShot = false,
): SkeeThrow {
  const target = SKEE_POCKETS.find((p) => p.id === pocketId) ?? SKEE_POCKETS[2];
  // Desired landing position in world space (uses crescent open center aimS for 20/30/40)
  const dest = boardLocalToWorld(target.x, target.aimS, SKEE_LANE.ballRadius);
  const launchX = startX ?? (bankShot ? (target.x >= 0 ? -0.18 : 0.18) : clamp(target.x * 0.85, -0.22, 0.22));

  // Horizontal distance from ramp lip to target
  const deltaD = SKEE_LANE.rampEndZ - dest.z; // positive forward distance
  const deltaY = dest.y - (SKEE_LANE.rampHeight + SKEE_LANE.ballRadius);
  const theta = SKEE_LANE.rampExitAngleRad;
  const tanT = Math.tan(theta);
  const cosT = Math.cos(theta);
  const denom = Math.max(0.08, deltaD * tanT - deltaY);
  const vLaunch = Math.sqrt((SKEE_LANE.gravity * deltaD * deltaD) / (2 * cosT * cosT * denom));

  // Exact airborne time from ramp lip to target landing
  const tAir = deltaD / (vLaunch * cosT);

  // Invert exact ramp energy loss (0.5*v^2 + g*H = const) + cork lane drag to find initial forward speed vz0
  const vBeforeRamp = Math.sqrt(vLaunch * vLaunch + 2 * SKEE_LANE.gravity * SKEE_LANE.rampHeight + 0.08);
  const laneLen = Math.abs(SKEE_LANE.rampStartZ - SKEE_LANE.deckStartZ);
  const rampLen = Math.abs(SKEE_LANE.rampEndZ - SKEE_LANE.rampStartZ);
  const estLaneTime = laneLen / Math.max(2.5, vBeforeRamp * 1.04);
  const estRampTime = rampLen / Math.max(2.2, 0.5 * (vBeforeRamp + vLaunch * cosT));
  const vz0 = vBeforeRamp * Math.exp(0.095 * estLaneTime);

  // Exact lateral velocity vx0 accounting for lane drag + constant vx across ramp & airborne flight:
  // Total dx = vx0 * ((1 - exp(-d*tLane))/d + exp(-d*tLane) * (tRamp + tAir))
  const dragDecay = Math.exp(-0.095 * estLaneTime);
  const effTimeX = (1 - dragDecay) / 0.095 + dragDecay * (estRampTime + tAir);

  let vx0: number;
  if (bankShot) {
    const wallSide = target.x >= 0 ? 1 : -1;
    const wallX = wallSide * (SKEE_LANE.halfWidth - SKEE_LANE.ballRadius);
    const mirroredX = wallX + (wallX - dest.x) / 0.76;
    vx0 = (mirroredX - launchX) / effTimeX;
  } else {
    vx0 = (dest.x - launchX) / effTimeX;
  }

  const aimAngle = Math.atan2(vx0, vz0);
  const speed = Math.hypot(vx0, vz0);
  return sanitizeSkeeThrow({ startX: launchX, aimAngle, speed, spin: 0 });
}

/** Fast preview points along lane + ramp + early parabolic arc (for 3D aim guide). */
export function computeSkeePreviewPath(
  input: SkeeThrow,
  samples = 34,
): Array<{ x: number; y: number; z: number }> {
  const sim = createSkeeSim(input);
  const pts: Array<{ x: number; y: number; z: number }> = [{ x: sim.x, y: sim.y, z: sim.z }];
  let accum = 0;
  for (let i = 0; i < 180 && !sim.settled && sim.phase !== 'pocket'; i++) {
    stepSkeeSim(sim, 1 / 90);
    accum++;
    if (accum >= 2) {
      accum = 0;
      pts.push({ x: sim.x, y: sim.y, z: sim.z });
      if (pts.length >= samples) break;
    }
  }
  return pts;
}

// ---- Match & Mode State ----

export type SkeeMode = 'classic' | 'blitz' | 'highroller';

export interface SkeeMatchState {
  mode: SkeeMode;
  ballsPerPlayer: number;
  ballsThrown: [number, number];
  scores: [number, number];
  history: [number[], number[]];
  turn: 0 | 1;
  isTwoPlayer: boolean;
  isOver: boolean;
  winner: 0 | 1 | 'tie' | null;
}

export function createSkeeMatch(mode: SkeeMode, isTwoPlayer: boolean): SkeeMatchState {
  const ballsPerPlayer = mode === 'highroller' ? 5 : mode === 'blitz' ? 999 : 9;
  return {
    mode,
    ballsPerPlayer,
    ballsThrown: [0, 0],
    scores: [0, 0],
    history: [[], []],
    turn: 0,
    isTwoPlayer,
    isOver: false,
    winner: null,
  };
}

/** Score a thrown ball into the match state (applies High-Roller double 100s!). */
export function applySkeeScore(state: SkeeMatchState, rawPoints: number): { awarded: number; switchedTurn: boolean } {
  if (state.isOver) return { awarded: 0, switchedTurn: false };
  const awarded = state.mode === 'highroller' && rawPoints === 100 ? 200 : rawPoints;
  const side = state.turn;
  state.scores[side] += awarded;
  state.ballsThrown[side] += 1;
  state.history[side].push(awarded);

  let switchedTurn = false;
  if (state.mode !== 'blitz') {
    const done0 = state.ballsThrown[0] >= state.ballsPerPlayer;
    const done1 = !state.isTwoPlayer || state.ballsThrown[1] >= state.ballsPerPlayer;
    if (done0 && done1) {
      state.isOver = true;
      if (!state.isTwoPlayer) {
        state.winner = 0;
      } else if (state.scores[0] > state.scores[1]) {
        state.winner = 0;
      } else if (state.scores[1] > state.scores[0]) {
        state.winner = 1;
      } else {
        state.winner = 'tie';
      }
    } else if (state.isTwoPlayer) {
      // Alternate every 3 balls in classic 9-ball (3-ball frames!) or every ball in 5-ball High-Roller
      const blockSize = state.mode === 'highroller' ? 1 : 3;
      const finishedBlock = state.ballsThrown[side] % blockSize === 0 || state.ballsThrown[side] >= state.ballsPerPlayer;
      const other: 0 | 1 = side === 0 ? 1 : 0;
      if (finishedBlock && state.ballsThrown[other] < state.ballsPerPlayer) {
        state.turn = other;
        switchedTurn = true;
      }
    }
  }

  return { awarded, switchedTurn };
}

// ---- Human-Like Blue Lantern Regular AI Skee-Ball Player ----

function gaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function chooseAiSkeeThrow(
  opts: { skill: number; errorSpread: number; nerve: number },
  mode: SkeeMode,
  rng: () => number = Math.random,
): SkeeThrow {
  const roll = rng();
  let target: '100L' | '100R' | '50' | '40' | '30' | '20';
  let bankShot = false;

  const cornerChance =
    mode === 'highroller'
      ? 0.32 + 0.52 * opts.nerve
      : 0.08 + 0.34 * opts.nerve * opts.skill;

  if (roll < cornerChance) {
    target = rng() < 0.5 ? '100L' : '100R';
    // Carmen-style high-nerve players occasionally go for a slick side-rail bank shot!
    bankShot = opts.nerve > 0.72 && rng() < 0.35;
  } else if (roll < cornerChance + 0.22 + 0.55 * opts.skill) {
    target = '50';
  } else if (roll < cornerChance + 0.6 + 0.3 * opts.skill) {
    target = '40';
  } else {
    target = '30';
  }

  const ideal = solveSkeeThrowForPocket(target, undefined, bankShot);
  const spread = opts.errorSpread;
  return sanitizeSkeeThrow({
    startX: ideal.startX + gaussian(rng) * 0.025 * spread,
    aimAngle: ideal.aimAngle + gaussian(rng) * 0.026 * spread,
    speed: ideal.speed + gaussian(rng) * 0.36 * spread,
    spin: gaussian(rng) * 0.14 * spread,
  });
}
