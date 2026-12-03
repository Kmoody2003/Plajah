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
  planUniqueMoment,
  type UniqueMomentSpec,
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
): RawFormStep[] {
  const midKind: PulseSectionKind = includeUnique ? 'unique' : 'breakdown';
  const midLabel = includeUnique ? 'only yours' : 'breakdown';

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

  // Adjust bar counts in 8-bar chunks to match `targetBars` cleanly
  let sum = base.reduce((s, x) => s + x.bars, 0);
  const dropIndices = base.map((s, i) => (s.section === 'drop' ? i : -1)).filter((i) => i >= 0);
  let cursor = 0;
  while (sum < targetBars) {
    const idx = dropIndices[cursor % dropIndices.length] ?? 0;
    base[idx].bars += 8;
    sum += 8;
    cursor++;
  }
  while (sum > targetBars) {
    const longest = base.reduce((best, cur, i) => (cur.bars > base[best].bars ? i : best), 0);
    if (base[longest].bars <= 8) break;
    base[longest].bars -= 8;
    sum -= 8;
  }
  return base;
}

function sceneForSection(style: PulseStyleDef, section: PulseSectionKind, seed: number): PulseSceneId {
  if (section === 'unique') return 'bloom';
  if (section === 'breakdown') return style.scene === 'tunnel' ? 'shards' : 'bloom';
  if (section === 'drop') return style.scene;
  if (section === 'build') return 'tunnel';
  if (section === 'intro' || section === 'outro') return seed % 2 === 0 ? 'grid' : 'waveform';
  return style.scene;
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
}

/** Convenience builder when generating a standalone track (e.g. Lab genre pick or private fork). */
export function makeStandalonePlan(opts: {
  seed: number;
  styleId: PulseStyleId;
  bpm?: number;
  keyPc?: number;
  bars?: number;
  isVyraSet?: boolean;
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
  };
}

/**
 * Compose a complete, deterministic, broadcast-ready Pulse 8.3 track on Plajah's Chora music stack.
 */
export function generatePulseTrack(
  plan: TrackPlan,
  opts: GeneratePulseTrackOptions = {},
): PulseTrack {
  const style = pulseStyleById(plan.styleId);
  const r = mulberry32(plan.seed);
  const kickHz = kickTuneHzForPc(plan.keyPc, style.kit.kick === 'dnb');
  const kit = buildPulseKit(plan.keyPc, style.kit);

  // Pull progressions directly from Plajah's Chora Direct StylePacks + theory/progressionRepo!
  const progPool = buildStyleProgressionPool({
    stylePackId: style.stylePackId,
    repoIds: style.repoProgressions,
    extraCharts: style.clubCharts,
    keyPc: plan.keyPc,
    colour: style.colour,
  });
  const progression = progPool[Math.floor(r() * progPool.length)];
  const motif = generateTrackMotif(style, plan.seed);

  const includeUnique = Boolean(opts.deviceSeed !== undefined && (opts.enableUniqueSection ?? true));
  const uniqueMoment = includeUnique
    ? planUniqueMoment({
        deviceSeed: opts.deviceSeed!,
        trackSeed: plan.seed,
        style,
        baseProgression: progression,
        keyPc: plan.keyPc,
        ephemeralSalt: opts.ephemeralSalt,
        unrepeatable: opts.unrepeatable,
      })
    : null;

  // Hire a distinct Mix & Mastering Engineer + rotate through Plajah's full Pro Synth Preset Vault!
  const mixEngineer = selectMixEngineer(style.id, plan.seed);
  const vault = EDM_PRESET_VAULT[style.id];
  const eraLineage =
    EDM_ERA_LINEAGES.find((e) => e.id === vault?.eraId) ?? EDM_ERA_LINEAGES[EDM_ERA_LINEAGES.length - 1];

  const pickVaultSeat = (base: SeatRecipe, pool: VaultPresetOption[] | undefined, salt: number): SeatRecipe => {
    if (!pool?.length) return base;
    const h = Math.imul(plan.seed ^ salt, 2654435761) >>> 0;
    const chosen = pool[h % pool.length];
    return {
      ...base,
      engine: chosen.engine,
      preset: chosen.preset,
      credit: chosen.credit,
      level: base.level * (chosen.levelMul ?? 1),
    };
  };

  const seats: Record<PulseSeatId, SeatRecipe> = {
    bass: pickVaultSeat(style.seats.bass, vault?.bass, 0x11a5b7c3),
    harmony: pickVaultSeat(style.seats.harmony, vault?.harmony, 0x22c9d1e5),
    lead: pickVaultSeat(style.seats.lead, vault?.lead, 0x33e1f3a7),
    pad: pickVaultSeat(style.seats.pad, vault?.pad, 0x44f5a9b9),
    unique: uniqueMoment?.soloist ?? pickVaultSeat(style.seats.uniqueSolo, vault?.uniqueSolo, 0x55a3c5d1),
  };

  const form = buildTrackForm(style, plan.bars, includeUnique);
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

  for (const step of form) {
    if (step.section === 'drop') dropCount++;
    sections.push({
      section: step.section,
      label: step.label,
      startBar: bar,
      bars: step.bars,
      energyStart: step.e0,
      energyEnd: step.e1,
      scene: sceneForSection(style, step.section, plan.seed + bar),
      isUnique: step.section === 'unique',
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
    if (step.section === 'unique' && uniqueMoment) {
      const uniquePerf = composeUniqueMomentSection({
        spec: uniqueMoment,
        style,
        startBar: bar,
        bars: step.bars,
        keyPc: plan.keyPc,
        scaleId: plan.scaleId,
      });
      notes.push(...uniquePerf.notes);
      hits.push(...uniquePerf.hits);
    }

    const activeProg = step.section === 'unique' && uniqueMoment ? uniqueMoment.progression : progression;

    for (let b = 0; b < step.bars; b++, bar++) {
      const chord = activeProg.chords[bar % activeProg.chords.length];
      const nextChord = activeProg.chords[(bar + 1) % activeProg.chords.length];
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
        keyPc: plan.keyPc,
        scaleId: plan.scaleId,
      };

      const barDrums = composeBarDrums(style, motif, barCtx, r);
      hits.push(...barDrums.hits);
      kicks.push(...barDrums.kicks);

      notes.push(...composeBarBass(style, motif, barCtx, r));

      const barHarm = composeBarHarmony(style, motif, barCtx, prevVoicing, prevPad);
      notes.push(...barHarm.notes);
      prevVoicing = barHarm.voicing;
      prevPad = barHarm.padVoicing;

      notes.push(...composeBarLead(style, motif, barCtx, barHarm.voicing));
    }
  }

  // Fact-grounded Nova Sinclair, VYRA & Personal Moment captions (never talking over a drop!)
  const captions: PulseCaption[] = [];
  const firstBuild = sections.find((s) => s.section === 'build');
  const secondBuild = sections.filter((s) => s.section === 'build')[1];
  const midSection = sections.find((s) => s.section === 'unique' || s.section === 'breakdown');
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
      captions.push({
        beat: (midSection.startBar + 0.5) * 4,
        len: 18,
        who: 'Pulse',
        text: `${uniqueMoment.openLine} ${uniqueMoment.subLine}.`,
        kind: 'unique',
      });
      captions.push({
        beat: (midSection.startBar + Math.max(1, midSection.bars - 2)) * 4,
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
    `Drums: MEKA (${style.drummerCredit}, ${kickHz.toFixed(1)} Hz)`,
    mixEngineer.creditLabel,
  ];
  if (uniqueMoment) {
    creditsParts.push(`Only Yours: ${seats.unique.credit}`);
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
  };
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
