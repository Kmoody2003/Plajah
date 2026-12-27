// playkit/physics/core/vehicle.ts
//
// Step 4: Force-Based 4-Wheel Vehicle Dynamics Core (360 Hz fixed substeps, Pacejka Magic Formula
// Combined Slip, Implicit Wheel Spin, 4-Corner Suspension Heave/Pitch/Roll, Aero, LSD, ABS/TCS).
//
// Runs inside `rust/plajah-physics` WASM when live, with an exact deterministic TypeScript
// fallback matching every equation and constant. Completely game-agnostic.

import { getPhysicsWasmExports, physicsWasmLive, type PhysicsExports } from './wasmHost';

const G = 9.81;
const RHO = 1.225;
const CX = 1.5;
const SIM_HZ = 360;

export interface VehicleParams {
  massKg: number;
  wheelbase: number;
  cgFrontDist: number;
  cgRearDist: number;
  trackWidth: number;
  cgHeight: number;
  yawInertia: number;
  wheelRadius: number;
  wheelInertia: number;
  // Tyre Pacejka parameters
  mu: number;
  muX: number;
  rearGrip: number;
  fz0Front: number;
  fz0Rear: number;
  alphaPeak: number;
  kappaPeak: number;
  relaxLength: number;
  loadSens: number;
  cy: number;
  // Aero & rolling resistance
  clA: number;
  cdA: number;
  aeroFront: number;
  crr: number;
  // Drivetrain
  frontDriveShare: number;
  finalDrive: number;
  drivetrainEff: number;
  idleRpm: number;
  redlineRpm: number;
  peakTorqueNm: number;
  brakeTotalNm: number;
  brakeFrontBias: number;
  handbrakeNm: number;
  engineInertia: number;
  lsdPreload: number;
  lsdRamp: number;
  steerMax: number;
  isElectric: boolean;
  evTorque: number;
  evPowerW: number;
  // Suspension
  sprungMass: number;
  pitchInertia: number;
  rollInertia: number;
  ksFront: number;
  ksRear: number;
  csFront: number;
  csRear: number;
  reboundRatio: number;
  karbFront: number;
  karbRear: number;
  suspTravel: number;
  rollCentreH: number;
  antiPitch: number;
  // Gearbox & torque curve
  gearRatios: number[];
  torqueCurve: number[];
}

export interface WheelTelemetry {
  omega: number;
  latDeflect: number;
  fz: number;
  fx: number;
  fy: number;
  alpha: number;
  kappa: number;
  slide: number;
  gripUse: number;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  speedU: number;
  speedV: number;
  pitch: number;
  roll: number;
  rpm: number;
  gear: number;
  steerAngle: number;
  ax: number;
  ay: number;
}

export interface VehicleStepInput {
  dt: number;
  throttle: number;
  brake: number;
  steer: number;
  handbrake?: boolean;
  absOn?: boolean;
  tcsOn?: boolean;
  surfaceGrip?: number;
  /** Ground heights `[FL, FR, RL, RR]` sampled from terrain/world raycasts. */
  groundHeights?: [number, number, number, number];
}

export interface FourWheelVehicleLike {
  readonly backend: 'wasm' | 'ts';
  setPose(x: number, y: number, z: number, yaw: number, vx?: number, vz?: number, yawRate?: number): void;
  step(input: VehicleStepInput): void;
  readState(): VehicleState;
  readWheels(): [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
  dispose(): void;
}

/** Realistic baseline 1,450 kg sports coupe specification for benchmarks, tests, and presets. */
export function defaultSportsVehicleParams(): VehicleParams {
  const massKg = 1450;
  const wheelbase = 2.68;
  const cgFrontDist = wheelbase * 0.48;
  const cgRearDist = wheelbase - cgFrontDist;
  const trackWidth = 1.62;
  const sprungMass = massKg * 0.88;
  const fz0Front = (massKg * G * cgRearDist) / wheelbase * 0.5;
  const fz0Rear = (massKg * G * cgFrontDist) / wheelbase * 0.5;
  return {
    massKg,
    wheelbase,
    cgFrontDist,
    cgRearDist,
    trackWidth,
    cgHeight: 0.48,
    yawInertia: massKg * (wheelbase * wheelbase + trackWidth * trackWidth) * 0.145,
    wheelRadius: 0.33,
    wheelInertia: 1.15,
    mu: 1.12,
    muX: 1.04,
    rearGrip: 1.03,
    fz0Front,
    fz0Rear,
    alphaPeak: 0.145,
    kappaPeak: 0.11,
    relaxLength: 0.24,
    loadSens: 0.12,
    cy: 1.38,
    clA: 0.42,
    cdA: 0.68,
    aeroFront: 0.44,
    crr: 0.013,
    frontDriveShare: 0.0, // RWD
    finalDrive: 3.62,
    drivetrainEff: 0.90,
    idleRpm: 850,
    redlineRpm: 7600,
    peakTorqueNm: 470,
    brakeTotalNm: 8200,
    brakeFrontBias: 0.64,
    handbrakeNm: 2600,
    engineInertia: 0.19,
    lsdPreload: 85,
    lsdRamp: 0.35,
    steerMax: 0.54,
    isElectric: false,
    evTorque: 0,
    evPowerW: 0,
    sprungMass,
    pitchInertia: sprungMass * 1.45,
    rollInertia: sprungMass * 0.36,
    ksFront: 46_000,
    ksRear: 49_000,
    csFront: 4_200,
    csRear: 4_500,
    reboundRatio: 1.65,
    karbFront: 18_000,
    karbRear: 15_000,
    suspTravel: 0.11,
    rollCentreH: 0.12,
    antiPitch: 0.22,
    gearRatios: [3.36, 2.09, 1.47, 1.12, 0.91, 0.74],
    torqueCurve: [0.68, 0.84, 0.96, 1.0, 0.97, 0.91, 0.83],
  };
}

export function magicFormulaShape(c: number, x: number): number {
  return Math.sin(c * Math.atan(Math.tan(Math.PI / (2 * c)) * x));
}

export function evalCombinedTyre(
  kappa: number,
  alpha: number,
  fz: number,
  fz0: number,
  muBase: number,
  muX: number,
  loadSens: number,
  kappaP: number,
  alphaP: number,
  cy: number,
  denom: number,
): { fx: number; fy: number; kSlope: number; gripUse: number; slide: number } {
  const loadScale = Math.max(0.65, Math.min(1.16, 1 - loadSens * (fz / Math.max(1, fz0) - 1)));
  const muE = muBase * loadScale;
  const d = muE * Math.max(0, fz);
  const sx = kappa / kappaP;
  const syN = alpha / alphaP;
  const sig = Math.pow(Math.pow(Math.abs(sx), 2.8) + Math.pow(Math.abs(syN), 2.8), 1 / 2.8);

  let fx = 0, fy = 0, kSlope = 0;
  if (sig > 1e-9 && d > 0) {
    const s2 = sx * sx + syN * syN;
    const c = (CX * sx * sx + cy * syN * syN) / Math.max(1e-12, s2);
    const f = magicFormulaShape(c, sig);
    const syLon = Math.min(1.05, Math.abs(syN));
    const sxLat = Math.min(1.05, Math.abs(sx));
    const sigLat = Math.hypot(sxLat * 0.60, syN);
    const sigLon = Math.hypot(sx, syLon * 0.62);
    fx = (d * muX * f * sx) / Math.max(1e-9, sigLon);
    fy = (-d * f * syN) / Math.max(1e-9, sigLat);
    const baseK = (d * muX * CX * Math.tan(Math.PI / (2 * CX))) / kappaP / denom;
    const latK = (d * muX * Math.max(0.25, f)) / (kappaP * Math.max(0.22, sigLon)) / denom;
    if (Math.abs(sx) < 1) {
      const bPart = baseK * (sig < 1 ? 1 - 0.78 * sig : 0.08);
      kSlope = Math.max(bPart, latK * (1 - 0.85 * Math.abs(sx)));
    } else {
      kSlope = baseK * 0.08;
    }
  } else if (d > 0) {
    kSlope = (d * muX * CX * Math.tan(Math.PI / (2 * CX))) / kappaP / denom;
  }
  const slide = Math.max(0, Math.min(1, (sig - 0.9) / 1.4));
  return { fx, fy, kSlope, gripUse: sig, slide };
}

export function ackermannAngles(delta: number, wheelbase: number, halfTrack: number): [number, number] {
  const absD = Math.abs(delta);
  if (absD <= 0.015) return [delta, delta];
  const turnR = wheelbase / Math.tan(absD);
  const sgn = delta >= 0 ? 1 : -1;
  const ackIn = Math.atan(wheelbase / Math.max(0.8, turnR - halfTrack));
  const ackOut = Math.atan(wheelbase / (turnR + halfTrack));
  const dIn = sgn * Math.min(0.72, absD + (ackIn - absD) * 0.85);
  const dOut = sgn * (absD + (ackOut - absD) * 0.85);
  return sgn > 0 ? [dIn, dOut] : [dOut, dIn];
}

function emptyWheel(): WheelTelemetry {
  return { omega: 0, latDeflect: 0, fz: 0, fx: 0, fy: 0, alpha: 0, kappa: 0, slide: 0, gripUse: 0 };
}

/** Exact deterministic TypeScript fallback mirroring `rust/plajah-physics/src/vehicle.rs`. */
export class TsFourWheelVehicle implements FourWheelVehicleLike {
  readonly backend = 'ts' as const;
  private readonly p: VehicleParams;
  private readonly gearRatios: number[];
  private readonly torqueCurve: number[];
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private u = 0;
  private v = 0;
  private r = 0;
  private ax = 0;
  private ay = 0;
  private bodyInit = false;
  private yb = 0;
  private ybv = 0;
  private th = 0;
  private thv = 0;
  private ph = 0;
  private phv = 0;
  private road = [0, 0, 0, 0];
  private comp = [0, 0, 0, 0];
  private gear = 1;
  private shiftTimer = 0;
  private rpm: number;
  private tcs = 1;
  private steerAngle = 0;
  private wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry] = [
    emptyWheel(), emptyWheel(), emptyWheel(), emptyWheel(),
  ];

  constructor(params: VehicleParams) {
    const f = Math.fround;
    this.p = {
      ...params,
      massKg: f(params.massKg),
      wheelbase: f(params.wheelbase),
      cgFrontDist: f(params.cgFrontDist),
      cgRearDist: f(params.cgRearDist),
      trackWidth: f(params.trackWidth),
      cgHeight: f(params.cgHeight),
      yawInertia: f(params.yawInertia),
      wheelRadius: f(params.wheelRadius),
      wheelInertia: f(params.wheelInertia),
      mu: f(params.mu),
      muX: f(params.muX),
      rearGrip: f(params.rearGrip),
      fz0Front: f(params.fz0Front),
      fz0Rear: f(params.fz0Rear),
      alphaPeak: f(params.alphaPeak),
      kappaPeak: f(params.kappaPeak),
      relaxLength: f(params.relaxLength),
      loadSens: f(params.loadSens),
      cy: f(params.cy),
      clA: f(params.clA),
      cdA: f(params.cdA),
      aeroFront: f(params.aeroFront),
      crr: f(params.crr),
      frontDriveShare: f(params.frontDriveShare),
      finalDrive: f(params.finalDrive),
      drivetrainEff: f(params.drivetrainEff),
      idleRpm: f(params.idleRpm),
      redlineRpm: f(params.redlineRpm),
      peakTorqueNm: f(params.peakTorqueNm),
      brakeTotalNm: f(params.brakeTotalNm),
      brakeFrontBias: f(params.brakeFrontBias),
      handbrakeNm: f(params.handbrakeNm),
      engineInertia: f(params.engineInertia),
      lsdPreload: f(params.lsdPreload),
      lsdRamp: f(params.lsdRamp),
      steerMax: f(params.steerMax),
      evTorque: f(params.evTorque),
      evPowerW: f(params.evPowerW),
      sprungMass: f(params.sprungMass),
      pitchInertia: f(params.pitchInertia),
      rollInertia: f(params.rollInertia),
      ksFront: f(params.ksFront),
      ksRear: f(params.ksRear),
      csFront: f(params.csFront),
      csRear: f(params.csRear),
      reboundRatio: f(params.reboundRatio),
      karbFront: f(params.karbFront),
      karbRear: f(params.karbRear),
      suspTravel: f(params.suspTravel),
      rollCentreH: f(params.rollCentreH),
      antiPitch: f(params.antiPitch),
    };
    this.gearRatios = (params.gearRatios.length > 0 ? params.gearRatios : [3.2, 2.1, 1.5, 1.15, 0.92, 0.76]).map(f);
    this.torqueCurve = (params.torqueCurve.length >= 2 ? params.torqueCurve : [0.75, 0.92, 1.0, 0.96, 0.88]).map(f);
    this.rpm = this.p.idleRpm;
  }

  setPose(x: number, y: number, z: number, yaw: number, vx = 0, vz = 0, yawRate = 0): void {
    this.x = x; this.y = y; this.z = z; this.yaw = yaw;
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    this.u = vx * sy + vz * cy;
    this.v = vx * cy - vz * sy;
    this.r = yawRate;
    const w0 = Math.fround(this.u / Math.max(0.1, this.p.wheelRadius));
    for (const wh of this.wheels) {
      wh.omega = w0;
      wh.latDeflect = 0;
    }
  }

  private sampleCurve(f: number): number {
    const len = this.torqueCurve.length;
    const x = Math.max(0, Math.min(1, f)) * (len - 1);
    const i = Math.min(len - 2, Math.floor(x));
    return this.torqueCurve[i] + (this.torqueCurve[i + 1] - this.torqueCurve[i]) * (x - i);
  }

  step(input: VehicleStepInput): void {
    const frame = Math.max(1e-5, Math.min(0.05, Math.fround(input.dt)));
    const c = this.p;
    const m = c.massKg;
    const l = c.wheelbase;
    const a = c.cgFrontDist;
    const b = c.cgRearDist;
    const track = c.trackWidth;
    const halfT = track * 0.5;
    const hCg = c.cgHeight;
    const rWheel = c.wheelRadius;
    const iwBase = c.wheelInertia;
    const iz = c.yawInertia;
    const ms = c.sprungMass;
    const mUnsprung = m - ms;
    const sigma = c.relaxLength;
    const sg = Math.max(0.15, input.surfaceGrip ?? 1.0);
    const handbrake = input.handbrake ?? false;
    const absOn = input.absOn ?? true;
    const tcsOn = input.tcsOn ?? true;

    const delta = Math.max(-1, Math.min(1, input.steer)) * c.steerMax;
    this.steerAngle = delta;
    const [deltaL, deltaR] = ackermannAngles(delta, l, halfT);

    const gTarget = input.groundHeights ?? [0, 0, 0, 0];
    if (!this.bodyInit) {
      this.road = [gTarget[0], gTarget[1], gTarget[2], gTarget[3]];
      this.comp = [0, 0, 0, 0];
      this.yb = 0.25 * (gTarget[0] + gTarget[1] + gTarget[2] + gTarget[3]);
      this.ybv = 0;
      this.th = ((gTarget[2] + gTarget[3]) - (gTarget[0] + gTarget[1])) * 0.5 / l;
      this.thv = 0;
      this.ph = ((gTarget[0] + gTarget[2]) - (gTarget[1] + gTarget[3])) * 0.5 / track;
      this.phv = 0;
      this.bodyInit = true;
    }
    const roadV = [
      (gTarget[0] - this.road[0]) / frame,
      (gTarget[1] - this.road[1]) / frame,
      (gTarget[2] - this.road[2]) / frame,
      (gTarget[3] - this.road[3]) / frame,
    ];

    const pf = [a, a, -b, -b];
    const pl = [halfT, -halfT, halfT, -halfT];
    const fd = c.frontDriveShare;
    const driveShare = [fd * 0.5, fd * 0.5, (1 - fd) * 0.5, (1 - fd) * 0.5];
    const bf = c.brakeFrontBias;
    const brakeShare = [bf * 0.5, bf * 0.5, (1 - bf) * 0.5, (1 - bf) * 0.5];

    const rev = this.gear < 0;
    const throttle = Math.max(0, Math.min(1, rev ? input.brake : input.throttle));
    const brake = Math.max(0, Math.min(1, rev ? input.throttle : input.brake));

    const nSub = Math.max(1, Math.ceil(frame * SIM_HZ - 1e-4));
    const h = frame / nSub;

    for (let sub = 0; sub < nSub; sub++) {
      const u = this.u, v = this.v, r = this.r;
      const down = 0.5 * RHO * c.clA * u * u;

      // 1. 4-corner suspension loads
      const tyreLag = 1 - Math.exp(-h / 0.012);
      const sF = (ms * G * b) / l * 0.5;
      const sR = (ms * G * a) / l * 0.5;
      const stat = [sF, sF, sR, sR];
      const compV = [0, 0, 0, 0];
      const fCorn = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const targ = this.road[i] + roadV[i] * h;
        const rNew = this.road[i] + (targ - this.road[i]) * tyreLag;
        const rv = (rNew - this.road[i]) / h;
        this.road[i] = rNew;
        const yc = this.yb - this.th * pf[i] + this.ph * pl[i];
        const ycv = this.ybv - this.thv * pf[i] + this.phv * pl[i];
        this.comp[i] = this.road[i] - yc;
        compV[i] = rv - ycv;
      }
      for (let i = 0; i < 4; i++) {
        const opp = i ^ 1;
        const front = i < 2;
        const ks = front ? c.ksFront : c.ksRear;
        const karb = front ? c.karbFront : c.karbRear;
        const cv = Math.max(-3, Math.min(3, compV[i]));
        const reb = c.reboundRatio;
        const csBase = front ? c.csFront : c.csRear;
        const cs = csBase * (cv > 0 ? 2 / (1 + reb) : (2 * reb) / (1 + reb));
        let f = stat[i] + ks * this.comp[i] + cs * cv + karb * (this.comp[i] - this.comp[opp]);
        if (this.comp[i] > c.suspTravel) {
          f += ks * 12 * (this.comp[i] - c.suspTravel);
        }
        fCorn[i] = Math.max(0, f);
      }
      const fSum = fCorn[0] + fCorn[1] + fCorn[2] + fCorn[3];
      const hb = hCg - c.rollCentreH;
      const mp = -ms * this.ax * hCg * (1 - c.antiPitch)
        + down * (c.aeroFront - b / l) * l
        - (fCorn[0] + fCorn[1]) * a
        + (fCorn[2] + fCorn[3]) * b;
      const mr = ms * this.ay * hb + (fCorn[0] + fCorn[2]) * halfT - (fCorn[1] + fCorn[3]) * halfT;
      this.ybv += ((fSum - ms * G - down) / ms) * h;
      this.yb += this.ybv * h;
      this.thv += (mp / c.pitchInertia) * h;
      this.th += this.thv * h;
      this.phv += (mr / c.rollInertia) * h;
      this.ph += this.phv * h;

      const dirLon = (m * this.ax * hCg * c.antiPitch + mUnsprung * this.ax * rWheel) / l * 0.5;
      const dirLatF = ((m * b) / l) * this.ay * c.rollCentreH / track;
      const dirLatR = ((m * a) / l) * this.ay * c.rollCentreH / track;
      const dir = [-dirLon - dirLatF, -dirLon + dirLatF, dirLon - dirLatR, dirLon + dirLatR];
      const fz = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        fz[i] = fCorn[i] <= 0 ? 0 : Math.max(0, fCorn[i] + mUnsprung * G * 0.25 + dir[i]);
      }

      // 2. Engine, auto gearbox, clutch & TCS
      let wDriven = 0;
      for (let i = 0; i < 4; i++) wDriven += this.wheels[i].omega * driveShare[i];
      const gr = rev ? -3.2 : this.gearRatios[Math.max(0, this.gear - 1)];
      const ratio = gr * c.finalDrive;
      const rpmWheels = Math.abs(wDriven * ratio) * 30 / Math.PI;
      if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - h);
      if (!rev && this.shiftTimer === 0) {
        const gIdx = Math.max(0, this.gear - 1);
        if (gIdx + 1 < this.gearRatios.length && rpmWheels > c.redlineRpm * 0.97) {
          this.gear += 1;
          this.shiftTimer = 0.12;
        } else if (this.gear > 1 && rpmWheels * (this.gearRatios[gIdx - 1] / this.gearRatios[gIdx]) < c.redlineRpm * 0.70) {
          this.gear -= 1;
          this.shiftTimer = 0.08;
        }
      }
      const launchRpm = c.isElectric
        ? 0
        : (this.gear === 1 || rev ? c.idleRpm + throttle * 0.5 * (c.redlineRpm - c.idleRpm) : 0);
      const clutchSlip = rpmWheels < launchRpm;
      this.rpm = Math.max(c.idleRpm, Math.min(c.redlineRpm, clutchSlip ? launchRpm : rpmWheels));
      const frac = (this.rpm - c.idleRpm) / Math.max(1, c.redlineRpm - c.idleRpm);
      let tEng = 0;
      if (this.shiftTimer === 0 && rpmWheels < c.redlineRpm * 1.01) {
        tEng = c.isElectric
          ? throttle * Math.min(c.evTorque, c.evPowerW / Math.max(1, this.rpm * Math.PI / 30))
          : throttle * c.peakTorqueNm * this.sampleCurve(frac);
        if (throttle < 0.05 && !clutchSlip && rpmWheels > c.idleRpm * 1.2) {
          tEng = -0.12 * c.peakTorqueNm * frac;
        }
      }

      let maxUse = 0;
      const ratioSign = ratio >= 0 ? 1 : -1;
      for (let i = 0; i < 4; i++) {
        if (driveShare[i] > 0 && this.wheels[i].kappa * ratioSign > 0.02) {
          maxUse = Math.max(maxUse, this.wheels[i].gripUse);
        }
      }
      const tcsTarget = (tcsOn && tEng > 0 && maxUse > 0.97) ? Math.max(0.1, 1 - (maxUse - 0.97) * 3) : 1;
      this.tcs += (tcsTarget - this.tcs) * Math.min(1, h * (tcsTarget < this.tcs ? 60 : 8));
      const demand = handbrake ? 0 : tEng * this.tcs * ratio * c.drivetrainEff;
      const engaged = this.shiftTimer === 0 && !clutchSlip && this.gear !== 0 && !handbrake;
      const iEng = engaged ? c.engineInertia * ratio * ratio : 0;

      // 3. Clutch LSD differentials
      const tWheel = [0, 0, 0, 0];
      const splitAxle = (il: number, ir: number, ta: number) => {
        const lockT = c.lsdPreload + c.lsdRamp * Math.abs(ta);
        const ieff = iwBase + iEng * 0.5;
        const dtLsd = Math.max(-lockT, Math.min(lockT, 0.5 * ieff * (this.wheels[il].omega - this.wheels[ir].omega) / h));
        tWheel[il] = ta * 0.5 - dtLsd;
        tWheel[ir] = ta * 0.5 + dtLsd;
      };
      if (fd > 0) splitAxle(0, 1, demand * fd);
      if (fd < 1) splitAxle(2, 3, demand * (1 - fd));

      // 4. Pacejka Magic Formula tyres + implicit wheel spin
      let ff = 0, fl = 0, mz = 0;
      for (let i = 0; i < 4; i++) {
        const wh = this.wheels[i];
        const rearToe = i === 2 ? -0.0032 : i === 3 ? 0.0032 : 0;
        const steerI = i === 0 ? deltaL : i === 1 ? deltaR : rearToe;
        const cs = Math.cos(steerI), sn = Math.sin(steerI);
        const pu = u - r * pl[i];
        const pv = v + r * pf[i];
        const vx = pu * cs + pv * sn;
        const vy = -pu * sn + pv * cs;

        const kr = Math.abs(vx) / sigma;
        let yDef = wh.latDeflect;
        yDef = kr * h > 1e-4 ? vy / kr + (yDef - vy / kr) * Math.exp(-kr * h) : yDef + vy * h;
        const yMax = sigma * Math.tan(1.3);
        yDef = Math.max(-yMax, Math.min(yMax, yDef));
        const alpha = Math.atan(yDef / sigma);
        const denom = Math.max(2.5, Math.abs(vx));
        const kappa = (wh.omega * rWheel - vx) / denom;

        const loose = (i >= 2 && handbrake && Math.abs(u) >= 6) ? 0.5 : 1;
        const muBase = c.mu * loose * (i >= 2 ? c.rearGrip : 1) * sg;
        const fz0 = i < 2 ? c.fz0Front : c.fz0Rear;
        const t = evalCombinedTyre(kappa, alpha, fz[i], fz0, muBase, c.muX, c.loadSens, c.kappaPeak, c.alphaPeak, c.cy, denom);
        const lowV = Math.max(0, 1 - Math.hypot(pu, pv) / 3);
        const fy = t.fy - lowV * fz[i] * 0.6 * vy;

        const iw = iwBase + (driveShare[i] > 0 ? iEng * driveShare[i] : 0);
        const wSign = wh.omega >= 0 ? 1 : -1;
        const rr = c.crr * fz[i] * rWheel * wSign;
        const inertia = iw + h * t.kSlope * rWheel * rWheel;
        let wNext = wh.omega + (h * (tWheel[i] - t.fx * rWheel - rr)) / inertia;

        let tb = brake * c.brakeTotalNm * brakeShare[i];
        if (absOn && Math.abs(vx) > 1.5 && !(handbrake && i >= 2)) {
          const vxSign = vx >= 0 ? 1 : -1;
          const brakeSlip = -kappa * vxSign;
          const kTarget = c.kappaPeak * 1.02;
          if (brakeSlip > kTarget) {
            tb *= Math.max(0.05, Math.min(1, 1 - (brakeSlip - kTarget) * 10));
          }
        }
        if (handbrake && i >= 2) tb += c.handbrakeNm;
        if (tb > 0) {
          const dwBrake = (tb * h) / inertia;
          if (Math.abs(wNext) <= dwBrake) {
            wNext = 0;
          } else {
            wNext -= (wNext >= 0 ? 1 : -1) * dwBrake;
          }
        }

        wh.omega = Math.fround(wNext);
        wh.latDeflect = Math.fround(yDef);
        wh.fz = Math.fround(fz[i]);
        wh.fx = Math.fround(t.fx);
        wh.fy = Math.fround(fy);
        wh.alpha = Math.fround(alpha);
        wh.kappa = Math.fround(kappa);
        wh.gripUse = Math.fround(t.gripUse);
        wh.slide = Math.fround(t.slide);

        const fxB = t.fx * cs - fy * sn;
        const fyB = t.fx * sn + fy * cs;
        ff += fxB;
        fl += fyB;
        mz += pf[i] * fyB - pl[i] * fxB;
      }

      // 5. Aero drag + chassis planar integration
      const speed = Math.hypot(u, v);
      const drag = 0.5 * RHO * c.cdA * speed;
      ff -= drag * u;
      fl -= drag * v;

      const axRaw = ff / m;
      const ayRaw = fl / m;
      const du = axRaw + r * v;
      const dv = ayRaw - r * u;
      const dr = mz / iz;
      const accelLag = 1 - Math.exp(-h / 0.06);
      this.ax += (axRaw - this.ax) * accelLag;
      this.ay += (ayRaw - this.ay) * accelLag;
      this.u += du * h;
      this.v += dv * h;
      this.r += dr * h;
      this.yaw += this.r * h;

      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      this.x += (this.u * sy + this.v * cy) * h;
      this.z += (this.u * cy - this.v * sy) * h;
    }
    this.y = this.yb;
  }

  readState(): VehicleState {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    return {
      x: Math.fround(this.x),
      y: Math.fround(this.y),
      z: Math.fround(this.z),
      yaw: Math.fround(this.yaw),
      vx: Math.fround(this.u * sy + this.v * cy),
      vz: Math.fround(this.u * cy - this.v * sy),
      yawRate: Math.fround(this.r),
      speedU: Math.fround(this.u),
      speedV: Math.fround(this.v),
      pitch: Math.fround(this.th),
      roll: Math.fround(this.ph),
      rpm: Math.fround(this.rpm),
      gear: this.gear,
      steerAngle: Math.fround(this.steerAngle),
      ax: Math.fround(this.ax),
      ay: Math.fround(this.ay),
    };
  }

  readWheels(): [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry] {
    return [
      { ...this.wheels[0] },
      { ...this.wheels[1] },
      { ...this.wheels[2] },
      { ...this.wheels[3] },
    ];
  }

  dispose(): void {
    // Nothing to release in TS fallback.
  }
}

const VEHICLE_PARAMS_BYTES = 52 * 4;
const VEHICLE_STATE_BYTES = 16 * 4;
const VEHICLE_WHEELS_BYTES = 4 * 9 * 4;

/** Rust/WASM 4-wheel Pacejka vehicle host. */
export class WasmFourWheelVehicle implements FourWheelVehicleLike {
  readonly backend = 'wasm' as const;
  private readonly e: PhysicsExports;
  private readonly handle: number;
  private readonly statePtr: number;
  private readonly wheelsPtr: number;
  private disposed = false;

  constructor(params: VehicleParams) {
    const e = getPhysicsWasmExports();
    if (!e) throw new Error('plajah-physics WASM module is not initialized');
    this.e = e;

    const pPtr = e.pp_alloc(VEHICLE_PARAMS_BYTES);
    const ratios = params.gearRatios.length > 0 ? params.gearRatios : [3.2, 2.1, 1.5, 1.15, 0.92, 0.76];
    const curve = params.torqueCurve.length >= 2 ? params.torqueCurve : [0.75, 0.92, 1.0, 0.96, 0.88];
    const rBytes = ratios.length * 4;
    const cBytes = curve.length * 4;
    const rPtr = e.pp_alloc(rBytes);
    const cPtr = e.pp_alloc(cBytes);
    try {
      const f = new Float32Array(e.memory.buffer, pPtr, 52);
      const u = new Uint32Array(e.memory.buffer, pPtr, 52);
      f[0] = params.massKg;
      f[1] = params.wheelbase;
      f[2] = params.cgFrontDist;
      f[3] = params.cgRearDist;
      f[4] = params.trackWidth;
      f[5] = params.cgHeight;
      f[6] = params.yawInertia;
      f[7] = params.wheelRadius;
      f[8] = params.wheelInertia;
      f[9] = params.mu;
      f[10] = params.muX;
      f[11] = params.rearGrip;
      f[12] = params.fz0Front;
      f[13] = params.fz0Rear;
      f[14] = params.alphaPeak;
      f[15] = params.kappaPeak;
      f[16] = params.relaxLength;
      f[17] = params.loadSens;
      f[18] = params.cy;
      f[19] = params.clA;
      f[20] = params.cdA;
      f[21] = params.aeroFront;
      f[22] = params.crr;
      f[23] = params.frontDriveShare;
      f[24] = params.finalDrive;
      f[25] = params.drivetrainEff;
      f[26] = params.idleRpm;
      f[27] = params.redlineRpm;
      f[28] = params.peakTorqueNm;
      f[29] = params.brakeTotalNm;
      f[30] = params.brakeFrontBias;
      f[31] = params.handbrakeNm;
      f[32] = params.engineInertia;
      f[33] = params.lsdPreload;
      f[34] = params.lsdRamp;
      f[35] = params.steerMax;
      u[36] = params.isElectric ? 1 : 0;
      f[37] = params.evTorque;
      f[38] = params.evPowerW;
      f[39] = params.sprungMass;
      f[40] = params.pitchInertia;
      f[41] = params.rollInertia;
      f[42] = params.ksFront;
      f[43] = params.ksRear;
      f[44] = params.csFront;
      f[45] = params.csRear;
      f[46] = params.reboundRatio;
      f[47] = params.karbFront;
      f[48] = params.karbRear;
      f[49] = params.suspTravel;
      f[50] = params.rollCentreH;
      f[51] = params.antiPitch;

      new Float32Array(e.memory.buffer, rPtr, ratios.length).set(ratios);
      new Float32Array(e.memory.buffer, cPtr, curve.length).set(curve);
      this.handle = e.pp_vehicle_create(pPtr, rPtr, ratios.length, cPtr, curve.length);
    } finally {
      e.pp_free(pPtr, VEHICLE_PARAMS_BYTES);
      e.pp_free(rPtr, rBytes);
      e.pp_free(cPtr, cBytes);
    }
    this.statePtr = e.pp_alloc(VEHICLE_STATE_BYTES);
    this.wheelsPtr = e.pp_alloc(VEHICLE_WHEELS_BYTES);
  }

  setPose(x: number, y: number, z: number, yaw: number, vx = 0, vz = 0, yawRate = 0): void {
    this.e.pp_vehicle_set_pose(this.handle, x, y, z, yaw, vx, vz, yawRate);
  }

  step(input: VehicleStepInput): void {
    const g = input.groundHeights ?? [0, 0, 0, 0];
    this.e.pp_vehicle_step(
      this.handle,
      input.dt,
      input.throttle,
      input.brake,
      input.steer,
      input.handbrake ? 1 : 0,
      input.absOn === false ? 0 : 1,
      input.tcsOn === false ? 0 : 1,
      input.surfaceGrip ?? 1.0,
      g[0], g[1], g[2], g[3],
    );
  }

  readState(): VehicleState {
    this.e.pp_vehicle_read_state(this.handle, this.statePtr);
    const f = new Float32Array(this.e.memory.buffer, this.statePtr, 16);
    const i32 = new Int32Array(this.e.memory.buffer, this.statePtr, 16);
    return {
      x: f[0], y: f[1], z: f[2], yaw: f[3],
      vx: f[4], vz: f[5], yawRate: f[6],
      speedU: f[7], speedV: f[8],
      pitch: f[9], roll: f[10],
      rpm: f[11], gear: i32[12],
      steerAngle: f[13], ax: f[14], ay: f[15],
    };
  }

  readWheels(): [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry] {
    this.e.pp_vehicle_read_wheels(this.handle, this.wheelsPtr);
    const f = new Float32Array(this.e.memory.buffer, this.wheelsPtr, 36);
    const readOne = (idx: number): WheelTelemetry => {
      const o = idx * 9;
      return {
        omega: f[o],
        latDeflect: f[o + 1],
        fz: f[o + 2],
        fx: f[o + 3],
        fy: f[o + 4],
        alpha: f[o + 5],
        kappa: f[o + 6],
        slide: f[o + 7],
        gripUse: f[o + 8],
      };
    };
    return [readOne(0), readOne(1), readOne(2), readOne(3)];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.e.pp_free(this.statePtr, VEHICLE_STATE_BYTES);
    this.e.pp_free(this.wheelsPtr, VEHICLE_WHEELS_BYTES);
    this.e.pp_vehicle_destroy(this.handle);
  }
}

export function createFourWheelVehicle(
  params: VehicleParams,
  opts?: { forceBackend?: 'wasm' | 'ts' },
): FourWheelVehicleLike {
  if (opts?.forceBackend === 'ts') return new TsFourWheelVehicle(params);
  if (opts?.forceBackend === 'wasm') return new WasmFourWheelVehicle(params);
  return physicsWasmLive() ? new WasmFourWheelVehicle(params) : new TsFourWheelVehicle(params);
}
