// Pure deterministic 3D darts ballistics & official pub-darts rules engine.
// Zero DOM or Three.js dependencies — runs identically in browser and Node tests.

export const BOARD_SPEC = {
  /** Full sisal bristle board outer radius (225.5 mm) */
  outerRadius: 0.2255,
  /** Outer wire radius of double ring (170.0 mm) */
  doubleOuter: 0.17,
  /** Inner wire radius of double ring (162.0 mm) */
  doubleInner: 0.162,
  /** Outer wire radius of triple ring (107.0 mm) */
  tripleOuter: 0.107,
  /** Inner wire radius of triple ring (99.0 mm) */
  tripleInner: 0.099,
  /** Outer bull (25) wire radius (15.9 mm) */
  outerBull: 0.0159,
  /** Inner bullseye (50) wire radius (6.35 mm) */
  innerBull: 0.00635,
  /** Proximity threshold for spider-wire contact (1.0 mm) */
  wireTolerance: 0.001,
  /** Regulation horizontal throw distance from oche to board face (2.37 m) */
  ocheDistance: 2.37,
  /** Regulation bullseye height above floor (1.73 m) */
  bullHeight: 1.73,
  /** Default hand release Y relative to bullseye (~1.70 m above floor) */
  releaseHeightOffset: -0.03,
  /** Gravitational acceleration (m/s^2) */
  gravity: 9.81,
  /** Linear aerodynamic drag factor (1/s) */
  drag: 0.045,
  /** Default throw release speed (m/s) */
  defaultSpeed: 15.2,
} as const;

/** Authentic clockwise dartboard wedge numbering starting from 12 o'clock (top). */
export const WEDGE_ORDER = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

export const CRICKET_NUMBERS = [20, 19, 18, 17, 16, 15, 25] as const;
export type CricketNumber = (typeof CRICKET_NUMBERS)[number];

export type DartRing =
  | 'innerBull'
  | 'outerBull'
  | 'triple'
  | 'double'
  | 'innerSingle'
  | 'outerSingle'
  | 'outerMiss'
  | 'miss';

export interface DartHit {
  x: number;
  y: number;
  ring: DartRing;
  sector: number;
  multiplier: 0 | 1 | 2 | 3;
  score: number;
  label: string;
  isDouble: boolean;
  hitWire: boolean;
  bouncedOut: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrajectorySample {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Nose pitch angle (radians, positive = nose pointing up) */
  pitch: number;
  /** Nose yaw angle around +Y (radians, 0 = pointing toward -Z) */
  yaw: number;
}

export interface DartThrowParams {
  /** Target point on the board plane z = 0 (meters) */
  aimX: number;
  aimY: number;
  /** Optional release origin (defaults to x=0, y=-0.03, z=2.37) */
  releaseX?: number;
  releaseY?: number;
  releaseZ?: number;
  /** Release speed in m/s (defaults to BOARD_SPEC.defaultSpeed) */
  speed?: number;
  /** Optional release timing error (-1..+1, 0 = perfect sweet spot) */
  releaseError?: number;
  /** Optional explicit lateral/vertical scatter in meters */
  scatterX?: number;
  scatterY?: number;
  /** Allow spider-wire deflection / bounce-out (default true) */
  allowWireEffects?: boolean;
  /** Deterministic RNG returning [0, 1) */
  rng?: () => number;
}

export interface DartFlightResult {
  releasePos: Vec3;
  releaseVel: Vec3;
  flightTime: number;
  samples: TrajectorySample[];
  bounceSamples: TrajectorySample[];
  entryPitch: number;
  entryYaw: number;
  hit: DartHit;
}

export type DartsMode = '501' | '301' | 'cricket' | 'clock';

export interface DartsPlayerState {
  name: string;
  /** Remaining points in 501/301, or accumulated points in Cricket / progress in Clock */
  score: number;
  legsWon: number;
  dartsThrown: number;
  totalPoints: number;
  highestVisit: number;
  ton80s: number;
  bulls: number;
  /** Cricket marks per target (0..3) */
  cricketMarks: Record<CricketNumber, number>;
  /** Around the Clock current target (1..20, then 21 = Bull, 22 = finished) */
  clockTarget: number;
}

export interface DartsMatchState {
  mode: DartsMode;
  doubleOut: boolean;
  legsToWin: number;
  playerCount: 1 | 2;
  players: [DartsPlayerState] | [DartsPlayerState, DartsPlayerState];
  currentPlayer: 0 | 1;
  legStarter: 0 | 1;
  legNumber: number;
  dartsLeftInVisit: 1 | 2 | 3;
  turnStartScore: number;
  visitDarts: DartHit[];
  visitTotal: number;
  lastVisitSummary: string;
  phase: 'playing' | 'legOver' | 'matchOver';
  winner: 0 | 1 | null;
}

export interface DartOutcome {
  hit: DartHit;
  busted: boolean;
  wonLeg: boolean;
  wonMatch: boolean;
  visitEnded: boolean;
  pointsScored: number;
  callout: string;
}

/** Simple deterministic Mulberry32 PRNG for reproducible tests & AI scatter. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller standard normal sample. */
export function sampleGaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Return the clockwise angle (radians from +Y / 12 o'clock) for a sector number (1..20). */
export function sectorCenterAngle(sector: number): number {
  const idx = WEDGE_ORDER.indexOf(sector as (typeof WEDGE_ORDER)[number]);
  if (idx < 0) return 0;
  return idx * (Math.PI / 10);
}

/** Return the exact center (x, y) on the board (meters) for a target bed. */
export function targetPointForBed(
  sector: number,
  multiplier: 1 | 2 | 3,
): { x: number; y: number } {
  if (sector === 25) {
    if (multiplier >= 2) return { x: 0, y: 0 };
    // Center of outer bull ring (straight up)
    const r = (BOARD_SPEC.innerBull + BOARD_SPEC.outerBull) * 0.5;
    return { x: 0, y: r };
  }
  const angle = sectorCenterAngle(sector);
  let r: number;
  if (multiplier === 3) {
    r = (BOARD_SPEC.tripleInner + BOARD_SPEC.tripleOuter) * 0.5;
  } else if (multiplier === 2) {
    r = (BOARD_SPEC.doubleInner + BOARD_SPEC.doubleOuter) * 0.5;
  } else {
    // Wide outer single bed is easiest & standard target for single shots
    r = (BOARD_SPEC.tripleOuter + BOARD_SPEC.doubleInner) * 0.5;
  }
  return {
    x: Math.sin(angle) * r,
    y: Math.cos(angle) * r,
  };
}

/** Parse a bed label such as 'T20', 'D16', 'Bull', '25', 'S14', '14' into { sector, multiplier }. */
export function parseBedLabel(label: string): { sector: number; multiplier: 1 | 2 | 3 } | null {
  const clean = label.trim().toUpperCase();
  if (clean === 'BULL' || clean === 'DBULL' || clean === 'D25' || clean === '50') {
    return { sector: 25, multiplier: 2 };
  }
  if (clean === '25' || clean === 'SBULL' || clean === 'OBULL') {
    return { sector: 25, multiplier: 1 };
  }
  const m = /^([TDS]?)(\d{1,2})$/.exec(clean);
  if (!m) return null;
  const num = Number(m[2]);
  if (num < 1 || num > 20) return null;
  const mult: 1 | 2 | 3 = m[1] === 'T' ? 3 : m[1] === 'D' ? 2 : 1;
  return { sector: num, multiplier: mult };
}

/** Minimum distance from board point (x, y) to any circular or radial spider wire (meters). */
export function distanceToSpiderWire(x: number, y: number): {
  distance: number;
  nx: number;
  ny: number;
} {
  const r = Math.hypot(x, y);
  const ringRadii = [
    BOARD_SPEC.innerBull,
    BOARD_SPEC.outerBull,
    BOARD_SPEC.tripleInner,
    BOARD_SPEC.tripleOuter,
    BOARD_SPEC.doubleInner,
    BOARD_SPEC.doubleOuter,
  ];

  let minD = Infinity;
  let nx = 0;
  let ny = 1;

  for (const ringR of ringRadii) {
    const d = Math.abs(r - ringR);
    if (d < minD) {
      minD = d;
      if (r > 1e-6) {
        const sign = r >= ringR ? 1 : -1;
        nx = (x / r) * sign;
        ny = (y / r) * sign;
      } else {
        nx = 0;
        ny = 1;
      }
    }
  }

  // Radial wires run from outerBull to doubleOuter at angles (k + 0.5) * PI / 10
  if (r >= BOARD_SPEC.outerBull && r <= BOARD_SPEC.doubleOuter) {
    const step = Math.PI / 10;
    let theta = Math.atan2(x, y);
    if (theta < 0) theta += Math.PI * 2;
    const wireIndex = Math.round(theta / step - 0.5);
    const wireAngle = (wireIndex + 0.5) * step;
    let delta = theta - wireAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const perpD = Math.abs(Math.sin(delta)) * r;
    if (perpD < minD) {
      minD = perpD;
      // Tangential outward direction away from wire
      const sign = delta >= 0 ? 1 : -1;
      nx = Math.cos(wireAngle) * sign;
      ny = -Math.sin(wireAngle) * sign;
    }
  }

  return { distance: minD, nx, ny };
}

/** Score a board impact coordinate (x, y in meters, bullseye at 0,0). */
export function scoreBoardHit(
  x: number,
  y: number,
  opts?: { hitWire?: boolean; bouncedOut?: boolean },
): DartHit {
  const hitWire = opts?.hitWire ?? false;
  const bouncedOut = opts?.bouncedOut ?? false;

  if (bouncedOut) {
    return {
      x,
      y,
      ring: 'miss',
      sector: 0,
      multiplier: 0,
      score: 0,
      label: 'Bounce',
      isDouble: false,
      hitWire: true,
      bouncedOut: true,
    };
  }

  const r = Math.hypot(x, y);
  if (r <= BOARD_SPEC.innerBull) {
    return {
      x,
      y,
      ring: 'innerBull',
      sector: 25,
      multiplier: 2,
      score: 50,
      label: 'Bull',
      isDouble: true,
      hitWire,
      bouncedOut: false,
    };
  }
  if (r <= BOARD_SPEC.outerBull) {
    return {
      x,
      y,
      ring: 'outerBull',
      sector: 25,
      multiplier: 1,
      score: 25,
      label: '25',
      isDouble: false,
      hitWire,
      bouncedOut: false,
    };
  }
  if (r > BOARD_SPEC.doubleOuter) {
    return {
      x,
      y,
      ring: r <= BOARD_SPEC.outerRadius ? 'outerMiss' : 'miss',
      sector: 0,
      multiplier: 0,
      score: 0,
      label: 'Miss',
      isDouble: false,
      hitWire,
      bouncedOut: false,
    };
  }

  const step = Math.PI / 10;
  let theta = Math.atan2(x, y);
  if (theta < 0) theta += Math.PI * 2;
  const wedgeIdx = Math.floor(((theta + step * 0.5) % (Math.PI * 2)) / step) % 20;
  const sector = WEDGE_ORDER[wedgeIdx];

  if (r >= BOARD_SPEC.doubleInner && r <= BOARD_SPEC.doubleOuter) {
    return {
      x,
      y,
      ring: 'double',
      sector,
      multiplier: 2,
      score: sector * 2,
      label: `D${sector}`,
      isDouble: true,
      hitWire,
      bouncedOut: false,
    };
  }
  if (r >= BOARD_SPEC.tripleInner && r <= BOARD_SPEC.tripleOuter) {
    return {
      x,
      y,
      ring: 'triple',
      sector,
      multiplier: 3,
      score: sector * 3,
      label: `T${sector}`,
      isDouble: false,
      hitWire,
      bouncedOut: false,
    };
  }

  const ring: DartRing = r < BOARD_SPEC.tripleInner ? 'innerSingle' : 'outerSingle';
  return {
    x,
    y,
    ring,
    sector,
    multiplier: 1,
    score: sector,
    label: String(sector),
    isDouble: false,
    hitWire,
    bouncedOut: false,
  };
}

/** Integrate projectile analytically with linear drag k to time t. */
function evalBallistic(
  p0: Vec3,
  v0: Vec3,
  t: number,
  g: number = BOARD_SPEC.gravity,
  k: number = BOARD_SPEC.drag,
): { x: number; y: number; z: number; vx: number; vy: number; vz: number } {
  const ek = Math.exp(-k * t);
  const invK = 1 / k;
  const factor = (1 - ek) * invK;
  const x = p0.x + v0.x * factor;
  const z = p0.z + v0.z * factor;
  const y = p0.y + (v0.y + g * invK) * factor - g * invK * t;
  const vx = v0.x * ek;
  const vz = v0.z * ek;
  const vy = (v0.y + g * invK) * ek - g * invK;
  return { x, y, z, vx, vy, vz };
}

/**
 * Compute initial 3D release velocity (vx, vy, vz) so a dart launched from `from`
 * at `speed` (m/s) passes through `(targetX, targetY, 0)` accurately under gravity & drag.
 */
export function solveBallisticVelocity(
  from: Vec3,
  targetX: number,
  targetY: number,
  speed: number = BOARD_SPEC.defaultSpeed,
): { vel: Vec3; flightTime: number } {
  const g = BOARD_SPEC.gravity;
  const k = BOARD_SPEC.drag;
  const dx = targetX - from.x;
  const dy = targetY - from.y;
  const dz = -from.z; // negative (board at z = 0)
  const dist = Math.hypot(dx, dy, dz);

  // Initial flight time estimate
  let t = Math.max(0.05, dist / Math.max(4, speed));

  // Fixed-point refinement matching exact speed & z=0 arrival
  for (let iter = 0; iter < 8; iter++) {
    const factor = (1 - Math.exp(-k * t)) / k;
    const vx = dx / factor;
    const vz = dz / factor;
    const vy = (dy + (g / k) * t) / factor - g / k;
    const vMag = Math.hypot(vx, vy, vz);
    if (Math.abs(vMag - speed) < 1e-4) {
      return { vel: { x: vx, y: vy, z: vz }, flightTime: t };
    }
    t *= vMag / speed;
    t = Math.max(0.04, Math.min(1.5, t));
  }

  const factor = (1 - Math.exp(-k * t)) / k;
  return {
    vel: {
      x: dx / factor,
      y: (dy + (g / k) * t) / factor - g / k,
      z: dz / factor,
    },
    flightTime: t,
  };
}

/**
 * Simulate a full 3D dart throw from the oche to the dartboard plane (z = 0),
 * including gravity, aerodynamic drag, pitch/yaw stabilization along velocity vector,
 * and spider-wire deflection / bounce-out.
 */
export function simulateDartThrow(params: DartThrowParams): DartFlightResult {
  const rng = params.rng ?? Math.random;
  const releasePos: Vec3 = {
    x: params.releaseX ?? 0,
    y: params.releaseY ?? BOARD_SPEC.releaseHeightOffset,
    z: params.releaseZ ?? BOARD_SPEC.ocheDistance,
  };

  const baseSpeed = Math.max(8, Math.min(24, params.speed ?? BOARD_SPEC.defaultSpeed));
  const relErr = params.releaseError ?? 0;

  // Release timing error shifts vertical trajectory & slight throw speed realistically
  const effAimX = params.aimX + (params.scatterX ?? 0);
  const effAimY = params.aimY + (params.scatterY ?? 0) + relErr * 0.055;
  const effSpeed = Math.max(8.5, baseSpeed * (1 + relErr * 0.06));

  const solved = solveBallisticVelocity(releasePos, effAimX, effAimY, effSpeed);
  const releaseVel = solved.vel;

  // Sample trajectory cleanly with fine dt until crossing z = 0
  const samples: TrajectorySample[] = [];
  const dt = 0.004;
  let prev = evalBallistic(releasePos, releaseVel, 0);
  const pushSample = (t: number, s: ReturnType<typeof evalBallistic>) => {
    const horiz = Math.hypot(s.vx, -s.vz);
    const pitch = Math.atan2(s.vy, Math.max(1e-5, horiz));
    const yaw = Math.atan2(-s.vx, Math.max(1e-5, -s.vz));
    samples.push({ t, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, pitch, yaw });
  };
  pushSample(0, prev);

  let hitX = effAimX;
  let hitY = effAimY;
  let flightTime = solved.flightTime;
  let entryVx = releaseVel.x;
  let entryVy = releaseVel.y;
  let entryVz = releaseVel.z;

  for (let step = 1; step <= 450; step++) {
    const t = step * dt;
    const cur = evalBallistic(releasePos, releaseVel, t);
    if (cur.z <= 0) {
      const alpha = prev.z > cur.z ? prev.z / (prev.z - cur.z) : 1;
      flightTime = (step - 1 + alpha) * dt;
      const exact = evalBallistic(releasePos, releaseVel, flightTime);
      hitX = exact.x;
      hitY = exact.y;
      entryVx = exact.vx;
      entryVy = exact.vy;
      entryVz = exact.vz;
      pushSample(flightTime, { ...exact, z: 0 });
      break;
    }
    pushSample(t, cur);
    prev = cur;
  }

  const entryHoriz = Math.hypot(entryVx, -entryVz);
  const entryPitch = Math.atan2(entryVy, Math.max(1e-5, entryHoriz));
  const entryYaw = Math.atan2(-entryVx, Math.max(1e-5, -entryVz));

  // Spider-wire proximity detection
  let hitWire = false;
  let bouncedOut = false;
  const allowWire = params.allowWireEffects !== false;
  const wire = distanceToSpiderWire(hitX, hitY);
  if (allowWire && wire.distance <= BOARD_SPEC.wireTolerance) {
    hitWire = true;
    const roll = rng();
    if (wire.distance <= 0.00035 && roll < 0.24) {
      bouncedOut = true;
    } else {
      // Realistic deflection off rounded steel wire into adjacent sisal bed
      const nudge = 0.0018 + rng() * 0.0022;
      hitX += wire.nx * nudge;
      hitY += wire.ny * nudge;
      // Update final sample position to deflected embed point
      const last = samples[samples.length - 1];
      if (last) {
        last.x = hitX;
        last.y = hitY;
      }
    }
  }

  const hit = scoreBoardHit(hitX, hitY, { hitWire, bouncedOut });

  // If bounced out, simulate short ricochet arc dropping toward the floor
  const bounceSamples: TrajectorySample[] = [];
  if (bouncedOut) {
    const bPos: Vec3 = { x: hitX, y: hitY, z: 0.006 };
    const bVel: Vec3 = {
      x: wire.nx * (0.8 + rng() * 0.6) + (rng() - 0.5) * 0.4,
      y: 0.6 + rng() * 0.6,
      z: 1.4 + rng() * 0.8,
    };
    const floorY = -BOARD_SPEC.bullHeight + 0.04;
    for (let i = 0; i <= 70; i++) {
      const bt = i * 0.012;
      const cur = evalBallistic(bPos, bVel, bt, BOARD_SPEC.gravity, 0.12);
      if (cur.y <= floorY) {
        bounceSamples.push({
          t: bt,
          x: cur.x,
          y: floorY,
          z: cur.z,
          vx: 0,
          vy: 0,
          vz: 0,
          pitch: -Math.PI * 0.45,
          yaw: entryYaw + bt * 5,
        });
        break;
      }
      bounceSamples.push({
        t: bt,
        x: cur.x,
        y: cur.y,
        z: cur.z,
        vx: cur.vx,
        vy: cur.vy,
        vz: cur.vz,
        pitch: entryPitch - bt * 8.5,
        yaw: entryYaw + bt * 4.2,
      });
    }
  }

  return {
    releasePos,
    releaseVel,
    flightTime,
    samples,
    bounceSamples,
    entryPitch,
    entryYaw,
    hit,
  };
}

// ---------------------------------------------------------------------------
// Optimal Checkout Suggester (501 / 301)
// ---------------------------------------------------------------------------

interface BedOption {
  label: string;
  score: number;
  isDouble: boolean;
  priority: number;
}

const PRO_DOUBLE_ORDER = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];

const DOUBLE_FINISHERS: BedOption[] = [
  ...PRO_DOUBLE_ORDER.map((n, idx) => ({
    label: `D${n}`,
    score: n * 2,
    isDouble: true,
    priority: 100 - idx * 2,
  })),
  { label: 'Bull', score: 50, isDouble: true, priority: 78 },
];

const ALL_BEDS: BedOption[] = (() => {
  const list: BedOption[] = [];
  // Triples 20 down to 1
  for (let n = 20; n >= 1; n--) {
    list.push({ label: `T${n}`, score: n * 3, isDouble: false, priority: 60 + n });
  }
  // Singles 20 down to 1 (preferred over risky triples/doubles when both work for setup)
  for (let n = 20; n >= 1; n--) {
    list.push({ label: String(n), score: n, isDouble: false, priority: 120 + n });
  }
  // Outer bull & inner bull
  list.push({ label: '25', score: 25, isDouble: false, priority: 95 });
  list.push({ label: 'Bull', score: 50, isDouble: true, priority: 55 });
  // Doubles 20 down to 1
  for (let n = 20; n >= 1; n--) {
    list.push({ label: `D${n}`, score: n * 2, isDouble: true, priority: 40 + n });
  }
  return list;
})();

const CLASSIC_THREE_DART_CHECKOUTS: Record<number, string[]> = {
  170: ['T20', 'T20', 'Bull'],
  167: ['T20', 'T19', 'Bull'],
  164: ['T20', 'T18', 'Bull'],
  161: ['T20', 'T17', 'Bull'],
  160: ['T20', 'T20', 'D20'],
  158: ['T20', 'T20', 'D19'],
  157: ['T20', 'T19', 'D20'],
  156: ['T20', 'T20', 'D18'],
  155: ['T20', 'T19', 'D19'],
  154: ['T20', 'T18', 'D20'],
  153: ['T20', 'T19', 'D18'],
  152: ['T20', 'T20', 'D16'],
  151: ['T20', 'T17', 'D20'],
  150: ['T20', 'T18', 'D18'],
  149: ['T20', 'T19', 'D16'],
  148: ['T20', 'T16', 'D20'],
  147: ['T20', 'T17', 'D18'],
  146: ['T20', 'T18', 'D16'],
  145: ['T20', 'T15', 'D20'],
  144: ['T20', 'T20', 'D12'],
  141: ['T20', 'T19', 'D12'],
  140: ['T20', 'T20', 'D10'],
  138: ['T20', 'T18', 'D12'],
  136: ['T20', 'T20', 'D8'],
  132: ['Bull', 'Bull', 'D16'],
  130: ['T20', 'T20', 'D5'],
  121: ['T20', 'T11', 'D14'],
  120: ['T20', '20', 'D20'],
};

/**
 * Suggest an optimal pub-darts checkout sequence for `remaining` points with `dartsLeft` (1..3).
 * Returns `null` if no checkout is possible within `dartsLeft`.
 */
export function suggestCheckout(
  remaining: number,
  dartsLeft: 1 | 2 | 3 = 3,
  doubleOut = true,
): string[] | null {
  if (remaining <= 0) return null;
  if (doubleOut) {
    if (remaining === 1 || remaining > 170) return null;

    // 1-dart finish
    const one = DOUBLE_FINISHERS.find((f) => f.score === remaining);
    if (one) return [one.label];
    if (dartsLeft === 1) return null;

    // 2-dart finish (highest priority combination: safe single setup + favorite double)
    let best2: { seq: string[]; rank: number } | null = null;
    for (const first of ALL_BEDS) {
      const rem = remaining - first.score;
      if (rem <= 1) continue;
      const fin = DOUBLE_FINISHERS.find((f) => f.score === rem);
      if (!fin) continue;
      const rank = first.priority * 1.4 + fin.priority * 1.8;
      if (!best2 || rank > best2.rank) {
        best2 = { seq: [first.label, fin.label], rank };
      }
    }
    if (best2) return best2.seq;
    if (dartsLeft === 2) return null;

    // Classic preferred 3-dart finishes
    if (CLASSIC_THREE_DART_CHECKOUTS[remaining]) {
      return [...CLASSIC_THREE_DART_CHECKOUTS[remaining]];
    }

    // Algorithmic 3-dart search
    let best3: { seq: string[]; rank: number } | null = null;
    for (const a of ALL_BEDS) {
      if (a.score >= remaining - 1) continue;
      for (const b of ALL_BEDS) {
        const rem = remaining - a.score - b.score;
        if (rem <= 1) continue;
        const fin = DOUBLE_FINISHERS.find((f) => f.score === rem);
        if (!fin) continue;
        const rank = a.priority + b.priority * 1.1 + fin.priority * 1.8;
        if (!best3 || rank > best3.rank) {
          best3 = { seq: [a.label, b.label, fin.label], rank };
        }
      }
    }
    return best3?.seq ?? null;
  }

  // Straight-out checkout (1..180)
  if (remaining > dartsLeft * 60) return null;
  const one = ALL_BEDS.find((b) => b.score === remaining);
  if (one) return [one.label];
  if (dartsLeft === 1) return null;
  for (const a of ALL_BEDS) {
    const b = ALL_BEDS.find((x) => x.score === remaining - a.score);
    if (b) return [a.label, b.label];
  }
  if (dartsLeft === 2) return null;
  for (const a of ALL_BEDS) {
    if (a.score >= remaining) continue;
    for (const b of ALL_BEDS) {
      const c = ALL_BEDS.find((x) => x.score === remaining - a.score - b.score);
      if (c) return [a.label, b.label, c.label];
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Complete Rules Engine (501, 301, Cricket, Around the Clock)
// ---------------------------------------------------------------------------

function makeEmptyCricket(): Record<CricketNumber, number> {
  return { 20: 0, 19: 0, 18: 0, 17: 0, 16: 0, 15: 0, 25: 0 };
}

function makePlayer(name: string, mode: DartsMode): DartsPlayerState {
  const startScore = mode === '501' ? 501 : mode === '301' ? 301 : 0;
  return {
    name,
    score: startScore,
    legsWon: 0,
    dartsThrown: 0,
    totalPoints: 0,
    highestVisit: 0,
    ton80s: 0,
    bulls: 0,
    cricketMarks: makeEmptyCricket(),
    clockTarget: 1,
  };
}

export function createDartsMatch(opts: {
  mode: DartsMode;
  playerNames: [string] | [string, string];
  doubleOut?: boolean;
  legsToWin?: number;
}): DartsMatchState {
  const players =
    opts.playerNames.length === 1
      ? ([makePlayer(opts.playerNames[0], opts.mode)] as [DartsPlayerState])
      : ([makePlayer(opts.playerNames[0], opts.mode), makePlayer(opts.playerNames[1], opts.mode)] as [
          DartsPlayerState,
          DartsPlayerState,
        ]);

  return {
    mode: opts.mode,
    doubleOut: opts.doubleOut ?? true,
    legsToWin: Math.max(1, opts.legsToWin ?? 1),
    playerCount: players.length as 1 | 2,
    players,
    currentPlayer: 0,
    legStarter: 0,
    legNumber: 1,
    dartsLeftInVisit: 3,
    turnStartScore: players[0].score,
    visitDarts: [],
    visitTotal: 0,
    lastVisitSummary: '',
    phase: 'playing',
    winner: null,
  };
}

/** Safely retrieve the active player state (narrowed for strict TypeScript). */
export function activePlayer(state: DartsMatchState): DartsPlayerState {
  return state.players[state.currentPlayer] ?? state.players[0];
}

/** Safely retrieve the opposing player state in 2-player matches, or null in solo play. */
export function opponentPlayer(state: DartsMatchState): DartsPlayerState | null {
  if (state.playerCount < 2) return null;
  return state.players[1 - state.currentPlayer] ?? null;
}

/** Begin the next leg after a leg victory (alternating first thrower in 2P). */
export function startNextLeg(state: DartsMatchState): void {
  if (state.phase === 'matchOver') return;
  state.legNumber += 1;
  state.legStarter = state.playerCount === 2 ? ((1 - state.legStarter) as 0 | 1) : 0;
  state.currentPlayer = state.legStarter;
  for (const p of state.players) {
    p.score = state.mode === '501' ? 501 : state.mode === '301' ? 301 : 0;
    p.cricketMarks = makeEmptyCricket();
    p.clockTarget = 1;
  }
  state.dartsLeftInVisit = 3;
  state.turnStartScore = activePlayer(state).score;
  state.visitDarts = [];
  state.visitTotal = 0;
  state.phase = 'playing';
}

function advanceVisit(state: DartsMatchState): void {
  const cur = activePlayer(state);
  if (state.visitTotal > cur.highestVisit) cur.highestVisit = state.visitTotal;
  if (state.visitTotal === 180) cur.ton80s += 1;
  state.lastVisitSummary = `${cur.name}: ${state.visitDarts.map((d) => d.label).join(' · ')} (${state.visitTotal})`;

  if (state.playerCount === 2) {
    state.currentPlayer = (1 - state.currentPlayer) as 0 | 1;
  }
  state.dartsLeftInVisit = 3;
  state.turnStartScore = activePlayer(state).score;
  state.visitDarts = [];
  state.visitTotal = 0;
}

function allCricketClosed(p: DartsPlayerState): boolean {
  return CRICKET_NUMBERS.every((n) => p.cricketMarks[n] >= 3);
}

/** Apply a single dart hit to the current match state and return the rule outcome. */
export function applyDartThrow(state: DartsMatchState, hit: DartHit): DartOutcome {
  if (state.phase !== 'playing') {
    return {
      hit,
      busted: false,
      wonLeg: false,
      wonMatch: false,
      visitEnded: false,
      pointsScored: 0,
      callout: '',
    };
  }

  const pIdx = state.currentPlayer;
  const player = activePlayer(state);
  const opp = opponentPlayer(state);

  player.dartsThrown += 1;
  if (hit.ring === 'innerBull') player.bulls += 1;
  state.visitDarts.push(hit);

  let busted = false;
  let wonLeg = false;
  let wonMatch = false;
  let pointsScored = 0;
  let callout = hit.label;

  if (state.mode === '501' || state.mode === '301') {
    const next = player.score - hit.score;
    const invalidDouble = state.doubleOut && (next === 1 || (next === 0 && !hit.isDouble));
    if (next < 0 || invalidDouble) {
      busted = true;
      player.score = state.turnStartScore;
      state.visitTotal = 0;
      callout = 'BUST!';
    } else {
      player.score = next;
      pointsScored = hit.score;
      state.visitTotal += hit.score;
      player.totalPoints += hit.score;
      if (next === 0) {
        wonLeg = true;
        callout = 'GAME SHOT!';
      } else if (state.visitTotal === 180) {
        callout = 'ONE HUNDRED AND EIGHTY!';
      } else if (hit.ring === 'innerBull') {
        callout = 'BULLSEYE!';
      }
    }
  } else if (state.mode === 'cricket') {
    const isCricketNum = CRICKET_NUMBERS.includes(hit.sector as CricketNumber);
    if (isCricketNum && hit.multiplier > 0) {
      const target = hit.sector as CricketNumber;
      const before = player.cricketMarks[target];
      const added = hit.multiplier;
      const after = Math.min(3, before + added);
      const overflow = Math.max(0, before + added - 3);
      player.cricketMarks[target] = after;

      if (overflow > 0 && (!opp || opp.cricketMarks[target] < 3)) {
        const val = target === 25 ? 25 : target;
        pointsScored = overflow * val;
        player.score += pointsScored;
        state.visitTotal += pointsScored;
        player.totalPoints += pointsScored;
      }

      const closedNow = before < 3 && after === 3;
      callout = closedNow
        ? `Closed ${target === 25 ? 'Bull' : target}!`
        : pointsScored > 0
          ? `${hit.label} (+${pointsScored})`
          : hit.label;

      if (allCricketClosed(player) && (!opp || player.score >= opp.score)) {
        wonLeg = true;
        callout = 'CRICKET WIN!';
      }
    } else {
      callout = hit.bouncedOut ? 'Bounce!' : 'No mark';
    }
  } else if (state.mode === 'clock') {
    const target = player.clockTarget;
    const matched =
      target <= 20
        ? hit.sector === target && hit.multiplier > 0
        : hit.ring === 'innerBull' || hit.ring === 'outerBull';
    if (matched) {
      player.clockTarget += 1;
      player.score = player.clockTarget - 1;
      pointsScored = 1;
      state.visitTotal += 1;
      player.totalPoints += 1;
      if (player.clockTarget > 21) {
        wonLeg = true;
        callout = 'CLOCK CLEARED!';
      } else {
        callout = target <= 20 ? `Hit ${target}! Next: ${player.clockTarget <= 20 ? player.clockTarget : 'Bull'}` : 'Bull!';
      }
    } else {
      callout = hit.bouncedOut ? 'Bounce!' : `Need ${target <= 20 ? target : 'Bull'}`;
    }
  }

  let visitEnded = false;
  if (wonLeg) {
    player.legsWon += 1;
    if (state.visitTotal > player.highestVisit) player.highestVisit = state.visitTotal;
    if (state.visitTotal === 180) player.ton80s += 1;
    if (player.legsWon >= state.legsToWin) {
      state.phase = 'matchOver';
      state.winner = pIdx;
      wonMatch = true;
    } else {
      state.phase = 'legOver';
    }
    visitEnded = true;
  } else if (busted || state.dartsLeftInVisit === 1) {
    advanceVisit(state);
    visitEnded = true;
  } else {
    state.dartsLeftInVisit = (state.dartsLeftInVisit - 1) as 1 | 2;
  }

  return {
    hit,
    busted,
    wonLeg,
    wonMatch,
    visitEnded,
    pointsScored,
    callout,
  };
}

/** 3-dart scoring average for a player in 501/301. */
export function threeDartAverage(p: DartsPlayerState): number {
  if (p.dartsThrown <= 0) return 0;
  return (p.totalPoints / p.dartsThrown) * 3;
}

// ---------------------------------------------------------------------------
// Smart Human-Like Blue Lantern Club AI
// ---------------------------------------------------------------------------

export interface AiDartPlan {
  targetLabel: string;
  aimX: number;
  aimY: number;
  scatterX: number;
  scatterY: number;
  speed: number;
}

/**
 * Choose an intelligent target bed & realistic human scatter for a Blue Lantern regular.
 * `errorSpread` comes directly from `ClubRegular.errorSpread` (1.0 Junie .. 0.14 Deacon).
 */
export function planAiDartThrow(
  state: DartsMatchState,
  errorSpread: number,
  nerve = 0.5,
  rng: () => number = Math.random,
): AiDartPlan {
  const player = activePlayer(state);
  const opp = opponentPlayer(state);
  let targetLabel = 'T20';
  let pt = targetPointForBed(20, 3);

  if (state.mode === '501' || state.mode === '301') {
    const checkout = suggestCheckout(player.score, state.dartsLeftInVisit, state.doubleOut);
    if (checkout && checkout.length > 0) {
      targetLabel = checkout[0];
      const parsed = parseBedLabel(targetLabel);
      if (parsed) pt = targetPointForBed(parsed.sector, parsed.multiplier);
    } else if (state.doubleOut && player.score <= 98 && player.score > 40 && player.score % 2 === 1) {
      // Smart setup to leave an even favorite double (D20 or D16)
      const leave = player.score - 40;
      if (leave >= 1 && leave <= 20) {
        targetLabel = String(leave);
        pt = targetPointForBed(leave, 1);
      } else {
        targetLabel = 'T19';
        pt = targetPointForBed(19, 3);
      }
    } else {
      // High-nerve regulars occasionally switch to T19 on the 3rd dart if T20 already crowded
      const crowdedT20 = state.visitDarts.filter((d) => d.label === 'T20').length >= 2;
      if (crowdedT20 && nerve < 0.65) {
        targetLabel = 'T19';
        pt = targetPointForBed(19, 3);
      } else {
        targetLabel = 'T20';
        pt = targetPointForBed(20, 3);
      }
    }
  } else if (state.mode === 'cricket') {
    // If opponent is ahead on points and we have an open number they haven't closed, score on it!
    const needPoints = opp !== null && player.score < opp.score;
    let picked: CricketNumber | null = null;
    if (needPoints && opp) {
      picked =
        CRICKET_NUMBERS.find((n) => player.cricketMarks[n] >= 3 && opp.cricketMarks[n] < 3) ?? null;
    }
    if (!picked) {
      picked = CRICKET_NUMBERS.find((n) => player.cricketMarks[n] < 3) ?? null;
    }
    if (!picked && opp) {
      picked = CRICKET_NUMBERS.find((n) => opp.cricketMarks[n] < 3) ?? 20;
    }
    const num = picked ?? 20;
    if (num === 25) {
      targetLabel = 'Bull';
      pt = targetPointForBed(25, 2);
    } else {
      targetLabel = `T${num}`;
      pt = targetPointForBed(num, 3);
    }
  } else if (state.mode === 'clock') {
    if (player.clockTarget <= 20) {
      targetLabel = String(player.clockTarget);
      pt = targetPointForBed(player.clockTarget, 1);
    } else {
      targetLabel = 'Bull';
      pt = targetPointForBed(25, 2);
    }
  }

  // Human Gaussian hand dispersion scaled smoothly by ClubRegular.errorSpread
  // Junie (1.0) -> ~34 mm sigma; Otis (0.62) -> ~21 mm; Carmen (0.34) -> ~12 mm; Deacon (0.14) -> ~5.8 mm
  const sigma = 0.0028 + Math.max(0.05, errorSpread) * 0.031;
  const scatterX = sampleGaussian(rng) * sigma;
  const scatterY = sampleGaussian(rng) * sigma * 1.08;
  const speed = BOARD_SPEC.defaultSpeed + sampleGaussian(rng) * 0.45;

  return {
    targetLabel,
    aimX: pt.x,
    aimY: pt.y,
    scatterX,
    scatterY,
    speed,
  };
}
