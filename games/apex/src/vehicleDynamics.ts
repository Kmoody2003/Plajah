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
import { stepChassisVertical, surfaceFactors, type CarInput, type CarState } from './physics';
import type { CarSpec } from './manufacturers';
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
  arcade: { abs: true, tcs: true, steerLimit: true, stm: false, counterSteer: 0.65, yawAssist: 1, driftAngle: (34 * Math.PI) / 180, gripBoost: 1.12 },
  simulation: { abs: true, tcs: true, steerLimit: true, stm: true, counterSteer: 0, yawAssist: 0, gripBoost: 1 },
} satisfies Record<string, DynAssists>;

const G = 9.81;
const RHO = 1.225;
const SIM_HZ = 360;

/** the physical car derived from a CarSpec (cached per spec object) */
export interface DynCar {
  m: number; L: number; a: number; b: number; track: number; h: number; Iz: number; R: number; Iw: number;
  mu: number; muX: number; rearGrip: number; alphaP: number; kappaP: number; sigma: number; loadSens: number;
  ClA: number; CdA: number; aeroFront: number; crr: number; rollFront: number;
  ratios: number[]; final: number; eta: number; idle: number; redline: number; peakT: number; curve: readonly number[]; peakPowerRpm: number;
  frontDrive: number; brakeTotal: number; brakeFront: number; handbrakeT: number; engineI: number;
  lsdPreload: number; lsdRamp: number; steerMax: number;
}

const derivedCache = new WeakMap<CarSpec, DynCar>();
const sampleCurve = (curve: readonly number[], f: number): number => {
  const x = Math.min(1, Math.max(0, f)) * (curve.length - 1), i = Math.min(curve.length - 2, Math.floor(x));
  return curve[i] + (curve[i + 1] - curve[i]) * (x - i);
};

export function dynCar(spec: CarSpec): DynCar {
  const hit = derivedCache.get(spec);
  if (hit) return hit;
  const m = spec.massKg, L = spec.wheelbase, cls = spec.vehicleClass;
  const heavy = cls === 'truck';
  // weight on the front axle: engine placement by drivetrain and class
  const fw = spec.drivetrain === 'FWD' ? 0.6 : cls === 'track' ? 0.44 : heavy ? 0.56 : spec.drivetrain === 'AWD' ? 0.54 : 0.52;
  const a = L * (1 - fw), b = L * fw;
  const h = spec.cgHeightM ?? spec.suspension.rideHeightM + 0.36;
  const R = spec.wheelRadius;
  // engine: the torque curve rescaled so its peak power is the quoted power
  const idle = spec.engine.idleRpm, redline = spec.engine.redlineRpm, curve = spec.engine.torqueCurve;
  let bestP = 0, bestRpm = redline;
  for (let i = 0; i <= 100; i++) {
    const rpm = idle + ((redline - idle) * i) / 100, p = spec.engine.peakTorqueNm * sampleCurve(curve, i / 100) * (rpm * Math.PI / 30);
    if (p > bestP) { bestP = p; bestRpm = rpm; }
  }
  const peakW = spec.engine.peakHp * 745.7;
  const peakT = spec.engine.peakTorqueNm * (peakW / bestP);
  const eta = 0.9, crr = 0.013, aeroFront = 0.45;
  const ClA = spec.aeroDownforce * 0.25;
  // gearing: the top gear puts the quoted top speed just past peak power
  const ratios = spec.gearRatios, top = ratios[ratios.length - 1], vTop = spec.topSpeedMps;
  const final = (bestRpm * 1.03 * Math.PI / 30) * R / (vTop * top);
  // drag: at the top speed, the power at the wheels meets drag plus rolling resistance
  const wTop = vTop * top * final / R, rpmTop = wTop * 30 / Math.PI;
  const pTop = peakT * sampleCurve(curve, (rpmTop - idle) / (redline - idle)) * wTop * eta;
  // (aimed 2% past the quoted speed: the last few km/h of a top-speed run come asymptotically slowly)
  const vAim = vTop * 1.02;
  const fDrag = pTop / vAim - crr * (m * G + 0.5 * RHO * ClA * vAim * vAim);
  const CdA = Math.min(1.8, Math.max(0.4, (2 * fDrag) / (RHO * vAim * vAim)));
  const mu = spec.corneringGrip * 1.05;
  const brakeTotal = Math.max(spec.brakes.maxTorqueNm * 1.5, 1.3 * mu * m * G * R);
  const perf = cls === 'track' || cls === 'gt' || cls === 'muscle' || cls === 'rally' || cls === 'ev' || spec.engine.peakHp / m > 0.3;
  const d: DynCar = {
    m, L, a, b, track: spec.trackWidth, h, Iz: m * a * b * 1.05, R,
    Iw: 14 * R * R * Math.min(2.5, Math.max(0.7, m / 1500)),
    mu, muX: 1.1, rearGrip: spec.drivetrain === 'RWD' ? 1.07 : spec.drivetrain === 'AWD' ? 1.03 : 0.99, alphaP: cls === 'track' ? 0.11 : heavy ? 0.16 : 0.135, kappaP: cls === 'track' ? 0.09 : 0.11, sigma: 0.45, loadSens: 0.12,
    ClA, CdA, aeroFront, crr,
    rollFront: spec.drivetrain === 'FWD' ? 0.66 : 0.6,                     // front-biased roll stiffness: understeer at the limit, as cars are built
    ratios, final, eta, idle, redline, peakT, curve, peakPowerRpm: bestRpm,
    frontDrive: spec.drivetrain === 'FWD' ? 1 : spec.drivetrain === 'AWD' ? 0.4 : 0,
    brakeTotal, brakeFront: spec.brakes.frontBias, handbrakeT: 0.35 * mu * m * G * R, engineI: 0.22,
    lsdPreload: perf ? 90 : 20, lsdRamp: perf ? 0.35 : 0.08, steerMax: spec.steerMaxRad,
  };
  derivedCache.set(spec, d);
  return d;
}

interface WheelDyn { w: number; y: number; Fz: number; Fx: number; Fy: number; alpha: number; kappa: number; slide: number; /** combined slip over the peak (1 = at the limit) */ use: number }
interface DynState { wheels: WheelDyn[]; u: number; v: number; r: number; ax: number; ay: number; gear: number; shift: number; reverseHold: number; tcs: number; lastVel: [number, number]; lastYawRate: number }
const dynStates = new WeakMap<CarState, DynState>();
function dynOf(s: CarState): DynState {
  let d = dynStates.get(s);
  if (!d) {
    d = { wheels: [0, 1, 2, 3].map(() => ({ w: 0, y: 0, Fz: 0, Fx: 0, Fy: 0, alpha: 0, kappa: 0, slide: 0, use: 0 })), u: 0, v: 0, r: 0, ax: 0, ay: 0, gear: 1, shift: 0, reverseHold: 0, tcs: 1, lastVel: [NaN, NaN], lastYawRate: NaN };
    dynStates.set(s, d);
  }
  return d;
}
/** per-wheel tyre telemetry [FL, FR, RL, RR] for HUDs and the test track */
export function dynTelemetry(s: CarState): readonly Readonly<WheelDyn>[] | null { return dynStates.get(s)?.wheels ?? null; }

/** the Magic Formula shape normalised to peak 1 at slip 1 (C sets how far it falls past the peak) */
const mfShape = (C: number, x: number): number => Math.sin(C * Math.atan(Math.tan(Math.PI / (2 * C)) * x));
const CX = 1.5, CY = 1.3;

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

  // steering: the arcade filter, then a lock limited to what the front tyres can use at this speed
  const speed0 = Math.hypot(d.u, d.v), speedRatio = Math.min(1, speed0 / spec.topSpeedMps);
  const returning = Math.abs(input.steer) < 0.05 || Math.sign(input.steer) !== Math.sign(state.steerInputSmoothed);
  const steerRate = returning ? 18.5 : 15 + (10.2 - 15) * speedRatio;
  state.steerInputSmoothed += (input.steer - state.steerInputSmoothed) * (1 - Math.exp(-steerRate * frame));
  const shaped = Math.sign(state.steerInputSmoothed) * Math.pow(Math.abs(state.steerInputSmoothed), 1.12);
  const uAbs0 = Math.max(1, Math.abs(d.u));
  const lock = assists.steerLimit ? Math.min(c.steerMax, Math.atan((c.L * c.mu * surf.grip * G) / (uAbs0 * uAbs0)) + c.alphaP * 0.9) : c.steerMax;
  // Arcade counter-steer: steer toward where the car is going while it slides
  const beta0 = Math.abs(d.u) > 3 ? Math.atan2(d.v, Math.abs(d.u)) : 0;
  const cs = (assists.counterSteer ?? 0) * (Math.abs(beta0) > 0.05 ? beta0 * 0.9 : 0);
  const delta = Math.max(-c.steerMax, Math.min(c.steerMax, shaped * lock + cs));
  const driverDelta = shaped * lock;
  state.steerAngle = delta;

  // reverse: hold the brake at a standstill
  if (d.gear > 0 && d.u < 0.6 && input.brake > 0.3 && input.throttle < 0.05) { d.reverseHold += frame; if (d.reverseHold > 0.35) d.gear = -1; }
  else d.reverseHold = 0;
  if (d.gear === -1 && input.throttle > 0.3 && d.u > -0.6) d.gear = 1;
  const rev = d.gear === -1;
  const throttle = rev ? input.brake : input.throttle, brake = rev ? input.throttle : input.brake;

  const n = Math.max(1, Math.ceil(frame * SIM_HZ)), h = frame / n;
  const halfT = c.track / 2;
  // wheel positions (forward, left) from the CG: FL, FR, RL, RR
  const pf = [c.a, c.a, -c.b, -c.b], pl = [halfT, -halfT, halfT, -halfT];
  const driveShare = [c.frontDrive / 2, c.frontDrive / 2, (1 - c.frontDrive) / 2, (1 - c.frontDrive) / 2];
  const brakeShare = [c.brakeFront / 2, c.brakeFront / 2, (1 - c.brakeFront) / 2, (1 - c.brakeFront) / 2];
  const Fz0 = (c.m * G) / 4;
  let rpm = state.rpm, engineTorque = 0;
  const airborne = state.isAirborne;

  const grip = assists.gripBoost ?? 1, yawA = assists.yawAssist ?? 0, driftA = assists.driftAngle ?? 0.6;
  const escBrake = [0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    const { u, v, r } = d;
    // the rotation the driver is asking for: the steering's yaw rate with a little understeer, capped by what the tyres can hold
    const uR = Math.max(1, Math.abs(u));
    const rCap = (c.mu * grip * surf.grip * G) / uR;
    const rRef = Math.max(-rCap, Math.min(rCap, (u * Math.tan(driverDelta)) / (c.L * (1 + (u * u) / 900))));
    const beta = Math.abs(u) > 3 ? Math.atan2(v, Math.abs(u)) : 0;
    // STM: brake the outside front when it over-rotates, the inside rear when it pushes wide, and trim the power
    escBrake.fill(0);
    let stmCut = 1;
    if (assists.stm && !airborne && u > 8) {
      const over = Math.abs(r) > Math.abs(rRef) + 0.06 && (Math.sign(r) === Math.sign(rRef) || Math.abs(rRef) < 0.02) ? Math.abs(r) - Math.abs(rRef) : 0;
      const slide = Math.max(0, Math.abs(beta) - 0.1);
      const e = Math.max(over, slide * 2);
      if (e > 0) { escBrake[r > 0 ? 1 : 0] = Math.min(0.35 * c.brakeTotal, 6000 * e); stmCut = Math.max(0.2, 1 - e * 3); }
      else if (Math.abs(rRef) > 0.05 && Math.abs(r) < Math.abs(rRef) - 0.08) escBrake[rRef > 0 ? 2 : 3] = Math.min(0.15 * c.brakeTotal, 3000 * (Math.abs(rRef) - Math.abs(r)));
    }
    const uAbs = Math.abs(u);
    // loads: static + aero + transfer from the (lagged) accelerations
    const down = 0.5 * RHO * c.ClA * u * u;
    const lonT = (c.m * d.ax * c.h) / c.L / 2;
    const latF = (c.rollFront * c.m * d.ay * c.h) / c.track, latR = ((1 - c.rollFront) * c.m * d.ay * c.h) / c.track;
    const fzStatF = (c.m * G * c.b) / c.L / 2 + (down * c.aeroFront) / 2, fzStatR = (c.m * G * c.a) / c.L / 2 + (down * (1 - c.aeroFront)) / 2;
    const fz = [fzStatF - lonT - latF, fzStatF - lonT + latF, fzStatR + lonT - latR, fzStatR + lonT + latR].map((x) => (airborne ? 0 : Math.max(0, x)));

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
    const launchRpm = d.gear === 1 || rev ? c.idle + throttle * 0.5 * (c.redline - c.idle) : 0;
    const clutchSlip = rpmWheels < launchRpm;
    rpm = Math.min(c.redline, Math.max(c.idle, clutchSlip ? launchRpm : rpmWheels));
    const frac = (rpm - c.idle) / (c.redline - c.idle);
    let Te = 0;
    if (d.shift === 0 && rpmWheels < c.redline * 1.01) {
      Te = throttle * c.peakT * sampleCurve(c.curve, frac);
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
      const muE = c.mu * grip * (i >= 2 ? c.rearGrip : 1) * surf.grip * Math.max(0.6, Math.min(1.15, 1 - c.loadSens * (wh.Fz / Fz0 - 1)));
      const D = muE * wh.Fz;
      const sx = wh.kappa / c.kappaP, syN = wh.alpha / c.alphaP, sig = Math.hypot(sx, syN);
      let Fx = 0, Fy = 0, kSlope = 0;
      if (sig > 1e-9 && D > 0) {
        const C = (CX * sx * sx + CY * syN * syN) / (sig * sig);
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
      let Tb = brake * c.brakeTotal * brakeShare[i] + (input.handbrake && i >= 2 ? c.handbrakeT : 0) + escBrake[i];
      if (assists.abs && brake > 0.05 && wh.kappa < -c.kappaP * 1.15 && Math.abs(Vx) > 2) Tb *= input.handbrake && i >= 2 ? 1 : 0.25;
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
    // Arcade stability: pull the yaw rate toward the driver's (loosely while they are drifting on purpose) and hold the slide under driftAngle
    if (yawA > 0 && !airborne && Math.abs(u) > 4) {
      const drifting = Math.abs(beta) > 0.1 && (throttle > 0.3 || input.handbrake);
      const follow = (input.handbrake ? 0.05 : drifting ? 0.18 : 1) * 7;
      const over = Math.abs(beta) > driftA ? (Math.abs(beta) - driftA) * Math.sign(beta) : 0;
      Mz += yawA * c.Iz * (-follow * (r - rRef) + 50 * over);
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
