import { directSession, type SoundDecision } from './composer/soundDirection';
// Pulse 8.3 — Full Procedural EDM Track Composer.
//
// Takes a deterministic `TrackPlan` (or standalone seed + styleId) plus optional per-device
// Listener-Unique parameters, and generates a complete, multi-section, release-ready EDM score:
//   • Real harmonic progression drawn from Plajah's Chora chord/progression library
//   • 5 Plajah synth seats (BAJO, ONDA, AURA, VOLTA, LYRA, VELA) + 13-voice key-tuned MEKA kit
//   • Procedural Basslines, Voice-Led Chords, Antecedent-Consequent Leads, Counter-Melodies & Pads
//   • Listener-Unique Personal Section ("Only on this screen") seamlessly locked to the shared clock
//   • Macro Automation Lanes (filter cutoff, resonance, master DJ HP/LP sweeps) & Festival FX
//   • Fact-grounded Nova Sinclair & VYRA broadcast captions (never over a drop)

import { klasmaChannelStereo, pulseBassFor } from '../fast/channelBass';
import { pulseGuitarsFor } from '../fast/channelGuitar';
import { designSpace } from './spaceDesign';
import { applyMomentBand } from './moments/bandTreatment';
import { pcName } from '../melos/theory';
import {
  EDM_ERA_LINEAGES,
  EDM_PRESET_VAULT,
  selectMixEngineer,
  type EdmEraLineage,
  type MixEngineerProfile,
  type VaultPresetOption,
} from '../melos/council/edmKnowledge';
import {
  composeBarBass,
  composeBarDrums,
  composeBarHarmony,
  composeBarLead,
  composeSectionAutomationAndFx,
  fnv1a,
  generateTrackMotif,
  mulberry32,
  type PulseAutoPoint,
  type PulseAutoTarget,
  type PulseDrumHit,
  type PulseFxEvent,
  type PulseNoteEvent,
  type PulseSeatId,
  type PulseSectionKind,
} from './algorithms';
import {
  buildStyleProgressionPool,
  toCamelot,
  type CamelotKey,
  type PulseProgression,
} from './harmony';
import { buildPulseKit, kickTuneHzForPc, type PulseKit } from './pulseKit';
import { hookFamilyFor, writeHook, type CriticReport } from './composer/hookWriter';
import { writeSongBassline } from './composer/bassComposer';
import { resolveBandGroove } from './composer/bandGroove';
import { castSession, type PulseSession } from './composer/choraSession';
import { applyHumanPerformance } from './composer/humanPerformance';
import { applyScoreNotationPass } from './composer/scoreNotation';
import { arrangeTrack, type ArrangedTrack } from './composer/arranger';
import { poolForScale } from './composer/progressionWriter';
import { planSongHarmony, planVocalSong, type VocalPlacement, type VocalSongInput } from './composer/songHarmony';
import { developLeads } from './composer/leadDevelopment';
import { phraseDrums } from './composer/drumPhrasing';
import type { PulseTaste } from './taste';
import { applyDares, chooseDares, type Character } from './composer/dares';
import { applyBoothRole } from './djCouncil';
import { reviewAndRevise, stampReview, type SongReview } from './composer/review';
import { conveneCouncil, councilProgression, hookTasteOf, councilGrammar, councilPolish, councilCredit, type CouncilMode, type CouncilSession } from './composer/councilRoom';
import { grammarFor } from './composer/grammars';
import { hatLife } from './composer/hatLife';
import { lockLegacyGroove } from './composer/grooveLock';
import { drawSongIdentity, familyOf, type SongIdentity } from './composer/songIdentity';
import { applyDrumIdentity } from './composer/drumIdentity';
import { applyCompStyles } from './composer/compStyles';
import { applyBreakdownBeds, toJazzChord } from './composer/breakdownBeds';
import { applyArcs, type ArcReport } from './composer/arcs';
import { arrangeSamples } from './composer/sampleArranger';
import { castChairs, type CastDeps, type CastReport } from './composer/chairCasting';
import { castSongForm, formSummary, producerGrammar, type FormStep } from './composer/producers';
import { FX_ENSEMBLES, INSTRUMENT_ENSEMBLES, macroParams } from '../melos/instruments/modular/ensembles';
import { rigPresets } from '../melos/beats/fx/rigPresets';
import { sampleLibrary } from './samples';
import type { PulseSampleEvent } from './samplePlayback';
import { shapePhraseDynamics } from './playerExpression';
import type { Dialect } from '../jazz/vocab';
import {
  applyShuffle, chooseGuests, chooseInfluences, influenceCredit, influenceDrums, influenceFeel, influenceFx,
  influenceScale, performGuests, seatInfluences, type InfluenceId,
} from './composer/influences';
import type { PulseTransitionType, TrackPlan } from './schedule';
import {
  pulseStyleById,
  type PulseSceneId,
  type PulseStyleDef,
  type PulseStyleId,
  type SeatRecipe,
} from './styles';
import {
  composeUniqueMomentSection,
  hookBefore,
  planUniqueMoment,
  type RecentMoments,
  type UniqueMomentSpec,
  type UniqueShape,
  UNIQUE_MIN_BARS,
} from './uniqueMoment';

export interface PulseSectionSpan {
  section: PulseSectionKind;
  label: string;
  startBar: number;
  bars: number;
  energyStart: number;
  energyEnd: number;
  scene: PulseSceneId;
  /** True when this section is composed exclusively for the listener's device. */
  isUnique: boolean;
}

export interface PulseCaption {
  beat: number;
  len: number;
  who: 'Nova' | 'VYRA' | 'Pulse';
  text: string;
  /** Optional subtle visual register ('unique' for Sola-style personal moment lines). */
  kind?: 'host' | 'vyra' | 'unique';
}

export interface PulseTrack {
  seed: number;
  title: string;
  style: PulseStyleDef;
  bpm: number;
  keyPc: number;
  scaleId: string;
  keyName: string;
  camelot: CamelotKey;
  kickHz: number;
  isVyraSet: boolean;
  transitionIn: PulseTransitionType;
  progression: PulseProgression;
  kit: PulseKit;
  /** Resolved seats for this track (rotated across Plajah Pro Preset Vault + Listener-Unique soloist). */
  seats: Record<PulseSeatId, SeatRecipe>;
  /** Distinct studio mix & mastering engineer hired for this track (6 distinct sound signatures). */
  mixEngineer: MixEngineerProfile;
  /** Chart decade / production lineage informing this track's aesthetic. */
  eraLineage: EdmEraLineage;
  sections: PulseSectionSpan[];
  bars: number;
  hits: PulseDrumHit[];
  notes: PulseNoteEvent[];
  automation: PulseAutoPoint[];
  fx: PulseFxEvent[];
  kicks: number[];
  captions: PulseCaption[];
  creditsLine: string;
  uniqueMoment: UniqueMomentSpec | null;
  /** How the critic rated the chosen hook (also the hook's freshness fingerprint). */
  hookReport: (CriticReport & { form: string; family: string; fingerprint: string }) | null;
  /** The listening room's review of the finished song (composer/review.ts); absent when skipped. */
  review?: SongReview;
  /** Which arranger built the track: a genre grammar id, or 'legacy'. */
  arrangement: string;
  /** The council room that produced this song: lead producer, every seat's weight, the levers and what changed. */
  council: CouncilSession;
  /** The other music inside this song (funk, reggaeton, maqam colour …) and how it was felt. */
  influences: InfluenceId[];
  /** Chora Session Band players who sat in. */
  guests: Array<{ id: string; name: string; instrument: string; persona: string; kind: 'melodic' | 'percussion'; influence: InfluenceId }>;
  /** The feel: 16th swing the drums used and the 8th shuffle (0 = straight). */
  feel: { swing16: number; swing8: number };
  /** How far this song goes (edge 0 polite … 1 wild) and the dares the room took. */
  character: Character;
  /** Sung sections of a vocal song (empty for instrumentals): the player plays the stem slice there. */
  session?: PulseSession;
  soundDecisions?: SoundDecision[];
  vocalist?: VocalSongInput['vocalist'];
  vocal: VocalPlacement[];
  /** The taste snapshot day this song was composed with, or null (no votes used). */
  tasteDay: string | null;
  /** This song's own drums, comping, breakdown, keys and arcs (composer/songIdentity.ts); null = off. */
  identity?: (SongIdentity & { arcs: ArcReport | null; bed: string | null; compBars: number; cast?: CastReport | null }) | null;
  /** The artist whose record this is (composer/producers.ts): the structure, the section treatments
   *  and the fills are theirs; the Producer Council shapes the sound, the booth books them. */
  artist?: { id: string; name: string; approach: string } | null;
  /** Sung phrases and designed FX from the sample library (composer/sampleArranger.ts). */
  samples?: PulseSampleEvent[];
  /** The drum kit this song plays (identity's borrowed hats/snare/clap); falls back to style.kit. */
  kitSpec?: PulseStyleDef['kit'];
}

const TITLE_ADJ = [
  'Afterglow', 'Velvet', 'Cyan', 'Suborbital', 'Glass', 'Night', 'Ultraviolet', 'Electric',
  'Neon', 'Midnight', 'Amber', 'Parallel', 'Crystal', 'Solar', 'Kinetic', 'Chrome',
  'Signal', 'Horizon', 'Prism', 'Mirage', 'Cobalt', 'Indigo', 'Monolith', 'Aether',
];
const TITLE_NOUN = [
  'Protocol', 'Engine', 'Concourse', 'Theory', 'Arcade', 'Circuit', 'Meridian', 'Drift',
  'Voltage', 'Current', 'Cascade', 'Vector', 'Frequency', 'Pulse', 'Mirage', 'Telemetry',
  'Transit', 'Labyrinth', 'Solstice', 'Aperture', 'Echo', 'Overdrive', 'Nocturne', 'Skyline',
];

function trackTitleFor(seed: number, isVyra: boolean): string {
  const h = fnv1a(`pulse:title:${seed >>> 0}`);
  const a = TITLE_ADJ[h % TITLE_ADJ.length];
  const b = TITLE_NOUN[(h >>> 8) % TITLE_NOUN.length];
  return isVyra ? `VYRA — ${a} ${b}` : `${a} ${b}`;
}

interface RawFormStep {
  section: PulseSectionKind;
  label: string;
  bars: number;
  e0: number;
  e1: number;
  /** The listener's own section ("only yours"). */
  unique?: boolean;
}

/** The producer's skeleton as the bar-by-bar composer's form, with the listener's section in the
 *  slot the producer left for it (the first breakdown, at least UNIQUE_MIN_BARS long either way, so
 *  every device shares the same bars). */
function formFromSteps(steps: FormStep[], includeUnique: boolean, shape: UniqueShape = 'breakdown'): RawFormStep[] {
  const out: RawFormStep[] = steps.map((s) => ({ section: s.kind, label: s.label ?? s.kind, bars: s.bars, e0: s.energy[0], e1: s.energy[1] }));
  if (!includeUnique) return out;
  const mid = steps.findIndex((s) => s.mid);
  const last = out.map((s) => s.section).lastIndexOf('drop');
  if (shape === 'chorus' && last >= 0 && out[last].bars >= UNIQUE_MIN_BARS) {
    out[last] = { ...out[last], label: 'only yours · chorus', unique: true };
  } else if (mid >= 0 && shape === 'verse') {
    out[mid] = { section: 'groove', label: 'only yours · verse', bars: out[mid].bars, e0: 0.58, e1: 0.74, unique: true };
  } else if (mid >= 0) {
    out[mid] = { ...out[mid], section: 'unique', label: 'only yours', unique: true };
  }
  return out;
}

/**
 * Build a DJ-friendly section structure summing to `targetBars` (always a multiple of 8).
 * Places the Listener-Unique section seamlessly between Drop 1 and Build 2 so both shared drops
 * stay aligned to the broadcast clock while the heart of the track belongs exclusively to this screen!
 */
function buildTrackForm(
  style: PulseStyleDef,
  targetBars: number,
  includeUnique: boolean,
  uniqueShape: UniqueShape = 'breakdown',
): RawFormStep[] {
  const midIsYours = includeUnique && uniqueShape === 'breakdown';
  const midKind: PulseSectionKind = midIsYours ? 'unique' : 'breakdown';
  const midLabel = midIsYours ? 'only yours' : 'breakdown';

  // Base 80-bar canonical club/festival shape (all multiples of 4/8)
  let base: RawFormStep[];
  if (style.form === 'anthem') {
    base = [
      { section: 'intro', label: 'intro', bars: 8, e0: 0.28, e1: 0.44 },
      { section: 'build', label: 'build 1', bars: 8, e0: 0.50, e1: 0.94 },
      { section: 'drop', label: 'drop 1', bars: 16, e0: 0.96, e1: 1.00 },
      { section: midKind, label: midLabel, bars: 12, e0: 0.30, e1: 0.48 },
      { section: 'build', label: 'build 2', bars: 4, e0: 0.56, e1: 0.98 },
      { section: 'drop', label: 'drop 2', bars: 24, e0: 1.00, e1: 1.00 },
      { section: 'outro', label: 'outro', bars: 8, e0: 0.46, e1: 0.22 },
    ];
  } else if (style.form === 'roller') {
    base = [
      { section: 'intro', label: 'intro', bars: 8, e0: 0.30, e1: 0.48 },
      { section: 'build', label: 'roll in', bars: 8, e0: 0.52, e1: 0.88 },
      { section: 'drop', label: 'roller 1', bars: 24, e0: 0.90, e1: 0.94 },
      { section: midKind, label: midLabel, bars: 8, e0: 0.28, e1: 0.45 },
      { section: 'build', label: 'lift', bars: 4, e0: 0.54, e1: 0.92 },
      { section: 'drop', label: 'roller 2', bars: 20, e0: 0.95, e1: 0.96 },
      { section: 'outro', label: 'outro', bars: 8, e0: 0.45, e1: 0.22 },
    ];
  } else if (style.form === 'hypnotic') {
    base = [
      { section: 'intro', label: 'intro', bars: 8, e0: 0.32, e1: 0.48 },
      { section: 'groove', label: 'lock', bars: 16, e0: 0.58, e1: 0.72 },
      { section: 'build', label: 'tension', bars: 8, e0: 0.65, e1: 0.96 },
      { section: 'drop', label: 'peak 1', bars: 16, e0: 0.96, e1: 1.00 },
      { section: midKind, label: midLabel, bars: 8, e0: 0.32, e1: 0.50 },
      { section: 'drop', label: 'peak 2', bars: 16, e0: 1.00, e1: 1.00 },
      { section: 'outro', label: 'outro', bars: 8, e0: 0.48, e1: 0.24 },
    ];
  } else if (style.form === 'halftime') {
    // High-drama festival Dubstep / Future Bass arc: atmospheric intro -> 8-bar tension build 1
    // -> explosive 16-bar Drop 1 -> intimate Flute/Unique breakdown -> intense 8-bar Build 2
    // -> monstrous 24-bar Drop 2 switch-up -> clean DJ outro!
    base = [
      { section: 'intro', label: 'intro', bars: 8, e0: 0.24, e1: 0.42 },
      { section: 'build', label: 'build 1', bars: 8, e0: 0.50, e1: 0.98 },
      { section: 'drop', label: 'drop 1', bars: 16, e0: 0.98, e1: 1.00 },
      { section: midKind, label: midLabel, bars: 8, e0: 0.26, e1: 0.46 },
      { section: 'build', label: 'build 2', bars: 8, e0: 0.54, e1: 1.00 },
      { section: 'drop', label: 'drop 2', bars: 24, e0: 1.00, e1: 1.00 },
      { section: 'outro', label: 'outro', bars: 8, e0: 0.46, e1: 0.20 },
    ];
  } else {
    // 'club' (House, Tech House, UKG, Amapiano, Booty Bass 808)
    base = [
      { section: 'intro', label: 'intro', bars: 8, e0: 0.26, e1: 0.42 },
      { section: 'groove', label: 'groove', bars: 8, e0: 0.54, e1: 0.68 },
      { section: 'build', label: 'build 1', bars: 8, e0: 0.58, e1: 0.98 },
      { section: 'drop', label: 'drop 1', bars: 16, e0: 0.96, e1: 1.00 },
      { section: midKind, label: midLabel, bars: 8, e0: 0.28, e1: 0.46 },
      { section: 'build', label: 'build 2', bars: 8, e0: 0.54, e1: 1.00 },
      { section: 'drop', label: 'drop 2', bars: 16, e0: 1.00, e1: 1.00 },
      { section: 'outro', label: 'outro', bars: 8, e0: 0.44, e1: 0.20 },
    ];
  }

  // The listener's section: at least UNIQUE_MIN_BARS — the breakdown, a whole verse in its place,
  // or the whole last drop as a chorus.
  // The layout never depends on the shape (every device shares the same bars for the shared
  // sections): the middle slot is at least UNIQUE_MIN_BARS whenever uniqueness is on.
  const mid = base.findIndex((s) => s.section === midKind);
  if (includeUnique) base[mid] = { ...base[mid], bars: Math.max(base[mid].bars, UNIQUE_MIN_BARS), unique: uniqueShape === 'breakdown' };

  // Adjust bar counts in 8-bar chunks to match `targetBars` cleanly
  let sum = base.reduce((s, x) => s + x.bars, 0);
  const dropIndices = base.map((s, i) => (s.section === 'drop' ? i : -1)).filter((i) => i >= 0);
  let cursor = 0;
  while (sum < targetBars) {
    const idx = dropIndices[cursor % dropIndices.length] ?? 0;
    const add = Math.min(8, targetBars - sum);
    base[idx].bars += add;
    sum += add;
    cursor++;
  }
  while (sum > targetBars) {
    // Never shrink the listener's section below its minimum.
    const longest = base.reduce((best, cur, i) => {
      const room = (s: RawFormStep) => s.bars - (s.unique ? UNIQUE_MIN_BARS : 8);
      return room(cur) > room(base[best]) ? i : best;
    }, 0);
    const room = base[longest].bars - (base[longest].unique ? UNIQUE_MIN_BARS : 8);
    if (room <= 0) break;
    const cut = Math.min(8, room, sum - targetBars);
    base[longest].bars -= cut;
    sum -= cut;
  }

  // Now the shape: which section is the listener's (bars stay as laid out above).
  if (includeUnique && uniqueShape === 'verse') {
    base[mid] = { section: 'groove', label: 'only yours · verse', bars: base[mid].bars, e0: 0.58, e1: 0.74, unique: true };
  } else if (includeUnique && uniqueShape === 'chorus') {
    const last = base.map((s) => s.section).lastIndexOf('drop');
    if (last >= 0 && base[last].bars >= UNIQUE_MIN_BARS) base[last] = { ...base[last], label: 'only yours · chorus', unique: true };
    else base[mid] = { ...base[mid], section: 'unique', label: 'only yours', unique: true };
  }
  return base;
}

function sceneForSection(style: PulseStyleDef, section: PulseSectionKind, seed: number): PulseSceneId {
  // The quiet and the private sections go hypnotic: the sacred mandala (most of the time).
  // Sometimes the sacred mandala, sometimes organic liquid plasma, now and then the old pair.
  if (section === 'unique') return ['mandala', 'plasma', 'mandala', 'bloom'][seed % 4] as PulseSceneId;
  if (section === 'breakdown') return (['mandala', 'plasma', 'mandala', style.scene === 'tunnel' ? 'shards' : 'bloom'] as PulseSceneId[])[seed % 4];
  if (section === 'drop') return style.scene;
  if (section === 'build') return 'tunnel';
  if (section === 'intro' || section === 'outro') return (['grid', 'waveform', 'plasma'] as PulseSceneId[])[seed % 3];
  // Grooves flow: a third of them on the plasma.
  return seed % 3 === 0 ? 'plasma' : style.scene;
}

export interface GeneratePulseTrackOptions {
  /** Persistent per-device seed (`deviceSeed()`). When set, unlocks Listener-Unique Sections! */
  deviceSeed?: number;
  /** Enable the embedded Listener-Unique section inside this track (default: true when deviceSeed is provided). */
  enableUniqueSection?: boolean;
  /** Ephemeral entropy salt (non-persisted) so the unique section is literally one-time-only. */
  ephemeralSalt?: number;
  /** Explicit override for unique section flag. */
  unrepeatable?: boolean;
  /** What this screen heard in its last few moments (forms and voice credits, newest first); the
   *  next moment steers away from them. Kept on the device only. */
  recentMoments?: RecentMoments;
  /**
   * 'written' (default): chord-aware hook + varied progression chosen by the critic.
   * 'legacy': the pre-2026-12-04 composer (fixed hook library, single pool pick). Kept only for
   * A/B listening and the audit; never used on air.
   */
  composer?: 'written' | 'legacy';
  /**
   * The council room (composer/councilRoom.ts): 'full' (default) = Producer Council with the Composer
   * Council at a lighter vote, 'producers' = producers only, 'off' = no council (A/B baseline).
   * The legacy composer always runs without a council.
   */
  council?: CouncilMode;
  /** false = the council plays it safe (no dares); for A/B listening. */
  dares?: boolean;
  /** Listener taste from thumbs up / down (services/pulse/taste.ts); every screen passes the same
   *  day's snapshot, so shared sections stay shared. */
  taste?: PulseTaste | null;
  /** false = skip the listening room (composer/review.ts): no review, no revision. For A/B and tests. */
  review?: boolean;
  /** false = no song identity (genre-default drums, comping and breakdown); for A/B listening. */
  identity?: boolean;
  /** false = no library samples (A/B). */
  samples?: boolean;
  /** false = the style's old form template instead of the artist's structure (A/B). */
  producers?: boolean;
  /** false = the old whole-song loop of one progression (A/B for composer/songHarmony.ts). */
  songHarmony?: boolean;
  /** A sung song (services/singer/pulseSongMusic.ts): its charts drive the harmony and its stem
   *  sections are placed in the form (track.vocal). Plan bpm/key must already be the song's. */
  vocalSong?: VocalSongInput;
  /** Set by the listening room only: a revision rewrites the hook or re-picks the progression on a
   *  derived seed, leaving the rest of the song as it was. */
  revision?: PulseRevision;
}

export interface PulseRevision {
  hookSalt?: number;
  progressionSalt?: number;
  bassSalt?: number;
}

/** Convenience builder when generating a standalone track (e.g. Lab genre pick or private fork). */
export function makeStandalonePlan(opts: {
  seed: number;
  styleId: PulseStyleId;
  bpm?: number;
  keyPc?: number;
  bars?: number;
  isVyraSet?: boolean;
  producer?: string;
}): TrackPlan {
  const style = pulseStyleById(opts.styleId);
  const r = mulberry32(opts.seed ^ 0x45d9f3b);
  const keyPc = opts.keyPc ?? style.tonics[Math.floor(r() * style.tonics.length)];
  const scaleId = style.scales[Math.floor(r() * style.scales.length)];
  const bpm = opts.bpm ?? Math.round(style.bpm[0] + r() * (style.bpm[1] - style.bpm[0]));
  const bars = opts.bars ?? (bpm >= 165 ? 96 : 80);
  return {
    index: 0,
    seed: opts.seed >>> 0,
    styleId: style.id,
    bpm,
    keyPc,
    scaleId,
    camelot: toCamelot(keyPc, scaleId),
    bars,
    startSec: 0,
    durationSec: (bars * 4 * 60) / bpm,
    targetEnergy: 0.85,
    transitionIn: 'blend',
    isVyraSet: opts.isVyraSet ?? style.id === 'vyra-melodic',
    ...(opts.producer ? { producer: opts.producer } : {}),
  };
}

/**
 * Compose a complete, deterministic, broadcast-ready Pulse 8.3 track on Plajah's Chora music stack,
 * then send it through the listening room (composer/review.ts): the finished song is scored, and
 * the lead producer's notes can send the hook or the progression back for one rewrite.
 */
export function generatePulseTrack(
  plan: TrackPlan,
  opts: GeneratePulseTrackOptions = {},
): PulseTrack {
  if (opts.composer === 'legacy' || opts.council === 'off') return composePulseTrack(plan, opts);
  const finish = (track: PulseTrack, source?: PulseTrack) => opts.vocalSong || opts.identity === false ? track : directSession(track, source);
  if (opts.review === false) return finish(composePulseTrack(plan, opts));
  // The room always listens to the shared song (no listener's own section), so every screen makes
  // the same decision; a personal copy is then composed with that decision.
  const { deviceSeed, enableUniqueSection, ephemeralSalt, unrepeatable, ...shared } = opts;
  void enableUniqueSection; void ephemeralSalt; void unrepeatable;
  const sharedSong = reviewAndRevise((revision) => composePulseTrack(plan, revision ? { ...shared, revision } : shared), plan.seed, opts.taste);
  finish(sharedSong);
  if (deviceSeed === undefined) return sharedSong;
  const review = sharedSong.review!;
  return finish(stampReview(composePulseTrack(plan, { ...opts, revision: review.revision }), review), sharedSong);
}

/** One pass of the composer, no review. */
export function composePulseTrack(
  plan: TrackPlan,
  opts: GeneratePulseTrackOptions = {},
): PulseTrack {
  // A shallow copy: the influences can add swing to this song without touching the shared style.
  const style = { ...pulseStyleById(plan.styleId) };
  const r = mulberry32(plan.seed);
  const kickHz = kickTuneHzForPc(plan.keyPc, style.kit.kick === 'dnb');
  const kit = buildPulseKit(plan.keyPc, style.kit);

  // Pull progressions directly from Plajah's Chora Direct StylePacks + theory/progressionRepo!
  // Only loops whose tonic fits the song's scale (a major chart in a minor song clashes with the hook).
  const progPool = poolForScale(buildStyleProgressionPool({
    stylePackId: style.stylePackId,
    repoIds: style.repoProgressions,
    extraCharts: style.clubCharts,
    keyPc: plan.keyPc,
    colour: style.colour,
  }), plan.scaleId);
  const legacy = opts.composer === 'legacy';
  const legacyPick = r(); // drawn either way so everything composed after this stays on the same stream
  const council = conveneCouncil({ seed: plan.seed, bpm: plan.bpm, mode: legacy ? 'off' : opts.council ?? 'full', taste: opts.taste });
  // The rest of music comes in (genre lean × the room's taste), and Session Band players sit in.
  // Everything here hangs off the track seed, never the device, so shared sections stay shared.
  const influences = chooseInfluences(council, style.id, plan.seed, opts.taste);
  const feel = influenceFeel(influences);
  style.swing = Math.min(0.45, style.swing + feel.swing16);
  const guests = chooseGuests(influences, plan.seed, style.swing, feel.swing8, opts.taste);
  if (!legacy && !opts.vocalSong) {
    for (const g of guests) {
      if (g.recipe?.engine !== 'onda' || g.kind !== 'melodic') continue;
      const oud = g.recipe.preset === 'Pulse Phrygian Oud Arp';
      const dance = /riddim|grime|glitch|dubstep|neuro|hardstyle/.test(style.id);
      if ((oud && !/apex-ritual|footwork-ghettotech/.test(style.id)) || (dance && g.recipe.preset === 'Bloom Pluck')) {
        g.recipe = { ...g.recipe, preset: 'Warm Jazz Poly-Keys', delaySend: 0.025, verbSend: 0.08 };
      }
    }
  }
  seatInfluences(council, influences, guests);
  let progression = legacy
    ? progPool[Math.floor(legacyPick * progPool.length)]
    : councilProgression(council, { pool: progPool, keyPc: plan.keyPc, colour: style.colour, seed: (plan.seed ^ (opts.revision?.progressionSalt ?? 0)) >>> 0 });
  const motif = generateTrackMotif(style, plan.seed);
  // Write the hook against the real chords (best of N candidates, scored by the critic).
  const activeScaleId = influenceScale(influences, plan.scaleId) ?? plan.scaleId;
  if (!legacy) motif.hook = writeHook({
    family: hookFamilyFor(style.leadStyle, style.id),
    progression,
    barsPerChord: motif.producerArc.barsPerChord,
    keyPc: plan.keyPc,
    scaleId: activeScaleId,
    seed: (plan.seed ^ (opts.revision?.hookSalt ?? 0)) >>> 0,
    taste: hookTasteOf(council),
  });
  // Write ONE committed, music-theory-grounded 2-bar bassline per song (best of 16 candidates,
  // harmonized to the chords & checked against the hook so bass and melody converse cleanly).
  if (!legacy) motif.bass = writeSongBassline({
    style,
    progression,
    barsPerChord: motif.producerArc.barsPerChord,
    keyPc: plan.keyPc,
    scaleId: activeScaleId,
    seed: (plan.seed ^ (opts.revision?.bassSalt ?? 0)) >>> 0,
    hook: motif.hook,
  });

  const includeUnique = Boolean(opts.deviceSeed !== undefined && (opts.enableUniqueSection ?? true));
  const uniqueMoment = includeUnique
    ? planUniqueMoment({
        deviceSeed: opts.deviceSeed!,
        trackSeed: plan.seed,
        style,
        baseProgression: progression,
        keyPc: plan.keyPc,
        scaleId: activeScaleId,
        ephemeralSalt: opts.ephemeralSalt,
        unrepeatable: opts.unrepeatable,
        recent: opts.recentMoments,
      })
    : null;

  // Hire a distinct Mix & Mastering Engineer + rotate through Plajah's full Pro Synth Preset Vault!
  let mixEngineer = selectMixEngineer(style.id, plan.seed);
  const vault = EDM_PRESET_VAULT[style.id];
  const eraLineage =
    EDM_ERA_LINEAGES.find((e) => e.id === vault?.eraId) ?? EDM_ERA_LINEAGES[EDM_ERA_LINEAGES.length - 1];

  // Cohesive Curated Ensemble Selection across Plajah's full 16-engine Chora stack:
  // ~33% flagship ensemble lock, ~67% aligned genre-curated vault palettes where ONE shared
  // `paletteIdx` selects Bass + Harmony + Lead + Pad + Soloist together so every instrument belongs
  // on the SAME finished record (including "Discovered by Pulse" & Pro/Arp/Gated showcase kits) —
  // never Frankenstein-mixing unrelated seats!
  const useFlagship = (plan.seed % 3) === 0;
  const paletteIdx = (Math.imul(plan.seed ^ 0x27d4eb2d, 2654435761) >>> 0);
  const DYNAMIC_ENGINES = new Set(['klasma', 'gravis', 'fulgur', 'modular']);
  const pickCohesiveSeat = (
    base: SeatRecipe,
    pool: VaultPresetOption[] | undefined,
  ): SeatRecipe => {
    if (!pool?.length) return base;
    let chosen: VaultPresetOption | null = null;
    // The hour rotates the style's palettes (schedule.ts `palette`): slot 0 is the flagship ensemble.
    if (plan.palette !== undefined) {
      const slot = plan.palette % (pool.length + 1);
      if (slot === 0) return base;
      chosen = pool[slot - 1];
    } else {
      if (useFlagship) return base;
      chosen = pool[paletteIdx % pool.length];
    }
    const extraParams = chosen.engine === 'klasma' ? klasmaChannelStereo(chosen.preset) : undefined;
    const needsFallback = DYNAMIC_ENGINES.has(chosen.engine);
    return {
      ...base,
      engine: chosen.engine,
      preset: chosen.preset,
      credit: chosen.credit,
      level: base.level * (chosen.levelMul ?? 1),
      ...(needsFallback ? { fallback: base.fallback ?? base } : {}),
      ...(extraParams?.length ? { engineParams: extraParams } : {}),
    };
  };

  // The song's own identity (composer/songIdentity.ts), drawn from the shared seed.
  const identity = !legacy && opts.identity !== false ? drawSongIdentity(style, plan.seed, { harmonyStyle: style.harmonyStyle }) : null;

  const seats: Record<PulseSeatId, SeatRecipe> = {
    bass: pickCohesiveSeat(style.seats.bass, vault?.bass),
    harmony: pickCohesiveSeat(style.seats.harmony, vault?.harmony),
    lead: pickCohesiveSeat(style.seats.lead, vault?.lead),
    pad: pickCohesiveSeat(style.seats.pad, vault?.pad),
    unique: uniqueMoment?.soloist ?? pickCohesiveSeat(style.seats.uniqueSolo, vault?.uniqueSolo),
    guest: guests.find((g) => g.kind === 'melodic')?.recipe ?? { ...style.seats.lead, credit: '', level: 0 },
    keys: keysSeat(identity, style),
  };
  // The new basses (channelBass.ts): physical upright for jazz, KLASMA for bass music, GRAVIS for
  // played grooves — when the engine is in this build. Always keep a core static bass as fallback.
  const newBass = pulseBassFor(style.id, plan.seed);
  if (newBass) {
    const bassFallback = DYNAMIC_ENGINES.has(seats.bass.engine) ? (seats.bass.fallback ?? style.seats.bass) : seats.bass;
    seats.bass = {
      ...seats.bass,
      engine: newBass.engine,
      preset: newBass.preset,
      credit: newBass.credit,
      fallback: bassFallback,
      ...(newBass.params ? { engineParams: newBass.params } : {}),
    };
  }
  // FULGUR, the physical electric guitar, on the seats that were LYRA's guitar patches (channelGuitar.ts).
  // The listener's moment casts its own voice (moments/casting.ts).
  for (const g of pulseGuitarsFor(style.id, plan.seed)) {
    const key: PulseSeatId = g.seat === 'uniqueSolo' ? 'unique' : g.seat;
    if (g.seat === 'uniqueSolo' && uniqueMoment) continue; // the moment casts its own voice
    const guitarFallback = DYNAMIC_ENGINES.has(seats[key].engine) ? (seats[key].fallback ?? style.seats[g.seat]) : seats[key];
    seats[key] = { ...seats[key], engine: 'fulgur', preset: g.preset, credit: g.credit, fallback: guitarFallback };
  }
  // No dry patches where the genre lives on width and air: stereo inserts and real sends (spaceDesign.ts).
  Object.assign(seats, designSpace(seats, style));
  // Chora Modular on the pad chair, the Rig Rack where an amp is missing, a modular FX colour
  // (composer/chairCasting.ts). Off with the identity (A/B) and on the legacy composer.
  const cast = identity ? castChairs(style, seats, plan.seed, CAST_DEPS) : null;

  // The producer the booth booked writes the song's structure (composer/producers.ts); the legacy
  // composer and the A/B switch keep the style's old template.
  const cast0 = !legacy && opts.producers !== false ? castSongForm(plan, (style.mix ?? 'club') !== 'club') : null;
  const producer = cast0?.producer ?? null;
  const steps = cast0?.steps ?? null;
  if (producer && steps) council.changes.push({ what: formSummary(producer, steps), by: [] });
  const form = steps ? formFromSteps(steps, includeUnique, uniqueMoment?.shape) : buildTrackForm(style, plan.bars, includeUnique, uniqueMoment?.shape);
  const sections: PulseSectionSpan[] = [];
  const hits: PulseDrumHit[] = [];
  const notes: PulseNoteEvent[] = [];
  const automation: PulseAutoPoint[] = [];
  const fx: PulseFxEvent[] = [];
  const kicks: number[] = [];

  let bar = 0;
  let dropCount = 0;
  let prevVoicing: number[] | undefined;
  let prevPad: number[] | undefined;

  // Enable Drop-2 Emotional Callback on soulful/Global House/Melodic styles: the beloved Private Room
  // soloist floats back in over the final 8 bars of Drop 2 (while regular `lead` steps cleanly aside!)
  const allowDrop2Callback =
    Boolean(uniqueMoment) &&
    uniqueMoment?.shape !== 'chorus' && // the last drop is already theirs
    !motif.producerArc.dirtyBassFlavor &&
    style.id !== 'peak-techno' &&
    style.id !== 'chicago-acid';

  // Genres with a grammar are arranged phrase by phrase (composer/arranger.ts); the rest keep the
  // legacy bar-by-bar form below until they are ported.
  const baseGrammar = legacy ? undefined : grammarFor(style.id);
  // The booth's brief: the song's job in the hour and the energy the set wants here (djCouncil.ts).
  const formedGrammar = baseGrammar && producer && steps ? producerGrammar(baseGrammar, producer, steps, plan.seed) : baseGrammar;
  const booth = formedGrammar ? applyBoothRole(councilGrammar(council, formedGrammar), plan.role, plan.targetEnergy) : null;
  for (const what of booth?.changes ?? []) council.changes.push({ what: `Booth: ${what}`, by: [] });
  const councilled = booth?.grammar;
  const rawGrammarSwing16 = councilled ? Math.min(0.45, councilled.swing + feel.swing16) : undefined;
  const bandGroove = resolveBandGroove(style, rawGrammarSwing16, councilled?.swing8, feel.swing8);
  const grammar = councilled
    ? { ...councilled, swing: bandGroove.swing16, swing8: bandGroove.swing8 }
    : undefined;

  // The song's harmony, section by section (composer/songHarmony.ts): the drops keep the chords the
  // hook was written on, breakdowns leave home, builds pull back with a dominant, the last drop lifts.
  // Every seat reads chords from `progression`, so swapping in the whole-song map is enough. The
  // layout is the shared one (never the device's), so shared sections stay identical everywhere.
  let vocalPlacements: VocalPlacement[] = [];
  if (!legacy && opts.vocalSong) {
    const layout = grammar
      ? grammar.form.map((sec) => ({ section: sec.section, label: sec.label, bars: sec.phrases.reduce((a, ph) => a + ph.bars, 0) }))
      : form.map((step) => ({ section: step.section, label: step.label, bars: step.bars }));
    const sung = planVocalSong({ layout, song: opts.vocalSong, barsPerChord: motif.producerArc.barsPerChord, keyPc: plan.keyPc, home: progression });
    progression = sung.progression;
    vocalPlacements = sung.placements;
    motif.hook?.retarget(progression, motif.producerArc.barsPerChord);
    council.changes.push({ what: sung.summary, by: council.lead ? [council.lead.name] : [] });
  } else if (!legacy && opts.songHarmony !== false) {
    const layout = grammar
      ? grammar.form.map((sec) => ({ section: sec.section, label: sec.label, bars: sec.phrases.reduce((a, ph) => a + ph.bars, 0) }))
      : form.map((step) => ({ section: step.section, label: step.label, bars: step.bars }));
    const planned = planSongHarmony({
      home: progression,
      pool: progPool,
      layout,
      barsPerChord: motif.producerArc.barsPerChord,
      keyPc: plan.keyPc,
      scaleId: plan.scaleId,
      colour: style.colour,
      seed: plan.seed,
    });
    progression = planned.progression;
    motif.hook?.retarget(progression, motif.producerArc.barsPerChord);
    council.changes.push({ what: planned.summary, by: council.lead ? [council.lead.name] : [] });
  }
  // Follow the final song chart, which can change after the soloist is booked.
  if (uniqueMoment && !uniqueMoment.keyLift && (uniqueMoment.shape === 'chorus' ||
      uniqueMoment.form === 'call-response' || uniqueMoment.form === 'hook-echo')) {
    uniqueMoment.progression = { ...progression, chords: progression.chords.flatMap(c =>
      Array.from({ length: motif.producerArc.barsPerChord }, () => c)) };
  }
  let arranged: ArrangedTrack | null = null;
  if (grammar) {
    arranged = arrangeTrack({
      grammar,
      style,
      motif,
      seed: plan.seed,
      bars: plan.bars,
      keyPc: plan.keyPc,
      scaleId: plan.scaleId,
      kickHz,
      progression,
      uniqueMoment,
      allowDrop2Callback,
    });
    for (const sec of arranged.sections) {
      sections.push({
        ...sec,
        scene: sceneForSection(style, sec.section, plan.seed + sec.startBar),
        isUnique: sec.isUnique,
      });
    }
    hits.push(...arranged.hits);
    kicks.push(...arranged.kicks);
    notes.push(...arranged.notes);
    automation.push(...arranged.automation);
    fx.push(...arranged.fx);
    bar = arranged.layerMap.length;
  }

  for (const step of arranged ? [] : form) {
    if (step.section === 'drop') dropCount++;
    const isYours = Boolean(uniqueMoment) && (step.unique || step.section === 'unique');
    sections.push({
      section: step.section,
      label: step.label,
      startBar: bar,
      bars: step.bars,
      energyStart: step.e0,
      energyEnd: step.e1,
      scene: sceneForSection(style, step.section, plan.seed + bar),
      isUnique: isYours,
    });

    // Macro filter automation & ear-candy FX for this section
    const macro = composeSectionAutomationAndFx(
      style,
      step.section,
      bar,
      step.bars,
      dropCount,
      kickHz,
    );
    automation.push(...macro.automation);
    fx.push(...macro.fx);

    // If this is the Listener-Unique Section, weave the private soloist performance!
    if (isYours && uniqueMoment) {
      const uniquePerf = composeUniqueMomentSection({
        spec: uniqueMoment,
        style,
        startBar: bar,
        bars: step.bars,
        keyPc: plan.keyPc,
        scaleId: plan.scaleId,
        hook: hookBefore(notes, bar * 4),
      });
      notes.push(...uniquePerf.notes);
      hits.push(...uniquePerf.hits);
    }

    // Drop 2 Emotional Callback: bring back the Private Room soloist harmoniously for the final 8 bars!
    const hasDrop2Callback =
      allowDrop2Callback && !isYours && step.section === 'drop' && dropCount >= 2 && step.bars >= 16 && Boolean(uniqueMoment);
    const callbackStartOffset = hasDrop2Callback ? step.bars - 8 : step.bars + 1;
    if (hasDrop2Callback && uniqueMoment) {
      // Align callback chords 100% to Drop 2's progression (stretched by barsPerChord!) so every note is pure harmony!
      const bpc = motif.producerArc.barsPerChord;
      const alignedChords = Array.from({ length: 8 }, (_, i) => {
        const chordIdx = Math.floor((bar + callbackStartOffset + i) / bpc);
        return progression.chords[chordIdx % progression.chords.length];
      });
      const callbackPerf = composeUniqueMomentSection({
        spec: {
          ...uniqueMoment,
          progression: { ...progression, chords: alignedChords },
        },
        style,
        startBar: bar + callbackStartOffset,
        bars: 8,
        keyPc: plan.keyPc,
        scaleId: plan.scaleId,
        hook: hookBefore(notes, bar * 4),
        callback: true,
      });
      // Keep only the soloist notes (slightly tucked to glide cleanly over the beat — no duplicate breakdown shakers!)
      notes.push(...callbackPerf.notes.map((n) => ({ ...n, vel: Math.min(0.88, n.vel * 0.90) })));
    }

    const activeProg = isYours && uniqueMoment ? uniqueMoment.progression : progression;
    const barsPerChord = isYours ? 1 : motif.producerArc.barsPerChord;

    for (let b = 0; b < step.bars; b++, bar++) {
      const chordStep = Math.floor(bar / barsPerChord);
      const chord = activeProg.chords[chordStep % activeProg.chords.length];
      const nextChord = activeProg.chords[(chordStep + 1) % activeProg.chords.length];
      const frac = b / Math.max(1, step.bars - 1);
      const energy = step.e0 + (step.e1 - step.e0) * frac;

      const barCtx = {
        bar,
        barInSection: b,
        sectionBars: step.bars,
        section: step.section,
        dropNumber: dropCount,
        energy,
        chord,
        nextChord,
        keyPc: isYours && uniqueMoment ? (plan.keyPc + uniqueMoment.keyLift) % 12 : plan.keyPc,
        scaleId: plan.scaleId,
        swing: bandGroove.swing16,
        swing8: bandGroove.swing8,
      };

      const barDrums = composeBarDrums(style, motif, barCtx, r);
      hits.push(...barDrums.hits);
      kicks.push(...barDrums.kicks);

      notes.push(...composeBarBass(style, motif, barCtx, r));

      const barHarm = composeBarHarmony(style, motif, barCtx, prevVoicing, prevPad);
      notes.push(...barHarm.notes);
      prevVoicing = barHarm.voicing;
      prevPad = barHarm.padVoicing;

      // During Drop 2 Emotional Callback, regular `lead` steps completely aside so the soloist owns the air!
      // In the listener's verse or chorus the soloist is the lead.
      if (!(hasDrop2Callback && b >= callbackStartOffset) && !(isYours && step.section !== 'unique')) {
        notes.push(...composeBarLead(style, motif, barCtx, barHarm.voicing));
      }
    }
  }

  // The older genres (no grammar yet) wrote a fresh beat every bar; play each phrase's 2-bar loop
  // through the phrase instead, changing only on the 8-bar line (composer/grooveLock.ts).
  if (!legacy && !arranged) lockLegacyGroove(hits, kicks, sections, plan.seed);

  // The song's identity: its own drums, comping, breakdown and long arcs, on whatever the composer
  // wrote (grammar or legacy). Before the influences and hat life, which play on top of it.
  let identityReport: PulseTrack['identity'] = null;
  let samples: PulseSampleEvent[] = [];
  if (identity) {
    const swing = bandGroove.swing16;
    const swing8 = bandGroove.swing8;
    const fam = familyOf(style);
    const bpc = motif.producerArc.barsPerChord;
    const yours = sections.find((s) => s.isUnique);
    const chordAt = (b: number) => {
      if (uniqueMoment && yours && b >= yours.startBar && b < yours.startBar + yours.bars) {
        const cs = uniqueMoment.progression.chords;
        return cs[((b % cs.length) + cs.length) % cs.length];
      }
      const cs = progression.chords;
      return cs[Math.floor(b / bpc) % cs.length];
    };
    const minor = /minor|dorian|phrygian|aeolian|harmonic|locrian|blues/.test(plan.scaleId);
    const dialect: Dialect = fam.jazz ? 'swing' : fam.funk || fam.mix === 'band' ? 'blues' : fam.mix === 'pop' ? 'ballad' : 'cool';
    applyDrumIdentity({ identity, sections, hits, kicks, swing, swing8, seed: plan.seed, fourFloor: fam.fourFloor, skipPerc: influences.length > 0 });
    const comp = applyCompStyles({ identity, sections, notes, swing, swing8, rollBeats: bandGroove.chordRollBeats, keysInDrops: !fam.broken });
    const bed = applyBreakdownBeds({ identity, sections, notes, hits, automation, chordAt, keyPc: plan.keyPc, minor, swing, seed: plan.seed, band: fam.mix === 'band', dialect });
    const arcs = applyArcs({ identity, sections, notes, fx, seed: plan.seed, club: fam.mix === 'club', chordAt: (b) => toJazzChord(chordAt(b)), keyPc: plan.keyPc, dialect, styleId: style.id });
    identityReport = { ...identity, arcs, bed: bed?.bed ?? null, compBars: comp.changedBars, cast };
    for (const line of identity.summary) council.changes.push({ what: line, by: [] });
    for (const line of cast?.lines ?? []) council.changes.push({ what: line, by: [] });
    const lib = sampleLibrary();
    if (lib && opts.samples !== false) {
      const screwed = style.id === 'footwork-ghettotech' || influences.includes('footwork-ghettotech');
      const vocalLean = style.id === 'footwork-ghettotech' ? 0.78 : style.id === 'apex-ritual' ? 0.68 : fam.mix === 'pop' ? 0.85 : fam.mix === 'band' ? 0.35 : /house|garage|disco|funk|amapiano|afro/.test(style.id) ? 0.7 : /techno|trance|psy|hardstyle/.test(style.id) ? 0.25 : 0.5;
      const arr = arrangeSamples({ lib, sections, notes, fx, keyPc: plan.keyPc, minor, bpm: plan.bpm, seed: plan.seed, mix: fam.mix, vocalLean, screwed });
      samples = arr.events;
      for (const line of arr.lines) council.changes.push({ what: line, by: [] });
    }
  }

  // The bass listens to the singer: where a bass passing/approach note would rub against a held
  // hook note (semitone or tritone), it plays the chord root instead.
  // The drummer phrases the grooves over 2/4/8/16 bars (composer/drumPhrasing.ts).
  if (!legacy && opts.songHarmony !== false) {
    const d1 = sections.find((x) => x.section === 'drop');
    const k1 = d1 ? new Set(hits.filter((h) => h.drum === 'kick' && Math.floor(h.beat / 4) === d1.startBar).map((h) => Math.round((h.beat - d1.startBar * 4) * 4))) : new Set<number>();
    const fourOnFloor = [0, 4, 8, 12].every((st) => k1.has(st));
    const dr = phraseDrums({
      hits,
      kicks,
      sections,
      seed: plan.seed,
      swing: bandGroove.swing16,
      swing8: bandGroove.swing8,
      fourOnFloor,
      preferDrummer: style.id === 'footwork-ghettotech' || style.id === 'apex-ritual' ? 'heckler' : undefined,
    });
    if (dr.barsPhrased) council.changes.push({ what: `Drums: a ${dr.label}`, by: [] });
  }
  // Drop melodies that loop one or two bars are developed into phrases (composer/leadDevelopment.ts).
  if (!legacy && opts.songHarmony !== false) {
    const dev = developLeads({ notes, sections, progression, barsPerChord: motif.producerArc.barsPerChord, keyPc: plan.keyPc, scaleId: plan.scaleId });
    if (dev.phrasesDeveloped) council.changes.push({ what: `Developed the drop melody into phrases (answer, cadence, climb) in ${dev.phrasesDeveloped} phrase${dev.phrasesDeveloped > 1 ? 's' : ''}`, by: council.lead ? [council.lead.name] : [] });
  }
  if (!legacy) yieldBassToHook(notes, sections, progression, motif.producerArc.barsPerChord);

  // The influences: any extra 8th shuffle beyond the band groove clock, then rhythm cells & guests.
  if (influences.length) {
    const extraSwing8 = Math.max(0, feel.swing8 - bandGroove.swing8);
    if (extraSwing8 > 0.005) applyShuffle(hits, notes, extraSwing8);
    hits.push(...influenceDrums(influences, sections, { swing16: bandGroove.swing16, swing8: bandGroove.swing8 }, plan.seed));
    fx.push(...influenceFx(influences, sections, kickHz));
    const played = performGuests({
      guests,
      sections,
      progression,
      uniqueProgression: uniqueMoment?.progression,
      barsPerChord: motif.producerArc.barsPerChord,
      keyPc: plan.keyPc,
      scaleId: plan.scaleId,
      kicks,
      seed: plan.seed,
    });
    // A polyphonic guest can otherwise double every chord on every beat.
    // Preserve sparse solos. Dense compers answer at phrase ends, leaving
    // the downbeat and the lead's sustained pitches to the main band.
    const guestNotes = played.notes;
    const compGuest = guests.some(g => g.kind === 'melodic' && ['synth','organ','piano'].includes(g.player.role));
    if (!legacy && !opts.vocalSong && compGuest && guestNotes.length > bar * 2) {
      const lead = notes.filter(n => n.seat === 'lead' || n.seat === 'unique').sort((a,b) => a.beat-b.beat);
      const groups = new Map<number, typeof guestNotes>();
      for (const n of guestNotes) {
        const tick = Math.round(n.beat * 4);
        const group = groups.get(tick) ?? [];
        group.push(n);
        groups.set(tick,group);
      }
      for (const [tick, group] of groups) {
        const beat = tick / 4;
        const section = sections.find(s => beat >= s.startBar*4 && beat < (s.startBar+s.bars)*4);
        if (!section || section.isUnique) continue;
        const local = beat - section.startBar*4;
        const open = section.section === 'breakdown' || section.section === 'groove';
        if (local % (open ? 8 : 16) < (open ? 4 : 12)) continue;
        const busy = lead.some(n => n.beat < beat + 0.25 && n.beat+n.len > beat + 0.05);
        if (busy && !open && local % 4 < 2) continue;
        const voices = group.filter(n => n.midi < (busy ? 68 : 77)).sort((a,b) => b.midi - a.midi);
        for (const n of voices.slice(0, busy ? 1 : 2)) {
          const nextLead = lead.find(l => l.beat > n.beat && l.beat < n.beat+n.len);
          const len = Math.min(n.len, busy ? 0.35 : 1.75, (nextLead?.beat ?? Infinity)-n.beat-0.05);
          if (len >= 0.08) notes.push({...n, len, vel: n.vel * (busy ? 0.52 : 0.82)});
        }
      }
    } else notes.push(...guestNotes);
    hits.push(...played.hits);
  }

  // Hats that breathe: per-phrase accent shapes, slow drift, varied phrase endings (composer/hatLife.ts).
  if (!legacy) hatLife(hits, sections, plan.seed);

  // Dares: the room's bold moves, so this song has its own character (composer/dares.ts).
  // A breather is where the set rests: no dares in it.
  const character = legacy || opts.dares === false || plan.role === 'breather' ? { edge: 0, dares: [] } : chooseDares(council, plan.seed, sections.filter((s) => s.section === 'drop').length >= 2, opts.taste, style.mix ?? 'club');
  for (const d of character.dares) council.changes.push({ what: `Dare: ${d.label}`, by: d.by });
  mixEngineer = applyDares(character, { sections, hits, notes, kicks, fx, mixEngineer, seed: plan.seed });

  // The council's last pass: silence before the drops and human timing.
  councilPolish(council, { sections, hits, notes, kicks, seed: plan.seed });
  // Footwork × GhettoTech signature: crisp little pockets of silence (½ beat before 4-bar groove switches
  // inside shared drops) so every stomp / broken-rhythm return hits like a sledgehammer!
  if (style.id === 'footwork-ghettotech' || style.id === 'apex-ritual') {
    for (const sec of sections) {
      if (sec.section !== 'drop' || sec.isUnique) continue;
      for (let k = 3; k < sec.bars - 1; k += 4) {
        const a = (sec.startBar + k) * 4 + 3.5;
        const b = (sec.startBar + k + 1) * 4;
        for (let i = hits.length - 1; i >= 0; i--) if (hits[i].beat >= a - 0.01 && hits[i].beat < b - 0.01) hits.splice(i, 1);
        for (let i = kicks.length - 1; i >= 0; i--) if (kicks[i] >= a - 0.01 && kicks[i] < b - 0.01) kicks.splice(i, 1);
        for (let i = notes.length - 1; i >= 0; i--) {
          const n = notes[i];
          if (n.beat >= a - 0.01 && n.beat < b - 0.01) notes.splice(i, 1);
          else if (n.beat < a && n.beat + n.len > a) n.len = Math.max(0.05, a - n.beat);
        }
      }
    }
  }
  // A drop's downbeat that a groove's pocket pulled a hair early belongs to the drop: it lands on the
  // line, so the breath before the drop stays clean.
  for (const d of sections.filter((x) => x.section === 'drop' && x.startBar > 0).map((x) => x.startBar * 4)) {
    for (const h of hits) if (h.beat >= d - 0.012 && h.beat < d) h.beat = d;
  }

  // Session players: every melodic line leans into its peak and lets go after it (playerExpression.ts),
  // then the Unified Human Studio Performance Pass brings ALL 7 seats + drums into one breathing band!
  // Studio takes often share the same take number across an entire album.
  let sessionSeed = plan.seed;
  for (const c of opts.vocalSong?.vocalist?.songId ?? '') sessionSeed = Math.imul(sessionSeed ^ c.charCodeAt(0), 16777619);
  const session = legacy ? undefined : castSession(sessionSeed, style.id, seats, guests);
  if (identity) shapePhraseDynamics(notes, plan.seed, sections.map((s) => s.startBar * 4));
  if (!legacy) {
    // Musical Notation & Idiomatic Harmony Pass: prepared inner-voice 9->8 / 4->3 suspensions,
    // rolled piano/Rhodes arpeggiato voicings, legato string bow links, Bar-4 guide-tone connectors
    // & 4-bar dynamic hairpins (applied cleanly before human performance & bass-vs-hook yield!).
    applyScoreNotationPass({
      notes,
      sections,
      seats,
      progression,
      uniqueProgression: uniqueMoment?.progression,
      barsPerChord: motif.producerArc.barsPerChord,
      keyPc: plan.keyPc,
      scaleId: activeScaleId,
    });
    applyHumanPerformance({
      session,
      notes,
      hits,
      kicks,
      sections,
      groove: bandGroove,
      seed: plan.seed,
    });
    // Re-clamp any pre-drop downbeat hair-pull after pocket shaping
    for (const d of sections.filter((x) => x.section === 'drop' && x.startBar > 0).map((x) => x.startBar * 4)) {
      for (const h of hits) if (h.beat >= d - 0.014 && h.beat < d) h.beat = d;
    }
    // Re-verify zero bass-vs-held-lead rubs after pocket & legato shaping
    yieldBassToHook(notes, sections, progression, motif.producerArc.barsPerChord);
  }

  // The listener's moment sets its own floor: the band thins, breathes, goes half-time or stutters
  // under it, and a bass solo takes the bass's place (moments/bandTreatment.ts). Last, so nothing
  // writes over it.
  if (uniqueMoment) {
    const ys = sections.find((s) => s.isUnique);
    if (ys) applyMomentBand(hits, notes, kicks, ys.startBar * 4, (ys.startBar + ys.bars) * 4, uniqueMoment.band, { bassOut: uniqueMoment.form === 'bass-lead' });
  }

  // Fact-grounded Nova Sinclair, VYRA & Personal Moment captions (never talking over a drop!)
  const captions: PulseCaption[] = [];
  const firstBuild = sections.find((s) => s.section === 'build');
  const secondBuild = sections.filter((s) => s.section === 'build')[1];
  const midSection = sections.find((s) => s.isUnique) ?? sections.find((s) => s.section === 'breakdown');
  const outroSec = sections[sections.length - 1];

  const keyLabel = `${pcName(plan.keyPc)} ${plan.camelot.mode}`;
  captions.push({
    beat: 4,
    len: 14,
    who: plan.isVyraSet ? 'VYRA' : 'Nova',
    text: plan.isVyraSet
      ? `Lights on. ${style.name} in ${keyLabel} at ${Math.round(plan.bpm)} BPM.`
      : `Pulse 8.3 · ${style.name} in ${keyLabel} (${plan.camelot.code}) — ${progression.name}.`,
    kind: plan.isVyraSet ? 'vyra' : 'host',
  });

  if (firstBuild) {
    captions.push({
      beat: (firstBuild.startBar + Math.max(0, firstBuild.bars - 2)) * 4,
      len: 7,
      who: 'VYRA',
      text: 'Three. Two.',
      kind: 'vyra',
    });
  }

  if (midSection) {
    if (midSection.isUnique && uniqueMoment) {
      // A chorus of your own is a drop: say it at the top of the build into it, and close in the outro.
      const isDropYours = midSection.section === 'drop';
      // The nearest section before it that isn't a drop (an artist may run two drops back to back).
      const before = sections.slice(0, sections.indexOf(midSection)).reverse().find((x) => x.section !== 'drop');
      const after = sections[sections.indexOf(midSection) + 1];
      captions.push({
        beat: isDropYours && before ? (before.startBar + 0.5) * 4 : (midSection.startBar + 0.5) * 4,
        len: 18,
        who: 'Pulse',
        text: `${uniqueMoment.openLine} ${uniqueMoment.subLine}.`,
        kind: 'unique',
      });
      captions.push({
        beat: isDropYours ? ((after?.startBar ?? midSection.startBar + midSection.bars) + 0.5) * 4 : (midSection.startBar + Math.max(1, midSection.bars - 2)) * 4,
        len: 8,
        who: 'Pulse',
        text: uniqueMoment.closeLine,
        kind: 'unique',
      });
    } else {
      captions.push({
        beat: (midSection.startBar + 1) * 4,
        len: 12,
        who: 'VYRA',
        text: `Bass is ${seats.bass.credit}. Built live.`,
        kind: 'vyra',
      });
    }
  }

  if (secondBuild) {
    captions.push({
      beat: (secondBuild.startBar + Math.max(0, secondBuild.bars - 2)) * 4,
      len: 7,
      who: 'VYRA',
      text: 'Lights on.',
      kind: 'vyra',
    });
  }

  if (outroSec && outroSec.bars >= 8) {
    captions.push({
      beat: (outroSec.startBar + 1) * 4,
      len: 14,
      who: 'Nova',
      text: `Chords: ${progression.romanDisplay} · Open in Chora to take this groove.`,
      kind: 'host',
    });
  }

  const creditsParts = [
    `Bass: ${seats.bass.credit}`,
    `Keys: ${seats.harmony.credit}`,
    `Lead: ${seats.lead.credit}`,
    `Pad: ${seats.pad.credit}`,
    ...(identity?.keys ? [`Piano: ${seats.keys.credit}`] : []),
    `Drums: MEKA (${style.drummerCredit}, ${kickHz.toFixed(1)} Hz)`,
    mixEngineer.creditLabel,
  ];
  if (uniqueMoment) {
    creditsParts.push(`Only Yours: ${seats.unique.credit}`);
  }
  const influenceLine = influenceCredit(influences, guests);
  if (producer) creditsParts.unshift((opts.vocalSong?.vocalist ? 'Producer: ' : 'Artist: ') + producer.name);
  if (session) creditsParts.push([session.drums, session.bass].map(p => p.name + ' (' + p.persona + ')').join(' / '));
  if (opts.vocalSong?.vocalist && vocalPlacements.length) creditsParts.unshift('Artist: ' + opts.vocalSong.vocalist.name);
  if (influenceLine) creditsParts.unshift(influenceLine);
  if (character.dares.length) creditsParts.unshift(`Dares: ${character.dares.map((d) => d.label.toLowerCase()).join('; ')}`);
  const councilLine = councilCredit(council);
  if (councilLine) creditsParts.unshift(councilLine);

  // Under her voice the lead synth and the soloist lay out: she is the topline.
  if (vocalPlacements.length) {
    const sung = (beat: number) => vocalPlacements.some((p) => beat >= p.bar * 4 - 0.01 && beat < (p.bar + p.bars) * 4);
    for (let i = notes.length - 1; i >= 0; i--) if ((notes[i].seat === 'lead' || notes[i].seat === 'unique') && sung(notes[i].beat)) notes.splice(i, 1);
    // Make room for her (and her stacks, which sit G3–C5): a producer clears the vocal's lane.
    //  • guest soloists lay out while she sings (they answer between sections instead)
    //  • fast stabs/arps in her register thin to the quarter notes; held chords there drop an octave
    //  • pads under her come down an octave and a little in level
    //  • percussion off the grid (odd 16ths) softens, and thins by half under verses and the bridge
    const VOX_LO = 58, VOX_HI = 77;
    const quietSung = (beat: number) => vocalPlacements.some((p) => p.section !== 'chorus' && beat >= p.bar * 4 && beat < (p.bar + p.bars) * 4);
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      if (!sung(n.beat)) continue;
      if (n.seat === 'guest') { notes.splice(i, 1); continue; }
      if (n.seat !== 'harmony' && n.seat !== 'keys' && n.seat !== 'pad') continue;
      const inLane = n.midi >= VOX_LO && n.midi <= VOX_HI;
      if (!inLane) continue;
      const onQuarter = Math.abs(n.beat - Math.round(n.beat)) < 0.02;
      if (n.seat !== 'pad' && n.len < 0.5 && !onQuarter) { notes.splice(i, 1); continue; }
      if (n.midi - 12 >= 45) n.midi -= 12;
      n.vel *= n.seat === 'pad' ? 0.82 : 0.88;
    }
    const COLOUR = new Set(['perc', 'rim', 'cowbell', 'shaker', 'tom', 'ghostSnare']);
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (!COLOUR.has(h.drum) || !sung(h.beat)) continue;
      const step = Math.round(h.beat * 4);
      if (step % 2 === 1) {
        if (quietSung(h.beat) && step % 4 === 3) { hits.splice(i, 1); continue; }
        h.vel *= 0.72;
      }
    }
  }

  return {
    seed: plan.seed,
    title: trackTitleFor(plan.seed, plan.isVyraSet),
    style,
    bpm: plan.bpm,
    keyPc: plan.keyPc,
    scaleId: plan.scaleId,
    keyName: `${keyLabel} (${plan.camelot.code})`,
    camelot: plan.camelot,
    kickHz,
    isVyraSet: plan.isVyraSet,
    transitionIn: plan.transitionIn,
    progression,
    kit,
    seats,
    mixEngineer,
    eraLineage,
    sections,
    bars: bar,
    hits: hits.sort((a, b) => a.beat - b.beat),
    notes: notes.sort((a, b) => a.beat - b.beat),
    automation: automation.sort((a, b) => a.beat - b.beat),
    fx: fx.sort((a, b) => a.beat - b.beat),
    kicks: kicks.sort((a, b) => a - b),
    captions: captions.sort((a, b) => a.beat - b.beat),
    creditsLine: creditsParts.join(' · '),
    uniqueMoment,
    arrangement: grammar ? `grammar:${grammar.styleId}` : 'legacy',
    council,
    influences,
    guests: guests.map((g) => ({ id: g.player.id, name: g.player.name, instrument: g.player.instrument, persona: g.persona.name, kind: g.kind, influence: g.influence })),
    feel: { swing16: bandGroove.swing16, swing8: bandGroove.swing8 },
    character,
    session,
    vocalist: vocalPlacements.length ? opts.vocalSong?.vocalist : undefined,
    vocal: vocalPlacements,
    tasteDay: (!legacy && opts.taste?.day) || null,
    identity: identityReport,
    artist: producer ? { id: producer.id, name: producer.name, approach: producer.approach } : null,
    samples,
    kitSpec: identity?.kit ?? style.kit,
    hookReport: motif.hook
      ? {
          ...motif.hook.critic,
          form: motif.hook.form,
          family: motif.hook.family,
          fingerprint: motif.hook.fingerprint,
        }
      : null,
  };
}

/** The keys chair (CLAVIS grand/organ or ELEKTRA electric keys). With no keys in the song it stays
 *  silent; its TV fallback is the style's own harmony patch. */
const CAST_DEPS: CastDeps = {
  // The same params as the FX browser's "modular-<id>" preset (fx/presets.ts).
  modularFxParams: (id) => {
    const i = FX_ENSEMBLES.findIndex((e) => e.id === id);
    return i < 0 ? null : { ensemble: i, mix: 1, output: 0, ...macroParams(FX_ENSEMBLES[i]) };
  },
  rigParams: (id) => rigPresets().find((r) => r.id === id)?.params ?? null,
  hasEnsemble: (id) => INSTRUMENT_ENSEMBLES.some((e) => e.id === id),
};

function keysSeat(identity: SongIdentity | null, style: PulseStyleDef): SeatRecipe {
  const fallback: SeatRecipe = { ...style.seats.harmony, level: style.seats.harmony.level * 0.9, sidechain: 0.2 };
  if (!identity?.keys) return { ...fallback, credit: '', level: 0 };
  const club = (style.mix ?? 'club') !== 'band';
  return {
    engine: identity.keys.engine,
    preset: identity.keys.preset,
    credit: identity.keys.credit,
    level: 0.7,
    pan: -0.06,
    verbSend: club ? 0.4 : 0.26,
    delaySend: club ? 0.16 : 0.06,
    sidechain: club ? 0.28 : 0,
    fallback,
  };
}

function yieldBassToHook(
  notes: PulseNoteEvent[],
  sections: PulseSectionSpan[],
  progression: PulseProgression,
  barsPerChord: number,
): void {
  const pc = (m: number) => ((m % 12) + 12) % 12;
  const rub = (a: number, b: number) => {
    const d = Math.abs(pc(a) - pc(b));
    const x = Math.min(d, 12 - d);
    return x === 1 || x === 6;
  };
  const held = notes.filter((n) => n.seat === 'lead' && n.len >= 0.5);
  if (!held.length) return;
  const n = Math.max(1, progression.chords.length);
  for (const b of notes) {
    if (b.seat !== 'bass') continue;
    const bar = Math.floor(b.beat / 4);
    const sec = sections.find((s) => bar >= s.startBar && bar < s.startBar + s.bars);
    if (!sec || sec.isUnique) continue;
    const over = held.find((l) => l.beat < b.beat + b.len + 0.04 && l.beat + l.len > b.beat - 0.04 && rub(l.midi, b.midi));
    if (!over) continue;
    const chord = progression.chords[Math.floor(bar / barsPerChord) % n];
    let root = b.midi - pc(b.midi) + chord.bassPc;
    if (root - b.midi > 6) root -= 12;
    if (b.midi - root > 6) root += 12;
    if (!rub(over.midi, root)) {
      b.midi = root;
      if (b.pitchBend) b.pitchBend = undefined;
    }
  }
}

// ── Score Query Helpers (for Visuals, Renderer & Live UI) ────────────────────

export function sectionAt(
  track: PulseTrack,
  beat: number,
): { span: PulseSectionSpan; energy: number; idx: number; progress01: number } {
  const bar = Math.max(0, beat / 4);
  let idx = 0;
  for (let i = 0; i < track.sections.length; i++) {
    if (track.sections[i].startBar <= bar) idx = i;
    else break;
  }
  const span = track.sections[idx];
  const progress01 = Math.max(0, Math.min(1, (bar - span.startBar) / Math.max(1, span.bars)));
  const energy = span.energyStart + (span.energyEnd - span.energyStart) * progress01;
  return { span, energy, idx, progress01 };
}

/** Fast binary-search kick envelope (0..1, exponential decay after each scheduled kick). */
export function kickEnvAt(track: PulseTrack, beat: number): number {
  const ks = track.kicks;
  let lo = 0;
  let hi = ks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ks[mid] <= beat) lo = mid + 1;
    else hi = mid;
  }
  const idx = lo - 1;
  if (idx < 0) return 0;
  const elapsedSec = ((beat - ks[idx]) * 60) / track.bpm;
  if (elapsedSec < 0 || elapsedSec > 1.2) return 0;
  return Math.exp(-elapsedSec * 9.5);
}

/** Sample a continuous automation lane at `beat` via linear interpolation. */
export function autoValueAt(
  track: PulseTrack,
  seat: PulseSeatId | 'master',
  target: PulseAutoTarget,
  beat: number,
  fallback: number,
): number {
  let prev: PulseAutoPoint | null = null;
  let next: PulseAutoPoint | null = null;
  for (const pt of track.automation) {
    if (pt.seat !== seat || pt.target !== target) continue;
    if (pt.beat <= beat) prev = pt;
    else { next = pt; break; }
  }
  if (!prev && !next) return fallback;
  if (!prev) return next!.value;
  if (!next || next.beat <= prev.beat) return prev.value;
  const t = (beat - prev.beat) / (next.beat - prev.beat);
  return prev.value + (next.value - prev.value) * t;
}

/** Active riser progress (0..1) at `beat` for visuals. */
export function riserAt(track: PulseTrack, beat: number): number {
  for (const ev of track.fx) {
    if (ev.kind !== 'riser') continue;
    if (beat >= ev.beat && beat <= ev.beat + ev.len) {
      return Math.max(0, Math.min(1, (beat - ev.beat) / Math.max(0.25, ev.len)));
    }
  }
  return 0;
}
