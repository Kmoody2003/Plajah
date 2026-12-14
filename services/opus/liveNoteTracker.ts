// Opus 8.4 — Real-Time Score Note Tracker & Instrument Kinematics Mapper (`liveNoteTracker.ts`).
//
// Samples the exact MIDI notes sounding at playback position `timeSec` in O(log N) time with
// per-chair monotonic onset indices, and maps live pitches onto authentic physical instrument
// positions:
//   • 88-key Steinway Concert Grand physical keybed coordinates (MIDI 21..108, 52 white + 36 black)
//   • Bowed string left-hand fingerboard stopping positions (`0..1` from nut to upper register)
//   • Authentic acoustic Bb tenor trombone 1st–7th slide extension positions (0.00 m .. 0.45 m)
//   • 4-kettle Dresden timpani targeting (`32"`, `29"`, `26"`, `23"` copper kettles)
//
// Pure TypeScript with zero DOM dependency so both `OrchestraHallStage3D` and headless tests share
// identical note-to-motion physics.

import { OPUS_RIGS } from './orchestraRigs';
import type { OpusArticulation, OpusEventRole, OpusNoteEvent, OpusRigId } from './types';

export interface LivePlayedNote {
  rig: OpusRigId;
  /** Exact MIDI note number currently sounding. */
  note: number;
  /** Velocity `0..1`. */
  velocity: number;
  /** Normalized progress through the note: `0` at exact attack onset -> `1` at release. */
  progress: number;
  /** Total sounding duration of this note in seconds. */
  holdSec: number;
  /** Sequential 0-based onset index within this rig (drives alternating up/down-bow & mallets). */
  attackIndex: number;
  articulation?: OpusArticulation;
  role: OpusEventRole;
}

export type LiveNotesByRig = Partial<Record<OpusRigId, LivePlayedNote[]>>;

interface ScoreNoteIndex {
  events: readonly OpusNoteEvent[];
  rigOnsetIndex: Uint32Array;
  maxHoldSec: number;
}

const indexCache = new WeakMap<readonly OpusNoteEvent[], ScoreNoteIndex>();

function getOrBuildIndex(events: readonly OpusNoteEvent[]): ScoreNoteIndex {
  const existing = indexCache.get(events);
  if (existing) return existing;

  // Verify chronological ordering; sort a shallow copy only if needed.
  let ordered: readonly OpusNoteEvent[] = events;
  for (let i = 1; i < events.length; i++) {
    if (events[i].at < events[i - 1].at) {
      ordered = [...events].sort((a, b) => a.at - b.at);
      break;
    }
  }

  const rigCounts = new Map<OpusRigId, number>();
  const rigOnsetIndex = new Uint32Array(ordered.length);
  let maxHoldSec = 0.5;
  for (let i = 0; i < ordered.length; i++) {
    const ev = ordered[i];
    const c = rigCounts.get(ev.rig) ?? 0;
    rigOnsetIndex[i] = c;
    rigCounts.set(ev.rig, c + 1);
    const h = Math.max(0.06, Math.min(14, ev.holdSec || 0.25));
    if (h > maxHoldSec) maxHoldSec = h;
  }

  const built: ScoreNoteIndex = { events: ordered, rigOnsetIndex, maxHoldSec };
  indexCache.set(events, built);
  return built;
}

/**
 * Sample all live sounding notes at `timeSec` in O(log N + K) time.
 * Includes a brief visual release grace window (`0.045 s`) so very fast staccato/spiccato notes
 * remain clearly visible on piano hammers, violin bows, and timpani mallets at 60 fps.
 */
export function sampleLiveNotesAt(
  events: readonly OpusNoteEvent[],
  timeSec: number,
): LiveNotesByRig {
  const out: LiveNotesByRig = {};
  if (!events || events.length === 0 || !Number.isFinite(timeSec) || timeSec < -0.05) {
    return out;
  }

  const idx = getOrBuildIndex(events);
  const arr = idx.events;
  const n = arr.length;
  const minAt = timeSec - idx.maxHoldSec - 0.1;

  // Binary search for the first event with `at >= minAt`.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid].at < minAt) lo = mid + 1;
    else hi = mid;
  }

  for (let i = lo; i < n; i++) {
    const ev = arr[i];
    if (ev.at > timeSec + 0.015) break;
    const visualHold = Math.max(0.09, Math.min(14, ev.holdSec || 0.25));
    const endAt = ev.at + visualHold + 0.04;
    if (timeSec <= endAt) {
      const progress = Math.max(0, Math.min(1, (timeSec - ev.at) / visualHold));
      let bucket = out[ev.rig];
      if (!bucket) {
        bucket = [];
        out[ev.rig] = bucket;
      }
      bucket.push({
        rig: ev.rig,
        note: ev.note,
        velocity: ev.velocity,
        progress,
        holdSec: visualHold,
        attackIndex: idx.rigOnsetIndex[i],
        articulation: ev.articulation,
        role: ev.role,
      });
    }
  }
  return out;
}

/**
 * Resolve the live notes that a visible 3D orchestral stage section should physically perform,
 * routing pooled ensembles (`stringOrchestra`, `stringQuartet`, `spiccato`, `pizzicato`) and
 * auxiliary chairs (`fortepiano`, `harpsichord`, `bassTrombone`, `bassClarinet`, etc.) onto the
 * matching seated musicians on stage!
 */
export function resolveStageRigNotes(
  live: LiveNotesByRig | undefined,
  rigId: OpusRigId,
): LivePlayedNote[] {
  if (!live) return [];
  const direct = live[rigId];
  const combined: LivePlayedNote[] = direct ? [...direct] : [];

  const pushFrom = (srcRig: OpusRigId, filter?: (n: LivePlayedNote) => boolean, forceArtic?: OpusArticulation) => {
    const arr = live[srcRig];
    if (!arr) return;
    for (const item of arr) {
      if (!filter || filter(item)) {
        combined.push(forceArtic && !item.articulation ? { ...item, articulation: forceArtic } : item);
      }
    }
  };

  switch (rigId) {
    case 'concertGrand':
      pushFrom('fortepiano');
      pushFrom('harpsichord');
      pushFrom('celesta');
      pushFrom('pipeOrgan');
      break;
    case 'violin1':
      pushFrom('stringOrchestra', (n) => n.note >= 67);
      pushFrom('stringQuartet', (n) => n.note >= 67);
      pushFrom('spiccato', (n) => n.note >= 64, 'spiccato');
      pushFrom('pizzicato', (n) => n.note >= 64, 'pizzicato');
      break;
    case 'violin2':
      pushFrom('stringOrchestra', (n) => n.note >= 58 && n.note < 72);
      pushFrom('stringQuartet', (n) => n.note >= 58 && n.note < 72);
      pushFrom('spiccato', (n) => n.note >= 58 && n.note < 69, 'spiccato');
      pushFrom('pizzicato', (n) => n.note >= 58 && n.note < 69, 'pizzicato');
      break;
    case 'viola':
      pushFrom('stringOrchestra', (n) => n.note >= 48 && n.note < 62);
      pushFrom('stringQuartet', (n) => n.note >= 48 && n.note < 62);
      pushFrom('spiccato', (n) => n.note >= 48 && n.note < 60, 'spiccato');
      pushFrom('pizzicato', (n) => n.note >= 48 && n.note < 60, 'pizzicato');
      break;
    case 'cello':
      pushFrom('stringOrchestra', (n) => n.note >= 36 && n.note < 52);
      pushFrom('stringQuartet', (n) => n.note < 52);
      pushFrom('pizzicato', (n) => n.note >= 36 && n.note < 52, 'pizzicato');
      break;
    case 'contrabass':
      pushFrom('stringOrchestra', (n) => n.note < 44);
      pushFrom('pizzicato', (n) => n.note < 44, 'pizzicato');
      break;
    case 'clarinet':
      pushFrom('bassClarinet');
      break;
    case 'bassoon':
      pushFrom('contrabassoon');
      break;
    case 'trumpet':
      pushFrom('piccoloTrumpet');
      break;
    case 'trombone':
      pushFrom('bassTrombone');
      break;
    case 'pedalHarp':
      pushFrom('lute');
      break;
    case 'cymbals':
      pushFrom('tamTam');
      pushFrom('triangle');
      pushFrom('glockenspiel');
      break;
    case 'granCassa':
      pushFrom('concertSnare');
      break;
    default:
      break;
  }

  return combined;
}

// ── Authentic Physical Instrument Coordinate Maps ────────────────────────────

const WHITE_KEY_OFFSET_IN_OCTAVE: Record<number, number> = {
  0: 0,    // C
  1: 0.58, // C#
  2: 1,    // D
  3: 1.62, // D#
  4: 2,    // E
  5: 3,    // F
  6: 3.55, // F#
  7: 4,    // G
  8: 4.58, // G#
  9: 5,    // A
  10: 5.62,// A#
  11: 6,   // B
};

export function isPianoBlackKey(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

/**
 * Exact 3D local X coordinate (metres) of any of the 88 Steinway Concert Grand keys (`MIDI 21..108`)
 * across a real 1.224 m keybed (`52` white keys × `23.5 mm`), centered at `x = 0`,
 * with bass `A0 (21)` on the pianist's left (`-0.600 m`) and treble `C8 (108)` on the right (`+0.600 m`)!
 */
export function pianoMidiToKeyX(midi: number): number {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  // Compute continuous white-key index relative to A0 (MIDI 21 = index 0; C8 MIDI 108 = index 51)
  const octave = Math.floor(clamped / 12);
  const pc = clamped % 12;
  const whiteFromC0 = octave * 7 + WHITE_KEY_OFFSET_IN_OCTAVE[pc];
  // A0 is MIDI 21: octave 1, pc 9 -> 7 + 5 = 12
  const whiteIndex = whiteFromC0 - 12; // 0 .. 51
  const keybedSpan = 1.224;
  const whiteStep = keybedSpan / 52;
  return -keybedSpan * 0.5 + (whiteIndex + 0.5) * whiteStep;
}

/**
 * Map a live bowed-string MIDI note to a normalized left-hand fingerboard position (`0` = open string
 * near scroll/nut, `1` = high upper-position near bridge).
 */
export function stringMidiToFingerPos(midi: number, rigId: OpusRigId): number {
  const spec = OPUS_RIGS[rigId] ?? OPUS_RIGS.violin1;
  const span = Math.max(12, spec.ceiling - spec.floor);
  return Math.max(0, Math.min(1, (midi - spec.floor) / span));
}

/**
 * Authentic acoustic Bb tenor trombone slide position (`1..7`, returning normalized extension `0..1`
 * where `0` = 1st position closed and `1` = 7th position full ~45 cm extension).
 */
export function tromboneMidiToSlideExtension(midi: number): number {
  const m = Math.round(midi);
  // Real harmonic series natural partials of a Bb trombone (1st position):
  // Bb1(34), Bb2(46), F3(53), Bb3(58), D4(62), F4(65), Ab4(68), Bb4(70), C5(72), D5(74)
  const partials = [34, 46, 53, 58, 62, 65, 68, 70, 72, 74, 77];
  let bestPos = 1;
  let bestDist = 99;
  for (const p of partials) {
    const semiDown = p - m;
    if (semiDown >= 0 && semiDown <= 6) {
      const pos = semiDown + 1; // 1st .. 7th position
      if (pos < bestDist) {
        bestDist = pos;
        bestPos = pos;
      }
    }
  }
  return (bestPos - 1) / 6;
}

/**
 * Map a live timpani MIDI note (`D2 = 38` .. `Bb3 = 58`) to one of the 4 copper Dresden kettles
 * (`0` = 32" bass kettle on timpanist's left .. `3` = 23" soprano kettle on timpanist's right).
 */
export function timpaniMidiToKettleIndex(midi: number): number {
  if (midi <= 42) return 0; // 32" kettle (D2–F#2)
  if (midi <= 47) return 1; // 29" kettle (G2–B2)
  if (midi <= 51) return 2; // 26" kettle (C3–Eb3)
  return 3;                 // 23" kettle (E3–A3)
}

/**
 * Authentic acoustic Bb trumpet / cornet 3-piston valve fingering (`[v1, v2, v3]`, 1 = pressed, 0 = open).
 * Derived directly from the Bb harmonic series partials (concert Bb3, F4, Bb4, D5, F5, Ab5, Bb5)
 * lowered by 0..6 semitones via valve combinations (v2 = -1 st, v1 = -2 st, v1+2 = -3 st, v2+3 = -4 st,
 * v1+3 = -5 st, v1+2+3 = -6 st).
 */
export function trumpetMidiToValves(midi: number): [number, number, number] {
  const m = Math.round(midi);
  // Concert pitches of open Bb trumpet partials (written C4 = concert Bb3 = 58)
  const partials = [58, 65, 70, 74, 77, 80, 82, 86, 89];
  const COMBO: Record<number, [number, number, number]> = {
    0: [0, 0, 0],
    1: [0, 1, 0],
    2: [1, 0, 0],
    3: [1, 1, 0],
    4: [0, 1, 1],
    5: [1, 0, 1],
    6: [1, 1, 1],
  };
  let bestDrop = 0;
  let bestScore = 99;
  for (const p of partials) {
    const drop = p - m;
    if (drop >= 0 && drop <= 6 && drop < bestScore) {
      bestScore = drop;
      bestDrop = drop;
    }
  }
  return COMBO[bestDrop] ?? [0, 0, 0];
}

const STRING_TUNINGS: Record<string, readonly number[]> = {
  bass: [28, 33, 38, 43],       // E1, A1, D2, G2 (Upright & Electric Bass)
  cello: [36, 43, 50, 57],      // C2, G2, D3, A3
  viola: [48, 55, 62, 69],      // C3, G3, D4, A4
  violin: [55, 62, 69, 76],     // G3, D4, A4, E5
  guitar: [40, 45, 50, 55, 59, 64], // E2, A2, D3, G3, B3, E4
  banjo: [48, 55, 62, 69],      // Tenor banjo C3, G3, D4, A4
};

/**
 * Map a sounding MIDI pitch on any bowed or plucked string instrument onto the exact physical string
 * index (`0` = lowest string .. `N-1` = highest string) AND physically accurate logarithmic fingerboard
 * stopping position (`0` = open nut .. `1` = upper register near bridge)!
 */
export function stringMidiToStringAndPos(
  midi: number,
  rigId: OpusRigId,
): { stringIndex: number; fingerPos: number } {
  const family =
    rigId === 'jzBass' || rigId === 'jzElecBass' || rigId === 'contrabass' ? 'bass'
      : rigId === 'cello' ? 'cello'
      : rigId === 'viola' ? 'viola'
      : rigId === 'jzGuitar' || rigId === 'jzElecGuitar' ? 'guitar'
      : rigId === 'jzBanjo' ? 'banjo'
      : 'violin';
  const opens = STRING_TUNINGS[family]!;
  const m = Math.round(midi);
  // Pick the highest open string <= m (keeps left hand in natural low/mid positions before shifting up!)
  let idx = 0;
  for (let i = 0; i < opens.length; i++) {
    if (m >= opens[i]!) idx = i;
  }
  const semi = Math.max(0, m - opens[idx]!);
  // Real equal-temperament string shortening: 1 - 2^(-semi/12), normalized so ~15 semitones spans the board
  const raw = 1 - Math.pow(2, -semi / 12);
  const fingerPos = Math.max(0, Math.min(1, raw / 0.58));
  return { stringIndex: idx, fingerPos };
}
