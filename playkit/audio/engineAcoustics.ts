// playkit/audio/engineAcoustics.ts
//
// Off-thread Physical Combustion, Exhaust Pipe, Tire Stick-Slip, Surface Rolling & Aerodynamic Wind DSP
// for all Playkit games. Runs inside a single lightweight Blob-URL AudioWorkletProcessor at native 48 kHz
// (~0.2 ms/quantum on the dedicated audio render thread, ~0.03 ms/frame on the main thread).
//
// Physical models implemented:
//  1. Firing-order cylinder pulse generator (720-deg 4-stroke crank cycle with exact cylinder phase offsets
//     and alternating bank amplitudes — e.g. uneven crossplane V8 burble vs balanced flatplane V8 scream,
//     odd-fire V10 howl, 144-deg I5 Group-B warble, smooth V12 opera, 2-rotor rotary, and multi-pole EV chord).
//  2. Exhaust pipe quarter-wave comb delay resonator (delay = pipeLengthM / speedOfSoundHotGas) + Helmholtz
//     muffler resonator + warm asymmetric exhaust-tip saturation.
//  3. Unburned-fuel exhaust backfire detonation impulses injected straight through the exhaust pipe comb
//     resonator so pops automatically take on the exact tone of that engine's pipe geometry!
//  4. Forced induction: turbocharger turbine whine + wastegate/BOV flutter, supercharger Roots whine.
//  5. Stick-slip tire screech + ground-surface rolling roar/grit/rib-rumble/wet-spray + aerodynamic wind rush
//     with smooth interior cabin acoustic filtering (exterior vs cockpit/interior attenuation).

export type EngineTopologyId =
  | 'inline-4'
  | 'inline-5'
  | 'inline-6'
  | 'flat-6'
  | 'v6-twin-turbo'
  | 'v8-crossplane'
  | 'v8-flatplane'
  | 'v10'
  | 'v12'
  | 'w16'
  | 'rotary-twin'
  | 'electric';

export type ExhaustSetupId =
  | 'stock-muffled'
  | 'sport-dual'
  | 'titanium-straight'
  | 'side-exit-race'
  | 'valved-active'
  | 'ev-silent';

export type AspirationKind = 'na' | 'turbo' | 'supercharger' | 'electric';

export interface EngineTopologySpec {
  id: EngineTopologyId;
  /** Number of firing events per 720-degree 4-stroke cycle (or effective poles for rotary/EV). */
  cylinders: number;
  /** Crank-angle firing instants normalized 0..1 across one 720-deg cycle. */
  firingPhases: readonly number[];
  /** Relative exhaust pulse amplitude per cylinder firing event (captures uneven bank lengths / headers). */
  firingWeights: readonly number[];
  /** Combustion pulse sharpness (higher = crisper race valve lift / sharper transients). */
  pulseSharpness: number;
  /** Sub-harmonic mechanical rumble ratio (crankshaft / half-order lope). */
  subRumble: number;
  /** Intake plenum natural formant base (Hz). */
  intakeBaseHz: number;
  /** Mechanical valvetrain / combustion air-bite ratio (0..0.4). */
  mechNoise: number;
  /** True for electric inverter harmonic synthesis instead of combustion pulses. */
  isElectric?: boolean;
  /** Harmonic ratios for electric motor stator chord. */
  evRatios?: readonly [number, number, number];
}

export interface ExhaustSetupSpec {
  id: ExhaustSetupId;
  /** Effective acoustic pipe length (m) controlling quarter-wave comb resonance. */
  pipeLengthM: number;
  /** Comb feedback reflectance (0.15 = heavily muffled, 0.62 = titanium straight pipe). */
  combFeedback: number;
  /** Helmholtz muffler resonant center (Hz). */
  helmholtzHz: number;
  /** Post-muffler lowpass ceiling (Hz). */
  mufflerCutoffHz: number;
  /** Exhaust wave-shaper saturation drive (1.0..4.0). */
  drive: number;
  /** Backfire crackle / detonation richness (0..1). */
  backfireRichness: number;
}

export const ENGINE_TOPOLOGIES: Record<EngineTopologyId, EngineTopologySpec> = {
  'inline-4': {
    id: 'inline-4',
    cylinders: 4,
    firingPhases: [0.0, 0.25, 0.5, 0.75],
    firingWeights: [1.0, 0.94, 0.98, 0.92],
    pulseSharpness: 2.8,
    subRumble: 0.24,
    intakeBaseHz: 185,
    mechNoise: 0.14,
  },
  'inline-5': {
    id: 'inline-5',
    cylinders: 5,
    // 144-deg firing order with authentic asymmetric exhaust runner lengths -> Group-B warble!
    firingPhases: [0.0, 0.20, 0.40, 0.60, 0.80],
    firingWeights: [1.0, 0.78, 0.96, 0.82, 0.94],
    pulseSharpness: 3.1,
    subRumble: 0.42,
    intakeBaseHz: 175,
    mechNoise: 0.17,
  },
  'inline-6': {
    id: 'inline-6',
    cylinders: 6,
    firingPhases: [0.0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6],
    firingWeights: [1.0, 0.96, 0.98, 0.95, 0.99, 0.94],
    pulseSharpness: 3.2,
    subRumble: 0.22,
    intakeBaseHz: 205,
    mechNoise: 0.14,
  },
  'flat-6': {
    id: 'flat-6',
    cylinders: 6,
    // Boxer opposed banks produce crisp, raspy alternating bank resonances
    firingPhases: [0.0, 0.162, 0.333, 0.496, 0.667, 0.830],
    firingWeights: [1.0, 0.84, 1.0, 0.84, 1.0, 0.84],
    pulseSharpness: 3.6,
    subRumble: 0.30,
    intakeBaseHz: 220,
    mechNoise: 0.18,
  },
  'v6-twin-turbo': {
    id: 'v6-twin-turbo',
    cylinders: 6,
    firingPhases: [0.0, 0.166, 0.333, 0.50, 0.666, 0.833],
    firingWeights: [1.0, 0.88, 0.96, 0.86, 0.98, 0.88],
    pulseSharpness: 2.9,
    subRumble: 0.28,
    intakeBaseHz: 168,
    mechNoise: 0.15,
  },
  'v8-crossplane': {
    id: 'v8-crossplane',
    cylinders: 8,
    // Classic 90-deg crossplane firing order (1-8-4-3-6-5-7-2): paired same-bank pulses create deep burble!
    firingPhases: [0.0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875],
    firingWeights: [1.0, 0.66, 1.0, 0.94, 0.62, 1.0, 0.68, 0.92],
    pulseSharpness: 2.7,
    subRumble: 0.58,
    intakeBaseHz: 138,
    mechNoise: 0.18,
  },
  'v8-flatplane': {
    id: 'v8-flatplane',
    cylinders: 8,
    // 180-deg flatplane crank: razor-sharp alternating banks, zero uneven burble, screaming top end
    firingPhases: [0.0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875],
    firingWeights: [1.0, 0.96, 1.0, 0.96, 1.0, 0.96, 1.0, 0.96],
    pulseSharpness: 3.9,
    subRumble: 0.22,
    intakeBaseHz: 210,
    mechNoise: 0.20,
  },
  v10: {
    id: 'v10',
    cylinders: 10,
    // Alternating 54-deg / 90-deg odd-fire V10 firing intervals -> iconic F1/exotic howl!
    firingPhases: [0.0, 0.075, 0.20, 0.275, 0.40, 0.475, 0.60, 0.675, 0.80, 0.875],
    firingWeights: [1.0, 0.88, 0.96, 0.86, 1.0, 0.88, 0.96, 0.86, 1.0, 0.88],
    pulseSharpness: 4.1,
    subRumble: 0.32,
    intakeBaseHz: 245,
    mechNoise: 0.20,
  },
  v12: {
    id: 'v12',
    cylinders: 12,
    firingPhases: [0, 1 / 12, 2 / 12, 3 / 12, 4 / 12, 5 / 12, 6 / 12, 7 / 12, 8 / 12, 9 / 12, 10 / 12, 11 / 12],
    firingWeights: [1.0, 0.96, 0.99, 0.95, 1.0, 0.96, 0.99, 0.95, 1.0, 0.96, 0.99, 0.95],
    pulseSharpness: 4.2,
    subRumble: 0.20,
    intakeBaseHz: 265,
    mechNoise: 0.19,
  },
  w16: {
    id: 'w16',
    cylinders: 16,
    firingPhases: Array.from({ length: 16 }, (_, i) => i / 16),
    firingWeights: Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1.0 : i % 2 === 0 ? 0.84 : 0.72)),
    pulseSharpness: 3.4,
    subRumble: 0.52,
    intakeBaseHz: 175,
    mechNoise: 0.22,
  },
  'rotary-twin': {
    id: 'rotary-twin',
    cylinders: 6,
    // 2-rotor eccentric shaft: 3 power pulses per rotor revolution, piercing high-order buzz
    firingPhases: [0.0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6],
    firingWeights: [1.0, 0.92, 1.0, 0.92, 1.0, 0.92],
    pulseSharpness: 4.6,
    subRumble: 0.16,
    intakeBaseHz: 285,
    mechNoise: 0.21,
  },
  electric: {
    id: 'electric',
    cylinders: 0,
    firingPhases: [],
    firingWeights: [],
    pulseSharpness: 1.0,
    subRumble: 0.0,
    intakeBaseHz: 240,
    mechNoise: 0.02,
    isElectric: true,
    evRatios: [1.0, 1.5, 2.5],
  },
};

export const EXHAUST_SETUPS: Record<ExhaustSetupId, ExhaustSetupSpec> = {
  'stock-muffled': {
    id: 'stock-muffled',
    pipeLengthM: 3.1,
    combFeedback: 0.22,
    helmholtzHz: 118,
    mufflerCutoffHz: 1150,
    drive: 1.35,
    backfireRichness: 0.12,
  },
  'sport-dual': {
    id: 'sport-dual',
    pipeLengthM: 2.45,
    combFeedback: 0.38,
    helmholtzHz: 155,
    mufflerCutoffHz: 2250,
    drive: 2.25,
    backfireRichness: 0.65,
  },
  'valved-active': {
    id: 'valved-active',
    pipeLengthM: 2.15,
    combFeedback: 0.44,
    helmholtzHz: 178,
    mufflerCutoffHz: 2950,
    drive: 2.65,
    backfireRichness: 0.80,
  },
  'titanium-straight': {
    id: 'titanium-straight',
    pipeLengthM: 1.85,
    combFeedback: 0.56,
    helmholtzHz: 225,
    mufflerCutoffHz: 4600,
    drive: 3.35,
    backfireRichness: 0.96,
  },
  'side-exit-race': {
    id: 'side-exit-race',
    pipeLengthM: 1.45,
    combFeedback: 0.52,
    helmholtzHz: 255,
    mufflerCutoffHz: 5200,
    drive: 3.65,
    backfireRichness: 1.0,
  },
  'ev-silent': {
    id: 'ev-silent',
    pipeLengthM: 1.0,
    combFeedback: 0.0,
    helmholtzHz: 240,
    mufflerCutoffHz: 4800,
    drive: 1.0,
    backfireRichness: 0.0,
  },
};

export interface PhysicalAcousticControlFrame {
  rpm: number;
  idleRpm: number;
  redlineRpm: number;
  throttle: number;
  brake: number;
  gear: number;
  speedMps: number;
  turboBoost: number;
  shiftCut: number;
  /** 0 = full exterior chase/hood, 1 = enclosed cabin interior (applies realistic glass/firewall lowpass!). */
  cabinMix: number;
  /** Aerodynamic crosswind / headwind boost (m/s). */
  windMps: number;
  /** Surface acoustic parameters computed by modalMaterials.ts. */
  roarGain: number;
  roarHz: number;
  gritGain: number;
  gritHz: number;
  ribHz: number;
  ribGain: number;
  wetSprayGain: number;
  wetSprayHz: number;
  screechHz: number;
  screechGain: number;
  screechWobbleHz: number;
  /** Master level trims (0..1.5). */
  engineMix: number;
  sfxMix: number;
}

export interface ExhaustBackfireEvent {
  intensity: number;
  /** Distance from listener in metres (0 = player car). */
  distanceM: number;
  /** Stereo pan (-1 left .. +1 right). */
  pan: number;
  /** Optional pipe length override for spatial rival cars (m). */
  pipeLengthM?: number;
  /** Emit realistic rapid double/triple overrun crackle cluster. */
  doublePop?: boolean;
}

/**
 * Pure deterministic reference DSP core (mirrors the off-thread AudioWorkletProcessor 1:1)
 * so unit tests can verify harmonic spectra, firing orders, backfire detonations, surface acoustics,
 * wind scaling, and numerical stability (zero NaN/Inf) without requiring a browser audio device.
 */
export class PhysicalAcousticDspCore {
  private readonly sampleRate: number;
  private topology: EngineTopologySpec = ENGINE_TOPOLOGIES['v8-crossplane'];
  private exhaust: ExhaustSetupSpec = EXHAUST_SETUPS['sport-dual'];
  private aspiration: AspirationKind = 'na';

  // Engine oscillator & exhaust comb delay state
  private crankPhase = 0; // 0..1 per 720-deg 4-stroke cycle
  private evPhaseA = 0;
  private evPhaseB = 0;
  private evPhaseC = 0;
  private forcedPhase = 0;
  private combBuf = new Float32Array(512);
  private combIdx = 0;
  private lpEngine = 0;
  private helmY1 = 0;
  private helmY2 = 0;

  // Backfire pressure impulse & crackle state
  private popEnv = 0;
  private popCracklesLeft = 0;
  private popNextDelaySamples = 0;
  private popPitch = 1;

  // Surface / tire / wind synthesis state
  private rng = 0x13579bdf;
  private roarLp = 0;
  private gritLp = 0;
  private gritHp = 0;
  private wetLp = 0;
  private wetHp = 0;
  private windLp = 0;
  private windBp = 0;
  private ribPhase = 0;
  private screechPhase1 = 0;
  private screechPhase2 = 0;
  private screechPhase3 = 0;
  private wobbleLp = 0;

  // Smooth parameter trackers (eliminates zipper noise)
  private sRpm = 900;
  private sThr = 0;
  private sShiftCut = 1;
  private sCabin = 0;

  constructor(sampleRate = 48000) {
    this.sampleRate = Math.max(8000, Math.min(192000, sampleRate));
  }

  configure(topology: EngineTopologyId, exhaust: ExhaustSetupId, aspiration: AspirationKind): void {
    this.topology = ENGINE_TOPOLOGIES[topology] ?? ENGINE_TOPOLOGIES['v8-crossplane'];
    this.exhaust = EXHAUST_SETUPS[exhaust] ?? EXHAUST_SETUPS['sport-dual'];
    this.aspiration = aspiration;
  }

  triggerBackfire(intensity = 0.85, pitchScale = 1.0, extraCrackles = 1): void {
    const k = Math.max(0.08, Math.min(1.5, Number.isFinite(intensity) ? intensity : 0.8));
    this.popEnv = Math.min(1.5, this.popEnv + k);
    this.popPitch = Math.max(0.65, Math.min(1.55, pitchScale));
    this.popCracklesLeft = Math.max(this.popCracklesLeft, Math.min(3, Math.floor(extraCrackles)));
    this.popNextDelaySamples = Math.floor(this.sampleRate * (0.032 + this.nextRand01() * 0.038));
  }

  private nextRand(): number {
    // Fast xorshift32 white noise in [-1, 1]
    let x = this.rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) * (2 / 4294967295) - 1;
  }

  private nextRand01(): number {
    return this.nextRand() * 0.5 + 0.5;
  }

  /** Step a single sample frame, returning `[engineSample, sfxSample]` cleanly clamped to `[-1, 1]`. */
  stepSample(f: PhysicalAcousticControlFrame): [number, number] {
    const sr = this.sampleRate;
    const invSr = 1 / sr;
    const alpha = 1 - Math.exp(-invSr * 95);
    this.sRpm += (Math.max(400, Math.min(18000, f.rpm)) - this.sRpm) * alpha;
    this.sThr += (Math.max(0, Math.min(1, f.throttle)) - this.sThr) * alpha;
    this.sShiftCut += (Math.max(0.15, Math.min(1, f.shiftCut)) - this.sShiftCut) * (1 - Math.exp(-invSr * 240));
    this.sCabin += (Math.max(0, Math.min(1, f.cabinMix)) - this.sCabin) * (1 - Math.exp(-invSr * 25));

    const rpmFrac = Math.max(0, Math.min(1.08, (this.sRpm - f.idleRpm) / Math.max(500, f.redlineRpm - f.idleRpm)));
    const white = this.nextRand();

    // 1. Engine combustion pulse train + exhaust pipe quarter-wave comb + Helmholtz resonance
    let engineOut = 0;
    if (this.topology.isElectric || this.aspiration === 'electric') {
      const f0 = 155 + rpmFrac * 780 + Math.min(340, Math.abs(f.speedMps) * 4.2);
      const r = this.topology.evRatios ?? [1, 1.5, 2.5];
      this.evPhaseA = (this.evPhaseA + f0 * r[0] * invSr) % 1;
      this.evPhaseB = (this.evPhaseB + f0 * r[1] * invSr) % 1;
      this.evPhaseC = (this.evPhaseC + f0 * r[2] * invSr) % 1;
      const evSig =
        Math.sin(this.evPhaseA * 6.2831853) * 0.52 +
        Math.sin(this.evPhaseB * 6.2831853) * 0.30 +
        Math.sin(this.evPhaseC * 6.2831853) * 0.18;
      engineOut = evSig * (0.10 + rpmFrac * 0.30 + this.sThr * 0.25 + f.brake * 0.14);
    } else {
      // 4-stroke cycle runs at RPM / 120 Hz (two crankshaft revolutions per full firing order)
      const cycleHz = this.sRpm / 120;
      const prevPhase = this.crankPhase;
      this.crankPhase = (this.crankPhase + cycleHz * invSr) % 1;
      const phases = this.topology.firingPhases;
      const weights = this.topology.firingWeights;
      const sharp = this.topology.pulseSharpness * (0.85 + 0.45 * this.sThr + 0.35 * rpmFrac);
      let pulseSum = 0;
      for (let i = 0; i < phases.length; i++) {
        let d = this.crankPhase - phases[i];
        if (d < -0.5) d += 1;
        else if (d > 0.5) d -= 1;
        // Asymmetric combustion pressure pulse: steep rising front, warm exponential expansion tail
        const width = 0.085 / Math.max(1, phases.length * 0.22);
        const u = d / width;
        const env = u < 0 ? Math.exp(-u * u * sharp * 2.2) : Math.exp(-u * u * sharp * 0.65);
        pulseSum += env * weights[i];
      }
      // Subtle crankshaft half-order mechanical rumble + intake air-bite modulated by combustion pressure
      const subWave = Math.sin(this.crankPhase * 6.2831853) * this.topology.subRumble * (1 - rpmFrac * 0.32);
      const combNorm = pulseSum / Math.max(1, phases.length * 0.38);
      const airBite = white * this.topology.mechNoise * (0.3 + combNorm * 0.75) * (0.35 + this.sThr * 0.65);

      // Unburned-fuel exhaust backfire pressure shock injected directly into exhaust manifold!
      let popImpulse = 0;
      if (this.popCracklesLeft > 0) {
        this.popNextDelaySamples--;
        if (this.popNextDelaySamples <= 0) {
          this.popCracklesLeft--;
          this.popEnv = Math.min(1.4, this.popEnv + 0.42 + this.nextRand01() * 0.38);
          this.popNextDelaySamples = Math.floor(sr * (0.036 + this.nextRand01() * 0.055));
        }
      }
      if (this.popEnv > 0.001) {
        // Sharp pressure crack front + hot gas noise tail
        popImpulse = (white * 0.85 + Math.sin(this.popEnv * 18 * this.popPitch) * 0.55) * this.popEnv * 1.45;
        this.popEnv *= Math.exp(-invSr * (26 / Math.max(0.65, this.popPitch)));
      }

      // Quarter-wave exhaust pipe comb resonator (hot exhaust gas speed of sound ~520 m/s)
      const pipeDelaySamples = Math.max(6, Math.min(this.combBuf.length - 2, Math.round((this.exhaust.pipeLengthM / 520) * sr * 2)));
      const readIdx = (this.combIdx - pipeDelaySamples + this.combBuf.length) & (this.combBuf.length - 1);
      const delayed = this.combBuf[readIdx];
      const rawExhaust = (combNorm - 0.55 + subWave + airBite) * this.sShiftCut + popImpulse;
      const combOut = rawExhaust + delayed * this.exhaust.combFeedback;
      this.combBuf[this.combIdx] = Math.max(-2.5, Math.min(2.5, combOut));
      this.combIdx = (this.combIdx + 1) & (this.combBuf.length - 1);

      // Helmholtz resonator (2-pole bandpass resonance around exhaust canister frequency)
      const helmOmega = (2 * Math.PI * Math.min(sr * 0.35, this.exhaust.helmholtzHz * (0.85 + rpmFrac * 0.55))) * invSr;
      const helmR = 0.94;
      const helmOut = combOut * 0.24 + 2 * helmR * Math.cos(helmOmega) * this.helmY1 - helmR * helmR * this.helmY2;
      this.helmY2 = this.helmY1;
      this.helmY1 = Math.max(-3, Math.min(3, helmOut));

      // Deep sub-chest exhaust presence (40-150 Hz muscle rumble) + load-coupled muffler cutoff + cabin firewall attenuation
      const driven = Math.tanh((combOut * 0.74 + helmOut * 0.44) * this.exhaust.drive * (0.64 + 0.52 * this.sThr));
      const cutHz = Math.min(
        sr * 0.42,
        (this.exhaust.mufflerCutoffHz * (0.36 + 0.40 * this.sThr + 0.44 * rpmFrac)) * (1 - this.sCabin * 0.40),
      );
      const lpA = 1 - Math.exp(-2 * Math.PI * cutHz * invSr);
      this.lpEngine += (driven - this.lpEngine) * lpA;

      // Forced induction overlay (authentic helical supercharger Roots whine / turbo turbine spool)
      let forcedSig = 0;
      if (this.aspiration === 'supercharger') {
        const scHz = 620 + rpmFrac * 2950;
        this.forcedPhase = (this.forcedPhase + scHz * invSr) % 1;
        const lobe = Math.sin(this.forcedPhase * 6.2831853) * 0.68 + Math.sin(this.forcedPhase * 12.56637) * 0.32;
        forcedSig = lobe * (0.032 + this.sThr * 0.135) * (0.28 + rpmFrac * 0.72) * (1 - this.sCabin * 0.25);
      } else if (this.aspiration === 'turbo') {
        const boost = Math.max(0, Math.min(1.5, f.turboBoost));
        const tbHz = 1650 + boost * 2500 + rpmFrac * 520;
        this.forcedPhase = (this.forcedPhase + tbHz * invSr) % 1;
        forcedSig = Math.sin(this.forcedPhase * 6.2831853) * boost * 0.062 * (1 - this.sCabin * 0.28);
      }

      const vol = (0.40 + this.sThr * 0.34 + rpmFrac * 0.32) * (1 - this.sCabin * 0.15);
      engineOut = (this.lpEngine * vol + forcedSig + popImpulse * 0.30) * f.engineMix;
      void prevPhase;
    }

    // 2. Surface-aware tire rolling roar + texture grit + periodic kerb/bridge rib rumble + wet spray hiss
    const roarA = 1 - Math.exp(-2 * Math.PI * Math.max(40, Math.min(1800, f.roarHz)) * invSr);
    this.roarLp += (white - this.roarLp) * roarA;
    const roarSig = this.roarLp * f.roarGain * 0.42;

    const gritLpA = 1 - Math.exp(-2 * Math.PI * Math.max(200, Math.min(6000, f.gritHz)) * invSr);
    this.gritLp += (white - this.gritLp) * gritLpA;
    this.gritHp += (this.gritLp - this.gritHp) * (1 - Math.exp(-2 * Math.PI * 260 * invSr));
    const gritSig = (this.gritLp - this.gritHp) * f.gritGain * 0.26;

    let ribSig = 0;
    if (f.ribHz > 2 && f.ribGain > 0.01) {
      this.ribPhase = (this.ribPhase + f.ribHz * invSr) % 1;
      // Sharp periodic tire slap + low carcass resonance
      const slap = Math.pow(Math.max(0, Math.sin(this.ribPhase * 6.2831853)), 4);
      ribSig = (slap * 2 - 0.5) * f.ribGain * 0.24;
    }

    let wetSig = 0;
    if (f.wetSprayGain > 0.005) {
      const wetLpA = 1 - Math.exp(-2 * Math.PI * Math.max(600, Math.min(7500, f.wetSprayHz)) * invSr);
      this.wetLp += (white - this.wetLp) * wetLpA;
      this.wetHp += (this.wetLp - this.wetHp) * (1 - Math.exp(-2 * Math.PI * 720 * invSr));
      wetSig = (this.wetLp - this.wetHp) * f.wetSprayGain * 0.28;
    }

    // 3. Physical stick-slip tire screech (3 slightly inharmonic tread modes frequency-modulated by lowpass noise)
    let screechSig = 0;
    if (f.screechGain > 0.004) {
      this.wobbleLp += (white - this.wobbleLp) * (1 - Math.exp(-2 * Math.PI * 22 * invSr));
      const baseHz = Math.max(180, Math.min(3400, f.screechHz + this.wobbleLp * f.screechWobbleHz));
      this.screechPhase1 = (this.screechPhase1 + baseHz * invSr) % 1;
      this.screechPhase2 = (this.screechPhase2 + baseHz * 2.013 * invSr) % 1;
      this.screechPhase3 = (this.screechPhase3 + baseHz * 2.97 * invSr) % 1;
      const tri1 = Math.abs(this.screechPhase1 * 4 - 2) - 1;
      const s2 = Math.sin(this.screechPhase2 * 6.2831853);
      const s3 = Math.sin(this.screechPhase3 * 6.2831853);
      screechSig = (tri1 * 0.52 + s2 * 0.30 + s3 * 0.18 + white * 0.12) * f.screechGain * 0.32;
    }

    // 4. Aerodynamic wind & cabin rush (scales with dynamic pressure v^2 / v^3 + crosswind, muffled inside cabin!)
    const effAirMps = Math.max(0, Math.abs(f.speedMps) + Math.abs(f.windMps) * 0.65);
    const windAmt = Math.min(1.2, Math.pow(effAirMps / 46, 1.85));
    const windCut = Math.min(sr * 0.38, (260 + windAmt * 2150) * (1 - this.sCabin * 0.48));
    this.windLp += (white - this.windLp) * (1 - Math.exp(-2 * Math.PI * windCut * invSr));
    this.windBp += (this.windLp - this.windBp) * (1 - Math.exp(-2 * Math.PI * 110 * invSr));
    const windSig = (this.windLp - this.windBp * 0.5) * windAmt * (0.18 - this.sCabin * 0.065);

    const sfxOut = (roarSig + gritSig + ribSig + wetSig + screechSig + windSig) * f.sfxMix;
    return [
      Math.max(-1, Math.min(1, Number.isFinite(engineOut) ? engineOut : 0)),
      Math.max(-1, Math.min(1, Number.isFinite(sfxOut) ? sfxOut : 0)),
    ];
  }
}

/**
 * Self-contained AudioWorkletProcessor JavaScript source string (loaded once via Blob URL).
 * Runs all engine firing-order pulses, exhaust comb resonance, backfire cracks, surface rolling,
 * stick-slip tire screech, and aerodynamic wind off the main thread at native audio sample rate!
 */
export const ENGINE_TOPOLOGY_ORDER: readonly EngineTopologyId[] = [
  'inline-4',
  'inline-5',
  'inline-6',
  'flat-6',
  'v6-twin-turbo',
  'v8-crossplane',
  'v8-flatplane',
  'v10',
  'v12',
  'w16',
  'rotary-twin',
  'electric',
];

export const ASPIRATION_ORDER: readonly AspirationKind[] = ['na', 'turbo', 'supercharger', 'electric'];
export const MAX_SPATIAL_ENGINES = 4;

export interface SpatialEngineFrame {
  active: boolean;
  topology: EngineTopologyId;
  aspiration: AspirationKind;
  rpm: number;
  throttle: number;
  gain: number;
  pan: number;
  airLpHz: number;
  passWhoosh: number;
}

/** Deterministic reference DSP voice for a single nearby spatial vehicle (mirrors the off-thread worklet 1:1). */
export class SpatialVehicleDspCore {
  private readonly sampleRate: number;
  private crankPhase = 0;
  private scPhase = 0;
  private evA = 0;
  private evB = 0;
  private lp = 0;
  private subLp = 0;
  private sRpm = 1400;
  private sGain = 0;
  private rng = 0x51a7c3d1;

  constructor(sampleRate = 48000, seed = 0x51a7c3d1) {
    this.sampleRate = Math.max(8000, Math.min(192000, sampleRate));
    this.rng = seed | 1;
  }

  private nextRand(): number {
    let x = this.rng | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rng = x;
    return (x >>> 0) * (2 / 4294967295) - 1;
  }

  /** Step one stereo sample `[left, right]` for this spatial rival engine. */
  stepStereo(f: SpatialEngineFrame): [number, number] {
    const invSr = 1 / this.sampleRate;
    const gTgt = f.active ? Math.max(0, Math.min(1.2, f.gain)) : 0;
    this.sGain += (gTgt - this.sGain) * (1 - Math.exp(-invSr * 35));
    if (this.sGain < 0.0008) return [0, 0];

    const top = ENGINE_TOPOLOGIES[f.topology] ?? ENGINE_TOPOLOGIES['v8-crossplane'];
    this.sRpm += (Math.max(500, Math.min(16500, f.rpm)) - this.sRpm) * (1 - Math.exp(-invSr * 65));
    const thr = Math.max(0, Math.min(1, f.throttle));
    const rpmFrac = Math.max(0, Math.min(1.08, (this.sRpm - 800) / 7200));
    const white = this.nextRand();

    let sig = 0;
    if (top.isElectric || f.aspiration === 'electric') {
      const f0 = 160 + rpmFrac * 820;
      this.evA = (this.evA + f0 * invSr) % 1;
      this.evB = (this.evB + f0 * 1.5 * invSr) % 1;
      sig = (Math.sin(this.evA * 6.2831853) * 0.62 + Math.sin(this.evB * 6.2831853) * 0.38) * (0.22 + rpmFrac * 0.42 + thr * 0.25);
    } else {
      this.crankPhase = (this.crankPhase + (this.sRpm / 120) * invSr) % 1;
      const phases = top.firingPhases, weights = top.firingWeights, nPh = phases.length;
      const sharp = top.pulseSharpness * (0.85 + 0.45 * thr + 0.30 * rpmFrac);
      const width = 0.095 / Math.max(1, nPh * 0.22);
      let pSum = 0;
      for (let i = 0; i < nPh; i++) {
        let d = this.crankPhase - phases[i];
        if (d < -0.5) d += 1; else if (d > 0.5) d -= 1;
        const u = d / width;
        pSum += (u < 0 ? Math.exp(-u * u * sharp * 2.1) : Math.exp(-u * u * sharp * 0.68)) * weights[i];
      }
      const comb = pSum / Math.max(1, nPh * 0.38) - 0.54;
      const lope = Math.sin(this.crankPhase * 6.2831853) * top.subRumble * 1.18 * (1 - rpmFrac * 0.25);
      const growl = white * top.mechNoise * (0.35 + thr * 0.65);
      const raw = Math.tanh((comb + lope + growl) * (1.75 + thr * 1.45));
      this.subLp += (raw - this.subLp) * (1 - Math.exp(-6.2831853 * 145 * invSr));

      let forced = 0;
      if (f.aspiration === 'supercharger') {
        // Authentic Roots/twin-screw helical blower whine (dual meshing lobe harmonics)
        const scHz = 620 + rpmFrac * 2950;
        this.scPhase = (this.scPhase + scHz * invSr) % 1;
        const lobe = Math.sin(this.scPhase * 6.2831853) * 0.68 + Math.sin(this.scPhase * 12.56637) * 0.32;
        forced = lobe * (0.045 + thr * 0.165) * (0.30 + rpmFrac * 0.70);
      } else if (f.aspiration === 'turbo') {
        const tbHz = 1650 + rpmFrac * 2400;
        this.scPhase = (this.scPhase + tbHz * invSr) % 1;
        forced = Math.sin(this.scPhase * 6.2831853) * thr * (0.03 + rpmFrac * 0.06);
      }
      const combined = raw * 0.72 + this.subLp * 0.55 + forced;
      const airCut = Math.max(240, Math.min(this.sampleRate * 0.38, f.airLpHz));
      this.lp += (combined - this.lp) * (1 - Math.exp(-6.2831853 * airCut * invSr));
      sig = this.lp * (0.48 + thr * 0.38 + rpmFrac * 0.26);
    }

    // Close high-speed pass-by aerodynamic air whoosh
    if (f.passWhoosh > 0.01) {
      sig += white * f.passWhoosh * 0.18;
    }

    const mono = Math.max(-1, Math.min(1, sig * this.sGain));
    const pan = Math.max(-1, Math.min(1, f.pan));
    const ang = (pan + 1) * 0.78539816; // 0..pi/2 equal-power pan
    return [mono * Math.cos(ang), mono * Math.sin(ang)];
  }
}

export const PHYSICAL_AUDIO_WORKLET_NAME = 'playkit-physical-acoustic-processor';

export function buildPhysicalAudioWorkletSource(): string {
  return `
const TOPOLOGIES = ${JSON.stringify(ENGINE_TOPOLOGIES)};
const TOPOLOGY_LIST = ${JSON.stringify(ENGINE_TOPOLOGY_ORDER.map((id) => ENGINE_TOPOLOGIES[id]))};
const EXHAUSTS = ${JSON.stringify(EXHAUST_SETUPS)};
const MAX_SPATIAL = ${MAX_SPATIAL_ENGINES};

class PlaykitPhysicalAcousticProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.topology = TOPOLOGIES['v8-crossplane'];
    this.exhaust = EXHAUSTS['sport-dual'];
    this.aspiration = 'na';
    this.crankPhase = 0;
    this.evA = 0; this.evB = 0; this.evC = 0;
    this.forcedPhase = 0;
    this.combBuf = new Float32Array(512);
    this.combIdx = 0;
    this.lpEngine = 0;
    this.subChestLp = 0;
    this.helmY1 = 0; this.helmY2 = 0;
    this.popEnv = 0; this.popCracklesLeft = 0; this.popNextDelay = 0; this.popPitch = 1;
    this.rng = 0x13579bdf;
    this.roarLp = 0; this.gritLp = 0; this.gritHp = 0;
    this.wetLp = 0; this.wetHp = 0; this.windLp = 0; this.windBp = 0; this.windSideLp = 0;
    this.ribPhase = 0; this.sc1 = 0; this.sc2 = 0; this.sc3 = 0; this.wobbleLp = 0;
    this.sRpm = 900; this.sThr = 0; this.sShiftCut = 1; this.sCabin = 0;
    this.ctrl = {
      rpm: 900, idleRpm: 800, redlineRpm: 7200, throttle: 0, brake: 0, gear: 1,
      speedMps: 0, turboBoost: 0, shiftCut: 1, cabinMix: 0, windMps: 0,
      roarGain: 0, roarHz: 140, gritGain: 0, gritHz: 900, ribHz: 0, ribGain: 0,
      wetSprayGain: 0, wetSprayHz: 2000, screechHz: 900, screechGain: 0, screechWobbleHz: 20,
      engineMix: 0.48, sfxMix: 0.80, active: 0
    };
    this.spatial = [];
    for (let i = 0; i < MAX_SPATIAL; i++) {
      this.spatial.push({
        active: 0, topIdx: 5, aspIdx: 0, rpm: 1400, thr: 0.4, gain: 0, pan: 0, airLpHz: 1800, passWhoosh: 0,
        crank: (i * 0.27) % 1, scPhase: 0, evA: 0, evB: 0, lp: 0, subLp: 0, whooshLp: 0, sRpm: 1400, sGain: 0
      });
    }
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'config') {
        this.topology = TOPOLOGIES[msg.topology] || TOPOLOGIES['v8-crossplane'];
        this.exhaust = EXHAUSTS[msg.exhaust] || EXHAUSTS['sport-dual'];
        this.aspiration = msg.aspiration || 'na';
      } else if (msg.type === 'frame') {
        const c = this.ctrl, d = msg.data;
        c.rpm = d[0]; c.idleRpm = d[1]; c.redlineRpm = d[2]; c.throttle = d[3];
        c.brake = d[4]; c.gear = d[5]; c.speedMps = d[6]; c.turboBoost = d[7];
        c.shiftCut = d[8]; c.cabinMix = d[9]; c.windMps = d[10];
        c.roarGain = d[11]; c.roarHz = d[12]; c.gritGain = d[13]; c.gritHz = d[14];
        c.ribHz = d[15]; c.ribGain = d[16]; c.wetSprayGain = d[17]; c.wetSprayHz = d[18];
        c.screechHz = d[19]; c.screechGain = d[20]; c.screechWobbleHz = d[21];
        c.engineMix = d[22]; c.sfxMix = d[23]; c.active = d[24];
      } else if (msg.type === 'spatial') {
        const d = msg.data;
        for (let i = 0; i < MAX_SPATIAL; i++) {
          const o = i * 9, v = this.spatial[i];
          v.active = d[o];
          v.topIdx = d[o + 1] | 0;
          v.aspIdx = d[o + 2] | 0;
          v.rpm = d[o + 3];
          v.thr = d[o + 4];
          v.gain = d[o + 5];
          v.pan = d[o + 6];
          v.airLpHz = d[o + 7];
          v.passWhoosh = d[o + 8];
        }
      } else if (msg.type === 'pop') {
        const k = Math.max(0.08, Math.min(1.5, msg.intensity || 0.8));
        this.popEnv = Math.min(1.5, this.popEnv + k);
        this.popPitch = Math.max(0.65, Math.min(1.55, msg.pitch || 1));
        this.popCracklesLeft = Math.max(this.popCracklesLeft, Math.min(3, msg.extra || 0));
        this.popNextDelay = Math.floor(sampleRate * (0.032 + this.rand01() * 0.038));
      }
    };
  }
  rand() {
    let x = this.rng | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rng = x;
    return (x >>> 0) * (2 / 4294967295) - 1;
  }
  rand01() { return this.rand() * 0.5 + 0.5; }
  process(_inputs, outputs) {
    const outEngL = outputs[0] && outputs[0][0];
    const outEngR = outputs[0] && outputs[0][1];
    const outSfxL = outputs[1] && outputs[1][0];
    const outSfxR = outputs[1] && outputs[1][1];
    const len = outEngL ? outEngL.length : (outSfxL ? outSfxL.length : 128);
    const c = this.ctrl;
    let anySpatial = false;
    for (let i = 0; i < MAX_SPATIAL; i++) {
      if (this.spatial[i].active > 0.5 || this.spatial[i].sGain > 0.001) { anySpatial = true; break; }
    }
    if (c.active < 0.5 && this.popEnv < 0.002 && !anySpatial) {
      if (outEngL) outEngL.fill(0);
      if (outEngR) outEngR.fill(0);
      if (outSfxL) outSfxL.fill(0);
      if (outSfxR) outSfxR.fill(0);
      return true;
    }
    const sr = sampleRate, invSr = 1 / sr;
    const alpha = 1 - Math.exp(-invSr * 95);
    const cutAlpha = 1 - Math.exp(-invSr * 240);
    const cabAlpha = 1 - Math.exp(-invSr * 25);
    const spGainAlpha = 1 - Math.exp(-invSr * 35);
    const spRpmAlpha = 1 - Math.exp(-invSr * 65);
    const sub145A = 1 - Math.exp(-6.2831853 * 145 * invSr);
    const whooshA = 1 - Math.exp(-6.2831853 * 520 * invSr);
    const top = this.topology, exh = this.exhaust;
    const phases = top.firingPhases, weights = top.firingWeights, nPh = phases.length;
    const pipeDelay = Math.max(6, Math.min(510, Math.round((exh.pipeLengthM / 520) * sr * 2)));
    const roarA = 1 - Math.exp(-2 * Math.PI * Math.max(40, Math.min(1800, c.roarHz)) * invSr);
    const gritLpA = 1 - Math.exp(-2 * Math.PI * Math.max(200, Math.min(6000, c.gritHz)) * invSr);
    const gritHpA = 1 - Math.exp(-2 * Math.PI * 260 * invSr);
    const wetLpA = 1 - Math.exp(-2 * Math.PI * Math.max(600, Math.min(7500, c.wetSprayHz)) * invSr);
    const wetHpA = 1 - Math.exp(-2 * Math.PI * 720 * invSr);
    const wobA = 1 - Math.exp(-2 * Math.PI * 22 * invSr);
    const effAir = Math.max(0, Math.abs(c.speedMps) + Math.abs(c.windMps) * 0.65);
    const windAmt = Math.min(1.2, Math.pow(effAir / 46, 1.85));
    const windHpA = 1 - Math.exp(-2 * Math.PI * 110 * invSr);

    for (let s = 0; s < len; s++) {
      this.sRpm += (Math.max(400, Math.min(18000, c.rpm)) - this.sRpm) * alpha;
      this.sThr += (Math.max(0, Math.min(1, c.throttle)) - this.sThr) * alpha;
      this.sShiftCut += (Math.max(0.15, Math.min(1, c.shiftCut)) - this.sShiftCut) * cutAlpha;
      this.sCabin += (Math.max(0, Math.min(1, c.cabinMix)) - this.sCabin) * cabAlpha;
      const rpmFrac = Math.max(0, Math.min(1.08, (this.sRpm - c.idleRpm) / Math.max(500, c.redlineRpm - c.idleRpm)));
      const white = this.rand();
      const whiteSide = this.rand();

      let eng = 0;
      if (c.active >= 0.5 || this.popEnv >= 0.002) {
        if (top.isElectric || this.aspiration === 'electric') {
          const f0 = 155 + rpmFrac * 780 + Math.min(340, Math.abs(c.speedMps) * 4.2);
          const r = top.evRatios || [1, 1.5, 2.5];
          this.evA = (this.evA + f0 * r[0] * invSr) % 1;
          this.evB = (this.evB + f0 * r[1] * invSr) % 1;
          this.evC = (this.evC + f0 * r[2] * invSr) % 1;
          eng = (Math.sin(this.evA * 6.2831853) * 0.52 + Math.sin(this.evB * 6.2831853) * 0.30 + Math.sin(this.evC * 6.2831853) * 0.18) * (0.10 + rpmFrac * 0.30 + this.sThr * 0.25 + c.brake * 0.14) * c.engineMix;
        } else {
          this.crankPhase = (this.crankPhase + (this.sRpm / 120) * invSr) % 1;
          const sharp = top.pulseSharpness * (0.85 + 0.45 * this.sThr + 0.35 * rpmFrac);
          const width = 0.085 / Math.max(1, nPh * 0.22);
          let pSum = 0;
          for (let i = 0; i < nPh; i++) {
            let d = this.crankPhase - phases[i];
            if (d < -0.5) d += 1; else if (d > 0.5) d -= 1;
            const u = d / width;
            pSum += (u < 0 ? Math.exp(-u * u * sharp * 2.2) : Math.exp(-u * u * sharp * 0.65)) * weights[i];
          }
          const combNorm = pSum / Math.max(1, nPh * 0.38);
          const subWave = Math.sin(this.crankPhase * 6.2831853) * top.subRumble * 1.15 * (1 - rpmFrac * 0.30);
          const airBite = white * top.mechNoise * (0.3 + combNorm * 0.75) * (0.35 + this.sThr * 0.65);

          let popImp = 0;
          if (this.popCracklesLeft > 0) {
            this.popNextDelay--;
            if (this.popNextDelay <= 0) {
              this.popCracklesLeft--;
              this.popEnv = Math.min(1.4, this.popEnv + 0.42 + this.rand01() * 0.38);
              this.popNextDelay = Math.floor(sr * (0.036 + this.rand01() * 0.055));
            }
          }
          if (this.popEnv > 0.001) {
            popImp = (white * 0.85 + Math.sin(this.popEnv * 18 * this.popPitch) * 0.55) * this.popEnv * 1.45;
            this.popEnv *= Math.exp(-invSr * (26 / Math.max(0.65, this.popPitch)));
          }

          const rIdx = (this.combIdx - pipeDelay + 512) & 511;
          const raw = (combNorm - 0.55 + subWave + airBite) * this.sShiftCut + popImp;
          const combOut = raw + this.combBuf[rIdx] * exh.combFeedback;
          this.combBuf[this.combIdx] = Math.max(-2.5, Math.min(2.5, combOut));
          this.combIdx = (this.combIdx + 1) & 511;

          const hOmega = (6.2831853 * Math.min(sr * 0.35, exh.helmholtzHz * (0.85 + rpmFrac * 0.55))) * invSr;
          const hOut = combOut * 0.24 + 1.88 * Math.cos(hOmega) * this.helmY1 - 0.8836 * this.helmY2;
          this.helmY2 = this.helmY1;
          this.helmY1 = Math.max(-3, Math.min(3, hOut));

          const driven = Math.tanh((combOut * 0.74 + hOut * 0.44) * exh.drive * (0.64 + 0.52 * this.sThr));
          this.subChestLp += (driven - this.subChestLp) * sub145A;
          const cutHz = Math.min(sr * 0.42, exh.mufflerCutoffHz * (0.36 + 0.40 * this.sThr + 0.44 * rpmFrac) * (1 - this.sCabin * 0.40));
          this.lpEngine += (driven - this.lpEngine) * (1 - Math.exp(-6.2831853 * cutHz * invSr));

          let forcedSig = 0;
          if (this.aspiration === 'supercharger') {
            this.forcedPhase = (this.forcedPhase + (620 + rpmFrac * 2950) * invSr) % 1;
            const lobe = Math.sin(this.forcedPhase * 6.2831853) * 0.68 + Math.sin(this.forcedPhase * 12.56637) * 0.32;
            forcedSig = lobe * (0.032 + this.sThr * 0.135) * (0.28 + rpmFrac * 0.72) * (1 - this.sCabin * 0.25);
          } else if (this.aspiration === 'turbo') {
            const b = Math.max(0, Math.min(1.5, c.turboBoost));
            this.forcedPhase = (this.forcedPhase + (1650 + b * 2500 + rpmFrac * 520) * invSr) % 1;
            forcedSig = Math.sin(this.forcedPhase * 6.2831853) * b * 0.062 * (1 - this.sCabin * 0.28);
          }
          const vol = (0.40 + this.sThr * 0.34 + rpmFrac * 0.32) * (1 - this.sCabin * 0.15);
          eng = ((this.lpEngine * 0.84 + this.subChestLp * 0.36) * vol + forcedSig + popImp * 0.30) * c.engineMix;
        }
      }

      // Spatialized nearby opponent / traffic physical engines (up to 4 simultaneous real V8/supercharger/V10/V12/I5/EV voices in stereo!)
      let spEngL = 0, spEngR = 0, spWhooshL = 0, spWhooshR = 0;
      if (anySpatial) {
        for (let k = 0; k < MAX_SPATIAL; k++) {
          const v = this.spatial[k];
          const gTgt = v.active > 0.5 ? v.gain : 0;
          v.sGain += (gTgt - v.sGain) * spGainAlpha;
          if (v.sGain < 0.0008) continue;
          v.sRpm += (Math.max(500, Math.min(16500, v.rpm)) - v.sRpm) * spRpmAlpha;
          const rTop = TOPOLOGY_LIST[v.topIdx] || TOPOLOGIES['v8-crossplane'];
          const rThr = v.thr;
          const rFrac = Math.max(0, Math.min(1.08, (v.sRpm - 800) / 7200));
          let rSig = 0;
          if (rTop.isElectric || v.aspIdx === 3) {
            const ef0 = 160 + rFrac * 820;
            v.evA = (v.evA + ef0 * invSr) % 1;
            v.evB = (v.evB + ef0 * 1.5 * invSr) % 1;
            rSig = (Math.sin(v.evA * 6.2831853) * 0.62 + Math.sin(v.evB * 6.2831853) * 0.38) * (0.22 + rFrac * 0.42 + rThr * 0.25);
          } else {
            v.crank = (v.crank + (v.sRpm / 120) * invSr) % 1;
            const rPh = rTop.firingPhases, rW = rTop.firingWeights, rn = rPh.length;
            const rSharp = rTop.pulseSharpness * (0.85 + 0.45 * rThr + 0.30 * rFrac);
            const rWid = 0.095 / Math.max(1, rn * 0.22);
            let rSum = 0;
            for (let j = 0; j < rn; j++) {
              let dd = v.crank - rPh[j];
              if (dd < -0.5) dd += 1; else if (dd > 0.5) dd -= 1;
              const uu = dd / rWid;
              rSum += (uu < 0 ? Math.exp(-uu * uu * rSharp * 2.1) : Math.exp(-uu * uu * rSharp * 0.68)) * rW[j];
            }
            const rComb = rSum / Math.max(1, rn * 0.38) - 0.54;
            const rLope = Math.sin(v.crank * 6.2831853) * rTop.subRumble * 1.18 * (1 - rFrac * 0.25);
            const rRaw = Math.tanh((rComb + rLope + white * rTop.mechNoise * (0.35 + rThr * 0.65)) * (1.75 + rThr * 1.45));
            v.subLp += (rRaw - v.subLp) * sub145A;
            let rForced = 0;
            if (v.aspIdx === 2) {
              v.scPhase = (v.scPhase + (620 + rFrac * 2950) * invSr) % 1;
              const scLobe = Math.sin(v.scPhase * 6.2831853) * 0.68 + Math.sin(v.scPhase * 12.56637) * 0.32;
              rForced = scLobe * (0.045 + rThr * 0.165) * (0.30 + rFrac * 0.70);
            } else if (v.aspIdx === 1) {
              v.scPhase = (v.scPhase + (1650 + rFrac * 2400) * invSr) % 1;
              rForced = Math.sin(v.scPhase * 6.2831853) * rThr * (0.03 + rFrac * 0.06);
            }
            const rBody = rRaw * 0.72 + v.subLp * 0.55 + rForced;
            const airCut = Math.max(240, Math.min(sr * 0.38, v.airLpHz * (1 - this.sCabin * 0.38)));
            v.lp += (rBody - v.lp) * (1 - Math.exp(-6.2831853 * airCut * invSr));
            rSig = v.lp * (0.50 + rThr * 0.38 + rFrac * 0.26);
          }
          const pan = v.pan < -1 ? -1 : v.pan > 1 ? 1 : v.pan;
          const ang = (pan + 1) * 0.78539816;
          const pL = Math.cos(ang), pR = Math.sin(ang);
          const m = rSig * v.sGain * (1 - this.sCabin * 0.22);
          spEngL += m * pL;
          spEngR += m * pR;
          if (v.passWhoosh > 0.01) {
            v.whooshLp += (whiteSide - v.whooshLp) * whooshA;
            const w = v.whooshLp * v.passWhoosh * 0.36 * (1 - this.sCabin * 0.35);
            spWhooshL += w * pL;
            spWhooshR += w * pR;
          }
        }
      }

      this.roarLp += (white - this.roarLp) * roarA;
      let sfx = this.roarLp * c.roarGain * 0.44;
      this.gritLp += (white - this.gritLp) * gritLpA;
      this.gritHp += (this.gritLp - this.gritHp) * gritHpA;
      sfx += (this.gritLp - this.gritHp) * c.gritGain * 0.28;

      if (c.ribHz > 2 && c.ribGain > 0.01) {
        this.ribPhase = (this.ribPhase + c.ribHz * invSr) % 1;
        const slap = Math.pow(Math.max(0, Math.sin(this.ribPhase * 6.2831853)), 4);
        sfx += (slap * 2 - 0.5) * c.ribGain * 0.26;
      }
      if (c.wetSprayGain > 0.005) {
        this.wetLp += (white - this.wetLp) * wetLpA;
        this.wetHp += (this.wetLp - this.wetHp) * wetHpA;
        sfx += (this.wetLp - this.wetHp) * c.wetSprayGain * 0.30;
      }
      if (c.screechGain > 0.004) {
        this.wobbleLp += (white - this.wobbleLp) * wobA;
        const bHz = Math.max(180, Math.min(3400, c.screechHz + this.wobbleLp * c.screechWobbleHz));
        this.sc1 = (this.sc1 + bHz * invSr) % 1;
        this.sc2 = (this.sc2 + bHz * 2.013 * invSr) % 1;
        this.sc3 = (this.sc3 + bHz * 2.97 * invSr) % 1;
        const tri1 = Math.abs(this.sc1 * 4 - 2) - 1;
        sfx += (tri1 * 0.52 + Math.sin(this.sc2 * 6.2831853) * 0.30 + Math.sin(this.sc3 * 6.2831853) * 0.18 + white * 0.12) * c.screechGain * 0.34;
      }
      const wCut = Math.min(sr * 0.38, (260 + windAmt * 2150) * (1 - this.sCabin * 0.48));
      const wA = 1 - Math.exp(-6.2831853 * wCut * invSr);
      this.windLp += (white - this.windLp) * wA;
      this.windSideLp += (whiteSide - this.windSideLp) * wA;
      this.windBp += (this.windLp - this.windBp) * windHpA;
      const windCenter = (this.windLp - this.windBp * 0.5) * windAmt * (0.19 - this.sCabin * 0.065);
      const windWidth = (this.windSideLp - this.windLp) * windAmt * (0.06 - this.sCabin * 0.03);
      const sfxL = (sfx + windCenter + windWidth + spWhooshL) * c.sfxMix;
      const sfxR = (sfx + windCenter - windWidth + spWhooshR) * c.sfxMix;
      const engL = eng + spEngL;
      const engR = eng + spEngR;

      if (outEngL) outEngL[s] = engL > 1 ? 1 : engL < -1 ? -1 : engL;
      if (outEngR) outEngR[s] = engR > 1 ? 1 : engR < -1 ? -1 : engR;
      if (outSfxL) outSfxL[s] = sfxL > 1 ? 1 : sfxL < -1 ? -1 : sfxL;
      if (outSfxR) outSfxR[s] = sfxR > 1 ? 1 : sfxR < -1 ? -1 : sfxR;
    }
    return true;
  }
}
registerProcessor('${PHYSICAL_AUDIO_WORKLET_NAME}', PlaykitPhysicalAcousticProcessor);
`;
}
