// How a horn player moves a note after it starts (first user: the 8.9 jazz band).
//
// LYRA's horns set their loudness at the attack and then hold it, with a fixed vibrato that
// switches on after the same delay on every note. Real players never hold still: the vibrato
// arrives late (or not at all), changes speed and width, a long tone swells or sags as the
// breath goes, the pitch leans in from below and sometimes falls off the end, and a long phrase
// runs short of air. This module plans that motion per note, and the renderer drives it every
// block (~5 ms) through the engine's per-voice pitch bend and the chair's breath gain.
//
// Everything is deterministic from the score seed, so every TV joining mid-tune hears the same
// performance.

/** A style's horn habits (one per jazz stop). Widths in cents, rates in Hz. */
export interface HornFeel {
  /** Vibrato width at full bloom (± cents). */
  vibCents: number;
  vibRateHz: number;
  /** Typical straight-tone time before vibrato starts on a long note. */
  vibDelaySec: number;
  /** 0 = vibrato blooms and stays; 1 = it only arrives toward the end of a note (bebop, cool). */
  terminal: number;
  /** Share of notes that lean in from below, and how far (cents). */
  scoopChance: number;
  scoopCents: number;
  /** Share of phrase-ending notes that fall off. */
  fallChance: number;
  /** Share of phrase-ending notes that rise (doit), big-band shouts. */
  doitChance: number;
  /** How much the breath shapes a held note (dB of swell or sag at 1). */
  swellDb: number;
  /** Breath unsteadiness on held notes (dB). */
  wobbleDb: number;
  /** Measurement only (scripts/opus/measureJazzChairs.ts): no per-note intonation scatter, drift
   *  or level scatter, so what is measured is the instrument and not the player's planned motion. */
  bench?: boolean;
}

export const DEFAULT_HORN_FEEL: HornFeel = {
  vibCents: 18, vibRateHz: 5.6, vibDelaySec: 0.3, terminal: 0.3,
  scoopChance: 0.18, scoopCents: 45, fallChance: 0.12, doitChance: 0, swellDb: 3, wobbleDb: 0.6,
};

/** What each instrument does with the style's habits (multipliers). */
interface HornCharacter { vib: number; rate: number; scoop: number; fall: number; swell: number; ampVib: number }
const HORN_CHARACTER: Record<string, HornCharacter> = {
  jzCornet: { vib: 1.1, rate: 1.06, scoop: 1, fall: 1, swell: 1, ampVib: 0.35 },
  jzTrumpet: { vib: 1, rate: 1.04, scoop: 1, fall: 1.3, swell: 1, ampVib: 0.35 },
  jzHarmon: { vib: 0.12, rate: 1, scoop: 0.6, fall: 0.4, swell: 0.8, ampVib: 0.2 },
  jzTrumpets: { vib: 0.75, rate: 1.04, scoop: 0.5, fall: 1.4, swell: 0.7, ampVib: 0.3 },
  jzClarinet: { vib: 1.15, rate: 1.08, scoop: 0.8, fall: 0.5, swell: 1, ampVib: 0.5 },
  jzAlto: { vib: 1, rate: 1, scoop: 1, fall: 1, swell: 1, ampVib: 0.55 },
  jzTenor: { vib: 1.12, rate: 0.94, scoop: 1.25, fall: 1, swell: 1.15, ampVib: 0.6 },
  jzVelvet: { vib: 1.15, rate: 0.92, scoop: 0.8, fall: 0.5, swell: 1.2, ampVib: 0.6 },
  jzBari: { vib: 0.7, rate: 0.9, scoop: 0.8, fall: 0.8, swell: 0.9, ampVib: 0.5 },
  jzSoprano: { vib: 1.4, rate: 1.1, scoop: 1, fall: 0.7, swell: 1, ampVib: 0.55 },
  jzSaxes: { vib: 0.85, rate: 1, scoop: 0.45, fall: 0.8, swell: 0.7, ampVib: 0.45 },
  jzTrombone: { vib: 0.85, rate: 0.9, scoop: 1.7, fall: 1.5, swell: 1, ampVib: 0.3 },
  jzTrombones: { vib: 0.7, rate: 0.9, scoop: 0.8, fall: 1.3, swell: 0.7, ampVib: 0.3 },
  jzTuba: { vib: 0, rate: 1, scoop: 0.2, fall: 0.2, swell: 0.4, ampVib: 0 },
};

/** Chairs that breathe (wind and brass); everything else is untouched. */
export function isBreathingHorn(rig: string): boolean {
  return rig in HORN_CHARACTER;
}

/** Sections (several players on one chair) shape the chair's level more gently. */
const SECTION = new Set(['jzTrumpets', 'jzSaxes', 'jzTrombones']);

export interface HornNoteShape {
  start: number;
  hold: number;
  /** Intonation of this note (cents) and its slow drift. */
  tuneCents: number;
  driftCents: number;
  driftHz: number;
  driftPhase: number;
  /** Lean in from below: start this many cents flat, arrive after scoopSec. */
  scoopCents: number;
  scoopSec: number;
  /** Fall (negative) or doit (positive) over the last endSec of the note. */
  endCents: number;
  endSec: number;
  vibStart: number;
  vibRamp: number;
  vibCents: number;
  vibRateHz: number;
  /** Speed-up toward the end of the note (0.1 = 10 % faster). */
  vibAccel: number;
  vibPhase: number;
  terminal: number;
  /** Level against the written velocity (dB). */
  levelDb: number;
  shape: 'flat' | 'messa' | 'cresc' | 'sag';
  swellDb: number;
  /** Taper at a phrase end (dB at the last moment). */
  taperDb: number;
  wobbleDb: number;
  wobbleHz: number;
  wobblePhase: number;
  ampVibDb: number;
  section: boolean;
}

export interface HornNoteContext {
  at: number;
  hold: number;
  velocity: number;
  /** Silence before and after this note on the same chair (s). */
  gapBefore: number;
  gapAfter: number;
  /** 0 at the first note of the phrase, 1 at its last. */
  phrasePos: number;
  /** Length of the phrase (s), for running short of air. */
  phraseSec: number;
}

/** Small deterministic generator (mulberry32). */
export function hornRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function planHornNote(rig: string, c: HornNoteContext, feel: HornFeel, r: () => number): HornNoteShape {
  const ch = HORN_CHARACTER[rig] ?? HORN_CHARACTER.jzAlto;
  const section = SECTION.has(rig);
  const long = c.hold >= 0.32;
  const phraseEnd = c.gapAfter > 0.3;
  const phraseStart = c.gapBefore > 0.3;
  const gauss = () => (r() + r() + r() - 1.5) * 1.15;

  // Pitch: every player sits a little off the grid, and the note drifts slowly.
  const tuneCents = feel.bench ? 0 : gauss() * (section ? 5 : 3.5);
  const driftCents = feel.bench ? 0 : long ? 2 + r() * 4 : 1;

  // Scoops: more on long notes, on notes after a breath, and on loud ones.
  const scoopOdds = feel.scoopChance * ch.scoop * (long ? 1.4 : 0.5) * (phraseStart ? 1.5 : 1) * (0.7 + 0.6 * c.velocity);
  const scoop = r() < scoopOdds;
  const scoopCents = scoop ? -feel.scoopCents * ch.scoop ** 0.5 * (0.55 + 0.9 * r()) : 0;
  const scoopSec = scoop ? Math.min(c.hold * 0.45, 0.045 + 0.09 * r() + (long ? 0.04 : 0)) : 0;

  // Fall or doit off the end of a phrase.
  let endCents = 0;
  let endSec = 0;
  if (phraseEnd && c.hold >= 0.22) {
    const roll = r();
    if (roll < feel.fallChance * ch.fall) {
      endCents = -(100 + 260 * r() ** 1.5);
      endSec = Math.min(c.hold * 0.5, 0.14 + 0.22 * r());
    } else if (roll < (feel.fallChance * ch.fall) + feel.doitChance * ch.fall) {
      endCents = 150 + 200 * r();
      endSec = Math.min(c.hold * 0.45, 0.12 + 0.12 * r());
    }
  }

  // Vibrato: none on short notes; on long ones it arrives after a straight start that varies.
  const vibOn = c.hold >= 0.26 && ch.vib > 0;
  const terminal = Math.min(1, feel.terminal + (r() - 0.5) * 0.3);
  const vibStart = Math.min(c.hold * 0.8, feel.vibDelaySec * (0.5 + r()) + terminal * c.hold * 0.35);
  const longFactor = Math.min(1, (c.hold - 0.26) / 0.9);
  const vibCents = vibOn ? feel.vibCents * ch.vib * (0.65 + 0.6 * r()) * (0.55 + 0.45 * longFactor) : 0;
  const vibRateHz = feel.vibRateHz * ch.rate * (0.92 + 0.16 * r());

  // Breath: the level of the note against the written one, and how the held tone moves.
  const levelDb = feel.bench ? 0 : gauss() * (section ? 0.6 : 1.1);
  let shape: HornNoteShape['shape'] = 'flat';
  if (c.hold >= 0.5) {
    const s = r();
    shape = phraseEnd ? (s < 0.55 ? 'sag' : s < 0.85 ? 'messa' : 'flat') : s < 0.35 ? 'messa' : s < 0.6 ? 'cresc' : s < 0.85 ? 'sag' : 'flat';
  } else if (c.hold >= 0.25) {
    shape = r() < 0.5 ? 'sag' : 'flat';
  }
  const swellDb = feel.swellDb * ch.swell * (0.6 + 0.7 * r()) * (section ? 0.6 : 1) * (c.hold >= 0.5 ? 1 : 0.45);
  const taperDb = !feel.bench && phraseEnd && c.hold >= 0.3 ? (3 + 4 * r()) * (section ? 0.6 : 1) : 0;
  // Air runs short late in a long phrase: steadier at the start, shakier at the end.
  const tired = c.phraseSec > 3 ? c.phrasePos : c.phrasePos * 0.4;
  const wobbleDb = long ? feel.wobbleDb * (0.6 + 0.8 * r()) * (1 + 0.8 * tired) * (section ? 0.6 : 1) : 0;

  return {
    start: c.at,
    hold: c.hold,
    tuneCents,
    driftCents,
    driftHz: 0.25 + 0.5 * r(),
    driftPhase: r() * Math.PI * 2,
    scoopCents,
    scoopSec,
    endCents,
    endSec,
    vibStart,
    vibRamp: 0.18 + 0.32 * r(),
    vibCents,
    vibRateHz,
    vibAccel: 0.04 + 0.14 * r(),
    vibPhase: r() * Math.PI * 2,
    terminal,
    levelDb: feel.bench ? 0 : levelDb - 1.6 * tired * tired,
    shape,
    swellDb,
    taperDb,
    wobbleDb,
    wobbleHz: 0.7 + 1.6 * r(),
    wobblePhase: r() * Math.PI * 2,
    ampVibDb: ch.ampVib * (vibCents / 20),
    section,
  };
}

const TAU = Math.PI * 2;

/** The note's pitch offset (cents) and breath level (dB) at time `sec`. */
export function hornAt(s: HornNoteShape, sec: number): { cents: number; db: number } {
  const t = Math.max(0, sec - s.start);
  const d = Math.max(0.05, s.hold);
  const u = Math.min(1, t / d);

  let cents = s.tuneCents + s.driftCents * Math.sin(TAU * s.driftHz * t + s.driftPhase);
  if (s.scoopSec > 0 && t < s.scoopSec) {
    const x = t / s.scoopSec;
    cents += s.scoopCents * (1 - x) * (1 - x);
  }

  let db = s.levelDb;
  let vib = 0;
  if (s.vibCents > 0 && t > s.vibStart) {
    const into = t - s.vibStart;
    let depth = s.vibCents * Math.min(1, into / s.vibRamp);
    // terminal vibrato grows toward the release; a blooming one settles a little
    depth *= s.terminal > 0.5 ? 0.45 + 0.55 * u : 1 - 0.12 * u;
    depth *= 1 + 0.22 * Math.sin(TAU * 0.6 * t + s.driftPhase);
    // the rate drifts up as the note goes on (players speed up into the release)
    const rate = s.vibRateHz;
    const phase = TAU * (rate * into + (s.vibAccel * rate * into * into) / (2 * d)) + s.vibPhase;
    vib = Math.sin(phase);
    // a lip or jaw vibrato dips below the pitch more than above it
    cents += depth * (vib - 0.2);
    db += s.ampVibDb * vib * Math.min(1, into / s.vibRamp);
  }

  if (s.endSec > 0 && t > d - s.endSec) {
    const x = Math.min(1, (t - (d - s.endSec)) / s.endSec);
    cents += s.endCents * x * x;
    db -= (s.endCents < 0 ? 9 : 4) * x * x;
  }

  switch (s.shape) {
    case 'messa': db += s.swellDb * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05)), 1.3) - s.swellDb * 0.25; break;
    case 'cresc': db += -s.swellDb * 0.6 + s.swellDb * 1.25 * Math.pow(u, 1.5); break;
    case 'sag': db -= s.swellDb * Math.pow(u, 0.8); break;
    default: break;
  }
  if (s.taperDb > 0 && u > 0.55) db -= s.taperDb * Math.pow((u - 0.55) / 0.45, 1.6);
  if (s.wobbleDb > 0 && t > 0.08) {
    db += s.wobbleDb * (0.65 * Math.sin(TAU * s.wobbleHz * t + s.wobblePhase) + 0.35 * Math.sin(TAU * s.wobbleHz * 2.37 * t + s.driftPhase));
  }
  return { cents, db };
}

/** Horn habits for each 8.9 stop. */
export const JAZZ_HORN_FEEL: Record<string, HornFeel> = {
  // 1920s: wide, quick vibrato, terminal shakes, lots of scoops and smears
  nola: { vibCents: 30, vibRateHz: 6.4, vibDelaySec: 0.18, terminal: 0.15, scoopChance: 0.3, scoopCents: 60, fallChance: 0.18, doitChance: 0, swellDb: 3, wobbleDb: 0.7 },
  'classic-blues': { vibCents: 24, vibRateHz: 5.6, vibDelaySec: 0.25, terminal: 0.3, scoopChance: 0.4, scoopCents: 90, fallChance: 0.3, doitChance: 0, swellDb: 4, wobbleDb: 0.8 },
  kc: { vibCents: 20, vibRateHz: 5.5, vibDelaySec: 0.28, terminal: 0.35, scoopChance: 0.28, scoopCents: 60, fallChance: 0.22, doitChance: 0.04, swellDb: 3.5, wobbleDb: 0.7 },
  'big-band': { vibCents: 18, vibRateHz: 5.8, vibDelaySec: 0.26, terminal: 0.3, scoopChance: 0.18, scoopCents: 45, fallChance: 0.22, doitChance: 0.08, swellDb: 3, wobbleDb: 0.5 },
  broadway: { vibCents: 18, vibRateHz: 5.7, vibDelaySec: 0.24, terminal: 0.2, scoopChance: 0.08, scoopCents: 30, fallChance: 0.05, doitChance: 0, swellDb: 3.5, wobbleDb: 0.45 },
  // bebop: nearly straight tone; vibrato only at the tail of a long note
  bebop: { vibCents: 12, vibRateHz: 5.8, vibDelaySec: 0.42, terminal: 0.8, scoopChance: 0.12, scoopCents: 40, fallChance: 0.1, doitChance: 0, swellDb: 2.2, wobbleDb: 0.45 },
  cool: { vibCents: 9, vibRateHz: 5.2, vibDelaySec: 0.55, terminal: 0.85, scoopChance: 0.1, scoopCents: 35, fallChance: 0.06, doitChance: 0, swellDb: 3, wobbleDb: 0.5 },
  'hard-bop': { vibCents: 16, vibRateHz: 5.6, vibDelaySec: 0.34, terminal: 0.55, scoopChance: 0.28, scoopCents: 55, fallChance: 0.18, doitChance: 0.04, swellDb: 3.5, wobbleDb: 0.6 },
  modal: { vibCents: 11, vibRateHz: 5.3, vibDelaySec: 0.48, terminal: 0.78, scoopChance: 0.18, scoopCents: 45, fallChance: 0.08, doitChance: 0, swellDb: 3.8, wobbleDb: 0.5 },
  bossa: { vibCents: 8, vibRateHz: 4.9, vibDelaySec: 0.6, terminal: 0.9, scoopChance: 0.08, scoopCents: 28, fallChance: 0.04, doitChance: 0, swellDb: 2.8, wobbleDb: 0.35 },
  spiritual: { vibCents: 22, vibRateHz: 5.9, vibDelaySec: 0.28, terminal: 0.45, scoopChance: 0.32, scoopCents: 70, fallChance: 0.16, doitChance: 0.06, swellDb: 4.6, wobbleDb: 0.75 },
  fusion: { vibCents: 14, vibRateHz: 5.8, vibDelaySec: 0.36, terminal: 0.6, scoopChance: 0.22, scoopCents: 50, fallChance: 0.2, doitChance: 0.06, swellDb: 3.2, wobbleDb: 0.45 },
  'modern-jazz': { vibCents: 15, vibRateHz: 5.2, vibDelaySec: 0.42, terminal: 0.65, scoopChance: 0.26, scoopCents: 48, fallChance: 0.12, doitChance: 0.02, swellDb: 3.8, wobbleDb: 0.5 },
  'after-hours': { vibCents: 20, vibRateHz: 5.1, vibDelaySec: 0.4, terminal: 0.45, scoopChance: 0.2, scoopCents: 45, fallChance: 0.08, doitChance: 0, swellDb: 4, wobbleDb: 0.55 },
};
