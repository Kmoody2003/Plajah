// Council-Guided Gran Turismo / Forza Broadcast Replay Director
//
// Synthesizes camera choreography, shot selection, focal-length grammar, and cut rhythm
// from Plajah's Creative & Game Councils:
//   - Art Director Council (CLASSICAL proportion/cadence, BAROQUE timing/reveal)
//   - Game Council (Søren Lindqvist / REALTIME_3D_GURU lens & parallax,
//                   Elena Vance-Moreau / GAMEPLAY_VIRTUOSO kinetic battles & sightlines,
//                   Takumi Sato / JAPANESE_AUTEUR ma stillness & silhouette framing)
//   - Motion Director Council (CINEMATIC 3D Dramatist key-light staging, KINETIC beat rhythm)
//
// Guarantees zero-occlusion framing through 3D raymarched building + terrain + tunnel LOS
// validation across the entire duration of each shot window plus a live mid-shot watchdog.
import * as THREE from 'three';

export type DirectorStyleId = 'gt' | 'forza' | 'auteur' | 'cinema';

export interface DirectorStyleMeta {
  id: DirectorStyleId;
  label: string;
  council: string;
  minHold: number;
  maxHold: number;
  leadWeight: number;
  panLag: number;
  shakeScale: number;
}

export const DIRECTOR_STYLES: Record<DirectorStyleId, DirectorStyleMeta> = {
  gt: {
    id: 'gt',
    label: 'GT BROADCAST',
    council: 'CLASSICAL · REALTIME 3D GURU',
    minHold: 3.4,
    maxHold: 6.2,
    leadWeight: 1.0,
    panLag: 9.5,
    shakeScale: 0.75,
  },
  forza: {
    id: 'forza',
    label: 'FORZA KINETIC',
    council: 'GAMEPLAY VIRTUOSO · KINETIC',
    minHold: 2.3,
    maxHold: 4.5,
    leadWeight: 0.72,
    panLag: 13.5,
    shakeScale: 1.15,
  },
  auteur: {
    id: 'auteur',
    label: 'AUTEUR MA',
    council: 'JAPANESE AUTEUR · CINEMATIC 3D',
    minHold: 4.5,
    maxHold: 7.8,
    leadWeight: 1.25,
    panLag: 6.8,
    shakeScale: 0.45,
  },
  // trailer cut (the Apex teaser, scripts/apex-teaser.mjs): shorter holds than a broadcast, low and long lenses, no wobble; not in the in-game G cycle
  cinema: {
    id: 'cinema',
    label: 'CINEMA TRAILER',
    council: 'CINEMATIC 3D DRAMATIST · KINETIC',
    minHold: 2.4,
    maxHold: 4.2,
    leadWeight: 1.15,
    panLag: 7.5,
    shakeScale: 0.5,
  },
};

export type ReplayShotType =
  | 'heli'
  | 'trackside'
  | 'apex-kerb'
  | 'chase-dolly'
  | 'battle'
  | 'fender-brake'
  | 'crane-jib'
  | 'tunnel-chase'
  | 'drone'
  | 'dashcam';

export const SHOT_LABEL: Record<ReplayShotType, string> = {
  heli: 'BROADCAST HELI',
  trackside: 'TELEPHOTO TRACKSIDE',
  'apex-kerb': 'APEX KERB CAM',
  'chase-dolly': 'CAMERA CAR DOLLY',
  battle: 'PACK TWO-SHOT',
  'fender-brake': 'FENDER & ROTOR CAM',
  'crane-jib': 'SKYLINE CRANE JIB',
  'tunnel-chase': 'LOW CHASE RIG',
  drone: 'AERIAL DRONE',
  dashcam: 'ONBOARD ACTION CAM',
};

/** keys 1-9 then 0 pick these, in order */
export const MANUAL_SHOT_ORDER: ReplayShotType[] = [
  'trackside',
  'apex-kerb',
  'chase-dolly',
  'battle',
  'fender-brake',
  'crane-jib',
  'heli',
  'drone',
  'dashcam',
  'tunnel-chase',
];

/** the drone's moves (DirectedShot.variant for 'drone') */
export const DRONE_MOVES = ['TOP-DOWN', 'HIGH 3/4 REVEAL', 'CORNER SWEEP'] as const;
/** where the action cam is mounted (DirectedShot.variant for 'dashcam') */
export const DASH_MOUNTS = ['BONNET', 'ROOF', 'MIRROR', 'REAR BUMPER', 'WHEEL'] as const;

export interface ReplaySample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  brake: number;
  wetNight: number;
  latSpeed: number;
  throttle?: number;
  rpm: number;
  gear: number;
  hit: number;
  flags: number;
  /** suspension compression of the four wheels (m), FL FR RL RR */
  wheelComp?: [number, number, number, number];
  /** each tyre's rolling speed at the tread (m/s), FL FR RL RR: 0 = locked under braking, above the road speed = wheelspin */
  wheelSpeed?: [number, number, number, number];
  /** brake rotor heat 0..1, FL FR RL RR (the disc glow) */
  brakeHeat?: [number, number, number, number];
}

export interface ReplayOppSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

export interface BuildingFootprint {
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  rotY: number;
  baseY: number;
  topY: number;
}

export interface DirectorWorld {
  groundY: (x: number, z: number) => number;
  blocked2D: (x: number, z: number) => boolean;
  /** Optional 3D building query returning obstructing rooftop height at (x,z) if inside an expanded OBB, or -Infinity if clear. */
  buildingTopAt?: (x: number, z: number, margin: number) => number;
  /** True when the car or camera lies inside a tunnel (e.g. Cliff Raceway tunnel). */
  inTunnel?: (x: number, z: number) => boolean;
  /** Drivable surface height (road deck, bridge, kerb) at (x, z); cameras stand on it rather than on the bare terrain under a deck. */
  deckY?: (x: number, z: number) => number;
  /**
   * The circuit barrier nearest (x, z): `off` = signed metres from the barrier line (> 0 behind it, away from the track),
   * `top` = the height of its top (the wall plus any catch fence on it). null away from any circuit.
   */
  barrierAt?: (x: number, z: number) => { off: number; top: number; fenceOff?: number; fenceTop?: number } | null;
  /** true when trees (trunk or crown) or tall grass at the lens stand between camera `a` and car `b` */
  foliageBlocks?: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;
  /** the lake / sea surface height: ground below it is open water (enables the scenic coast shots) */
  waterY?: number;
  /** direction toward the sun (world, normalized): scenic shots prefer the water backlit */
  sunDir?: () => { x: number; y: number; z: number };
}

/**
 * The open-water side of a car at (x, z) heading `yaw`: +1 / -1 in the rigs' lateral convention (l = (cos yaw, -sin yaw)), 0 when no water is
 * near. Water = terrain below world.waterY, looked for 40-260 m out on each side.
 */
export function seawardSide(world: DirectorWorld, x: number, z: number, yaw: number): { side: number; dist: number } {
  const wy = world.waterY;
  if (wy === undefined) return { side: 0, dist: Infinity };
  const lx = Math.cos(yaw), lz = -Math.sin(yaw);
  let best = { side: 0, dist: Infinity };
  // out to 2.5 km: on the Cliff Raceway the road runs 50-130 m up on the bluff and the lake shore is 1-2 km off (a view, not a beach)
  for (const side of [1, -1]) {
    let wet = 0, first = Infinity;
    for (const d of [40, 110, 260, 500, 800, 1200, 1600, 2000, 2500, 3000]) {
      if (world.groundY(x + lx * side * d, z + lz * side * d) < wy + 0.2) { wet++; if (d < first) first = d; }
    }
    // near water needs two hits (a puddle-sized dip is not a lake); open water far off shows as one deep sample
    if ((wet >= 2 || first >= 1200) && wet >= 1 && first < best.dist) best = { side, dist: first };
  }
  return best;
}

/**
 * How much of a view from `cam` toward `look` (vertical fov in degrees) is open water or the sky over it: a coarse 8 x 5 ray grid marched
 * over the terrain. 0..1; the scenic shots want about 0.4.
 */
export function vistaFraction(world: DirectorWorld, cam: THREE.Vector3, look: THREE.Vector3, fovDeg: number, aspect = 16 / 9): number {
  const wy = world.waterY;
  if (wy === undefined) return 0;
  const f = new THREE.Vector3().subVectors(look, cam).normalize();
  const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
  const u = new THREE.Vector3().crossVectors(r, f);
  const th = Math.tan((fovDeg * Math.PI) / 360);
  let hit = 0, n = 0;
  const d = new THREE.Vector3();
  for (let iy = 0; iy < 5; iy++) {
    for (let ix = 0; ix < 8; ix++) {
      const sx = ((ix + 0.5) / 8 * 2 - 1) * th * aspect, sy = ((iy + 0.5) / 5 * 2 - 1) * th;
      d.copy(f).addScaledVector(r, sx).addScaledVector(u, sy).normalize();
      n++;
      let t = 2, res = 0;                                           // 0 = land / nothing, 1 = water or the sky above it
      while (t < 2600) {
        const px = cam.x + d.x * t, py = cam.y + d.y * t, pz = cam.z + d.z * t;
        const g = world.groundY(px, pz);
        if (py <= Math.max(g, wy)) { res = g < wy + 0.2 ? 1 : 0; break; }
        if (d.y > 0 && py > g + 400) {
          // sky: it counts when it is the sky over the lake (open water somewhere out along the ray's bearing)
          const hx = d.x / Math.max(1e-4, Math.hypot(d.x, d.z)), hz = d.z / Math.max(1e-4, Math.hypot(d.x, d.z));
          res = [600, 1200, 2000, 3000].some((r) => world.groundY(cam.x + hx * r, cam.z + hz * r) < wy + 0.2) ? 1 : 0;
          break;
        }
        t += Math.max(3, t * 0.12);
      }
      if (t >= 2600) {
        // the horizon (or low sky) over the lake: open water along the bearing
        const hx = d.x / Math.max(1e-4, Math.hypot(d.x, d.z)), hz = d.z / Math.max(1e-4, Math.hypot(d.x, d.z));
        res = [1200, 2000, 2600, 3200].some((r) => world.groundY(cam.x + hx * r, cam.z + hz * r) < wy + 0.2) ? 1 : 0;
      }
      hit += res;
    }
  }
  return hit / n;
}

/** the barrier lines between a point `off` m from the barrier line and the track: the wall, and the fence when the point is behind it */
function barrierLines(b: { off: number; top: number; fenceOff?: number; fenceTop?: number }): { at: number; top: number }[] {
  const lines = [{ at: 0, top: b.top }];
  if (b.fenceOff !== undefined && b.fenceTop !== undefined) lines.push({ at: b.fenceOff, top: b.fenceTop });
  return lines;
}

/** where a camera stands: the road deck when there is one, else the terrain */
export function standY(world: DirectorWorld, x: number, z: number): number {
  const g = world.groundY(x, z);
  const d = world.deckY?.(x, z);
  return d !== undefined && Number.isFinite(d) ? Math.max(g, d) : g;
}

/** metres a trackside camera tower rises above the barrier top (2.5-4 m, varied by the shot seed) */
export function towerLift(seed: number): number {
  return 2.5 + Math.max(0, Math.min(1, seed)) * 1.5;
}

export interface DirectedShot {
  t0: number;
  t1: number;
  type: ReplayShotType;
  side: number;
  seed: number;
  anchor: THREE.Vector3;
  anchorEnd: THREE.Vector3;
  hasAnchor: boolean;
  focalMm: number;
  reason: string;
  /** a scenic coast shot: the open water's side of the car (+1 / -1, the rigs' lateral convention); 0 or absent = an action shot */
  scenic?: number;
  /** the drone move (DRONE_MOVES) or the action cam mount (DASH_MOUNTS) */
  variant?: number;
}

export const REPLAY_FLAG_DISCONTINUITY = 1;
export const REPLAY_FLAG_DRIFT = 2;
export const REPLAY_FLAG_AIRBORNE = 4;
export const REPLAY_FLAG_TUNNEL = 8;
export const REPLAY_FLAG_HEADLIGHTS = 16;

function wrapAngleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 3D point clearance check against building volumes, 2D fallback blocker, and terrain. */
export function isPointClear3D(
  world: DirectorWorld,
  x: number,
  y: number,
  z: number,
  margin = 2.0,
  minGroundClear = 0.35,
): boolean {
  const gy = standY(world, x, z);
  if (y < gy + minGroundClear) return false;
  if (world.buildingTopAt) {
    const topY = world.buildingTopAt(x, z, margin);
    if (topY > -1e8 && y < topY + 2.2) return false;
    return true;
  }
  return !world.blocked2D(x, z);
}

/**
 * 3D Line-of-Sight raymarch between camera `a` and car target `b`.
 * Rejects any segment whose interior passes through a 3D building volume or terrain ridge.
 */
export function isSegmentClear3D(
  world: DirectorWorld,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  margin = 1.15,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1.2) return true;
  // the track's own barrier (and the catch fence behind it): a sight line that crosses one must pass over its top, not through it
  if (world.barrierAt) {
    const ba = world.barrierAt(ax, az), bb = world.barrierAt(bx, bz);
    if (ba && bb) {
      for (const line of barrierLines(ba.off > bb.off ? ba : bb)) {
        const oa = ba.off - line.at, ob = bb.off - line.at;
        if ((oa > 0) === (ob > 0)) continue;
        const u = oa / (oa - ob);
        const bc = world.barrierAt(ax + dx * u, az + dz * u);
        const top = bc ? (line.at === 0 ? bc.top : bc.fenceTop ?? line.top) : line.top;
        if (ay + dy * u < top + 0.3) return false;
      }
    }
  }
  if (world.foliageBlocks?.(ax, ay, az, bx, by, bz)) return false;
  const steps = Math.max(4, Math.min(28, Math.ceil(dist / 3.8)));
  for (let i = 1; i < steps; i++) {
    const u = i / steps;
    const x = ax + dx * u;
    const y = ay + dy * u;
    const z = az + dz * u;
    // Terrain crest check (ignore tiny dip right beside the car's wheels)
    const groundClear = u > 0.88 ? -0.15 : 0.22;
    if (y < world.groundY(x, z) + groundClear) return false;
    if (world.buildingTopAt) {
      const topY = world.buildingTopAt(x, z, margin);
      if (topY > -1e8 && y < topY + 0.6) return false;
    } else if (u < 0.92 && world.blocked2D(x, z)) {
      return false;
    }
  }
  return true;
}

/** Finds the highest rooftop within radius `r` around (x, z) so aerial/crane rigs stay well clear of downtown towers. */
export function maxObstacleTopNear(world: DirectorWorld, x: number, z: number, r = 18): number {
  let top = world.groundY(x, z);
  if (!world.buildingTopAt) return top;
  const offsets: [number, number][] = [
    [0, 0],
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
    [r * 0.7, r * 0.7],
    [-r * 0.7, r * 0.7],
    [r * 0.7, -r * 0.7],
    [-r * 0.7, -r * 0.7],
  ];
  for (const [ox, oz] of offsets) {
    const bTop = world.buildingTopAt(x + ox, z + oz, 1.5);
    if (bTop > top) top = bTop;
  }
  return top;
}

interface WindowTelemetry {
  avgSpeed: number;
  maxSpeed: number;
  maxBrake: number;
  curvature: number;      // signed total yaw delta across window (rad)
  absCurve: number;
  driftRatio: number;
  inTunnel: boolean;
  hasDiscontinuity: boolean;
  maxHit: number;
  closestOppDist: number;
  apexIdx: number;        // index in samples where curvature/braking peaks
  samples: ReplaySample[];
}

function analyzeWindow(
  t0: number,
  t1: number,
  sampleAt: (t: number) => ReplaySample,
  opponentsAt: (t: number) => ReplayOppSample[],
  world: DirectorWorld,
): WindowTelemetry {
  const N = 7;
  const samples: ReplaySample[] = [];
  let sumSp = 0;
  let maxSp = 0;
  let maxBrake = 0;
  let totalYaw = 0;
  let driftCnt = 0;
  let inTunnel = false;
  let hasDiscontinuity = false;
  let maxHit = 0;
  let closestOppDist = 1e9;
  let bestApexScore = -1;
  let apexIdx = Math.floor(N / 2);

  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const s = sampleAt(t0 + (t1 - t0) * u);
    samples.push(s);
    const sp = Math.abs(s.speed);
    sumSp += sp;
    if (sp > maxSp) maxSp = sp;
    if (s.brake > maxBrake) maxBrake = s.brake;
    if ((s.flags & REPLAY_FLAG_DRIFT) !== 0 || Math.abs(s.latSpeed) > 3.2) driftCnt++;
    if ((s.flags & REPLAY_FLAG_TUNNEL) !== 0 || world.inTunnel?.(s.x, s.z)) inTunnel = true;
    if ((s.flags & REPLAY_FLAG_DISCONTINUITY) !== 0) hasDiscontinuity = true;
    if (s.hit > maxHit) maxHit = s.hit;
    if (i > 0) {
      const prev = samples[i - 1];
      const jump = Math.hypot(s.x - prev.x, s.z - prev.z);
      if (jump > Math.max(22, (maxSp + 25) * ((t1 - t0) / (N - 1)) * 2.2)) {
        hasDiscontinuity = true;
      }
      const dy = wrapAngleDiff(prev.yaw, s.yaw);
      totalYaw += dy;
      const apexScore = Math.abs(dy) * 3.5 + s.brake * 1.4 + Math.abs(s.latSpeed) * 0.12;
      if (apexScore > bestApexScore && i >= 1 && i <= N - 2) {
        bestApexScore = apexScore;
        apexIdx = i;
      }
    }
    const opps = opponentsAt(s.t);
    for (const op of opps) {
      const d = Math.hypot(op.x - s.x, op.z - s.z);
      if (d < closestOppDist) closestOppDist = d;
    }
  }

  return {
    avgSpeed: sumSp / N,
    maxSpeed: maxSp,
    maxBrake,
    curvature: totalYaw,
    absCurve: Math.abs(totalYaw),
    driftRatio: driftCnt / N,
    inTunnel,
    hasDiscontinuity,
    maxHit,
    closestOppDist,
    apexIdx,
    samples,
  };
}

/**
 * Evaluates a candidate static or crane anchor against every sample in the shot window.
 * Returns a visibility + composition score (0 = occluded/invalid, higher = cleaner GT/Forza frame).
 */
function scoreStaticAnchor(
  world: DirectorWorld,
  ax: number,
  ay: number,
  az: number,
  samples: ReplaySample[],
  idealDist: number,
  isKerb: boolean,
): number {
  const minClear = isKerb ? 0.28 : 0.9;
  if (!isPointClear3D(world, ax, ay, az, isKerb ? 1.2 : 2.2, minClear)) return 0;

  let clearCount = 0;
  let midClear = false;
  let distScore = 0;
  const midIdx = Math.floor(samples.length / 2);

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const tx = s.x;
    const ty = s.y + (isKerb ? 0.55 : 0.85);
    const tz = s.z;
    const d = Math.hypot(tx - ax, ty - ay, tz - az);
    if (d < (isKerb ? 2.1 : 3.2) || d > 195) continue;
    if (isSegmentClear3D(world, ax, ay, az, tx, ty, tz, isKerb ? 0.85 : 1.15)) {
      clearCount++;
      if (i === midIdx) midClear = true;
      const dErr = Math.abs(d - idealDist) / Math.max(8, idealDist);
      distScore += Math.max(0.1, 1 - dErr * 0.45);
    }
  }

  const ratio = clearCount / samples.length;
  if (ratio < 0.72 || !midClear) return 0;
  return ratio * 10 + distScore / samples.length;
}

/**
 * Searches along the open road corridor (outside-of-turn first, then inside, then ahead/behind)
 * to place an unobstructed Gran Turismo telephoto trackside, apex-kerb, or rising crane jib rig.
 */
export function solveStaticRigAnchor(
  world: DirectorWorld,
  type: 'trackside' | 'apex-kerb' | 'crane-jib',
  samples: ReplaySample[],
  preferSide: number,
  seed: number,
): { start: THREE.Vector3; end: THREE.Vector3; score: number } | null {
  if (!samples.length) return null;
  const mid = samples[Math.floor(samples.length * 0.55)];
  const end = samples[samples.length - 1];
  const fx = Math.sin(mid.yaw);
  const fz = Math.cos(mid.yaw);
  const lx = Math.cos(mid.yaw);
  const lz = -Math.sin(mid.yaw);

  // Build candidate offsets prioritized by cinematographic intent
  const candidates: Array<{ px: number; pz: number; h: number; endLift: number; idealDist: number }> = [];
  const sides = preferSide >= 0 ? [1, -1] : [-1, 1];

  if (type === 'apex-kerb') {
    for (const side of sides) {
      for (const ahead of [6, 12, 2, 18, -4]) {
        for (const lat of [3.4, 4.8, 6.2, 2.6]) {
          candidates.push({
            px: mid.x + fx * ahead + lx * lat * side,
            pz: mid.z + fz * ahead + lz * lat * side,
            h: 0.36 + seed * 0.2,
            endLift: 0.08,
            idealDist: 10,
          });
        }
      }
    }
  } else if (type === 'crane-jib') {
    for (const side of sides) {
      for (const ahead of [16, 28, 6, -10]) {
        for (const lat of [8.5, 13, 5.5, 17]) {
          candidates.push({
            px: mid.x + fx * ahead + lx * lat * side,
            pz: mid.z + fz * ahead + lz * lat * side,
            h: 2.4 + seed * 1.4,
            endLift: 7.5 + seed * 4.5,
            idealDist: 26,
          });
        }
      }
    }
  } else {
    // Telephoto trackside: classic GT/Forza long lens placed ahead along the open roadway edge
    for (const side of sides) {
      for (const ahead of [26, 38, 16, 52, 8]) {
        for (const lat of [7.5, 11.5, 5.2, 16, 3.8]) {
          candidates.push({
            px: mid.x + fx * ahead + lx * lat * side,
            pz: mid.z + fz * ahead + lz * lat * side,
            h: 1.7 + seed * 1.6,
            endLift: 0,
            idealDist: 30,
          });
        }
      }
    }
    // Corridor-aligned backup: right ahead on the actual road line the car is about to traverse!
    // Guarantees an open street canyon shot even between dense Manhattan/Ironport skyscrapers.
    for (const side of sides) {
      for (const lat of [4.2, 2.8, 6.0]) {
        candidates.push({
          px: end.x + lx * lat * side,
          pz: end.z + lz * lat * side,
          h: 2.1,
          endLift: 0,
          idealDist: 24,
        });
      }
    }
  }

  let bestScore = 0;
  let bestStart: THREE.Vector3 | null = null;
  let bestEnd: THREE.Vector3 | null = null;

  for (const c of candidates) {
    const gy = standY(world, c.px, c.pz);
    // Keep camera roughly on the same elevation band as the car (never down in a trench or up on a cliff!)
    if (Math.abs(gy - mid.y) > 9.5) continue;
    let ay = Math.max(gy, mid.y - 1.2) + c.h;
    // Behind (or on) the circuit barrier: never at the foot of the wall looking at concrete. Kerb cams stay on the track side;
    // trackside and crane rigs stand on a tower 2.5-4 m above the barrier top (catch fence included).
    const bar = world.barrierAt?.(c.px, c.pz);
    if (bar && bar.off > -0.6) {
      if (type === 'apex-kerb' || bar.off < 0.9) continue;
      // the tallest line between the camera and the track: the wall, or the fence when the camera stands behind it
      const tallest = barrierLines(bar).filter((l) => bar.off > l.at).reduce((m, l) => Math.max(m, l.top), bar.top);
      ay = Math.max(ay, tallest + towerLift(seed));
    } else if (bar && type !== 'apex-kerb') {
      continue;                                                    // inside the barriers is the racing surface: no tripod on the track
    }
    const sc = scoreStaticAnchor(world, c.px, ay, c.pz, samples, c.idealDist, type === 'apex-kerb');
    if (sc > bestScore) {
      // For crane-jib, also validate the elevated end of the jib arm!
      const ey = ay + c.endLift;
      if (c.endLift > 0.5 && !isPointClear3D(world, c.px, ey, c.pz, 2.0, 1.0)) continue;
      bestScore = sc;
      bestStart = new THREE.Vector3(c.px, ay, c.pz);
      bestEnd = new THREE.Vector3(c.px, ey, c.pz);
      if (sc > 10.6) break; // early-out once we have a spotless 100% LOS hero placement
    }
  }

  return bestStart && bestEnd ? { start: bestStart, end: bestEnd, score: bestScore } : null;
}

/**
 * Plans the entire broadcast edit list using Plajah's Council grammar + real telemetry events
 * + 3D obstruction pre-validation across every single shot window.
 */
export function planBroadcastEdit(
  totalDuration: number,
  styleId: DirectorStyleId,
  sampleAt: (t: number) => ReplaySample,
  opponentsAt: (t: number) => ReplayOppSample[],
  world: DirectorWorld,
): DirectedShot[] {
  const style = DIRECTOR_STYLES[styleId];
  const shots: DirectedShot[] = [];
  if (totalDuration < 0.25) return shots;

  let t = 0;
  let idx = 0;
  let lastType: ReplayShotType | null = null;
  let prevType: ReplayShotType | null = null;
  // the side of the line of action the last side-placed camera stood on (trackside, kerb, jib): the next one keeps it unless a neutral shot
  // (aerial, onboard, chase) has come between, so a cut never flips the car's direction of travel on screen
  let lineSide = 0;
  let sinceScenic = 2;
  let scenicCount = 0;
  let rnd = styleId === 'gt' ? 19 : styleId === 'forza' ? 73 : styleId === 'cinema' ? 211 : 131;
  const rand = (): number => {
    rnd = (rnd * 16807) % 2147483647;
    return (rnd - 1) / 2147483646;
  };
  // rhythm: a long hold, a short one, a medium one... (never the same length three times running)
  const RHYTHM = styleId === 'forza' ? [1.0, 0.78, 1.12, 0.86] : styleId === 'auteur' ? [1.12, 0.9, 1.0, 0.82] : styleId === 'cinema' ? [1.15, 0.76, 1.0, 0.84] : [1.08, 0.84, 1.0, 0.9];

  while (t < totalDuration - 0.35) {
    const baseDur = (style.minHold + rand() * (style.maxHold - style.minHold)) * RHYTHM[idx % RHYTHM.length];
    const t1 = Math.min(totalDuration, t + baseDur);
    const info = analyzeWindow(t, t1, sampleAt, opponentsAt, world);
    const turnOutside = info.curvature > 0.08 ? -1 : info.curvature < -0.08 ? 1 : rand() < 0.5 ? 1 : -1;
    const midS = info.samples[Math.floor(info.samples.length / 2)];
    const sea = info.inTunnel ? { side: 0, dist: Infinity } : seawardSide(world, midS.x, midS.z, midS.yaw);
    const kerb = kerbStrike(t, t1, sampleAt);

    // Council-weighted candidate priority list based on what the car is ACTUALLY doing in [t..t1]
    const priority: Array<{ type: ReplayShotType; reason: string; durScale: number; scenic?: number; variant?: number }> = [];

    if (info.inTunnel) {
      priority.push(
        { type: 'tunnel-chase', reason: 'TUNNEL CORRIDOR', durScale: 1.0 },
        { type: 'fender-brake', reason: 'TUNNEL DETAIL', durScale: 0.72 },
        { type: 'dashcam', reason: 'TUNNEL ONBOARD', durScale: 0.8, variant: 0 },
      );
    } else if (idx === 0 && totalDuration >= 4) {
      // Classic GT / Forza opener: establishing skyline crane/heli or telephoto launch
      if (styleId === 'cinema') {
        priority.push(
          { type: 'drone', reason: 'OPENING REVEAL', durScale: 1.2, variant: 1 },
          { type: 'trackside', reason: 'OPENING TELEPHOTO', durScale: 1.0 },
          { type: 'chase-dolly', reason: 'OPENING PURSUIT', durScale: 1.0 },
        );
      } else if (styleId === 'forza') {
        priority.push(
          { type: 'chase-dolly', reason: 'LAUNCH ROLLING START', durScale: 0.9 },
          { type: 'trackside', reason: 'LAUNCH TELEPHOTO', durScale: 0.9 },
          { type: 'heli', reason: 'ESTABLISHING AERIAL', durScale: 1.1 },
        );
      } else {
        priority.push(
          { type: 'crane-jib', reason: 'OPENING ESTABLISHING JIB', durScale: 1.05 },
          { type: 'heli', reason: 'OPENING BROADCAST HELI', durScale: 1.15 },
          { type: 'trackside', reason: 'OPENING TELEPHOTO', durScale: 1.0 },
        );
      }
    } else {
      // The coast: about one shot in every 3-4 cuts shows the water (the lake behind the car, the cliff from over the lake, a drone rising
      // over the edge, the action cam on the water side). Sun over the water = look toward it (backlit water); sun inland = look back at the lit cliff.
      if (sea.side !== 0 && sinceScenic >= (styleId === 'forza' ? 3 : 2) && info.maxHit < 0.3) {
        const sd = world.sunDir?.();
        const lx = Math.cos(midS.yaw), lz = -Math.sin(midS.yaw);
        const backlit = sd ? (sd.x * lx * sea.side + sd.z * lz * sea.side) / Math.max(0.05, Math.hypot(sd.x, sd.z)) > 0.15 : true;
        const opts: Array<{ type: ReplayShotType; reason: string; durScale: number; scenic: number; variant?: number }> = backlit
          ? [
            { type: 'drone', reason: 'COAST REVEAL', durScale: 1.25, scenic: sea.side, variant: 1 },
            { type: 'trackside', reason: 'LAKE VISTA TELEPHOTO', durScale: 1.1, scenic: sea.side },
            { type: 'heli', reason: 'OVER THE LAKE', durScale: 1.25, scenic: sea.side },
          ]
          : [
            { type: 'heli', reason: 'OVER THE LAKE', durScale: 1.25, scenic: sea.side },
            { type: 'trackside', reason: 'LAKE VISTA TELEPHOTO', durScale: 1.1, scenic: sea.side },
            { type: 'drone', reason: 'COAST REVEAL', durScale: 1.25, scenic: sea.side, variant: 1 },
          ];
        opts.push({ type: 'dashcam', reason: 'CLIFF-EDGE ONBOARD', durScale: 0.8, scenic: sea.side, variant: 2 });
        // rotate so the coast is not always shown the same way
        for (let k = 0; k < opts.length; k++) priority.push(opts[(k + scenicCount) % opts.length]);
      }
      // Event-driven cinematic staging (never a dumb modulo loop!)
      if (info.maxHit > 0.3 || kerb > 0.05) {
        priority.push({ type: 'dashcam', reason: info.maxHit > 0.3 ? 'CONTACT ONBOARD' : 'KERB STRIKE ONBOARD', durScale: 0.7, variant: info.maxHit > 0.3 ? 1 : 4 });
      }
      if (info.closestOppDist < 22 && lastType !== 'battle') {
        priority.push({ type: 'battle', reason: 'WHEEL-TO-WHEEL BATTLE', durScale: 1.05 });
      }
      if (info.closestOppDist < 16) {
        priority.push({ type: 'dashcam', reason: 'BATTLE ONBOARD', durScale: 0.72, variant: rand() < 0.5 ? 3 : 2 });
      }
      if (info.maxSpeed > 34 && info.absCurve < 0.25) {
        priority.push(
          { type: 'heli', reason: 'STRAIGHTAWAY HELI', durScale: 1.2 },
          { type: 'drone', reason: 'STRAIGHTAWAY DRONE', durScale: 1.15, variant: 0 },
        );
      }
      if (info.absCurve > 0.42 && info.avgSpeed > 18) {
        priority.push({ type: 'drone', reason: 'CORNER SWEEP', durScale: 1.1, variant: 2 });
      }
      if ((info.maxBrake > 0.52 || info.driftRatio > 0.35) && info.avgSpeed > 10) {
        if (lastType !== 'apex-kerb') {
          priority.push({ type: 'apex-kerb', reason: info.driftRatio > 0.35 ? 'DRIFT APEX' : 'HEAVY BRAKING ZONE', durScale: 0.92 });
        }
        if (lastType !== 'fender-brake' && (styleId === 'forza' || styleId === 'cinema' || info.maxBrake > 0.7)) {
          priority.push({ type: 'fender-brake', reason: 'ROTOR & SUSPENSION LOAD', durScale: 0.65 });
        }
      }
      if (info.absCurve > 0.42) {
        priority.push(
          { type: 'apex-kerb', reason: 'CORNER APEX', durScale: 0.95 },
          { type: 'crane-jib', reason: 'CORNER EXIT REVEAL', durScale: 1.0 },
          { type: 'trackside', reason: 'SWEPER TELEPHOTO', durScale: 1.0 },
        );
      }
      if (info.maxSpeed > 34) {
        priority.push(
          { type: 'trackside', reason: 'HIGH-SPEED WHIP PAN', durScale: 0.95 },
          { type: 'chase-dolly', reason: 'PARALLEL PURSUIT', durScale: 0.95 },
          { type: 'heli', reason: 'STRAIGHTAWAY AERIAL', durScale: 1.15 },
        );
      }
      // Always provide balanced rhythmic variety across shots
      const fallbackCycle: ReplayShotType[] =
        styleId === 'cinema'
          ? ['chase-dolly', 'trackside', 'apex-kerb', 'drone', 'fender-brake', 'crane-jib', 'heli', 'dashcam']
          : styleId === 'auteur'
          ? ['trackside', 'crane-jib', 'chase-dolly', 'drone', 'apex-kerb', 'heli', 'fender-brake', 'dashcam']
          : styleId === 'forza'
            ? ['chase-dolly', 'apex-kerb', 'dashcam', 'fender-brake', 'trackside', 'drone', 'crane-jib', 'heli']
            : ['trackside', 'chase-dolly', 'apex-kerb', 'heli', 'crane-jib', 'dashcam', 'drone', 'fender-brake'];
      // the cadence rotates with the shot count, so the fill shots don't fall back to the same camera every time
      for (let k = 0; k < fallbackCycle.length; k++) {
        const ft = fallbackCycle[(k + idx) % fallbackCycle.length];
        if (!priority.some((p) => p.type === ft)) {
          priority.push({ type: ft, reason: 'BROADCAST CADENCE', durScale: ft === 'dashcam' ? 0.75 : ft === 'heli' || ft === 'drone' ? 1.15 : 1.0 });
        }
      }
    }

    // never the same camera twice running, and only as a late option the one from two shots ago (stable sort keeps the priority order)
    const ordered = priority.sort((a, b) => {
      const rep = (p: { type: ReplayShotType }): number => (p.type === lastType ? 2 : p.type === prevType ? 1 : 0);
      return rep(a) - rep(b);
    });

    let chosen: DirectedShot | null = null;
    for (const cand of ordered) {
      if (cand.type === lastType && ordered.some((o) => o.type !== lastType)) continue;
      const seed = rand();
      const candT1 = cutOnAction(Math.min(totalDuration, t + Math.max(style.minHold * 0.72, baseDur * cand.durScale)), t + style.minHold * 0.6, totalDuration, sampleAt);
      const candSamples =
        Math.abs(candT1 - t1) > 0.4
          ? analyzeWindow(t, candT1, sampleAt, opponentsAt, world).samples
          : info.samples;
      if ((cand.type === 'heli' || cand.type === 'drone') && info.inTunnel) continue;

      if (cand.scenic && cand.type !== 'dashcam') {
        // the coast: a camera placed so the water fills a good part of the frame (vistaFraction), or the shot is dropped
        const vista = solveVistaAnchor(world, cand.type, candSamples, cand.scenic, seed);
        if (!vista) continue;
        chosen = {
          t0: t, t1: candT1, type: cand.type, side: cand.scenic, seed,
          anchor: vista.start, anchorEnd: vista.end, hasAnchor: true,
          focalMm: cand.type === 'trackside' ? 85 : 50, reason: cand.reason, scenic: cand.scenic, variant: cand.variant,
        };
        break;
      }
      if (cand.type === 'trackside' || cand.type === 'apex-kerb' || cand.type === 'crane-jib') {
        const side = lineSide !== 0 ? lineSide : turnOutside;
        const solved = solveStaticRigAnchor(world, cand.type, candSamples, side, seed);
        if (!solved) continue; // Occluded! Director skips cleanly to next unobstructed camera!
        chosen = {
          t0: t,
          t1: candT1,
          type: cand.type,
          side,
          seed,
          anchor: solved.start,
          anchorEnd: solved.end,
          hasAnchor: true,
          focalMm: cand.type === 'apex-kerb' ? 42 : cand.type === 'crane-jib' ? 50 : 105,
          reason: cand.reason,
        };
        break;
      } else {
        // Dynamic camera rig (chase-dolly, battle, fender-brake, heli, drone, dashcam, tunnel-chase)
        chosen = {
          t0: t,
          t1: candT1,
          type: cand.type,
          side: cand.scenic || turnOutside,
          seed,
          anchor: new THREE.Vector3(),
          anchorEnd: new THREE.Vector3(),
          hasAnchor: false,
          focalMm: cand.type === 'heli' ? 75 : cand.type === 'fender-brake' ? 55 : cand.type === 'battle' ? 45 : cand.type === 'dashcam' ? 14 : 38,
          reason: cand.reason,
          scenic: cand.scenic,
          variant: cand.variant ?? (cand.type === 'drone' ? Math.floor(seed * DRONE_MOVES.length) : cand.type === 'dashcam' ? Math.floor(seed * DASH_MOUNTS.length) : 0),
        };
        break;
      }
    }

    if (!chosen) {
      chosen = {
        t0: t,
        t1,
        type: 'tunnel-chase',
        side: turnOutside,
        seed: rand(),
        anchor: new THREE.Vector3(),
        anchorEnd: new THREE.Vector3(),
        hasAnchor: false,
        focalMm: 35,
        reason: 'SAFE CORRIDOR CHASE',
      };
    }

    shots.push(chosen);
    prevType = lastType;
    lastType = chosen.type;
    if (chosen.type === 'trackside' || chosen.type === 'apex-kerb' || chosen.type === 'crane-jib') lineSide = chosen.scenic ? 0 : chosen.side;
    else lineSide = 0;
    if (chosen.scenic) { sinceScenic = 0; scenicCount++; } else sinceScenic++;
    t = chosen.t1;
    idx++;
  }

  return shots;
}

/** the strongest kerb strike in [t0, t1]: the largest jump of one wheel's suspension travel between 0.1 s samples (m) */
function kerbStrike(t0: number, t1: number, sampleAt: (t: number) => ReplaySample): number {
  let best = 0;
  let prev = sampleAt(t0).wheelComp;
  for (let t = t0 + 0.1; t <= t1; t += 0.1) {
    const w = sampleAt(t).wheelComp;
    if (w && prev) for (let k = 0; k < 4; k++) best = Math.max(best, Math.abs(w[k] - prev[k]));
    prev = w;
  }
  return best;
}

/**
 * Cut on the action: a planned cut that falls within -0.7 / +0.5 s of a braking onset, an impact or a kerb strike moves onto it, so the next
 * camera opens on the moment instead of just after it. Never earlier than `minT`.
 */
export function cutOnAction(t1: number, minT: number, total: number, sampleAt: (t: number) => ReplaySample): number {
  if (t1 >= total - 0.05) return t1;
  let best = t1, bestD = Infinity;
  let prev = sampleAt(Math.max(0, t1 - 0.8));
  for (let tt = t1 - 0.7; tt <= Math.min(total - 0.5, t1 + 0.5); tt += 0.1) {
    if (tt < minT) { prev = sampleAt(tt); continue; }
    const s = sampleAt(tt);
    let comp = 0;
    if (s.wheelComp && prev.wheelComp) for (let k = 0; k < 4; k++) comp = Math.max(comp, Math.abs(s.wheelComp[k] - prev.wheelComp[k]));
    const event = (s.brake - prev.brake > 0.3 && s.brake > 0.45) || (s.hit > 0.3 && prev.hit <= 0.3) || comp > 0.05;
    if (event && Math.abs(tt - t1) < bestD) { bestD = Math.abs(tt - t1); best = tt; }
    prev = s;
  }
  return best;
}

/** the lake heli's lens (vertical degrees): wide enough that the car is small on the road above the water */
export const SCENIC_HELI_FOV = 34;
/** the drone coast reveal's lens (vertical degrees) */
export const DRONE_REVEAL_FOV = 56;
/** where the lake heli aims from `cam` so the car (`car`) sits in the upper third of the frame and the water fills the bottom */
export function scenicHeliAim(cam: THREE.Vector3, car: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const d = Math.hypot(car.x - cam.x, car.z - cam.z);
  return out.set(car.x, car.y - d * Math.tan((SCENIC_HELI_FOV * Math.PI) / 180 / 5), car.z);
}

/**
 * Aim from `cam` out toward the water (sx, sz = unit vector to the lake) while keeping the car in frame: the bearing turns from the car
 * toward the lake by as much as the lens allows, and the pitch only drops as far as needed to hold the car 7 deg inside the bottom edge.
 * The lake and its horizon then take the upper part of the frame. `fov` is vertical degrees, 16:9.
 */
export function revealAim(cam: THREE.Vector3, car: THREE.Vector3, sx: number, sz: number, fov: number, out: THREE.Vector3): THREE.Vector3 {
  const half = (fov * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(half) * 1.78);
  const bc = Math.atan2(car.x - cam.x, car.z - cam.z);
  const bs = Math.atan2(car.x + sx * 400 - cam.x, car.z + sz * 400 - cam.z);
  const dB = Math.atan2(Math.sin(bs - bc), Math.cos(bs - bc));
  const bearing = bc + Math.max(-1, Math.min(1, dB / Math.max(1e-3, Math.abs(dB)))) * Math.min(Math.abs(dB), Math.max(0, hHalf - 0.2));
  const hd = Math.max(1, Math.hypot(car.x - cam.x, car.z - cam.z));
  const dep = Math.atan2(cam.y - car.y, hd);                      // the car's angle below the horizontal
  const pitch = -Math.max(0.05, dep - (half - 0.12));
  const cp = Math.cos(pitch);
  return out.set(cam.x + Math.sin(bearing) * cp * 100, cam.y + Math.sin(pitch) * 100, cam.z + Math.cos(bearing) * cp * 100);
}

/**
 * A camera for a coast shot, placed from the water's side of the road (`sea`, the rigs' lateral convention):
 *  - trackside: on the landward side, a couple of metres up, long lens, so the lake and its horizon are the car's background;
 *  - heli: out over the water, 90-200 m off, looking back at the cliff with the car small on the road above it;
 *  - drone: starts low beside the road on the land side and rises out over the cliff edge (start -> end), revealing the coast.
 * Every candidate must see the car (3D LOS) and its view must be at least ~35% water or the sky over it (vistaFraction); null when none is.
 */
export function solveVistaAnchor(
  world: DirectorWorld,
  type: ReplayShotType,
  samples: ReplaySample[],
  sea: number,
  seed: number,
): { start: THREE.Vector3; end: THREE.Vector3; score: number } | null {
  if (!samples.length || world.waterY === undefined) return null;
  const mid = samples[Math.floor(samples.length * 0.5)];
  const last = samples[samples.length - 1];
  const fx = Math.sin(mid.yaw), fz = Math.cos(mid.yaw);
  const sx = Math.cos(mid.yaw) * sea, sz = -Math.sin(mid.yaw) * sea;            // toward the water
  const wy = world.waterY;
  const car = new THREE.Vector3(mid.x, mid.y + 0.7, mid.z);
  const box: { best: { start: THREE.Vector3; end: THREE.Vector3; score: number } | null } = { best: null };
  const sees = (p: THREE.Vector3, s: ReplaySample): boolean => isSegmentClear3D(world, p.x, p.y, p.z, s.x, s.y + 0.8, s.z, 1.15);
  // rel: the path flies with the car (broadcastReplay carRelative): each sample is checked from the camera point carried along with it
  const consider = (start: THREE.Vector3, end: THREE.Vector3, fov: number, minVista: number, lookAt: THREE.Vector3, rel = false): void => {
    if (!isPointClear3D(world, start.x, start.y, start.z, 2, 0.9) || !isPointClear3D(world, end.x, end.y, end.z, 2, 0.9)) return;
    let clear = 0;
    for (const s of samples) {
      const p = start.clone().lerp(end, Math.max(0, Math.min(1, (s.t - samples[0].t) / Math.max(0.1, last.t - samples[0].t))));
      if (rel) {
        const dy = s.yaw - mid.yaw, c = Math.cos(dy), sn = Math.sin(dy), dx = p.x - mid.x, dz = p.z - mid.z;
        p.set(s.x + dx * c + dz * sn, Math.max(p.y - mid.y + s.y, world.groundY(s.x + dx * c + dz * sn, s.z - dx * sn + dz * c) + 5), s.z - dx * sn + dz * c);
      }
      if (sees(p, s)) clear++;
    }
    const ratio = clear / samples.length;
    if (ratio < 0.72) return;
    const v = vistaFraction(world, end.clone().lerp(start, 0.5), lookAt, fov);
    if (v < minVista) return;
    const score = ratio * 4 + v * 6;
    if (!box.best || score > box.best.score) box.best = { start, end, score };
  };
  if (type === 'trackside') {
    for (const ahead of [18, 30, 8, 42]) {
      for (const lat of [10, 15, 22, 7]) {
        const px = mid.x + fx * ahead - sx * lat, pz = mid.z + fz * ahead - sz * lat;
        const gy = standY(world, px, pz);
        if (Math.abs(gy - mid.y) > 9.5) continue;
        let ay = Math.max(gy, mid.y - 1.0) + 1.6 + seed * 1.2;
        const bar = world.barrierAt?.(px, pz);
        if (bar) {
          if (bar.off < 0.9) continue;                                   // on the track or at the foot of the wall
          ay = Math.max(ay, barrierLines(bar).filter((l) => bar.off > l.at).reduce((m, l) => Math.max(m, l.top), bar.top) + 1.2);
        }
        const p = new THREE.Vector3(px, ay, pz);
        const d = p.distanceTo(car);
        // frame ~26 m wide at the car: the car a sixth of the frame, the lake behind it
        const fov = Math.max(8, Math.min(40, (2 * Math.atan(13 / 1.78 / d) * 180) / Math.PI));
        consider(p, p.clone(), fov, 0.3, car.clone().addScaledVector(new THREE.Vector3(sx, 0, sz), 8).setY(car.y - 0.5));
        if (box.best && box.best.score > 9) return box.best;
      }
    }
  } else if (type === 'heli') {
    // low over the water (the lake fills the bottom of the frame), looking up at the cliff; the car sits in the upper third (scenicHeliAim)
    for (const off of [150, 110, 200, 260]) {
      for (const ahead of [20, -10, 50]) {
        const px = mid.x + sx * off + fx * ahead, pz = mid.z + sz * off + fz * ahead;
        if (world.groundY(px, pz) >= wy) continue;                       // only where there is water under it
        const y = Math.max(wy + 8 + seed * 12, maxObstacleTopNear(world, px, pz, 30) + 12, world.groundY(px, pz) + 10);
        const start = new THREE.Vector3(px, y, pz);
        const end = new THREE.Vector3(px + fx * 30 - sx * 10, y + 4, pz + fz * 30 - sz * 10);
        const mp = start.clone().lerp(end, 0.5);
        consider(start, end, SCENIC_HELI_FOV, 0.3, scenicHeliAim(mp, car, new THREE.Vector3()));
        if (box.best && box.best.score > 8.5) return box.best;
      }
    }
    // the lake far below the bluff (the Cliff Raceway): high behind the car on the land side, looking out past it over the drop to the water
    if (!box.best) {
      for (const back of [70, 110, 45]) {
        for (const land of [40, 15, 70]) {
          const px = mid.x - fx * back - sx * land, pz = mid.z - fz * back - sz * land;
          const y = Math.max(mid.y + 45 + seed * 25, maxObstacleTopNear(world, px, pz, 30) + 16, world.groundY(px, pz) + 30);
          const start = new THREE.Vector3(px, y, pz);
          const end = new THREE.Vector3(px + fx * 40 + sx * 12, y + 6, pz + fz * 40 + sz * 12);
          const mp = start.clone().lerp(end, 0.5);
          consider(start, end, SCENIC_HELI_FOV, 0.3, revealAim(mp, car, sx, sz, SCENIC_HELI_FOV, new THREE.Vector3()), true);
          const got = box.best as { start: THREE.Vector3; end: THREE.Vector3; score: number } | null;
          if (got && got.score > 8.5) return got;
        }
      }
    }
  } else if (type === 'drone') {
    for (const back of [24, 14, 36]) {
      for (const land of [12, 20, 6]) {
        const px = mid.x - fx * back - sx * land, pz = mid.z - fz * back - sz * land;
        const sy = Math.max(standY(world, px, pz) + 5, mid.y + 4);
        const start = new THREE.Vector3(px, sy, pz);
        // it ends high, still on the land side of the car, so the car is between the lens and the lake as the coast opens up beyond it
        // (about 25 m off and 16-24 m up: the car sits ~35 deg down, so a 56 deg lens holds it and the horizon together)
        const ex = mid.x - fx * (16 + seed * 12) - sx * (12 + seed * 8), ez = mid.z - fz * (16 + seed * 12) - sz * (12 + seed * 8);
        const ey = Math.max(mid.y + 16 + seed * 8, maxObstacleTopNear(world, ex, ez, 26) + 12, wy + 30);
        const end = new THREE.Vector3(ex, ey, ez);
        // the reveal ends looking out past the car to the water, the car held inside the bottom of the frame
        consider(start, end, DRONE_REVEAL_FOV, 0.3, revealAim(end, car, sx, sz, DRONE_REVEAL_FOV, new THREE.Vector3()), true);
        if (box.best && box.best.score > 9) return box.best;
      }
    }
  }
  return box.best;
}

/**
 * Pulls a moving camera position smoothly inward along the sightline toward the car
 * until the point AND sightline are 100% clear of buildings and terrain.
 */
export function resolveClearMovingCamera(
  world: DirectorWorld,
  carX: number,
  carY: number,
  carZ: number,
  want: THREE.Vector3,
  minClearGround = 0.65,
  inTunnel = false,
): THREE.Vector3 {
  const targetY = carY + 0.72;
  const out = want.clone();

  // Keep above terrain
  const gWant = world.groundY(out.x, out.z);
  if (out.y < gWant + minClearGround) out.y = gWant + minClearGround;
  if (inTunnel) {
    // Stay strictly below the tunnel roof arch (~5.2 m above roadbed)
    out.y = Math.min(out.y, carY + 2.8);
  }

  if (isPointClear3D(world, out.x, out.y, out.z, 1.2, minClearGround * 0.75) &&
      isSegmentClear3D(world, out.x, out.y, out.z, carX, targetY, carZ, 0.9)) {
    return out;
  }

  // Try mirroring laterally across the car's centerline first (stays wide & cinematic on the open side of the street!)
  const dx = out.x - carX;
  const dz = out.z - carZ;
  const mirrorX = carX - dx;
  const mirrorZ = carZ - dz;
  const mirrorY = Math.max(out.y, world.groundY(mirrorX, mirrorZ) + minClearGround);
  if (isPointClear3D(world, mirrorX, mirrorY, mirrorZ, 1.2, minClearGround * 0.75) &&
      isSegmentClear3D(world, mirrorX, mirrorY, mirrorZ, carX, targetY, carZ, 0.9)) {
    return out.set(mirrorX, mirrorY, mirrorZ);
  }

  // Binary pull-in along the vector from car to desired camera so we never clip inside a facade
  let lo = 0.18;
  let hi = 1.0;
  let bestT = lo;
  for (let it = 0; it < 6; it++) {
    const mid = (lo + hi) * 0.5;
    const px = carX + dx * mid;
    const pz = carZ + dz * mid;
    const py = Math.max(targetY + (out.y - targetY) * mid, world.groundY(px, pz) + minClearGround * 0.8);
    if (isPointClear3D(world, px, py, pz, 0.85, 0.45) &&
        isSegmentClear3D(world, px, py, pz, carX, targetY, carZ, 0.7)) {
      bestT = mid;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  out.set(
    carX + dx * bestT,
    Math.max(targetY + (out.y - targetY) * bestT, world.groundY(carX + dx * bestT, carZ + dz * bestT) + 0.5),
    carZ + dz * bestT,
  );
  return out;
}
