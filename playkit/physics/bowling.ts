// Pure deterministic 3D Bowling lane, skid-hook-roll, 10-pin rigid scatter & official 10-frame scoring engine.
// Zero DOM or Three.js imports so it runs identically in browsers and Node unit tests.

export const BOWLING_LANE = {
  /** Regulation lane width in meters (41.5 inches) */
  width: 1.06,
  halfWidth: 0.53,
  /** Foul line Z coordinate (ball starts near z = +0.25 -> crosses z = 0) */
  foulLineZ: 0,
  /** Oil pattern covers first ~65% of the lane (0 to -12.0 m) */
  oilEndZ: -12.0,
  /** Smooth oil-to-dry transition length */
  oilTransitionLen: 1.4,
  /** Head pin (#1) Z coordinate (60 ft = 18.288 m) */
  headPinZ: -18.29,
  /** Center-to-center equilateral triangular pin spacing (12 inches = 0.3048 m) */
  pinSpacing: 0.3048,
  /** Back cushion / pit drop-off Z coordinate */
  pinDeckEndZ: -19.38,
  /** Lateral threshold beyond which ball drops into gutter */
  gutterEdgeX: 0.525,
  /** Center X of left/right gutter trough */
  gutterCenterX: 0.615,
  /** Kickback side walls next to the pin deck */
  kickbackStartZ: -17.55,
  kickbackHalfWidth: 0.565,
  /** Regulation ball radius (8.5 inches diameter) */
  ballRadius: 0.108,
  /** Regulation pin belly radius (4.76 inches diameter) */
  pinRadius: 0.06,
  /** Regulation pin height (15 inches) */
  pinHeight: 0.381,
  /** Ball & pin masses (kg) */
  ballMass: 7.0,
  pinMass: 1.6,
} as const;

export interface BowlingRelease {
  /** Starting lateral position on approach (-0.45..+0.45 m) */
  startX: number;
  /** Aim angle in radians (0 = straight down -Z, negative = aim left -X, positive = aim right +X) */
  aimAngle: number;
  /** Ball release speed in m/s (typical 5.5..10.5 m/s) */
  speed: number;
  /** Hook spin in [-1..+1]: negative hooks left (-X, right-hander pocket hook), positive hooks right (+X) */
  hook: number;
}

export interface BowlingPin {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Tilt angle from vertical upright (0 = standing, PI/2 = flat on deck) */
  tiltAngle: number;
  /** Direction of tilt in XZ plane (radians: sin(dir) = +X, cos(dir) = +Z) */
  tiltDir: number;
  /** Tipping angular velocity (rad/s) */
  angularVel: number;
  /** Axial spin for visual realism */
  spinYaw: number;
  /** True once knocked down past recovery */
  fallen: boolean;
  /** False if already cleared prior to this roll */
  active: boolean;
  /** True once dropped off the pin deck into the pit */
  inPit: boolean;
}

export interface BowlingBallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Remaining hook spin parameter (-1..+1, decays as ball transitions from skid -> hook -> roll) */
  hook: number;
  /** Original signed rev strength */
  initialHook: number;
  /** Visual forward roll angle (radians) */
  rollAngle: number;
  /** Visual lateral spin roll angle (radians) */
  sideAngle: number;
  /** True once captured by left or right gutter */
  inGutter: boolean;
  gutterSide: -1 | 0 | 1;
  /** True once passed into the rear pit */
  inPit: boolean;
  /** Current lane phase for HUD/telemetry */
  phase: 'skid' | 'hook' | 'roll' | 'gutter' | 'pit';
}

export interface BowlingEvent {
  kind: 'pinHit' | 'pinScatter' | 'gutter' | 'kickback';
  t: number;
  x: number;
  z: number;
  intensity: number;
  pinId?: number;
}

export interface BowlingSim {
  t: number;
  ball: BowlingBallState;
  pins: BowlingPin[];
  settled: boolean;
  settleTimer: number;
  firstPinHitTime: number | null;
  pinHitCount: number;
  events: BowlingEvent[];
  /** Number of active pins at start of roll */
  initialStanding: number;
}

export interface BowlingRollResult {
  finalPins: BowlingPin[];
  knockedIds: number[];
  standingIds: number[];
  knockedCount: number;
  gutter: boolean;
  pinHitCount: number;
  firstPinHitTime: number | null;
  duration: number;
  ballPath: Array<{ t: number; x: number; z: number; phase: BowlingBallState['phase'] }>;
  events: BowlingEvent[];
}

export interface FrameScore {
  frameNumber: number; // 1..10
  rolls: number[];
  symbols: string[];
  cumulative: number | null;
  isComplete: boolean;
  isStrike: boolean;
  isSpare: boolean;
}

export interface BowlingScoreboard {
  frames: FrameScore[];
  totalScore: number;
  currentFrame: number; // 0..9, or 10 when game over
  rollInFrame: number; // 0..2
  isGameOver: boolean;
  /** Number of pins standing before the upcoming roll (10 on fresh rack) */
  pinsRemaining: number;
  /** True when the rack must be reset to all 10 pins for the next roll */
  needsFullReset: boolean;
}

const ROW_DZ = (BOWLING_LANE.pinSpacing * Math.sqrt(3)) / 2;

/** Regulation 10-pin coordinates (Pin 1 = head pin, Pins 7..10 = back row). */
export const PIN_POSITIONS: ReadonlyArray<{ id: number; x: number; z: number }> = [
  { id: 1, x: 0, z: BOWLING_LANE.headPinZ },
  { id: 2, x: -0.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - ROW_DZ },
  { id: 3, x: 0.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - ROW_DZ },
  { id: 4, x: -1.0 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 2 * ROW_DZ },
  { id: 5, x: 0, z: BOWLING_LANE.headPinZ - 2 * ROW_DZ },
  { id: 6, x: 1.0 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 2 * ROW_DZ },
  { id: 7, x: -1.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 3 * ROW_DZ },
  { id: 8, x: -0.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 3 * ROW_DZ },
  { id: 9, x: 0.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 3 * ROW_DZ },
  { id: 10, x: 1.5 * BOWLING_LANE.pinSpacing, z: BOWLING_LANE.headPinZ - 3 * ROW_DZ },
];

export function createPinRack(standingIds?: readonly number[]): BowlingPin[] {
  const allow = standingIds ? new Set(standingIds) : null;
  return PIN_POSITIONS.map((p) => {
    const active = allow ? allow.has(p.id) : true;
    return {
      id: p.id,
      x: p.x,
      y: 0,
      z: p.z,
      vx: 0,
      vy: 0,
      vz: 0,
      tiltAngle: 0,
      tiltDir: 0,
      angularVel: 0,
      spinYaw: 0,
      fallen: !active,
      active,
      inPit: false,
    };
  });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Lane surface lateral friction factor: ~0.05 in oil zone (0..-12 m), rising to 1.0 on dry backend. */
export function laneGripAtZ(z: number): number {
  const dryProgress = smoothstep(
    BOWLING_LANE.oilEndZ + 0.35,
    BOWLING_LANE.oilEndZ - BOWLING_LANE.oilTransitionLen,
    z,
  );
  return 0.05 + 0.95 * dryProgress;
}

export function sanitizeRelease(rel: BowlingRelease): BowlingRelease {
  return {
    startX: clamp(rel.startX, -0.46, 0.46),
    aimAngle: clamp(rel.aimAngle, -0.14, 0.14),
    speed: clamp(rel.speed, 4.4, 11.2),
    hook: clamp(rel.hook, -1, 1),
  };
}

export function createBowlingSim(
  release: BowlingRelease,
  standingIds?: readonly number[],
): BowlingSim {
  const r = sanitizeRelease(release);
  const pins = createPinRack(standingIds);
  const initialStanding = pins.filter((p) => p.active).length;

  const ball: BowlingBallState = {
    x: r.startX,
    y: BOWLING_LANE.ballRadius,
    z: BOWLING_LANE.foulLineZ,
    vx: Math.sin(r.aimAngle) * r.speed,
    vy: 0,
    vz: -Math.cos(r.aimAngle) * r.speed,
    hook: r.hook,
    initialHook: r.hook,
    rollAngle: 0,
    sideAngle: 0,
    inGutter: false,
    gutterSide: 0,
    inPit: false,
    phase: 'skid',
  };

  return {
    t: 0,
    ball,
    pins,
    settled: false,
    settleTimer: 0,
    firstPinHitTime: null,
    pinHitCount: 0,
    events: [],
    initialStanding,
  };
}

function getPinCollisionPoint(pin: BowlingPin): { x: number; z: number; effRadius: number } {
  // As a pin tips over, its belly/neck sweeps forward in its tilt direction, knocking neighboring pins.
  const reach = Math.sin(pin.tiltAngle) * 0.165;
  return {
    x: pin.x + Math.sin(pin.tiltDir) * reach,
    z: pin.z + Math.cos(pin.tiltDir) * reach,
    effRadius: BOWLING_LANE.pinRadius * (1 + 0.28 * Math.sin(pin.tiltAngle)),
  };
}

function stepFixed(sim: BowlingSim, dt: number, outEvents: BowlingEvent[]): void {
  const b = sim.ball;
  sim.t += dt;

  // ---- 1. Ball lane / gutter / pit motion ----
  if (b.inPit) {
    b.vx *= Math.exp(-5.5 * dt);
    b.vz *= Math.exp(-5.5 * dt);
    b.vy -= 9.81 * dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    b.y = Math.max(-0.28, b.y + b.vy * dt);
    if (b.y <= -0.28) b.vy = 0;
  } else if (b.inGutter) {
    b.phase = 'gutter';
    const targetX = b.gutterSide * BOWLING_LANE.gutterCenterX;
    b.x += (targetX - b.x) * Math.min(1, 18 * dt);
    b.vx = 0;
    b.vz *= Math.exp(-0.22 * dt);
    b.z += b.vz * dt;
    b.y += (BOWLING_LANE.ballRadius - 0.055 - b.y) * Math.min(1, 14 * dt);
    b.rollAngle += (-b.vz / BOWLING_LANE.ballRadius) * dt;
    if (b.z < BOWLING_LANE.pinDeckEndZ) {
      b.inPit = true;
      b.phase = 'pit';
    }
  } else {
    const grip = laneGripAtZ(b.z);
    // Oil zone forward drag is tiny; dry backend slows forward speed gently as spin bites
    const forwardDrag = 0.015 + 0.045 * grip;
    b.vz *= Math.exp(-forwardDrag * dt);

    // Skid -> Hook -> Roll physics:
    // Hook spin generates very small lateral drift on oil, then bites strongly past oilEndZ (-12 m)
    // and smoothly decays as rev energy transfers into lateral velocity and forward roll.
    const speedMag = Math.hypot(b.vx, b.vz);
    const speedFactor = clamp(8.2 / Math.max(4.5, speedMag), 0.72, 1.35);
    const lateralAccel = b.hook * grip * 1.18 * speedFactor;
    b.vx += lateralAccel * dt;

    // Lateral friction damps excess cross-lane velocity gently once dry
    b.vx *= Math.exp(-0.12 * grip * dt);

    // Rev energy burns off on the dry backend (hook -> roll transition)
    const hookDecay = (0.04 + 0.58 * grip) * dt;
    b.hook *= Math.exp(-hookDecay);

    // Determine physical phase
    if (b.z > BOWLING_LANE.oilEndZ) {
      b.phase = 'skid';
    } else if (Math.abs(b.hook) > 0.18 && Math.abs(b.initialHook) > 0.08) {
      b.phase = 'hook';
    } else {
      b.phase = 'roll';
    }

    b.x += b.vx * dt;
    b.z += b.vz * dt;
    b.y = BOWLING_LANE.ballRadius;

    // Update visual ball rotation angles
    b.rollAngle += (-b.vz / BOWLING_LANE.ballRadius) * dt;
    b.sideAngle += (b.hook * 11.5 + b.vx / BOWLING_LANE.ballRadius) * dt;

    // Gutter capture check (only before pin deck back pit)
    if (Math.abs(b.x) > BOWLING_LANE.gutterEdgeX && b.z > BOWLING_LANE.pinDeckEndZ) {
      b.inGutter = true;
      b.gutterSide = b.x < 0 ? -1 : 1;
      b.phase = 'gutter';
      b.hook = 0;
      const ev: BowlingEvent = {
        kind: 'gutter',
        t: sim.t,
        x: b.x,
        z: b.z,
        intensity: clamp(Math.abs(b.vz) / 9, 0.3, 1),
      };
      sim.events.push(ev);
      outEvents.push(ev);
    } else if (b.z < BOWLING_LANE.pinDeckEndZ) {
      b.inPit = true;
      b.phase = 'pit';
    }
  }

  // ---- 2. Ball-to-Pin collisions ----
  if (!b.inGutter && !b.inPit && b.z < BOWLING_LANE.headPinZ + 0.5) {
    const sumR = BOWLING_LANE.ballRadius + BOWLING_LANE.pinRadius;
    for (const pin of sim.pins) {
      if (!pin.active || pin.inPit) continue;
      // Don't collide with pins that have already flown high above ball or far below
      if (pin.y > 0.28) continue;

      const dx = pin.x - b.x;
      const dz = pin.z - b.z;
      const distSq = dx * dx + dz * dz;
      const hitR = sumR + (pin.fallen ? 0.015 : 0.008);
      if (distSq >= hitR * hitR || distSq < 1e-8) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;

      // Relative velocity along normal
      const rvx = pin.vx - b.vx;
      const rvz = pin.vz - b.vz;
      const relN = rvx * nx + rvz * nz;

      if (relN < 0) {
        const restitution = 0.72;
        const mBall = BOWLING_LANE.ballMass;
        const mPin = BOWLING_LANE.pinMass;
        const invBall = 1 / mBall;
        const invPin = 1 / mPin;
        const j = (-(1 + restitution) * relN) / (invBall + invPin);

        // Apply crisp impulse to pin + modest spin throw from ball hook
        const tx = -nz;
        const tz = nx;
        const spinThrow = b.initialHook * 0.42;

        pin.vx += (j * invPin) * nx + tx * spinThrow;
        pin.vz += (j * invPin) * nz + tz * spinThrow;
        pin.vy += Math.min(2.2, Math.abs(relN) * 0.14);

        // Heavy ball keeps strong carry through the pins (slight realistic deflection)
        const carryFactor = 0.46;
        b.vx -= (j * invBall * carryFactor) * nx;
        b.vz -= (j * invBall * carryFactor) * nz;

        // Tip impulse along impact normal
        const impactSpeed = Math.abs(relN);
        const dir = Math.atan2(nx, nz);
        if (pin.tiltAngle < 0.15) {
          pin.tiltDir = dir;
        } else {
          // Blend tilt direction slightly toward new impact
          const cx = Math.sin(pin.tiltDir) * 0.65 + nx * 0.35;
          const cz = Math.cos(pin.tiltDir) * 0.65 + nz * 0.35;
          pin.tiltDir = Math.atan2(cx, cz);
        }
        pin.angularVel = Math.max(pin.angularVel, 7.5 + impactSpeed * 1.45);
        pin.spinYaw += (nx * b.vz - nz * b.vx) * 0.9;
        if (impactSpeed > 1.2) pin.fallen = true;

        if (sim.firstPinHitTime === null) sim.firstPinHitTime = sim.t;
        sim.pinHitCount += 1;

        const ev: BowlingEvent = {
          kind: 'pinHit',
          t: sim.t,
          x: pin.x,
          z: pin.z,
          intensity: clamp(impactSpeed / 8.5, 0.25, 1),
          pinId: pin.id,
        };
        sim.events.push(ev);
        outEvents.push(ev);
      }

      // Position separation so ball never clips through pin
      const overlap = hitR - dist;
      pin.x += nx * overlap * 0.88;
      pin.z += nz * overlap * 0.88;
      b.x -= nx * overlap * 0.12;
      b.z -= nz * overlap * 0.12;
    }
  }

  // ---- 3. Pin-to-Pin scatter collisions (including sweeping falling pin shafts!) ----
  for (let i = 0; i < sim.pins.length; i++) {
    const a = sim.pins[i];
    if (!a.active || a.inPit) continue;
    const pa = getPinCollisionPoint(a);

    for (let k = i + 1; k < sim.pins.length; k++) {
      const c = sim.pins[k];
      if (!c.active || c.inPit) continue;
      const pc = getPinCollisionPoint(c);

      // Check both center-to-center and falling-shaft-to-center distances
      let dx = c.x - a.x;
      let dz = c.z - a.z;
      let distSq = dx * dx + dz * dz;
      let minDist = BOWLING_LANE.pinRadius * 2.02;

      const sdx = pc.x - pa.x;
      const sdz = pc.z - pa.z;
      const sDistSq = sdx * sdx + sdz * sdz;
      const sMinDist = pa.effRadius + pc.effRadius;

      const useSweep = sDistSq < distSq && sDistSq < sMinDist * sMinDist;
      if (useSweep) {
        dx = sdx;
        dz = sdz;
        distSq = sDistSq;
        minDist = sMinDist;
      }

      if (distSq >= minDist * minDist || distSq < 1e-8) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;

      // Include tangential tip speed of falling pin in collision velocity!
      const tipSpeedA = a.angularVel * Math.cos(a.tiltAngle * 0.5) * 0.22;
      const tipSpeedC = c.angularVel * Math.cos(c.tiltAngle * 0.5) * 0.22;
      const avx = a.vx + Math.sin(a.tiltDir) * tipSpeedA;
      const avz = a.vz + Math.cos(a.tiltDir) * tipSpeedA;
      const cvx = c.vx + Math.sin(c.tiltDir) * tipSpeedC;
      const cvz = c.vz + Math.cos(c.tiltDir) * tipSpeedC;

      const relN = (cvx - avx) * nx + (cvz - avz) * nz;
      if (relN < 0) {
        const e = 0.68;
        const j = -(1 + e) * relN * 0.52;
        const impulse = Math.max(j, 0.25);

        a.vx -= impulse * nx * 0.85;
        a.vz -= impulse * nz * 0.85;
        c.vx += impulse * nx * 0.98;
        c.vz += impulse * nz * 0.98;

        const impact = Math.abs(relN);
        if (impact > 0.35) {
          // Transfer tip momentum strongly so dominoes & pocket strikes scatter authentically
          if (c.tiltAngle < 0.2) c.tiltDir = Math.atan2(nx, nz);
          c.angularVel = Math.max(c.angularVel, 5.2 + impact * 1.45);
          c.vy = Math.max(c.vy, Math.min(1.4, impact * 0.1));
          c.spinYaw += (nx * avz - nz * avx) * 0.55;
          if (impact > 0.72) c.fallen = true;

          if (a.tiltAngle < 0.2) a.tiltDir = Math.atan2(-nx, -nz);
          a.angularVel = Math.max(a.angularVel, 3.8 + impact * 0.85);
          if (impact > 1.15) a.fallen = true;

          if (impact > 0.85) {
            const ev: BowlingEvent = {
              kind: 'pinScatter',
              t: sim.t,
              x: (a.x + c.x) * 0.5,
              z: (a.z + c.z) * 0.5,
              intensity: clamp(impact / 6.5, 0.2, 0.95),
            };
            sim.events.push(ev);
            outEvents.push(ev);
          }
        }
      }

      // Separate overlapping pins
      const pen = (minDist - dist) * 0.5;
      a.x -= nx * pen;
      a.z -= nz * pen;
      c.x += nx * pen;
      c.z += nz * pen;
    }
  }

  // ---- 4. Integrate each pin's motion, gravity, kickback rebounds & pit drop ----
  for (const pin of sim.pins) {
    if (!pin.active) continue;

    if (pin.inPit) {
      pin.vx *= Math.exp(-5 * dt);
      pin.vz *= Math.exp(-5 * dt);
      pin.vy -= 9.81 * dt;
      pin.x += pin.vx * dt;
      pin.z += pin.vz * dt;
      pin.y = Math.max(-0.32, pin.y + pin.vy * dt);
      if (pin.y <= -0.32) pin.vy = 0;
      pin.tiltAngle = Math.min(Math.PI / 2, pin.tiltAngle + pin.angularVel * dt);
      pin.angularVel *= Math.exp(-4 * dt);
      continue;
    }

    // Horizontal motion + deck friction
    const moving = Math.hypot(pin.vx, pin.vz) > 0.015;
    if (moving) {
      const drag = pin.fallen ? 1.85 : 2.6;
      pin.vx *= Math.exp(-drag * dt);
      pin.vz *= Math.exp(-drag * dt);
      pin.x += pin.vx * dt;
      pin.z += pin.vz * dt;

      // Rapid sliding induces tipping if upright
      const spd = Math.hypot(pin.vx, pin.vz);
      if (spd > 0.85 && pin.tiltAngle < 0.25) {
        pin.tiltDir = Math.atan2(pin.vx, pin.vz);
        pin.angularVel = Math.max(pin.angularVel, spd * 2.4);
      }
    }

    // Vertical hop & deck bounce
    if (pin.y > 0 || pin.vy > 0) {
      pin.vy -= 9.81 * dt;
      pin.y += pin.vy * dt;
      if (pin.y < 0) {
        pin.y = 0;
        if (pin.vy < -0.5) {
          pin.vy = -pin.vy * 0.34;
        } else {
          pin.vy = 0;
        }
      }
    }

    // Tilt / topple physics (gravity torque past balance point ~0.16 rad)
    if (pin.tiltAngle > 0.001 || Math.abs(pin.angularVel) > 0.01) {
      if (pin.tiltAngle > 0.16 || pin.fallen) {
        // Past tipping threshold: gravity accelerates topple to horizontal (PI/2)
        pin.angularVel += 18.5 * Math.sin(Math.max(0.18, pin.tiltAngle)) * dt;
        pin.tiltAngle += pin.angularVel * dt;
        if (pin.tiltAngle >= Math.PI / 2) {
          pin.tiltAngle = Math.PI / 2;
          if (pin.angularVel > 1.4) {
            pin.angularVel = -pin.angularVel * 0.24; // slight bounce flat on deck
          } else {
            pin.angularVel = 0;
          }
          pin.fallen = true;
        }
      } else {
        // Slight wobble: restoring torque pulls pin back upright unless angularVel pushes it over
        pin.angularVel -= 22.0 * Math.sin(pin.tiltAngle) * dt;
        pin.angularVel *= Math.exp(-2.8 * dt);
        pin.tiltAngle += pin.angularVel * dt;
        if (pin.tiltAngle < 0) {
          pin.tiltAngle = 0;
          pin.angularVel = -pin.angularVel * 0.35;
          if (Math.abs(pin.angularVel) < 0.12) pin.angularVel = 0;
        }
      }
      if (pin.tiltAngle > 0.44) pin.fallen = true;
    }

    pin.spinYaw *= Math.exp(-1.8 * dt);

    // Side kickback rebounds (enables authentic messengers & 7-10 split miracles!)
    const maxPinX = BOWLING_LANE.kickbackHalfWidth - BOWLING_LANE.pinRadius;
    if (pin.z < BOWLING_LANE.kickbackStartZ && Math.abs(pin.x) > maxPinX) {
      const side = Math.sign(pin.x);
      pin.x = side * maxPinX;
      const bounceSpd = Math.abs(pin.vx);
      pin.vx = -side * Math.max(bounceSpd * 0.78, 0.55);
      pin.vz += (pin.vz > 0 ? 0.35 : -0.2);
      pin.fallen = true;
      if (bounceSpd > 0.8) {
        const ev: BowlingEvent = {
          kind: 'kickback',
          t: sim.t,
          x: pin.x,
          z: pin.z,
          intensity: clamp(bounceSpd / 6, 0.25, 0.9),
          pinId: pin.id,
        };
        sim.events.push(ev);
        outEvents.push(ev);
      }
    }

    // Rear pit drop-off
    if (pin.z < BOWLING_LANE.pinDeckEndZ) {
      pin.inPit = true;
      pin.fallen = true;
    }

    // Displaced far from spot while tilted counts as fallen
    const home = PIN_POSITIONS[pin.id - 1];
    if (Math.hypot(pin.x - home.x, pin.z - home.z) > 0.26) {
      pin.fallen = true;
    }
  }
}

/** Advance a live bowling simulation by dt seconds using deterministic 240 Hz substeps. */
export function stepBowlingSim(sim: BowlingSim, dt: number): BowlingEvent[] {
  if (sim.settled) return [];
  const stepEvents: BowlingEvent[] = [];
  const clamped = Math.min(dt, 0.08);
  const subStep = 1 / 240;
  let rem = clamped;

  while (rem > 1e-6) {
    const h = Math.min(subStep, rem);
    stepFixed(sim, h, stepEvents);
    rem -= h;
  }

  // Check settle condition: ball reached pit (or stopped) AND all pins either upright/stationary or fallen/slow
  const b = sim.ball;
  const ballDone = b.inPit || (b.z < BOWLING_LANE.pinDeckEndZ + 0.15) || Math.hypot(b.vx, b.vz) < 0.08;
  let pinsQuiet = true;
  for (const p of sim.pins) {
    if (!p.active || p.inPit) continue;
    const spd = Math.hypot(p.vx, p.vz);
    const tipping = p.tiltAngle > 0.04 && p.tiltAngle < Math.PI / 2 - 0.04 && Math.abs(p.angularVel) > 0.18;
    if (spd > 0.14 || tipping || p.y > 0.01) {
      pinsQuiet = false;
      break;
    }
  }

  if ((ballDone && pinsQuiet) || sim.t > 5.8) {
    sim.settleTimer += clamped;
    if (sim.settleTimer >= 0.42 || sim.t > 6.2) {
      sim.settled = true;
    }
  } else {
    sim.settleTimer = 0;
  }

  return stepEvents;
}

/** Run a complete deterministic roll synchronously until settled. */
export function simulateBowlingRoll(
  release: BowlingRelease,
  standingIds?: readonly number[],
): BowlingRollResult {
  const sim = createBowlingSim(release, standingIds);
  const startSet = new Set(sim.pins.filter((p) => p.active).map((p) => p.id));
  const ballPath: BowlingRollResult['ballPath'] = [];
  let sampleAccum = 0;

  while (!sim.settled && sim.t < 6.4) {
    stepBowlingSim(sim, 1 / 60);
    sampleAccum += 1 / 60;
    if (sampleAccum >= 1 / 30 || sim.settled) {
      sampleAccum = 0;
      ballPath.push({
        t: sim.t,
        x: sim.ball.x,
        z: sim.ball.z,
        phase: sim.ball.phase,
      });
    }
  }

  const knockedIds: number[] = [];
  const remainingIds: number[] = [];
  for (const p of sim.pins) {
    if (!startSet.has(p.id)) continue;
    if (p.fallen || p.inPit || p.tiltAngle > 0.44) {
      knockedIds.push(p.id);
    } else {
      remainingIds.push(p.id);
    }
  }

  return {
    finalPins: sim.pins,
    knockedIds,
    standingIds: remainingIds,
    knockedCount: knockedIds.length,
    gutter: sim.ball.inGutter,
    pinHitCount: sim.pinHitCount,
    firstPinHitTime: sim.firstPinHitTime,
    duration: sim.t,
    ballPath,
    events: sim.events,
  };
}

/** Fast trajectory preview along the oiled lane + dry backend hook curve (for the 3D aim ribbon). */
export function computeBowlingPreviewPath(
  release: BowlingRelease,
  samples = 46,
): Array<{ x: number; z: number; gutter: boolean }> {
  const r = sanitizeRelease(release);
  let x = r.startX;
  let z = BOWLING_LANE.foulLineZ;
  let vx = Math.sin(r.aimAngle) * r.speed;
  let vz = -Math.cos(r.aimAngle) * r.speed;
  let hook = r.hook;
  const pts: Array<{ x: number; z: number; gutter: boolean }> = [{ x, z, gutter: false }];

  const dt = 1 / 120;
  let gutter = false;
  let accum = 0;
  const targetStep = Math.abs(BOWLING_LANE.headPinZ) / samples;

  for (let i = 0; i < 600 && z > BOWLING_LANE.headPinZ - 0.1; i++) {
    if (!gutter) {
      const grip = laneGripAtZ(z);
      vz *= Math.exp(-(0.015 + 0.045 * grip) * dt);
      const speedMag = Math.hypot(vx, vz);
      const speedFactor = clamp(8.2 / Math.max(4.5, speedMag), 0.72, 1.35);
      vx += hook * grip * 1.18 * speedFactor * dt;
      vx *= Math.exp(-0.12 * grip * dt);
      hook *= Math.exp(-(0.04 + 0.58 * grip) * dt);
      x += vx * dt;
      z += vz * dt;
      if (Math.abs(x) > BOWLING_LANE.gutterEdgeX) {
        gutter = true;
        x = Math.sign(x) * BOWLING_LANE.gutterCenterX;
      }
    } else {
      z += vz * dt;
    }

    accum += Math.abs(vz * dt);
    if (accum >= targetStep) {
      accum = 0;
      pts.push({ x, z, gutter });
    }
  }
  return pts;
}

// ---- Official 10-Frame Bowling Scoring Engine ----

/**
 * Compute official 10-frame (or custom frame-count, e.g. 5-frame quick match) bowling scoreboard
 * from a flat sequence of knocked-pin counts per roll.
 * Full 10-frame perfect game (12 strikes) = 300.
 */
export function scoreFrames(rolls: readonly number[], maxFrames = 10): BowlingScoreboard {
  const frames: FrameScore[] = [];
  let idx = 0;
  let runningTotal = 0;
  let currentFrame = maxFrames;
  let rollInFrame = 0;
  let pinsRemaining = 10;
  let needsFullReset = true;
  let foundActive = false;

  for (let f = 0; f < maxFrames; f++) {
    const isLast = f === maxFrames - 1;
    const frameRolls: number[] = [];
    const symbols: string[] = [];
    let isComplete = false;
    let isStrike = false;
    let isSpare = false;
    let cumulative: number | null = null;

    if (!isLast) {
      const r1 = rolls[idx];
      if (r1 === undefined) {
        if (!foundActive) {
          foundActive = true;
          currentFrame = f;
          rollInFrame = 0;
          pinsRemaining = 10;
          needsFullReset = true;
        }
      } else if (r1 === 10) {
        frameRolls.push(10);
        symbols.push('', 'X');
        isStrike = true;
        isComplete = true;
        const b1 = rolls[idx + 1];
        const b2 = rolls[idx + 2];
        if (b1 !== undefined && b2 !== undefined) {
          runningTotal += 10 + b1 + b2;
          cumulative = runningTotal;
        }
        idx += 1;
      } else {
        frameRolls.push(r1);
        symbols.push(r1 === 0 ? '-' : String(r1));
        const r2 = rolls[idx + 1];
        if (r2 === undefined) {
          if (!foundActive) {
            foundActive = true;
            currentFrame = f;
            rollInFrame = 1;
            pinsRemaining = 10 - r1;
            needsFullReset = false;
          }
          idx += 1;
        } else {
          frameRolls.push(r2);
          isComplete = true;
          if (r1 + r2 >= 10) {
            isSpare = true;
            symbols.push('/');
            const b1 = rolls[idx + 2];
            if (b1 !== undefined) {
              runningTotal += 10 + b1;
              cumulative = runningTotal;
            }
          } else {
            symbols.push(r2 === 0 ? '-' : String(r2));
            runningTotal += r1 + r2;
            cumulative = runningTotal;
          }
          idx += 2;
        }
      }
    } else {
      // Final (10th) frame: up to 3 rolls!
      const r1 = rolls[idx];
      const r2 = rolls[idx + 1];
      const r3 = rolls[idx + 2];

      if (r1 === undefined) {
        if (!foundActive) {
          foundActive = true;
          currentFrame = f;
          rollInFrame = 0;
          pinsRemaining = 10;
          needsFullReset = true;
        }
      } else {
        frameRolls.push(r1);
        symbols.push(r1 === 10 ? 'X' : r1 === 0 ? '-' : String(r1));
        if (r1 === 10) isStrike = true;

        if (r2 === undefined) {
          if (!foundActive) {
            foundActive = true;
            currentFrame = f;
            rollInFrame = 1;
            pinsRemaining = r1 === 10 ? 10 : 10 - r1;
            needsFullReset = r1 === 10;
          }
          idx += 1;
        } else {
          frameRolls.push(r2);
          const secondIsStrike = r1 === 10 && r2 === 10;
          const secondIsSpare = r1 < 10 && r1 + r2 >= 10;
          if (secondIsStrike) {
            symbols.push('X');
          } else if (secondIsSpare) {
            isSpare = true;
            symbols.push('/');
          } else {
            symbols.push(r2 === 0 ? '-' : String(r2));
          }

          const earnsThird = r1 === 10 || secondIsSpare;
          if (!earnsThird) {
            isComplete = true;
            runningTotal += r1 + r2;
            cumulative = runningTotal;
            idx += 2;
          } else if (r3 === undefined) {
            if (!foundActive) {
              foundActive = true;
              currentFrame = f;
              rollInFrame = 2;
              const resetBeforeThird = secondIsStrike || secondIsSpare;
              pinsRemaining = resetBeforeThird ? 10 : 10 - r2;
              needsFullReset = resetBeforeThird;
            }
            idx += 2;
          } else {
            frameRolls.push(r3);
            const resetBeforeThird = secondIsStrike || secondIsSpare;
            if (resetBeforeThird) {
              symbols.push(r3 === 10 ? 'X' : r3 === 0 ? '-' : String(r3));
            } else if (r2 + r3 >= 10) {
              symbols.push('/');
            } else {
              symbols.push(r3 === 0 ? '-' : String(r3));
            }
            isComplete = true;
            runningTotal += r1 + r2 + r3;
            cumulative = runningTotal;
            idx += 3;
          }
        }
      }
    }

    frames.push({
      frameNumber: f + 1,
      rolls: frameRolls,
      symbols,
      cumulative,
      isComplete,
      isStrike,
      isSpare,
    });
  }

  const isGameOver = !foundActive && frames.length === maxFrames && frames[maxFrames - 1].isComplete;
  const totalScore = frames.reduce<number>((best, fr) => (fr.cumulative !== null ? fr.cumulative : best), 0);

  return {
    frames,
    totalScore,
    currentFrame,
    rollInFrame,
    isGameOver,
    pinsRemaining: isGameOver ? 0 : pinsRemaining,
    needsFullReset,
  };
}

// ---- Human-Like Blue Lantern Regular AI Bowler ----

/** Ideal pocket release that curves across the dry backend directly into the 1-3 pocket. */
export const POCKET_STRIKE_RELEASE: BowlingRelease = {
  startX: 0.24,
  aimAngle: 0.006,
  speed: 8.35,
  hook: -0.58,
};

function gaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Choose a realistic human-like bowling release for any Blue Lantern regular.
 * - On full rack: targets the 1-3 pocket with hook scaled to player style & skill.
 * - On spare leaves: lines up cross-lane on the centroid/lead standing pin for clean spare pickups.
 */
export function chooseAiBowlingRelease(
  standingIds: readonly number[],
  opts: { skill: number; errorSpread: number; nerve: number },
  rng: () => number = Math.random,
): BowlingRelease {
  const spread = opts.errorSpread;
  const isFullRack = standingIds.length >= 9 && standingIds.includes(1);

  if (isFullRack) {
    // Skilled players use more backend hook (Carmen loves heavy hook; Deacon is surgical)
    const hookBias = -(0.28 + 0.34 * opts.skill + 0.16 * opts.nerve);
    // Calibrate startX & aimAngle to land in the 1-3 pocket given chosen hook
    const hookRatio = Math.abs(hookBias) / Math.abs(POCKET_STRIKE_RELEASE.hook);
    const idealStartX = 0.075 + (POCKET_STRIKE_RELEASE.startX - 0.075) * hookRatio;
    const idealAim = POCKET_STRIKE_RELEASE.aimAngle * hookRatio;
    const idealSpeed = 7.6 + 1.0 * opts.skill + 0.3 * opts.nerve;

    return sanitizeRelease({
      startX: idealStartX + gaussian(rng) * 0.055 * spread,
      aimAngle: idealAim + gaussian(rng) * 0.014 * spread,
      speed: idealSpeed + gaussian(rng) * 0.55 * spread,
      hook: hookBias + gaussian(rng) * 0.12 * spread,
    });
  }

  // Spare conversion: aim cross-lane straight through the lead standing pin (or cluster center)
  const standing = PIN_POSITIONS.filter((p) => standingIds.includes(p.id));
  if (!standing.length) return { ...POCKET_STRIKE_RELEASE };

  // Prefer the front-most standing pin (largest Z), nudged toward cluster centroid
  const sorted = [...standing].sort((a, b) => b.z - a.z);
  const lead = sorted[0];
  const avgX = standing.reduce((s, p) => s + p.x, 0) / standing.length;
  const targetX = lead.x * 0.65 + avgX * 0.35;
  const targetZ = lead.z;

  // Cross-lane stance (stand opposite corner pins to maximize lane angle)
  const startX = clamp(-targetX * 0.45, -0.34, 0.34);
  const dx = targetX - startX;
  const dz = Math.abs(targetZ - BOWLING_LANE.foulLineZ);
  const directAngle = Math.atan2(dx, dz);

  // Use straight/low-hook ball for crisp spare shooting
  const spareHook = -Math.sign(targetX) * 0.06 * opts.skill;
  return sanitizeRelease({
    startX: startX + gaussian(rng) * 0.042 * spread,
    aimAngle: directAngle + gaussian(rng) * 0.013 * spread,
    speed: 8.1 + gaussian(rng) * 0.5 * spread,
    hook: spareHook + gaussian(rng) * 0.06 * spread,
  });
}
