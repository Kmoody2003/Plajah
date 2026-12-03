// The hymn director — the Endless Hour's music, led by written sacred music instead of a drone pad.
//
// It plans the hour as a sequence of SECTIONS, each a texture with only a few players, and scores
// every note up front from the seed (so every viewer hears the same thing, and an offline render
// equals a live one). Textures, lightest to fullest:
//
//   silence       near-silence: the room, the reverb, perhaps one bowl
//   sparse        a frame drum on the top of the breath, a temple bowl now and then, lots of air
//   solo          one player alone with a hymn tune: ney, alto flute, cello, harp or felt piano
//   chant         plainsong (a written chant or a psalm tone) over a bourdon that lasts only as
//                 long as the chant does
//   organum       the chant doubled a fourth below — the oldest polyphony there is
//   tintinnabuli  Pärt's two voices on harp: a stepwise melody with the tonic triad ringing round
//                 it, over a low pedal
//   chorale       a hymn in four parts on the choir (or strings, or a trombone choir), the first
//                 verse often given to a solo instrument, bass doubling the full verses, Amen
//   arpeggio      the Mycelial Ensemble conducting harp and synth arpeggios over a hymnal
//                 progression, bass on the roots, a frame drum on some chord changes
//   processional  the fullest: chorale with soft frame drum and bass — rare, Turn and Return only
//
// The director is agentic in the sense that matters for listening: it decides what comes next from
// what just happened. It never repeats a texture back to back, follows anything full with something
// light (often near-silence), sends the choir away for long stretches, leans on chant and solo in
// Depth, saves the fullest moments for the Turn and Return, and lifts a minor-mode hour into its
// major at the Turn — the Picardy third writ large: whole, balanced, and then a little transcendent.
// Procedure only fills in detail (which syllable of a psalm tone, a passing note, a velocity).

import type { ArcPhase, SessionState } from './emotionalEngine';
import type { Intention } from './autonomousProducer';
import { performBand, phraseTime, type BandChart, type ChartPhrase, type TalkLine } from './hymnBand';
import {
  HYMNAL, MINOR_MODES, PROGRESSIONS, chordPcs, degreeSemis, harmonize, homeCadence, psalmTone,
  tintinnabuli, voiceSATB, type Chord, type ModeName, type Tune,
} from './hymnal';

export type Texture = 'silence' | 'sparse' | 'solo' | 'chant' | 'organum' | 'tintinnabuli' | 'chorale' | 'arpeggio' | 'processional';

/**
 * The instruments a section can call on. The runner owns how each is built:
 *   choir  CANTUS vault/vespers   chant  CANTUS plainsong/Hildegard   ison   ISON bourdon
 *   ney    PNEUMA ney             bowl   VELA temple rin              gong   VELA Deep Wash gong
 *   harp   LYRA pedal harp        piano  LYRA felt piano              flute  LYRA alto flute
 *   cello  LYRA cello             brass  LYRA trombone chorale        strings ARCO sul tasto
 *   pluck  ONDA meditation pluck  drum   SOMA frame drum              bass   BAJO bowed contrabass
 */
export type RigId = 'choir' | 'chant' | 'ison' | 'ney' | 'bowl' | 'gong' | 'harp' | 'piano' | 'flute' | 'cello' | 'violin' | 'brass' | 'strings' | 'pluck' | 'drum' | 'bass';

/** Highest note each rig may play. Meditation has no place for piercing highs — a ney or a temple
 *  rin up around C6 reads as a yelp or a mosquito, not as calm. Everything sits at or below ~G5. */
export const CEILING: Record<RigId, number> = {
  choir: 72, chant: 69, ison: 62, ney: 72, flute: 74, bowl: 69, gong: 60, harp: 76, piano: 76,
  cello: 67, violin: 76, brass: 69, strings: 74, pluck: 74, drum: 127, bass: 52,
};

/** Who plays each rig, from the Chora Session Band (and the schola). For the guide and logs. */
export const RIG_PERFORMER: Record<RigId, string> = {
  choir: 'The Schola', chant: 'The Schola', ison: 'The Schola', ney: 'Felix', flute: 'Felix',
  bowl: 'Amara', gong: 'Amara', drum: 'Amara', harp: 'Theo', piano: 'Theo', cello: 'Ingrid',
  violin: 'Priya', brass: 'The Brass Choir', strings: 'The String Quartet', pluck: 'Nova', bass: 'Dwayne',
};

export interface HymnEvent {
  at: number;
  rig: RigId;
  /** MIDI note (before the runner's inflection transpose). For `drum`, an OFFSET from the preset's home note. */
  note: number;
  velocity: number;
  holdSec: number;
  pan: number;
}

export interface HymnSection {
  at: number;
  end: number;
  texture: Texture;
  rigs: RigId[];
  mode: ModeName;
  tune?: string;
  /** Short human description: "Chorale · Shelter · The Schola, Felix, Dwayne". */
  label: string;
}

export interface HymnScore {
  sections: HymnSection[];
  events: HymnEvent[];
  mode: ModeName;
  tonicPc: number;
  /** Rigs needed at or soon after `t` (for pre-warming) — sections starting within `aheadSec`. */
  rigsAround(t: number, aheadSec: number): Set<RigId>;
  sectionAt(t: number): HymnSection | null;
  /** Everything said in the room: the producer's talkback, the players' answers, the composer council. */
  talk: TalkLine[];
}

export interface HymnOptions {
  seed: number;
  durationSec: number;
  stateAt: (t: number) => SessionState;
  intention?: Intention;
  /** The Inflection song's colour, if one is recent: its mode is followed, its energy weights the textures. */
  song?: { mode?: string; energy: number; brightness: number; strength: number } | null;
  /** Instruments the device can afford at once (2 small, 3 typical, 4 strong). */
  maxRigs?: number;
  /** Strings and brass are the heaviest engines; allow only on strong devices. */
  heavy?: boolean;
  /** The Turn's moment, for its gong. */
  turnAt?: number;
  /** Force a tonic (pitch class). Default: C when a song is steering the key, else from the seed. */
  tonicPc?: number;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// Strings and the plucked synth only, and always a tune (the user, 2026-12-03: "no melody, just random
// notes"; bells, choir and drums read as metallic). Three textures carry the whole hour:
//   solo      a hymn tune on violin or cello over Nova's sparse arpeggiated pluck
//   arpeggio  the same, fuller: the tune, the pluck arpeggios and Dwayne's bass
//   chorale   the string quartet in four parts, the tune on top, the bass under it
// The older textures (chant, organum, tintinnabuli, bowls, drums) stay in the code but are never chosen.
const FULL: Texture[] = ['chorale', 'processional'];
const LIGHT: Texture[] = ['solo', 'arpeggio'];
const MELODIC: Texture[] = ['solo', 'arpeggio'];

/** Base weight of each texture per phase. */
const WEIGHTS: Record<Texture, Record<ArcPhase, number>> = {
  silence:      { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
  sparse:       { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
  solo:         { arrival: 1.2, settling: 1.0, depth: 1.2, turn: 0.8, return: 0.9 },
  chant:        { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
  organum:      { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
  tintinnabuli: { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
  chorale:      { arrival: 0.3, settling: 0.9, depth: 0.5, turn: 1.2, return: 1.3 },
  arpeggio:     { arrival: 0.8, settling: 1.1, depth: 0.8, turn: 1.1, return: 1.2 },
  processional: { arrival: 0, settling: 0, depth: 0, turn: 0, return: 0 },
};

function pickWeighted<T>(items: Array<[T, number]>, r: () => number): T {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return items[0][0];
  let x = r() * total;
  for (const [it, w] of items) { x -= Math.max(0, w); if (x <= 0) return it; }
  return items[items.length - 1][0];
}

function baseModeFor(intention: Intention | undefined, r: () => number): ModeName {
  switch (intention) {
    case 'rest': return r() < 0.5 ? 'mixolydian' : 'ionian';
    case 'ease': return r() < 0.6 ? 'ionian' : 'lydian';
    case 'release': return r() < 0.55 ? 'dorian' : 'aeolian';
    case 'clarity': return r() < 0.65 ? 'lydian' : 'ionian';
    case 'sleep': return r() < 0.5 ? 'dorian' : 'aeolian';
    default: return pickWeighted<ModeName>([['ionian', 1], ['dorian', 1.2], ['mixolydian', 0.8], ['aeolian', 0.8], ['lydian', 0.7]], r);
  }
}

/** The major the hour lifts into after the Turn. */
function liftOf(mode: ModeName, intention?: Intention): ModeName {
  if (!MINOR_MODES.includes(mode)) return mode;
  return intention === 'clarity' ? 'lydian' : mode === 'dorian' ? 'mixolydian' : 'ionian';
}

export function composeHymnal(opts: HymnOptions): HymnScore {
  const r = rng(opts.seed ^ 0x48594d4e);
  const { stateAt, durationSec, intention } = opts;
  const maxRigs = Math.max(1, Math.min(4, opts.maxRigs ?? 3));
  const heavy = opts.heavy ?? false;
  const song = opts.song && opts.song.strength > 0.3 ? opts.song : null;
  const songMode = song?.mode ? (song.mode === 'major' ? 'ionian' : song.mode === 'minor' ? 'aeolian' : song.mode as ModeName) : null;
  const baseMode: ModeName = songMode && songMode in PROGRESSIONS ? songMode : baseModeFor(intention, r);
  const lifts = MINOR_MODES.includes(baseMode) && intention !== 'release' && intention !== 'sleep' && r() < 0.7;
  const turnAt = opts.turnAt ?? durationSec * 0.6;
  const modeAt = (t: number): ModeName => (lifts && t >= turnAt ? liftOf(baseMode, intention) : baseMode);
  const tonicPc = opts.tonicPc ?? (song ? 0 : [2, 0, 5, 7, 9, 4][Math.floor(r() * 6)]);
  // Tonic placed so a soprano line sits around D4–E5 and the schola around D3.
  const sopranoTonic = 60 + (tonicPc > 6 ? tonicPc - 12 : tonicPc);
  const energy = song?.energy ?? 0.4;

  const events: HymnEvent[] = [];
  const sections: HymnSection[] = [];
  const ev = (at: number, rig: RigId, note: number, velocity: number, holdSec: number, pan: number) => {
    if (at < 0 || at >= durationSec) return;
    // No shrill top: anything above the rig's ceiling folds down an octave (drum notes are offsets).
    if (rig !== 'drum') { const top = CEILING[rig]; while (note > top) note -= 12; }
    events.push({ at, rig, note, velocity: Math.max(0.02, Math.min(0.6, velocity)), holdSec: Math.max(0.05, holdSec), pan: Math.max(-1, Math.min(1, pan)) });
  };

  const B = (t: number) => Math.max(5, Math.min(14, stateAt(t).breathRate));
  /** The next breath start at or after t — phrases begin with an in-breath. */
  const nextBreath = (t: number) => { const s = stateAt(t); return t + ((1 - s.breathPhase) % 1) * Math.max(4, s.breathRate); };
  // A walking hymn pulse (~48-80 bpm), not a dirge: the old 1.1-2.4 s beat turned every line into long held notes.
  const beatAt = (t: number) => Math.max(0.75, Math.min(1.25, B(t) / 6));

  const recentTunes: string[] = [];
  let sectionTune: string | undefined;
  /** Set by a renderer that wants the band to play part of its section. */
  let pendingChart: BandChart | null = null;
  const talk: TalkLine[] = [];
  const pickTune = (kind: 'hymn' | 'chant', phase: ArcPhase, mode: ModeName): Tune => {
    const wantMood = phase === 'depth' ? ['still', 'dark'] : phase === 'turn' || phase === 'return' ? ['rising', 'tender'] : phase === 'arrival' ? ['still', 'tender'] : ['tender', 'still', 'rising'];
    const minor = MINOR_MODES.includes(mode);
    const pool = HYMNAL.filter((t) => t.kind === kind);
    const choice = pickWeighted(pool.map((t) => {
      let w = 1;
      if (wantMood.includes(t.mood)) w *= 2.2;
      if (MINOR_MODES.includes(t.mode) === minor) w *= 1.8;
      if (recentTunes.includes(t.id)) w *= 0.05;
      if (intention === 'sleep' && t.mood === 'rising') w *= 0.2;
      return [t, w] as [Tune, number];
    }), r);
    recentTunes.push(choice.id);
    sectionTune = choice.id;
    if (recentTunes.length > 4) recentTunes.shift();
    return choice;
  };

  /** Fit a degree line into a MIDI range by octaves, given a tonic. */
  const fit = (mode: ModeName, tonic: number, degs: number[], lo: number, hi: number): number => {
    const notes = degs.map((d) => tonic + degreeSemis(mode, d));
    const min = Math.min(...notes), max = Math.max(...notes);
    let shift = 0;
    while (min + shift < lo && max + shift + 12 <= hi + 6) shift += 12;
    while (max + shift > hi && min + shift - 12 >= lo - 6) shift -= 12;
    return tonic + shift;
  };

  // ── renderers ────────────────────────────────────────────────────────────────

  /** A single line of a tune on one rig. Returns when it ends. */
  const playLine = (start: number, tune: Tune, phraseIdx: number[], rig: RigId, range: [number, number], plucked: boolean, mode: ModeName, opts2: { augment?: number; ornament?: boolean; vel: number; pan: number; echo?: RigId | null }): number => {
    const allDegs = phraseIdx.flatMap((i) => tune.phrases[i].notes.map(([d]) => d));
    const tonic = fit(mode, sopranoTonic, allDegs, range[0], range[1]);
    let t = start;
    for (const pi of phraseIdx) {
      t = nextBreath(t);
      const beat = beatAt(t) * (opts2.augment ?? 1);
      const ph = tune.phrases[pi];
      const n = ph.notes.length;
      ph.notes.forEach(([deg, beats], i) => {
        const last = i === n - 1;
        const dur = beats * beat + (last ? beat : 0);           // the phrase's fermata
        const arch = 0.82 + 0.3 * Math.sin(Math.PI * Math.min(1, (i + 0.5) / n * 1.15));
        const note = tonic + degreeSemis(mode, deg);
        const hold = plucked ? 0.45 : dur * 0.92;
        const rub = (r() - 0.5) * 0.06;
        // Ornament: a passing tone fills a leap of a third on a long note.
        const nextDeg = !last ? ph.notes[i + 1][0] : null;
        if (opts2.ornament && nextDeg !== null && Math.abs(nextDeg - deg) === 2 && beats >= 2) {
          ev(t + rub, rig, note, opts2.vel * arch, plucked ? 0.45 : dur * 0.5, opts2.pan);
          const pass = tonic + degreeSemis(mode, (deg + nextDeg) / 2);
          ev(t + dur * 0.5, rig, pass, opts2.vel * arch * 0.75, plucked ? 0.4 : dur * 0.45, opts2.pan);
        } else {
          ev(t + rub, rig, note, opts2.vel * arch, hold, opts2.pan);
        }
        t += dur;
      });
      // Echo: another player answers the phrase's last three notes an octave up, softly.
      if (opts2.echo) {
        const tail = ph.notes.slice(-3);
        let e = t + beat * 0.5;
        tail.forEach(([deg], k) => {
          ev(e, opts2.echo!, tonic + 12 + degreeSemis(mode, deg), opts2.vel * 0.55, 0.45, -opts2.pan);
          e += beat * (k === tail.length - 1 ? 2 : 0.75);
        });
        t = e;
      }
    }
    return t;
  };

  const renderSilence = (start: number, len: number): number => {
    if (r() < 0.6) ev(start + B(start) * (0.5 + r()), 'bowl', sopranoTonic + 12 + [0, 7, 4][Math.floor(r() * 3)], 0.16 + r() * 0.06, 0.3, (r() - 0.5) * 0.8);
    return start + len;
  };

  const renderSparse = (start: number, len: number, bowls: boolean, mode: ModeName): number => {
    let t = nextBreath(start);
    let k = 0;
    const third = degreeSemis(mode, 2) % 12;
    while (t < start + len) {
      const b = B(t);
      if (r() < 0.6) {
        const top = t + b * 0.4;                                      // the top of the in-breath
        ev(top, 'drum', [0, 0, -2, 3][Math.floor(r() * 4)], 0.14 + r() * 0.1, 0.12, (r() - 0.5) * 0.5);
        if (r() < 0.35) ev(top + b * 0.18, 'drum', 5, 0.07 + r() * 0.04, 0.08, (r() - 0.5) * 0.6);
      }
      if (bowls && k % (4 + Math.floor(r() * 3)) === 0) ev(t + b * 0.05, 'bowl', sopranoTonic + 12 + [0, 7, third][Math.floor(r() * 3)], 0.14 + r() * 0.06, 0.3, (r() - 0.5) * 0.9);
      t += b; k++;
    }
    return t;
  };

  const SOLO: Array<[RigId, [number, number], boolean, number]> = [
    ['ney', [55, 70], false, 0.30], ['flute', [57, 72], false, 0.30], ['cello', [43, 67], false, 0.30],
    ['harp', [52, 74], true, 0.30], ['piano', [50, 74], true, 0.26],
  ];

  const renderSolo = (start: number, phase: ArcPhase, mode: ModeName, rigs: RigId[]): number => {
    const [rig, range, plucked, vel] = SOLO.find((s) => s[0] === rigs[0])!;
    const tune = pickTune('hymn', phase, mode);
    const variant = pickWeighted<'whole' | 'first' | 'last' | 'middle'>([['whole', 1], ['first', 1.2], ['last', 0.8], ['middle', 0.6]], r);
    const idx = variant === 'whole' ? [0, 1, 2, 3] : variant === 'first' ? [0, 1] : variant === 'last' ? [2, 3] : [1, 2];
    return playLine(start, tune, idx.filter((i) => i < tune.phrases.length), rig, range, plucked, mode, {
      augment: phase === 'depth' ? 1.4 : 1, ornament: !plucked && r() < 0.5, vel, pan: rig === 'cello' ? -0.25 : 0.25,
      echo: rigs[1] ?? null,
    });
  };

  /** Chant on the schola, over a bourdon held only while the chant lasts. */
  const renderChant = (start: number, phase: ArcPhase, mode: ModeName, organum: boolean, withIson: boolean): number => {
    const schola = sopranoTonic - 12;                                 // around D3
    const t0 = nextBreath(start);
    let t = t0;
    const pulse = () => Math.max(0.7, Math.min(1.1, B(t) / 8));
    const sing = (line: Array<[number, number]>) => {
      t = nextBreath(t);
      const n = line.length;
      line.forEach(([deg, p], i) => {
        const dur = p * pulse() * (i === n - 1 ? 1.6 : 1);
        const note = schola + degreeSemis(mode, deg);
        const v = 0.28 + 0.06 * Math.sin(Math.PI * (i + 0.5) / n);
        ev(t, 'chant', note, v, dur * 0.97, 0.05);
        if (organum) {
          // Parallel organum a perfect fourth below; never a tritone.
          ev(t + 0.02, 'chant', note - 5, v * 0.8, dur * 0.97, -0.1);
        }
        t += dur;
      });
      t += pulse() * 2;
    };
    if (r() < 0.55) {
      const tune = pickTune('chant', phase, mode);
      tune.phrases.forEach((ph) => sing(ph.notes));
    } else {
      const verses = 2 + Math.floor(r() * 2);
      for (let v = 0; v < verses; v++) sing(psalmTone(mode, r));
    }
    if (withIson) {
      const low = schola - 12;
      const dur = t - t0 + 2;
      ev(t0 - 1.5, 'ison', low, 0.3, dur, 0);
      ev(t0 - 1.0, 'ison', low + 7, 0.22, dur - 0.5, 0);
    }
    return t;
  };

  const renderTintinnabuli = (start: number, phase: ArcPhase, mode: ModeName, rigs: RigId[]): number => {
    const tune = pickTune('hymn', phase, mode);
    const idx = r() < 0.5 ? [0, 1] : [0, 1, 2, 3];
    const tonic = fit(mode, sopranoTonic, idx.flatMap((i) => tune.phrases[i].notes.map(([d]) => d)), 55, 74);
    const rig = rigs.includes('harp') ? 'harp' : rigs.includes('piano') ? 'piano' : rigs[0];
    let t = start;
    const pedalStart = nextBreath(start);
    for (const pi of idx) {
      t = nextBreath(t);
      const beat = beatAt(t) * 1.25;
      const ph = tune.phrases[pi];
      const m = ph.notes.map(([d]) => d);
      const tv = tintinnabuli(mode, m);
      ph.notes.forEach(([deg, beats], i) => {
        const dur = beats * beat + (i === ph.notes.length - 1 ? beat : 0);
        ev(t, rig, tonic + degreeSemis(mode, deg), 0.24, 0.5, -0.2);
        ev(t + 0.05, rig, tonic + 12 + tv[i], 0.17, 0.5, 0.3);
        // On long notes the T-voice rings again half way, like a bell in the distance.
        if (beats >= 2) ev(t + dur * 0.5, rig, tonic + 12 + tv[i], 0.11, 0.4, 0.35);
        t += dur;
      });
    }
    if (rigs.includes('bass')) {
      for (let p = pedalStart; p < t; p += B(p) * 4) ev(p, 'bass', sopranoTonic - 24, 0.26, Math.min(t - p, B(p) * 3.6), 0);
    }
    return t;
  };

  /** A hymn in four parts. `extras` adds drum (processional) and bass. */
  const renderChorale = (start: number, phase: ArcPhase, mode: ModeName, rigs: RigId[], processional: boolean): number => {
    const tune = pickTune('hymn', phase, mode);
    const harmonyRig: RigId = rigs.find((x) => x === 'choir' || x === 'strings' || x === 'brass') ?? 'choir';
    const soloRig = rigs.find((x) => x === 'violin' || x === 'flute' || x === 'ney' || x === 'cello' || x === 'harp' || x === 'piano') ?? null;
    const withBass = rigs.includes('bass');
    const allDegs = tune.phrases.flatMap((p) => p.notes.map(([d]) => d));
    const tonic = fit(mode, sopranoTonic, allDegs, harmonyRig === 'brass' ? 53 : 57, harmonyRig === 'brass' ? 67 : 71);
    const hv = harmonyRig === 'brass' ? 0.24 : harmonyRig === 'strings' ? 0.27 : 0.3;
    const scoring = tune.phrases.map((_, i) => (i === 0 && soloRig && r() < 0.75 ? 'solo' : i === tune.phrases.length - 1 && r() < 0.3 ? 'unison' : 'full'));
    let t = start;
    let lastChords: Chord[] = [];
    const bandRigs = rigs.filter((x) => x === 'bass' || x === 'drum' || x === 'pluck');
    const phrases: ChartPhrase[] = [];
    tune.phrases.forEach((ph, pi) => {
      // A half-beat breath between phrases, not a wait for the next breath cycle (that left holes).
      t = pi === 0 ? nextBreath(t) : t + beatAt(t) * 0.5;
      const beat = beatAt(t);
      const degs = ph.notes.map(([d]) => d);
      const cad = ph.cadence === 'home' ? homeCadence(mode) : ph.cadence;
      const chords = harmonize(mode, degs, cad, pi + Math.floor(r() * 3));
      lastChords = chords;
      const voices = voiceSATB(mode, tonic, degs, chords);
      const how = scoring[pi];
      const n = ph.notes.length;
      // Beat grid of this phrase: each note's beats, the last one held a beat longer; the cadence broadens.
      const lens = ph.notes.map(([, beats], i) => beats + (i === n - 1 ? 1 : 0));
      const starts: number[] = []; lens.reduce((acc, l) => { starts.push(acc); return acc + l; }, 0);
      const P: ChartPhrase = {
        start: t, beatSec: beat, beats: lens.reduce((a2, l) => a2 + l, 0), rit: pi === tune.phrases.length - 1 ? 0.45 : 0.22,
        chords: chords.map((c, i) => ({ at: starts[i], beats: lens[i], pcs: chordPcs(mode, c).map((x) => (((x + tonic) % 12) + 12) % 12) })),
      };
      phrases.push(P);
      const at = (bb: number) => phraseTime(P, bb);
      ph.notes.forEach((_, i) => {
        const nt = at(starts[i]);
        const dur = at(starts[i] + lens[i]) - nt;
        const arch = 0.85 + 0.25 * Math.sin(Math.PI * Math.min(1, (i + 0.5) / n * 1.15));
        const v = voices[i];
        const hold = dur * 0.94;
        if (how === 'solo' && soloRig) {
          const plucked = soloRig === 'harp' || soloRig === 'piano';
          ev(nt, soloRig, v.s, 0.3 * arch, plucked ? 0.45 : hold, 0.25);
        } else if (how === 'unison') {
          ev(nt, harmonyRig, v.s, hv * arch, hold, 0.1);
          ev(nt + 0.03, harmonyRig, v.s - 12, hv * 0.8 * arch, hold, -0.1);
        } else {
          // Re-strike only voices that move; a held voice simply keeps sounding (no stabs).
          const prev = i > 0 ? voices[i - 1] : null;
          const holdUntil = (key: 's' | 'a' | 't' | 'b') => {
            let j = i + 1;
            while (j < n && voices[j][key] === v[key]) j++;
            return (at(starts[j - 1] + lens[j - 1]) - nt) * 0.94;
          };
          (['s', 'a', 't', 'b'] as const).forEach((key, k) => {
            if (prev && prev[key] === v[key]) return;
            ev(nt + k * 0.015, harmonyRig, v[key], hv * arch * (key === 's' ? 1 : 0.82), holdUntil(key), [0.15, -0.25, 0.3, -0.1][k]);
          });
        }
      });
      t = at(P.beats);
    });
    // The bass and the frame drum are the band's: Dwayne and Amara play under the Schola.
    if (bandRigs.length) pendingChart = { texture: processional ? 'processional' : 'chorale', bandRigs, mode, tonicPc: ((tonic % 12) + 12) % 12, phrases, written: [], padding: true, energy: 0, seed: 0, tuneTitle: tune.title };
    // Amen: plagal IV–I, broad, on the full harmony.
    if (tune.amen && lastChords.length) {
      t = t + beatAt(t) * 0.5;
      const beat = beatAt(t) * 1.6;
      const amenChords: Chord[] = [{ degree: 4 }, { degree: 1, colour: MINOR_MODES.includes(mode) ? 'picardy' : undefined }];
      const vv = voiceSATB(mode, tonic, [0, 0], amenChords);
      vv.forEach((v, i) => {
        (['s', 'a', 't', 'b'] as const).forEach((key, k) => {
          if (i === 1 && vv[0][key] === v[key]) return;
          ev(t + k * 0.02, harmonyRig, v[key], hv * 0.85, (i === 0 && vv[1][key] === v[key] ? beat * 3 : beat * (i === 0 ? 1 : 2.2)), [0.15, -0.25, 0.3, -0.1][k]);
        });
        if (withBass) ev(t, 'bass', v.b - 12, 0.22, beat * (i === 0 ? 0.95 : 2), 0);
        t += beat;
      });
      t += beat;
    }
    return t;
  };

  /** A hymn tune on a string (violin or cello), harmonized phrase by phrase; the band plays under it —
   *  Nova's arpeggiated pluck, and Dwayne's bass when the section is fuller. The tune is the point. */
  const renderTune = (start: number, phase: ArcPhase, mode: ModeName, rigs: RigId[]): number => {
    const tune = pickTune('hymn', phase, mode);
    const mel: RigId = rigs.find((x) => x === 'violin' || x === 'cello') ?? 'violin';
    const [lo, hi] = mel === 'violin' ? [57, 74] : [45, 64];
    const allDegs = tune.phrases.flatMap((p) => p.notes.map(([d]) => d));
    const tonic = fit(mode, sopranoTonic, allDegs, lo, hi);
    const pan = mel === 'cello' ? -0.2 : 0.2;
    const phrases: ChartPhrase[] = [];
    let t = start;
    tune.phrases.forEach((ph, pi) => {
      t = pi === 0 ? nextBreath(t) : t + beatAt(t) * 0.5;
      const beat = beatAt(t);
      const degs = ph.notes.map(([d]) => d);
      const cad = ph.cadence === 'home' ? homeCadence(mode) : ph.cadence;
      const chords = harmonize(mode, degs, cad, pi + Math.floor(r() * 3));
      const n = ph.notes.length;
      const lens = ph.notes.map(([, beats], i) => beats + (i === n - 1 ? 1 : 0));
      const starts: number[] = []; lens.reduce((acc, l) => { starts.push(acc); return acc + l; }, 0);
      const P: ChartPhrase = {
        start: t, beatSec: beat, beats: lens.reduce((a2, l) => a2 + l, 0), rit: pi === tune.phrases.length - 1 ? 0.45 : 0.2,
        chords: chords.map((c, i) => ({ at: starts[i], beats: lens[i], pcs: chordPcs(mode, c).map((x) => (((x + tonic) % 12) + 12) % 12) })),
      };
      phrases.push(P);
      degs.forEach((deg, i) => {
        const at = phraseTime(P, starts[i]);
        const dur = phraseTime(P, starts[i] + lens[i]) - at;
        // The line swells to its middle and settles at the cadence; the last note is held to the bar line.
        const arch = 0.82 + 0.28 * Math.sin(Math.PI * Math.min(1, (i + 0.5) / n));
        ev(at, mel, tonic + degreeSemis(mode, deg), 0.3 * arch, dur * (i === n - 1 ? 0.98 : 0.9), pan);
      });
      t = phraseTime(P, P.beats);
    });
    sectionTune = tune.id;
    const band = rigs.filter((x) => x === 'pluck' || x === 'bass' || x === 'harp');
    if (band.length) pendingChart = { texture: rigs.includes('bass') ? 'arpeggio' : 'solo', bandRigs: band, mode, tonicPc: ((tonic % 12) + 12) % 12, phrases, written: [], padding: false, energy: 0, seed: 0, tuneTitle: tune.title };
    return t;
  };

  /** Arpeggio: the composer picks the progression and the colours; the band plays it — Theo's
   *  Midnight arpeggios on the harp or piano, Nova on the pluck, Dwayne holding the floor, Amara's
   *  frame drum on the breath. Phrases of four chords, two bars each, the last one broadening. */
  const renderArpeggio = (start: number, mode: ModeName, rigs: RigId[], len: number): number => {
    const prog = PROGRESSIONS[mode][Math.floor(r() * PROGRESSIONS[mode].length)];
    let t = nextBreath(start);
    let i = 0;
    const colourFor = (): Chord['colour'] => (intention === 'rest' ? (r() < 0.4 ? 'sus2' : undefined) : intention === 'clarity' ? (r() < 0.4 ? 'add9' : undefined) : r() < 0.15 ? 'sus4' : undefined);
    const phrases: ChartPhrase[] = [];
    while (t < start + len - 4) {
      const beatSec = Math.max(0.75, Math.min(1.2, B(t) / 6));
      const chords = [0, 1, 2, 3].map((k) => {
        const deg = prog[(i + k) % prog.length];
        const c: Chord = { degree: deg, colour: i + k === 0 ? undefined : colourFor() };
        return { at: k * 8, beats: 8, pcs: chordPcs(mode, c).map((x) => (((x + tonicPc) % 12) + 12) % 12) };
      });
      const P: ChartPhrase = { start: t, beatSec, beats: 32, chords, rit: 0 };
      phrases.push(P);
      t = phraseTime(P, 32);
      i += 4;
    }
    if (phrases.length) {
      phrases[phrases.length - 1].rit = 0.35;
      t = phraseTime(phrases[phrases.length - 1], 32);
      pendingChart = { texture: 'arpeggio', bandRigs: [...rigs], mode, tonicPc, phrases, written: [], padding: false, energy: 0, seed: 0 };
    }
    return t;
  };

  // ── the plan ─────────────────────────────────────────────────────────────────

  const recent: Texture[] = [];
  let t = 0;
  let afterFull = false;
  while (t < durationSec - 20) {
    const st = stateAt(t);
    const phase = st.phase;
    const mode = modeAt(t);
    const opts3 = Object.keys(WEIGHTS) as Texture[];
    const choice = pickWeighted(opts3.map((tx) => {
      let w = WEIGHTS[tx][phase];
      if (recent[recent.length - 1] === tx) w = 0;
      if (recent.slice(-3).includes(tx)) w *= 0.35;
      if (afterFull && !LIGHT.includes(tx)) w = 0;
      if (FULL.includes(tx)) w *= 0.6 + energy * 0.8;
      if (intention === 'sleep' && (FULL.includes(tx) || tx === 'organum')) w = 0;
      if (intention === 'rest' && tx === 'processional') w *= 0.3;
      if (tx === 'processional' && maxRigs < 3) w = 0;
      // The hour opens with a MELODY — a solo tune, a chant or tintinnabuli — so the first thing a
      // viewer hears is the music, not the room. Quiet, but never empty.
      if (sections.length < 2 && !MELODIC.includes(tx)) w = 0;
      // Near-silence is a rest, not a habit: never two empty stretches in a row.
      const last = recent[recent.length - 1];
      if ((tx === 'silence' || tx === 'sparse') && (last === 'silence' || last === 'sparse')) w = 0;
      return [tx, w] as [Texture, number];
    }), r);

    // Instrumentation within the device budget.
    const rigs: RigId[] = [];
    const add = (...xs: RigId[]) => { for (const x of xs) if (rigs.length < maxRigs && !rigs.includes(x)) rigs.push(x); };
    const soloPick = (): RigId => pickWeighted<RigId>([['violin', 1.1], ['cello', 1]], r);
    switch (choice) {
      case 'silence': add('bowl'); break;
      case 'sparse': add('drum'); if (r() < 0.6) add('bowl'); break;
      case 'solo': add(soloPick(), 'pluck'); break;
      case 'chant': add('chant'); if (r() < 0.75) add('ison'); break;
      case 'organum': add('chant', 'ison'); break;
      case 'tintinnabuli': add(r() < 0.7 ? 'harp' : 'piano'); if (r() < 0.7) add('bass'); break;
      case 'chorale': add('strings', 'bass'); if (r() < 0.6) add(soloPick()); break;
      case 'arpeggio': add(soloPick(), 'pluck', 'bass'); break;
      case 'processional': add(heavy && r() < 0.35 ? 'brass' : 'choir', 'drum', 'bass'); break;
    }

    sectionTune = undefined;
    pendingChart = null as BandChart | null;
    const firstEvent = events.length;
    const len = choice === 'silence' ? 18 + r() * 22 : choice === 'sparse' ? 40 + r() * 45 : 70 + r() * 50;
    let end: number;
    switch (choice) {
      case 'silence': end = renderSilence(t, len); break;
      case 'sparse': end = renderSparse(t, len, rigs.includes('bowl'), mode); break;
      case 'solo': end = renderTune(t, phase, mode, rigs); break;
      case 'chant': end = renderChant(t, phase, mode, false, rigs.includes('ison')); break;
      case 'organum': end = renderChant(t, phase, mode, true, true); break;
      case 'tintinnabuli': end = renderTintinnabuli(t, phase, mode, rigs); break;
      case 'chorale': end = renderChorale(t, phase, mode, rigs, false); break;
      case 'arpeggio': end = renderTune(t, phase, mode, rigs); break;
      case 'processional': end = renderChorale(t, phase, mode, rigs, true); break;
    }
    end = Math.min(durationSec, Math.max(end, t + 12));
    // The band's turn: the producer briefs, the players perform, the council checks.
    const chart = pendingChart as BandChart | null;
    if (chart) {
      chart.written = events.slice(firstEvent).filter((e) => !chart.bandRigs.includes(e.rig));
      chart.energy = ({ arrival: 0.3, settling: 0.25, depth: 0.15, turn: 0.3, return: 0.4 } as Record<string, number>)[phase] ?? 0.25;
      chart.seed = (opts.seed * 7919 + Math.floor(t * 31)) >>> 0;
      const take = performBand(chart);
      for (const e of take.events) ev(e.at, e.rig, e.note, e.velocity, e.holdSec, e.pan);
      talk.push(...take.talk);
    }
    const tuneId = sectionTune;
    const performers = [...new Set(rigs.map((x) => RIG_PERFORMER[x]))].join(', ');
    const title = choice[0].toUpperCase() + choice.slice(1);
    const tuneTitle = tuneId ? HYMNAL.find((x) => x.id === tuneId)?.title : undefined;
    sections.push({ at: t, end, texture: choice, rigs, mode, tune: tuneId, label: [title, tuneTitle, performers].filter(Boolean).join(' · ') });
    recent.push(choice);
    afterFull = FULL.includes(choice) || choice === 'organum';
    // Air between sections: longer after a full one.
    // A short breath between sections (the room's tail carries it) — long gaps read as the stream dropping out.
    t = end + beatAt(end) * (afterFull ? 1.5 : 0.75);
  }

  // The Turn: one low bowl, struck once, under whatever is playing.
  // (No gong at the Turn: bells and gongs read as metallic. The arc's lift after the Turn marks it.)

  events.sort((a, b) => a.at - b.at);
  talk.sort((a, b) => a.at - b.at);

  return {
    sections, events, mode: baseMode, tonicPc, talk,
    rigsAround(at: number, aheadSec: number): Set<RigId> {
      const out = new Set<RigId>();
      for (const s of sections) {
        if (s.end + 2 < at || s.at > at + aheadSec) continue;
        s.rigs.forEach((x) => out.add(x));
      }
      return out;
    },
    sectionAt(at: number): HymnSection | null {
      return sections.find((s) => at >= s.at && at < s.end) ?? null;
    },
  };
}
