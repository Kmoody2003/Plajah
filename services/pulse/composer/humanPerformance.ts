// Pulse 8.3 — Unified Human Studio Musician Performance Pass (All 7 Seats + Drums).
//
// Ensures EVERY instrument in the ensemble feels human-played, emotionally phrased, and mutually
// attentive — never isolated pockets of expression surrounded by robotic MIDI stems:
//   1. Unified Pocket Gravity: subtle, intentional per-seat timing lean from `BandGrooveProfile`
//      (anchor downbeat kicks & section edges remain rock-solid for DJ sync and pre-drop breaths).
//   2. Emotional Phrase Dynamics Across ALL Seats: bass, harmony, keys, pad, lead, unique, guest
//      and drums all breathe across 4-bar / 8-bar phrases and section storytelling arcs.
//   3. Cross-Seat Musical Conversation: harmony & pad gently duck (-10..-14%) in the vocal range
//      during accented lead/unique climaxes, and step forward (+6%) during melodic breath gaps.
//   4. Human Articulation & Legato Contrast: connected legato overlap on singing stepwise/sliding
//      lines vs crisp breathing separation on rhythmic stabs.
//
// 100% deterministic per event from `(seed, beat, seat, midi)` — NEVER uses a sequential PRNG
// across sections, guaranteeing shared Drop 1 & Drop 2 stay bit-identical across all devices.

import type { PulseDrumHit, PulseNoteEvent, PulseSeatId, PulseSectionKind } from '../algorithms';
import type { BandGrooveProfile } from './bandGroove';

export interface PerformanceSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique?: boolean;
}

export interface HumanPerformanceReport {
  notesShaped: number;
  hitsShaped: number;
  pocketDuckingEvents: number;
  legatoConnections: number;
}

const clampVel = (v: number) => Math.max(0.08, Math.min(1, v));

function hash01(seed: number, a: number, b: number): number {
  let x = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

const SEAT_SALT: Record<PulseSeatId, number> = {
  bass: 101,
  harmony: 211,
  keys: 307,
  pad: 409,
  lead: 503,
  unique: 613,
  guest: 709,
};

const SECTION_DYN: Record<PulseSectionKind, { lo: number; hi: number }> = {
  intro: { lo: 0.84, hi: 0.96 },
  groove: { lo: 0.92, hi: 1.00 },
  build: { lo: 0.86, hi: 1.05 },
  drop: { lo: 0.96, hi: 1.04 },
  breakdown: { lo: 0.78, hi: 0.90 },
  unique: { lo: 0.86, hi: 0.98 },
  outro: { lo: 0.92, hi: 0.76 },
};

/**
 * Apply unified human phrasing, pocket gravity, cross-seat breathing, and articulation contrast
 * across EVERY seat and drum voice in place. Deterministic and device-safe.
 */
export function applyHumanPerformance(opts: {
  notes: PulseNoteEvent[];
  hits: PulseDrumHit[];
  kicks: number[];
  sections: PerformanceSection[];
  session?: import('./choraSession').PulseSession;
  groove: BandGrooveProfile;
  seed: number;
}): HumanPerformanceReport {
  const { notes, hits, sections, groove, seed } = opts;
  const rep: HumanPerformanceReport = {
    notesShaped: 0,
    hitsShaped: 0,
    pocketDuckingEvents: 0,
    legatoConnections: 0,
  };

  if (!sections.length) return rep;

  // Section lookup & boundary protection (never slide any event across a section cut or into a pre-drop breath!)
  const edges = sections.map((s) => s.startBar * 4);
  const nearEdge = (beat: number) => edges.some((e) => beat > e - 1.05 && beat < e + 0.08);
  const sectionOf = (beat: number): { sec: PerformanceSection; dropIdx: number } | null => {
    const bar = Math.floor(beat / 4 + 1e-6);
    let dropIdx = 0;
    for (const sec of sections) {
      if (sec.section === 'drop') dropIdx++;
      if (bar >= sec.startBar && bar < sec.startBar + sec.bars) {
        return { sec, dropIdx };
      }
    }
    return null;
  };

  // Build half-beat melody presence map STRICTLY from shared `lead` notes (never device-only `unique`
  // notes, so a listener's private section can never shift harmony velocities at a shared drop edge!).
  const melodyClimaxSlot = new Map<number, number>();
  const melodyActiveSlot = new Set<number>();
  for (const n of notes) {
    if (n.seat !== 'lead') continue;
    const s0 = Math.floor(n.beat * 2);
    const s1 = Math.floor((n.beat + Math.max(0.25, n.len)) * 2);
    for (let s = s0; s <= s1; s++) {
      melodyActiveSlot.add(s);
      if (n.len >= 0.45 && n.vel >= 0.76) {
        melodyClimaxSlot.set(s, Math.max(melodyClimaxSlot.get(s) ?? 0, n.vel));
      }
    }
  }

  // ── 1. Unified Performance Shaping Across ALL 7 Instrumental Seats ──
  for (const n of notes) {
    const info = sectionOf(n.beat);
    if (!info) continue;
    const { sec, dropIdx } = info;
    const bar = Math.floor(n.beat / 4 + 1e-6);
    const barInSec = Math.max(0, bar - sec.startBar);
    const secProg = barInSec / Math.max(1, sec.bars - 1);
    const inBar = n.beat - bar * 4;
    const beatKey = Math.round(n.beat * 960);
    const salt = SEAT_SALT[n.seat] + n.midi * 17;

    // 1a. Section storytelling + 4/8-bar phrase breathing swell across ALL seats
    const dynRange = SECTION_DYN[sec.section];
    const secGain = dynRange.lo + (dynRange.hi - dynRange.lo) * secProg;
    const drop2Boost = sec.section === 'drop' && dropIdx >= 2 ? 1.035 : 1.0;
    const phrasePos4 = (barInSec % 4) / 3; // 0..1 across 4-bar phrase
    const phraseWave = 0.94 + 0.09 * Math.sin(phrasePos4 * Math.PI);
    const touchJitter = 0.96 + hash01(seed, beatKey, salt) * 0.08;

    let seatMul = secGain * drop2Boost * phraseWave * touchJitter;

    if (n.seat === 'bass') {
      // Bassline musical contour: authoritative Beat-1 anchor, expressive turnaround push on Beat 4,
      // gentle groove bounce on mid-bar notes (never flat uniform bass velocity!).
      const onDownbeat = inBar < 0.08;
      const turnaroundPush = inBar >= 3.2 && barInSec % 4 === 3;
      if (onDownbeat) seatMul *= 1.05;
      else if (turnaroundPush) seatMul *= 1.06;
      else if (n.vel < 0.62) seatMul *= 0.88; // keep muted ghost notes truly ghostly
    } else if (n.seat === 'harmony' || n.seat === 'keys' || n.seat === 'pad') {
      // Cross-seat musical conversation: tuck politely when lead/unique sings an emotional climax
      // in the overlapping mid-high vocal register (MIDI 58..80); bloom in melodic breath pockets!
      const slot = Math.floor(n.beat * 2);
      const climax = melodyClimaxSlot.get(slot) ?? 0;
      const leadResting = !melodyActiveSlot.has(slot) && !melodyActiveSlot.has(slot - 1) && !melodyActiveSlot.has(slot + 1);
      if (climax >= 0.78 && n.midi >= 58 && n.midi <= 80 && !sec.isUnique) {
        seatMul *= n.seat === 'pad' ? 0.86 : 0.89;
        rep.pocketDuckingEvents++;
      } else if (leadResting && sec.section === 'drop') {
        seatMul *= 1.05;
      }
    } else if (n.seat === 'lead' || n.seat === 'unique' || n.seat === 'guest') {
      // Singing lines: accentuate offbeat pushes and leaps, soften fast passing ornaments
      if (n.accent) seatMul *= 1.04;
      if (n.len <= 0.16) seatMul *= 0.84;
    }

    // Guest notes already carry their Chora performance.
    const touch = n.seat === 'guest' ? undefined : opts.session?.[n.seat].traits;
    if (touch) {
      seatMul *= 1 + (n.vel - 0.65) * (touch.dynamics - 0.5) * 0.6;
      if (n.seat === 'bass' && !n.slide && n.len < 1)
        n.len *= 1 - 0.2 * touch.space;
    }
    n.vel = clampVel(n.vel * seatMul);

    // 1b. Unified Intentional Band Pocket Lean (NOT random scatter!)
    if (!nearEdge(n.beat)) {
      let lean = (groove.seatPocket[n.seat] ?? 0) + (touch?.pocket ?? 0) * 0.7;
      const micro = (hash01(seed, beatKey, salt + 3) - 0.5) * 0.008;
      if (n.seat === 'bass') {
        // Keep Beat 1 rock-solid near the kick; let syncopated/sliding notes lean naturally in the pocket
        const onBeat1 = inBar < 0.06;
        lean = onBeat1 ? lean * 0.35 : lean + (n.slide ? 0.004 : 0);
      } else if (n.seat === 'lead' || n.seat === 'unique' || n.seat === 'guest') {
        // Vocal push-pull rubato: slightly eager on short pickups/anticipations, relaxed on sustained peaks
        lean += n.len >= 0.85 ? 0.006 : inBar >= 3.4 ? -0.005 : 0;
      }
      n.beat = Math.max(0, n.beat + lean + micro);
    }
    rep.notesShaped++;
  }

  // ── 2. Human Articulation & Connected Legato Phrasing on Melodic & Sliding Lines ──
  const bySeat = new Map<PulseSeatId, PulseNoteEvent[]>();
  for (const n of notes) {
    if (n.seat !== 'lead' && n.seat !== 'unique' && n.seat !== 'guest' && n.seat !== 'bass') continue;
    let list = bySeat.get(n.seat);
    if (!list) bySeat.set(n.seat, (list = []));
    list.push(n);
  }
  for (const [seat, line] of bySeat) {
    line.sort((a, b) => a.beat - b.beat);
    for (let i = 0; i < line.length - 1; i++) {
      const cur = line[i];
      const next = line[i + 1];
      const gap = next.beat - (cur.beat + cur.len);
      const stepIv = Math.abs(next.midi - cur.midi);
      // Connect genuine legato/sliding melodic intervals slightly across the transition.
      // For monophonic bass, keep slide overlap tiny (+0.008 beats) so portamento triggers cleanly
      // without smearing a bar-end chromatic approach note into the next bar's downbeat harmony!
      if (seat === 'bass') {
        const isSlide = Boolean(cur.slide || next.slide);
        if (isSlide && gap > -0.01 && gap <= 0.12 && !nearEdge(next.beat)) {
          cur.len = Math.min(cur.len + Math.min(0.03, gap + 0.008), next.beat - cur.beat + 0.008);
          rep.legatoConnections++;
        } else if (cur.beat + cur.len > next.beat - 0.004) {
          cur.len = Math.max(0.08, next.beat - cur.beat - 0.004);
        }
      } else if ((cur.slide || next.slide || (stepIv >= 1 && stepIv <= 3 && cur.len >= 0.35)) && gap > -0.01 && gap <= 0.14 && !nearEdge(next.beat)) {
        cur.len = Math.min(cur.len + Math.min(0.05, gap + 0.025), next.beat - cur.beat + 0.03);
        rep.legatoConnections++;
      }
    }
  }

  // ── 3. Human Drummer Breathing Dynamics & Intentional Limb Pocket ──
  // Anchor downbeat kicks (`step % 4 === 0`) stay phase-locked so sidechain kicks stay 100% synced!
  for (const h of hits) {
    const info = sectionOf(h.beat);
    if (!info) continue;
    const { sec, dropIdx } = info;
    const bar = Math.floor(h.beat / 4 + 1e-6);
    const barInSec = Math.max(0, bar - sec.startBar);
    const phrase8 = barInSec % 8;
    const beatKey = Math.round(h.beat * 960);
    const voiceSalt = h.drum.charCodeAt(0) * 37 + h.drum.length * 13;

    // 8-bar drummer energy wave: settles in bars 1-2, lifts bars 5-6, drives bar 8 into turnaround
    const drumWave = phrase8 === 7 ? 1.05 : phrase8 >= 4 ? 1.02 : phrase8 === 1 ? 0.96 : 0.99;
    const drop2Lift = sec.section === 'drop' && dropIdx >= 2 ? 1.03 : 1.0;
    const touch = opts.session?.[/conga|bongo|clave|cowbell|shaker|tamb|perc/i.test(h.drum) ? 'percussion' : 'drums'].traits;
    const wristTouch = 1 + (hash01(seed, beatKey, voiceSalt) - 0.5) * (0.06 + 0.12 * (touch?.dynamics ?? 0.5));

    if (h.drum === 'ghostSnare') {
      // Keep ghost snares genuinely soft & human (never harsh machine-gun hits)
      h.vel = clampVel(Math.min(0.46, h.vel * drumWave * wristTouch));
    } else if (h.drum !== 'kick' && h.drum !== 'subKick' && h.drum !== 'crash') {
      h.vel = clampVel(h.vel * drumWave * drop2Lift * wristTouch);
    }

    // Apply subtle groove-profile drum limb pocket (strictly NEVER moving kicks so `track.kicks` stays 100% exact!)
    if (h.drum !== 'kick' && h.drum !== 'subKick' && !nearEdge(h.beat)) {
      const pocketLean = (groove.drumPocket[h.drum] ?? 0) * 0.35 + (touch?.pocket ?? 0) * 0.7;
      const limbMicro = (hash01(seed, beatKey, voiceSalt + 5) - 0.5) * (0.009 - 0.008 * (touch?.tightness ?? 0.5));
      h.beat = Math.max(0, h.beat + pocketLean + limbMicro);
    }
    rep.hitsShaped++;
  }

  return rep;
}
