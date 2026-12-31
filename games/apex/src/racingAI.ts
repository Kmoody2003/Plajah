import * as THREE from 'three/webgpu';
import type { CarSpec } from './manufacturers';
import { createCarState, type CarInput, type CarState } from './physics';
import { aiAssists, aiLimits, currentDriveModel, stepAiCar, type DriveModelId, type DynAssists } from './vehicleDynamics';
import type { BoxCollider, SurfaceType } from './world';
import type { PlaykitNpuRuntime } from '../../../playkit/platform/npuRuntime';

export interface RacerEntry {
  id: string;
  isPlayer: boolean;
  driverName: string;
  carName: string;
  paintHex: number;
  spec: CarSpec;
  state: CarState;
  splineT: number;
  laneOffset: number;
  targetLaneOffset: number;
  /** the lane it was gridded in: held through the launch so the two columns pull away side by side */
  gridLane: number;
  /** the driver's skill, about 0.88..1.02 (shapes braking points, cornering margin and mistakes; it never caps the car) */
  basePace: number;
  lap: number;
  sector: number;
  bestLapSec: number | null;
  lastLapSec: number | null;
  lapStartTime: number;
  totalProgress: number;
  position: number;
  gapToLeaderSec: number;
  finished: boolean;
  brakeAmt: number;
}

interface SplineSample {
  t: number;
  pos: THREE.Vector3;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  cumLen: number;
}

// ── rival difficulty ─────────────────────────────────────────────────────────────────────────────────────────────
// Every rival drives its own car at that car's real limits. The level sets how close to those limits the drivers go: the share of the
// car's cornering grip they use and of its braking they plan on, from the weakest driver on the grid to the best, and how often they
// make a mistake at a braking zone (chance per braking zone for the weakest driver; the best makes a third as many). `above`: how far past
// the player's car (performance index) the rival cars may go, so the harder levels bring cars from the class above.
export type AiLevel = 'easy' | 'medium' | 'hard' | 'expert';
export interface AiLevelDef { label: string; lat: [number, number]; brake: [number, number]; mistakes: number; above: number }
export const AI_LEVELS: Record<AiLevel, AiLevelDef> = {
  easy: { label: 'Easy', lat: [0.76, 0.84], brake: [0.68, 0.78], mistakes: 0.09, above: 40 },
  medium: { label: 'Medium', lat: [0.86, 0.93], brake: [0.80, 0.89], mistakes: 0.05, above: 60 },
  hard: { label: 'Hard', lat: [0.92, 0.97], brake: [0.87, 0.94], mistakes: 0.025, above: 70 },
  expert: { label: 'Expert', lat: [0.96, 1.0], brake: [0.93, 0.98], mistakes: 0.01, above: 130 },
};
/** the rival level the player picked in Settings > Driving (Medium until they pick; ?ai= overrides) */
export function currentAiLevel(): AiLevel {
  const ok = (v: unknown): v is AiLevel => typeof v === 'string' && v in AI_LEVELS;
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('ai') : null;
    if (ok(q)) return q;
    const m = typeof localStorage !== 'undefined' ? (JSON.parse(localStorage.getItem('apex.assist') ?? 'null') as { ai?: string } | null)?.ai : undefined;
    return ok(m) ? m : 'medium';
  } catch { return 'medium'; }
}

const DRIVER_ROSTER: readonly { name: string; paintHex: number; basePace: number }[] = [
  { name: 'L. Vance', paintHex: 0xd92b2b, basePace: 1.015 },
  { name: 'M. Rossi', paintHex: 0x1e6bd6, basePace: 1.005 },
  { name: 'K. Takahashi', paintHex: 0xf0b429, basePace: 0.992 },
  { name: 'S. Lindqvist', paintHex: 0x22a861, basePace: 0.980 },
  { name: 'E. Moreau', paintHex: 0xe66a19, basePace: 0.968 },
  { name: 'D. Alvarez', paintHex: 0x7b3fe4, basePace: 0.955 },
  { name: 'R. Sterling', paintHex: 0x0ea5e9, basePace: 0.940 },
  { name: 'A. Novak', paintHex: 0xec4899, basePace: 0.926 },
  { name: 'T. Lindholm', paintHex: 0x14b8a6, basePace: 0.912 },
  { name: 'C. Ferreira', paintHex: 0x94a3b8, basePace: 0.896 },
  { name: 'J. Mercer', paintHex: 0x84cc16, basePace: 0.880 },
  { name: 'You', paintHex: 0xffffff, basePace: 0.865 },
];
const SKILL_LO = 0.88, SKILL_HI = 1.015;

// spline samples: one about every 6 m of lap (the old fixed 720 put them 31 m apart on the 22.6 km Superior Range lap, coarser than a grid row
// and the AI's lookahead), never fewer than 720
const SAMPLE_SPACING_M = 6;
const MIN_SPLINE_SAMPLES = 720;
const MAX_SPLINE_SAMPLES = 8000;
const TRACK_HALF_WIDTH = 5.2;
// The start: for LAUNCH_HOLD_S after the lights every AI car keeps its grid lane (no passing moves; the grid is two columns 5.4 m
// apart, so a car that dives for the gap meets the other column), then racing lines blend in over LAUNCH_BLEND_S. Lane targets move
// at a bounded rate at all times (a 3.4 m jump in one frame read as a swerve), and the throttle is fed in over LAUNCH_RAMP_S.
export const LAUNCH_HOLD_S = 3.5;
export const LAUNCH_BLEND_S = 2.5;
export const LAUNCH_RAMP_S = 0.7;
const G = 9.81;

function wrap01(t: number): number {
  const r = t % 1;
  return r < 0 ? r + 1 : r;
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** a small seeded random stream per driver, so a race's mistakes are repeatable */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** what a car can do on the driving model the race runs on: cornering (m/s²) and braking (m/s²) at a speed */
interface CarLimits { lat0: number; latAero: number; brake: (v: number) => number }

/** one rival driver's plan and state (kept beside the RacerEntry, which other modules read) */
interface Driver {
  skill: number;          // 0 the weakest driver on the grid, 1 the best
  latUse: number;         // share of the car's cornering grip the driver uses
  brakeUse: number;       // share of the car's braking the driver plans on
  mistakeRate: number;    // chance of a mistake at a braking zone
  profile: Float32Array;  // the speed this driver aims for at each spline sample (m/s): corner speeds with the braking zones swept back from them
  rand: () => number;
  t: number;              // where the car is now (updated every physics step; entry.splineT is the per-frame value laps are counted on)
  dev: number;            // tactical offset from the racing line (m), rate-limited
  zoneArmed: boolean;
  mistakeT: number;
  mistakeK: number;
  followT: number;        // seconds spent stuck close behind another car
  defendT: number;
  defendCool: number;
  defendLane: number;
  stuckT: number;         // seconds stopped on track after the launch (into a wall, spun): then the car is turned back onto the line
  recoverT: number;       // seconds left reversing away from whatever stopped it
  recoverN: number;       // recoveries tried for this stop (a second stop soon after: put back on the line behind)
  recoverCool: number;    // seconds until a recovery no longer counts toward recoverN
  graceT: number;         // after reversing, a moment to pull away before being counted as stuck again
}

export class CompetitionEngine {
  public racers: RacerEntry[] = [];
  public totalLaps = 3;
  public circuitLength = 1;
  /** the longest frame the rivals are stepped through (in ≤0.05 s pieces, like the player's car): a slower frame runs them in slow motion */
  public readonly maxFrameS = 0.15;
  public level: AiLevel = 'medium';
  /** test scripts: the last inputs each rival chose, by racer id (off unless set to a Map) */
  public trace: Map<string, Record<string, number>> | null = null;

  private curve: THREE.CatmullRomCurve3 | null = null;
  private samples: SplineSample[] = [];
  private completedLapsMap = new Map<string, number>();
  private finishOrderTime = new Map<string, number>();
  private _ranked: RacerEntry[] = [];
  private _npu: PlaykitNpuRuntime | null = null;
  private _npuFeatBuf = new Float32Array(12 * 8);
  private _npuScores = new Float32Array(12 * 3);
  private _npuScoreCount = 0;
  private _npuTick = 0;
  private _npuPending = false;
  private goElapsed = 0;
  private sampleN = MIN_SPLINE_SAMPLES;
  private halfWidth = TRACK_HALF_WIDTH;
  private barrierHalfWidth = TRACK_HALF_WIDTH + 0.8;
  /** the racing line: sideways offset from the centre line at each sample (m, + right), and its signed curvature (1/m, + turning right) */
  private lineOff = new Float32Array(0);
  private lineK = new Float32Array(0);
  private drivers = new WeakMap<RacerEntry, Driver>();
  /** the driving model the rivals race on: the one the player picked when the grid formed, so the race is fair */
  public driveModel: DriveModelId = 'classic';
  private aiAid: DynAssists | null = null;
  /** on the tyre model the car takes a moment to build slip and turn: look this many seconds further ahead to turn in on time */
  private leadS = 0;
  private limits = new WeakMap<CarSpec, CarLimits>();
  private _sampleA: SplineSample = { t: 0, pos: new THREE.Vector3(), tanX: 0, tanZ: 1, rightX: 1, rightZ: 0, cumLen: 0 };
  private _sampleB: SplineSample = { t: 0, pos: new THREE.Vector3(), tanX: 0, tanZ: 1, rightX: 1, rightZ: 0, cumLen: 0 };
  private _sampleC: SplineSample = { t: 0, pos: new THREE.Vector3(), tanX: 0, tanZ: 1, rightX: 1, rightZ: 0, cumLen: 0 };
  private _proj = { t: 0, lateralOffset: 0, distSq: 0 };

  /** Attach Playkit's Qualcomm Hexagon / WebNN NPU runtime for zero-GC batched AI tactical intent scoring. */
  public attachNpu(npu: PlaykitNpuRuntime | null): void {
    this._npu = npu;
    this._npuScoreCount = 0;
  }

  /** what this car really does on the race's driving model. Classic: read off the physics (physics.ts: tyre mu = grip·1.22 with downforce load,
   *  brake force capped by weight and grip). Tyre model: measured (vehicleDynamics.aiLimits), with the same downforce growth with speed. */
  private limitsFor(spec: CarSpec): CarLimits {
    let l = this.limits.get(spec);
    if (l) return l;
    const kA = 0.5 * 1.225 * spec.aeroDownforce;                       // downforce N per (m/s)²
    if (this.aiAid) {
      const m = aiLimits(spec, this.aiAid), v0 = 25;
      const aero = kA / 22000;
      // the measurement is steady-state cornering; braking and turning at once, the tyre model gives a little less (planning on all of it overdrove)
      l = { lat0: (0.92 * m.latAccel) / (1 + aero * v0 * v0), latAero: aero, brake: () => m.brakeDecel };
    } else {
      const mass = spec.massKg, grip = spec.corneringGrip, T = spec.brakes.maxTorqueNm, r = spec.wheelRadius;
      l = {
        lat0: grip * 1.22 * G,
        latAero: kA / 22000,
        brake: (v: number) => {
          const W = mass * G + kA * v * v * 0.85;
          const F = Math.min(Math.max((T * 4.6) / r, W * 1.08), W * Math.max(1.05, grip) * 1.58);
          return (F + 0.4 * v * v + 110) / mass;
        },
      };
    }
    this.limits.set(spec, l);
    return l;
  }

  public createGrid(
    circuitPts: THREE.Vector3[],
    specs: CarSpec[],
    ground: (x: number, z: number) => number,
    options?: { totalLaps?: number; includePlayer?: boolean; totalCars?: number; driveModel?: DriveModelId; level?: AiLevel; halfWidth?: number; barrierHalfWidth?: number;
      /** named rivals for the AI slots, in grid order (the career's drivers); otherwise the stock roster */ drivers?: readonly { name: string; paintHex: number; basePace: number }[];
      /** the player's grid slot, 0 = pole (the career's qualifying); otherwise the back of the grid */ playerSlot?: number }
  ): RacerEntry[] {
    if (circuitPts.length < 3) {
      throw new Error('CompetitionEngine.createGrid requires at least 3 circuit points.');
    }
    if (specs.length === 0) {
      throw new Error('CompetitionEngine.createGrid requires at least 1 CarSpec.');
    }

    this.totalLaps = options?.totalLaps ?? 3;
    this.driveModel = options?.driveModel ?? currentDriveModel();
    this.level = options?.level ?? currentAiLevel();
    this.halfWidth = THREE.MathUtils.clamp(options?.halfWidth ?? TRACK_HALF_WIDTH, 3.4, 7.5);
    this.barrierHalfWidth = THREE.MathUtils.clamp(options?.barrierHalfWidth ?? (this.halfWidth + 0.8), this.halfWidth, 9.0);
    this.aiAid = aiAssists(this.driveModel);
    this.leadS = this.aiAid ? 0.08 : 0;
    this.limits = new WeakMap();
    this.drivers = new WeakMap();
    for (const sp of specs) this.limitsFor(sp);                        // measure each car once, before the lights
    const includePlayer = options?.includePlayer ?? true;

    // A closed curve must not repeat its first point at the end (Superior Range's lap is stitched from two roads and does): the zero-length
    // closing segment made the centripetal spline loop back on itself at the seam, right where the grid stands, so the whole field was
    // placed on that loop, crammed together and facing every way. Consecutive repeats go too.
    const pts: THREE.Vector3[] = [];
    for (const p of circuitPts) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.z - pts[pts.length - 1].z) > 0.5) pts.push(p);
    while (pts.length > 3 && Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].z - pts[0].z) <= 0.5) pts.pop();
    // A centre line that folds back on itself (Civic Riverfront's route doubles back ~25 m and turns again by x 5428 z -300: two kinks of
    // 121° and 167° six metres apart, a tiny loop) is no corner anyone can drive: every rival braked to a crawl, spun in it, hit the wall
    // and was reset there, lap after lap. Such a loop (over 240° of turning in under ~60 m, coming back within a third of its length of where it
    // started) is cut out; a real hairpin turns 180° and its ends stay far apart.
    for (let guard = 0, cut = true; cut && guard < 32 && pts.length > 8; guard++) {
      cut = false;
      const n = pts.length, hd = (a: THREE.Vector3, b: THREE.Vector3): number => Math.atan2(b.x - a.x, b.z - a.z);
      for (let i = 0; i < n && !cut; i++) {
        let turn = 0, arc = 0;
        for (let k = 1; k <= 10; k++) {
          const a = pts[(i + k - 1) % n], b = pts[(i + k) % n], c = pts[(i + k + 1) % n];
          arc += Math.hypot(b.x - a.x, b.z - a.z);
          turn += Math.abs(wrapAngle(hd(b, c) - hd(a, b)));
          const j = (i + k + 1) % n, chord = Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
          if (arc > 60) break;
          if (k >= 2 && turn > (240 * Math.PI) / 180 && chord < (arc + Math.hypot(c.x - b.x, c.z - b.z)) / 3) {
            const drop = new Set<number>();
            for (let m = 1; m <= k; m++) drop.add((i + m) % n);
            const kept = pts.filter((_, q) => !drop.has(q));
            pts.length = 0; pts.push(...kept);
            cut = true;
            break;
          }
        }
      }
    }
    let polyLen = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; polyLen += Math.hypot(b.x - a.x, b.z - a.z); }
    this.sampleN = THREE.MathUtils.clamp(Math.ceil(polyLen / SAMPLE_SPACING_M), MIN_SPLINE_SAMPLES, MAX_SPLINE_SAMPLES);
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.curve.arcLengthDivisions = this.sampleN * 2;                  // getPointAt's arc-length table (default 200 divisions: 113 m each on a long lap)
    this.samples = [];
    this.completedLapsMap.clear();
    this.finishOrderTime.clear();
    this.goElapsed = 0;

    let cumLen = 0;
    let prevPos: THREE.Vector3 | null = null;
    for (let i = 0; i < this.sampleN; i++) {
      const t = i / this.sampleN;
      const pos = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t);
      const tanLen = Math.hypot(tan.x, tan.z) || 1;
      const tanX = tan.x / tanLen;
      const tanZ = tan.z / tanLen;
      // Matches physics.ts: fwd = (sinY, cosY), right = (cosY, -sinY)
      const rightX = tanZ;
      const rightZ = -tanX;

      if (prevPos) {
        cumLen += Math.hypot(pos.x - prevPos.x, pos.z - prevPos.z);
      }
      this.samples.push({ t, pos, tanX, tanZ, rightX, rightZ, cumLen });
      prevPos = pos;
    }

    const lastSample = this.samples[this.samples.length - 1];
    const firstSample = this.samples[0];
    this.circuitLength =
      cumLen + Math.hypot(firstSample.pos.x - lastSample.pos.x, firstSample.pos.z - lastSample.pos.z);
    this.buildRacingLine();

    this.racers = [];
    const totalCars = Math.max(2, Math.min(12, options?.totalCars ?? 12));
    const lv = AI_LEVELS[this.level];

    for (let i = 0; i < totalCars; i++) {
      const row = Math.floor(i / 2); // 0..5
      const col = i % 2; // 0 = left, 1 = right
      const pSlot = Math.max(0, Math.min(totalCars - 1, options?.playerSlot ?? totalCars - 1));
      const isPlayer = includePlayer && i === pSlot;
      // the logical index: AI cars count up in grid order and the player is always the last, wherever they start, so specs keep their owners
      const L = !includePlayer ? i : isPlayer ? totalCars - 1 : i < pSlot ? i : i - 1;
      const roster = (!isPlayer && options?.drivers?.[L]) || DRIVER_ROSTER[L % DRIVER_ROSTER.length];
      const spec = specs[L % specs.length];

      // Staggered 2x6 grid behind the start/finish line (t = 0)
      const distBehindStart = 7 + row * 9.0 + col * 4.2;
      const splineT = wrap01(1 - distBehindStart / this.circuitLength);
      const gridHalf = Math.min(2.7, Math.max(1.3, this.halfWidth - 1.55));
      const laneOffset = col === 0 ? -gridHalf : gridHalf;

      const sp = this.sampleAtT(splineT);
      const x = sp.pos.x + sp.rightX * laneOffset;
      const z = sp.pos.z + sp.rightZ * laneOffset;
      const y = ground(x, z);
      const yaw = Math.atan2(sp.tanX, sp.tanZ);

      const state = createCarState(x, y, z, yaw);
      const id = isPlayer ? 'player' : `ai-${i + 1}`;
      const completedLaps = -1; // Behind start line until crossing t = 0
      this.completedLapsMap.set(id, completedLaps);

      const entry: RacerEntry = {
        id,
        isPlayer,
        driverName: isPlayer ? 'Player' : roster.name,
        carName: `${spec.manufacturer} ${spec.model}`,
        paintHex: isPlayer ? spec.paintHex : roster.paintHex,
        spec,
        state,
        splineT,
        laneOffset,
        targetLaneOffset: laneOffset,
        gridLane: laneOffset,
        basePace: THREE.MathUtils.clamp(roster.basePace, 0.86, 1.02),
        lap: 1,
        sector: 3,
        bestLapSec: null,
        lastLapSec: null,
        lapStartTime: 0,
        totalProgress: completedLaps + splineT,
        position: i + 1,
        gapToLeaderSec: i * 0.25,
        finished: false,
        brakeAmt: 1,
      };
      this.racers.push(entry);
      if (!isPlayer) {
        const skill = THREE.MathUtils.clamp((entry.basePace - SKILL_LO) / (SKILL_HI - SKILL_LO), 0, 1);
        const latUse = THREE.MathUtils.lerp(lv.lat[0], lv.lat[1], skill), brakeUse = THREE.MathUtils.lerp(lv.brake[0], lv.brake[1], skill);
        this.drivers.set(entry, {
          skill, latUse, brakeUse, mistakeRate: lv.mistakes * (1 - 0.67 * skill),
          profile: this.speedProfile(spec, latUse, brakeUse),
          rand: rng(0x9e3779b1 ^ (i * 7919) ^ Math.round(this.circuitLength)),
          t: splineT, dev: 0, zoneArmed: true, mistakeT: 0, mistakeK: 1, followT: 0, defendT: 0, defendCool: 0, defendLane: 0, stuckT: 0,
          recoverT: 0, recoverN: 0, recoverCool: 0, graceT: 0,
        });
      }
    }

    return this.racers;
  }

  /** the racing line on this circuit (the same shape the player's line assist draws, racingline.ts): out wide before a corner, the inside at the
   *  apex, wide again on the way out; then the curvature of that line, which sets the corner speeds */
  private buildRacingLine(): void {
    const n = this.sampleN, S = this.samples, ds = this.circuitLength / n;
    const idx = (i: number): number => ((i % n) + n) % n;
    const blur = (src: Float32Array, sigmaM: number): Float32Array => {
      const sigma = Math.max(0.6, sigmaM / ds), R = Math.ceil(sigma * 2.5), out = new Float32Array(n), w: number[] = [];
      let ws = 0;
      for (let k = -R; k <= R; k++) { const g = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(g); ws += g; }
      for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += src[idx(i + k)] * w[k + R]; out[i] = s / ws; }
      return out;
    };
    const kap = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = S[idx(i - 1)], b = S[idx(i + 1)];
      kap[i] = wrapAngle(Math.atan2(b.tanX, b.tanZ) - Math.atan2(a.tanX, a.tanZ)) / (2 * ds);
    }
    const apex = blur(kap, 24), wide = blur(kap, 84);
    const lim = Math.max(0.8, Math.min(this.halfWidth * 0.52, this.halfWidth - 2.0)); // crisp apex margin without cutting inside hairpin walls
    const off = new Float32Array(n);
    for (let i = 0; i < n; i++) off[i] = THREE.MathUtils.clamp(180 * apex[i] - 105 * wide[i], -lim, lim);
    this.lineOff = blur(off, 14);
    for (let i = 0; i < n; i++) this.lineOff[i] = THREE.MathUtils.clamp(this.lineOff[i], -lim, lim);
    // signed curvature of the line itself (a circle through points ~12 m either side)
    const px = new Float32Array(n), pz = new Float32Array(n);
    for (let i = 0; i < n; i++) { px[i] = S[i].pos.x + S[i].rightX * this.lineOff[i]; pz[i] = S[i].pos.z + S[i].rightZ * this.lineOff[i]; }
    const h = Math.max(1, Math.round(12 / ds)), k = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = idx(i - h), c = idx(i + h);
      const abx = px[i] - px[a], abz = pz[i] - pz[a], bcx = px[c] - px[i], bcz = pz[c] - pz[i];
      const cross = abx * bcz - abz * bcx, la = Math.hypot(abx, abz), lb = Math.hypot(bcx, bcz), lc = Math.hypot(px[c] - px[a], pz[c] - pz[a]);
      // + = turning right (yaw increasing toward the car's right), matching the lane convention
      k[i] = la * lb * lc > 1e-6 ? (-2 * cross) / (la * lb * lc) : 0;
    }
    this.lineK = blur(k, 6);
  }

  /** the speed one driver aims for along the lap in one car: the corner speed from the line's curvature at the driver's share of the car's grip,
   *  then each braking zone swept back from its corner at the driver's share of the car's braking */
  private speedProfile(spec: CarSpec, latUse: number, brakeUse: number): Float32Array {
    const n = this.sampleN, ds = this.circuitLength / n, lim = this.limitsFor(spec);
    const vMax = 130, a0 = lim.lat0 * latUse, c = lim.latAero;
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const kk = Math.abs(this.lineK[i]);
      // v²·k = a0·(1 + c·v²)  →  v² = a0 / (k − a0·c); downforce cars past that speed are grip-free
      const den = kk - a0 * c;
      v[i] = den <= 1e-6 ? vMax : Math.min(vMax, Math.sqrt(a0 / den));
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const j = (i + 1) % n, vj = v[j];
        const lim2 = Math.sqrt(vj * vj + 2 * lim.brake(vj) * brakeUse * ds);
        if (lim2 < v[i]) v[i] = lim2;
      }
    }
    return v;
  }

  /** the speed for a car holding the line plus its tactical offset (a pass on the inside has a tighter corner, the outside a wider one):
   *  each corner within ~130 m at that lane's radius, braked for from here */
  private laneCornerLimit(spec: CarSpec, drv: Driver, tNow: number, lead: number, laneMax: number): number {
    const lim = this.limitsFor(spec), a0 = lim.lat0 * drv.latUse, c = lim.latAero, L = this.circuitLength;
    let vMin = 1e9;
    for (const d of [0, 8, 16, 26, 38, 52, 70, 92, 120]) {
      const t = tNow + d / L, k = this.lineAt(this.lineK, t);
      if (Math.abs(k) < 1e-4) continue;
      const lane = THREE.MathUtils.clamp(this.lineAt(this.lineOff, t) + drv.dev, -laneMax, laneMax);
      const R = Math.max(4, 1 / Math.abs(k) - lane * Math.sign(k)), kk = 1 / R, den = kk - a0 * c;
      if (den <= 1e-6) continue;
      const vc = Math.sqrt(a0 / den), run = Math.max(0, d - lead);
      vMin = Math.min(vMin, Math.sqrt(vc * vc + 2 * lim.brake(vc) * drv.brakeUse * run));
    }
    return vMin;
  }

  private profileAt(p: Float32Array, t: number): number {
    const n = this.sampleN, f = wrap01(t) * n, i0 = Math.floor(f) % n, a = f - Math.floor(f);
    return p[i0] + (p[(i0 + 1) % n] - p[i0]) * a;
  }
  private lineAt(arr: Float32Array, t: number): number {
    const n = this.sampleN, f = wrap01(t) * n, i0 = Math.floor(f) % n, a = f - Math.floor(f);
    return arr[i0] + (arr[(i0 + 1) % n] - arr[i0]) * a;
  }

  public step(
    dt: number,
    elapsed: number,
    terrainHeight: (x: number, z: number) => number,
    surfaceAt: (x: number, z: number) => SurfaceType,
    colliders: BoxCollider[],
    playerState?: CarState,
    locked = false
  ): RacerEntry[] {
    if (this.racers.length === 0 || this.samples.length === 0) {
      return this.racers;
    }

    // both physics models take at most 0.05 s a step: a longer frame is stepped in pieces, as the player's car is (region.ts), so a slow
    // frame no longer runs the rivals in slow motion while the player's car keeps real speed
    const frame = Math.min(Math.max(dt, 0), this.maxFrameS);
    const nSub = Math.max(1, Math.ceil(frame / 0.05 - 1e-6)), h = frame / nSub;
    if (locked) {
      this.goElapsed = 0;
    } else {
      this.goElapsed += frame;
    }

    // Sync external player state if provided
    if (playerState) {
      const playerEntry = this.racers.find((r) => r.isPlayer) ?? this.racers[this.racers.length - 1];
      if (playerEntry) {
        playerEntry.isPlayer = true;
        playerEntry.state = playerState;
      }
    }

    // 1. Compute AI inputs & step physics for non-player cars (hold cleanly on grid during 3-2-1 countdown!)
    // Always keep AI car bodywork (half-width ~1.0 m) strictly inside the actual road edge & physical barrier face!
    const maxLat = Math.max(2.0, Math.min(this.halfWidth - 0.55, this.barrierHalfWidth - 1.05));
    for (let i = 0; i < this.racers.length; i++) {
      const entry = this.racers[i];
      if (entry.isPlayer && playerState) {
        continue;
      }

      // Hold AI opponents on the starting grid until GO!, plus realistic 0.04..0.22s human reaction stagger
      const reactionDelay = 0.04 + ((i * 7) % 6) * 0.032;
      if (locked || this.goElapsed < reactionDelay) {
        entry.state.vel.set(0, 0, 0);
        entry.state.angularVel = 0;
        entry.state.forwardSpeed = 0;
        entry.state.lateralSpeed = 0;
        entry.state.speedMps = 0;
        entry.state.gear = 0;
        entry.brakeAmt = 1;
        entry.state.pos.y = terrainHeight(entry.state.pos.x, entry.state.pos.z);
        continue;
      }

      const drv = this.drivers.get(entry);
      let anyBackfire = false;
      for (let k = 0; k < nSub; k++) {
        const input = this.computeAIInput(entry, i, h, this.goElapsed - reactionDelay - (nSub - 1 - k) * h);
        entry.brakeAmt = input.brake;
        stepAiCar(entry.state, entry.spec, input, h, terrainHeight, surfaceAt, colliders, this.aiAid);
        if (entry.state.backfireEvent) anyBackfire = true;

        // Slipstream draft bonus when within 14m directly behind another car
        this.applySlipstreamDraft(entry, i, h);

        // Hard track-corridor barrier containment so AI cars never pierce walls or fly off the circuit
        const cProj = this.projectToSpline(entry.state.pos.x, entry.state.pos.z, drv ? drv.t : entry.splineT);
        if (drv) drv.t = cProj.t;
        const sp = this.sampleAtT(cProj.t, this._sampleC);
        const st = entry.state;
        if (Math.abs(cProj.lateralOffset) > maxLat) {
          const sgn = Math.sign(cProj.lateralOffset), excess = Math.abs(cProj.lateralOffset) - maxLat;
          // pushed straight back in by the overlap only. Rebuilding the position from the spline (sample point + maxLat sideways) undid the
          // step's forward travel as well: the projection measures along the nearest sample's tangent and the rebuild interpolates between
          // samples, so a car on a hairpin's inside wall (Escarpment's Stair) was put back on the same spot every step, throttle flat, for good.
          st.pos.x -= sp.rightX * sgn * excess;
          st.pos.z -= sp.rightZ * sgn * excess;
          const vLat = st.vel.x * sp.rightX + st.vel.z * sp.rightZ, outward = vLat * sgn;
          // The scrub and the turn back along the wall scale with how hard the car is going into it. They used to be a flat 12% of speed
          // and half the heading error every step of contact: a car resting against a wall on the tyre model had every bit of throttle
          // scrubbed off and its nose turned back parallel to the wall, step after step. A graze now costs a little; only a real hit costs a lot.
          const hit = THREE.MathUtils.clamp(outward / 2.5, 0, 1);
          const vAlong = st.vel.x * sp.tanX + st.vel.z * sp.tanZ;          // signed: a car reversing off the wall keeps reversing
          const vFwd = vAlong * (outward > 0 ? 1 - 0.02 - 0.1 * hit : 1);
          // Cancel outward velocity into the barrier and gently bounce inward
          const vLatNew = outward > 0 ? -sgn * Math.min(2.2, outward * 0.25) : vLat;
          st.vel.x = sp.tanX * vFwd + sp.rightX * vLatNew;
          st.vel.z = sp.tanZ * vFwd + sp.rightZ * vLatNew;
          if (outward > 0) {
            const yawDiff = vAlong > 0 ? wrapAngle(Math.atan2(sp.tanX, sp.tanZ) - st.yaw) : 0;   // reversing off it: leave the heading alone
            st.yaw = wrapAngle(st.yaw + yawDiff * 0.55 * hit - sgn * 0.04 * (0.25 + 0.75 * hit));
            st.angularVel *= 1 - 0.75 * hit;
          }
          st.speedMps = Math.hypot(st.vel.x, st.vel.z);
          st.forwardSpeed = st.vel.x * Math.sin(st.yaw) + st.vel.z * Math.cos(st.yaw);
        }
        // stopped against a wall or spun round: after a moment the driver gets it pointing down the road again, on the racing line
        if (drv) {
          // A car spinning or skating sideways may have wheel speed but no course progress.
          const forward = st.vel.x*sp.tanX + st.vel.z*sp.tanZ;
          const blocked = st.speedMps < 3 || (forward < 1.2 && (st.speedMps < 5 || Math.abs(cProj.lateralOffset) > maxLat-0.65));
          const racing = this.goElapsed > LAUNCH_HOLD_S && !entry.finished;
          drv.recoverCool = Math.max(0, drv.recoverCool - h);
          if (drv.recoverCool <= 0) drv.recoverN = 0;
          if (drv.recoverT > 0) {
            // reversing away (computeAIInput drives it): not counted as stuck while it does, then a moment to pull away
            drv.recoverT -= h; drv.stuckT = 0;
            if (drv.recoverT <= 0) drv.graceT = 0.6;
          } else if (drv.graceT > 0) {
            drv.graceT -= h; drv.stuckT = 0;
          } else {
            drv.stuckT = racing && blocked ? drv.stuckT+h : 0;
          }
          // stopped for 1.5 s (into a wall, spun, nosed into a hairpin's outside): first back out of it and drive on
          if (drv.stuckT > 1.5 && drv.recoverN < 1) {
            drv.recoverN++; drv.recoverCool = 10; drv.recoverT = 1.4; drv.stuckT = 0; drv.mistakeT = 0;
            if (this.trace) this.trace.set(entry.id + ':reverse', { t: cProj.t, at: this.goElapsed });
          }
          // still stuck soon after: the last resort, back on the racing line a little behind where it stopped, rolling
          if (drv.stuckT > 1.5) {
            const L = this.circuitLength, safe = Math.max(0,maxLat-1.7);
            let placed = false;
            for (const back of [14, 24, 8, 36]) {
              const tb = wrap01(cProj.t - back / L), sb = this.sampleAtT(tb, this._sampleA);
              const line = Math.max(-safe,Math.min(safe,this.lineAt(this.lineOff,tb)));
              const free = [line,0,safe,-safe].find(off=>!this.racers.some(other=>{
                if(other===entry) return false;
                const dx=other.state.pos.x-sb.pos.x, dz=other.state.pos.z-sb.pos.z;
                // clear of cars there now and of cars arriving in the next second or so
                const along = dx*sb.tanX+dz*sb.tanZ;
                return along > -Math.max(8, other.state.speedMps * 1.2) && along < 6 && Math.abs(dx*sb.rightX+dz*sb.rightZ-off)<2.4;
              }));
              if (free === undefined) continue;
              const v0 = Math.min(8, this.profileAt(drv.profile, tb));
              st.pos.x = sb.pos.x + sb.rightX * free;
              st.pos.z = sb.pos.z + sb.rightZ * free;
              st.pos.y = terrainHeight(st.pos.x,st.pos.z);
              st.yaw = Math.atan2(sb.tanX, sb.tanZ);
              st.vel.set(sb.tanX * v0, 0, sb.tanZ * v0); st.angularVel = st.lateralSpeed = 0; st.speedMps = st.forwardSpeed = v0;
              st.gear=1; st.shiftTimer=0; st.steerAngle=st.steerInputSmoothed=0;
              entry.laneOffset=free; drv.t = tb;
              drv.stuckT = 0; drv.dev = 0; drv.mistakeT = 0; drv.recoverN = 0; drv.recoverT = 0; drv.graceT = 0.6;
              if (this.trace) this.trace.set(entry.id + ':reset', { t: tb, at: this.goElapsed });
              placed = true;
              break;
            }
            if (!placed) { drv.stuckT = 1.2; continue; }
          }
        }
        // Keep AI wheels grounded on track elevation (prevents airborne launches over kerbs/barriers)
        const gY = terrainHeight(st.pos.x, st.pos.z);
        if (st.pos.y > gY + 0.35 || st.pos.y < gY - 0.15) {
          st.pos.y = gY;
          if (st.vel.y > 0) st.vel.y = 0;
          st.isAirborne = false;
        }
      }
      if (anyBackfire) entry.state.backfireEvent = true;
    }

    // 2. Update spline progress, laps, sectors, and finish status for all racers
    for (const entry of this.racers) {
      const prevT = entry.splineT;
      const proj = this.projectToSpline(entry.state.pos.x, entry.state.pos.z, prevT);
      entry.splineT = proj.t;
      entry.laneOffset = proj.lateralOffset;
      const drv = this.drivers.get(entry);
      if (drv) drv.t = proj.t;

      let completedLaps = this.completedLapsMap.get(entry.id) ?? 0;

      // Detect start/finish line crossing
      if (prevT > 0.85 && proj.t < 0.15) {
        completedLaps += 1;
        this.completedLapsMap.set(entry.id, completedLaps);

        if (completedLaps >= 1) {
          const lapTime = elapsed - entry.lapStartTime;
          if (lapTime > 3.0) {
            entry.lastLapSec = lapTime;
            entry.bestLapSec =
              entry.bestLapSec === null ? lapTime : Math.min(entry.bestLapSec, lapTime);
          }
          entry.lapStartTime = elapsed;
          if (completedLaps >= this.totalLaps && !entry.finished) {
            entry.finished = true;
            this.finishOrderTime.set(entry.id, elapsed);
          }
        } else if (completedLaps === 0) {
          // Crossed start line at launch
          entry.lapStartTime = elapsed;
        }
      } else if (prevT < 0.15 && proj.t > 0.85) {
        completedLaps -= 1;
        this.completedLapsMap.set(entry.id, completedLaps);
      }

      entry.lap = Math.max(1, completedLaps + 1);
      entry.sector = proj.t < 1 / 3 ? 1 : proj.t < 2 / 3 ? 2 : 3;
      entry.totalProgress = completedLaps + proj.t;
    }

    // 3. Update 1..12 live race standings & gap-to-leader times (zero-allocation reuse of `_ranked`)
    this._ranked.length = this.racers.length;
    for (let i = 0; i < this.racers.length; i++) this._ranked[i] = this.racers[i];
    this._ranked.sort((a, b) => {
      if (a.finished && b.finished) {
        const ta = this.finishOrderTime.get(a.id) ?? Infinity;
        const tb = this.finishOrderTime.get(b.id) ?? Infinity;
        if (ta !== tb) return ta - tb;
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.totalProgress - a.totalProgress;
    });

    const leader = this._ranked[0];
    for (let posIdx = 0; posIdx < this._ranked.length; posIdx++) {
      const r = this._ranked[posIdx];
      r.position = posIdx + 1;
      if (posIdx === 0) {
        r.gapToLeaderSec = 0;
      } else {
        const deltaProgress = Math.max(0, leader.totalProgress - r.totalProgress);
        const distGapM = deltaProgress * this.circuitLength;
        const avgSpeed = Math.max(18, (r.state.speedMps + leader.state.speedMps) * 0.5);
        r.gapToLeaderSec = distGapM / avgSpeed;
      }
    }

    // 4. Refresh batched NPU tactical intent scores every 6 ticks (10 Hz, off-main-thread when WebNN NPU is active)
    if (this._npu && this.racers.length > 0 && (++this._npuTick % 6 === 0) && !this._npuPending) {
      const n = Math.min(12, this.racers.length);
      if (this._npuFeatBuf.length < n * 8) this._npuFeatBuf = new Float32Array(n * 8);
      if (this._npuScores.length < n * 3) this._npuScores = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const r = this.racers[i];
        const off = i * 8;
        this._npuFeatBuf[off] = Math.min(1, r.gapToLeaderSec / 8);
        this._npuFeatBuf[off + 1] = THREE.MathUtils.clamp(r.laneOffset / TRACK_HALF_WIDTH, -1, 1);
        this._npuFeatBuf[off + 2] = Math.min(1, r.state.speedMps / Math.max(20, r.spec.topSpeedMps));
        this._npuFeatBuf[off + 3] = Math.min(1, Math.abs(r.state.angularVel) * 0.6);
        this._npuFeatBuf[off + 4] = r.brakeAmt;
        this._npuFeatBuf[off + 5] = r.laneOffset > -TRACK_HALF_WIDTH + 2.2 ? 1 : 0;
        this._npuFeatBuf[off + 6] = r.laneOffset < TRACK_HALF_WIDTH - 2.2 ? 1 : 0;
        this._npuFeatBuf[off + 7] = r.state.surface === 'asphalt' ? 1 : 0.6;
      }
      if (this._npu.capabilities.webnnSupported) {
        this._npuPending = true;
        void this._npu.scoreRacerIntents({ features: this._npuFeatBuf, count: n }).then((res) => {
          this._npuScores.set(res.scores.subarray(0, res.count * 3));
          this._npuScoreCount = res.count;
        }).finally(() => { this._npuPending = false; });
      } else {
        const res = this._npu.scoreRacerIntentsSync({ features: this._npuFeatBuf, count: n });
        this._npuScores.set(res.scores.subarray(0, res.count * 3));
        this._npuScoreCount = res.count;
      }
    }

    return this.racers;
  }

  private computeAIInput(entry: RacerEntry, selfIdx: number, dt: number, sinceGo = 1e9): CarInput {
    const state = entry.state;
    const drv = this.drivers.get(entry);
    if (!drv) return { throttle: 0, brake: 1, steer: 0, handbrake: false };
    const L = this.circuitLength, hw = this.halfWidth, laneMax = Math.max(1.8, hw - 1.6);   // the racing line's own limit: a car's width plus a margin off the edge
    const v = state.speedMps, tNow = drv.t;

    // ── Recovery: stopped against something, so reverse out of it (brake held at a standstill engages reverse on both models), steering so the
    // nose swings down the road and toward the middle, then drive on ──
    if (drv.recoverT > 0) {
      const sp = this.sampleAtT(tNow + 6 / L, this._sampleB), lane = entry.laneOffset;
      const wantYaw = Math.atan2(sp.tanX, sp.tanZ) - Math.sign(lane) * 0.5 * Math.min(1, Math.abs(lane) / 2);
      const err = wrapAngle(wantYaw - state.yaw);
      const steer = THREE.MathUtils.clamp(-err * 2.5, -1, 1);       // going backwards the wheel turns the nose the other way
      if (this.trace) this.trace.set(entry.id, { vT: 0, v, steer, throttle: 0, brake: 0.7, yawErr: err, lineHere: 0, dev: drv.dev, mistake: 0, recover: 1 });
      return { throttle: 0, brake: 0.7, steer, handbrake: false, analogSteer: true, analogPedals: true };
    }

    // ── A. The plan: the speed this driver wants here (a beat ahead, for the time the brakes and tyres take to answer) ──
    const lead = 2 + v * 0.12;
    let vT = this.profileAt(drv.profile, tNow + lead / L);
    // a braking zone ahead (the plan drops by 8 m/s within 80 m): where a driver can get it wrong, braking too late or too early
    const vAhead = this.profileAt(drv.profile, tNow + 80 / L);
    const zone = vAhead < v - 8, braking = vAhead < v - 5;
    if (zone && drv.zoneArmed) {
      drv.zoneArmed = false;
      if (sinceGo > LAUNCH_HOLD_S && drv.rand() < drv.mistakeRate) {
        const late = drv.rand() < 0.55;
        drv.mistakeK = late ? 1.02 + 0.025 * drv.rand() : 0.91 + 0.03 * drv.rand();
        drv.mistakeT = late ? 1.2 : 1.5;
      }
    } else if (!zone && vAhead > v - 3) drv.zoneArmed = true;
    if (drv.mistakeT > 0) { drv.mistakeT -= dt; vT *= drv.mistakeK; }
    // the next corner's direction (+ right), for the inside line when passing or defending
    let nextTurn = 0;
    for (const d of [30, 60, 95, 135, 180]) {
      const k = this.lineAt(this.lineK, tNow + d / L);
      if (Math.abs(k) > 1 / 220) { nextTurn = Math.sign(k); break; }
    }

    // ── B. Racecraft: passing, defending, room alongside ──
    const sinY = Math.sin(state.yaw);
    const cosY = Math.cos(state.yaw);
    const fwdX = sinY;
    const fwdZ = cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    // 0 through the launch hold, 1 once racing lines are fully back
    const raceK = THREE.MathUtils.clamp((sinceGo - LAUNCH_HOLD_S) / LAUNCH_BLEND_S, 0, 1);
    const launching = raceK < 1;
    const lineHere = this.lineAt(this.lineOff, tNow);
    let want: number | null = null;                                     // an absolute lane the driver wants (m, + right), or null: the racing line
    let trafficThrottleCap = 1.0;
    let alongside = false;
    let nudge = 0;
    // who is beside me (either side, from just behind to just ahead): a pass never moves into an occupied side
    let busyLeft = false, busyRight = false;
    for (let j = 0; j < this.racers.length; j++) {
      if (j === selfIdx) continue;
      const o = this.racers[j].state, dx = o.pos.x - state.pos.x, dz = o.pos.z - state.pos.z;
      const f = dx * fwdX + dz * fwdZ, r = dx * rightX + dz * rightZ;
      if (f > -9 && f < 9 && Math.abs(r) > 0.8 && Math.abs(r) < 4.2) { if (r > 0) busyRight = true; else busyLeft = true; }
    }

    let stuckBehind = false, chased = false, yieldInside = false;
    for (let j = 0; j < this.racers.length; j++) {
      if (j === selfIdx) continue;
      const other = this.racers[j];
      const dx = other.state.pos.x - state.pos.x;
      const dz = other.state.pos.z - state.pos.z;
      const fwdDot = dx * fwdX + dz * fwdZ;
      const rightDot = dx * rightX + dz * rightZ;

      // Car ahead within 24 m
      if (fwdDot > 0.5 && fwdDot < 24.0 && Math.abs(rightDot) < 3.6) {
        if (fwdDot < 15) stuckBehind = true;
        // closing = actually faster than the car ahead, or held up behind it for a while (then it has a go anyway)
        const closing = (v > other.state.speedMps + 0.5 || drv.followT > 1.6) && v > 8;
        // into a braking zone a move is only made from alongside (a dive from a car length back ends in the other car or the wall)
        if (closing && raceK > 0 && (!braking || fwdDot < 5.5)) {
          // the inside of the next corner when there is one (out-brake it), otherwise the side with more road; never a side with a car on it
          // (round the outside into a corner only a human tries: with a corner coming and the inside taken, it waits)
          let passDir = nextTurn !== 0 ? nextTurn : other.laneOffset >= 0 ? -1 : 1;
          if (nextTurn === 0 && ((passDir > 0 && busyRight) || (passDir < 0 && busyLeft))) passDir = -passDir;
          if ((passDir > 0 && busyRight) || (passDir < 0 && busyLeft)) trafficThrottleCap = Math.min(trafficThrottleCap, 0.6);   // boxed in: wait behind
          else want = THREE.MathUtils.clamp(other.laneOffset + passDir * 3.3, -laneMax, laneMax);
        }
        // don't drive into the back of it: match its speed when right behind, lift when very close
        if (fwdDot < 10 && Math.abs(rightDot) < 2.1) vT = Math.min(vT, other.state.speedMps + (fwdDot - 4) * 0.8);
        if (fwdDot < 6.0 && Math.abs(rightDot) < 2.2) {
          trafficThrottleCap = Math.min(trafficThrottleCap, 0.35);
        }
      }
      // a car close behind and faster: cover the inside of the next corner (one move, then hold it)
      if (fwdDot < -2.5 && fwdDot > -20 && Math.abs(rightDot) < 3.6 && other.state.speedMps > v + 0.3) chased = true;

      // side by side into a corner: the car on the outside gives way (lifts and tucks in behind) instead of both going in and one into the wall
      if (braking && nextTurn !== 0 && fwdDot > -2 && fwdDot < 6 && Math.abs(rightDot) < 3.8 && Math.sign(rightDot) === nextTurn) yieldInside = true;

      // Side-by-side clearance nudge (through the launch only for a car really alongside: the grid's columns sit 5.4 m apart)
      if (Math.abs(fwdDot) < 4.5 && Math.abs(rightDot) < (launching ? 2.0 : 2.6)) {
        const pushDir = rightDot >= 0 ? -1 : 1;
        alongside = true;
        nudge += pushDir * 1.8;                                       // applied after the loop: a pass target set for a later car must not erase it
      }
    }
    drv.followT = stuckBehind ? drv.followT + dt : Math.max(0, drv.followT - dt * 2);
    drv.defendCool = Math.max(0, drv.defendCool - dt);
    if (drv.defendT > 0) drv.defendT -= dt;
    else if (chased && want === null && !launching && nextTurn !== 0 && drv.defendCool <= 0 && drv.rand() < 0.02 + 0.03 * drv.skill) {
      drv.defendT = 2.4; drv.defendCool = 7; drv.defendLane = nextTurn * Math.max(1, hw - 1.9);
    }
    if (drv.defendT > 0 && want === null) want = drv.defendLane;

    let desiredLane = want ?? lineHere;
    if (launching) desiredLane = THREE.MathUtils.lerp(entry.gridLane, desiredLane, raceK);
    if (nudge !== 0) {
      // a car alongside wins over a pass: whatever the pass wanted, the target moves away from it
      const away = nudge > 0 ? Math.max(desiredLane + Math.min(nudge, 2.4), entry.laneOffset + 0.9) : Math.min(desiredLane + Math.max(nudge, -2.4), entry.laneOffset - 0.9);
      desiredLane = THREE.MathUtils.clamp(away, -laneMax - 0.4, laneMax + 0.4);
    }
    if (yieldInside) { vT *= 0.9; desiredLane = THREE.MathUtils.clamp(desiredLane, -hw + 1.5, hw - 1.5); }

    // Blend subtle NPU-batched tactical overtaking/slipstream bias when active (bounded for stability)
    const hasNpuScore = selfIdx < this._npuScoreCount;
    const npuLaneBias = hasNpuScore ? this._npuScores[selfIdx * 3] * 0.45 : 0;
    const npuThrottleMod = hasNpuScore ? THREE.MathUtils.clamp(this._npuScores[selfIdx * 3 + 1], 0.92, 1) : 1.0;

    const laneWant = THREE.MathUtils.clamp(desiredLane + npuLaneBias * raceK, -laneMax, laneMax);
    // the tactical offset from the line moves at a bounded rate: at most ~1.2 m/s sideways from rest, ~3.2 m/s at 40 m/s
    // (moving away from a car alongside is allowed twice as fast)
    const devWant = laneWant - lineHere;
    const laneStep = (1.2 + v * 0.05) * (alongside ? 2.5 : 1) * dt;
    drv.dev += THREE.MathUtils.clamp(devWant - drv.dev, -laneStep, laneStep);
    entry.targetLaneOffset = lineHere + drv.dev;
    // off the racing line (passing, defending) the corner is tighter: take it a little slower
    // off the racing line (passing, defending, yielding) the corner has another radius: plan the speed for the lane it is really on
    if (Math.abs(drv.dev) > 0.5) vT = Math.min(vT, this.laneCornerLimit(entry.spec, drv, tNow, lead, laneMax));
    // running out of road (near the edge and still drifting toward it): back off before the wall does it
    {
      const sp = this.sampleAtT(tNow, this._sampleB), side = Math.sign(entry.laneOffset);
      const out = (state.vel.x * sp.rightX + state.vel.z * sp.rightZ) * side;
      if (Math.abs(entry.laneOffset) > hw - 1.3 && out > 1.2) vT = Math.min(vT, v * (1 - Math.min(0.2, 0.04 * out)));
    }

    // ── C. Steering: curvature-aware pure pursuit on the line (plus the tactical offset) ──
    const inTightBend = vT < 30;
    const kNear = Math.max(
      Math.abs(this.lineAt(this.lineK, tNow)),
      Math.abs(this.lineAt(this.lineK, tNow + 8 / L)),
      Math.abs(this.lineAt(this.lineK, tNow + 16 / L))
    );
    const rCorner = kNear > 0.01 ? 1 / kNear : 100;
    const curvLookCap = Math.max(5.5, rCorner * 0.62); // shortens lookahead in tight 90°/180° hairpins so chord never cuts inside the wall!
    const lookaheadM = THREE.MathUtils.clamp(
      Math.min((inTightBend ? 8.5 : 11.0) + v * ((inTightBend ? 0.22 : 0.30) + this.leadS), curvLookCap),
      5.5,
      28
    );
    const targetT = wrap01(tNow + lookaheadM / L);
    const targetSample = this.sampleAtT(targetT, this._sampleA);
    // a straight chord to a point round a bend cuts inside the arc by about L²·k/8. Where that would push the car into the inside barrier,
    // aim wider by the full sagitta excess so cars kiss the kerb cleanly instead of scraping the inside wall!
    const kMid = this.lineAt(this.lineK, tNow + lookaheadM * 0.5 / L), side = Math.sign(kMid);
    const chord = (lookaheadM * lookaheadM * Math.abs(kMid)) / 8;
    const wallSafe = Math.max(1.8, Math.min(hw - 1.35, this.barrierHalfWidth - 1.55));
    let laneUse = THREE.MathUtils.clamp(this.lineAt(this.lineOff, targetT) + drv.dev, -laneMax - 0.3, laneMax + 0.3);
    const excess = side * laneUse + chord - wallSafe;
    if (side !== 0 && excess > 0) laneUse -= side * excess;
    // Active wall-clearance pull: if already brushing near either edge, never steer further into the barrier
    if (Math.abs(entry.laneOffset) > wallSafe - 0.2) {
      const edgeSgn = Math.sign(entry.laneOffset);
      if (laneUse * edgeSgn > wallSafe - 0.85) laneUse = edgeSgn * Math.max(0, wallSafe - 0.85);
    }
    const tx = targetSample.pos.x + targetSample.rightX * laneUse;
    const tz = targetSample.pos.z + targetSample.rightZ * laneUse;

    const desiredYaw = Math.atan2(tx - state.pos.x, tz - state.pos.z);
    const yawErr = wrapAngle(desiredYaw - state.yaw);
    // on the tyre model the car answers the wheel a beat later (slip has to build), so the driver steers more firmly
    const steer = THREE.MathUtils.clamp(yawErr * (this.aiAid ? 3.5 : 2.5) - state.angularVel * 0.22, -1, 1);

    // ── D. Pedals: hold the plan's speed. Brake as hard as the overspeed calls for, feed the throttle in close to it, flat out below ──
    let throttle = 0;
    let brake = 0;
    const speedExcess = v - vT;
    if (speedExcess > 0.4 && v > 6) {
      brake = THREE.MathUtils.clamp(speedExcess / (this.aiAid ? 2.0 : 3.0), 0.12, 1.0);
    } else if (speedExcess > -1.5) {
      throttle = THREE.MathUtils.clamp(0.4 - speedExcess * 0.45, 0.1, 1) * trafficThrottleCap;
    } else {
      // a big heading error (sliding, or a sharp correction) wants a gentler foot
      const turnMod = 1 - THREE.MathUtils.clamp((Math.abs(yawErr) - 0.18) * 1.2, 0, 0.45);
      throttle = THREE.MathUtils.clamp(trafficThrottleCap * turnMod * npuThrottleMod, v < 10 ? 0.55 : 0, 1);
    }

    // feed the throttle in off the line (full throttle from rest lit the rear tyres and kicked the tail out)
    if (sinceGo < LAUNCH_RAMP_S) throttle = Math.min(throttle, 0.45 + 0.55 * Math.max(0, sinceGo) / LAUNCH_RAMP_S);

    // Cooldown slightly after finishing
    if (entry.finished) {
      throttle = Math.min(throttle, 0.35);
    }

    if (this.trace) this.trace.set(entry.id, { vT, v, steer, throttle, brake, yawErr, lineHere, dev: drv.dev, mistake: drv.mistakeT > 0 ? drv.mistakeK : 0 });
    return {
      throttle,
      brake,
      steer,
      handbrake: false,
      analogSteer: true,
      analogPedals: true,
    };
  }

  private applySlipstreamDraft(entry: RacerEntry, selfIdx: number, dt: number): void {
    const state = entry.state;
    if (state.speedMps < 16 || state.isAirborne) return;

    const fwdX = Math.sin(state.yaw);
    const fwdZ = Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);

    let bestDraft = 0;
    for (let j = 0; j < this.racers.length; j++) {
      if (j === selfIdx) continue;
      const other = this.racers[j];
      const dx = other.state.pos.x - state.pos.x;
      const dz = other.state.pos.z - state.pos.z;
      const fwdDot = dx * fwdX + dz * fwdZ;
      const rightDot = dx * rightX + dz * rightZ;

      if (fwdDot > 2.5 && fwdDot <= 14.0 && Math.abs(rightDot) < 1.8 && other.state.speedMps > 16) {
        const factor = 1 - Math.abs(fwdDot - 7.5) / 8.5;
        bestDraft = Math.max(bestDraft, THREE.MathUtils.clamp(factor, 0, 1));
      }
    }

    if (bestDraft > 0 && state.speedMps < entry.spec.topSpeedMps * 1.05) {
      const draftAccel = 2.4 * bestDraft;
      state.vel.x += fwdX * draftAccel * dt;
      state.vel.z += fwdZ * draftAccel * dt;
    }
  }

  private sampleAtT(t: number, out?: SplineSample): SplineSample {
    const wt = wrap01(t);
    const n = this.sampleN;
    const f = wt * n;
    const idx0 = Math.floor(f) % n;
    const idx1 = (idx0 + 1) % n;
    const alpha = f - Math.floor(f);

    const s0 = this.samples[idx0];
    const s1 = this.samples[idx1];

    const dst = out ?? { t: 0, pos: new THREE.Vector3(), tanX: 0, tanZ: 1, rightX: 1, rightZ: 0, cumLen: 0 };
    dst.t = wt;
    dst.pos.lerpVectors(s0.pos, s1.pos, alpha);
    const tx = THREE.MathUtils.lerp(s0.tanX, s1.tanX, alpha);
    const tz = THREE.MathUtils.lerp(s0.tanZ, s1.tanZ, alpha);
    const tLen = Math.hypot(tx, tz) || 1;
    dst.tanX = tx / tLen;
    dst.tanZ = tz / tLen;
    dst.rightX = dst.tanZ;
    dst.rightZ = -dst.tanX;
    dst.cumLen = THREE.MathUtils.lerp(s0.cumLen, s1.cumLen, alpha);
    return dst;
  }

  private projectToSpline(
    x: number,
    z: number,
    hintT?: number
  ): { t: number; lateralOffset: number; distSq: number } {
    let bestIdx = 0;
    let bestD2 = Infinity;

    if (hintT !== undefined) {
      const n = this.sampleN;
      const centerIdx = Math.floor(wrap01(hintT) * n);
      const segM = this.circuitLength / n || SAMPLE_SPACING_M;
      // `slack`: metres along the lap from the hint that are free; past them each metre costs like a metre of distance. Where the line comes
      // back near itself (a tight hairpin, Civic Riverfront's folded stretch) two legs ~25 m apart across are 50 m apart along the lap: the plain nearest sample
      // flipped the car's place from one leg to the other and back, its heading error read ±3 rad, it steered full lock the wrong way,
      // spun into the barrier and sat there. A car moves a few metres a step, so its place stays on its own leg.
      let bestCost = Infinity;
      const scanWin = (winR: number, slack: number): void => {
        for (let offset = -winR; offset <= winR; offset++) {
          const idx = (centerIdx + offset + n) % n;
          const s = this.samples[idx];
          const dx = x - s.pos.x;
          const dz = z - s.pos.z;
          const d2 = dx * dx + dz * dz;
          const over = Math.max(0, Math.abs(offset) * segM - slack);
          const cost = d2 + over * over;
          if (cost < bestCost) {
            bestCost = cost;
            bestD2 = d2;
            bestIdx = idx;
          }
        }
      };
      // Tight local window first (±35 m) so a car beside a parallel hairpin/switchback leg (e.g. Superior Range Glacier Pass)
      // NEVER snaps onto the opposite-direction road 7 m away!
      const tightR = Math.min(Math.floor(n * 0.04), Math.max(6, Math.ceil(35 / segM)));
      scanWin(tightR, 14);
      if (bestD2 > 18 * 18) {
        const medR = Math.min(Math.floor(n * 0.08), Math.max(24, Math.ceil(140 / segM)));
        bestCost = Infinity;
        scanWin(medR, 1e9);
      }
    }

    // Fallback to full scan if no hint or far from hinted window
    if (hintT === undefined || bestD2 > 45 * 45) {
      bestD2 = Infinity;
      for (let idx = 0; idx < this.sampleN; idx++) {
        const s = this.samples[idx];
        const dx = x - s.pos.x;
        const dz = z - s.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
    }

    const s = this.samples[bestIdx];
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const along = dx * s.tanX + dz * s.tanZ;
    const lateralOffset = dx * s.rightX + dz * s.rightZ;
    const t = wrap01(s.t + along / this.circuitLength);

    this._proj.t = t;
    this._proj.lateralOffset = lateralOffset;
    this._proj.distSq = bestD2;
    return this._proj;
  }
}
