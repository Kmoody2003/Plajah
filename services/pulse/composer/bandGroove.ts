// Pulse 8.3 — Unified Band Groove Clock, Swing Gravity & Thematic Continuity Maps.
//
// Why this exists:
//   Previously, drums read `grammar.swing` (with kick swing hardcoded to 0), while bass, chords,
//   and lead read `style.swing` (often 0.0–0.08), and 16th swing only shifted odd 16ths (missing
//   8th-note basslines and singing hooks completely). On top of that, `hatB` and `compDrop2` picked
//   unrelated patterns in Drop 2, making switch-ups sound like jumping to a different track.
//
// Here:
//   1. One shared BandGrooveProfile gives EVERY seat (drums, bass, chords, keys, pad, lead, guests)
//      the exact same 16th swing, subtle 8th-note groove bounce, and intentional pocket offsets.
//   2. `relatedHatEvolution` and `relatedCompEvolution` enforce Thematic Continuity: when Drop 2
//      or Phrase B lifts, it evolves the SAME groove family rather than abandoning the song's feel.

import { SWING16_BEATS, type PulseSeatId } from '../algorithms';
import type { PulseDrumVoice } from '../pulseKit';
import type { PulseStyleDef } from '../styles';
import type { CompStyle, HatFamily } from './songIdentity';

export type PocketArchetype =
  | 'deep-house-pocket'
  | 'dilla-laidback'
  | 'funk-eager'
  | 'afro-rolling'
  | 'garage-skip'
  | 'jazz-swing'
  | 'club-tight'
  | 'bass-heavy'
  | 'band-live';

export interface BandGrooveProfile {
  archetype: PocketArchetype;
  /** Unified 16th-note MPC swing across the entire band (0..0.38). */
  swing16: number;
  /** Unified 8th-note bounce / triplet swing (0..1; 0.12 = subtle nod, 1.0 = full jazz triplet). */
  swing8: number;
  /** Intentional micro-timing lean (in beats; + = laid back, - = pushing forward) per seat. */
  seatPocket: Record<PulseSeatId, number>;
  /** Default hand-roll spread (in beats per chord voice) for pianist/guitarist humanization. */
  chordRollBeats: number;
  /** Drum limb lean (in beats) layered cleanly with grammar pocket. */
  drumPocket: Partial<Record<PulseDrumVoice, number>>;
}

const STRAIGHT_CLUB_RE = /psytrance|hardstyle|hard-techno|trance|peak-techno|anime-jpop|rock-drive/;
const SOUL_DILLA_RE = /neo-soul|boom-bap|trap-soul/;
const JAZZ_RE = /jazz/;
const FUNK_DISCO_RE = /funk|disco|french-house|piano-house/;
const GARAGE_SKIP_RE = /uk-garage|jersey-club|footwork|ghettotech|booty-bass|grime/;
const AFRO_LATIN_RE = /afro|amapiano|latin|reggaeton|sa-3step|tribal|apex-ritual|organic|brazilian/;
const HOUSE_GROOVE_RE = /deep-house|tech-house|stutter-house|dark-house|tokyo-deep|melodic-techno|vyra/;
const BASS_HEAVY_RE = /dubstep|riddim|dnb|neurofunk|jungle|trap|future-bass|glitch/;

/**
 * Derive a single, genre-true BandGrooveProfile shared by EVERY instrument in the song.
 * Uses the grammar's swing (already shaped by council + influences) as primary source and lifts
 * under-swung groove genres so the pocket is genuinely audible across 16ths AND 8ths.
 */
export function resolveBandGroove(
  style: PulseStyleDef,
  grammarSwing16?: number,
  grammarSwing8?: number,
  influenceSwing8 = 0,
): BandGrooveProfile {
  const id = style.id;
  const raw16 = grammarSwing16 ?? style.swing;
  const raw8 = Math.max(grammarSwing8 ?? 0, influenceSwing8);

  if (JAZZ_RE.test(id)) {
    return {
      archetype: 'jazz-swing',
      swing16: Math.max(raw16, 0.06),
      swing8: Math.max(raw8, 0.92),
      seatPocket: { bass: 0.008, harmony: 0.014, keys: 0.012, pad: 0.010, lead: 0.006, unique: 0.006, guest: 0.008 },
      chordRollBeats: 0.018,
      drumPocket: { ride: -0.005, snare: 0.012, ghostSnare: 0.014, hatC: 0.002 },
    };
  }

  if (SOUL_DILLA_RE.test(id)) {
    return {
      archetype: 'dilla-laidback',
      swing16: Math.max(raw16, 0.20),
      swing8: Math.max(raw8, id === 'trap-soul' ? 0.14 : 0.24),
      seatPocket: { bass: 0.016, harmony: 0.020, keys: 0.018, pad: 0.014, lead: 0.012, unique: 0.010, guest: 0.014 },
      chordRollBeats: 0.022,
      drumPocket: { snare: 0.020, clap: 0.022, ghostSnare: 0.016, hatC: -0.005, shaker: -0.004 },
    };
  }

  if (FUNK_DISCO_RE.test(id)) {
    return {
      archetype: 'funk-eager',
      swing16: Math.max(raw16, 0.17),
      swing8: Math.max(raw8, 0.12),
      seatPocket: { bass: -0.003, harmony: 0.005, keys: 0.006, pad: 0.008, lead: 0.002, unique: 0.002, guest: 0.003 },
      chordRollBeats: 0.014,
      drumPocket: { snare: 0.008, clap: 0.010, hatC: -0.004, hatO: -0.002, ghostSnare: 0.010 },
    };
  }

  if (GARAGE_SKIP_RE.test(id)) {
    return {
      archetype: 'garage-skip',
      swing16: Math.max(raw16, id === 'uk-garage' ? 0.28 : 0.18),
      swing8: Math.max(raw8, id === 'uk-garage' ? 0.14 : 0.08),
      seatPocket: { bass: 0.004, harmony: 0.007, keys: 0.008, pad: 0.008, lead: 0.003, unique: 0.004, guest: 0.005 },
      chordRollBeats: 0.012,
      drumPocket: { snare: 0.010, clap: 0.012, ghostSnare: 0.012, rim: 0.004, hatC: -0.004 },
    };
  }

  if (AFRO_LATIN_RE.test(id)) {
    return {
      archetype: 'afro-rolling',
      swing16: Math.max(raw16, id === 'reggaeton' ? 0.12 : 0.18),
      swing8: Math.max(raw8, id === 'amapiano' || id === 'afrobeats' ? 0.14 : 0.10),
      seatPocket: { bass: 0.006, harmony: 0.009, keys: 0.010, pad: 0.010, lead: 0.005, unique: 0.005, guest: 0.006 },
      chordRollBeats: 0.017,
      drumPocket: { clap: 0.010, snare: 0.009, shaker: -0.004, rim: 0.005, perc: 0.004, tom: 0.004 },
    };
  }

  if (HOUSE_GROOVE_RE.test(id)) {
    const isMelodic = id === 'melodic-techno' || id === 'vyra-melodic';
    return {
      archetype: 'deep-house-pocket',
      swing16: Math.max(raw16, isMelodic ? 0.11 : 0.22),
      swing8: Math.max(raw8, isMelodic ? 0.05 : 0.12),
      seatPocket: { bass: 0.005, harmony: 0.008, keys: 0.010, pad: 0.010, lead: 0.004, unique: 0.004, guest: 0.005 },
      chordRollBeats: isMelodic ? 0.011 : 0.016,
      drumPocket: { clap: isMelodic ? 0.006 : 0.012, snare: 0.010, hatC: -0.004, hatO: -0.002, shaker: -0.005, rim: 0.006 },
    };
  }

  if (BASS_HEAVY_RE.test(id)) {
    const isJungle = id === 'jungle' || id === 'liquid-dnb';
    return {
      archetype: 'bass-heavy',
      swing16: Math.max(raw16, isJungle ? 0.14 : 0.11),
      swing8: Math.max(raw8, isJungle ? 0.08 : 0.05),
      seatPocket: { bass: 0.003, harmony: 0.006, keys: 0.008, pad: 0.008, lead: 0.002, unique: 0.004, guest: 0.004 },
      chordRollBeats: 0.012,
      drumPocket: { snare: 0.007, clap: 0.009, ghostSnare: 0.011, hatC: -0.003 },
    };
  }

  if (STRAIGHT_CLUB_RE.test(id)) {
    const isRock = id === 'rock-drive';
    return {
      archetype: isRock ? 'band-live' : 'club-tight',
      swing16: Math.max(raw16, isRock ? 0.04 : id === 'trance' ? 0.03 : 0),
      swing8: raw8,
      seatPocket: { bass: isRock ? 0.003 : 0.001, harmony: isRock ? 0.005 : 0.003, keys: 0.004, pad: 0.006, lead: 0.002, unique: 0.003, guest: 0.003 },
      chordRollBeats: isRock ? 0.012 : 0.008,
      drumPocket: { snare: isRock ? 0.007 : 0.003, clap: 0.004, hatC: -0.002 },
    };
  }

  return {
    archetype: 'deep-house-pocket',
    swing16: Math.max(raw16, 0.14),
    swing8: Math.max(raw8, 0.08),
    seatPocket: { bass: 0.004, harmony: 0.007, keys: 0.008, pad: 0.008, lead: 0.004, unique: 0.004, guest: 0.004 },
    chordRollBeats: 0.014,
    drumPocket: { clap: 0.008, snare: 0.008, hatC: -0.003 },
  };
}

/**
 * Convert a 16th-note step (0..15) into a beat offset using BOTH unified 16th swing and subtle 8th bounce.
 * Keeps downbeat quarter notes (`step % 4 === 0`) anchored to the pocket reference.
 */
export function bandStepBeat(
  step16: number,
  swing16: number,
  swing8 = 0,
  pocketBeats = 0,
): number {
  const base = step16 * 0.25;
  const off16 = step16 % 2 === 1 ? swing16 * SWING16_BEATS : 0;
  // Subtle 8th-note bounce on steps 2, 6, 10, 14 (1.0 = full jazz triplet +1/6 beat = 0.667 of the beat)
  const off8 = step16 % 4 === 2 ? swing8 * (1 / 6) : 0;
  return Math.max(0, base + off16 + off8 + pocketBeats);
}

// ── Thematic Continuity Maps (Never Abandon the Groove on Drop 2!) ──────────

const RELATED_HATS: Record<HatFamily, readonly HatFamily[]> = {
  offbeat8: ['disco-bark', 'straight16', 'offbeat8'],
  'disco-bark': ['straight16', 'offbeat8', 'disco-bark'],
  straight16: ['disco-bark', 'shuffle16', 'straight16'],
  shuffle16: ['straight16', 'skip16', 'shuffle16'],
  skip16: ['shuffle16', 'straight16', 'skip16'],
  gallop: ['straight16', 'disco-bark', 'gallop'],
  eighths: ['straight16', 'disco-bark', 'eighths'],
  'sparse-tick': ['offbeat8', 'eighths', 'sparse-tick'],
  'trap-roll': ['drill-332', 'straight16', 'trap-roll'],
  'drill-332': ['trap-roll', 'triplet', 'drill-332'],
  triplet: ['trap-roll', 'drill-332', 'triplet'],
  'ride-swing': ['ride-swing'],
};

/** Pick a related Phrase-B / Drop-2 hat evolution inside the SAME rhythmic subdivision family. */
export function relatedHatEvolution(hat: HatFamily, allowed: readonly HatFamily[], r: () => number): HatFamily {
  const allowedSet = new Set(allowed);
  const candidates = RELATED_HATS[hat].filter((h) => h !== hat && allowedSet.has(h));
  if (candidates.length) return candidates[Math.floor(r() * candidates.length) % candidates.length];
  return hat;
}

const RELATED_COMPS: Record<CompStyle, readonly CompStyle[]> = {
  keep: ['keep'],
  'sustain-swell': ['pushed', 'sustain-swell'],
  charleston: ['pushed', 'neo-soul-hammer', 'charleston'],
  pushed: ['block-pulse', 'pushed', 'neo-soul-hammer'],
  'block-pulse': ['disco-octave', 'pushed', 'block-pulse'],
  'offbeat-stab': ['two-four-stab', 'block-pulse', 'offbeat-stab'],
  'two-four-stab': ['offbeat-stab', 'funk-chuck', 'two-four-stab'],
  'funk-chuck': ['disco-octave', 'funk-chuck', 'two-four-stab'],
  'disco-octave': ['funk-chuck', 'block-pulse', 'disco-octave'],
  'neo-soul-hammer': ['pushed', 'strum', 'neo-soul-hammer'],
  strum: ['gospel-pump', 'strum', 'pushed'],
  'gospel-pump': ['block-pulse', 'gospel-pump', 'strum'],
  broken: ['arp-pattern', 'broken'],
  'arp-pattern': ['arp-up16', 'broken', 'arp-pattern'],
  'arp-up16': ['gate-trance', 'arp-up16', 'arp-pattern'],
  'gate-16': ['gate-trance', 'stutter-gate', 'gate-16'],
  'gate-trance': ['gate-16', 'gate-trance'],
  'stutter-gate': ['gate-16', 'stutter-gate'],
  montuno: ['montuno', 'pushed'],
  'braam-hit': ['braam-hit', 'two-four-stab'],
};

/** Pick a related Drop-2 comping evolution that lifts energy WITHOUT jumping to an alien feel. */
export function relatedCompEvolution(comp: CompStyle, allowed: readonly CompStyle[], r: () => number): CompStyle {
  if (comp === 'keep') return 'keep';
  const allowedSet = new Set(allowed);
  const candidates = RELATED_COMPS[comp].filter((c) => c !== comp && allowedSet.has(c));
  if (candidates.length && r() < 0.55) {
    return candidates[Math.floor(r() * candidates.length) % candidates.length];
  }
  return comp;
}
