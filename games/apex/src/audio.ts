import type { PersonaSheet } from '../../../services/onair/types';
import { speedFeel } from './speedFeel';
import { HOSTS } from '../../../services/onair/hosts';
import type { CarSpec } from './manufacturers';
import type { CarState } from './physics';
import { ChoraRadioManager, type RadioPreset } from './choraRadio';
import { InCarEngineSynth } from './inCarEngineAudio';
import { TunnelEcho } from './tunnelEcho';
import {
  PlaykitPhysicalAudioEngine,
  type SpatialExhaustPopOptions,
} from '../../../playkit/audio/physicalAudioEngine';
import type { AspirationKind, EngineTopologyId, ExhaustSetupId } from '../../../playkit/audio/engineAcoustics';
import type {
  AcousticMaterialId,
  DoorAcousticAction,
  DoorAcousticKind,
  SurfaceAcousticId,
} from '../../../playkit/audio/modalMaterials';

export interface PhysicalDriveAudioContext {
  wetness?: number;
  cabinMix?: number;
  windMps?: number;
  surfaceOverride?: SurfaceAcousticId;
}

export function inferPhysicalEngineProfile(spec: CarSpec): {
  topology: EngineTopologyId;
  exhaust: ExhaustSetupId;
  aspiration: AspirationKind;
} {
  const bank = (spec.engine.soundBank ?? '').toLowerCase();
  const layout = (spec.engine.layout ?? '').toLowerCase();
  const name = (spec.engine.name ?? '').toLowerCase();
  const upg = spec.engine.soundUpgradeLevel ?? 0;

  if (spec.engine.aspiration === 'Electric' || spec.vehicleClass === 'ev') {
    return { topology: 'electric', exhaust: 'ev-silent', aspiration: 'electric' };
  }

  let topology: EngineTopologyId = 'v8-crossplane';
  if (bank.includes('w16') || layout.includes('w16')) topology = 'w16';
  else if (bank.includes('v12') || layout.includes('v12')) topology = 'v12';
  else if (bank.includes('v10') || layout.includes('v10')) topology = 'v10';
  else if (bank.includes('rotary') || layout.includes('rotary')) topology = 'rotary-twin';
  else if (bank.includes('hypercar_tt_v8') || layout.includes('flat-plane') || name.includes('flat-plane')) topology = 'v8-flatplane';
  else if (bank.includes('i5')) topology = 'inline-5';
  else if (bank.includes('i6')) topology = 'inline-6';
  else if (bank.includes('v6')) topology = 'v6-twin-turbo';
  else if (bank.includes('20t') || bank.includes('crossover')) topology = 'inline-4';
  else if (bank.includes('v8') || layout.includes('v8')) topology = 'v8-crossplane';
  else if (layout.includes('i5') || layout.includes('inline-5')) topology = 'inline-5';
  else if (layout.includes('flat-6') || layout.includes('boxer') || name.includes('boxer')) topology = 'flat-6';
  else if (layout.includes('i6') || layout.includes('inline-6')) topology = 'inline-6';
  else if (layout.includes('v6')) topology = 'v6-twin-turbo';
  else if (layout.includes('i4') || layout.includes('inline-4')) topology = 'inline-4';
  else if (spec.vehicleClass === 'rally') topology = 'inline-5';
  else if (spec.vehicleClass === 'track') topology = 'v8-flatplane';

  const aspiration: AspirationKind =
    spec.engine.aspiration === 'Supercharged' ? 'supercharger'
      : spec.engine.aspiration === 'Twin-Turbo' || bank.includes('turbo') || bank.includes('20t') || bank.includes('tt') ? 'turbo'
      : 'na';

  let exhaust: ExhaustSetupId = 'sport-dual';
  if (upg >= 3 || spec.vehicleClass === 'track') exhaust = topology === 'v10' || topology === 'v12' || topology === 'v8-flatplane' ? 'titanium-straight' : 'side-exit-race';
  else if (upg >= 2 || spec.vehicleClass === 'rally' || bank.includes('supercar') || bank.includes('hypercar')) exhaust = 'titanium-straight';
  else if (upg >= 1 || spec.vehicleClass === 'gt' || spec.vehicleClass === 'muscle') exhaust = 'valved-active';
  else if (bank.includes('stock') || bank.includes('lux') || bank.includes('crossover') || bank.includes('pickup')) exhaust = 'stock-muffled';

  return { topology, exhaust, aspiration };
}

export type StationInfo = RadioPreset;
export type SirenMode = 'wail' | 'yelp' | 'phaser';

export interface NearbyVehicleAudioSample {
  distanceM: number;
  approachMps: number;
  rpm: number;
  pitchBaseHz: number;
  isEv?: boolean;
  isPoliceSiren?: boolean;
  pan?: number;
  throttle?: number;
  topology?: EngineTopologyId;
  aspiration?: AspirationKind;
  relSpeedMps?: number;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private inCarEngine: InCarEngineSynth | null = null;
  private physicalAudio = new PlaykitPhysicalAudioEngine();
  private echo: TunnelEcho | null = null;
  private engOsc1: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engSub: OscillatorNode | null = null;
  private forcedOsc: OscillatorNode | null = null;
  private forcedGain: GainNode | null = null;
  private engGain: GainNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private brakeGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private roarGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;
  // Player & AI Police Siren + Air Horn synthesizer
  private sirenOscA: OscillatorNode | null = null;
  private sirenOscB: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private aiSirenOsc: OscillatorNode | null = null;
  private aiSirenGain: GainNode | null = null;
  private sirenOn = false;
  private sirenMode: SirenMode = 'wail';
  private sirenPhase = 0;
  private aiSirenPhase = 0;
  // Nearby AI rival / traffic Doppler engine bed (closest vehicle within 75 m)
  private rivalOscA: OscillatorNode | null = null;
  private rivalOscB: OscillatorNode | null = null;
  private rivalFilter: BiquadFilterNode | null = null;
  private rivalGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastThumpAt = 0;
  private lastBackfireAt = 0;
  private lastCrashAt = 0;
  private lastScrapeAt = 0;
  private lastUpdateAt = 0;
  private sampleBuffers = new Map<string, AudioBuffer>();
  private rubberVoices: OscillatorNode[] = [];
  private rubberLevel?: GainNode;
  /** stick-slip warble on the squeal's pitch (Hz of wobble), the low tread-scrub roar under it, and the sustained metal-on-metal grind of a wall scrape */
  private squealWobble?: GainNode;
  private scrubRoar?: GainNode;
  private grindGain?: GainNode;
  private grindRes: BiquadFilterNode[] = [];
  private squealBand?: BiquadFilterNode;
  private gravelSampleGain: GainNode | null = null;
  private brakeSampleGain: GainNode | null = null;

  private muted = false;
  private musicOn = true;
  private level = 1.0;
  private engineLevel = 0.75;
  private sfxLevel = 0.85;
  private paused = false;
  private started = false;
  private stationIdx = 0;
  private nextStepTime = 0;
  private stepCount = 0;
  private radio = new ChoraRadioManager();

  constructor() {
    this.refreshStations();
  }

  private refreshStations() {
    this.radio.rebuildPresets();
  }

  get currentStation(): StationInfo {
    return this.radio.current;
  }

  get allStations(): readonly StationInfo[] {
    return this.radio.presets;
  }

  selectStationById(id: string): StationInfo {
    const p = this.radio.selectById(id);
    this.stationIdx = Math.max(0, this.radio.presets.indexOf(p));
    return p;
  }

  /** the game's one AudioContext (null until ensureStarted), for the other in-game sounds (rain, thunder) so they do not start a second audio thread */
  get context(): AudioContext | null { return this.ctx; }
  /** the SFX bus (world sounds: rain, thunder, impacts), under the SFX slider and the master pause/mute */
  get sfxOut(): AudioNode | null { return this.sfxBus; }
  /** fetch and decode the car's engine recordings now (the grid, the pre-race intro), not on the first frame the engine plays */
  preloadEngine(spec: CarSpec): Promise<void> {
    this.ensureStarted();
    const bankId = this.engineBankFor(spec);
    return this.inCarEngine && bankId ? this.inCarEngine.preloadBank(bankId) : Promise.resolve();
  }
  private engineBankFor(spec: CarSpec): string | undefined {
    if (spec.engine.aspiration === 'Electric') return undefined;
    return spec.engine.soundBank
      ?? (spec.vehicleClass === 'truck' ? 'pickup_v8'
        : spec.engine.aspiration === 'Supercharged' ? 'sc_v8_blower'
        : spec.vehicleClass === 'muscle' ? 'muscle_v8'
        : spec.vehicleClass === 'rally' ? 'turbo_i5'
        : spec.vehicleClass === 'track' ? 'hypercar_tt_v8'
        : 'sports_car_gt');
  }

  get isMuted(): boolean {
    return this.muted;
  }

  ensureStarted() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    this.started = true;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    // 'playback' (~80-120 ms hardware-safe audio buffer) rather than 'interactive'/'balanced': prevents Web Audio engine/SFX
    // underrun crackles when VRAM paging, shader compiles, or background apps (e.g. Resolve) transiently load the CPU/GPU!
    let ctx: AudioContext;
    try { ctx = new AudioCtx({ latencyHint: 'playback' }); } catch { ctx = new AudioCtx(); }
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = (this.muted || this.paused) ? 0 : this.level;
    master.connect(ctx.destination);
    this.master = master;

    // Dedicated independent Engine bus (0.00 = completely silent .. 1.50) & SFX/Tyres/World bus (0.00 .. 1.50)
    const engineBus = ctx.createGain();
    engineBus.gain.value = this.engineLevel;
    engineBus.connect(master);
    this.engineBus = engineBus;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.sfxLevel;
    sfxBus.connect(master);
    this.sfxBus = sfxBus;
    this.echo = new TunnelEcho(ctx, [engineBus, sfxBus], master);

    // Engine multi-harmonic exhaust + sub-octave rumble + waveshaper saturation
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 340;
    engFilter.Q.value = 2.6;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 255 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.14;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 110;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = 27.5;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;

    osc1.connect(shaper);
    osc2.connect(shaper);
    oscSub.connect(subGain);
    subGain.connect(shaper);
    shaper.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(engineBus);
    osc1.start();
    osc2.start();
    oscSub.start();

    this.engOsc1 = osc1;
    this.engOsc2 = osc2;
    this.engSub = oscSub;
    this.engFilter = engFilter;
    this.engGain = engGain;

    // Forced-induction (Supercharger / Twin-Turbo / EV inverter whine)
    const forcedOsc = ctx.createOscillator();
    forcedOsc.type = 'sine';
    forcedOsc.frequency.value = 900;
    const forcedGain = ctx.createGain();
    forcedGain.gain.value = 0;
    forcedOsc.connect(forcedGain);
    forcedGain.connect(engineBus);
    forcedOsc.start();
    this.forcedOsc = forcedOsc;
    this.forcedGain = forcedGain;

    // Shared white noise buffer for tire squeal, gravel scrub, brake hiss, engine air-bite & backfire pops
    const bufLen = ctx.sampleRate * 1.5;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noiseBuf;

    // Authentic RPM-locked in-car multi-cylinder engine synthesizer (routes through engineBus so slider dials smoothly to 0%)
    this.inCarEngine = new InCarEngineSynth(ctx, engineBus, noiseBuf);
    // Playkit off-thread AudioWorklet physical acoustic engine (firing-order exhaust resonance, surface rolling, stick-slip screech, wind, modal impacts & doors!)
    this.physicalAudio.init(ctx, engineBus, sfxBus, noiseBuf);
    this.physicalAudio.setActive(!this.muted && !this.paused);

    // Asphalt tire screech
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const screechFilter = this.squealBand = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1450;
    screechFilter.Q.value = 5.5;

    const screechGain = ctx.createGain();
    screechGain.gain.value = 0;

    noiseSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(sfxBus);
    noiseSrc.start();
    this.screechGain = screechGain;
    // Two slightly detuned resonances carry the squeal above the motor.
    const rubber = this.rubberLevel = ctx.createGain();
    rubber.gain.value = 0;
    rubber.connect(sfxBus);
    // A real squeal is a tone, not hiss: the tread sticks and slips hundreds of times a second, so the pitch wobbles and chatters.
    // Three partials through a resonant band, their pitch shaken by slow random noise (the stick-slip), give the recognisable screech.
    const rubberBand = ctx.createBiquadFilter();
    rubberBand.type = 'bandpass'; rubberBand.frequency.value = 1100; rubberBand.Q.value = 1.6;
    rubberBand.connect(rubber);
    const wobbleSrc = ctx.createBufferSource();
    wobbleSrc.buffer = noiseBuf; wobbleSrc.loop = true; wobbleSrc.playbackRate.value = 0.37;
    const wobbleLp = ctx.createBiquadFilter();
    wobbleLp.type = 'lowpass'; wobbleLp.frequency.value = 22;
    const wobble = this.squealWobble = ctx.createGain();
    wobble.gain.value = 0;
    wobbleSrc.connect(wobbleLp); wobbleLp.connect(wobble); wobbleSrc.start();
    this.rubberVoices = [0,1,2].map(i=>{
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : i === 1 ? 'triangle' : 'sine';
      const g = ctx.createGain(); g.gain.value = [0.55, 0.42, 0.3][i];
      wobble.connect(osc.frequency);
      osc.connect(g); g.connect(rubberBand); osc.start(); return osc;
    });
    // the tread scrubbing sideways: a low, rough roar under the squeal that says the tyres are working hard
    const scrubSrc = ctx.createBufferSource();
    scrubSrc.buffer = noiseBuf; scrubSrc.loop = true; scrubSrc.playbackRate.value = 0.83;
    const roarBand = ctx.createBiquadFilter();
    roarBand.type = 'bandpass'; roarBand.frequency.value = 520; roarBand.Q.value = 0.9;
    const roar = this.scrubRoar = ctx.createGain();
    roar.gain.value = 0;
    scrubSrc.connect(roarBand); roarBand.connect(roar); roar.connect(sfxBus); scrubSrc.start();
    // metal on metal: a sustained grind held up while the car scrapes a barrier (each scrape contact refreshes it), with ringing
    // resonances of the panel and the rail that drift a little on every contact
    const grindSrc = ctx.createBufferSource();
    grindSrc.buffer = noiseBuf; grindSrc.loop = true; grindSrc.playbackRate.value = 1.21;
    const grindHp = ctx.createBiquadFilter();
    grindHp.type = 'highpass'; grindHp.frequency.value = 700;
    const grind = this.grindGain = ctx.createGain();
    grind.gain.value = 0;
    grindSrc.connect(grindHp);
    const grindBody = ctx.createGain(); grindBody.gain.value = 0.35;
    grindHp.connect(grindBody); grindBody.connect(grind);
    this.grindRes = [1650, 3240, 5180].map((hz, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 14 + i * 6;
      const g = ctx.createGain(); g.gain.value = [2.6, 2.1, 1.5][i];
      grindHp.connect(f); f.connect(g); g.connect(grind);
      return f;
    });
    grind.connect(sfxBus); grindSrc.start();

    // Off-road gravel / sand scrub
    const gravelSrc = ctx.createBufferSource();
    gravelSrc.buffer = noiseBuf;
    gravelSrc.loop = true;
    const gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'lowpass';
    gravelFilter.frequency.value = 420;
    const gravelGain = ctx.createGain();
    gravelGain.gain.value = 0;
    gravelSrc.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(sfxBus);
    gravelSrc.start();
    this.gravelGain = gravelGain;

    // Brake rotor thermal pad hiss
    const brakeSrc = ctx.createBufferSource();
    brakeSrc.buffer = noiseBuf;
    brakeSrc.loop = true;
    const brakeFilter = ctx.createBiquadFilter();
    brakeFilter.type = 'bandpass';
    brakeFilter.frequency.value = 3100;
    brakeFilter.Q.value = 3.2;
    const brakeGain = ctx.createGain();
    brakeGain.gain.value = 0;
    brakeSrc.connect(brakeFilter);
    brakeFilter.connect(brakeGain);
    brakeGain.connect(sfxBus);
    brakeSrc.start();
    this.brakeGain = brakeGain;

    // Wind and road roar: it grows with the square of speed (speedFeel.ts) and brightens as it does, so a highway sounds fast and 150 mph
    // sounds violent
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windSrc.playbackRate.value = 0.83;                                                   // not in step with the other noise layers
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 400;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(sfxBus);
    windSrc.start();
    this.windGain = windGain; this.windFilter = windFilter;
    // tyre and road roar: a low rumble that comes up with speed before the wind does (speedFeel roar), the hum under a car at 50-80 mph
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = noiseBuf;
    roarSrc.loop = true;
    roarSrc.playbackRate.value = 0.61;
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 160;
    roarFilter.Q.value = 1.1;
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0;
    roarSrc.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(sfxBus);
    roarSrc.start();
    this.roarGain = roarGain; this.roarFilter = roarFilter;

    // Music bus
    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.38;
    musicGain.connect(master);
    this.musicGain = musicGain;

    // Authentic Police Grille-Speaker Emergency Siren Bus (WAIL / YELP / PHASER, cleanly toggleable ON/OFF)
    const sirenShaper = ctx.createWaveShaper();
    const sCurve = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const x = (i * 2) / 127 - 1;
      sCurve[i] = Math.tanh(x * 1.9);
    }
    sirenShaper.curve = sCurve;
    const sirenBand = ctx.createBiquadFilter();
    sirenBand.type = 'bandpass';
    sirenBand.frequency.value = 1180;
    sirenBand.Q.value = 1.15;
    const sirenGain = ctx.createGain();
    sirenGain.gain.value = 0;
    const sirenOscA = ctx.createOscillator();
    sirenOscA.type = 'sawtooth';
    sirenOscA.frequency.value = 720;
    const sirenOscB = ctx.createOscillator();
    sirenOscB.type = 'triangle';
    sirenOscB.frequency.value = 1440;
    const sirenMixB = ctx.createGain();
    sirenMixB.gain.value = 0.38;
    sirenOscA.connect(sirenShaper);
    sirenOscB.connect(sirenMixB).connect(sirenShaper);
    sirenShaper.connect(sirenBand).connect(sirenGain).connect(sfxBus);
    sirenOscA.start();
    sirenOscB.start();
    this.sirenOscA = sirenOscA;
    this.sirenOscB = sirenOscB;
    this.sirenGain = sirenGain;

    // Distant AI Police Cruiser Doppler Siren Bus (for pursuing AI cops in Robber/Cop mode)
    const aiSirenBand = ctx.createBiquadFilter();
    aiSirenBand.type = 'bandpass';
    aiSirenBand.frequency.value = 1050;
    aiSirenBand.Q.value = 1.4;
    const aiSirenGain = ctx.createGain();
    aiSirenGain.gain.value = 0;
    const aiSirenOsc = ctx.createOscillator();
    aiSirenOsc.type = 'sawtooth';
    aiSirenOsc.frequency.value = 760;
    aiSirenOsc.connect(aiSirenBand).connect(aiSirenGain).connect(sfxBus);
    aiSirenOsc.start();
    this.aiSirenOsc = aiSirenOsc;
    this.aiSirenGain = aiSirenGain;

    // Nearby AI Racer / Pursuit / Heavy Traffic Doppler Engine Bed
    const rivalOscA = ctx.createOscillator();
    rivalOscA.type = 'sawtooth';
    rivalOscA.frequency.value = 90;
    const rivalOscB = ctx.createOscillator();
    rivalOscB.type = 'triangle';
    rivalOscB.frequency.value = 180;
    const rivalFilter = ctx.createBiquadFilter();
    rivalFilter.type = 'lowpass';
    rivalFilter.frequency.value = 620;
    rivalFilter.Q.value = 1.8;
    const rivalGain = ctx.createGain();
    rivalGain.gain.value = 0;
    rivalOscA.connect(rivalFilter);
    rivalOscB.connect(rivalFilter);
    rivalFilter.connect(rivalGain).connect(engineBus);
    rivalOscA.start();
    rivalOscB.start();
    this.rivalOscA = rivalOscA;
    this.rivalOscB = rivalOscB;
    this.rivalFilter = rivalFilter;
    this.rivalGain = rivalGain;

    this.nextStepTime = ctx.currentTime + 0.05;
  }

  get isSirenOn(): boolean { return this.sirenOn; }
  get currentSirenMode(): SirenMode { return this.sirenMode; }

  setSirenEnabled(on: boolean): boolean {
    this.sirenOn = on;
    if (!on && this.sirenGain && this.ctx) {
      this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.045);
    }
    return this.sirenOn;
  }

  toggleSiren(): boolean {
    this.ensureStarted();
    return this.setSirenEnabled(!this.sirenOn);
  }

  cycleSirenMode(): SirenMode {
    const order: SirenMode[] = ['wail', 'yelp', 'phaser'];
    this.sirenMode = order[(order.indexOf(this.sirenMode) + 1) % order.length];
    return this.sirenMode;
  }

  /** Dual-tone low brass police cruiser air horn burst ("HONK!") */
  triggerAirHorn(durationSec = 0.42): void {
    this.ensureStarted();
    const out = this.sfxBus ?? this.master;
    if (!this.ctx || !out || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.025);
    g.gain.setValueAtTime(0.22, now + Math.max(0.08, durationSec - 0.06));
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    bp.connect(g).connect(out);
    for (const hz of [392, 493.88]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(hz, now);
      o.connect(bp);
      o.start(now);
      o.stop(now + durationSec + 0.03);
    }
  }

  /** Update nearby closest rival / pursuit cruiser engine & distant Doppler siren */
  updateNearbyVehicles(closest: NearbyVehicleAudioSample | null, closestAiCop: { distanceM: number; approachMps: number } | null, dt = 0.016): void {
    this.updateNearbyVehiclesList(closest ? [closest] : [], closestAiCop, dt);
  }

  /**
   * Update up to 4 nearest spatialized rival/traffic vehicles using authentic off-thread physical
   * V8/supercharger/V10/V12/I5/EV combustion synthesis (replaces the old single toy oscillator!).
   */
  updateNearbyVehiclesList(
    vehicles: readonly NearbyVehicleAudioSample[],
    closestAiCop: { distanceM: number; approachMps: number } | null,
    dt = 0.016,
  ): void {
    if (!this.ctx || !this.rivalGain || !this.rivalOscA || !this.rivalOscB || !this.rivalFilter) return;
    const now = this.ctx.currentTime;

    if (this.physicalAudio.isWorkletActive) {
      // Mute legacy raw sawtooth/triangle toy oscillator completely — off-thread physical AudioWorklet synthesizes up to 4 realistic engines!
      this.rivalGain.gain.setTargetAtTime(0, now, 0.04);
      this.physicalAudio.updateSpatialVehicles(
        vehicles.map((v) => ({
          topology: v.topology ?? (v.isEv ? 'electric' : 'v8-crossplane'),
          aspiration: v.aspiration ?? (v.isEv ? 'electric' : 'na'),
          rpm: v.rpm,
          throttle: v.throttle ?? 0.65,
          distanceM: v.distanceM,
          approachMps: v.approachMps,
          pan: v.pan ?? 0,
          relSpeedMps: v.relSpeedMps ?? v.approachMps,
        })),
      );
    } else {
      const closest = vehicles[0] ?? null;
      if (closest && closest.distanceM < 78) {
        const att = Math.max(0, 1 - closest.distanceM / 78);
        const doppler = Math.max(0.76, Math.min(1.28, 340 / Math.max(240, 340 - closest.approachMps)));
        const hz = Math.max(38, (closest.pitchBaseHz + (closest.rpm / 60) * (closest.isEv ? 4.2 : 1.15)) * doppler);
        this.rivalOscA.frequency.setTargetAtTime(hz, now, 0.035);
        this.rivalOscB.frequency.setTargetAtTime(hz * (closest.isEv ? 1.5 : 1.5), now, 0.035);
        this.rivalFilter.frequency.setTargetAtTime(closest.isEv ? 1800 : 180 + att * 460, now, 0.04);
        this.rivalGain.gain.setTargetAtTime(att * att * (closest.isEv ? 0.05 : 0.08), now, 0.05);
      } else {
        this.rivalGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    if (this.aiSirenOsc && this.aiSirenGain) {
      if (closestAiCop && closestAiCop.distanceM < 135) {
        this.aiSirenPhase = (this.aiSirenPhase + dt * 0.28) % 1;
        const sweep = 0.5 - 0.5 * Math.cos(this.aiSirenPhase * Math.PI * 2);
        const doppler = Math.max(0.78, Math.min(1.25, 340 / Math.max(240, 340 - closestAiCop.approachMps)));
        const att = Math.max(0, 1 - closestAiCop.distanceM / 135);
        this.aiSirenOsc.frequency.setTargetAtTime((650 + sweep * 820) * doppler, now, 0.03);
        this.aiSirenGain.gain.setTargetAtTime(att * att * 0.11, now, 0.06);
      } else {
        this.aiSirenGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }
  }

  /** hosts that bring their own music (the region game) turn the built-in groove off */
  setMusic(on: boolean) { this.musicOn = on; }
  /** Independent engine bus volume (0.00 = completely silent/near-zero .. 1.50) */
  setEngineLevel(v: number) {
    this.engineLevel = Math.max(0, Math.min(1.5, v));
    if (this.engineBus && this.ctx) {
      this.engineBus.gain.setTargetAtTime(this.engineLevel, this.ctx.currentTime, 0.035);
    }
  }
  /** Independent SFX / tyre / brake / collision / siren bus volume (0.00 .. 1.50) */
  setSfxLevel(v: number) {
    this.sfxLevel = Math.max(0, Math.min(1.5, v));
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxLevel, this.ctx.currentTime, 0.035);
    }
  }
  /** Legacy combined setter: scales both engine and SFX buses cleanly. */
  setLevel(v: number) {
    this.setEngineLevel(v);
    this.setSfxLevel(v);
  }
  /** silence or restore everything (menus, replays) without losing the mute setting */
  /** how deep in a tunnel the ear is, 0..1: the engine and the tyres ring off its walls (the music does not) */
  setTunnel(k: number): void { this.echo?.set(k); }
  /** how loud the tunnel's echo is right now, 0 in the open */
  tunnelWet(): number { return this.echo?.heard ?? 0; }

  setPaused(p: boolean) {
    this.paused = p;
    this.physicalAudio.setActive(!p && !this.muted);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(p || this.muted ? 0 : this.level, this.ctx.currentTime, 0.05);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.physicalAudio.setActive(!this.paused && !this.muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.level, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  /** Spatial physically modeled exhaust backfire pop (player car or nearby AI rival with speed-of-sound delay & stereo pan). */
  playSpatialBackfire(opts: SpatialExhaustPopOptions): void {
    if (!this.ctx || this.muted || this.paused) return;
    this.physicalAudio.triggerExhaustBackfire(opts);
  }

  /** Physically modeled door shut/open/latch acoustics (car doors, garage bay doors, building doors). */
  playDoor(kind: DoorAcousticKind, action: DoorAcousticAction = 'shut', force01 = 0.72, distanceM = 0, pan = 0): void {
    this.ensureStarted();
    if (!this.ctx || this.muted || this.paused) return;
    this.physicalAudio.triggerDoor(kind, action, force01, distanceM, pan);
  }

  /** Physically modeled material-pair impact acoustics (sheet-metal, concrete-wall, steel-barrier, glass, carbon-fiber). */
  playModalImpact(matA: AcousticMaterialId, matB: AcousticMaterialId, velocityMps: number, massKg = 1400, distanceM = 0, pan = 0): void {
    if (!this.ctx || this.muted || this.paused) return;
    this.physicalAudio.triggerImpact(matA, matB, velocityMps, massKg, distanceM, pan);
  }

  cycleStation(dir: 1 | -1): StationInfo {
    const p = this.radio.cycle(dir);
    this.stationIdx = Math.max(0, this.radio.presets.indexOf(p));
    this.radio.setPausedOrMuted(this.muted || this.paused || !this.musicOn);
    return p;
  }

  getHostCallout(event: 'start' | 'lap' | 'speed'): string {
    const p = this.currentStation.persona ?? HOSTS[0];
    const phrases = p.personality.catchphrases;
    if (event === 'start') {
      return `${p.stageName}: "${phrases[0] ?? 'Let’s roll out, Ironport!'}"`;
    }
    if (event === 'speed') {
      return `${p.stageName}: "150 MPH on the Great Lakes stretch — ${phrases[1] ?? 'keep it pinned!'}"`;
    }
    return `${p.stageName}: "Clean lap! ${phrases[2] ?? 'Stay locked in with Plajah FM.'}"`;
  }

  update(state: CarState, spec: CarSpec, throttle: number, env?: PhysicalDriveAudioContext) {
    if (!this.ctx || !this.engOsc1 || !this.engOsc2 || !this.engFilter || !this.engGain || !this.screechGain) return;

    const now = this.ctx.currentTime;
    const dt = this.lastUpdateAt > 0 ? Math.min(0.05, Math.max(0.001, now - this.lastUpdateAt)) : 0.016;
    this.lastUpdateAt = now;
    const rpmFrac = (state.rpm - spec.engine.idleRpm) / Math.max(1, spec.engine.redlineRpm - spec.engine.idleRpm);
    const isEv = spec.engine.aspiration === 'Electric';
    const baseHz = spec.engine.pitchBaseHz + rpmFrac * spec.engine.pitchBaseHz * 2.55;

    // Update Playkit off-thread physical acoustic engine (firing order, exhaust pipe comb, surface rolling, wet hydro-hiss, kerb ribs, cabin wind)
    const physProf = inferPhysicalEngineProfile(spec);
    this.physicalAudio.setEngineProfile(physProf.topology, physProf.exhaust, physProf.aspiration);
    const wetness = Math.max(0, Math.min(1, env?.wetness ?? 0));
    const maxSlipRaw = Math.max(state.wheelSlip[0], state.wheelSlip[1], state.wheelSlip[2], state.wheelSlip[3]);
    const latSlide = Math.min(1, Math.max(maxSlipRaw, Math.max(0, (Math.abs(state.lateralSpeed) - 1.5) / 4.8)));
    const physSurf: SurfaceAcousticId = env?.surfaceOverride
      ?? (state.surface === 'gravel' || state.surface === 'sand' ? 'gravel-dirt'
        : state.surface === 'grass' ? 'grass-mud'
        : wetness > 0.32 ? 'asphalt-wet'
        : 'asphalt-dry');
    this.physicalAudio.updateVehicleFrame(
      {
        rpm: state.rpm,
        idleRpm: spec.engine.idleRpm,
        redlineRpm: spec.engine.redlineRpm,
        throttle: Math.max(0, Math.min(1, throttle)),
        brake: state.isBraking ? 0.85 : 0,
        gear: state.gear,
        speedMps: Math.abs(state.speedMps),
        turboBoost: state.turboBoost,
        shiftTimer: state.shiftTimer,
        surface: physSurf,
        wetness01: wetness,
        slip01: latSlide,
        load01: 0.55 + Math.min(0.65, Math.abs(state.lateralSpeed) * 0.08 + throttle * 0.25),
        isAirborne: state.isAirborne,
        isBraking: state.isBraking,
        cabinMix: env?.cabinMix ?? 0,
        windMps: env?.windMps ?? 0,
        // Blend deeper physical combustion/exhaust comb + helical supercharger whine cleanly beneath engine clips for immersive V8/race authority!
        engineMix: isEv ? 0.28 : 0.48,
        sfxMix: 0.82,
      },
      dt,
    );
    const workletOn = this.physicalAudio.isWorkletActive;

    this.engOsc1.frequency.setTargetAtTime(baseHz, now, 0.025);
    this.engOsc2.frequency.setTargetAtTime(baseHz * 2.01, now, 0.025);
    this.engSub?.frequency.setTargetAtTime(baseHz * 0.5, now, 0.025);

    const bankId = this.engineBankFor(spec);

    // Primary in-car RPM-locked physical-modeling + real video-clip hybrid engine (all 81 cars + multi-harmonic EVs!)
    if (this.inCarEngine && isEv) {
      this.inCarEngine.updateEv(state, spec, throttle);
      this.engGain.gain.setTargetAtTime(0.0001, now, 0.03);
      this.forcedGain?.gain.setTargetAtTime(0, now, 0.03);
    } else if (this.inCarEngine && bankId && !isEv) {
      this.inCarEngine.update(state, spec, throttle, bankId, dt);
      // Mute legacy raw sawtooth fallback & legacy forcedOsc (handled inside InCarEngineSynth)
      this.engGain.gain.setTargetAtTime(0.0001, now, 0.03);
      this.forcedGain?.gain.setTargetAtTime(0, now, 0.03);
    } else {
      this.inCarEngine?.setMuted(true);
      this.engFilter.frequency.setTargetAtTime(220 + rpmFrac * 1850 + throttle * 480, now, 0.035);
      this.engGain.gain.setTargetAtTime(0.0001, now, 0.035);
      this.forcedGain?.gain.setTargetAtTime(0, now, 0.04);
    }

    // Active Player Police Siren Oscillator Sweep (WAIL / YELP / PHASER)
    if (this.sirenOscA && this.sirenOscB && this.sirenGain) {
      if (this.sirenOn && !this.paused && !this.muted) {
        const rate = this.sirenMode === 'wail' ? 0.24 : this.sirenMode === 'yelp' ? 2.85 : 8.2;
        this.sirenPhase = (this.sirenPhase + dt * rate) % 1;
        const sweep = this.sirenMode === 'phaser'
          ? (this.sirenPhase < 0.5 ? this.sirenPhase * 2 : (1 - this.sirenPhase) * 2)
          : (0.5 - 0.5 * Math.cos(this.sirenPhase * Math.PI * 2));
        const loHz = this.sirenMode === 'wail' ? 630 : this.sirenMode === 'yelp' ? 670 : 710;
        const hiHz = this.sirenMode === 'wail' ? 1480 : this.sirenMode === 'yelp' ? 1560 : 1620;
        const hz = loHz + (hiHz - loHz) * sweep;
        this.sirenOscA.frequency.setTargetAtTime(hz, now, 0.015);
        this.sirenOscB.frequency.setTargetAtTime(hz * 2.0, now, 0.015);
        this.sirenGain.gain.setTargetAtTime(0.145, now, 0.035);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.045);
      }
    }

    // Tire squeal (asphalt) & gravel/sand scrub (off-road)
    const maxSlip = Math.max(state.wheelSlip[0], state.wheelSlip[1], state.wheelSlip[2], state.wheelSlip[3]);
    // Combined tyre utilisation can peak below the old 25% gate on asphalt.
    const lateral = Math.abs(state.lateralSpeed);
    const slide = Math.min(1, Math.max(0,(maxSlip-0.085)/0.65,(lateral-1.7)/4.2));
    const rolling = Math.min(1, Math.max(0, (state.speedMps - 2) / 7));
    const burnout = throttle > 0.55 && state.gear > 0 && state.speedMps < 12 ? slide * throttle : 0;
    const scrub = Math.max(burnout, rolling * (state.isDrifting ? 0.95 : slide));
    const asphalt = state.surface === 'asphalt' && !state.isAirborne;
    const pitch = 710 + 380*scrub + Math.min(230,state.speedMps*5) + 17*Math.sin(now*49);
    // the squeal comes in early and loud (a curve, not a line), damped naturally when wet or when off-thread physical worklet carries surface/screech
    const wetDamp = 1 - wetness * 0.52;
    const squeal = asphalt ? Math.pow(scrub, 0.7) * wetDamp * (workletOn ? 0.55 : 1.0) : 0;
    const sqPitch = 0.86 * pitch * (1 - 0.18 * Math.min(1, state.isBraking ? 1 : 0)) * (1 - wetness * 0.12);
    this.rubberVoices.forEach((o,i)=>o.frequency.setTargetAtTime(sqPitch*[1, 2.01, 2.97][i],now,0.022));
    this.squealWobble?.gain.setTargetAtTime(22 + 70*squeal, now, 0.05);
    this.rubberLevel?.gain.setTargetAtTime(0.3*squeal, now, 0.03);
    this.scrubRoar?.gain.setTargetAtTime(asphalt ? 0.2*scrub*Math.min(1, state.speedMps/18)*(workletOn ? 0.45 : 1.0) : 0, now, 0.05);
    this.squealBand?.frequency.setTargetAtTime(850 + 480*slide + 8*Math.min(62,state.speedMps), now, 0.045);
    this.squealBand?.Q.setTargetAtTime(3.8 + 5*scrub, now, 0.055);
    this.screechGain.gain.setTargetAtTime(0.2*squeal, now, 0.035);

    const offroadFactor = state.surface !== 'asphalt' && !state.isAirborne ? Math.min(1, state.speedMps / 16) * (0.25 + maxSlip * 0.75) : 0;
    if (this.gravelGain) {
      this.gravelGain.gain.setTargetAtTime((this.gravelSampleGain ? offroadFactor * 0.025 : offroadFactor * 0.11) * (workletOn ? 0.35 : 1.0), now, 0.05);
    }
    this.gravelSampleGain?.gain.setTargetAtTime(offroadFactor * (workletOn ? 0.18 : 0.34), now, 0.05);

    // Wind and road roar (attenuated automatically when off-thread Playkit physical wind/surface worklet is active to prevent double-layering!)
    const legacyAirMul = workletOn ? 0.32 : 1.0;
    const cabinAtten = 1 - (env?.cabinMix ?? 0) * 0.45;
    if (this.windGain && this.windFilter) {
      const sf = speedFeel(state.speedMps);
      this.windGain.gain.setTargetAtTime((sf.wind * 0.11 + sf.danger * 0.075) * legacyAirMul * cabinAtten, now, 0.12);
      this.windFilter.frequency.setTargetAtTime((420 + 2400 * sf.wind + 1600 * sf.danger) * cabinAtten, now, 0.12);
    }
    if (this.roarGain && this.roarFilter) {
      const sf = speedFeel(state.speedMps);
      const onRoad = !state.isAirborne ? (state.surface === 'asphalt' ? 1 : 0.6) : 0;
      this.roarGain.gain.setTargetAtTime(sf.roar * 0.07 * onRoad * legacyAirMul, now, 0.1);
      this.roarFilter.frequency.setTargetAtTime(140 + 320 * sf.roar, now, 0.1);
    }

    // Brake rotor thermal pad hiss
    const maxHeat = Math.max(state.brakeTemp[0], state.brakeTemp[1], state.brakeTemp[2], state.brakeTemp[3]);
    const targetBrakeHiss = state.isBraking && state.speedMps > 5 && maxHeat > 0.28 ? (maxHeat - 0.25) * 0.07 : 0;
    if (this.brakeGain) {
      this.brakeGain.gain.setTargetAtTime(this.brakeSampleGain ? targetBrakeHiss * 0.2 : targetBrakeHiss, now, 0.04);
    }
    this.brakeSampleGain?.gain.setTargetAtTime(targetBrakeHiss * 3.0, now, 0.04);

    // One-shot physical events: exhaust backfire pop (routed through physical exhaust pipe resonator!) & suspension thump
    if (state.backfireEvent && !isEv && now - this.lastBackfireAt > 0.14) {
      this.lastBackfireAt = now;
      this.triggerBackfire(now, rpmFrac, throttle);
    }
    if (state.suspensionImpact > 0.18 && now - this.lastThumpAt > 0.12) {
      this.lastThumpAt = now;
      this.triggerSuspensionThump(now, state.suspensionImpact);
    }

    // Step-sequenced Chora groove
    if (this.musicGain && !this.muted && this.musicOn) {
      const st = this.currentStation;
      const stepDur = 60 / st.bpm / 4; // 16th note
      while (this.nextStepTime < now + 0.12) {
        this.scheduleMusicStep(this.nextStepTime, this.stepCount, st.kind);
        this.nextStepTime += stepDur;
        this.stepCount = (this.stepCount + 1) % 32;
      }
    }
  }

  private triggerBackfire(t: number, rpmFrac = 0.7, throttle = 0) {
    const out = this.sfxBus ?? this.master;
    if (!this.ctx || !out) return;
    // Always fire physically modeled exhaust detonation crack through the car's exhaust pipe resonator!
    const intensity = Math.min(1.15, 0.68 + Math.max(0, rpmFrac) * 0.42);
    this.physicalAudio.triggerExhaustBackfire({
      intensity,
      distanceM: 0,
      doublePop: throttle < 0.2 && rpmFrac > 0.48,
    });
    const realBuf = this.sampleBuffers.get('backfire');
    if (realBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = realBuf;
      const g = this.ctx.createGain();
      g.gain.value = 0.26;
      src.connect(g);
      g.connect(out);
      src.start(t);
    }
  }

  /**
   * Realistic multi-layer collision & crash audio for car-to-car impacts, concrete wall/barrier slams, and metallic barrier scrapes.
   * Rate-limited so continuous scraping creates crisp grinding bursts without saturating the master bus.
   */
  playCollision(kind: 'car' | 'wall' | 'scrape', intensity = 0.6): void {
    const out = this.sfxBus ?? this.master;
    if (!this.ctx || !out || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const power = Math.max(0.12, Math.min(1.0, intensity));
    const ring = (hz: number, delay: number, duration: number, gain: number) => {
      const ctx = this.ctx!, osc = ctx.createOscillator(), amp = ctx.createGain();
      const start = now + delay;
      osc.frequency.setValueAtTime(hz, start);
      osc.frequency.exponentialRampToValueAtTime(hz * 0.91, start + duration);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(gain*power, start + 0.002);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(amp); amp.connect(out); osc.start(start); osc.stop(start + duration);
    };
    if (kind === 'scrape' || kind === 'wall') {
      // hold the metal grind up while contacts keep coming (they arrive every frame or so along a barrier), then let it die away
      const g = this.grindGain;
      if (g) {
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(Math.min(0.5, 0.16 + 0.38 * power), now, 0.012);
        g.gain.setTargetAtTime(0, now + 0.16, 0.09);
        this.grindRes.forEach((f, i) => f.frequency.setTargetAtTime([1650, 3240, 5180][i] * (0.88 + Math.random() * 0.26), now, 0.03));
      }
    }
    if (kind === 'scrape') {
      if (now - this.lastScrapeAt < 0.12) return;
      this.lastScrapeAt = now;
      ring(1780 + power*440, 0, 0.115, 0.085);
      for (let i=0; i<3; i++) ring(3100+Math.random()*2500, i*0.031, 0.024, 0.044);
      if (!this.noiseBuffer) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1950 + power * 1100, now);
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18 * power, now + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(bp); bp.connect(g); g.connect(out);
      src.start(now, Math.random() * 0.4, 0.15);
      return;
    }

    if (now - this.lastCrashAt < 0.095) return;
    this.lastCrashAt = now;
    // Physically modeled modal material-pair crash synthesis (sheet-metal vs car/barrier/concrete, mass & velocity scaled!)
    const estVelMps = 4 + power * 24;
    this.physicalAudio.triggerImpact(
      'sheet-metal',
      kind === 'car' ? 'sheet-metal' : 'concrete-wall',
      estVelMps,
      1450,
    );
    ring(kind === 'car' ? 432 : 302, 0, 0.34, 0.08);
    ring(kind === 'car' ? 1171 : 782, 0.013, 0.21, 0.075);
    if (power > 0.45) ring(2860, 0.042, 0.085, 0.11);
    ring(1560,0.006,0.17,0.12);
    ring(2341,0.029,0.29,0.08);
    const ctx = this.ctx;

    // 1. Heavy low-end chassis impact thump
    const sub = ctx.createOscillator();
    sub.type = kind === 'wall' ? 'triangle' : 'sine';
    sub.frequency.setValueAtTime((kind === 'wall' ? 128 : 112) + power * 42, now);
    sub.frequency.exponentialRampToValueAtTime(kind === 'wall' ? 26 : 34, now + 0.18 + power * 0.08);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.42 * power, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.22 + power * 0.10);
    sub.connect(subG); subG.connect(out);
    sub.start(now); sub.stop(now + 0.34);

    // 2. Broadband crunch (concrete slam / sheet-metal crumple)
    if (this.noiseBuffer) {
      const n1 = ctx.createBufferSource();
      n1.buffer = this.noiseBuffer;
      const f1 = ctx.createBiquadFilter();
      f1.type = kind === 'wall' ? 'lowpass' : 'bandpass';
      f1.frequency.setValueAtTime(kind === 'wall' ? 680 + power * 520 : 1150 + power * 850, now);
      f1.frequency.exponentialRampToValueAtTime(kind === 'wall' ? 210 : 380, now + 0.24);
      if (f1.type === 'bandpass') f1.Q.value = 1.1;
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.46 * power, now);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.20 + power * 0.14);
      n1.connect(f1); f1.connect(g1); g1.connect(out);
      n1.start(now, Math.random() * 0.4, 0.38);
    }

    // 3. Metallic fender / guardrail ring partials
    const partials = kind === 'car' ? [340, 625, 1180] : [260, 510];
    for (let i = 0; i < partials.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'square';
      const f0 = partials[i] * (0.94 + Math.random() * 0.12);
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, now + 0.16);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = f0; bp.Q.value = 4.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime((kind === 'car' ? 0.12 : 0.08) * power / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14 + power * 0.08);
      osc.connect(bp); bp.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.26);
    }
  }

  private triggerSuspensionThump(t: number, intensity: number) {
    const out = this.sfxBus ?? this.master;
    if (!this.ctx || !out) return;
    const realBuf = this.sampleBuffers.get('curb_thud');
    if (realBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = realBuf;
      const g = this.ctx.createGain();
      g.gain.value = 0.36 * Math.min(1, intensity);
      src.connect(g);
      g.connect(out);
      src.start(t);
      return;
    }
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95 + intensity * 30, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16 * Math.min(1, intensity), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  private scheduleMusicStep(t: number, step: number, kind: StationInfo['kind']) {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;

    // 4-on-the-floor kick
    if (step % 4 === 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'chora-techno' ? 128 : 108, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.19);
    }

    // Off-beat hat
    if (step % 4 === 2) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6200, t);
      g.gain.setValueAtTime(0.035, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }

    // Bass / Arp pattern
    const bassNotes =
      kind === 'chora-techno'
        ? [55, 55, 65.41, 55, 73.42, 55, 82.41, 65.41]
        : kind === 'chora-synth'
        ? [65.41, 82.41, 98.0, 130.81, 58.27, 73.42, 87.31, 116.54]
        : [73.42, 98.0, 110.0, 146.83, 65.41, 87.31, 98.0, 130.81];

    if (step % 2 === 0) {
      const note = bassNotes[(step / 2) % bassNotes.length];
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = kind === 'chora-synth' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(note * (kind === 'chora-synth' ? 2 : 1), t);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(kind === 'chora-techno' ? 480 : 920, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(filt);
      filt.connect(g);
      g.connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.17);
    }
  }
}
