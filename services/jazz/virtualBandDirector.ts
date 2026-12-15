// Channel 8.9 Blue Lantern & Opus 8.4 — Virtual Musician Band + Musical Director (MD) Feedback Loop.
//
// Turns every tune from a static playback into a living performance led by one of Plajah's canonical
// Chora Session Band virtuosos functioning as Musical Director (MD):
//   • Theo Laurent ("The Professor" — piano / Rhodes / felt piano)
//   • Hezekiah Banks ("Hez" — Hammond B3 organ)
//   • Marcus Bell ("Deacon" — drums, Art Blakey / Buddy Rich bandleader style)
//   • Dwayne Carter ("Low End" — upright & electric bass)
//   • Elena Vasquez ("Maestra" — orchestral strings & concert hall)
//
// Closed-loop performance physics affecting BOTH the actual WASM audio (`OpusRendererCore`) AND the
// 3D musicians' gestures, gaze exchanges, and facial emotion (`ClubCast` / `OrchestraHallStage`):
//   1. Room Air Temperature & Humidity Drift (e.g., 21.0°C -> 24.4°C across a set): physically shifts
//      speed of sound / horn bore pitch warmth (+1..+3.5 cents, ear-corrected) and air HF damping.
//   2. Musical Director Live Coaching Cues (`count-in`, `dig-in`, `lay-back`, `bring-it-down`,
//      `open-up`, `trade-glances`, `stretch-phrase`): dynamically reshape pocket micro-timing,
//      accompaniment vs soloist dynamics, bow/breath bloom, and melodic slur depth — while driving
//      the MD's real-time nods, hand cues, and eye contact on the 3D stage.
//   3. Per-Virtual-Musician Micro-Nuance & Per-Playthrough Salt: every live performance plays with
//      authentic, musically correct human variation (never mechanical, never identical twice), while
//      staying 100% deterministic when `performanceSalt === 0` for automated regression tests.

import type { OpusEventRole, OpusRigId } from '../opus/types';

export type MdCoachingKind =
  | 'count-in'
  | 'lock-pocket'
  | 'dig-in'
  | 'lay-back'
  | 'bring-it-down'
  | 'open-up'
  | 'trade-glances'
  | 'stretch-phrase';

export type EmotionalStyle =
  | 'cool-focused'
  | 'soulful-sway'
  | 'fiery-expressive'
  | 'smiling-pocket';

export interface VirtualMusicianProfile {
  /** Which chair rig this virtual musician plays. */
  rig: OpusRigId;
  /** Canonical Chora player id if this is one of Plajah's main virtual musicians (e.g., 'theo', 'marcus'). */
  rosterId?: string;
  /** Display name (e.g., 'Theo Laurent (MD)'). */
  name: string;
  /** True for the single Musical Director leading & coaching this set. */
  isMd: boolean;
  /** Inherent pocket lean in milliseconds (-6 ahead / eager .. +9 behind / laid back). */
  pocketMs: number;
  /** Vibrato & bow/breath warmth scale (0.85..1.18). */
  vibratoWarmth: number;
  /** Tendency to lean into lyrical micro-slurs / blues scoops (0.2..0.88). */
  slurTendency: number;
  /** Dynamic heat multiplier (0.90..1.12). */
  dynamicHeat: number;
  /** Dominant facial/body performance temperament on stage. */
  emotionalStyle: EmotionalStyle;
  /** Subtle per-player resting intonation warmth in cents (-1.8..+1.8). */
  intonationBiasCents: number;
}

export interface RoomClimateState {
  /** Starting club/hall air temperature (°C, typically 20.6..22.4). */
  startTempC: number;
  /** Stage-lamp & crowd warming across the set (°C, typically +1.2..+2.6). */
  tempRiseC: number;
  /** Relative humidity percentage (40..64%). */
  humidityPct: number;
  /** Derived HF air absorption multiplier (0.90..1.12). */
  airDampScale: number;
}

export interface MdCoachingCue {
  /** Cue start time (seconds into tune). */
  at: number;
  /** Cue end time (seconds into tune). */
  end: number;
  kind: MdCoachingKind;
  /** Short expressive bandstand call (e.g., "Dig in!", "Bring it down", "Lay back in the pocket"). */
  call: string;
  /** Target chair the MD is looking at / coaching (null = whole band). */
  targetRig: OpusRigId | null;
  /** Timing push/pull in ms (-5 ahead .. +10 behind). */
  pocketDeltaMs: number;
  /** Dynamic multiplier for the target soloist (0.84..1.16). */
  soloDynScale: number;
  /** Dynamic multiplier for the backing rhythm/comping band (0.76..1.14). */
  compDynScale: number;
  /** Brightness / air-opening factor (0.85..1.15). */
  brightnessScale: number;
  /** Extra slur / bend expressiveness (0..1). */
  slurBoost: number;
  /** Visual emotion intensity (0..1) for the MD & coached player. */
  emotionBoost: number;
}

export interface VirtualBandPerformance {
  /** Seed combining tune seed + live playthrough salt (0 = deterministic test baseline). */
  performanceSalt: number;
  /** Primary Plajah Virtual Musician acting as Musical Director (MD) for this set. */
  mdRosterId: 'theo' | 'marcus' | 'hez' | 'dwayne' | 'elena';
  mdName: string;
  mdRig: OpusRigId;
  /** Physical room temperature & humidity evolution over the tune. */
  climate: RoomClimateState;
  /** Per-chair virtual musician persona profiles. */
  players: Partial<Record<OpusRigId, VirtualMusicianProfile>>;
  /** Time-ordered MD coaching cues feeding both WASM audio and 3D stage visuals. */
  cues: MdCoachingCue[];
}

export interface LivePerformanceSample {
  /** Micro-timing pocket adjustment in seconds. */
  timingShiftSec: number;
  /** Dynamic gain/velocity multiplier. */
  dynScale: number;
  /** Subtle live pitch warmth/drift in cents (room air temperature + player ear correction). */
  pitchCents: number;
  /** Subtle brightness / filter openness multiplier. */
  brightnessScale: number;
  /** Extra lyrical slur/scoop boost (0..1). */
  slurBoost: number;
  /** Current room temperature at `timeSec` (°C). */
  tempC: number;
  /** Currently active MD coaching cue (if any). */
  cue: MdCoachingCue | null;
  /** Player profile for this rig. */
  player: VirtualMusicianProfile | null;
}

/** Fast deterministic PRNG (Mulberry32). */
function makeRng(seed: number): () => number {
  let s = (seed | 0) || 0x6d2b79f5;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SESSION_NAMES = [
  'Devon Brooks', 'Nadia Sterling', 'Caleb Mercer', 'Tessa Morales',
  'Julian Vance', 'Sonia Patel', 'Andre Whitaker', 'Mina Sato',
  'Victor Alvarez', 'Claire Beaumont', 'Owen Holloway', 'Zara Mensah',
];

const DRUM_CHAIR_SET = new Set<OpusRigId>(['jzKick', 'jzSnare', 'jzTom', 'jzBlock', 'jzRide', 'jzHat', 'jzCrash']);
const WIND_BRASS_SET = new Set<OpusRigId>([
  'jzCornet', 'jzTrumpet', 'jzHarmon', 'jzTrumpets', 'jzTrombone', 'jzTrombones', 'jzTuba',
  'jzClarinet', 'jzAlto', 'jzTenor', 'jzVelvet', 'jzBari', 'jzSoprano', 'jzSaxes',
  'trumpet', 'piccoloTrumpet', 'frenchHorn', 'trombone', 'bassTrombone', 'tuba',
  'flute', 'piccolo', 'oboe', 'englishHorn', 'clarinet', 'bassClarinet', 'bassoon', 'contrabassoon',
]);
const STRING_CHAIR_SET = new Set<OpusRigId>([
  'violin1', 'violin2', 'viola', 'cello', 'contrabass', 'stringQuartet', 'stringOrchestra', 'jzBass', 'jzGuitar', 'jzBanjo',
]);

/** Pick which main Plajah virtual musician functions as Musical Director (MD) for this lineup & style. */
function pickMusicalDirector(
  rigs: readonly OpusRigId[],
  styleId: string | undefined,
  isClassical: boolean,
): { rosterId: VirtualBandPerformance['mdRosterId']; name: string; rig: OpusRigId } {
  const has = new Set(rigs);
  if (isClassical) {
    return { rosterId: 'elena', name: 'Elena Vasquez ("Maestra")', rig: has.has('violin1') ? 'violin1' : rigs[0] ?? 'violin1' };
  }
  if (has.has('jzOrgan') && (styleId === 'hard-bop' || !has.has('jzPiano'))) {
    return { rosterId: 'hez', name: 'Hezekiah Banks ("Hez")', rig: 'jzOrgan' };
  }
  if ((styleId === 'fusion' || styleId === 'modern-jazz' || styleId === 'swing' || styleId === 'big-band' || styleId === 'nola') && (has.has('jzSnare') || has.has('jzRide'))) {
    return { rosterId: 'marcus', name: 'Marcus Bell ("Deacon")', rig: has.has('jzSnare') ? 'jzSnare' : 'jzRide' };
  }
  for (const keysRig of ['jzPiano', 'jzRhodes', 'jzFeltPiano', 'jzUpright'] as OpusRigId[]) {
    if (has.has(keysRig)) {
      return { rosterId: 'theo', name: 'Theo Laurent', rig: keysRig };
    }
  }
  if (has.has('jzBass') || has.has('jzElecBass')) {
    return { rosterId: 'dwayne', name: 'Dwayne Carter ("Low End")', rig: has.has('jzBass') ? 'jzBass' : 'jzElecBass' };
  }
  return { rosterId: 'marcus', name: 'Marcus Bell ("Deacon")', rig: rigs[0] ?? 'jzSnare' };
}

export interface SimpleMarker {
  at: number;
  label: string;
  leadRig?: OpusRigId;
  kind?: string;
}

/**
 * Build a living Virtual Musician Ensemble + Musical Director (MD) feedback plan for a tune.
 *
 * Pass `performanceSalt = 0` for deterministic tests, or a per-playthrough timestamp/counter salt
 * during live playback so no two performances of the same tune are ever robotically identical!
 */
export function buildVirtualBandPerformance(opts: {
  tuneSeed: number;
  durationSec: number;
  rigs: readonly OpusRigId[];
  markers?: readonly SimpleMarker[];
  styleId?: string;
  isClassical?: boolean;
  performanceSalt?: number;
}): VirtualBandPerformance {
  const salt = Math.trunc(opts.performanceSalt ?? 0);
  const rng = makeRng((opts.tuneSeed ^ Math.imul(salt, 0x9e3779b1)) >>> 0);
  const md = pickMusicalDirector(opts.rigs, opts.styleId, Boolean(opts.isClassical));

  // Physical club / concert-hall climate: intimate clubs run warmer & rise more under stage lamps
  const isClub = !opts.isClassical;
  const startTempC = isClub ? 21.0 + rng() * 1.6 : 19.8 + rng() * 1.0;
  const tempRiseC = isClub ? 1.4 + rng() * 1.4 : 0.6 + rng() * 0.8;
  const humidityPct = 42 + rng() * 20;
  // Higher humidity slightly softens ultra-high frequency attenuation; warm dry air adds a touch of crispness
  const airDampScale = Math.max(0.88, Math.min(1.14, 1.04 - (humidityPct - 50) * 0.004 + (startTempC - 21.5) * 0.015));

  const players: Partial<Record<OpusRigId, VirtualMusicianProfile>> = {};
  const styles: EmotionalStyle[] = ['soulful-sway', 'fiery-expressive', 'smiling-pocket', 'cool-focused'];
  let nameIdx = Math.floor(rng() * SESSION_NAMES.length);

  for (const rig of opts.rigs) {
    const isMd = rig === md.rig || (md.rosterId === 'marcus' && DRUM_CHAIR_SET.has(rig));
    const isDrum = DRUM_CHAIR_SET.has(rig);
    const isBass = rig === 'jzBass' || rig === 'jzElecBass' || rig === 'contrabass';
    const isKeys = rig === 'jzPiano' || rig === 'jzUpright' || rig === 'jzRhodes' || rig === 'jzOrgan' || rig === 'jzFeltPiano' || rig === 'concertGrand';

    // Map Plajah's main virtual musicians onto their canonical chairs when present
    let rosterId: string | undefined;
    let name: string;
    if (isMd) {
      rosterId = md.rosterId;
      name = `${md.name} · MD`;
    } else if (isDrum) {
      rosterId = 'marcus';
      name = 'Marcus Bell ("Deacon")';
    } else if (isBass) {
      rosterId = 'dwayne';
      name = 'Dwayne Carter ("Low End")';
    } else if (rig === 'jzOrgan') {
      rosterId = 'hez';
      name = 'Hezekiah Banks ("Hez")';
    } else if (isKeys) {
      rosterId = 'theo';
      name = 'Theo Laurent';
    } else if (rig === 'jzGuitar' || rig === 'jzElecGuitar' || rig === 'jzBanjo') {
      rosterId = 'rosa';
      name = 'Rosa Alvarado ("Rosie")';
    } else if (rig === 'cello') {
      rosterId = 'ingrid';
      name = 'Ingrid Solberg';
    } else if (rig === 'flute' || rig === 'jzClarinet' || rig === 'clarinet') {
      rosterId = 'felix';
      name = 'Felix Hart';
    } else {
      name = SESSION_NAMES[nameIdx % SESSION_NAMES.length]!;
      nameIdx++;
    }

    // Subtle human pocket lean: drummers/bassists anchor tight; horn soloists float slightly behind
    const pocketBase = isDrum ? (rng() - 0.45) * 3.0 : isBass ? (rng() - 0.55) * 3.5 : (rng() - 0.35) * 8.0;
    players[rig] = {
      rig,
      rosterId,
      name,
      isMd,
      pocketMs: Math.max(-6, Math.min(9, pocketBase)),
      vibratoWarmth: 0.88 + rng() * 0.28,
      slurTendency: WIND_BRASS_SET.has(rig) || STRING_CHAIR_SET.has(rig) ? 0.38 + rng() * 0.48 : 0.15 + rng() * 0.25,
      dynamicHeat: 0.93 + rng() * 0.16,
      emotionalStyle: isMd ? 'smiling-pocket' : styles[Math.floor(rng() * styles.length)]!,
      intonationBiasCents: (rng() - 0.5) * 2.8,
    };
  }

  // Build Musical Director live coaching cue timeline from markers (or rhythmic phrase blocks)
  const cues: MdCoachingCue[] = [];
  const dur = Math.max(8, opts.durationSec);
  const markers = opts.markers ?? [];

  // Opening count-in / pocket lock from the MD
  cues.push({
    at: 0,
    end: Math.min(dur, 4.5),
    kind: 'count-in',
    call: 'Lock the pocket',
    targetRig: null,
    pocketDeltaMs: 0,
    soloDynScale: 1.0,
    compDynScale: 0.96,
    brightnessScale: 1.0,
    slurBoost: 0.15,
    emotionBoost: 0.45,
  });

  if (markers.length > 0) {
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i]!;
      const nextAt = i + 1 < markers.length ? markers[i + 1]!.at : dur;
      const span = nextAt - m.at;
      if (span < 3.5) continue;
      const target = m.leadRig ?? null;
      const lbl = m.label.toLowerCase();

      if (lbl.includes('noir') || lbl.includes('breakdown') || lbl.includes('velvet') || lbl.includes('stripped')) {
        // Sultry noir / stripped breakdown: pull the band down so upright bass, lush strings & muted horn breathe intimately
        cues.push({
          at: m.at,
          end: nextAt,
          kind: 'bring-it-down',
          call: 'Velvet hush — let the upright and strings breathe',
          targetRig: target,
          pocketDeltaMs: 6.2,
          soloDynScale: 1.04,
          compDynScale: 0.78,
          brightnessScale: 0.90,
          slurBoost: 0.72,
          emotionBoost: 0.80,
        });
      } else if (lbl.includes('rodeo') || lbl.includes('ritual') || lbl.includes('collision') || lbl.includes('trade')) {
        // Groove-trade / full-force collision: snap tight ahead of the beat with fierce dynamic heat
        cues.push({
          at: m.at,
          end: nextAt,
          kind: 'dig-in',
          call: 'Trade grooves — hit the pocket hard!',
          targetRig: target,
          pocketDeltaMs: -3.6,
          soloDynScale: 1.15,
          compDynScale: 1.10,
          brightnessScale: 1.12,
          slurBoost: 0.50,
          emotionBoost: 0.96,
        });
      } else if (lbl.includes('solo') || m.kind === 'solo') {
        // First half of solo: bring the rhythm section down so soloist speaks intimately; then MD cues "Dig in!"
        const mid = m.at + span * 0.48;
        const hush = rng() < 0.62;
        cues.push({
          at: m.at,
          end: mid,
          kind: hush ? 'bring-it-down' : 'lay-back',
          call: hush ? 'Bring it down — give them room' : 'Lay back in the pocket',
          targetRig: target,
          pocketDeltaMs: hush ? 3.5 : 6.5,
          soloDynScale: 1.06,
          compDynScale: hush ? 0.84 : 0.92,
          brightnessScale: hush ? 0.92 : 0.96,
          slurBoost: 0.55,
          emotionBoost: 0.72,
        });
        cues.push({
          at: mid,
          end: nextAt,
          kind: rng() < 0.55 ? 'dig-in' : 'trade-glances',
          call: rng() < 0.55 ? 'Dig in — lift the chorus!' : 'Eye contact — stretch that phrase',
          targetRig: target,
          pocketDeltaMs: -3.2,
          soloDynScale: 1.13,
          compDynScale: 1.06,
          brightnessScale: 1.08,
          slurBoost: 0.82,
          emotionBoost: 0.95,
        });
      } else if (lbl.includes('out') || lbl.includes('shout') || lbl.includes('coda') || i === markers.length - 1) {
        cues.push({
          at: m.at,
          end: nextAt,
          kind: 'open-up',
          call: 'Open it up — take it home!',
          targetRig: target,
          pocketDeltaMs: -2.0,
          soloDynScale: 1.12,
          compDynScale: 1.09,
          brightnessScale: 1.10,
          slurBoost: 0.65,
          emotionBoost: 0.92,
        });
      } else if (i > 0) {
        const layBack = rng() < 0.5;
        cues.push({
          at: m.at,
          end: nextAt,
          kind: layBack ? 'lay-back' : 'trade-glances',
          call: layBack ? 'Breathe & sit behind it' : 'Smile & lock the groove',
          targetRig: target,
          pocketDeltaMs: layBack ? 5.0 : 1.5,
          soloDynScale: 1.03,
          compDynScale: 0.98,
          brightnessScale: 1.0,
          slurBoost: 0.42,
          emotionBoost: 0.62,
        });
      }
    }
  } else {
    // Fallback periodic MD cues for classical / unmarked scores
    const step = Math.max(8, dur / 6);
    const cycle: MdCoachingKind[] = ['lay-back', 'dig-in', 'bring-it-down', 'stretch-phrase', 'open-up'];
    for (let t = 4.5, k = 0; t < dur - 2; t += step, k++) {
      const kind = cycle[k % cycle.length]!;
      cues.push({
        at: t,
        end: Math.min(dur, t + step),
        kind,
        call: kind === 'bring-it-down' ? 'Subito piano — listen across' : kind === 'open-up' ? 'Full bloom' : 'Breathe together',
        targetRig: null,
        pocketDeltaMs: kind === 'lay-back' || kind === 'stretch-phrase' ? 5.5 : kind === 'dig-in' ? -2.5 : 0,
        soloDynScale: kind === 'open-up' || kind === 'dig-in' ? 1.08 : kind === 'bring-it-down' ? 0.90 : 1.0,
        compDynScale: kind === 'bring-it-down' ? 0.85 : kind === 'open-up' ? 1.06 : 0.98,
        brightnessScale: kind === 'bring-it-down' ? 0.92 : kind === 'open-up' ? 1.07 : 1.0,
        slurBoost: kind === 'stretch-phrase' ? 0.72 : 0.40,
        emotionBoost: kind === 'open-up' || kind === 'dig-in' ? 0.85 : 0.60,
      });
    }
  }

  return {
    performanceSalt: salt,
    mdRosterId: md.rosterId,
    mdName: md.name,
    mdRig: md.rig,
    climate: { startTempC, tempRiseC, humidityPct, airDampScale },
    players,
    cues,
  };
}

/** Find the active MD coaching cue at `timeSec` (O(K), tiny cue array). */
export function activeMdCueAt(perf: VirtualBandPerformance | undefined, timeSec: number): MdCoachingCue | null {
  if (!perf || perf.cues.length === 0) return null;
  for (let i = perf.cues.length - 1; i >= 0; i--) {
    const c = perf.cues[i]!;
    if (timeSec >= c.at && timeSec <= c.end) return c;
  }
  return null;
}

/**
 * Evaluate the live Virtual Musician + MD Coaching + Room Air Temperature physical modulation
 * for a single chair at `timeSec`. Called inside `OpusRendererCore` AND mirrored on the 3D stage.
 */
export function evaluatePerformanceAt(
  perf: VirtualBandPerformance | undefined,
  rigId: OpusRigId,
  timeSec: number,
  durationSec: number,
  role: OpusEventRole = 'harmony',
): LivePerformanceSample {
  if (!perf) {
    return {
      timingShiftSec: 0,
      dynScale: 1,
      pitchCents: 0,
      brightnessScale: 1,
      slurBoost: 0,
      tempC: 21.5,
      cue: null,
      player: null,
    };
  }
  const player = perf.players[rigId] ?? null;
  const cue = activeMdCueAt(perf, timeSec);
  const prog = Math.max(0, Math.min(1, timeSec / Math.max(10, durationSec)));
  const tempC = perf.climate.startTempC + perf.climate.tempRiseC * prog;
  const dTemp = tempC - 21.0;

  // Smooth cue fade-in/out over 0.65 s so MD calls never jump abruptly
  let cueMix = 0;
  if (cue) {
    const inF = Math.min(1, (timeSec - cue.at) / 0.65);
    const outF = Math.min(1, (cue.end - timeSec) / 0.65);
    cueMix = Math.max(0, Math.min(inF, outF));
  }

  const isTarget = !cue?.targetRig || cue.targetRig === rigId || role === 'melody';
  const rawDyn = cue ? (isTarget ? cue.soloDynScale : cue.compDynScale) : 1.0;
  const dynScale = (1 + (rawDyn - 1) * cueMix) * (player?.dynamicHeat ?? 1.0);

  // Micro-timing pocket: player's natural groove lean + MD pocket pull/push
  const pocketMs = (player?.pocketMs ?? 0) + (cue ? cue.pocketDeltaMs * cueMix : 0);
  const timingShiftSec = Math.max(-0.012, Math.min(0.014, pocketMs * 0.001));

  // Physical air temperature & organic ear-corrected intonation drift:
  // Brass/reeds sharpen gently in warm air (~+1.1 cents/°C residual after lip correction);
  // wooden strings relax faintly (~-0.45 cents/°C) and breathe slowly with a 19 s musical wave.
  const breathWave = Math.sin(timeSec * 0.33 + (player?.pocketMs ?? 0) * 0.7) * 0.9;
  const thermalCents = WIND_BRASS_SET.has(rigId)
    ? dTemp * 1.05
    : STRING_CHAIR_SET.has(rigId)
      ? -dTemp * 0.42
      : 0;
  const pitchCents = Math.max(-4.5, Math.min(4.5, (player?.intonationBiasCents ?? 0) * 0.65 + thermalCents + breathWave));

  const brightnessScale = (1 + ((cue?.brightnessScale ?? 1.0) - 1) * cueMix) * (1 + (21.5 - tempC) * 0.012);
  const slurBoost = (player?.slurTendency ?? 0.35) * 0.45 + (cue ? cue.slurBoost * cueMix * 0.55 : 0);

  return {
    timingShiftSec,
    dynScale: Math.max(0.72, Math.min(1.22, dynScale)),
    pitchCents,
    brightnessScale: Math.max(0.82, Math.min(1.18, brightnessScale)),
    slurBoost: Math.max(0, Math.min(1, slurBoost)),
    tempC,
    cue,
    player,
  };
}
