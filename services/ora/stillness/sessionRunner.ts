// The session runner — what turns a seed into twenty minutes of sound and light.
//
// Shared by both hosts. Stillness Deep wraps it with an entry screen and an ending; the
// generative channel wraps it with a burst controller and hands it a different seed. Neither
// owns it, and it owns no UI.
//
// Everything it plays comes from `emotionalEngine`. It never analyses its own output, so the
// visuals cannot drift away from the audio and an offline render is identical to a live one.
//
// It runs the suite as an ENSEMBLE rather than as one instrument that changes patch. Several
// layers sound at once and crossfade as the arc moves:
//
//   ISON    the drone. Never leaves, and re-voices only when the pitch collection mutates —
//           it is the thing everything else is heard against, so it must not compete.
//   CANTUS  the voice. Carries the harmony through Settling and Return.
//   PNEUMA  breath. Carries Depth, because it is the emptiest thing in the suite.
//   VELA    a struck body, and ONLY at the Turn. One gesture in twenty minutes.
//
// Each layer is its own Instrument through its own gain node. That is the honest way to
// crossfade: swapping a patch under a sounding voice cuts its tail, and a modal body's tail is
// most of what it is.

import { Instrument, SpatialLayout } from '../../melos/beats/engine/InstrumentHost';
import { StillnessDriverSampler } from '../../../components/plajahPixels/engine/stillnessDrivers';
import { createSession, drawEphemeralSeed, type ArrivalMood, type Session, type SessionState } from './emotionalEngine';
import { turnGesture, velaParamsFor, velaSessionSetup } from './velaMapping';
import { createPlayer, type Player, type PlayerEvent } from './velaPlayer';
import { composeMelody, type MelodyNote } from './composer';
import { composeProducer, type Intention, type ProducerScore } from './autonomousProducer';
import { meditationLead, meditationPluck } from './meditationSynths';
import { applyPatch } from '../../melos/instruments/onda/patch';
import { applyLyraPatch, lyraPatchFor } from '../../melos/instruments/lyra/patch';
import { composeEnsemble, ENSEMBLE, type EnsembleScore, type EnsembleSeat } from './myceliumConductor';
import { getTuning, tuningVersion } from './soundTuning';
import { F, P, E, flt, env } from '../../melos/instruments/onda/params';
import { velaDriftSetup } from '../../melos/instruments/vela/patch';
import { ensembleFor, findSuitePreset, type SuiteInstrument } from '../../melos/instruments/vela/suite';
import { M, X, V, MASTER_GAIN } from '../../melos/instruments/vela/params';
import { applyOrchestraPatch, newOrchestraPatch } from '../../melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../../melos/instruments/orchestra/presets';
import { HEADSET_GAIN, spatialPlacement } from './xrSession';
import { composeHymnal, CEILING as HYMN_CEILING, type HymnScore, type RigId } from './hymnDirector';
import { composeEndlessScore, type Daypart, type EndlessScore } from './scoreComposer';
import { ScoreStreamEngine, type ScoreStreamTelemetry } from './scoreStreamEngine';
import { createHymnalSpace, SPACE_SEND, type HymnalSpace } from './hymnalSpace';
import { planMixMoves } from './hymnalMix';
import type { TalkLine } from './hymnBand';
import { MeterAnalyser, type MeterFrame } from '../../shared/meterAnalyser';
import { frameToMeasured } from '../../melos/council/meterToMeasured';
import { applySomaPatch, newSomaPatch } from '../../melos/instruments/soma/patch';
import { SOMA_PRESETS } from '../../melos/instruments/soma/presets';
import { applyBajoPatch, newBajoPatch } from '../../melos/instruments/bajo/patch';
import { findBajoPreset } from '../../melos/instruments/bajo/presets';

export interface RunnerOptions {
  ctx: AudioContext;
  destination: AudioNode;
  durationSec: number;
  arrival?: ArrivalMood;
  /**
   * Omit for a Sola burst: the seed is then drawn from entropy, held in this object, and
   * written nowhere. Pass one only for the shared stream, where the whole point is that every
   * viewer resolves the same number.
   */
  seed?: number;
  onFrame?: (state: SessionState, sampler: StillnessDriverSampler) => void;
  onEnded?: () => void;
  /**
   * Place voices for a head-tracked listener rather than for a pair of speakers.
   *
   * On a screen, a metre in front is simply where "there" is. In a headset it is wrong twice:
   * it sits inside the vergence-comfort minimum, and it puts the sound in the one place a
   * session should not come from — in front of you, addressing you.
   */
  spatial?: 'screen' | 'headset';
  /**
   * Extra textures the generative channel layers on top of a bare session. All default OFF so
   * Stillness Deep's twenty-minute arc — and every test that pins it — is unchanged; the channel
   * turns them on because it is a different thing, meant to be lived in for hours rather than
   * moved through once.
   *
   *   arp        a slow, sparse arpeggiation — chords rolled one note at a time rather than struck
   *              together, drifting in and out. Uses the voice layer already sounding, no new body.
   *   pulse      a muted, felt low pulse on the breath, appearing sparingly. Soft-attacked and
   *              heavily veiled so it is never a hit — the "beat you feel but do not notice".
   *   gentleTurn the Turn as a slow bowed swell instead of a struck bell. A sudden transient is a
   *              gesture in a session you chose to enter and a jump-scare on a channel left on.
   */
  arp?: boolean;
  /** The listener's stated intention from the second-screen check-in; colours the harmony. */
  intention?: Intention;
  pulse?: boolean;
  gentleTurn?: boolean;
  /** Run the composer — a real, developing melodic line on a soft ethereal synth, phrased and
   *  sparse. Channel-only; off leaves the session as pure texture. See composer.ts. */
  melody?: boolean;
  /**
   * An Inflection Point's mark, if this arc is carrying one. When a real song has recently played
   * on the channel, the procedural engine is bent toward it: transposed toward the song's key, and
   * tinted brighter/darker and more/less energetic — all already scaled by how long ago the song
   * ended, so a later arc simply gets a smaller value. Omitted (or zeroed) → the session is exactly
   * as it was, which is what keeps this additive and Stillness Deep untouched.
   */
  inflection?: {
    transpose: number; brightnessBias: number; energyBias: number;
    /** The song itself and how strongly it still colours the hour — the hymnal follows its mode. */
    strength?: number;
    song?: { key: number; mode?: string; energy: number; brightness: number };
  } | null;
  /**
   * The hymnal / Endless Hour score engine: plays long-form procedurally composed meditation
   * scores through Plajah's Chora WASM instruments inside a dedicated lookahead Web Worker
   * (`ScoreStreamEngine`) for zero real-time audio-thread dropouts. Falls back to live synthesis
   * only if Web Workers are unavailable.
   */
  hymnal?: boolean;
  /** Diurnal daypart from the programme schedule (deepNight / dawn / day / dusk). */
  daypart?: Daypart;
}

/**
 * How far ahead notes are scheduled.
 *
 * Four seconds, not two — the scheduler runs on a timer rather than rAF (see `tick`), and a
 * backgrounded tab throttles timers to roughly one call a second. Everything is scheduled against
 * the audio clock, so jitter in WHEN the timer fires never reaches the sound; the only thing that
 * matters is that each firing queues enough to bridge the gap to the next one, with margin.
 */
const LOOKAHEAD_SEC = 4;
/** Parameter updates. 20 Hz is far faster than anything in this session moves. */
const PARAM_INTERVAL_SEC = 0.05;
/**
 * The scheduler's timer period, foregrounded. 50 ms is imperceptible for fields that move over
 * seconds, and unlike rAF a timer keeps running when the tab is hidden — which is the whole point
 * for a channel that is left on. A page playing audio is exempt from the browser's intensive
 * timer throttling, so the worst this drops to in the background is ~1 Hz, still inside LOOKAHEAD.
 */
const TICK_MS = 50;
/** Smallest gain change worth scheduling. Below this the target has not really moved, and writing
 *  it anyway just appends an automation event the audio thread has to walk forever after. */
const LEVEL_EPSILON = 0.004;
/** Smallest continuous-parameter change worth sending across the thread. */
const PARAM_EPSILON = 1e-3;
/**
 * Time constant for a layer's level.
 *
 * Long on purpose. The ensemble's own levels already move slowly and this sits on top of them:
 * an instrument that becomes audible in under a couple of seconds reads as an entrance, and the
 * arc is meant to contain exactly one of those.
 */
const LAYER_FADE_TAU = 2.5;

/**
 * The muted pulse's patch — a low frame-drum body, nearly harmonic so it reads as a pitched thud
 * rather than a gong, with the highs dying fast and a real amplitude attack (SWELL) so the onset
 * is felt rather than clicked. Heavily veiled and blurred on top. This is the "muted, soft" the
 * design asks for: at its per-hit velocity of ~0.12 it is a pressure in the chest, not a sound to
 * notice — and it can never spike, because the master limiter sits downstream of everything.
 */
const PULSE_PATCH: Array<[number, number]> = [
  [MASTER_GAIN, 0.6],
  // A soft KICK: a low skin body, struck with a fast attack (no swell) for punch, short decay so it
  // is a thump rather than a drone, highs killed so it is felt not clicky, and only a little space.
  [M.ENABLE, 1], [M.PARTIALS, 0.25], [M.INHARM, 0.05], [M.SPREAD, 0.1],
  [M.DECAY, 0.14], [M.DECAY_TILT, 0.8], [M.MATERIAL, 4], [M.POSITION, 0.5], [M.KEYTRACK, 0.15],
  [M.MODE, 0], [M.SWELL, 0.0],
  [X.TYPE, 2], [X.PRESSURE, 0.6], [X.GRAIN, 0.15], [X.TONE, 0.08], [X.VEL_TILT, 0.5],
  [V.MIX, 0.35], [V.SIZE, 0.5], [V.DECAY, 0.35], [V.DIFFUSION, 0.7], [V.BLUR, 0.2],
];

/**
 * The composer's voice — a soft, pure, ETHEREAL SYNTH. Sustained mode (driven oscillators, not a
 * struck body), almost no inharmonicity so it sings rather than rings, a gentle vocal formant for
 * warmth, a real swell so each note blooms, and plenty of Veil for air. This is the "ethereal
 * synth" the melody rides on — deliberately unlike the choir bed and the bell bodies.
 */
const MELODY_PATCH: Array<[number, number]> = [
  [MASTER_GAIN, 0.4],
  [M.ENABLE, 1], [M.PARTIALS, 0.5], [M.INHARM, 0.004], [M.SPREAD, 0.18],
  [M.DECAY, 0.5], [M.DECAY_TILT, 0.5], [M.MATERIAL, 5], [M.POSITION, 0.4], [M.KEYTRACK, 0.5],
  [M.MODE, 1], [M.SWELL, 0.4], [M.MORPH, 0.55], [M.MORPH_TIME, 0.4],
  [M.FORMANT, 0.4], [M.FORMANT_SHIFT, 0.42],
  [X.TYPE, 1], [X.PRESSURE, 0.5], [X.GRAIN, 0.14], [X.TONE, 0.2], [X.VEL_TILT, 0.4],
  [V.MIX, 0.62], [V.SIZE, 0.72], [V.DECAY, 0.55], [V.DIFFUSION, 0.82], [V.SHIMMER, 0.05], [V.BLUR, 0.22],
];

/** A deterministic 0..1 from two integers — no shared mutable state, so the answer never depends
 *  on call order, which is what keeps an offline render identical to a live one. */
function hashUnit(a: number, b: number): number {
  let h = (a ^ Math.imul(b + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

interface Layer {
  inst: Instrument;
  gain: GainNode;
  presetId: string;
  /** Voice ids currently sounding, so a re-voice can release them. */
  held: number[];
  /**
   * The last level handed to `setTargetAtTime`. Without this the fade was re-scheduled on every
   * tick even when the target had not moved, appending an automation event ~60 times a second —
   * hundreds of thousands over an hour, all of which the audio thread walks on every block until
   * it starves and the sound breaks up. This is the single biggest cause of the after-an-hour
   * dropouts, so the level is only ever written when it has actually changed.
   */
  target: number;
  /** Last continuous-parameter values sent to the worklet, so only genuinely-changed params cross
   *  the thread. 14 params × 20 Hz × 4 layers is ~290k messages an hour otherwise. */
  lastParams: Map<number, number>;
}

export class StillnessSession {
  readonly session: Session;
  readonly sampler = new StillnessDriverSampler();

  private ctx: AudioContext;
  private destination: AudioNode;
  private layers = new Map<SuiteInstrument, Layer>();
  private pending = new Set<SuiteInstrument>();
  private startedAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  private player: Player | null = null;
  private nextEvent = 0;
  private turnFired = false;
  private lastParamAt = -1;
  /** The pitch collection last handed to the drone, so it re-voices only when it moves. */
  private droneSet = '';

  // ── Channel textures (all off unless the option asks for them) ────────────────
  private readonly arpEnabled: boolean;
  private readonly pulseEnabled: boolean;
  private readonly gentleTurn: boolean;
  /** True on the channel (any channel texture on). Turns on a soft amplitude attack for every voice
   *  so notes BLOOM in rather than arrive — the fuller quartal chords otherwise read as sudden
   *  "bursts" on a quiet field, which is the opposite of what this channel is for. */
  private readonly channelMode: boolean;
  /** The inflection this arc carries (see RunnerOptions.inflection). Null = none. */
  private readonly inflect: RunnerOptions['inflection'];
  private readonly hymnalOn: boolean;
  private readonly daypart?: Daypart;
  private endlessScore: EndlessScore | null = null;
  private scoreStream: ScoreStreamEngine | null = null;
  private hymn: HymnScore | null = null;
  private nextHymn = 0;
  /** The hymnal's instruments, built when a section first needs them and released when idle. */
  private rigs = new Map<RigId, Layer>();
  /** The hymnal's stone nave: a convolution reverb every hymnal instrument sends into. */
  private space: HymnalSpace | null = null;
  /** The Meter Bridge tap on the hymnal bus, and what the Music Council said about it. */
  private meter: MeterAnalyser | null = null;
  private lastFrame: MeterFrame | null = null;
  private nextMixPass = 45;
  private mixTalk: TalkLine[] = [];
  private rigPending = new Set<RigId>();
  private rigLastUse = new Map<RigId, number>();
  private drumHome = 50;
  private lastRigSweep = -1;
  /** The muted pulse's own instrument, created lazily the first time a pulse is due. */
  private pulse: Layer | null = null;
  private pulsePending = false;
  /** Breath cycles counted, so the pulse lands at most once per breath and can skip some. */
  private pulseCycles = 0;
  private lastBreathPhase = 1;

  // ── The composer (a real melodic line) ───────────────────────────────────────
  private readonly melodyEnabled: boolean;
  private melody: Layer | null = null;
  private melodyEvents: MelodyNote[] = [];
  private nextMelody = 0;

  // ── ONDA warmth + arpeggiator ─────────────────────────────────────────────────
  // The pad chord, the composed melody and the arp all share ONE polyphonic ONDA voice
  // (`this.melody`), rather than a worklet each — the extra worklets were the source of the
  // buffer underruns. `padHeld` is the sustained chord's voice ids on that one instrument.
  private padHeld: number[] = [];
  private padSet = '';
  private arpOn = false;
  private nextArpAt = 0;
  private arpStep = 0;
  /** Last soundTuning version applied to the ONDA voice, so knob changes re-apply only on change. */
  private lastTuningVer = -1;

  // ── ARCO strings: a bowed section holding the harmony ────────────────────────
  // Physically modelled strings, played sul tasto (over the fingerboard) and muted — the softest,
  // most breath-like sound a string section makes. They hold the producer's voice-led chord an
  // octave above the pad, change only when the harmony does (every two to four breaths), and come
  // in after Arrival. Sustained, low, slow-bowed tone is the part of the orchestra most associated
  // with calm; nothing here is struck.
  private strings: Layer | null = null;
  private stringsPending = false;
  private stringsHeld: number[] = [];
  private stringsSet = '';

  // ── The Mycelial Ensemble: Elena (harp), Theo (felt piano), Nova (the pluck) ──
  // The arpeggios, conducted: one player leads a gesture each chord and it travels to the others
  // along the network's threads. See myceliumConductor.ts. Nova plays on the seq voice below.
  private conducted: EnsembleScore | null = null;
  private nextEns = 0;
  private harp: Layer | null = null;
  private piano: Layer | null = null;
  private ensPending: Partial<Record<EnsembleSeat, boolean>> = {};

  // ── The 80s sequence voice (one ONDA pluck carrying arp + bassline) ───────────
  private seq: Layer | null = null;
  private seqPending = false;
  private nextSeqAt = 0;
  private seqStep = 0;
  private producer: ProducerScore | null = null;
  private nextProducerSeq = 0;
  private nextProducerKick = 0;

  private onFrame?: RunnerOptions['onFrame'];
  private onEnded?: RunnerOptions['onEnded'];

  /**
   * The seed for this session.
   *
   * For a Sola burst this is the only copy that exists, and it must not be persisted, logged or
   * attached to an analytics event — the design depends on the moment being genuinely
   * unrecoverable rather than merely un-offered. Deliberately not a public field for that
   * reason; `isEphemeral` is what callers are allowed to know.
   */
  private readonly seed: number;
  readonly isEphemeral: boolean;
  private readonly headset: boolean;
  private readonly intention?: Intention;
  private trim: GainNode | null = null;

  constructor(opts: RunnerOptions) {
    this.ctx = opts.ctx;
    this.intention = opts.intention;
    this.hymnalOn = opts.hymnal === true;
    this.daypart = opts.daypart;
    // The hymnal replaces the pad/melody voice, the 80s sequence and the kick with its own players.
    this.arpEnabled = opts.arp === true && !this.hymnalOn;
    this.pulseEnabled = opts.pulse === true && !this.hymnalOn;
    this.gentleTurn = opts.gentleTurn === true;
    this.melodyEnabled = opts.melody === true && !this.hymnalOn;
    this.channelMode = this.hymnalOn || this.arpEnabled || this.pulseEnabled || this.gentleTurn || this.melodyEnabled;
    this.inflect = opts.inflection && opts.inflection.transpose === 0 && !opts.inflection.brightnessBias && !opts.inflection.energyBias && !opts.inflection.song
      ? null // a zeroed inflection is no inflection — skip the work entirely
      : (opts.inflection ?? null);
    this.headset = opts.spatial === 'headset';
    if (this.headset) {
      // One node, so the mix survives the move out to headset distance. See HEADSET_GAIN.
      const trim = opts.ctx.createGain();
      trim.gain.value = HEADSET_GAIN;
      trim.connect(opts.destination);
      this.destination = trim;
      this.trim = trim;
    } else {
      this.destination = opts.destination;
    }
    this.onFrame = opts.onFrame;
    this.onEnded = opts.onEnded;
    this.isEphemeral = opts.seed === undefined;
    this.seed = opts.seed ?? drawEphemeralSeed();
    this.session = createSession({
      seed: this.seed,
      durationSec: opts.durationSec,
      arrival: opts.arrival,
    });
  }

  /** Elapsed seconds, from the audio clock rather than rAF — a backgrounded tab throttles rAF,
   *  and a session that silently slows down when you look away is worse than none. */
  get elapsed(): number {
    return this.running ? Math.max(0, this.ctx.currentTime - this.startedAt) : 0;
  }

  /** Which instruments are sounding right now, and how present each is. For the UI. */
  get ensemble(): Array<{ instrument: SuiteInstrument; presetId: string; level: number }> {
    return [...this.layers.entries()].map(([instrument, l]) => ({
      instrument, presetId: l.presetId, level: +l.gain.gain.value.toFixed(3),
    }));
  }

  async start(offsetSec = 0): Promise<void> {
    if (this.running) return;
    const state = this.session.at(offsetSec);

    this.player = createPlayer(this.seed, this.session.durationSec, (t) => this.session.at(t));
    this.producer = composeProducer(this.seed ^ 0x4d454c4f, this.session.durationSec, (t) => this.session.at(t), this.intention);
    this.nextProducerSeq = this.producer.events.findIndex((e) => e.at > offsetSec && (e.part === 'arp' || e.part === 'bass'));
    if (this.nextProducerSeq < 0) this.nextProducerSeq = this.producer.events.length;
    this.conducted = composeEnsemble(this.seed ^ 0x454e53, this.producer.events, (t) => this.session.at(t), this.intention);
    this.nextEns = this.conducted.events.findIndex((e) => e.at > offsetSec);
    if (this.nextEns < 0) this.nextEns = this.conducted.events.length;
    this.nextProducerKick = this.producer.events.findIndex((e) => e.at > offsetSec && e.part === 'kick');
    if (this.nextProducerKick < 0) this.nextProducerKick = this.producer.events.length;
    if (this.hymnalOn) {
      const inf = this.inflect;
      const inferredDaypart: Daypart = this.daypart ?? (() => {
        const h = new Date().getHours();
        if (h < 5) return 'deepNight';
        if (h < 9) return 'dawn';
        if (h < 17) return 'day';
        return 'dusk';
      })();
      // Compose a long-form, never-repeating Chora score and stream it from a dedicated Web Worker
      // so the live AudioContext thread plays only pre-rendered AudioBuffers (0% underruns!).
      this.endlessScore = composeEndlessScore({
        seed: this.seed,
        durationSec: this.session.durationSec,
        stateAt: (t) => this.session.at(t),
        daypart: inferredDaypart,
        intention: this.intention,
        isSola: this.isEphemeral,
        song: inf?.song ? { mode: inf.song.mode, energy: inf.song.energy, brightness: inf.song.brightness, strength: inf.strength ?? 0 } : null,
        turnAt: this.session.turnAt,
        transpose: inf?.transpose ?? 0,
      });
      try {
        const stream = new ScoreStreamEngine(this.ctx, this.destination, this.endlessScore);
        this.scoreStream = stream;
        await stream.start(offsetSec);
      } catch (e) {
        // Fallback to legacy live worklet path ONLY if Web Workers cannot boot
        console.warn('[stillness] worker score stream unavailable, falling back to live hymnal:', e);
        this.scoreStream?.dispose(true);
        this.scoreStream = null;
        const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 8;
        this.hymn = composeHymnal({
          seed: this.seed,
          durationSec: this.session.durationSec,
          stateAt: (t) => this.session.at(t),
          intention: this.intention,
          song: inf?.song ? { mode: inf.song.mode, energy: inf.song.energy, brightness: inf.song.brightness, strength: inf.strength ?? 0 } : null,
          maxRigs: cores < 6 ? 2 : cores < 8 ? 3 : 4,
          heavy: cores >= 8,
          turnAt: this.session.turnAt,
        });
        this.nextHymn = this.hymn.events.findIndex((ev) => ev.at > offsetSec);
        if (this.nextHymn < 0) this.nextHymn = this.hymn.events.length;
        for (const rig of this.hymn.rigsAround(offsetSec, 8)) await this.ensureRig(rig);
      }
    }

    // Bring up whatever the arc calls for at this moment. Joining mid-session is a first-class
    // case — on the channel you tune in whenever you tune in.
    for (const layer of this.wantedEnsemble(state)) {
      await this.ensureLayer(layer.instrument, layer.presetId, state, layer.level);
    }

    this.running = true;
    this.turnFired = offsetSec >= this.session.turnAt;
    this.startedAt = this.ctx.currentTime - offsetSec;
    if (this.hymn) {
      // Rigs warmed before the clock started were stamped at 0; restamp them at the join point.
      for (const rig of this.rigs.keys()) this.rigLastUse.set(rig, offsetSec);
      // Joining mid-section: anything long already sounding (a bourdon, a held chord) carries on
      // for the rest of its length, so a late viewer hears the drone the chant is sung over.
      for (const e of this.hymn.events) {
        if (e.at >= offsetSec) break;
        const left = e.at + e.holdSec - offsetSec;
        if (e.holdSec < 6 || left < 3) continue;
        const layer = this.rigs.get(e.rig);
        if (layer) { this.voice(layer, e.note, e.velocity * 0.85, e.pan, left, 0.3); this.rigLastUse.set(e.rig, offsetSec + left); }
      }
    }
    const evs = this.player.events();
    this.nextEvent = evs.findIndex((e) => e.at > offsetSec);
    if (this.nextEvent < 0) this.nextEvent = evs.length;

    // The composer scores the whole arc's melody up front — consonant with the harmony, because it
    // draws its notes from the same pitch collection. Its voice is spun up now so it's ready.
    if (this.melodyEnabled) {
      this.melodyEvents = composeMelody({
        seed: this.seed,
        durationSec: this.session.durationSec,
        stateAt: (t) => this.session.at(t),
        // The producer now owns harmony. Give the melodic composer the active chord tones expressed
        // relative to its own register root, so every composed note agrees with pad, bass and arp.
        setAt: (t) => {
          const root = Math.round(43 - this.session.at(t).depth * 8);
          const chord = this.producer?.chordAt(t).notes ?? [];
          return [...new Set(chord.map((n) => ((n - root) % 12 + 12) % 12))].sort((a, b) => a - b);
        },
      });
      this.nextMelody = this.melodyEvents.findIndex((e) => e.at > offsetSec);
      if (this.nextMelody < 0) this.nextMelody = this.melodyEvents.length;
      this.nextArpAt = offsetSec;
      this.nextSeqAt = offsetSec;
      await this.ensureMelody();
    }
    // A timer, not requestAnimationFrame. rAF pauses the moment the tab is hidden or the screen
    // dims — the normal state of a channel left on — which starves the scheduler and is half of
    // why the sound dropped in and out. A timer keeps feeding the audio clock regardless.
    this.tick();
    this.timer = setInterval(this.tick, TICK_MS);
  }

  /** Create a layer if it does not exist, load its patch, and set its level. */
  private async ensureLayer(
    kind: SuiteInstrument,
    presetId: string,
    state: SessionState,
    level: number,
  ): Promise<void> {
    let layer = this.layers.get(kind);
    if (!layer) {
      // Guard against the rAF loop asking for the same layer again while the first request is
      // still awaiting the worklet — two Instruments for one part would double its level and
      // leave one of them unreachable.
      if (this.pending.has(kind)) return;
      this.pending.add(kind);
      try {
        const inst = await Instrument.create(this.ctx, {
          onError: (m) => console.warn('[stillness]', kind, m),
        });
        const gain = this.ctx.createGain();
        // Start silent and fade up. A layer that arrives at full level is an entrance.
        gain.gain.value = 0;
        inst.output.connect(gain);
        gain.connect(this.destination);
        inst.setSpatial({ layout: SpatialLayout.Stereo });
        await inst.whenReady();
        inst.setParams(velaSessionSetup(state.depth));
        inst.setParams(velaDriftSetup());
        layer = { inst, gain, presetId: '', held: [], target: 0, lastParams: new Map() };
        this.layers.set(kind, layer);
      } finally {
        this.pending.delete(kind);
      }
      // The session may have been torn down while the worklet was loading.
      if (!this.running && this.startedAt !== 0) {
        layer.inst.dispose();
        layer.gain.disconnect();
        this.layers.delete(kind);
        return;
      }
    }
    this.loadPreset(layer, presetId, state);
    this.setLevel(layer, level);
  }

  /**
   * Move a layer's level, but only when the target has actually changed.
   *
   * Every write is an automation event Web Audio keeps forever, so re-scheduling an unchanged
   * fade on every tick is what made the audio thread choke after an hour. The tau still makes the
   * move gradual — a layer never simply appears, which is also the no-jump-scare rule.
   */
  private setLevel(layer: Layer, level: number): void {
    if (Math.abs(level - layer.target) < LEVEL_EPSILON) return;
    layer.target = level;
    layer.gain.gain.setTargetAtTime(level, this.ctx.currentTime, LAYER_FADE_TAU);
  }

  /** Send only the continuous params that moved since last time. See `Layer.lastParams`. */
  private sendParams(layer: Layer, params: Array<[number, number]>): void {
    const changed: Array<[number, number]> = [];
    for (const [id, v] of params) {
      const prev = layer.lastParams.get(id);
      if (prev === undefined || Math.abs(prev - v) > PARAM_EPSILON) {
        layer.lastParams.set(id, v);
        changed.push([id, v]);
      }
    }
    if (changed.length) layer.inst.setParams(changed);
  }

  /** Transpose a note by the current inflection (0 when none) — the audible "the model moved
   *  toward the song's key". Applied at every note site: harmony, drone, pulse and the Turn. */
  private tp(note: number): number {
    return note + (this.inflect?.transpose ?? 0);
  }

  /** Bias the continuous params by the current inflection: brighter/darker tone and veil, more/less
   *  exciter energy. A no-op (returns the same array) when there is no inflection, so the ordinary
   *  session is byte-for-byte unchanged. */
  private applyInflection(params: Array<[number, number]>): Array<[number, number]> {
    const inf = this.inflect;
    if (!inf) return params;
    const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const bump: Record<number, number> = {
      [X.TONE]: inf.brightnessBias * 0.18,
      [V.SHIMMER]: inf.brightnessBias * 0.15,
      [V.MIX]: inf.brightnessBias * 0.08,
      [X.PRESSURE]: inf.energyBias * 0.12,
      [X.GRAIN]: inf.energyBias * 0.12,
    };
    return params.map(([id, v]) => (id in bump ? [id, clamp01(v + bump[id])] : [id, v]));
  }

  /** Apply a preset, then re-apply the session's continuous parameters on top of it, so a patch
   *  change never overwrites where the arc currently is. */
  private loadPreset(layer: Layer, presetId: string, state: SessionState): void {
    if (presetId === layer.presetId) return;
    const found = findSuitePreset(presetId);
    if (!found) return;
    layer.presetId = presetId;
    layer.inst.setParams(
      Object.entries(found.preset.params).map(([id, v]) => [Number(id), v] as [number, number]),
    );
    // The preset has just overwritten the engine's parameter state, so the dedupe cache is stale;
    // clear it and let the next continuous update re-establish the arc's values on top.
    layer.lastParams.clear();
    layer.inst.setParams(velaParamsFor(state));
  }

  private tick = (): void => {
    if (!this.running) return;
    const t = this.elapsed;
    const state = this.session.at(t);

    // ── the ensemble ────────────────────────────────────────────────────────
    const wanted = this.wantedEnsemble(state);
    const present = new Set(wanted.map((l) => l.instrument));
    for (const l of wanted) {
      // `void` rather than await: this runs inside a rAF callback, and a layer still spinning up
      // simply joins on a later frame. The level is scaled by a slow FOCUS weight so voices move in
      // and out of the foreground instead of holding a fixed balance — the "mix that breathes".
      // The modal "bells" (the CANTUS chord voice) are scaled by the bells knob — sparing accents
      // by default, since the ONDA pad now carries the harmony's warmth.
      let lvl = l.level * this.focusWeight(l.instrument, t);
      if (l.instrument === 'cantus') lvl *= getTuning().bells * 1.4;
      // On the channel the autonomous producer is the music and VELA is the distant atmosphere.
      // The old full-strength ensemble masked the synth arrangement even though its notes fired.
      if (this.channelMode) lvl *= l.instrument === 'ison' ? 0.42 : l.instrument === 'vela' ? 0.35 : 0.2;
      void this.ensureLayer(l.instrument, l.presetId, state, lvl);
    }
    // Anything no longer wanted fades out rather than stopping. Its tail is part of the sound.
    // setLevel() dedupes, so once a layer has reached zero this stops re-scheduling it.
    for (const [kind, layer] of this.layers) {
      if (!present.has(kind)) this.setLevel(layer, 0);
    }

    // Continuous parameters go to every layer — the arc moves all of them together, but only the
    // values that actually changed cross the thread.
    if (t - this.lastParamAt >= PARAM_INTERVAL_SEC) {
      this.lastParamAt = t;
      const params = this.applyInflection(velaParamsFor(state));
      // Soft amplitude attack on the channel so every voice blooms in (~1 s) rather than arriving
      // as a struck onset. Deduped, so it crosses the thread once, not every update.
      if (this.channelMode) params.push([M.SWELL, 0.45]);
      for (const layer of this.layers.values()) this.sendParams(layer, params);
    }

    // ── the drone ───────────────────────────────────────────────────────────
    // Re-voiced only when the pitch collection mutates, and held indefinitely. A drone that
    // re-articulates on a schedule is a pad; the point is that it is simply already there.
    const set = this.player?.setAt(t) ?? [];
    const key = set.join(',');
    const ison = this.layers.get('ison');
    if (key && ison && key !== this.droneSet) {
      this.droneSet = key;
      for (const id of ison.held) {
        try { ison.inst.noteOff(id, true); } catch { /* already gone */ }
      }
      ison.held = [];
      const root = Math.round(38 - state.depth * 6);
      // Two notes: the lowest of the collection and one from higher up. Any more and the drone
      // starts making harmonic claims that the voices above it should be making.
      for (const pc of [set[0], set[Math.min(set.length - 1, 2)]]) {
        if (pc === undefined) continue;
        ison.held.push(
          ison.inst.noteOn(this.tp(root + pc), 0.5, this.ctx.currentTime, this.ctx.currentTime, this.ctx.sampleRate),
        );
      }
      // A sub-octave root beneath it all — a WARM low foundation, floored well above the sub-bass
      // region where a low drone stops sounding like a foundation and starts sounding like dread.
      if (set[0] !== undefined) {
        const subNote = Math.max(31, this.tp(root + set[0] - 12));
        ison.held.push(ison.inst.noteOn(subNote, 0.45, this.ctx.currentTime, this.ctx.currentTime, this.ctx.sampleRate));
      }
    }

    // ── the harmony ─────────────────────────────────────────────────────────
    // A standalone Stillness session keeps the original drifting VELA harmony. The channel has a
    // real producer score now; doubling it with the old modal chord stream only restores the lone
    // bell-note foreground we are deliberately replacing.
    const events = this.channelMode ? [] : (this.player?.events() ?? []);
    while (this.nextEvent < events.length && events[this.nextEvent].at <= t + LOOKAHEAD_SEC) {
      const e = events[this.nextEvent];
      // Whichever voice layer is most present carries the chord. Sending it to all of them would
      // just be the same harmony three times at three timbres.
      const lead = this.leadVoiceLayer(wanted);
      if (lead) {
        // A rolled chord — arpeggiation — when the channel asks for it and this particular event
        // is one of the sparse few chosen for it. Not a run: the notes of the collection are laid
        // down one at a time, a breath's fraction apart, so a held cluster becomes a slow rising
        // figure that then hangs. Deterministic from the seed, so live and offline agree.
        const notes = this.arpNotes(e, this.nextEvent);
        const rolled = notes.length !== e.voicing.notes.length || this.arpRolls(this.nextEvent);
        const step = rolled ? Math.max(0.45, state.breathRate / 7) : 0;
        const spread = notes.length > 1 ? 1 / (notes.length - 1) : 0;
        // Rolled notes are a touch quieter and held a touch longer, so the figure shimmers into a
        // chord rather than reading as separate attacks.
        const vel = e.voicing.velocity * (rolled ? 0.82 : 1);
        notes.forEach((note, i) => {
          const pan = Math.max(-1, Math.min(1, e.voicing.pan + (i * spread - 0.5) * 0.7));
          this.voice(lead, note, vel, pan, e.voicing.holdSec + step * (notes.length - i), e.at - t + i * step);
        });
      }
      this.nextEvent++;
    }

    // ── the Turn ────────────────────────────────────────────────────────────
    if (!this.turnFired && t >= this.session.turnAt - LOOKAHEAD_SEC) {
      this.turnFired = true;
      const vela = this.layers.get('vela');
      if (vela) {
        const g = turnGesture(this.session.at(this.session.turnAt));
        if (this.gentleTurn) {
          // A real gong gesture: a short strike feeding a long resonant body. The previous 22-second
          // excitation behaved like another drone; a gong is hit briefly and earns its duration
          // from modal decay and the room around it.
          this.sendParams(vela, [
            [M.SWELL, 0.08], [M.MODE, 0], [M.DECAY, 0.78], [M.DECAY_TILT, 0.64],
            [X.TYPE, 0], [X.PRESSURE, 0.48], [V.MIX, 0.58], [V.SIZE, 0.82],
            [V.DECAY, 0.76], [V.DIFFUSION, 0.88], [V.BLUR, 0.2],
          ]);
          this.voice(vela, g.note, g.velocity * 0.62 * getTuning().bells, g.pan, 0.18, this.session.turnAt - t);
        } else {
          this.voice(vela, g.note, g.velocity, g.pan, 14, this.session.turnAt - t);
        }
      }
    }

    // ── the muted pulse ───────────────────────────────────────────────────────
    if (this.pulseEnabled) this.tickPulse(t, state);

    // ── the hymnal ──────────────────────────────────────────────────────────────
    if (this.hymn) this.tickHymnal(t);

    // ── the composer's melody ───────────────────────────────────────────────────
    if (this.melodyEnabled && this.melody) {
      while (this.nextMelody < this.melodyEvents.length && this.melodyEvents[this.nextMelody].at <= t + LOOKAHEAD_SEC) {
        const m = this.melodyEvents[this.nextMelody];
        // A gentle stereo drift so successive notes are not stacked dead-centre.
        const pan = Math.sin(this.nextMelody * 0.7) * 0.35;
        this.voice(this.melody, m.note, m.velocity * getTuning().melody, pan, m.holdSec, m.at - t);
        this.nextMelody++;
      }
    }

    // ── the warm pad chord (ONDA voice) + the flowing 80s sequence (arp + bass) ──
    if (this.melodyEnabled && this.melody) {
      this.tickPad(t, state);
      this.tickSeq(t, state);
      this.tickStrings(t, state);
      this.tickEnsemble(t);
      // Tone still breathes here, but ambience is now ONE shared native bus in EndlessHourPlayer.
      // Running a complete WASM Veil inside every synth was the dominant avoidable DSP cost.
      const T = getTuning();
      const colour = 0.5 + 0.5 * Math.sin(t / 47 + 1.3);
      this.sendParams(this.melody, [
        [V.MIX, 0],
        [flt(0, F.CUTOFF), Math.min(0.9, T.leadCutoff * (0.72 + colour * 0.56))],
      ]);
      if (this.seq) this.sendParams(this.seq, [
        [V.MIX, 0],
        [flt(0, F.CUTOFF), 0.38 + colour * 0.34],
      ]);
      // Live sound tuning → the ONDA voice, re-applied only when a slider actually moved.
      if (tuningVersion() !== this.lastTuningVer) {
        this.lastTuningVer = tuningVersion();
        this.sendParams(this.melody, [
          [env(0, E.ATTACK), T.leadAttack],
          [P.MASTER_GAIN, T.leadLevel],
        ]);
      }
    }

    this.sampler.update(state, performance.now());
    this.onFrame?.(state, this.sampler);

    if (t >= this.session.durationSec) {
      this.finish();
    }
  };

  /**
   * The mixing layer: how present each instrument is right now, beyond what the arc asks for.
   *
   * The drone stays quietly in the BACKGROUND, steady — everything is heard against it. The voices,
   * breath and bodies each swell and recede on their own slow, out-of-phase clock, so at any moment
   * something is in focus and something is receding, and it keeps changing — never a fixed balance,
   * never everything forward at once. Slow enough that setLevel's dedupe only writes occasionally.
   */
  private focusWeight(kind: SuiteInstrument, t: number): number {
    if (kind === 'ison') return 0.82;
    const phase = kind === 'cantus' ? 0 : kind === 'pneuma' ? 2.3 : 4.1;
    return 0.6 + 0.42 * (0.5 + 0.5 * Math.sin(t / 43 + phase)); // ~0.6 .. 1.02, per-instrument
  }

  /** The produced channel needs one quiet modal foundation, not the full three-worklet meditation
   * ensemble underneath its pad, melody, bass and arp. Standalone sessions retain the full suite. */
  private wantedEnsemble(state: SessionState): ReturnType<typeof ensembleFor> {
    // The hymnal has no always-on bed: no drone, no standing voice. Its players come and go.
    if (this.hymnalOn) return [];
    const all = ensembleFor(state.phase, state.depth, state.arousal);
    if (!this.channelMode) return all;
    return all.filter((l) => l.instrument === 'ison' || l.instrument === 'vela');
  }

  /** The most present voice layer — never the drone, which holds rather than articulates. */
  private leadVoiceLayer(wanted: ReturnType<typeof ensembleFor>): Layer | null {
    let best: { kind: SuiteInstrument; level: number } | null = null;
    for (const l of wanted) {
      if (l.instrument === 'ison' || l.instrument === 'vela') continue;
      if (!best || l.level > best.level) best = { kind: l.instrument, level: l.level };
    }
    return best ? this.layers.get(best.kind) ?? null : null;
  }

  // ── Arpeggiation ─────────────────────────────────────────────────────────────

  /** Whether this chord is one of the sparse few rolled into an arpeggio rather than struck as a
   *  block. Deterministic, and suppressed if the previous event also rolled — so the rolling
   *  drifts in and out rather than hardening into a pattern, which is the "subtle" the design
   *  wants. */
  private arpRolls(index: number): boolean {
    if (!this.arpEnabled) return false;
    // Sparser than before — roughly one chord in six is rolled, never two in a row — so the
    // arpeggiation is an occasional gesture, not another layer of constant ringing.
    return hashUnit(this.seed ^ 0x1a2b, index) < 0.16 && hashUnit(this.seed ^ 0x1a2b, index - 1) >= 0.16;
  }

  /** The notes to lay down for an event. A rolled two-note voicing is given an octave to rise
   *  into so the figure actually goes somewhere; anything else is voiced as written. */
  private arpNotes(e: PlayerEvent, index: number): number[] {
    if (!this.arpRolls(index)) return e.voicing.notes;
    const notes = [...e.voicing.notes];
    if (notes.length > 0 && notes.length <= 2) notes.push(notes[0] + 12);
    return notes;
  }

  // ── The muted pulse ──────────────────────────────────────────────────────────

  /** Whether the pulse bed is present right now. Sparse by design: on for some ~75 s blocks and
   *  off for others, and never during Arrival (the field is still establishing) or at the extreme
   *  ends of depth (too shallow to need it, too deep to want anything struck at all). */
  private pulseActive(t: number, state: SessionState): boolean {
    if (state.phase === 'arrival') return false;
    if (state.depth < 0.18 || state.depth > 0.9) return false;
    const block = Math.floor(t / 75);
    return hashUnit(this.seed ^ 0x50f7, block) < 0.42;
  }

  /** A muted, felt low pulse on the breath. Called every tick when enabled; it brings its own bed
   *  in and out on a long fade and, while present, lands one soft note at the bottom of a breath —
   *  every second or third one, never every one. Soft-attacked and heavily veiled, so it is the
   *  beat you feel rather than the beat you hear. */
  private tickPulse(t: number, state: SessionState): void {
    const T = getTuning();
    // The kick knob owns this now. Zeroed → silent, and the worklet is never created.
    if (T.kick <= 0.02) {
      if (this.pulse) this.setLevel(this.pulse, 0);
      const events = this.producer?.events ?? [];
      while (this.nextProducerKick < events.length && events[this.nextProducerKick].at <= t) this.nextProducerKick++;
      return;
    }

    void this.ensurePulse();
    if (this.pulse) this.setLevel(this.pulse, 1);
    if (!this.pulse || !this.producer) return;
    const events = this.producer.events;
    while (this.nextProducerKick < events.length) {
      const e = events[this.nextProducerKick];
      if (e.at > t + LOOKAHEAD_SEC) break;
      this.nextProducerKick++;
      if (e.part !== 'kick' || e.at < t - LOOKAHEAD_SEC) continue;
      this.voice(this.pulse, e.notes[0], e.velocity * T.kick, 0, e.holdSec, e.at - t);
    }
  }

  /** Create the pulse's own instrument the first time one is due. Guarded like `ensureLayer`. */
  private async ensurePulse(): Promise<void> {
    if (this.pulse || this.pulsePending) return;
    this.pulsePending = true;
    try {
      const inst = await Instrument.create(this.ctx, {
        onError: (m) => console.warn('[stillness] pulse', m),
      });
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      inst.output.connect(gain);
      gain.connect(this.destination);
      inst.setSpatial({ layout: SpatialLayout.Stereo });
      await inst.whenReady();
      inst.setParams(PULSE_PATCH);
      this.pulse = { inst, gain, presetId: 'pulse', held: [], target: 0, lastParams: new Map() };
    } finally {
      this.pulsePending = false;
    }
    // Torn down while the worklet was loading.
    if (!this.running && this.pulse) {
      this.pulse.inst.dispose();
      this.pulse.gain.disconnect();
      this.pulse = null;
    }
  }

  /** Create the composer's melody voice. One instrument, its own gain, up at full (it is already a
   *  quiet patch); individual notes carry the dynamics. */
  private async ensureMelody(): Promise<void> {
    if (this.melody) return;
    const inst = await Instrument.create(this.ctx, {
      onError: (m) => console.warn('[stillness] melody', m),
    });
    const gain = this.ctx.createGain();
    gain.gain.value = 1;
    inst.output.connect(gain);
    gain.connect(this.destination);
    inst.setSpatial({ layout: SpatialLayout.Stereo });
    await inst.whenReady();
    // ONDA, not VELA — a soft synth lead (warm, not metallic) is the composer's voice now.
    applyPatch(inst, meditationLead());
    this.melody = { inst, gain, presetId: 'melody', held: [], target: 1, lastParams: new Map() };
    if (!this.running) { this.melody.inst.dispose(); this.melody.gain.disconnect(); this.melody = null; }
  }

  /** The warm ONDA pad — one polyphonic synth voice holding the current chord for mid-range warmth. */
  /** Re-voice the warm pad chord — held on the single ONDA voice — only when the collection moves.
   *  A pad that re-articulates on a schedule is a stab; the point is that the warmth is just there. */
  private tickPad(t: number, state: SessionState): void {
    const mel = this.melody;
    const chord = this.producer?.chordAt(t);
    const notes = chord?.notes ?? [];
    // Keyed on the notes alone: the same chord held across breaths is NOT struck again. Re-striking
    // it every breath is what made the pad a drone that dominated everything.
    const key = notes.join(',');
    if (!notes.length || !mel || key === this.padSet) return;
    this.padSet = key;
    for (const id of this.padHeld) { try { mel.inst.noteOff(id, true); } catch { /* gone */ } }
    this.padHeld = [];
    const seen = new Set<number>();
    for (const raw of notes) {
      const note = this.tp(raw);
      if (seen.has(note)) continue;
      seen.add(note);
      this.padHeld.push(mel.inst.noteOn(note, 0.36, this.ctx.currentTime, this.ctx.currentTime, this.ctx.sampleRate));
    }
  }

  /** How present the strings are in each phase, before the knob. Silent on Arrival — the arc's
   *  first minutes are the ensemble finding the room — fullest through Depth and the Turn. */
  private static readonly STRINGS_BY_PHASE: Record<string, number> = {
    arrival: 0, settling: 0.32, depth: 0.5, turn: 0.46, return: 0.26,
  };

  /** Create the ARCO section. Lazy, and skipped on very small devices: one more worklet is the
   *  difference between smooth and underrunning on a two-core TV stick. */
  private async ensureStrings(): Promise<void> {
    if (this.strings || this.stringsPending) return;
    if (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 4) < 8) return;
    this.stringsPending = true;
    try {
      const inst = await Instrument.create(this.ctx, { onError: (m) => console.warn('[stillness] strings', m) });
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      inst.output.connect(gain);
      gain.connect(this.destination);
      inst.setSpatial({ layout: SpatialLayout.Stereo });
      await inst.whenReady();
      const preset = presetsForOrchestra('arco').find((p) => p.id === 'arco-sul-tasto-film') ?? presetsForOrchestra('arco')[0];
      applyOrchestraPatch(inst, newOrchestraPatch('arco', preset));
      this.strings = { inst, gain, presetId: preset.id, held: [], target: 0, lastParams: new Map() };
    } catch (e) {
      console.warn('[stillness] strings unavailable', e);
    } finally {
      this.stringsPending = false;
    }
    if (!this.running && this.strings) { this.strings.inst.dispose(); this.strings.gain.disconnect(); this.strings = null; }
  }

  /** Hold the current chord on the strings, re-bowing only when the harmony moves. */
  private tickStrings(t: number, state: SessionState): void {
    const want = getTuning().strings * (StillnessSession.STRINGS_BY_PHASE[state.phase] ?? 0);
    if (want <= 0.01) {
      if (this.strings) this.setLevel(this.strings, 0);
      return;
    }
    void this.ensureStrings();
    const st = this.strings;
    if (!st) return;
    this.setLevel(st, want);
    const chord = this.producer?.chordAt(t);
    const notes = chord?.notes ?? [];
    // Keyed on the notes alone: the same chord held across breaths is NOT struck again. Re-striking
    // it every breath is what made the pad a drone that dominated everything.
    const key = notes.join(',');
    if (!notes.length || key === this.stringsSet) return;
    this.stringsSet = key;
    // Release the old bowing; the new one swells in under it (the preset's own slow attack).
    for (const id of this.stringsHeld) { try { st.inst.noteOff(id, true); } catch { /* gone */ } }
    this.stringsHeld = [];
    const now = this.ctx.currentTime;
    // An octave above the pad, top three voices only: a section, not a wall.
    const voicing = [...new Set(notes.map((n) => this.tp(n + 12)))].sort((a, b) => a - b).slice(-3);
    voicing.forEach((note, i) => {
      this.stringsHeld.push(st.inst.noteOn(note, 0.30 + i * 0.04, now + i * 0.35, now, this.ctx.sampleRate));
    });
  }

  /** Create the 80s pluck voice the arp + bassline share. Lazy — only if either is turned up, so a
   *  viewer who zeroes both never pays for the worklet. */
  private async ensureSeq(): Promise<void> {
    if (this.seq || this.seqPending) return;
    this.seqPending = true;
    try {
      const inst = await Instrument.create(this.ctx, { onError: (m) => console.warn('[stillness] seq', m) });
      const gain = this.ctx.createGain();
      gain.gain.value = 1;
      inst.output.connect(gain);
      gain.connect(this.destination);
      inst.setSpatial({ layout: SpatialLayout.Stereo });
      await inst.whenReady();
      applyPatch(inst, meditationPluck());
      this.seq = { inst, gain, presetId: 'seq', held: [], target: 1, lastParams: new Map() };
    } finally {
      this.seqPending = false;
    }
    if (!this.running && this.seq) { this.seq.inst.dispose(); this.seq.gain.disconnect(); this.seq = null; }
  }

  /**
   * The flowing 80s sequence: an arpeggio (mid) and an arpeggiated bassline (low) on one pluck voice.
   *
   * Steady eighth-ish pulse tied to the breath, notes held longer than the step so they overlap into
   * a flow rather than staccato — and the echo bus carries them further. Density follows the arc so
   * it feels like a journey: fuller through Settling and Return, thinned in Depth. Both lines scale
   * with their live knobs, and zeroing both retires the voice.
   */

  private ensembleOn(): boolean { return !!this.conducted && getTuning().ensemble > 0.02; }

  /** One LYRA voice for an ensemble seat (harp / felt piano). Skipped on low-core devices. */
  private async ensureSeat(seat: 'harp' | 'piano'): Promise<void> {
    if (this[seat] || this.ensPending[seat]) return;
    if (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 4) < 6) return;
    this.ensPending[seat] = true;
    try {
      const player = ENSEMBLE.find((p) => p.seat === seat)!;
      const inst = await Instrument.create(this.ctx, { onError: (m) => console.warn('[stillness] ' + seat, m) });
      const gain = this.ctx.createGain();
      gain.gain.value = 1;
      inst.output.connect(gain);
      gain.connect(this.destination);
      inst.setSpatial({ layout: SpatialLayout.Stereo });
      await inst.whenReady();
      applyLyraPatch(inst, lyraPatchFor(player.preset));
      this[seat] = { inst, gain, presetId: player.preset, held: [], target: 1, lastParams: new Map() };
    } catch (e) {
      console.warn('[stillness] ensemble seat unavailable', seat, e);
    } finally {
      this.ensPending[seat] = false;
    }
    const l = this[seat];
    if (!this.running && l) { l.inst.dispose(); l.gain.disconnect(); this[seat] = null; }
  }

  private tickEnsemble(t: number): void {
    const score = this.conducted;
    if (!score) return;
    const T = getTuning();
    if (T.ensemble <= 0.02) {
      while (this.nextEns < score.events.length && score.events[this.nextEns].at <= t) this.nextEns++;
      return;
    }
    // One LYRA engine only (Elena's harp); Theo's part plays on it too. Two physically modelled
    // engines on top of pad, strings and melody overran the audio thread on ordinary machines.
    void this.ensureSeat('harp');
    void this.ensureSeq();
    while (this.nextEns < score.events.length) {
      const e = score.events[this.nextEns];
      if (e.at > t + LOOKAHEAD_SEC) break;
      this.nextEns++;
      if (e.at < t - 0.25) continue;                        // never catch up in a burst
      // Without the harp engine (low-core device, or still loading) the pluck carries every seat.
      const layer = e.seat === 'pluck' ? this.seq : (this.harp ?? this.seq);
      if (!layer) continue;
      // Nova's pluck stays under the arp knob too, so existing tunings still balance.
      const lvl = T.ensemble * (e.seat === 'pluck' ? T.arp : 1);
      this.voice(layer, e.note, e.velocity * lvl, e.pan, e.holdSec, e.at - t);
    }
  }

  private tickSeq(t: number, state: SessionState): void {
    const T = getTuning();
    const wantArp = T.arp > 0.02;
    const wantBass = T.bass > 0.02;
    if (!wantArp && !wantBass) {
      // Keep the clock current while disabled. Without this, turning either control back on makes
      // the scheduler render every step missed while it was at zero in one large audible burst.
      this.nextSeqAt = t;
      if (this.seq) this.setLevel(this.seq, 0);
      const events = this.producer?.events ?? [];
      while (this.nextProducerSeq < events.length && events[this.nextProducerSeq].at <= t) this.nextProducerSeq++;
      return;
    }
    void this.ensureSeq();
    if (!this.seq) return;
    this.setLevel(this.seq, 1);
    // `ensureSeq` is asynchronous. Never catch up more than the normal lookahead if the worklet
    // took a while to become ready (or the browser suspended this tab).
    if (this.nextSeqAt < t - LOOKAHEAD_SEC) this.nextSeqAt = t;
    if (!this.producer) return;
    const events = this.producer.events;
    while (this.nextProducerSeq < events.length) {
      const e = events[this.nextProducerSeq];
      if (e.at > t + LOOKAHEAD_SEC) break;
      this.nextProducerSeq++;
      if ((e.part !== 'arp' && e.part !== 'bass') || e.at < t - LOOKAHEAD_SEC) continue;
      if (e.part === 'arp' && wantArp && !this.ensembleOn()) this.voice(this.seq, e.notes[0], e.velocity * T.arp, Math.sin(e.bar * 0.8) * 0.35, e.holdSec, e.at - t);
      if (e.part === 'bass' && wantBass) this.voice(this.seq, e.notes[0], e.velocity * T.bass, 0, e.holdSec, e.at - t);
    }
  }

  /** A moving pentatonic bassline in a low register — root, up a step, root, down — one per bar. */
  private bassNote(set: number[], step: number, state: SessionState): number {
    const root = Math.round(31 - state.depth * 3); // low, but above the sub-dread floor
    const pattern = [0, 2, 0, 1];
    const idx = pattern[Math.floor(step / 4) % pattern.length];
    const pc = set[Math.min(set.length - 1, idx)] ?? set[0] ?? 0;
    return this.tp(root + pc);
  }

  /** Up-then-down through the pentatonic set across an octave, in a mid register. */
  private arpNote(set: number[], step: number, state: SessionState): number {
    const root = Math.round(50 - state.depth * 6);
    const len = set.length;
    const span = len * 2; // one octave up and back
    const c = ((step % (span * 2)) + span * 2) % (span * 2);
    const idx = c < span ? c : span * 2 - 1 - c; // triangle contour
    const oct = Math.floor(idx / len);
    const pc = set[idx % len];
    return this.tp(root + pc + oct * 12);
  }

  // ── The hymnal's players ─────────────────────────────────────────────────────

  /** How each rig is built: which engine and which of its presets. */
  private static readonly SUITE_RIG: Partial<Record<RigId, string>> = {
    choir: 'cantus-vault', chant: 'cantus-plainsong', ison: 'ison-bourdon', ney: 'pneuma-ney',
    bowl: 'kyoto-temple-rin', gong: 'deep-wash',
  };
  private static readonly LYRA_RIG: Partial<Record<RigId, string>> = {
    harp: 'lyra-orchestral-pedal-harp', piano: 'lyra-nordic-cinematic-felt', flute: 'lyra-alto-flute-haunting',
    cello: 'lyra-1734-guarneri-cello', violin: 'lyra-concert-violin', brass: 'lyra-trombone-chorale',
  };

  /**
   * Gain trim per rig so every player sits at the same loudness before the knobs. The engines'
   * presets are voiced for solo use at very different levels (a CANTUS choir is ~20 dB hotter than
   * a frame drum), so these are measured in the lab, not guessed.
   */
  private static readonly RIG_TRIM: Partial<Record<RigId, number>> = {
    choir: 0.2, chant: 0.2, ison: 0.14, ney: 0.8, bowl: 0.35, gong: 0.15, drum: 0.14, bass: 0.6, harp: 0.7,
  };

  /** The tuning knob each rig answers to, times its trim. */
  private rigLevel(rig: RigId): number {
    return this.rigKnob(rig) * (StillnessSession.RIG_TRIM[rig] ?? 1);
  }

  private rigKnob(rig: RigId): number {
    const T = getTuning();
    switch (rig) {
      case 'choir': case 'chant': case 'ison': return T.voices;
      case 'ney': case 'flute': case 'cello': case 'violin': case 'brass': return T.solo;
      case 'harp': case 'piano': case 'pluck': return T.ensemble;
      case 'strings': return T.strings;
      case 'drum': case 'bowl': case 'gong': return T.percussion;
      case 'bass': return T.bass;
    }
  }

  /** Build one of the hymnal's instruments. Guarded like `ensureLayer`; a failure just leaves it out. */
  private async ensureRig(rig: RigId): Promise<void> {
    if (this.rigs.has(rig) || this.rigPending.has(rig)) return;
    this.rigPending.add(rig);
    let layer: Layer | null = null;
    try {
      const inst = await Instrument.create(this.ctx, { onError: (m) => console.warn('[stillness] ' + rig, m) });
      const gain = this.ctx.createGain();
      gain.gain.value = this.rigLevel(rig);
      inst.output.connect(gain);
      // Into the nave: a dry path, and a send sized to the instrument (voices live in the room,
      // the bass barely touches it).
      this.space ??= createHymnalSpace(this.ctx, this.destination);
      gain.connect(this.space.dry);
      const send = this.ctx.createGain();
      send.gain.value = SPACE_SEND[rig] ?? 0.4;
      gain.connect(send);
      send.connect(this.space.wet);
      inst.setSpatial({ layout: SpatialLayout.Stereo });
      await inst.whenReady();
      const suite = StillnessSession.SUITE_RIG[rig];
      const lyra = StillnessSession.LYRA_RIG[rig];
      let presetId = rig as string;
      if (suite) {
        // The schola alternates between two choirs and two chant traditions across sessions.
        const alt = (this.seed >>> 3) & 1;
        presetId = rig === 'choir' && alt ? 'cantus-polyphonic-vespers' : rig === 'chant' && alt ? 'cantus-hildegard-abbey' : suite;
        const state = this.session.at(this.elapsed);
        inst.setParams(velaSessionSetup(state.depth));
        inst.setParams(velaDriftSetup());
        const found = findSuitePreset(presetId);
        if (found) inst.setParams(Object.entries(found.preset.params).map(([id, v]) => [Number(id), v] as [number, number]));
        // The sung voices bloom in rather than speak; struck bowls keep their onset.
        if (rig === 'choir' || rig === 'chant' || rig === 'ison' || rig === 'ney') inst.setParams([[M.SWELL, 0.5], [V.MIX, 0]]);
        else inst.setParams([[V.MIX, 0.15]]);
      } else if (lyra) {
        presetId = lyra;
        applyLyraPatch(inst, lyraPatchFor(lyra));
      } else if (rig === 'strings') {
        // A string quartet: four real parts for the chorale, not a film pad.
        const preset = presetsForOrchestra('arco').find((p) => p.id === 'arco-string-quartet') ?? presetsForOrchestra('arco')[0];
        presetId = preset.id;
        applyOrchestraPatch(inst, newOrchestraPatch('arco', preset));
      } else if (rig === 'pluck') {
        applyPatch(inst, meditationPluck());
        inst.setParams([[V.MIX, 0]]);
      } else if (rig === 'drum') {
        const ids = ['bendir-atlas-gut', 'ocean-frame-brush', 'sufi-gut-bendir-16'];
        const preset = SOMA_PRESETS.find((p) => p.id === ids[(this.seed >>> 5) % ids.length]) ?? SOMA_PRESETS[0];
        presetId = preset.id;
        this.drumHome = preset.defaultNote || 50;
        applySomaPatch(inst, newSomaPatch(preset));
      } else if (rig === 'bass') {
        const preset = findBajoPreset((this.seed >>> 7) & 1 ? 'fretless-glass' : 'bowed-contrabass') ?? findBajoPreset('bowed-contrabass');
        presetId = preset?.id ?? 'bass';
        if (preset) applyBajoPatch(inst, newBajoPatch(preset));
      }
      layer = { inst, gain, presetId, held: [], target: this.rigLevel(rig), lastParams: new Map() };
      this.rigs.set(rig, layer);
      this.rigLastUse.set(rig, this.elapsed);
    } catch (e) {
      console.warn('[stillness] hymnal rig unavailable', rig, e);
    } finally {
      this.rigPending.delete(rig);
    }
    if (!this.running && this.startedAt !== 0 && layer) {
      layer.inst.dispose(); layer.gain.disconnect(); this.rigs.delete(rig);
    }
  }

  /** Release a rig nobody needs: fade, then free its worklet. */
  private releaseRig(rig: RigId): void {
    const l = this.rigs.get(rig);
    if (!l) return;
    this.rigs.delete(rig);
    l.inst.allNotesOff(false);
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.8);
    window.setTimeout(() => { l.inst.dispose(); l.gain.disconnect(); }, 5000);
  }

  /**
   * Schedule the hymnal's notes, pre-warm the next section's players ~10 s ahead, and release any
   * player that has been idle 20 s with nothing coming — so only the few instruments a section uses
   * are ever running, which is what keeps a rich stack inside the audio thread's budget.
   */
  private tickHymnal(t: number): void {
    const score = this.hymn!;
    if (t - this.lastRigSweep >= 1) {
      this.lastRigSweep = t;
      const soon = score.rigsAround(t, 10);
      for (const rig of soon) void this.ensureRig(rig);
      for (const [rig] of this.rigs) {
        if (soon.has(rig)) continue;
        if (t - (this.rigLastUse.get(rig) ?? 0) > 6) this.releaseRig(rig);   // free the audio thread quickly
      }
      for (const [rig, l] of this.rigs) this.setLevel(l, this.rigLevel(rig));
      this.mixPass(t);
    }
    while (this.nextHymn < score.events.length) {
      const e = score.events[this.nextHymn];
      if (e.at > t + LOOKAHEAD_SEC) break;
      this.nextHymn++;
      if (e.at < t - 0.25) continue;                         // never catch up in a burst
      const layer = this.rigs.get(e.rig);
      if (!layer) continue;                                   // still loading, or this device skips it
      this.rigLastUse.set(e.rig, e.at + e.holdSec);
      // Drums sit at their own pitch, not the key's: undo the inflection transpose for them.
      let note = e.rig === 'drum' ? this.drumHome + e.note - (this.inflect?.transpose ?? 0) : e.note;
      // The key transpose comes after the score: keep the sounding pitch under the rig's ceiling too.
      if (e.rig !== 'drum') while (this.tp(note) > HYMN_CEILING[e.rig]) note -= 12;
      this.voice(layer, note, e.velocity, e.pan, e.holdSec, e.at - t);
    }
  }

  /**
   * The Music Council's pass on the hymnal bus: meter it every second (the integrated loudness needs
   * a steady read), and every ~40 s turn the frame into the council's measurements, take its local,
   * measurement-grounded advice, and apply the safe part of it (hymnalMix.ts).
   */
  private mixPass(t: number): void {
    if (!this.space) return;
    try {
      this.meter ??= new MeterAnalyser(this.ctx, this.space.bus);
      this.lastFrame = this.meter.read();
    } catch { return; }
    if (t < this.nextMixPass || !this.lastFrame || this.lastFrame.silent) return;
    this.nextMixPass = t + 40;
    const measured = frameToMeasured(this.lastFrame);
    const space = this.space;
    // Lazy: the council's module also carries the cloud deliberation, which the runner never needs up front.
    void import('../../melos/council/musicCouncilService').then(({ localAdvice }) => {
      if (this.space !== space) return;
      const d = localAdvice({ ask: 'Balance a quiet sacred/meditation stream: even, warm, never bright.', genre: 'classical' }, measured);
      const moves = planMixMoves(d, (f) => space.bandGain(f), space.trimDb());
      for (const m of moves) {
        if (m.freq != null && m.gainDb != null) space.setBand(m.freq, m.gainDb);
        if (m.trimDb != null) space.setTrim(m.trimDb);
        this.mixTalk.push({ at: t, kind: 'council', who: m.who, text: m.text });
      }
      if (this.mixTalk.length > 40) this.mixTalk.splice(0, this.mixTalk.length - 40);
    }).catch(() => { /* the council is optional; the hymnal plays on */ });
  }

  /** Everything said in the room so far: the composer, the band, both councils. */
  get talk(): TalkLine[] {
    const now = this.elapsed + 0.5;
    const scoreTalk = this.endlessScore?.talk.filter((l) => l.at <= now) ?? [];
    const band = this.hymn?.talk.filter((l) => l.at <= now) ?? [];
    return [...scoreTalk, ...band, ...this.mixTalk].sort((a, b) => a.at - b.at);
  }

  /** The hymnal bus's last meter frame (lab and admin readouts). */
  get hymnalMeter(): MeterFrame | null { return this.lastFrame; }

  /** Live telemetry from the zero-dropout Web Worker score renderer. */
  get streamTelemetry(): ScoreStreamTelemetry | null { return this.scoreStream?.telemetry ?? null; }

  /** The composed long-form score (movements, active Chora rigs, daypart, talk) for lab & admin UIs. */
  get score(): EndlessScore | null { return this.endlessScore; }

  /** What the channel score is playing now, for the guide and the admin panel. */
  get nowPlaying(): string | null {
    return this.endlessScore?.movementAt(this.elapsed)?.label ?? this.hymn?.sectionAt(this.elapsed)?.label ?? null;
  }

  /** Voice one note on a layer, `delaySec` from now, releasing after `durationSec`. */
  private voice(
    layer: Layer, note: number, velocity: number, pan: number, durationSec: number, delaySec: number,
  ): void {
    const when = this.ctx.currentTime + Math.max(0, delaySec);
    layer.inst.setSpatial({
      position: this.headset
        ? spatialPlacement(pan, this.sampler.uniforms().uDepth)
        : [pan, 0.2, -1],
    });
    const voiceId = layer.inst.noteOn(this.tp(note), velocity, when, this.ctx.currentTime, this.ctx.sampleRate);
    // Note-off does not silence a modal voice — it lifts the exciter, and the body rings on. So
    // the duration here is how long energy is fed in, not how long the note lasts.
    window.setTimeout(() => {
      try { layer.inst.noteOff(voiceId, true); } catch { /* disposed mid-session */ }
    }, (Math.max(0, delaySec) + durationSec) * 1000);
  }

  private finish(): void {
    // Never cut. The last voices ring out on their own — an envelope fade here would flatten the
    // one thing the instruments exist to do.
    this.running = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const layer of this.layers.values()) layer.inst.allNotesOff(false);
    this.pulse?.inst.allNotesOff(false);
    this.melody?.inst.allNotesOff(false);
    this.seq?.inst.allNotesOff(false);
    this.strings?.inst.allNotesOff(false);
    for (const rig of this.rigs.values()) rig.inst.allNotesOff(false);
    this.scoreStream?.dispose(false);
    this.scoreStream = null;
    this.onEnded?.();
  }

  /** Stop and release everything. `hard` also flushes each Veil's tail. */
  dispose(hard = false): void {
    this.running = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.scoreStream?.dispose(hard);
    this.scoreStream = null;
    for (const layer of this.layers.values()) {
      layer.inst.allNotesOff(hard);
      if (hard) {
        layer.inst.dispose();
        layer.gain.disconnect();
      } else {
        // Let the tails finish before tearing the nodes down.
        // Faster fade + earlier teardown (was 1.5 / 6 s): at an arc handoff both sessions' worklets
        // run at once, so shrinking this overlap is what keeps the boundary from underrunning. By
        // 3 s the fade is ~-30 dB — inaudible — so the tail is not lost, the CPU is just freed.
        layer.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.38);
        const l = layer;
        window.setTimeout(() => { l.inst.dispose(); l.gain.disconnect(); this.trim?.disconnect(); }, 1400);
      }
    }
    // The pulse (kick), melody (also the pad chord) and seq (arp + bass) ride the same teardown.
    for (const extra of [this.pulse, this.melody, this.seq, this.strings, this.harp, this.piano, ...this.rigs.values()]) {
      if (!extra) continue;
      extra.inst.allNotesOff(hard);
      if (hard) {
        extra.inst.dispose();
        extra.gain.disconnect();
      } else {
        extra.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.38);
        window.setTimeout(() => { extra.inst.dispose(); extra.gain.disconnect(); }, 1400);
      }
    }
    this.pulse = null;
    this.melody = null;
    this.seq = null;
    this.strings = null;
    this.harp = null;
    this.piano = null;
    this.rigs.clear();
    this.meter?.dispose();
    this.meter = null;
    this.space?.dispose();
    this.space = null;
    if (hard) this.trim?.disconnect();
    this.layers.clear();
  }

  /**
   * The state this session will be in at a future moment.
   *
   * This is what makes the channel's handoff possible: a device rendering its own unique burst
   * can compute exactly where the shared stream will be at the crossfade second and steer toward
   * it — so the fade happens between two things already in the same breath phase, at the same
   * depth, at the same brightness.
   */
  stateAt(absoluteElapsedSec: number): SessionState {
    return this.session.at(absoluteElapsedSec);
  }
}
