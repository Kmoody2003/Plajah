// playkit/audio/physicalAudioEngine.ts
//
// Unified Playkit Physical Audio Simulation Engine (reusable across ALL Playkit games).
//
// Architecture:
//  - Runs continuous real-time physical synthesis (firing-order combustion pulses, exhaust pipe comb
//    + Helmholtz resonance, turbo/supercharger induction, stick-slip tire screech, surface-aware
//    rolling acoustics, kerb/bridge rib pulses, wet hydro-spray, and aerodynamic wind) completely
//    OFF the main thread inside a single Blob-URL AudioWorkletProcessor (~0.03 ms/frame JS cost).
//  - Provides universal modal object acoustics (doors shutting/opening/latching, material-pair crashes
//    and impacts, wheel-arch gravel pings, and distance-delayed spatial exhaust backfires for both
//    the player vehicle and nearby AI/remote vehicles).
//  - Graceful fallback when AudioWorklet is unavailable (e.g., restricted environments or headless tests):
//    all event synthesizers still work cleanly via lightweight native Web Audio nodes with zero errors.

import {
  computeDoorAcoustics,
  computeModalImpact,
  computeSurfaceRollingParams,
  type AcousticMaterialId,
  type DoorAcousticAction,
  type DoorAcousticKind,
  type SurfaceAcousticId,
} from './modalMaterials';
import {
  ASPIRATION_ORDER,
  ENGINE_TOPOLOGY_ORDER,
  EXHAUST_SETUPS,
  MAX_SPATIAL_ENGINES,
  PHYSICAL_AUDIO_WORKLET_NAME,
  buildPhysicalAudioWorkletSource,
  type AspirationKind,
  type EngineTopologyId,
  type ExhaustSetupId,
} from './engineAcoustics';

export interface VehicleAcousticFrame {
  rpm: number;
  idleRpm: number;
  redlineRpm: number;
  throttle: number;
  brake: number;
  gear: number;
  speedMps: number;
  turboBoost: number;
  shiftTimer: number;
  surface: SurfaceAcousticId;
  wetness01: number;
  slip01: number;
  load01?: number;
  isAirborne?: boolean;
  isBraking?: boolean;
  /** 0 = exterior camera, 1 = enclosed interior/cockpit camera (applies cabin firewall/glass lowpass). */
  cabinMix?: number;
  /** Ambient wind speed (m/s) added to aerodynamic rush. */
  windMps?: number;
  /** Relative mix weight of the physical combustion/exhaust worklet layer (0..1.5). */
  engineMix?: number;
  /** Relative mix weight of the physical tire/surface/wind worklet layer (0..1.5). */
  sfxMix?: number;
}

export interface SpatialVehicleAudioInput {
  topology: EngineTopologyId;
  aspiration: AspirationKind;
  rpm: number;
  throttle: number;
  distanceM: number;
  approachMps: number;
  pan: number;
  relSpeedMps?: number;
}

export interface SpatialExhaustPopOptions {
  intensity?: number;
  /** Distance from listener in metres (0 = player vehicle). */
  distanceM?: number;
  /** Stereo pan (-1 left .. +1 right). */
  pan?: number;
  /** Pipe length (m) tuning the exhaust resonance pitch (default: active vehicle's pipe length). */
  pipeLengthM?: number;
  /** Trigger an overrun multi-pop crackle cluster (2-3 rapid pops). */
  doublePop?: boolean;
}

const workletRegistered = new WeakMap<AudioContext, Promise<boolean>>();

function ensureWorkletModule(ctx: AudioContext): Promise<boolean> {
  const existing = workletRegistered.get(ctx);
  if (existing) return existing;
  if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    const p = Promise.resolve(false);
    workletRegistered.set(ctx, p);
    return p;
  }
  const src = buildPhysicalAudioWorkletSource();
  const blob = new Blob([src], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const p = ctx.audioWorklet
    .addModule(url)
    .then(() => {
      URL.revokeObjectURL(url);
      return true;
    })
    .catch(() => {
      URL.revokeObjectURL(url);
      return false;
    });
  workletRegistered.set(ctx, p);
  return p;
}

export class PlaykitPhysicalAudioEngine {
  private ctx: AudioContext | null = null;
  private engineDest: AudioNode | null = null;
  private sfxDest: AudioNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletReady = false;
  private noiseBuf: AudioBuffer | null = null;

  private topology: EngineTopologyId = 'v8-crossplane';
  private exhaust: ExhaustSetupId = 'sport-dual';
  private aspiration: AspirationKind = 'na';
  private active = true;

  // Reusable packed control vectors (zero per-frame allocations!)
  private readonly frameData = new Float32Array(25);
  private readonly spatialData = new Float32Array(MAX_SPATIAL_ENGINES * 9);
  private lastPostAt = 0;
  private lastSpatialPostAt = 0;
  private lastPingAt = 0;
  private lastRivalPopAt = 0;
  private lastPlayerPopAt = 0;
  private lastDoorAt = 0;
  private lastImpactAt = 0;
  private lastGear = 0;
  private lastThrottle = 0;

  get isWorkletActive(): boolean {
    return this.workletReady && this.workletNode !== null;
  }

  /** Attach to the host game's shared AudioContext and buses (loads the off-thread AudioWorklet asynchronously). */
  init(ctx: AudioContext, engineDest: AudioNode, sfxDest: AudioNode, sharedNoise?: AudioBuffer | null): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.engineDest = engineDest;
    this.sfxDest = sfxDest;
    if (sharedNoise) {
      this.noiseBuf = sharedNoise;
    } else {
      const len = Math.max(4096, Math.floor(ctx.sampleRate * 1.2));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }

    void ensureWorkletModule(ctx).then((ok) => {
      if (!ok || this.ctx !== ctx || this.workletNode) return;
      try {
        const node = new AudioWorkletNode(ctx, PHYSICAL_AUDIO_WORKLET_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 2,
          outputChannelCount: [2, 2],
        });
        node.connect(engineDest, 0);
        node.connect(sfxDest, 1);
        this.workletNode = node;
        this.workletReady = true;
        this.postConfig();
      } catch {
        this.workletReady = false;
      }
    });
  }

  setEngineProfile(topology: EngineTopologyId, exhaust: ExhaustSetupId, aspiration: AspirationKind): void {
    if (this.topology === topology && this.exhaust === exhaust && this.aspiration === aspiration) return;
    this.topology = topology;
    this.exhaust = exhaust;
    this.aspiration = aspiration;
    this.postConfig();
  }

  setActive(on: boolean): void {
    this.active = on;
    if (!on && this.workletReady && this.workletNode) {
      this.frameData[24] = 0;
      this.workletNode.port.postMessage({ type: 'frame', data: this.frameData });
      this.spatialData.fill(0);
      this.workletNode.port.postMessage({ type: 'spatial', data: this.spatialData });
    }
  }

  /**
   * Stream up to 4 nearest spatialized opponent / traffic combustion engines directly to the off-thread
   * AudioWorklet (real V8 crossplane lope, supercharger Roots whine, V10/V12 howl, Doppler pitch,
   * atmospheric distance low-pass, stereo pan, and high-speed pass-by air whoosh — zero GC!).
   */
  updateSpatialVehicles(vehicles: readonly SpatialVehicleAudioInput[]): void {
    if (!this.ctx || !this.workletReady || !this.workletNode) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSpatialPostAt < 0.016) return;
    this.lastSpatialPostAt = now;

    const d = this.spatialData;
    const count = this.active ? Math.min(MAX_SPATIAL_ENGINES, vehicles.length) : 0;
    for (let i = 0; i < MAX_SPATIAL_ENGINES; i++) {
      const o = i * 9;
      if (i >= count) {
        d[o] = 0;
        d[o + 5] = 0;
        d[o + 8] = 0;
        continue;
      }
      const v = vehicles[i];
      const dist = Math.max(1, v.distanceM);
      if (dist >= 88) {
        d[o] = 0;
        d[o + 5] = 0;
        d[o + 8] = 0;
        continue;
      }
      const att = Math.pow(Math.max(0, 1 - dist / 88), 1.45);
      const doppler = Math.max(0.76, Math.min(1.30, 343 / Math.max(240, 343 - v.approachMps)));
      const topIdx = Math.max(0, ENGINE_TOPOLOGY_ORDER.indexOf(v.topology));
      const aspIdx = Math.max(0, ASPIRATION_ORDER.indexOf(v.aspiration));
      const airLpHz = Math.max(380, 3600 * Math.exp(-dist * 0.026));
      const relSpd = Math.abs(v.relSpeedMps ?? v.approachMps);
      const passWhoosh = dist < 14 && relSpd > 8 ? Math.min(1, ((14 - dist) / 14) * ((relSpd - 8) / 36)) : 0;

      d[o] = 1;
      d[o + 1] = topIdx;
      d[o + 2] = aspIdx;
      d[o + 3] = Math.max(600, Math.min(16000, v.rpm * doppler));
      d[o + 4] = Math.max(0, Math.min(1, v.throttle));
      d[o + 5] = Math.min(0.65, att * (v.aspiration === 'electric' ? 0.28 : 0.56));
      d[o + 6] = Math.max(-1, Math.min(1, v.pan));
      d[o + 7] = airLpHz;
      d[o + 8] = passWhoosh;
    }
    this.workletNode.port.postMessage({ type: 'spatial', data: d });
  }

  private postConfig(): void {
    if (!this.workletReady || !this.workletNode) return;
    this.workletNode.port.postMessage({
      type: 'config',
      topology: this.topology,
      exhaust: this.exhaust,
      aspiration: this.aspiration,
    });
  }

  /**
   * Push live vehicle & surface physics to the off-thread AudioWorklet (~0.03 ms main-thread cost).
   * Automatically detects aggressive downshift rev-match blips, high-RPM overrun pops, and gravel stone pings!
   */
  updateVehicleFrame(v: VehicleAcousticFrame, dt = 0.016): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const roll = computeSurfaceRollingParams(
      v.surface,
      v.speedMps,
      v.wetness01,
      v.slip01,
      v.load01 ?? 0.65,
      Boolean(v.isAirborne),
      Boolean(v.isBraking),
    );

    // Automatic downshift rev-match exhaust burble / crackle when shifting down from high RPM
    const exhSpec = EXHAUST_SETUPS[this.exhaust];
    const rpmFrac = (v.rpm - v.idleRpm) / Math.max(500, v.redlineRpm - v.idleRpm);
    if (this.lastGear > 0 && v.gear > 0 && v.gear < this.lastGear && this.aspiration !== 'electric') {
      if (exhSpec.backfireRichness > 0.25 && rpmFrac > 0.34 && now - this.lastPlayerPopAt > 0.16) {
        this.triggerExhaustBackfire({
          intensity: 0.42 + exhSpec.backfireRichness * 0.46,
          distanceM: 0,
          doublePop: exhSpec.backfireRichness > 0.65 && rpmFrac > 0.52,
        });
      }
    }
    this.lastGear = v.gear;
    this.lastThrottle = v.throttle;

    // Stochastic gravel/stone wheel-arch pings on gravel & dirt roads
    if (roll.loosePingRate > 1 && now - this.lastPingAt > 1 / roll.loosePingRate) {
      if (Math.random() < Math.min(0.85, dt * roll.loosePingRate * 1.4)) {
        this.lastPingAt = now;
        this.triggerLooseStonePing(roll.loosePingGain * (0.45 + Math.random() * 0.55), (Math.random() - 0.5) * 1.3);
      }
    }

    if (!this.workletReady || !this.workletNode) return;
    // Cap control posts cleanly at ~60 Hz so 120-240 Hz monitors don't flood MessagePort
    if (now - this.lastPostAt < 0.014) return;
    this.lastPostAt = now;

    const d = this.frameData;
    d[0] = v.rpm;
    d[1] = v.idleRpm;
    d[2] = v.redlineRpm;
    d[3] = v.throttle;
    d[4] = v.brake;
    d[5] = v.gear;
    d[6] = v.speedMps;
    d[7] = v.turboBoost;
    d[8] = v.shiftTimer > 0 ? 0.28 : 1.0;
    d[9] = Math.max(0, Math.min(1, v.cabinMix ?? 0));
    d[10] = v.windMps ?? 0;
    d[11] = roll.roarGain;
    d[12] = roll.roarHz;
    d[13] = roll.gritGain;
    d[14] = roll.gritHz;
    d[15] = roll.ribHz;
    d[16] = roll.ribGain;
    d[17] = roll.wetSprayGain;
    d[18] = roll.wetSprayHz;
    d[19] = roll.screechHz;
    d[20] = roll.screechGain;
    d[21] = roll.screechWobbleHz;
    d[22] = v.engineMix ?? 0.42;
    d[23] = v.sfxMix ?? 0.72;
    d[24] = this.active ? 1 : 0;
    this.workletNode.port.postMessage({ type: 'frame', data: d });
  }

  /**
   * Physically modeled exhaust backfire detonation (for BOTH the player car AND nearby AI/remote rivals!).
   * Player pops inject straight through the live off-thread exhaust pipe comb resonator + crisp pressure crack;
   * rival pops include speed-of-sound delay, inverse-distance attenuation, air absorption lowpass, and stereo pan!
   */
  triggerExhaustBackfire(opts: SpatialExhaustPopOptions = {}): void {
    const ctx = this.ctx;
    const out = this.sfxDest;
    if (!ctx || !out || !this.active) return;
    const now = ctx.currentTime;
    const dist = Math.max(0, opts.distanceM ?? 0);
    if (dist > 72) return;

    const isPlayer = dist <= 2.0;
    if (isPlayer) {
      if (now - this.lastPlayerPopAt < 0.085) return;
      this.lastPlayerPopAt = now;
    } else {
      if (now - this.lastRivalPopAt < 0.07) return;
      this.lastRivalPopAt = now;
    }

    const exhSpec = EXHAUST_SETUPS[this.exhaust];
    const pipeLen = opts.pipeLengthM ?? exhSpec.pipeLengthM;
    const intensity = Math.max(0.12, Math.min(1.3, opts.intensity ?? (0.55 + exhSpec.backfireRichness * 0.45)));
    // Shorter race pipes pitch sharper/higher; long V8 pipes boom lower!
    const pitch = Math.max(0.68, Math.min(1.45, 2.35 / Math.max(1.2, pipeLen)));
    const extra = opts.doublePop ? (Math.random() < 0.55 ? 2 : 1) : 0;

    // 1. Inject directly into off-thread exhaust pipe resonator for the player's own vehicle
    if (isPlayer && this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'pop', intensity, pitch, extra });
    }

    // 2. High-energy acoustic shockwave crack + pipe-tail bark (gives crisp directional punch for player AND AI rivals!)
    const att = isPlayer ? 1.0 : Math.pow(Math.max(0, 1 - dist / 72), 1.65);
    if (att < 0.025) return;
    // Authentic speed-of-sound propagation delay for distant rivals (~29 ms per 10 m)
    const delaySec = isPlayer ? 0 : Math.min(0.22, dist / 343);
    const airCutHz = isPlayer ? 4200 : Math.max(680, 4000 * Math.exp(-dist * 0.028));
    const pan = Math.max(-1, Math.min(1, opts.pan ?? 0));

    const bursts = isPlayer ? 1 : (1 + extra);
    for (let b = 0; b < bursts; b++) {
      const t0 = now + delaySec + b * (0.042 + Math.random() * 0.035);
      const bScale = (b === 0 ? 1.0 : 0.62 / b) * intensity * att;

      let dest: AudioNode = out;
      if (Math.abs(pan) > 0.04 && typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, t0);
        panner.connect(out);
        dest = panner;
      }

      // Low pressure punch (exhaust tailpipe cannon thump)
      const boom = ctx.createOscillator();
      boom.type = 'triangle';
      const boomF = (145 + Math.random() * 35) * pitch;
      boom.frequency.setValueAtTime(boomF, t0);
      boom.frequency.exponentialRampToValueAtTime(Math.max(36, boomF * 0.28), t0 + 0.075);
      const boomG = ctx.createGain();
      boomG.gain.setValueAtTime(0.0001, t0);
      boomG.gain.linearRampToValueAtTime(Math.min(0.55, 0.34 * bScale), t0 + 0.0025);
      boomG.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.095);
      boom.connect(boomG).connect(dest);
      boom.start(t0);
      boom.stop(t0 + 0.11);

      // Supersonic fuel-detonation crackle (band-shaped hot exhaust blast)
      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(Math.min(airCutHz, (820 + Math.random() * 480) * pitch), t0);
        bp.Q.value = 1.25;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(airCutHz, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(Math.min(0.65, 0.44 * bScale), t0 + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.068 + Math.random() * 0.032);
        src.connect(bp).connect(lp).connect(g).connect(dest);
        src.start(t0, Math.random() * 0.6, 0.12);
      }
    }
  }

  /**
   * Automatic physically modeled door sound (car doors, garage bay doors, wood doors, metal gates).
   * Synthesizes real latch click, air-seal compression cavity thump, and panel modal ring!
   */
  triggerDoor(
    kind: DoorAcousticKind,
    action: DoorAcousticAction = 'shut',
    force01 = 0.72,
    distanceM = 0,
    pan = 0,
  ): void {
    const ctx = this.ctx;
    const out = this.sfxDest;
    if (!ctx || !out || !this.active || distanceM > 45) return;
    const now = ctx.currentTime;
    if (now - this.lastDoorAt < 0.08) return;
    this.lastDoorAt = now;

    const plan = computeDoorAcoustics(kind, action, force01);
    const att = distanceM <= 1.5 ? 1 : Math.pow(Math.max(0, 1 - distanceM / 45), 1.5);
    const tBase = now + Math.min(0.13, distanceM / 343);

    let dest: AudioNode = out;
    if (Math.abs(pan) > 0.04 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), tBase);
      p.connect(out);
      dest = p;
    }

    // 1. Metallic/wooden mechanical latch click
    const tClick = tBase + plan.latchClickDelaySec;
    const clickOsc = ctx.createOscillator();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(plan.latchClickHz, tClick);
    clickOsc.frequency.exponentialRampToValueAtTime(plan.latchClickHz * 0.48, tClick + 0.022);
    const clickG = ctx.createGain();
    clickG.gain.setValueAtTime(0.0001, tClick);
    clickG.gain.linearRampToValueAtTime(plan.latchClickGain * att, tClick + 0.0015);
    clickG.gain.exponentialRampToValueAtTime(0.0005, tClick + 0.028);
    clickOsc.connect(clickG).connect(dest);
    clickOsc.start(tClick);
    clickOsc.stop(tClick + 0.032);

    // 2. Sealed cabin/frame cavity air-compression thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(plan.thumpHz, tBase);
    thump.frequency.exponentialRampToValueAtTime(plan.thumpEndHz, tBase + plan.thumpDecaySec);
    const thumpG = ctx.createGain();
    thumpG.gain.setValueAtTime(0.0001, tBase);
    thumpG.gain.linearRampToValueAtTime(plan.thumpGain * att, tBase + 0.004);
    thumpG.gain.exponentialRampToValueAtTime(0.0005, tBase + plan.thumpDecaySec + 0.02);
    thump.connect(thumpG).connect(dest);
    thump.start(tBase);
    thump.stop(tBase + plan.thumpDecaySec + 0.03);

    // 3. Door panel modal resonances
    for (const m of plan.modes) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(m.freqHz, tBase);
      o.frequency.exponentialRampToValueAtTime(m.freqHz * 0.94, tBase + m.decaySec);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tBase);
      g.gain.linearRampToValueAtTime(m.gain * att * 0.35, tBase + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0005, tBase + m.decaySec);
      o.connect(g).connect(dest);
      o.start(tBase);
      o.stop(tBase + m.decaySec + 0.015);
    }

    // 4. Seal/track mechanical air/roller burst
    if (this.noiseBuf && plan.tailNoiseGain > 0.01) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(plan.tailNoiseHz, tBase);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, tBase);
      ng.gain.linearRampToValueAtTime(plan.tailNoiseGain * att, tBase + 0.008);
      ng.gain.exponentialRampToValueAtTime(0.0005, tBase + plan.tailNoiseDurSec);
      n.connect(bp).connect(ng).connect(dest);
      n.start(tBase, Math.random() * 0.5, plan.tailNoiseDurSec + 0.02);
    }
  }

  /**
   * Physically modeled material-pair collision/impact synthesis (car-to-car, concrete wall, steel barrier, glass, gravel).
   */
  triggerImpact(
    matA: AcousticMaterialId,
    matB: AcousticMaterialId,
    velocityMps: number,
    massKg = 1400,
    distanceM = 0,
    pan = 0,
  ): void {
    const ctx = this.ctx;
    const out = this.sfxDest;
    if (!ctx || !out || !this.active || distanceM > 80) return;
    const now = ctx.currentTime;
    if (now - this.lastImpactAt < 0.085) return;
    this.lastImpactAt = now;

    const plan = computeModalImpact(matA, matB, velocityMps, massKg);
    if (plan.intensity < 0.06) return;
    const att = distanceM <= 2 ? 1 : Math.pow(Math.max(0, 1 - distanceM / 80), 1.5);
    const t0 = now + Math.min(0.2, distanceM / 343);

    let dest: AudioNode = out;
    if (Math.abs(pan) > 0.04 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t0);
      p.connect(out);
      dest = p;
    }

    // 1. Structural cavity impact thump
    const cav = ctx.createOscillator();
    cav.type = 'triangle';
    cav.frequency.setValueAtTime(plan.cavityHz, t0);
    cav.frequency.exponentialRampToValueAtTime(plan.cavityEndHz, t0 + plan.cavityDecaySec);
    const cavG = ctx.createGain();
    cavG.gain.setValueAtTime(0.0001, t0);
    cavG.gain.linearRampToValueAtTime(plan.cavityGain * att, t0 + 0.003);
    cavG.gain.exponentialRampToValueAtTime(0.0005, t0 + plan.cavityDecaySec + 0.03);
    cav.connect(cavG).connect(dest);
    cav.start(t0);
    cav.stop(t0 + plan.cavityDecaySec + 0.04);

    // 2. Material fracture/crumple broadband transient
    if (this.noiseBuf && plan.crunchGain > 0.01) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(plan.crunchCutoffHz, t0);
      filt.frequency.exponentialRampToValueAtTime(plan.crunchEndHz, t0 + plan.crunchDecaySec);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(plan.crunchGain * att, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + plan.crunchDecaySec + 0.03);
      src.connect(filt).connect(g).connect(dest);
      src.start(t0, Math.random() * 0.5, plan.crunchDecaySec + 0.05);
    }

    // 3. Blended resonant modal bank of both colliding bodies
    for (let i = 0; i < plan.modes.length; i++) {
      const m = plan.modes[i];
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      const jitter = 0.96 + Math.random() * 0.08;
      o.frequency.setValueAtTime(m.freqHz * jitter, t0);
      o.frequency.exponentialRampToValueAtTime(m.freqHz * jitter * 0.90, t0 + m.decaySec);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(m.gain * att * 0.24, t0 + 0.002 + i * 0.003);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + m.decaySec);
      o.connect(g).connect(dest);
      o.start(t0);
      o.stop(t0 + m.decaySec + 0.02);
    }
  }

  /** Crisp metallic wheel-arch gravel/stone ping when driving over loose dirt or gravel. */
  triggerLooseStonePing(intensity = 0.4, pan = 0): void {
    const ctx = this.ctx;
    const out = this.sfxDest;
    if (!ctx || !out || !this.active) return;
    const t0 = ctx.currentTime;
    const k = Math.max(0.05, Math.min(0.8, intensity));
    const hz = 1650 + Math.random() * 2900;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz, t0);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.65, t0 + 0.022);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.045 * k, t0 + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0004, t0 + 0.026);
    if (Math.abs(pan) > 0.05 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t0);
      osc.connect(g).connect(p).connect(out);
    } else {
      osc.connect(g).connect(out);
    }
    osc.start(t0);
    osc.stop(t0 + 0.03);
  }

  dispose(): void {
    this.active = false;
    try {
      this.workletNode?.disconnect();
    } catch {
      /* already disconnected */
    }
    this.workletNode = null;
    this.workletReady = false;
    this.ctx = null;
    this.engineDest = null;
    this.sfxDest = null;
  }
}
