import type { PersonaSheet } from '../../../services/onair/types';
import { speedFeel } from './speedFeel';
import { HOSTS } from '../../../services/onair/hosts';
import type { CarSpec } from './manufacturers';
import type { CarState } from './physics';
import { ChoraRadioManager, type RadioPreset } from './choraRadio';
import { InCarEngineSynth } from './inCarEngineAudio';
import { TunnelEcho } from './tunnelEcho';

export type StationInfo = RadioPreset;
export type SirenMode = 'wail' | 'yelp' | 'phaser';

export interface NearbyVehicleAudioSample {
  distanceM: number;
  approachMps: number;
  rpm: number;
  pitchBaseHz: number;
  isEv?: boolean;
  isPoliceSiren?: boolean;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private inCarEngine: InCarEngineSynth | null = null;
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

    // 'balanced' (≈20-40 ms of output buffer) rather than the default 'interactive' (≈10 ms): with the bare minimum buffer, a busy CPU (shader compiles when
    // the weather turns, the city streaming in) made the audio thread miss its deadline and the engine and SFX dropped out, while the music, which plays
    // through its own <audio> element with a deep buffer, never did. The weather's rain and thunder share this context (one audio thread, not two).
    let ctx: AudioContext;
    try { ctx = new AudioCtx({ latencyHint: 'balanced' }); } catch { ctx = new AudioCtx(); }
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
    if (!this.ctx || !this.rivalGain || !this.rivalOscA || !this.rivalOscB || !this.rivalFilter) return;
    const now = this.ctx.currentTime;
    if (closest && closest.distanceM < 78) {
      const att = Math.max(0, 1 - closest.distanceM / 78);
      const doppler = Math.max(0.76, Math.min(1.28, 340 / Math.max(240, 340 - closest.approachMps)));
      const hz = Math.max(38, (closest.pitchBaseHz + (closest.rpm / 60) * (closest.isEv ? 4.2 : 1.35)) * doppler);
      this.rivalOscA.frequency.setTargetAtTime(hz, now, 0.035);
      this.rivalOscB.frequency.setTargetAtTime(hz * (closest.isEv ? 1.5 : 2.02), now, 0.035);
      this.rivalFilter.frequency.setTargetAtTime(closest.isEv ? 2200 : 320 + att * 1150, now, 0.04);
      this.rivalGain.gain.setTargetAtTime(att * att * (closest.isEv ? 0.07 : 0.13), now, 0.05);
    } else {
      this.rivalGain.gain.setTargetAtTime(0, now, 0.08);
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
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(p || this.muted ? 0 : this.level, this.ctx.currentTime, 0.05);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.level, this.ctx.currentTime, 0.04);
    }
    return this.muted;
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

  update(state: CarState, spec: CarSpec, throttle: number) {
    if (!this.ctx || !this.engOsc1 || !this.engOsc2 || !this.engFilter || !this.engGain || !this.screechGain) return;

    const now = this.ctx.currentTime;
    const dt = this.lastUpdateAt > 0 ? Math.min(0.05, Math.max(0.001, now - this.lastUpdateAt)) : 0.016;
    this.lastUpdateAt = now;
    const rpmFrac = (state.rpm - spec.engine.idleRpm) / Math.max(1, spec.engine.redlineRpm - spec.engine.idleRpm);
    const isEv = spec.engine.aspiration === 'Electric';
    const baseHz = spec.engine.pitchBaseHz + rpmFrac * spec.engine.pitchBaseHz * 2.55;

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
    // the squeal comes in early and loud (a curve, not a line): a tyre near its limit is heard well before it lets go
    const squeal = asphalt ? Math.pow(scrub, 0.7) : 0;
    const sqPitch = 0.86 * pitch * (1 - 0.18 * Math.min(1, state.isBraking ? 1 : 0));   // a locked-up brake squeal sits a little lower than a cornering one
    this.rubberVoices.forEach((o,i)=>o.frequency.setTargetAtTime(sqPitch*[1, 2.01, 2.97][i],now,0.022));
    this.squealWobble?.gain.setTargetAtTime(22 + 70*squeal, now, 0.05);
    this.rubberLevel?.gain.setTargetAtTime(0.3*squeal, now, 0.03);
    this.scrubRoar?.gain.setTargetAtTime(asphalt ? 0.2*scrub*Math.min(1, state.speedMps/18) : 0, now, 0.05);
    this.squealBand?.frequency.setTargetAtTime(850 + 480*slide + 8*Math.min(62,state.speedMps), now, 0.045);
    this.squealBand?.Q.setTargetAtTime(3.8 + 5*scrub, now, 0.055);
    this.screechGain.gain.setTargetAtTime(0.2*squeal, now, 0.035);

    const offroadFactor = state.surface !== 'asphalt' && !state.isAirborne ? Math.min(1, state.speedMps / 16) * (0.25 + maxSlip * 0.75) : 0;
    if (this.gravelGain) {
      this.gravelGain.gain.setTargetAtTime(this.gravelSampleGain ? offroadFactor * 0.025 : offroadFactor * 0.11, now, 0.05);
    }
    this.gravelSampleGain?.gain.setTargetAtTime(offroadFactor * 0.34, now, 0.05);

    // Wind and road roar
    if (this.windGain && this.windFilter) {
      const sf = speedFeel(state.speedMps);
      // 12-13: the wind was 0.02 at 70 mph (inaudible under the engine); now ~0.05 there and it opens up brighter past 100 mph
      this.windGain.gain.setTargetAtTime(sf.wind * 0.11 + sf.danger * 0.075, now, 0.12);
      this.windFilter.frequency.setTargetAtTime(420 + 2400 * sf.wind + 1600 * sf.danger, now, 0.12);
    }
    if (this.roarGain && this.roarFilter) {
      const sf = speedFeel(state.speedMps);
      const onRoad = !state.isAirborne ? (state.surface === 'asphalt' ? 1 : 0.6) : 0;
      this.roarGain.gain.setTargetAtTime(sf.roar * 0.07 * onRoad, now, 0.1);
      this.roarFilter.frequency.setTargetAtTime(140 + 320 * sf.roar, now, 0.1);
    }

    // Brake rotor thermal pad hiss
    const maxHeat = Math.max(state.brakeTemp[0], state.brakeTemp[1], state.brakeTemp[2], state.brakeTemp[3]);
    const targetBrakeHiss = state.isBraking && state.speedMps > 5 && maxHeat > 0.28 ? (maxHeat - 0.25) * 0.07 : 0;
    if (this.brakeGain) {
      this.brakeGain.gain.setTargetAtTime(this.brakeSampleGain ? targetBrakeHiss * 0.2 : targetBrakeHiss, now, 0.04);
    }
    this.brakeSampleGain?.gain.setTargetAtTime(targetBrakeHiss * 3.0, now, 0.04);

    // One-shot physical events: exhaust backfire pop & suspension thump
    if (state.backfireEvent && now - this.lastBackfireAt > 0.18) {
      this.lastBackfireAt = now;
      this.triggerBackfire(now);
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

  private triggerBackfire(t: number) {
    const out = this.sfxBus ?? this.master;
    if (!this.ctx || !out) return;
    const realBuf = this.sampleBuffers.get('backfire');
    if (realBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = realBuf;
      const g = this.ctx.createGain();
      g.gain.value = 0.42;
      src.connect(g);
      g.connect(out);
      src.start(t);
      return;
    }
    if (!this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(360, t);
    filt.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    src.connect(filt);
    filt.connect(g);
    g.connect(out);
    src.start(t);
    src.stop(t + 0.09);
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
    ring(kind === 'car' ? 432 : 302, 0, 0.34, 0.14);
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
