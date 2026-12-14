// Apex Simulation physics: a force-based car (step 2 of docs/apex-elohim/physics-baseline.md).
//
// The arcade step (physics.ts) turns the car kinematically and keeps its velocity along its heading, so it can never slide.
// Here the car is a planar rigid body pushed only by four tyres, aero and rolling resistance:
//   - tyres: Pacejka Magic Formula, combined slip by the similarity method (braking or power in a corner costs side grip),
//     load sensitivity, a lateral relaxation length (the tyre takes a few tenths of a metre to build force), surface grip
//   - wheels: each spins on its own (drive, brake, tyre and rolling torque), integrated implicitly so a locked or spinning
//     wheel is stable at any frame rate; ABS and traction control are controllers on top, not caps
//   - drivetrain: the spec's torque curve rescaled to its quoted power, a launch clutch, auto gearbox with shift cut, an LSD
//     (and a 40/60 centre split on AWD); gearing and drag are set so the car really reaches its quoted top speed
//   - loads: static weight distribution, aero downforce, and longitudinal/lateral transfer through the CG height and a
//     front/rear roll-stiffness split (that split is most of a car's balance)
// Everything runs in fixed substeps of at most 1/360 s, whatever the frame rate. Vertical motion, collisions and the body's
// pitch/roll are shared with the arcade model (physics.ts stepChassisVertical).
import { createCarState, stepCarPhysics, stepChassisVertical, surfaceFactors, type CarInput, type CarState } from './physics';
import type { CarSpec, DynIdentity, RideIdentity, TyreCompound } from './manufacturers';
import type { BoxCollider, SurfaceType } from './world';

export interface DynAssists {
  /** ABS: release a wheel's brake while it is past its peak slip */
  abs: boolean;
  /** traction control: cut drive torque while a driven wheel spins past its peak slip */
  tcs: boolean;
  /** limit steering lock to about what the front tyres can use at this speed (pads and keyboards) */
  steerLimit: boolean;
  /** stability control (Forza's STM): brakes single wheels and trims power when the car rotates more (or less) than the driver asks */
  stm?: boolean;
  /** 0..1: steers into a slide for the driver (Arcade) */
  counterSteer?: number;
  /** 0..1: Arcade stability, a yaw moment that keeps the car near the rotation the driver asks for and holds a slide under driftAngle */
  yawAssist?: number;
  /** the largest slide Arcade stability lets you hold, in radians */
  driftAngle?: number;
  /** Arcade grip, a multiplier on every tyre (1 = the tyre as it is) */
  gripBoost?: number;
}
export const SIM_ASSISTS: DynAssists = { abs: true, tcs: true, steerLimit: true };
export const NO_ASSISTS: DynAssists = { abs: false, tcs: false, steerLimit: false };
/** the two driving models the player picks between: the same car and tyres, different help.
 *  Arcade is the open-world middle ground (grip help, stability that still lets you hold a drift, counter-steer);
 *  Simulation is the tyre as it is, with ABS/TCS/STM and the steering limit as separate toggles. */
export const DRIVE_PRESETS = {
  arcade: { abs: true, tcs: true, steerLimit: true, stm: false, counterSteer: 0.65, yawAssist: 1, driftAngle: (34 * Math.PI) / 180, gripBoost: 1.16 },
  simulation: { abs: true, tcs: true, steerLimit: true, stm: true, counterSteer: 0, yawAssist: 0, gripBoost: 1 },
} satisfies Record<string, DynAssists>;

const G = 9.81;
const RHO = 1.225;
const SIM_HZ = 360;

/** the physical car derived from a CarSpec (cached per spec object) */
export interface DynCar {
  m: number; L: number; a: number; b: number; track: number; h: number; Iz: number; R: number; Iw: number;
  mu: number; muX: number; rearGrip: number; fz0F: number; fz0R: number; alphaP: number; kappaP: number; sigma: number; loadSens: number; cy: number;
  ClA: number; CdA: number; aeroFront: number; crr: number; rollFront: number;
  ratios: number[]; final: number; eta: number; idle: number; redline: number; peakT: number; curve: readonly number[]; peakPowerRpm: number;
  frontDrive: number; brakeTotal: number; brakeFront: number; handbrakeT: number; engineI: number;
  lsdPreload: number; lsdRamp: number; steerMax: number;
  /** suspension: sprung mass, pitch/roll inertia, wheel rate, damping, anti-roll per wheel (front/rear), travel, roll-centre height, anti-dive share */
  ms: number; Ip: number; Ir: number; ksF: number; ksR: number; csF: number; csR: number; rebound: number; karbF: number; karbR: number; travel: number; hrc: number; antiPitch: number;
  /** electric motor: full torque evT up to its base speed, then constant power evP (W) */
  ev: boolean; evT: number; evP: number;
}

const derivedCache = new WeakMap<CarSpec, DynCar>();
const sampleCurve = (curve: readonly number[], f: number): number => {
  const x = Math.min(1, Math.max(0, f)) * (curve.length - 1), i = Math.min(curve.length - 2, Math.floor(x));
  return curve[i] + (curve[i + 1] - curve[i]) * (x - i);
};

/** tyre families: peak slip angle (rad), Magic Formula C (higher = sharper peak and bigger drop past it), relaxation length (m), load sensitivity, grip x */
const TYRES: Record<TyreCompound, { alphaP: number; cy: number; sigma: number; loadSens: number; mu: number; kappaP: number }> = {
  eco: { alphaP: 0.15, cy: 1.2, sigma: 0.55, loadSens: 0.15, mu: 0.97, kappaP: 0.12 },
  touring: { alphaP: 0.14, cy: 1.25, sigma: 0.5, loadSens: 0.13, mu: 1, kappaP: 0.11 },
  sport: { alphaP: 0.125, cy: 1.3, sigma: 0.45, loadSens: 0.12, mu: 1, kappaP: 0.11 },
  semiSlick: { alphaP: 0.1, cy: 1.42, sigma: 0.36, loadSens: 0.1, mu: 1.03, kappaP: 0.09 },
  allTerrain: { alphaP: 0.17, cy: 1.15, sigma: 0.6, loadSens: 0.16, mu: 0.98, kappaP: 0.13 },
};

/** the engine rescaled so its peak power is the quoted power: the torque scale and the peak-power rpm */
function enginePeak(spec: CarSpec): { peakT: number; bestRpm: number } {
  const idle = spec.engine.idleRpm, redline = spec.engine.redlineRpm, curve = spec.engine.torqueCurve;
  let bestP = 0, bestRpm = redline;
  for (let i = 0; i <= 100; i++) {
    const rpm = idle + ((redline - idle) * i) / 100, p = spec.engine.peakTorqueNm * sampleCurve(curve, i / 100) * (rpm * Math.PI / 30);
    if (p > bestP) { bestP = p; bestRpm = rpm; }
  }
  return { peakT: spec.engine.peakTorqueNm * ((spec.engine.peakHp * 745.7) / bestP), bestRpm };
}

/** final drive and drag area that make a gearbox reach the spec's quoted top speed just past peak power */
function gearAndDrag(spec: CarSpec, ratios: number[], final?: number): { final: number; cdA: number } {
  const { peakT, bestRpm } = enginePeak(spec), R = spec.wheelRadius, vTop = spec.topSpeedMps, top = ratios[ratios.length - 1];
  const ev = spec.engine.aspiration === 'Electric';
  // an engine tops out just past peak power; a motor makes its full power from its base speed up, so it tops out near its maximum rpm
  const fin = final ?? ((ev ? spec.engine.redlineRpm * 0.97 : bestRpm * 1.03) * Math.PI / 30) * R / (vTop * top);
  const wTop = vTop * top * fin / R, rpmTop = Math.min(spec.engine.redlineRpm, wTop * 30 / Math.PI);
  const pTop = (ev ? spec.engine.peakHp * 745.7 : peakT * sampleCurve(spec.engine.torqueCurve, (rpmTop - spec.engine.idleRpm) / (spec.engine.redlineRpm - spec.engine.idleRpm)) * (rpmTop * Math.PI / 30)) * 0.9;
  const vAim = vTop * 1.02;                                     // (2% past: the last km/h of a top-speed run come asymptotically slowly)
  const fDrag = pTop / vAim - 0.013 * (spec.massKg * G + 0.5 * RHO * spec.aeroDownforce * 0.25 * vAim * vAim);
  return { final: fin, cdA: Math.min(1.8, Math.max(0.4, (2 * fDrag) / (RHO * vAim * vAim))) };
}

/** a car's tyre-model identity from its make-up (the garage calls this for every stock car). keepFinal: a hand-built spec keeps its own final drive */
export function designDyn(spec: CarSpec, o: { tyre: TyreCompound; frontWeight: number; ratios: number[]; steerMax: number; lsd: number; widthF: number; widthR: number; keepFinal?: boolean; ride?: RideIdentity }): DynIdentity {
  const g = gearAndDrag(spec, o.ratios, o.keepFinal ? spec.finalDrive : undefined);
  return { tyre: o.tyre, frontWeight: o.frontWeight, ratios: [...o.ratios], finalScale: g.final / spec.finalDrive, cdA: Math.round(g.cdA * 1000) / 1000, aero0: spec.aeroDownforce, steerMax: o.steerMax, steerRef: spec.steerMaxRad, lsd: o.lsd, tyreWidthF: o.widthF, tyreWidthR: o.widthR, ...(o.ride ? { ride: o.ride } : {}) };
}

export function dynCar(spec: CarSpec): DynCar {
  const hit = derivedCache.get(spec);
  if (hit) return hit;
  const m = spec.massKg, L = spec.wheelbase, cls = spec.vehicleClass;
  const heavy = cls === 'truck';
  const id = spec.dyn;
  // weight on the front axle: the car's own, or engine placement by drivetrain and class
  const fw = id?.frontWeight ?? (spec.drivetrain === 'FWD' ? 0.6 : cls === 'track' ? 0.44 : heavy ? 0.56 : spec.drivetrain === 'AWD' ? 0.54 : 0.52);
  const a = L * (1 - fw), b = L * fw;
  const h = spec.cgHeightM ?? spec.suspension.rideHeightM + 0.36;
  const R = spec.wheelRadius;
  const idle = spec.engine.idleRpm, redline = spec.engine.redlineRpm, curve = spec.engine.torqueCurve;
  const { peakT, bestRpm } = enginePeak(spec);
  const eta = 0.9, crr = 0.013, aeroFront = 0.45;
  const ClA = spec.aeroDownforce * 0.25;
  // gearing and drag: the car's own (tuning moves the final drive; more downforce adds drag), or derived so it reaches its quoted top speed
  const ratios = id?.ratios ?? spec.gearRatios;
  let final: number, CdA: number;
  if (id) { final = spec.finalDrive * id.finalScale; CdA = id.cdA + 0.12 * 0.25 * (spec.aeroDownforce - id.aero0); }
  else ({ final, cdA: CdA } = gearAndDrag(spec, ratios));
  const mu = spec.corneringGrip * 1.05;
  const brakeTotal = Math.max(spec.brakes.maxTorqueNm * 1.5, 1.3 * mu * m * G * R);
  const perf = cls === 'track' || cls === 'gt' || cls === 'muscle' || cls === 'rally' || cls === 'ev' || spec.engine.peakHp / m > 0.3;
  const tyre = TYRES[id?.tyre ?? (cls === 'track' ? 'semiSlick' : heavy ? 'allTerrain' : 'sport')];
  const lsd = id?.lsd ?? (perf ? 0.45 : 0.1);
  const d: DynCar = {
    m, L, a, b, track: spec.trackWidth, h, Iz: m * a * b * 1.05, R,
    Iw: 14 * R * R * Math.min(2.5, Math.max(0.7, m / 1500)),
    mu: mu * tyre.mu, muX: 1.1,
    // the car's own tyres: each axle's nominal load follows its tyre width (about 16 N per mm), and a staggered rear adds its width to the rear's grip
    rearGrip: id ? Math.min(1.1, Math.sqrt(id.tyreWidthR / id.tyreWidthF)) : spec.drivetrain === 'RWD' ? 1.07 : spec.drivetrain === 'AWD' ? 1.03 : 0.99,
    fz0F: id ? 16 * id.tyreWidthF : (m * G) / 4, fz0R: id ? 16 * id.tyreWidthR : (m * G) / 4,
    alphaP: tyre.alphaP, kappaP: tyre.kappaP, sigma: tyre.sigma, loadSens: tyre.loadSens, cy: tyre.cy,
    ClA, CdA, aeroFront, crr,
    ratios, final, eta, idle, redline, peakT, curve, peakPowerRpm: bestRpm,
    frontDrive: spec.drivetrain === 'FWD' ? 1 : spec.drivetrain === 'AWD' ? 0.4 : 0,
    brakeTotal, brakeFront: spec.brakes.frontBias, handbrakeT: 0.35 * mu * m * G * R, engineI: spec.engine.aspiration === 'Electric' ? 0.06 : 0.22,
    lsdPreload: 20 + 160 * lsd, lsdRamp: 0.05 + 0.6 * lsd, steerMax: id ? id.steerMax * (spec.steerMaxRad / id.steerRef) : spec.steerMaxRad,
    ...(() => {
      // the springs carry the sprung mass; anti-roll bars are sized so the front axle takes rollFront of the roll stiffness (front-biased: the car understeers at the limit)
      const ms = m * 0.88, t = spec.trackWidth, sp = spec.suspension, hrc = 0.3 * h;
      const shared = { ms, Ip: ms * a * b * 0.9, Ir: ms * 0.17 * t * t, travel: sp.travelM, hrc, antiPitch: 0.25 };
      const r = id?.ride;
      if (!r) {
        const ks = sp.springRateNm, rf = spec.drivetrain === 'FWD' ? 0.66 : 0.6;
        const springRoll = ks * t * t / 2, total = 2 * springRoll * (1 + 0.8 * sp.antiRollFactor);
        const kaF = Math.max(0, rf * total - springRoll), kaR = Math.max(0, (1 - rf) * total - springRoll);
        return { ...shared, ksF: ks, ksR: ks, csF: sp.damperNsM, csR: sp.damperNsM, rebound: 1, karbF: kaF / (t * t), karbR: kaR / (t * t), rollFront: rf };
      }
      // the car's own suspension: each corner's spring gives its sprung weight the chosen bounce frequency, the dampers the chosen damping ratio,
      // and the bars top the springs' roll stiffness up to the chosen roll per g, split front/rear. Garage parts scale all three from the stock values.
      const kS = sp.springRateNm / r.springRef, kD = sp.damperNsM / r.damperRef, kA = sp.antiRollFactor / r.arbRef;
      const mF = (ms * fw) / 2, mR = (ms * (1 - fw)) / 2;
      const ksF = mF * (2 * Math.PI * r.hzF) ** 2 * kS, ksR = mR * (2 * Math.PI * r.hzR) ** 2 * kS;
      const csF = 2 * r.zeta * Math.sqrt(ksF * mF) * kD, csR = 2 * r.zeta * Math.sqrt(ksR * mR) * kD;
      // roll stiffness for that roll per g; if one axle's springs alone already exceed its share, the total rises so the front/rear balance
      // still holds (the balance decides understeer vs oversteer, so it wins over the roll angle), and every car keeps at least a light front bar
      const sF = ksF * t * t / 2, sR = ksR * t * t / 2;
      const K = Math.max((ms * G * Math.max(0.05, h - hrc)) / (r.rollGrad * Math.PI / 180), sR / (1 - r.rollFront), (1.1 * sF) / r.rollFront);
      const kaF = Math.max(0, r.rollFront * K - sF) * kA, kaR = Math.max(0, (1 - r.rollFront) * K - sR) * kA;
      return { ...shared, ksF, ksR, csF, csR, rebound: r.rebound, karbF: kaF / (t * t), karbR: kaR / (t * t), rollFront: r.rollFront };
    })(),
    ev: spec.engine.aspiration === 'Electric', evP: spec.engine.peakHp * 745.7, evT: (spec.engine.peakHp * 745.7) / (0.3 * redline * Math.PI / 30),
  };
  derivedCache.set(spec, d);
  return d;
}

interface WheelDyn { w: number; y: number; Fz: number; Fx: number; Fy: number; alpha: number; kappa: number; slide: number; /** combined slip over the peak (1 = at the limit) */ use: number }
interface DynState { wheels: WheelDyn[]; u: number; v: number; r: number; ax: number; ay: number; axR: number; ayR: number;
  /** sprung body: height (m, relative to the static ride), pitch (nose down +), roll (right side down +) and their rates; per-corner compression and the road under each wheel (filtered by the tyre) */
  bodyInit: boolean; yb: number; ybv: number; th: number; thv: number; ph: number; phv: number; comp: number[]; road: number[]; roadV: number[]; gear: number; shift: number; reverseHold: number; tcs: number; lastVel: [number, number]; lastYawRate: number }
const dynStates = new WeakMap<CarState, DynState>();
function dynOf(s: CarState): DynState {
  let d = dynStates.get(s);
  if (!d) {
    d = { wheels: [0, 1, 2, 3].map(() => ({ w: 0, y: 0, Fz: 0, Fx: 0, Fy: 0, alpha: 0, kappa: 0, slide: 0, use: 0 })), u: 0, v: 0, r: 0, ax: 0, ay: 0, axR: 0, ayR: 0, bodyInit: false, yb: 0, ybv: 0, th: 0, thv: 0, ph: 0, phv: 0, comp: [0, 0, 0, 0], road: [0, 0, 0, 0], roadV: [0, 0, 0, 0], gear: 1, shift: 0, reverseHold: 0, tcs: 1, lastVel: [NaN, NaN], lastYawRate: NaN };
    dynStates.set(s, d);
  }
  return d;
}
/** per-wheel tyre telemetry [FL, FR, RL, RR] for HUDs and the test track */
export function dynTelemetry(s: CarState): readonly Readonly<WheelDyn>[] | null { return dynStates.get(s)?.wheels ?? null; }

/** the Magic Formula shape normalised to peak 1 at slip 1 (C sets how far it falls past the peak) */
const mfShape = (C: number, x: number): number => Math.sin(C * Math.atan(Math.tan(Math.PI / (2 * C)) * x));
const CX = 1.5;

export function stepCarDynamics(
  state: CarState, spec: CarSpec, input: CarInput, dt: number,
  terrainHeight: (x: number, z: number) => number, surfaceAt: (x: number, z: number) => SurfaceType, colliders: BoxCollider[],
  assists: DynAssists = SIM_ASSISTS,
): void {
  const frame = Math.min(dt, 0.05);
  if (frame <= 1e-6) return;
  const c = dynCar(spec), d = dynOf(state);
  state.surface = surfaceAt(state.pos.x, state.pos.z);
  state.backfireEvent = false;
  state.suspensionImpact = Math.max(0, state.suspensionImpact - frame * 4.5);
  const surf = surfaceFactors(spec, state.surface);

  // a collision (or a teleport) since the last step changed the world velocity: take the body velocity from it
  const sy0 = Math.sin(state.yaw), cy0 = Math.cos(state.yaw);
  if (state.vel.x !== d.lastVel[0] || state.vel.z !== d.lastVel[1]) {
    const u = state.vel.x * sy0 + state.vel.z * cy0, v = state.vel.x * cy0 - state.vel.z * sy0;
    // a big jump is a respawn or a hard hit: the wheels roll at the new speed and the tyres start unloaded
    if (Math.hypot(u - d.u, v - d.v) > 2 || Number.isNaN(d.lastVel[0])) for (const wh of d.wheels) { wh.w = u / c.R; wh.y = 0; }
    d.u = u; d.v = v;
  }
  if (state.angularVel !== d.lastYawRate) d.r = state.angularVel;

  // steering: calibrated for analog gamepad/touch (crisp tracking, no double-curving) and keyboard/AI (progressive taps, instant snap-back)
  const speed0 = Math.hypot(d.u, d.v), speedRatio = Math.min(1, speed0 / spec.topSpeedMps);
  const grip = assists.gripBoost ?? 1, yawA = assists.yawAssist ?? 0, driftA = assists.driftAngle ?? 0.6;
  const sens = Math.max(0.5, Math.min(1.5, input.steerSens ?? 1));
  const isAnalog = !!input.analogSteer;
  const returning = Math.abs(input.steer) < 0.05 || Math.sign(input.steer) !== Math.sign(state.steerInputSmoothed);
  const steerRate = isAnalog
    ? (returning ? 28 : 24 + (17 - 24) * speedRatio)
    : (returning ? 21 : 14.5 + (8.8 - 14.5) * speedRatio);
  state.steerInputSmoothed += (input.steer - state.steerInputSmoothed) * (1 - Math.exp(-steerRate * frame));
  const steerExp = Math.max(0.65, Math.min(1.65, (isAnalog ? 1.0 : 1.08) / sens));
  const shaped = Math.sign(state.steerInputSmoothed) * Math.pow(Math.abs(state.steerInputSmoothed), steerExp);
  const uAbs0 = Math.max(1, Math.abs(d.u));
  const aeroLoad0 = 1 + (0.5 * RHO * c.ClA * uAbs0 * uAbs0) / (c.m * G);
  const ackermann = Math.atan((c.L * c.mu * grip * surf.grip * aeroLoad0 * G) / (uAbs0 * uAbs0));
  const beta0 = Math.abs(d.u) > 3 ? Math.atan2(d.v, Math.abs(d.u)) : 0;
  // Speed-aware steering envelope: at low/mid speed, a·r/u offsets steer angle so higher slip margin gives crisp turn-in;
  // at high speed, body sideslip beta already contributes to front slip angle, so tapering the margin keeps front tyres right
  // on their Pacejka peak instead of ploughing into understeer at full stick.
  const hiSpeedT = Math.max(0, Math.min(1, (uAbs0 - 16) / 30)); // 0 below ~58 km/h, 1 above ~165 km/h
  const slipMargin = assists.steerLimit
    ? (yawA > 0 ? 1.24 - 0.56 * hiSpeedT : 1.15 - 0.52 * hiSpeedT)
    : (1.65 - 0.65 * hiSpeedT);
  // Extra full-lock authority below 36 km/h for hairpins, intersections, and parking maneuvers
  const lowSpeedUnlock = Math.max(0, 1 - uAbs0 / 10) * (c.steerMax * 0.35);
  const baseLock = Math.min(c.steerMax, ackermann + c.alphaP * slipMargin + lowSpeedUnlock);
  // Counter-steer headroom: when steering into a slide (same sign as beta0), always unlock enough lock to catch and hold the drift
  const counterSteering = shaped * beta0 > 0 && Math.abs(beta0) > 0.06;
  const lock = counterSteering ? Math.min(c.steerMax, Math.max(baseLock, Math.abs(beta0) * 1.15 + c.alphaP)) : baseLock;
  let driverDelta = shaped * lock;
  // Simulated self-aligning torque (assisted steering only): when turning into a building sideslip (e.g. heavy trail-braking),
  // ease excess front lock so front slip stays near peak lateral grip instead of saturating to 20°+ plough understeer.
  if (assists.steerLimit && d.u > 12 && driverDelta * beta0 < 0 && Math.abs(beta0) > 0.05) {
    const satCap = Math.max(Math.abs(driverDelta) * 0.55, ackermann + c.alphaP * 1.25 - Math.abs(beta0) * 0.52);
    if (Math.abs(driverDelta) > satCap) driverDelta = Math.sign(driverDelta) * satCap;
  }
  // Arcade counter-steer: smoothly catches genuine oversteer past 5.7° without fighting intentional turn-in or trail-braking
  let cs = 0;
  if ((assists.counterSteer ?? 0) > 0 && Math.abs(beta0) > 0.10 && d.u > 3) {
    const excessBeta = Math.sign(beta0) * (Math.abs(beta0) - 0.10);
    const overRotating = d.r * beta0 < 0;
    const csGain = (overRotating ? 0.95 : 0.45) * (assists.counterSteer ?? 0);
    cs = excessBeta * csGain;
    if (driverDelta * cs < 0 && Math.abs(beta0) < 0.23) {
      const maxOpposing = Math.max(0, Math.abs(driverDelta) * 0.35);
      cs = Math.sign(cs) * Math.min(Math.abs(cs), maxOpposing);
    }
  }
  const delta = Math.max(-c.steerMax, Math.min(c.steerMax, driverDelta + cs));
  state.steerAngle = delta;

  // reverse: hold the brake at a standstill (snappy Forza-style engagement)
  if (d.gear > 0 && d.u < 0.6 && input.brake > 0.25 && input.throttle < 0.05) { d.reverseHold += frame; if (d.reverseHold > 0.16) d.gear = -1; }
  else d.reverseHold = 0;
  if (d.gear === -1 && input.throttle > 0.2 && d.u > -0.6) d.gear = 1;
  const rev = d.gear === -1;
  const throttle = rev ? input.brake : input.throttle, brake = rev ? input.throttle : input.brake;

  const n = Math.max(1, Math.ceil(frame * SIM_HZ)), h = frame / n;
  // the ground under each wheel this frame (end of the frame), against the plane the body sits on
  {
    const sy = Math.sin(state.yaw), cy = Math.cos(state.yaw), ht = spec.trackWidth / 2, px = state.pos.x + state.vel.x * frame, pz = state.pos.z + state.vel.z * frame;
    const off = [[c.a, ht], [c.a, -ht], [-c.b, ht], [-c.b, -ht]];
    const g = off.map(([f, l]) => terrainHeight(px + sy * f + cy * l, pz + cy * f - sy * l));
    if (!d.bodyInit || g.some((x, i) => Math.abs(x - d.road[i]) > 1.5)) {        // first step, a respawn or a cliff: settle the body on the ground as it is
      d.road = g.slice(); d.roadV = [0, 0, 0, 0]; d.comp = [0, 0, 0, 0];
      const gm = (g[0] + g[1] + g[2] + g[3]) / 4;
      d.yb = gm; d.ybv = 0; d.th = ((g[2] + g[3]) - (g[0] + g[1])) / 2 / c.L; d.thv = 0; d.ph = ((g[0] + g[2]) - (g[1] + g[3])) / 2 / c.track; d.phv = 0;
      d.bodyInit = true;
    }
    for (let i = 0; i < 4; i++) d.roadV[i] = (g[i] - d.road[i]) / frame;       // the tyre's own spring and the unsprung mass smooth this (below)
  }
  const halfT = c.track / 2;
  // wheel positions (forward, left) from the CG: FL, FR, RL, RR
  const pf = [c.a, c.a, -c.b, -c.b], pl = [halfT, -halfT, halfT, -halfT];
  const driveShare = [c.frontDrive / 2, c.frontDrive / 2, (1 - c.frontDrive) / 2, (1 - c.frontDrive) / 2];
  const brakeShare = [c.brakeFront / 2, c.brakeFront / 2, (1 - c.brakeFront) / 2, (1 - c.brakeFront) / 2];
  let rpm = state.rpm, engineTorque = 0;
  const airborne = state.isAirborne;

  const escBrake = [0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    const { u, v, r } = d;
    // the rotation the driver is asking for: realistic bicycle-model yaw target including aero downforce & grip boost
    const uR = Math.max(1, Math.abs(u));
    const down = 0.5 * RHO * c.ClA * u * u;
    const aeroLoad = 1 + down / (c.m * G);
    const rCap = (c.mu * grip * surf.grip * aeroLoad * G * 1.08) / uR;
    const rRef = Math.max(-rCap, Math.min(rCap, (u * Math.tan(driverDelta)) / (c.L * (1 + (u * u) / 4200))));
    const beta = Math.abs(u) > 3 ? Math.atan2(v, Math.abs(u)) : 0;
    // STM: sport stability control — catches true oversteer smoothly without killing trail-braking turn-in,
    // and applies gentle inside-rear brake-vectoring when pushing wide
    escBrake.fill(0);
    let stmCut = 1;
    if (assists.stm && !airborne && u > 8) {
      const overYaw = Math.abs(r) > Math.abs(rRef) + 0.08 && (Math.sign(r) === Math.sign(rRef) || Math.abs(rRef) < 0.03) ? Math.abs(r) - Math.abs(rRef) - 0.08 : 0;
      const slideThresh = r * beta < 0 ? 0.115 : 0.18;
      const slide = Math.max(0, Math.abs(beta) - slideThresh);
      const e = Math.max(overYaw, slide * 2.2);
      if (e > 0) {
        const trailScale = Math.max(0.45, 1 - 0.50 * brake);
        escBrake[r > 0 ? 1 : 0] = Math.min(0.34 * c.brakeTotal, 5600 * e) * trailScale;
        stmCut = Math.max(0.22, 1 - e * 2.8);
      } else if (Math.abs(rRef) > 0.06 && Math.abs(r) < Math.abs(rRef) - 0.07) {
        escBrake[rRef > 0 ? 2 : 3] = Math.min(0.18 * c.brakeTotal, 3400 * (Math.abs(rRef) - Math.abs(r) - 0.07));
      }
    }
    // loads from the suspension: the sprung body heaves, pitches and rolls on four springs, dampers and two anti-roll bars.
    // The road moves each corner; acceleration pitches and rolls the body through the CG height (less what the linkage carries
    // straight to the tyres: the roll centre and anti-dive). Each tyre carries its corner's spring + damper + bar, the unsprung weight and that direct share.
    const fz = [0, 0, 0, 0];
    {
      const tyreLag = 1 - Math.exp(-h / 0.012);                               // tyre and unsprung mass: the wheel follows the road in ~12 ms
      const ms = c.ms, mu = c.m - c.ms;
      const sF = (ms * G * c.b) / c.L / 2, sR = (ms * G * c.a) / c.L / 2;     // static sprung load per corner
      const stat = [sF, sF, sR, sR];
      const comp = d.comp, compV = [0, 0, 0, 0], F = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const target = d.road[i] + d.roadV[i] * h;
        const rNew = d.road[i] + (target - d.road[i]) * tyreLag;
        const rV = (rNew - d.road[i]) / h;
        d.road[i] = rNew;
        // corner height of the body (nose down lowers the front, right side down lowers the right)
        const yc = d.yb - d.th * pf[i] + d.ph * pl[i];
        const ycV = d.ybv - d.thv * pf[i] + d.phv * pl[i];
        comp[i] = d.road[i] - yc; compV[i] = rV - ycV;
      }
      for (let i = 0; i < 4; i++) {
        const o = i ^ 1, front = i < 2, karb = front ? c.karbF : c.karbR, ks = front ? c.ksF : c.ksR;
        // dampers: softer in bump (compressing), firmer in rebound, so the wheel soaks a kerb and the body settles back slowly
        const v = Math.max(-3, Math.min(3, compV[i])), cs = (front ? c.csF : c.csR) * (v > 0 ? 2 / (1 + c.rebound) : (2 * c.rebound) / (1 + c.rebound));
        let f = stat[i] + ks * comp[i] + cs * v + karb * (comp[i] - comp[o]);
        if (comp[i] > c.travel) f += ks * 12 * (comp[i] - c.travel);           // bump stop
        F[i] = airborne ? 0 : Math.max(0, f);
      }
      // the body: forces from the corners, gravity, downforce, and the inertial pitch/roll moments the linkage does not carry
      const Fsum = F[0] + F[1] + F[2] + F[3];
      const hb = c.h - c.hrc;
      const Mp = -ms * d.axR * c.h * (1 - c.antiPitch) + down * (c.aeroFront - c.b / c.L) * c.L - (F[0] + F[1]) * c.a + (F[2] + F[3]) * c.b;
      const Mr = ms * d.ayR * hb + (F[0] + F[2]) * (c.track / 2) - (F[1] + F[3]) * (c.track / 2);
      d.ybv += ((Fsum - ms * G - down) / ms) * h; d.yb += d.ybv * h;
      d.thv += (Mp / c.Ip) * h; d.th += d.thv * h;
      d.phv += (Mr / c.Ir) * h; d.ph += d.phv * h;
      // what goes to the tyres: the corner force, the unsprung weight, and the direct (linkage) transfer
      const dirLon = (c.m * d.axR * c.h * c.antiPitch + mu * d.axR * c.R) / c.L / 2;
      const dirLatF = ((c.m * c.b) / c.L) * d.ayR * c.hrc / c.track, dirLatR = ((c.m * c.a) / c.L) * d.ayR * c.hrc / c.track;
      const dir = [-dirLon - dirLatF, -dirLon + dirLatF, dirLon - dirLatR, dirLon + dirLatR];
      for (let i = 0; i < 4; i++) fz[i] = airborne || F[i] <= 0 ? 0 : Math.max(0, F[i] + (mu * G) / 4 + dir[i]);
    }

    // engine and gearbox (the driven wheels' mean speed sets the revs)
    let wDriven = 0;
    for (let i = 0; i < 4; i++) wDriven += d.wheels[i].w * driveShare[i];
    const gr = rev ? -3.2 : c.ratios[Math.max(0, d.gear - 1)];
    const ratio = gr * c.final;
    const rpmWheels = Math.abs(wDriven * ratio) * 30 / Math.PI;
    if (d.shift > 0) d.shift = Math.max(0, d.shift - h);
    if (!rev && d.shift === 0) {
      if (d.gear < c.ratios.length && rpmWheels > c.redline * 0.97) { d.gear++; d.shift = 0.12; state.backfireEvent = spec.engine.aspiration !== 'Electric'; }
      else if (d.gear > 1 && rpmWheels * (c.ratios[d.gear - 2] / c.ratios[d.gear - 1]) < c.redline * 0.7) { d.gear--; d.shift = 0.08; }
    }
    const launchRpm = spec.engine.aspiration === 'Electric' ? 0 : d.gear === 1 || rev ? c.idle + throttle * 0.5 * (c.redline - c.idle) : 0;   // a motor needs no clutch
    const clutchSlip = rpmWheels < launchRpm;
    rpm = Math.min(c.redline, Math.max(c.idle, clutchSlip ? launchRpm : rpmWheels));
    const frac = (rpm - c.idle) / (c.redline - c.idle);
    let Te = 0;
    if (d.shift === 0 && rpmWheels < c.redline * 1.01) {
      Te = c.ev ? throttle * Math.min(c.evT, c.evP / Math.max(1, rpm * Math.PI / 30)) : throttle * c.peakT * sampleCurve(c.curve, frac);
      if (throttle < 0.05 && !clutchSlip && rpmWheels > c.idle * 1.2) Te = -0.12 * c.peakT * frac;   // engine braking
    }
    engineTorque = Te;
    // traction control: trims the torque while a driven wheel is spinning past its peak
    // (it watches each driven tyre's whole grip budget: power on in a corner costs side grip, so it trims there too)
    let maxUse = 0;
    for (let i = 0; i < 4; i++) if (driveShare[i] > 0 && d.wheels[i].kappa * Math.sign(ratio || 1) > 0.02) maxUse = Math.max(maxUse, d.wheels[i].use);
    const tcsTarget = assists.tcs && Te > 0 && maxUse > 0.97 ? Math.max(0.1, 1 - (maxUse - 0.97) * 3) : 1;
    d.tcs += (tcsTarget - d.tcs) * Math.min(1, h * (tcsTarget < d.tcs ? 60 : 8));
    const declutch = input.handbrake;                                          // the handbrake declutches, so it can lock the rears on any drivetrain
    const Tin = declutch ? 0 : Te * d.tcs * stmCut * ratio * c.eta;                    // torque into the axle(s)
    const engaged = d.shift === 0 && !clutchSlip && d.gear !== 0 && !declutch;
    const Ieng = engaged ? c.engineI * ratio * ratio : 0;

    // differential(s): split, then a clutch LSD moves torque from the faster wheel to the slower one, up to its lock
    const T = [0, 0, 0, 0];
    const axle = (iL: number, iR: number, Ta: number): void => {
      const lockT = c.lsdPreload + c.lsdRamp * Math.abs(Ta);
      const Ieff = c.Iw + Ieng / 2;
      const dT = Math.max(-lockT, Math.min(lockT, (0.5 * Ieff * (d.wheels[iL].w - d.wheels[iR].w)) / h));
      T[iL] = Ta / 2 - dT; T[iR] = Ta / 2 + dT;
    };
    if (c.frontDrive > 0) axle(0, 1, Tin * c.frontDrive);
    if (c.frontDrive < 1) axle(2, 3, Tin * (1 - c.frontDrive));

    let Ff = 0, Fl = 0, Mz = 0;
    for (let i = 0; i < 4; i++) {
      const wh = d.wheels[i];
      wh.Fz = fz[i];
      const steerI = i < 2 ? delta : 0, cs = Math.cos(steerI), sn = Math.sin(steerI);
      const pu = u - r * pl[i], pv = v + r * pf[i];                       // contact patch velocity, body frame
      const Vx = pu * cs + pv * sn, Vy = -pu * sn + pv * cs;               // ... and wheel frame
      // lateral: the tyre's deflection relaxes toward the slip over its relaxation length
      const kr = Math.abs(Vx) / c.sigma;
      wh.y = kr * h > 1e-4 ? Vy / kr + (wh.y - Vy / kr) * Math.exp(-kr * h) : wh.y + Vy * h;
      const yMax = c.sigma * Math.tan(1.3);
      wh.y = Math.max(-yMax, Math.min(yMax, wh.y));
      wh.alpha = Math.atan(wh.y / c.sigma);
      const denom = Math.max(Math.abs(Vx), 2.5);
      wh.kappa = (wh.w * c.R - Vx) / denom;
      // combined slip, Magic Formula
      const muE = c.mu * grip * (i >= 2 ? c.rearGrip : 1) * surf.grip * Math.max(0.6, Math.min(1.15, 1 - c.loadSens * (wh.Fz / (i < 2 ? c.fz0F : c.fz0R) - 1)));
      const D = muE * wh.Fz;
      const sx = wh.kappa / c.kappaP, syN = wh.alpha / c.alphaP, sig = Math.hypot(sx, syN);
      let Fx = 0, Fy = 0, kSlope = 0;
      if (sig > 1e-9 && D > 0) {
        const C = (CX * sx * sx + c.cy * syN * syN) / (sig * sig);
        const f = mfShape(C, sig);
        Fx = (D * c.muX * f * sx) / sig; Fy = (-D * f * syN) / sig;
        kSlope = ((D * c.muX * CX * Math.tan(Math.PI / (2 * CX))) / c.kappaP / denom) * (sig < 1 ? 1 - 0.85 * sig : 0.08);
      } else if (D > 0) kSlope = (D * c.muX * CX * Math.tan(Math.PI / (2 * CX))) / c.kappaP / denom;
      const lowV = Math.max(0, 1 - Math.hypot(pu, pv) / 3);
      Fy -= lowV * wh.Fz * 0.6 * Vy;                                       // parking-speed damping of the tyre spring
      wh.use = sig;
      wh.slide = Math.min(1, Math.max(0, (sig - 0.9) / 1.4));
      // wheel spin, implicit in the tyre force so a lock or a burnout is stable
      const Iw = c.Iw + (driveShare[i] > 0 ? (Ieng * driveShare[i]) : 0);
      const rr = c.crr * wh.Fz * c.R * Math.sign(wh.w);
      const inertia = Iw + h * kSlope * c.R * c.R;
      let w = wh.w + (h * (T[i] - Fx * c.R - rr)) / inertia;
      let TbDriver = brake * c.brakeTotal * brakeShare[i];
      const TbHand = input.handbrake && i >= 2 ? c.handbrakeT : 0;
      let TbEsc = escBrake[i];
      // Proportional ABS + Cornering Brake Control (CBC): holds peak braking traction straight ahead and reserves lateral grip
      // on steering wheels when turning so trail-braking stays sharp, communicative, and lock-free even on unloaded inside tyres.
      if (assists.abs && Math.abs(Vx) > 1.5 && !(input.handbrake && i >= 2)) {
        const steerDemand = i < 2 ? Math.min(1, Math.abs(driverDelta) / Math.max(0.06, baseLock)) : 0;
        const latLoad = Math.min(1, Math.max(Math.abs(wh.alpha) / c.alphaP, steerDemand * 0.6));
        const cbcDrop = i < 2 ? (yawA > 0 ? 0.28 : 0.22) : 0.12;
        const kTarget = c.kappaP * (0.98 - cbcDrop * latLoad);
        const brakeSlip = -wh.kappa * Math.sign(Vx);
        if (brake > 0.03 && brakeSlip > kTarget * 0.84) {
          const absScale = Math.max(0, Math.min(1, 1 - (brakeSlip - kTarget * 0.84) / (kTarget * 0.34)));
          TbDriver *= absScale;
        }
        if (TbEsc > 0 && brakeSlip > c.kappaP * 1.05) {
          TbEsc *= Math.max(0, Math.min(1, 1 - (brakeSlip - c.kappaP * 1.05) / (c.kappaP * 0.35)));
        }
      }
      const Tb = TbDriver + TbHand + TbEsc;
      const dwB = (h * Tb) / inertia;
      w = Math.abs(w) <= dwB ? 0 : w - Math.sign(w) * dwB;
      wh.w = w;
      wh.Fx = Fx; wh.Fy = Fy;
      // into the body frame
      const bf = Fx * cs - Fy * sn, bl = Fx * sn + Fy * cs;
      Ff += bf; Fl += bl; Mz += pf[i] * bl - pl[i] * bf;
    }
    // aero drag and off-road drag
    const sp = Math.hypot(u, v);
    if (sp > 0.05) {
      const drag = 0.5 * RHO * c.CdA * sp * sp + (airborne ? 0 : surf.drag * 1500);
      Ff -= (drag * u) / sp; Fl -= (drag * v) / sp;
    }
    const ax = Ff / c.m, ay = Fl / c.m;
    // Arcade stability: responsive turn-in tracking + smooth over-rotation damping, loosening gracefully during intentional drifts up to driftAngle
    if (yawA > 0 && !airborne && Math.abs(u) > 4) {
      const drifting = Math.abs(beta) > 0.12 && (throttle > 0.3 || input.handbrake);
      const err = r - rRef;
      const overRot = Math.abs(r) > Math.abs(rRef) && (Math.sign(r) === Math.sign(rRef) || Math.abs(rRef) < 0.04);
      const follow = (input.handbrake ? 0.08 : drifting ? 0.22 : overRot ? 1.15 : 0.65) * 6.5;
      const over = Math.abs(beta) > driftA ? (Math.abs(beta) - driftA) * Math.sign(beta) : 0;
      Mz += yawA * c.Iz * (-follow * err + 50 * over);
    }
    d.r = airborne ? r * Math.exp(-0.3 * h) : r + (Mz / c.Iz) * h;
    d.u = u + (ax + r * v) * h;
    d.v = v + (ay - r * u) * h;
    // hold still at a standstill (no creep on the tyre springs)
    if (!airborne && Math.hypot(d.u, d.v) < 0.25 && throttle < 0.05 && (brake > 0.05 || input.handbrake || Math.abs(d.r) < 0.05)) {
      d.u = 0; d.v = 0; d.r = 0;
      for (const wh of d.wheels) { wh.w = 0; wh.y *= 0.9; }
    }
    const lag = 1 - Math.exp(-h / 0.06);                                    // the body takes a moment to settle onto its springs
    d.ax += (ax - d.ax) * lag; d.ay += (ay - d.ay) * lag;
    d.axR = ax; d.ayR = ay;
    state.yaw += d.r * h;
    const sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
    state.vel.x = sy * d.u + cy * d.v; state.vel.z = cy * d.u - sy * d.v;
    state.pos.x += state.vel.x * h; state.pos.z += state.vel.z * h;
  }
  state.angularVel = d.r;

  // vertical motion, collisions, pitch and roll: shared with the arcade model
  const sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
  stepChassisVertical(state, spec, frame, d.ax, -d.ay, 0.5 * RHO * c.ClA * d.u * d.u, sy, cy, cy, -sy, terrainHeight, colliders);
  d.lastVel = [state.vel.x, state.vel.z];
  d.lastYawRate = state.angularVel;
  if (state.vel.x * sy + state.vel.z * cy !== d.u) { d.u = state.vel.x * sy + state.vel.z * cy; d.v = state.vel.x * cy - state.vel.z * sy; }

  // what the rest of the game reads
  state.speedMps = Math.hypot(state.vel.x, state.vel.z);
  state.forwardSpeed = d.u;
  state.lateralSpeed = d.v;
  for (let i = 0; i < 4; i++) { state.wheelLoadN[i] = d.wheels[i].Fz; state.wheelSlip[i] = state.isAirborne ? 0 : d.wheels[i].slide; }
  if (!state.isAirborne) {
    for (let i = 0; i < 4; i++) state.wheelCompression[i] = Math.max(-c.travel, Math.min(c.travel, d.comp[i]));
    state.pitch = Math.max(-0.095, Math.min(0.095, d.th - ((d.road[2] + d.road[3]) - (d.road[0] + d.road[1])) / 2 / c.L));
    state.roll = Math.max(-0.11, Math.min(0.11, d.ph - ((d.road[0] + d.road[2]) - (d.road[1] + d.road[3])) / 2 / c.track));
  }
  const spinW = c.frontDrive === 1 ? (d.wheels[0].w + d.wheels[1].w) / 2 : (d.wheels[2].w + d.wheels[3].w) / 2;
  state.wheelSpin += spinW * frame;
  const beta = state.speedMps > 3 ? Math.atan2(Math.abs(d.v), Math.abs(d.u)) : 0;
  state.isDrifting = !state.isAirborne && state.speedMps > 11 && beta > (7 * Math.PI) / 180;
  state.isBraking = brake > 0.05 || input.handbrake;
  const lift = state.prevThrottle > 0.55 && input.throttle < 0.15 && (rpm - c.idle) / (c.redline - c.idle) > 0.56;
  if (lift && spec.engine.aspiration !== 'Electric') state.backfireEvent = true;
  state.prevThrottle = input.throttle;
  const rpmFrac = (rpm - c.idle) / (c.redline - c.idle);
  const boostT = spec.engine.aspiration === 'Twin-Turbo' ? throttle * Math.min(1, Math.max(0, (rpmFrac - 0.18) / 0.65)) : spec.engine.aspiration === 'Supercharged' ? throttle * (0.35 + 0.65 * rpmFrac) : throttle * rpmFrac;
  state.turboBoost += (boostT - state.turboBoost) * (1 - Math.exp(-(boostT > state.turboBoost ? 5.5 : 8.5) * frame));
  state.rpm += (rpm - state.rpm) * (1 - Math.exp(-30 * frame));
  state.shiftTimer = d.shift;
  state.gear = rev ? -1 : state.speedMps < 0.4 && input.throttle < 0.05 ? 0 : d.gear;
  state.prevGear = d.gear;
  // brake rotors: heat from the brake work, cooled by speed
  const work = state.isBraking && state.speedMps > 4 ? brake * frame * 1.45 : 0;
  const cool = spec.brakes.coolingRate * (0.35 + speedRatio * 1.85) * frame;
  for (let i = 0; i < 4; i++) state.brakeTemp[i] = Math.min(1, Math.max(0, state.brakeTemp[i] + work * (i < 2 ? c.brakeFront : 1 - c.brakeFront) * 2 - cool));
  void engineTorque;
}

// ── measured performance (the garage card): what this spec really does on the chosen driving model, not a formula ──
export type DriveModelId = 'classic' | 'arcade' | 'simulation';
export const DRIVE_MODEL_LABEL: Record<DriveModelId, string> = { classic: 'Classic', arcade: 'Arcade', simulation: 'Simulation' };
/** the driving model picked in Settings > Driving (Classic until the player picks; ?physics= overrides, as in the game) */
export function currentDriveModel(): DriveModelId {
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('physics') : null;
    if (q === 'sim' || q === 'simulation') return 'simulation';
    if (q === 'arcade' || q === 'classic') return q;
    const m = typeof localStorage !== 'undefined' ? (JSON.parse(localStorage.getItem('apex.assist') ?? 'null') as { model?: string } | null)?.model : undefined;
    return m === 'arcade' || m === 'simulation' ? m : 'classic';
  } catch { return 'classic'; }
}
const perfCache = new Map<string, { zeroTo100: number; topKmh: number }>();
/** 0-100 km/h from a standing start on flat asphalt and the top speed, on a driving model (default: the one the player picked). Cached per spec and model. */
export function measurePerformance(spec: CarSpec, model: DriveModelId = currentDriveModel()): { zeroTo100: number; topKmh: number } {
  const key = model + JSON.stringify([spec.massKg, spec.engine.peakHp, spec.engine.peakTorqueNm, spec.engine.redlineRpm, spec.engine.torqueCurve, spec.engine.aspiration, spec.finalDrive, spec.gearRatios,
    spec.topSpeedMps, spec.corneringGrip, spec.aeroDownforce, spec.drivetrain, spec.wheelRadius, spec.wheelbase, spec.cgHeightM, spec.suspension.rideHeightM, spec.brakes.maxTorqueNm, spec.dyn]);
  const hit = perfCache.get(key);
  if (hit) return hit;
  const flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
  const idle: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }, go: CarInput = { ...idle, throttle: 1 };
  const s = createCarState(0, 0, 0, Math.PI / 2);
  let r: { zeroTo100: number; topKmh: number };
  if (model === 'classic') {
    // Classic: drive it flat out until it stops gaining
    const dt = 1 / 60, step = (i: CarInput): void => stepCarPhysics(s, spec, i, dt, flat, asphalt, []);
    for (let t = 0; t < 0.5; t += dt) step(idle);
    let t = 0, t100 = 40, last = 0;
    for (; t < 150; t += dt) {
      step(go);
      if (t100 === 40 && s.forwardSpeed >= 100 / 3.6) t100 = t + dt;
      if (Math.round(t / dt) % 180 === 0) { if (t > 10 && s.forwardSpeed - last < 0.01) break; last = s.forwardSpeed; }
    }
    r = { zeroTo100: Math.round(t100 * 100) / 100, topKmh: Math.round(s.forwardSpeed * 3.6) };
  } else {
    const c = dynCar(spec), assists = DRIVE_PRESETS[model];
    // top speed: the highest speed at which some gear still has more power at the wheels than drag and rolling resistance take
    let topMps = 0;
    for (let v = 5; v < 140; v += 0.1) {
      let pw = 0;
      for (const g of c.ratios) {
        const w = (v * g * c.final) / c.R, rpm = (w * 30) / Math.PI;
        if (rpm > c.redline * 1.01 || rpm < c.idle) continue;
        const t = c.ev ? Math.min(c.evT, c.evP / w) : c.peakT * sampleCurve(c.curve, (rpm - c.idle) / (c.redline - c.idle));
        pw = Math.max(pw, t * w * c.eta);
      }
      const need = (0.5 * RHO * c.CdA * v * v + c.crr * (c.m * G + 0.5 * RHO * c.ClA * v * v)) * v;
      if (pw >= need) topMps = v; else if (topMps > 0) break;
    }
    const dt = 1 / 120;
    for (let t = 0; t < 0.5; t += dt) stepCarDynamics(s, spec, idle, dt, flat, asphalt, [], assists);
    let t = 0;
    while (s.forwardSpeed < 100 / 3.6 && t < 40) { stepCarDynamics(s, spec, go, dt, flat, asphalt, [], assists); t += dt; }
    r = { zeroTo100: Math.round(t * 100) / 100, topKmh: Math.round(topMps * 3.6) };
  }
  if (perfCache.size > 400) perfCache.clear();
  perfCache.set(key, r);
  return r;
}

// ── AI drivers on the tyre model ─────────────────────────────────────────────────────────────────────────────
// Race rivals and pursuit cars drive the same model the player picked, so a race is fair on every model. An AI driver never
// switches its aids off: it gets the model's preset plus stability management and a driver's catch when the tail steps out.

/** the aids an AI driver uses on a model (null: Classic, the old arcade step) */
export function aiAssists(model: DriveModelId): DynAssists | null {
  if (model === 'classic') return null;
  const p = DRIVE_PRESETS[model];
  return { ...p, stm: model === 'simulation', counterSteer: Math.max(p.counterSteer, 0.6) };
}

/** one AI step on its model: Classic, or the tyre model with the AI's aids */
export function stepAiCar(
  state: CarState, spec: CarSpec, input: CarInput, dt: number,
  terrainHeight: (x: number, z: number) => number, surfaceAt: (x: number, z: number) => SurfaceType, colliders: BoxCollider[],
  assists: DynAssists | null,
): void {
  if (assists) stepCarDynamics(state, spec, input, dt, terrainHeight, surfaceAt, colliders, assists);
  else stepCarPhysics(state, spec, input, dt, terrainHeight, surfaceAt, colliders);
}

const limitCache = new Map<string, { latAccel: number; brakeDecel: number }>();
/** what an AI driver can plan on, measured on the tyre model rather than guessed: peak cornering acceleration at 90 km/h
 *  (a slow steering ramp at held speed) and the mean deceleration of a full stop from 100 km/h, flat asphalt, m/s². Cached per spec and aids. */
export function aiLimits(spec: CarSpec, assists: DynAssists): { latAccel: number; brakeDecel: number } {
  const key = JSON.stringify([assists, spec.massKg, spec.engine.peakHp, spec.corneringGrip, spec.aeroDownforce, spec.drivetrain, spec.wheelbase, spec.trackWidth,
    spec.cgHeightM, spec.suspension, spec.brakes.maxTorqueNm, spec.brakes.frontBias, spec.dyn]);
  const hit = limitCache.get(key);
  if (hit) return hit;
  const flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt', dt = 1 / 120;
  const launch = (v: number): CarState => {
    const s = createCarState(0, 0, 0, 0);
    for (let t = 0; t < 0.3; t += dt) stepCarDynamics(s, spec, { throttle: 0, brake: 0, steer: 0, handbrake: false }, dt, flat, asphalt, [], assists);
    s.vel.set(Math.sin(s.yaw) * v, 0, Math.cos(s.yaw) * v);                    // a jump in velocity: the wheels are spun up to match
    return s;
  };
  // cornering: hold 25 m/s and wind the steering on over 5 s; the peak of a 0.25 s average of v·yaw rate
  const vHold = 25, s = launch(vHold);
  let lat = 0, avg = 0;
  for (let t = 0; t < 5; t += dt) {
    const throttle = Math.max(0, Math.min(1, (vHold - s.speedMps) * 0.4 + 0.15));
    stepCarDynamics(s, spec, { throttle, brake: 0, steer: Math.min(1, t / 4.5), handbrake: false }, dt, flat, asphalt, [], assists);
    avg += (Math.abs(s.speedMps * s.angularVel) - avg) * (dt / 0.25);
    if (s.speedMps > vHold * 0.85) lat = Math.max(lat, avg);
  }
  // braking: 100 km/h to 3 m/s, mean deceleration from the distance it took
  const b = launch(100 / 3.6), x0 = b.pos.x, z0 = b.pos.z;
  for (let t = 0; t < 12 && (t < 0.05 || b.speedMps > 3); t += dt) stepCarDynamics(b, spec, { throttle: 0, brake: 1, steer: 0, handbrake: false }, dt, flat, asphalt, [], assists);
  const dist = Math.max(1, Math.hypot(b.pos.x - x0, b.pos.z - z0));
  const r = { latAccel: Math.max(4, lat), brakeDecel: Math.max(4, ((100 / 3.6) ** 2 - b.speedMps ** 2) / (2 * dist)) };
  if (limitCache.size > 200) limitCache.clear();
  limitCache.set(key, r);
  return r;
}
