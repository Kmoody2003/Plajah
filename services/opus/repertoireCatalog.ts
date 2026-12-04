// Opus 8.4 — Public-Domain Classical Masterworks Catalog.
//
// Every work here is a pre-1928 public-domain composition (Mozart, Beethoven, Bach, Vivaldi,
// Pachelbel, Chopin, Debussy, Satie, Haydn), engraved directly as expressive multi-voice chamber
// and orchestral scores and performed live by Plajah's acoustic WASM orchestra (`plajah_audio.wasm`)
// inside our physical 3D concert halls (`ChamberAcousticsEngine`).
//
// Legal verification integrates directly with Plajah's `data/composerLifespans.ts` (`repertoireRights`)
// and `data/repertoire.ts` / `data/repertoireScores.ts`, so every work carries verified public-domain
// rights provenance and links cleanly to the Chora Music Conservatory!

import { repertoireRights } from '../../data/composerLifespans';
import { summarizeVerdicts } from '../publicDomainRights';
import { fitPitchToRig } from './orchestraRigs';
import type {
  AcousticVenueId,
  OpusArticulation,
  OpusEra,
  OpusEventRole,
  OpusMovement,
  OpusNoteEvent,
  OpusRigId,
  OpusScore,
  OpusSectionMarker,
  PaintingStyleId,
} from './types';

// ── Pitch & Expressive Engraving Helpers ─────────────────────────────────────

const PC_MAP: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

/** Parse scientific pitch notation (e.g. "C#4", "Bb3", "G2", "Eb5") to MIDI number. */
export function noteToMidi(name: string): number {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`Invalid pitch name: "${name}"`);
  const base = PC_MAP[m[1].toUpperCase()];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const oct = parseInt(m[3], 10);
  return (oct + 1) * 12 + base + acc;
}

/** Deterministic tiny humanization hash so chamber players breathe subtly without losing ensemble lock. */
function humanOffsetSec(seed: number, idx: number, spreadSec: number): number {
  let x = (seed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  return (((x >>> 0) / 4294967296) * 2 - 1) * spreadSec;
}

class ScoreEngraver {
  readonly events: OpusNoteEvent[] = [];
  readonly rigsUsed = new Set<OpusRigId>();
  private readonly seed: number;
  private idx = 0;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /**
   * Add a single note with subtle human timing & velocity phrasing.
   * `beat` is in quarter-note beats from movement start; `bpm` converts to seconds with optional rubato.
   */
  addNote(opts: {
    atSec: number;
    rig: OpusRigId;
    pitch: number | string;
    vel: number;
    holdSec: number;
    role: OpusEventRole;
    articulation?: OpusArticulation;
    movementIndex?: number;
    humanSpreadSec?: number;
  }): void {
    const rawMidi = typeof opts.pitch === 'string' ? noteToMidi(opts.pitch) : opts.pitch;
    const midi = fitPitchToRig(rawMidi, opts.rig);
    const jitter = opts.humanSpreadSec ? humanOffsetSec(this.seed, this.idx++, opts.humanSpreadSec) : 0;
    const at = Math.max(0, opts.atSec + jitter);
    const vel = Math.max(0.10, Math.min(0.95, opts.vel));
    this.events.push({
      at,
      rig: opts.rig,
      note: midi,
      velocity: vel,
      holdSec: Math.max(0.06, opts.holdSec),
      articulation: opts.articulation,
      role: opts.role,
      movementIndex: opts.movementIndex ?? 0,
    });
    this.rigsUsed.add(opts.rig);
  }

  /** Add a rolled or simultaneous chord with natural pianist/chamber-ensemble micro-arpeggiation. */
  addChord(opts: {
    atSec: number;
    rig: OpusRigId;
    pitches: Array<number | string>;
    vel: number;
    holdSec: number;
    role: OpusEventRole;
    rollSec?: number;
    articulation?: OpusArticulation;
    movementIndex?: number;
  }): void {
    const roll = opts.rollSec ?? 0.012;
    for (let i = 0; i < opts.pitches.length; i++) {
      this.addNote({
        atSec: opts.atSec + i * roll,
        rig: opts.rig,
        pitch: opts.pitches[i],
        vel: opts.vel * (i === opts.pitches.length - 1 ? 1.04 : 0.94),
        holdSec: Math.max(0.08, opts.holdSec - i * roll * 0.5),
        role: opts.role,
        articulation: opts.articulation,
        movementIndex: opts.movementIndex,
        humanSpreadSec: 0.005,
      });
    }
  }

  /** Engrave a melodic phrase `[pitch | null, durBeats, velMul?]` with subtle rubato phrase-shaping. */
  addLine(opts: {
    startSec: number;
    bpm: number;
    rig: OpusRigId;
    role: OpusEventRole;
    notes: ReadonlyArray<readonly [string | number | null, number, number?]>;
    baseVel: number;
    legato?: number;
    rubato?: number;
    articulation?: OpusArticulation;
    movementIndex?: number;
  }): number {
    const spb = 60 / opts.bpm;
    const legato = opts.legato ?? 0.94;
    const rubato = opts.rubato ?? 0.025;
    let cur = opts.startSec;
    const total = opts.notes.length;

    for (let i = 0; i < total; i++) {
      const [p, beats, vMul = 1.0] = opts.notes[i];
      // Phrase arch rubato: gentle breath near phrase end
      const frac = i / Math.max(1, total - 1);
      const phraseBend = 1 + rubato * Math.sin(frac * Math.PI * 2 - Math.PI * 0.5) + (frac > 0.85 ? rubato * 1.4 : 0);
      const durSec = beats * spb * phraseBend;
      if (p !== null) {
        // Expressive dynamic arch across the phrase
        const arch = 0.92 + 0.14 * Math.sin(frac * Math.PI);
        this.addNote({
          atSec: cur,
          rig: opts.rig,
          pitch: p,
          vel: opts.baseVel * vMul * arch,
          holdSec: Math.max(0.07, durSec * legato),
          role: opts.role,
          articulation: opts.articulation,
          movementIndex: opts.movementIndex,
          humanSpreadSec: 0.007,
        });
      }
      cur += durSec;
    }
    return cur;
  }

  finalize(): { events: OpusNoteEvent[]; rigs: OpusRigId[] } {
    this.events.sort((a, b) => a.at - b.at || a.note - b.note);
    return { events: this.events, rigs: [...this.rigsUsed] };
  }
}

function pdRightsSummary(composer: string, year: string): string {
  const verdicts = repertoireRights({ composer, year });
  const summary = summarizeVerdicts(verdicts);
  return summary ? `Public Domain (${summary}) · Performed by Plajah Orchestra` : `Public Domain (${year}) · Performed by Plajah Orchestra`;
}

// ── Public-Domain Masterwork Engravings ──────────────────────────────────────

export interface MasterworkMeta {
  id: string;
  composer: string;
  composerFigureId: string;
  title: string;
  movementLabel: string;
  catalogue: string;
  year: string;
  era: OpusEra;
  forces: string;
  venue: AcousticVenueId;
  paintingStyle: PaintingStyleId;
  repertoireId?: string;
  keyName: string;
  keyPc: number;
  mode: 'major' | 'minor' | 'dorian' | 'lydian';
  bpm: number;
  timeSignature: [number, number];
  programmeNote: string;
  build: () => OpusScore;
}

// 1. Mozart — Eine kleine Nachtmusik, K. 525 (I. Allegro)
function buildMozartK525(): OpusScore {
  const bpm = 126;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(52501);
  const start = 0.4;

  // Classic opening rocket theme in G major (repeated twice across Exposition + Recapitulation)
  const themeV1: Array<[string | null, number, number?]> = [
    // mm. 1-4: Iconic G major / D7 unison rocket
    ['G4', 1.5, 1.05], ['D4', 0.5, 0.85], ['G4', 1.5, 1.05], ['D4', 0.5, 0.85],
    ['G4', 0.5, 1.0], ['D4', 0.5, 0.9], ['G4', 0.5, 1.0], ['B4', 0.5, 1.08], ['D5', 1.0, 1.15], [null, 1.0],
    ['C5', 1.5, 1.02], ['A4', 0.5, 0.85], ['C5', 1.5, 1.02], ['A4', 0.5, 0.85],
    ['C5', 0.5, 1.0], ['A4', 0.5, 0.9], ['F#4', 0.5, 0.95], ['A4', 0.5, 1.0], ['D4', 1.0, 1.05], [null, 1.0],
    // mm. 5-10: Driving Classical chordal cadence & rhythmic motif
    ['G4', 1.0, 1.0], ['G4', 1.0, 0.95], ['B4', 0.5, 0.95], ['A4', 0.5, 0.92], ['G4', 0.5, 0.9], ['F#4', 0.5, 0.88],
    ['G4', 0.5, 0.95], ['A4', 0.5, 0.98], ['B4', 0.5, 1.02], ['C5', 0.5, 1.06], ['D5', 1.5, 1.12], ['B4', 0.5, 0.92],
    ['C5', 1.0, 1.0], ['A4', 1.0, 0.96], ['B4', 1.0, 1.02], ['G4', 1.0, 0.95],
    ['A4', 0.5, 0.96], ['G4', 0.5, 0.92], ['F#4', 0.5, 0.90], ['E4', 0.5, 0.88], ['D4', 2.0, 1.05],
    // mm. 11-18: Singing lyrical second subject in D major (graceful Vienna salon contrast!)
    ['A4', 1.5, 0.78], ['F#4', 0.5, 0.72], ['G4', 0.5, 0.76], ['E4', 0.5, 0.72], ['F#4', 1.0, 0.82],
    ['D5', 1.5, 0.86], ['B4', 0.5, 0.78], ['C#5', 0.5, 0.82], ['A4', 0.5, 0.78], ['B4', 1.0, 0.85],
    ['A4', 0.5, 0.80], ['G4', 0.5, 0.78], ['F#4', 0.5, 0.80], ['E4', 0.5, 0.76], ['D4', 1.0, 0.82], ['F#4', 1.0, 0.84],
    ['G4', 0.5, 0.82], ['A4', 0.5, 0.86], ['B4', 0.5, 0.90], ['C#5', 0.5, 0.92], ['D5', 2.0, 0.96],
    // mm. 19-24: Sparkling return to G major & triumphant closing cadence
    ['G5', 1.0, 1.06], ['F#5', 0.5, 0.96], ['E5', 0.5, 0.94], ['D5', 1.0, 1.0], ['B4', 1.0, 0.94],
    ['C5', 0.5, 0.96], ['B4', 0.5, 0.92], ['A4', 0.5, 0.94], ['G4', 0.5, 0.90], ['F#4', 1.0, 0.94], ['D5', 1.0, 1.02],
    ['B4', 0.5, 0.98], ['D5', 0.5, 1.04], ['G5', 1.0, 1.10], ['F#5', 0.5, 1.02], ['A5', 0.5, 1.06], ['G5', 1.0, 1.12],
    ['D5', 1.0, 1.0], ['B4', 1.0, 0.98], ['G4', 2.0, 1.12],
  ];

  // Build 2 complete concert statements (Exposition -> Development modulation -> Recapitulation)
  let t = start;
  const sections: OpusSectionMarker[] = [];

  for (let pass = 0; pass < 3; pass++) {
    const transpose = pass === 1 ? -5 : 0; // Pass 1 modulates gently to D major / development colour!
    const secStart = t;
    const baseVel = pass === 1 ? 0.66 : pass === 2 ? 0.78 : 0.74;

    const shifted = themeV1.map(([p, b, vm]) => [
      p ? noteToMidi(p) + transpose : null,
      b,
      vm,
    ] as const);

    const endT = eng.addLine({
      startSec: t, bpm, rig: 'violin1', role: 'melody',
      notes: shifted, baseVel, legato: 0.88, rubato: 0.018, articulation: 'detache',
    });

    // Harmony in Violin II, Viola, Cello & Contrabass across the 24 bars (96 beats)
    const chords: Array<[number, string, string, string, string]> = [
      [0, 'G2', 'D3', 'G3', 'B3'],
      [8, 'F#2', 'D3', 'A3', 'C4'],
      [16, 'G2', 'D3', 'G3', 'B3'],
      [20, 'B2', 'G3', 'B3', 'D4'],
      [24, 'C3', 'G3', 'C4', 'E4'],
      [28, 'D2', 'A2', 'F#3', 'D4'],
      [32, 'D2', 'A2', 'F#3', 'A3'],
      [36, 'G2', 'D3', 'B3', 'D4'],
      [40, 'A2', 'E3', 'A3', 'C#4'],
      [44, 'D2', 'A2', 'F#3', 'A3'],
      [48, 'G2', 'D3', 'B3', 'D4'],
      [52, 'C3', 'G3', 'C4', 'E4'],
      [56, 'D2', 'A2', 'F#3', 'C4'],
      [60, 'G2', 'D3', 'B3', 'G4'],
    ];

    for (let ci = 0; ci < chords.length; ci++) {
      const [beatOff, bass, cel, vla, v2] = chords[ci];
      const nextBeat = chords[ci + 1]?.[0] ?? 64;
      const spanBeats = nextBeat - beatOff;
      // Crisp Classical 8th-note inner string pulse (Alberti/murky bass accompaniment!)
      for (let b = 0; b < spanBeats; b += 1) {
        const at = t + (beatOff + b) * spb;
        const isDown = (b % 4) === 0;
        const vScale = baseVel * (isDown ? 0.82 : 0.64);
        eng.addNote({ atSec: at, rig: 'cello', pitch: noteToMidi(bass) + transpose, vel: vScale, holdSec: spb * 0.84, role: 'bass' });
        if (b % 2 === 0) {
          eng.addNote({ atSec: at, rig: 'contrabass', pitch: noteToMidi(bass) - 12 + transpose, vel: vScale * 0.72, holdSec: spb * 1.4, role: 'bass' });
        }
        eng.addNote({ atSec: at, rig: 'viola', pitch: noteToMidi(vla) + transpose, vel: vScale * 0.76, holdSec: spb * 0.75, role: 'harmony', articulation: 'spiccato' });
        eng.addNote({ atSec: at + spb * 0.5, rig: 'violin2', pitch: noteToMidi(v2) + transpose, vel: vScale * 0.70, holdSec: spb * 0.42, role: 'counter', articulation: 'spiccato' });
        if (b % 2 === 0) {
          eng.addNote({ atSec: at, rig: 'violin2', pitch: noteToMidi(cel) + 12 + transpose, vel: vScale * 0.68, holdSec: spb * 0.44, role: 'harmony' });
        }
      }
    }

    sections.push({
      at: secStart,
      end: endT,
      label: pass === 0 ? 'Exposition · Rocket Theme in G Major' : pass === 1 ? 'Development · Dominant Salon Modulation' : 'Recapitulation & Grand Coda',
      insight: pass === 0
        ? 'Mozart opens with an electrifying unison arpeggio ("Mannheim rocket") before breaking into sparkling chamber counterpoint.'
        : pass === 1
          ? 'The theme shifts into the dominant region with softened salon dynamics and nimble inner-voice viola motion.'
          : 'All four strings unite in home key G major with triumphant Viennese clarity.',
      dynamic: pass === 1 ? 'mp' : pass === 2 ? 'f' : 'mf',
      energy: pass === 1 ? 0.55 : pass === 2 ? 0.85 : 0.72,
    });
    t = endT + spb * 1.5;
  }

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.2;
  const mov: OpusMovement = {
    index: 0, title: 'I. Allegro', form: 'Sonata-Allegro', tempoMarking: 'Allegro',
    bpm, timeSignature: [4, 4], keyName: 'G major', keyPc: 7, mode: 'major',
    at: 0, end: durationSec, rigs, sections, paintingStyle: 'renaissance-fresco',
  };
  return {
    id: 'pd-mozart-k525', seed: 52501, provenance: 'public-domain',
    title: 'Eine kleine Nachtmusik (Serenade No. 13)',
    subtitle: 'I. Allegro',
    composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    catalogue: 'K. 525', year: '1787', era: 'Classical',
    forces: 'Chamber Strings (Violins I & II, Viola, Cello, Contrabass)',
    venue: 'vienna-salon', durationSec, keyName: 'G major', keyPc: 7, mode: 'major',
    programmeNote: 'Completed in Vienna in August 1787 while Mozart was writing Don Giovanni — pure Classical symmetry, buoyant phrasing, and luminous string transparency.',
    rightsLabel: pdRightsSummary('Wolfgang Amadeus Mozart', '1787'),
    movements: [mov], events,
  };
}

// 2. Mozart — Symphony No. 40 in G minor, K. 550 (I. Molto allegro)
function buildMozartK550(): OpusScore {
  const bpm = 134;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(55001);
  let t = 0.4;
  const sections: OpusSectionMarker[] = [];

  // Iconic breathless sighing motif: Eb5-D5-D5 | Eb5-D5-D5 | Eb5-D5-D5 -> Bb5 -> G5 -> F5 -> Eb5 -> D5 -> C5 -> Bb4
  const sighPhrase: Array<[string | null, number, number?]> = [
    ['Eb5', 0.5, 0.85], ['D5', 0.5, 0.90], ['D5', 1.0, 0.96],
    ['Eb5', 0.5, 0.85], ['D5', 0.5, 0.92], ['D5', 1.0, 0.98],
    ['Eb5', 0.5, 0.90], ['D5', 0.5, 0.94], ['D5', 1.0, 1.02], ['Bb5', 1.0, 1.12],
    ['Bb5', 0.5, 1.0], ['A5', 0.5, 0.94], ['G5', 0.5, 0.96], ['G5', 0.5, 0.90],
    ['F5', 0.5, 0.92], ['Eb5', 0.5, 0.88], ['Eb5', 0.5, 0.85], ['D5', 0.5, 0.84],
    ['C5', 1.5, 0.90], ['C5', 0.5, 0.84],
    ['D5', 0.5, 0.88], ['C5', 0.5, 0.90], ['C5', 1.0, 0.96],
    ['D5', 0.5, 0.88], ['C5', 0.5, 0.92], ['C5', 1.0, 0.98],
    ['D5', 0.5, 0.92], ['C5', 0.5, 0.94], ['C5', 1.0, 1.02], ['A5', 1.0, 1.12],
    ['A5', 0.5, 1.0], ['G5', 0.5, 0.94], ['F#5', 0.5, 0.96], ['G5', 0.5, 0.94],
    ['Eb5', 0.5, 0.90], ['D5', 0.5, 0.88], ['C5', 0.5, 0.86], ['Bb4', 0.5, 0.84],
    ['A4', 1.5, 0.90], ['G4', 0.5, 0.86],
    // Lyrical Bb major second subject answered by clarinet & oboe!
    ['F5', 2.0, 0.82], ['Eb5', 1.0, 0.78], ['D5', 1.0, 0.80],
    ['C5', 1.0, 0.76], ['Bb4', 1.0, 0.74], ['A4', 1.0, 0.76], ['Bb4', 1.0, 0.82],
    ['G5', 2.0, 0.90], ['F5', 1.0, 0.84], ['Eb5', 1.0, 0.82],
    ['D5', 1.0, 0.84], ['C5', 1.0, 0.80], ['D5', 2.0, 0.88],
    // Urgent G minor cadential drive
    ['D5', 0.5, 0.96], ['G5', 0.5, 1.02], ['Bb5', 1.0, 1.08], ['A5', 0.5, 1.0], ['G5', 0.5, 0.96], ['F#5', 1.0, 1.04],
    ['G5', 1.0, 1.08], ['D5', 1.0, 0.98], ['Bb4', 1.0, 0.96], ['G4', 1.0, 1.04],
  ];

  // [beatOffset, bass, cello/bassoon, violaUpper, violaLower, woodwind, hornPedal] — 100% pure G minor / Bb major harmony!
  const harmonyMap: Array<[number, string, string, string, string, string, string]> = [
    [0,  'G2',  'D3',  'Bb3', 'G3',  'D4',  'G3'],  // Gm
    [12, 'C3',  'G3',  'Eb4', 'C4',  'G4',  'G3'],  // Cm
    [18, 'A2',  'C3',  'Eb4', 'C4',  'F#4', 'D4'],  // Aø7 / D7
    [24, 'D2',  'A2',  'C4',  'A3',  'F#4', 'D4'],  // D7
    [32, 'G2',  'D3',  'Bb3', 'G3',  'D4',  'G3'],  // Gm
    [36, 'Bb2', 'F3',  'D4',  'Bb3', 'F4',  'Bb3'], // Bb
    [40, 'F2',  'C3',  'Eb4', 'A3',  'C4',  'F3'],  // F7
    [44, 'Eb2', 'Bb2', 'G3',  'Eb3', 'Bb3', 'Bb3'], // Eb
    [48, 'D2',  'A2',  'C4',  'F#3', 'D4',  'D4'],  // D7
    [52, 'G2',  'D3',  'Bb3', 'G3',  'D4',  'G3'],  // Gm
  ];

  for (let pass = 0; pass < 3; pass++) {
    const secStart = t;
    const shift = pass === 1 ? 3 : 0; // Bb major relative colour in Development!
    const baseVel = pass === 2 ? 0.76 : pass === 1 ? 0.64 : 0.72;
    const notes = sighPhrase.map(([p, b, vm]) => [p ? noteToMidi(p) + shift : null, b, vm] as const);
    const endT = eng.addLine({
      startSec: t, bpm, rig: 'violin1', role: 'melody', notes, baseVel, legato: 0.90, rubato: 0.016,
    });

    // Divided viola murmured 8th-note pulsation + woodwind choir dialogue
    for (let hi = 0; hi < harmonyMap.length; hi++) {
      const [bOff, bs, cel, vlaHi, vlaLo, wind, hornNote] = harmonyMap[hi];
      const nextB = harmonyMap[hi + 1]?.[0] ?? 56;
      const span = nextB - bOff;
      for (let b = 0; b < span; b++) {
        const at = t + (bOff + b) * spb;
        // Authentic K. 550 divided-viola chord-tone murmur (zero chromatic clashes!)
        eng.addNote({ atSec: at, rig: 'viola', pitch: noteToMidi(vlaHi) + shift, vel: baseVel * 0.46, holdSec: spb * 0.44, role: 'accompaniment' });
        eng.addNote({ atSec: at + spb * 0.5, rig: 'viola', pitch: noteToMidi(vlaLo) + shift, vel: baseVel * 0.42, holdSec: spb * 0.42, role: 'accompaniment' });
        if (b % 2 === 0) {
          eng.addNote({ atSec: at, rig: 'cello', pitch: noteToMidi(bs) + shift, vel: baseVel * 0.72, holdSec: spb * 1.75, role: 'bass' });
          eng.addNote({ atSec: at, rig: 'contrabass', pitch: noteToMidi(bs) - 12 + shift, vel: baseVel * 0.58, holdSec: spb * 1.65, role: 'bass' });
        }
        if (b === 0) {
          // Woodwinds & Horns sustain warm consonant harmonic halo on structural harmony changes
          eng.addNote({ atSec: at, rig: 'bassoon', pitch: noteToMidi(cel) + shift, vel: baseVel * 0.54, holdSec: spb * Math.min(3.5, span), role: 'harmony' });
          eng.addNote({ atSec: at, rig: 'clarinet', pitch: noteToMidi(wind) + shift, vel: baseVel * 0.48, holdSec: spb * Math.min(3.0, span), role: 'counter' });
          if (hi >= 5 && hi <= 8) {
            eng.addNote({ atSec: at, rig: 'oboe', pitch: noteToMidi(wind) + shift, vel: baseVel * 0.50, holdSec: spb * 1.8, role: 'counter' });
            eng.addNote({ atSec: at, rig: 'frenchHorn', pitch: noteToMidi(hornNote) + shift, vel: baseVel * 0.52, holdSec: spb * 3.0, role: 'brass' });
          }
        }
      }
    }

    sections.push({
      at: secStart, end: endT,
      label: pass === 0 ? 'Exposition · G Minor Sighing Motif' : pass === 1 ? 'Development · B♭ Major & Woodwind Dialogue' : 'Recapitulation · Tragic Resolution in G Minor',
      insight: pass === 0
        ? 'Over murmuring violas, the violins launch immediately into the restless three-note chromatic sigh without a single bar of introduction.'
        : pass === 1
          ? 'Oboe, clarinet, and bassoon step forward in tender B♭ major dialogue before chromatic tension returns.'
          : 'The home key of G minor reclaims both subjects, turning the lyrical second theme toward poignant tragedy.',
      dynamic: pass === 1 ? 'mp' : pass === 2 ? 'f' : 'mf',
      energy: pass === 1 ? 0.58 : pass === 2 ? 0.84 : 0.72,
    });
    t = endT + spb * 1.5;
  }

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.4;
  return {
    id: 'pd-mozart-k550', seed: 55001, provenance: 'public-domain',
    title: 'Symphony No. 40 in G minor', subtitle: 'I. Molto allegro',
    composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    catalogue: 'K. 550', year: '1788', era: 'Classical', repertoireId: 'mozart-40',
    forces: 'Classical Orchestra (Strings, Oboe, Clarinet, Bassoon, French Horns)',
    venue: 'musikverein-hall', durationSec, keyName: 'G minor', keyPc: 7, mode: 'minor',
    programmeNote: 'Written in a feverish six weeks during the summer of 1788, Symphony No. 40 is the clearest window into Classical sonata-form drama.',
    rightsLabel: pdRightsSummary('Wolfgang Amadeus Mozart', '1788'),
    movements: [{
      index: 0, title: 'I. Molto allegro', form: 'Sonata-Allegro', tempoMarking: 'Molto allegro',
      bpm, timeSignature: [4, 4], keyName: 'G minor', keyPc: 7, mode: 'minor',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'baroque-chiaroscuro',
    }],
    events,
  };
}

// 3. Beethoven — Symphony No. 5 in C minor, Op. 67 (I. Allegro con brio)
function buildBeethoven5(): OpusScore {
  const bpm = 108;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(67005);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Iconic opening Fate declaration (with dramatic fermata holds!)
  const fateStart = t;
  const addTutti = (at: number, midi: number, dur: number, vel: number, includeBrass = true) => {
    eng.addNote({ atSec: at, rig: 'violin1', pitch: midi + 12, vel, holdSec: dur, role: 'melody', articulation: 'marcato' });
    eng.addNote({ atSec: at, rig: 'violin2', pitch: midi, vel: vel * 0.92, holdSec: dur, role: 'harmony', articulation: 'marcato' });
    eng.addNote({ atSec: at, rig: 'viola', pitch: midi, vel: vel * 0.90, holdSec: dur, role: 'harmony' });
    eng.addNote({ atSec: at, rig: 'cello', pitch: midi - 12, vel: vel * 0.96, holdSec: dur, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'contrabass', pitch: midi - 24, vel: vel * 0.84, holdSec: dur, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'clarinet', pitch: midi, vel: vel * 0.72, holdSec: dur, role: 'counter' });
    if (includeBrass) {
      eng.addNote({ atSec: at, rig: 'frenchHorn', pitch: midi - 12, vel: vel * 0.68, holdSec: dur, role: 'brass' });
      eng.addNote({ atSec: at, rig: 'timpani', pitch: midi - 24, vel: vel * 0.80, holdSec: Math.min(1.4, dur), role: 'percussion' });
    }
  };

  // G-G-G-Eb (fermata) ... F-F-F-D (fermata)!
  for (let i = 0; i < 3; i++) addTutti(t + i * spb * 0.5, noteToMidi('G4'), spb * 0.42, 0.90, true);
  addTutti(t + 1.5 * spb, noteToMidi('Eb4'), spb * 3.0, 0.94, true);
  t += 5.2 * spb;
  for (let i = 0; i < 3; i++) addTutti(t + i * spb * 0.5, noteToMidi('F4'), spb * 0.42, 0.88, true);
  addTutti(t + 1.5 * spb, noteToMidi('D4'), spb * 3.4, 0.92, true);
  t += 5.8 * spb;

  sections.push({
    at: fateStart, end: t,
    label: 'Opening · The Four-Note Fate Motto',
    insight: 'Four notes in stark unison — three eighths and a fermata half-note — generate the entire architectural edifice of the symphony.',
    dynamic: 'ff', energy: 0.94,
  });

  // Section 2: Imitative string working of the 4-note cell building to a C minor climax
  // Explicit C-minor diatonic imitative answers (zero chromatic clashes!)
  const devStart = t;
  const motifPitches = [
    ['G4', 'G4', 'G4', 'Eb4'],
    ['Ab4', 'Ab4', 'Ab4', 'F4'],
    ['C5', 'C5', 'C5', 'Ab4'],
    ['D5', 'D5', 'D5', 'B4'],
    ['Eb5', 'Eb5', 'Eb5', 'C5'],
    ['G5', 'G5', 'G5', 'Eb5'],
    ['F5', 'F5', 'F5', 'D5'],
    ['Eb5', 'D5', 'C5', 'G4'],
  ];
  const answerVln2 = [
    ['Eb4', 'Eb4', 'Eb4', 'C4'],
    ['F4', 'F4', 'F4', 'D4'],
    ['Ab4', 'Ab4', 'Ab4', 'F4'],
    ['B4', 'B4', 'B4', 'G4'],
    ['C5', 'C5', 'C5', 'G4'],
    ['Eb5', 'Eb5', 'Eb5', 'C5'],
    ['D5', 'D5', 'D5', 'B4'],
    ['C5', 'B4', 'C5', 'Eb4'],
  ];
  const bassLine = ['C2', 'F2', 'Ab2', 'G2', 'C3', 'Eb2', 'G2', 'C2'];
  const hornTones = ['G3', 'C4', 'Eb4', 'D4', 'G3', 'Bb3', 'D4', 'G3'];

  for (let m = 0; m < motifPitches.length; m++) {
    const seq = motifPitches[m];
    const ans = answerVln2[m];
    const dyn = 0.56 + (m / motifPitches.length) * 0.34;
    for (let i = 0; i < 4; i++) {
      const at = t + i * spb * 0.5;
      const dur = i === 3 ? spb * 1.45 : spb * 0.42;
      eng.addNote({ atSec: at, rig: 'violin1', pitch: seq[i], vel: dyn, holdSec: dur, role: 'melody', articulation: 'detache' });
      // Consonant C-minor imitative entry in Violin II & Viola!
      eng.addNote({ atSec: at + spb * 0.5, rig: 'violin2', pitch: ans[i], vel: dyn * 0.78, holdSec: dur * 0.9, role: 'counter' });
      eng.addNote({ atSec: at + spb, rig: 'viola', pitch: noteToMidi(seq[i]) - 12, vel: dyn * 0.72, holdSec: dur * 0.9, role: 'harmony' });
    }
    eng.addNote({ atSec: t, rig: 'cello', pitch: bassLine[m], vel: dyn * 0.85, holdSec: spb * 2.8, role: 'bass' });
    eng.addNote({ atSec: t, rig: 'contrabass', pitch: noteToMidi(bassLine[m]) - 12, vel: dyn * 0.72, holdSec: spb * 2.6, role: 'bass' });
    if (m >= 4) {
      eng.addNote({ atSec: t, rig: 'frenchHorn', pitch: hornTones[m], vel: dyn * 0.68, holdSec: spb * 2.5, role: 'brass' });
      eng.addNote({ atSec: t, rig: 'timpani', pitch: m % 2 === 0 ? 'C2' : 'G2', vel: dyn * 0.74, holdSec: spb * 1.2, role: 'percussion' });
    }
    t += spb * 3.2;
  }
  sections.push({
    at: devStart, end: t,
    label: 'Exposition · Imitative Surge in C Minor',
    insight: 'First violins, seconds, and violas toss the three-short-one-long rhythm across registers, tightening like a coiled spring.',
    dynamic: 'f', energy: 0.82,
  });

  // Section 3: Beethoven's authentic heroic French Horn Call in its golden concert register (Bb3–Eb4–Bb3–F3–Bb3!)
  const sec2Start = t;
  const hornCall: Array<[string | null, number, number?]> = [
    ['Bb3', 0.5, 0.88], ['Bb3', 0.5, 0.90], ['Bb3', 0.5, 0.94], ['Eb4', 2.0, 1.0],
    ['Bb3', 0.5, 0.88], ['F3', 0.5, 0.86], ['Bb3', 2.5, 0.96],
  ];
  t = eng.addLine({ startSec: t, bpm, rig: 'frenchHorn', role: 'brass', notes: hornCall, baseVel: 0.80, legato: 0.96 }) + spb * 0.5;

  const lyricalEb: Array<[string | null, number, number?]> = [
    ['Bb4', 1.0, 0.80], ['Eb5', 1.0, 0.86], ['G5', 1.0, 0.94], ['F5', 1.0, 0.88],
    ['Eb5', 1.0, 0.84], ['D5', 1.0, 0.82], ['Eb5', 2.0, 0.90],
    ['C5', 1.0, 0.82], ['F5', 1.0, 0.88], ['Ab5', 1.0, 0.96], ['G5', 1.0, 0.90],
    ['F5', 1.0, 0.86], ['Eb5', 1.0, 0.82], ['D5', 2.0, 0.88],
    ['Eb5', 1.0, 0.88], ['G5', 1.0, 0.94], ['Bb5', 2.0, 1.00],
    ['Ab5', 1.0, 0.92], ['G5', 1.0, 0.88], ['F5', 1.0, 0.86], ['Eb5', 1.0, 0.90],
  ];
  const ebEnd = eng.addLine({ startSec: t, bpm, rig: 'violin1', role: 'melody', notes: lyricalEb, baseVel: 0.68, legato: 0.96, rubato: 0.03 });
  // Clarinet & flute double gently while cellos whisper the 4-note rhythm beneath!
  eng.addLine({ startSec: t + spb * 8, bpm, rig: 'clarinet', role: 'counter', notes: lyricalEb.slice(8), baseVel: 0.56, legato: 0.96 });
  const ebBass = ['Eb2', 'Bb2', 'Ab2', 'Bb2', 'Eb2', 'G2'];
  for (let i = 0; i < ebBass.length; i++) {
    const at = t + i * spb * 4;
    eng.addNote({ atSec: at, rig: 'cello', pitch: ebBass[i], vel: 0.54, holdSec: spb * 3.6, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'viola', pitch: noteToMidi(ebBass[i]) + 19, vel: 0.46, holdSec: spb * 3.6, role: 'harmony' });
    // Fate motto whispered quietly in the contrabass!
    for (let k = 0; k < 3; k++) {
      eng.addNote({ atSec: at + spb * (2.0 + k * 0.5), rig: 'contrabass', pitch: ebBass[i], vel: 0.44, holdSec: spb * 0.42, role: 'bass' });
    }
  }
  t = ebEnd + spb * 1.2;
  sections.push({
    at: sec2Start, end: t,
    label: 'Second Subject · Horn Call & E♭ Major Cantabile',
    insight: 'A heroic French horn summons opens a tender E♭ major theme — yet listen closely to the cellos and basses still whispering the Fate rhythm underneath.',
    dynamic: 'mp', energy: 0.54,
  });

  // Section 4: Triumphant C Minor Recapitulation & Orchestral Coda
  const codaStart = t;
  for (let i = 0; i < 3; i++) addTutti(t + i * spb * 0.5, noteToMidi('G4'), spb * 0.42, 0.92, true);
  addTutti(t + 1.5 * spb, noteToMidi('Eb4'), spb * 2.4, 0.94, true);
  t += 4.2 * spb;
  const codaChords: Array<[string, string, string, string]> = [
    ['C2', 'C4', 'Eb4', 'G4'],
    ['F2', 'C4', 'F4', 'Ab4'],
    ['G2', 'B3', 'D4', 'G4'],
    ['C2', 'C4', 'Eb4', 'G4'],
    ['G2', 'D4', 'G4', 'B4'],
    ['C2', 'C4', 'Eb4', 'C5'],
  ];
  for (let c = 0; c < codaChords.length; c++) {
    const [bs, n1, n2, n3] = codaChords[c];
    const dur = c === codaChords.length - 1 ? spb * 4.0 : spb * 1.8;
    const v = 0.80 + (c / codaChords.length) * 0.14;
    eng.addNote({ atSec: t, rig: 'contrabass', pitch: bs, vel: v * 0.85, holdSec: dur, role: 'bass' });
    eng.addNote({ atSec: t, rig: 'cello', pitch: noteToMidi(bs) + 12, vel: v * 0.92, holdSec: dur, role: 'bass' });
    eng.addNote({ atSec: t, rig: 'viola', pitch: n1, vel: v * 0.85, holdSec: dur, role: 'harmony' });
    eng.addNote({ atSec: t, rig: 'violin2', pitch: n2, vel: v * 0.88, holdSec: dur, role: 'harmony' });
    eng.addNote({ atSec: t, rig: 'violin1', pitch: noteToMidi(n3) + 12, vel: v, holdSec: dur, role: 'melody', articulation: 'marcato' });
    eng.addNote({ atSec: t, rig: 'trumpet', pitch: n3, vel: v * 0.72, holdSec: dur * 0.85, role: 'brass' });
    eng.addNote({ atSec: t, rig: 'trombone', pitch: n1, vel: v * 0.70, holdSec: dur * 0.9, role: 'brass' });
    eng.addNote({ atSec: t, rig: 'timpani', pitch: bs === 'G2' ? 'G2' : 'C2', vel: v * 0.88, holdSec: Math.min(1.6, dur), role: 'percussion' });
    t += dur + spb * 0.25;
  }
  sections.push({
    at: codaStart, end: t,
    label: 'Recapitulation & Grand C Minor Coda',
    insight: 'Full brass, timpani, and strings lock onto hammer-stroke authentic cadences in C minor.',
    dynamic: 'ff', energy: 0.95,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.6;
  return {
    id: 'pd-beethoven-5', seed: 67005, provenance: 'public-domain',
    title: 'Symphony No. 5 in C minor', subtitle: 'I. Allegro con brio',
    composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    catalogue: 'Op. 67', year: '1808', era: 'Classical', repertoireId: 'beethoven-5',
    forces: 'Symphony Orchestra (Strings, Clarinets, Horns, Trumpets, Trombones, Timpani)',
    venue: 'musikverein-hall', durationSec, keyName: 'C minor', keyPc: 0, mode: 'minor',
    programmeNote: 'Premiered in Vienna in December 1808 during a freezing four-hour concert — four notes that transformed symphonic architecture forever.',
    rightsLabel: pdRightsSummary('Ludwig van Beethoven', '1808'),
    movements: [{
      index: 0, title: 'I. Allegro con brio', form: 'Sonata-Allegro', tempoMarking: 'Allegro con brio',
      bpm, timeSignature: [2, 4], keyName: 'C minor', keyPc: 0, mode: 'minor',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'romantic-landscape',
    }],
    events,
  };
}

// 4. Beethoven — Piano Sonata No. 14 in C# minor "Moonlight", Op. 27 No. 2 (I. Adagio sostenuto)
function buildBeethovenMoonlight(): OpusScore {
  const bpm = 54;
  const spb = 60 / bpm;
  const triplet = spb / 3;
  const eng = new ScoreEngraver(27002);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Authentic bar-by-bar chord triplets of the opening 24 bars (C#m -> C#m/B -> A -> D/F# -> G#7 -> C#m -> E -> B7 -> E -> Em -> C -> Bm -> C#m -> G#7 -> C#m)
  const bars: Array<{
    bass: string[];
    triplets: Array<[string, string, string]>;
    melody?: Array<[number, string, number]>; // [tripletOffset 0..11, pitch, durTriplets]
    dyn: number;
  }> = [
    { bass: ['C#2', 'C#3'], triplets: [['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4']], dyn: 0.40 },
    { bass: ['B1', 'B2'],   triplets: [['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4']], dyn: 0.42 },
    { bass: ['A1', 'A2'],   triplets: [['A3', 'C#4', 'E4'], ['A3', 'C#4', 'E4'], ['A3', 'D4', 'F#4'], ['A3', 'D4', 'F#4']], dyn: 0.46 },
    { bass: ['G#1', 'G#2'], triplets: [['G#3', 'C4', 'F#4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'D#4'], ['F#3', 'C4', 'D#4']], dyn: 0.44 },
    // Bar 5: The haunting dotted G#4 melody enters!
    { bass: ['C#2', 'G#2'], triplets: [['E3', 'G#3', 'C#4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4']],
      melody: [[9, 'G#4', 2.2], [11.2, 'G#4', 0.8]], dyn: 0.48 },
    { bass: ['D#2', 'D#3'], triplets: [['G#3', 'D#4', 'F#4'], ['G#3', 'D#4', 'F#4'], ['G#3', 'D#4', 'F#4'], ['G#3', 'D#4', 'F#4']],
      melody: [[0, 'G#4', 8.5], [9, 'G#4', 2.2], [11.2, 'G#4', 0.8]], dyn: 0.52 },
    { bass: ['E2', 'E3'],   triplets: [['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'B3', 'E4'], ['G#3', 'B3', 'E4']],
      melody: [[0, 'G#4', 5.8], [6, 'A4', 5.8]], dyn: 0.56 },
    { bass: ['E2', 'B2'],   triplets: [['G#3', 'B3', 'E4'], ['G#3', 'B3', 'E4'], ['F#3', 'A3', 'B3'], ['F#3', 'A3', 'D#4']],
      melody: [[0, 'G#4', 5.8], [6, 'F#4', 5.8]], dyn: 0.52 },
    { bass: ['E2', 'E3'],   triplets: [['G#3', 'B3', 'E4'], ['G#3', 'B3', 'E4'], ['G3', 'B3', 'E4'], ['G3', 'B3', 'E4']],
      melody: [[0, 'E4', 8.5], [9, 'G4', 2.2], [11.2, 'G4', 0.8]], dyn: 0.48 },
    { bass: ['E2', 'E3'],   triplets: [['G3', 'B3', 'E4'], ['G3', 'B3', 'E4'], ['G3', 'C4', 'E4'], ['G3', 'C4', 'E4']],
      melody: [[0, 'G4', 8.5], [9, 'G4', 2.2], [11.2, 'G4', 0.8]], dyn: 0.54 },
    { bass: ['D2', 'D3'],   triplets: [['G3', 'B3', 'F4'], ['G3', 'B3', 'F4'], ['G3', 'C4', 'E4'], ['G3', 'C4', 'E4']],
      melody: [[0, 'G4', 5.8], [6, 'F#4', 5.8]], dyn: 0.58 },
    { bass: ['B1', 'B2'],   triplets: [['F#3', 'B3', 'D4'], ['F#3', 'B3', 'D4'], ['E3', 'G3', 'C#4'], ['F#3', 'A#3', 'C#4']],
      melody: [[0, 'B4', 5.8], [6, 'G4', 3.0], [9, 'E4', 3.0]], dyn: 0.56 },
    { bass: ['B1', 'B2'],   triplets: [['F#3', 'B3', 'D4'], ['F#3', 'B3', 'D4'], ['F#3', 'B3', 'D4'], ['F#3', 'B3', 'D4']],
      melody: [[0, 'F#4', 8.5], [9, 'B4', 2.2], [11.2, 'B4', 0.8]], dyn: 0.52 },
    { bass: ['G#1', 'G#2'], triplets: [['G#3', 'B3', 'D#4'], ['G#3', 'B3', 'D#4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4']],
      melody: [[0, 'C#5', 5.8], [6, 'B4', 5.8]], dyn: 0.62 },
    { bass: ['A1', 'A2'],   triplets: [['A3', 'C#4', 'E4'], ['A3', 'C#4', 'E4'], ['A3', 'D4', 'F#4'], ['A3', 'D4', 'F#4']],
      melody: [[0, 'A4', 5.8], [6, 'F#4', 5.8]], dyn: 0.56 },
    { bass: ['G#1', 'G#2'], triplets: [['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C4', 'D#4'], ['F#3', 'C4', 'D#4']],
      melody: [[0, 'E4', 5.8], [6, 'D#4', 5.8]], dyn: 0.46 },
    { bass: ['C#2', 'C#3'], triplets: [['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4'], ['G#3', 'C#4', 'E4']],
      melody: [[0, 'C#4', 11.5]], dyn: 0.36 },
  ];

  // Play twice (Opening Nocturne + Deepened Return)
  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    for (let bi = 0; bi < bars.length; bi++) {
      const bar = bars[bi];
      const barStart = t;
      const rub = 1 + 0.04 * Math.sin((bi / bars.length) * Math.PI);
      const stepT = triplet * rub;
      const dyn = bar.dyn * (pass === 1 ? 0.94 : 1.0);

      // Deep resonant left-hand octave bass
      for (const bNote of bar.bass) {
        eng.addNote({ atSec: barStart, rig: 'concertGrand', pitch: bNote, vel: dyn * 0.88, holdSec: stepT * 11.6, role: 'bass', humanSpreadSec: 0.008 });
      }
      // Continuous murmuring right-hand triplets
      let ti = 0;
      for (const grp of bar.triplets) {
        for (let k = 0; k < 3; k++) {
          eng.addNote({
            atSec: barStart + ti * stepT,
            rig: 'concertGrand',
            pitch: grp[k],
            vel: dyn * (k === 0 ? 0.72 : 0.62),
            holdSec: stepT * 2.6,
            role: 'accompaniment',
            humanSpreadSec: 0.006,
          });
          ti++;
        }
      }
      // Haunting cantabile upper voice
      if (bar.melody) {
        for (const [tOff, pitch, dTrips] of bar.melody) {
          eng.addNote({
            atSec: barStart + tOff * stepT,
            rig: 'concertGrand',
            pitch,
            vel: Math.min(0.84, dyn * 1.38),
            holdSec: dTrips * stepT * 1.05,
            role: 'melody',
            humanSpreadSec: 0.006,
          });
        }
      }
      t += stepT * 12;
    }
    sections.push({
      at: pStart, end: t,
      label: pass === 0 ? 'I. Adagio sostenuto · Nocturnal C♯ Minor' : 'Return · Whispered Recital Coda',
      insight: pass === 0
        ? 'Beethoven instructed "si deve suonare tutto questo pezzo delicatissimamente e senza sordini" — let the dampers stay lifted so the strings glow like moonlight on still water.'
        : 'In the reprise, the triplet current stays unbroken while the upper lament sinks softly into the dark acoustic floor of the concert grand.',
      dynamic: pass === 0 ? 'p' : 'pp',
      energy: pass === 0 ? 0.34 : 0.24,
    });
  }

  const { events, rigs } = eng.finalize();
  const durationSec = t + 4.5;
  return {
    id: 'pd-beethoven-moonlight', seed: 27002, provenance: 'public-domain',
    title: 'Piano Sonata No. 14 in C♯ minor ("Moonlight")', subtitle: 'I. Adagio sostenuto',
    composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    catalogue: 'Op. 27 No. 2', year: '1801', era: 'Classical', repertoireId: 'beethoven-moonlight',
    forces: '1926 Concert Grand Piano',
    venue: 'conservatory-stage', durationSec, keyName: 'C♯ minor', keyPc: 1, mode: 'minor',
    programmeNote: 'Subtitled "Sonata quasi una fantasia" — Beethoven inverted the classical sonata plan by opening with an unforgettable hushed meditation.',
    rightsLabel: pdRightsSummary('Ludwig van Beethoven', '1801'),
    movements: [{
      index: 0, title: 'I. Adagio sostenuto', form: 'Fantasia-Nocturne', tempoMarking: 'Adagio sostenuto',
      bpm, timeSignature: [4, 4], keyName: 'C♯ minor', keyPc: 1, mode: 'minor',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'nocturne-tonalist',
    }],
    events,
  };
}

// 5. J. S. Bach — Cello Suite No. 1 in G major, BWV 1007 (I. Prélude)
function buildBachCelloSuite1(): OpusScore {
  const bpm = 76;
  const spb = 60 / bpm;
  const sixteenth = spb / 4;
  const eng = new ScoreEngraver(100701);
  let t = 0.4;
  const sections: OpusSectionMarker[] = [];

  // Authentic bar-by-bar 16th-note patterns of BWV 1007 Prélude (opening arc & bariolage climax)
  const patterns: Array<[string, string, string, string, string, string, string, string]> = [
    ['G2', 'D3', 'B3', 'A3', 'B3', 'D3', 'B3', 'D3'], // I (G)
    ['G2', 'E3', 'C4', 'B3', 'C4', 'E3', 'C4', 'E3'], // IV/G (C/G)
    ['G2', 'F#3', 'C4', 'B3', 'C4', 'F#3', 'C4', 'F#3'], // V7/G (D7/G)
    ['G2', 'G3', 'B3', 'A3', 'B3', 'G3', 'B3', 'G3'], // I (G)
    ['G2', 'E3', 'B3', 'A3', 'B3', 'G3', 'F#3', 'G3'], // vi/G (Em)
    ['G2', 'F#3', 'D4', 'C#4', 'D4', 'F#3', 'A3', 'F#3'], // V/V
    ['G2', 'G3', 'D4', 'C4', 'D4', 'G3', 'B3', 'G3'],
    ['F#2', 'D3', 'A3', 'G3', 'A3', 'D3', 'F#3', 'D3'], // V6
    ['E2', 'G3', 'B3', 'A3', 'B3', 'G3', 'E3', 'G3'], // vi
    ['E2', 'C#3', 'G3', 'F#3', 'G3', 'C#3', 'E3', 'C#3'], // V7/vi
    ['D2', 'A2', 'F#3', 'E3', 'F#3', 'A2', 'D3', 'A2'], // V (D)
    ['D2', 'B2', 'G3', 'F#3', 'G3', 'B2', 'D3', 'B2'],
    ['D2', 'C3', 'A3', 'G3', 'A3', 'C3', 'F#3', 'C3'], // V7
    ['G2', 'D3', 'B3', 'A3', 'G3', 'F#3', 'E3', 'D3'], // Descending scale cascade
    ['C2', 'G2', 'E3', 'D3', 'E3', 'G2', 'C3', 'G2'], // IV
    ['A2', 'E3', 'C4', 'B3', 'C4', 'E3', 'A3', 'E3'], // ii
    ['D2', 'A2', 'F#3', 'A3', 'C4', 'A3', 'F#3', 'A3'], // Dominant bariolage build
    ['D2', 'B2', 'G3', 'B3', 'D4', 'B3', 'G3', 'B3'],
    ['D2', 'C3', 'A3', 'C4', 'F#4', 'C4', 'A3', 'C4'],
    ['G2', 'D3', 'B3', 'D4', 'G4', 'D4', 'B3', 'G3'], // Radiant G major resolution!
  ];

  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    for (let bi = 0; bi < patterns.length; bi++) {
      const pat = patterns[bi];
      const reps = bi < 4 || bi >= 16 ? 2 : 2;
      const arch = 0.56 + 0.24 * Math.sin((bi / patterns.length) * Math.PI);
      for (let rep = 0; rep < reps; rep++) {
        for (let i = 0; i < 8; i++) {
          const isBass = i === 0;
          const isPeak = i === 2 || i === 4;
          const rub = isBass ? 1.12 : bi === patterns.length - 1 && rep === 1 && i > 4 ? 1.28 : 1.0;
          const dur = sixteenth * rub;
          eng.addNote({
            atSec: t,
            rig: 'cello',
            pitch: pat[i],
            vel: arch * (isBass ? 1.12 : isPeak ? 1.02 : 0.84),
            holdSec: isBass ? dur * 2.2 : dur * 1.15,
            role: isBass ? 'bass' : 'melody',
            humanSpreadSec: 0.007,
          });
          t += dur;
        }
      }
    }
    // Resonant final G-major triple-stop arpeggio on final pass
    if (pass === 1) {
      eng.addChord({
        atSec: t, rig: 'cello', pitches: ['G2', 'D3', 'B3', 'G4'],
        vel: 0.78, holdSec: 4.0, role: 'melody', rollSec: 0.06,
      });
      t += 4.2;
    }
    sections.push({
      at: pStart, end: t,
      label: pass === 0 ? 'I. Prélude · Implied Polyphony in G Major' : 'Second Reading · Bariolage & Cadential Arch',
      insight: pass === 0
        ? 'A single unaccompanied cello line implies four-voice Baroque harmony — listen for the invisible bass line singing on every downbeat.'
        : 'Through rising dominant pedal waves, the solo bow illuminates the vaulted acoustics of the Leipzig nave.',
      dynamic: pass === 0 ? 'mp' : 'mf',
      energy: pass === 0 ? 0.52 : 0.64,
    });
  }

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.5;
  return {
    id: 'pd-bach-bwv1007', seed: 100701, provenance: 'public-domain',
    title: 'Cello Suite No. 1 in G major', subtitle: 'I. Prélude',
    composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    catalogue: 'BWV 1007', year: '1720', era: 'Baroque', repertoireId: 'bach-cello-suites',
    forces: 'Solo Cremonese Cello',
    venue: 'baroque-chapel', durationSec, keyName: 'G major', keyPc: 7, mode: 'major',
    programmeNote: 'Composed in Köthen around 1720 — one unaccompanied bowed line evoking the architecture of a complete Baroque choir.',
    rightsLabel: pdRightsSummary('Johann Sebastian Bach', '1720'),
    movements: [{
      index: 0, title: 'I. Prélude', form: 'Baroque Arpeggio Prélude', tempoMarking: 'Andante moderato',
      bpm, timeSignature: [4, 4], keyName: 'G major', keyPc: 7, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'baroque-chiaroscuro',
    }],
    events,
  };
}

// 6. J. S. Bach — The Well-Tempered Clavier, Book I: Prelude No. 1 in C major, BWV 846 (Complete 35 bars!)
function buildBachWtc1(): OpusScore {
  const bpm = 74;
  const spb = 60 / bpm;
  const step = spb / 4;
  const eng = new ScoreEngraver(84601);
  let t = 0.4;

  // All 34 broken-chord measures of BWV 846 verbatim! [bass1, bass2, mid, hi1, hi2]
  const wtcChords: Array<[string, string, string, string, string]> = [
    ['C4', 'E4', 'G4', 'C5', 'E5'], // 1 C
    ['C4', 'D4', 'A4', 'D5', 'F5'], // 2 Dm7/C
    ['B3', 'D4', 'G4', 'D5', 'F5'], // 3 G7/B
    ['C4', 'E4', 'G4', 'C5', 'E5'], // 4 C
    ['C4', 'E4', 'A4', 'E5', 'A5'], // 5 Am/C
    ['C4', 'D4', 'F#4', 'A4', 'D5'], // 6 D7/C
    ['B3', 'D4', 'G4', 'D5', 'G5'], // 7 G/B
    ['B3', 'C4', 'E4', 'G4', 'C5'], // 8 Cmaj7/B
    ['A3', 'C4', 'E4', 'G4', 'C5'], // 9 Am7
    ['D3', 'A3', 'D4', 'F#4', 'C5'], // 10 D7
    ['G3', 'B3', 'D4', 'G4', 'B4'], // 11 G
    ['G3', 'Bb3', 'E4', 'G4', 'C#5'], // 12 C#dim7/G
    ['F3', 'A3', 'D4', 'A4', 'D5'], // 13 Dm/F
    ['F3', 'Ab3', 'D4', 'F4', 'B4'], // 14 Bdim7/F
    ['E3', 'G3', 'C4', 'G4', 'C5'], // 15 C/E
    ['E3', 'F3', 'A3', 'C4', 'F4'], // 16 Fmaj7/E
    ['D3', 'F3', 'A3', 'C4', 'F4'], // 17 Dm7
    ['G2', 'D3', 'G3', 'B3', 'F4'], // 18 G7
    ['C3', 'E3', 'G3', 'C4', 'E4'], // 19 C
    ['C3', 'G3', 'Bb3', 'C4', 'E4'], // 20 C7
    ['F2', 'F3', 'A3', 'C4', 'E4'], // 21 Fmaj7
    ['F#2', 'C3', 'A3', 'C4', 'Eb4'], // 22 F#dim7
    ['Ab2', 'F3', 'B3', 'C4', 'D4'], // 23 G7b9/Ab
    ['G2', 'F3', 'G3', 'B3', 'D4'], // 24 G7
    ['G2', 'E3', 'G3', 'C4', 'E4'], // 25 C/G (G pedal!)
    ['G2', 'D3', 'G3', 'C4', 'F4'], // 26 G7sus4
    ['G2', 'D3', 'G3', 'B3', 'F4'], // 27 G7
    ['G2', 'Eb3', 'A3', 'C4', 'F#4'], // 28 F#dim7/G
    ['G2', 'E3', 'G3', 'C4', 'G4'], // 29 C/G
    ['G2', 'D3', 'G3', 'C4', 'F4'], // 30 G7sus4
    ['G2', 'D3', 'G3', 'B3', 'F4'], // 31 G7
    ['C2', 'C3', 'G3', 'Bb3', 'E4'], // 32 C7 (C pedal!)
    ['C2', 'C3', 'F3', 'A3', 'C4'], // 33 F/C
    ['C2', 'B2', 'G3', 'B3', 'D4'], // 34 G7/C
  ];

  const halfTime = t + wtcChords.length * 8 * step;
  for (let bi = 0; bi < wtcChords.length; bi++) {
    const ch = wtcChords[bi];
    const dyn = 0.44 + 0.18 * Math.sin((bi / wtcChords.length) * Math.PI);
    const rit = bi >= 31 ? 1 + (bi - 30) * 0.08 : 1.0;
    const s = step * rit;
    // Standard Bach 1-2-3-4-5-3-4-5 twice per bar
    const order = [0, 1, 2, 3, 4, 2, 3, 4];
    for (let rep = 0; rep < 2; rep++) {
      for (let k = 0; k < order.length; k++) {
        const idx = order[k];
        const hold = idx <= 1 ? s * 7.5 : s * 3.0;
        eng.addNote({
          atSec: t,
          rig: 'concertGrand',
          pitch: ch[idx],
          vel: dyn * (idx === 0 ? 1.08 : idx === 4 ? 1.04 : 0.84),
          holdSec: hold,
          role: idx <= 1 ? 'bass' : 'accompaniment',
          humanSpreadSec: 0.005,
        });
        // Delicate pedal harp shimmer on the upper apex every second bar in the second half!
        if (bi >= 18 && rep === 1 && k === 4) {
          eng.addNote({ atSec: t, rig: 'pedalHarp', pitch: ch[4], vel: dyn * 0.42, holdSec: s * 6.0, role: 'counter' });
        }
        t += s;
      }
    }
  }
  // Bar 35: Final C major chord
  eng.addChord({
    atSec: t, rig: 'concertGrand', pitches: ['C2', 'C3', 'E4', 'G4', 'C5'],
    vel: 0.62, holdSec: 5.0, role: 'harmony', rollSec: 0.035,
  });
  t += 5.2;

  const { events, rigs } = eng.finalize();
  const durationSec = t + 2.5;
  return {
    id: 'pd-bach-bwv846', seed: 84601, provenance: 'public-domain',
    title: 'The Well-Tempered Clavier, Book I — Prelude No. 1 in C major',
    subtitle: 'BWV 846',
    composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    catalogue: 'BWV 846', year: '1722', era: 'Baroque', repertoireId: 'bach-wtc1',
    forces: '1926 Concert Grand Piano & Pedal Harp Echo',
    venue: 'baroque-chapel', durationSec, keyName: 'C major', keyPc: 0, mode: 'major',
    programmeNote: 'All 35 measures of Bach’s luminous C major prelude — pure harmonic architecture where every chord unfolds as a translucent arpeggiated wave.',
    rightsLabel: pdRightsSummary('Johann Sebastian Bach', '1722'),
    movements: [{
      index: 0, title: 'Prelude No. 1 in C major', form: 'Baroque Harmonic Prelude', tempoMarking: 'Moderato',
      bpm, timeSignature: [4, 4], keyName: 'C major', keyPc: 0, mode: 'major',
      at: 0, end: durationSec, rigs,
      sections: [
        { at: 0.4, end: halfTime, label: 'Opening Waves · Tonic to Dominant', insight: 'Each measure freezes a single five-voice chord into an unhurried rising tide.', dynamic: 'p', energy: 0.38 },
        { at: halfTime, end: t, label: 'Dominant & Tonic Pedals · Resolution', insight: 'Listen to the low G pedal anchoring bars 25–31 before releasing into the luminous final C pedal.', dynamic: 'mp', energy: 0.48 },
      ],
      paintingStyle: 'dutch-still-life',
    }],
    events,
  };
}

// 7. Johann Pachelbel — Canon in D major, P. 37 (True Strict 2-Bar 3-Violin Canon!)
function buildPachelbelCanon(): OpusScore {
  const bpm = 64;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(37001);
  let t = 0.4;

  // Eternal 8-note ground bass (2 bars in 4/4 = 8 quarter notes): D - A - B - F# - G - D - G - A
  const groundBass = ['D2', 'A1', 'B1', 'F#1', 'G1', 'D1', 'G1', 'A1'];
  const groundChords = [
    ['D3', 'F#3', 'A3'], ['A2', 'C#3', 'E3'], ['B2', 'D3', 'F#3'], ['F#2', 'A2', 'C#3'],
    ['G2', 'B2', 'D3'],  ['D2', 'F#2', 'A2'], ['G2', 'B2', 'D3'],  ['A2', 'C#3', 'E3'],
  ];

  // Authentic escalating canonical melody (each 8-beat phrase enters Violin 1, then Violin 2 8 beats later, then Violin 3 / Viola 16 beats later!)
  const canonPhrases: Array<Array<[string, number]>> = [
    // Variation 1: Serene quarter notes
    [['F#5', 1], ['E5', 1], ['D5', 1], ['C#5', 1], ['B4', 1], ['A4', 1], ['B4', 1], ['C#5', 1]],
    // Variation 2: Descending stepwise counterpoint
    [['D5', 1], ['C#5', 1], ['B4', 1], ['A4', 1], ['G4', 1], ['F#4', 1], ['G4', 1], ['E4', 1]],
    // Variation 3: Flowing eighth-note broken chords
    [
      ['D4', 0.5], ['F#4', 0.5], ['A4', 0.5], ['G4', 0.5], ['F#4', 0.5], ['D4', 0.5], ['F#4', 0.5], ['E4', 0.5],
      ['D4', 0.5], ['B3', 0.5], ['D4', 0.5], ['A4', 0.5], ['G4', 0.5], ['B4', 0.5], ['A4', 0.5], ['G4', 0.5],
    ],
    // Variation 4: Radiant baroque sixteenth-note cascade!
    [
      ['F#5', 0.5], ['E5', 0.5], ['F#5', 0.5], ['A5', 0.5], ['G5', 0.5], ['F#5', 0.5], ['E5', 0.5], ['D5', 0.5],
      ['B4', 0.5], ['D5', 0.5], ['F#5', 0.5], ['E5', 0.5], ['D5', 0.5], ['B4', 0.5], ['C#5', 0.5], ['E5', 0.5],
    ],
    // Variation 5: Soaring high register lyrical arc
    [
      ['A5', 1.5], ['F#5', 0.5], ['G5', 0.5], ['A5', 0.5], ['F#5', 0.5], ['G5', 0.5],
      ['B5', 1.0], ['A5', 0.5], ['G5', 0.5], ['F#5', 0.5], ['E5', 0.5], ['D5', 0.5], ['E5', 0.5],
    ],
    // Variation 6: Tranquil return to serenity
    [['F#5', 1], ['E5', 1], ['D5', 1], ['C#5', 1], ['B4', 1], ['A4', 1], ['B4', 1], ['C#5', 1]],
  ];

  const totalCycles = canonPhrases.length + 3; // 1 intro ground cycle + canon + 2 trailing canon landings
  const cycleSec = 8 * spb;

  // Ground bass (Cello + Contrabass + Harpsichord continuo across every cycle)
  for (let cyc = 0; cyc < totalCycles; cyc++) {
    const cStart = t + cyc * cycleSec;
    const dyn = 0.48 + 0.22 * Math.sin((cyc / totalCycles) * Math.PI);
    for (let i = 0; i < 8; i++) {
      const at = cStart + i * spb;
      eng.addNote({ atSec: at, rig: 'cello', pitch: groundBass[i], vel: dyn * 0.92, holdSec: spb * 0.94, role: 'bass' });
      if (cyc >= 2) {
        eng.addNote({ atSec: at, rig: 'contrabass', pitch: groundBass[i], vel: dyn * 0.68, holdSec: spb * 0.90, role: 'bass' });
      }
      eng.addChord({ atSec: at, rig: 'harpsichord', pitches: groundChords[i], vel: dyn * 0.56, holdSec: spb * 0.85, role: 'accompaniment', rollSec: 0.015 });
    }
  }

  // Three strict canonical voices (Violin 1 at cycle 1, Violin 2 at cycle 2, Viola/Violin 3 at cycle 3!)
  const voiceRigs: OpusRigId[] = ['violin1', 'violin2', 'viola'];
  for (let v = 0; v < 3; v++) {
    let cur = t + (1 + v) * cycleSec;
    for (let pi = 0; pi < canonPhrases.length; pi++) {
      const phrase = canonPhrases[pi];
      const dyn = 0.54 + (pi === 3 || pi === 4 ? 0.16 : 0.04) - v * 0.04;
      for (const [p, b] of phrase) {
        const midi = v === 2 ? noteToMidi(p) - 12 : noteToMidi(p);
        eng.addNote({
          atSec: cur, rig: voiceRigs[v], pitch: midi, vel: dyn,
          holdSec: b * spb * 0.96, role: v === 0 ? 'melody' : 'counter', humanSpreadSec: 0.008,
        });
        cur += b * spb;
      }
    }
  }

  // Final radiant D major cadence chord
  const endPos = t + totalCycles * cycleSec;
  eng.addChord({ atSec: endPos, rig: 'stringQuartet', pitches: ['D3', 'A3', 'F#4', 'D5'], vel: 0.68, holdSec: 4.4, role: 'harmony', rollSec: 0.02 });
  eng.addNote({ atSec: endPos, rig: 'cello', pitch: 'D2', vel: 0.72, holdSec: 4.4, role: 'bass' });

  const { events, rigs } = eng.finalize();
  const durationSec = endPos + 5.2;
  return {
    id: 'pd-pachelbel-canon', seed: 37001, provenance: 'public-domain',
    title: 'Canon in D major', subtitle: 'Three Voices in Strict Canon over Ground Bass',
    composer: 'Johann Pachelbel', composerFigureId: 'bach',
    catalogue: 'P. 37', year: '1680', era: 'Baroque', repertoireId: 'pachelbel-canon',
    forces: 'Three Upper Strings, Cello, Contrabass & Baroque Continuo Clavier',
    venue: 'baroque-chapel', durationSec, keyName: 'D major', keyPc: 2, mode: 'major',
    programmeNote: 'A strict three-voice canon over an unchanging eight-note ground bass — each string voice enters exactly two bars behind the leader, weaving escalating Baroque divisions.',
    rightsLabel: pdRightsSummary('Johann Pachelbel', '1680'),
    movements: [{
      index: 0, title: 'Canon in D major', form: 'Strict 3-Voice Canon on Ground Bass', tempoMarking: 'Andante con moto',
      bpm, timeSignature: [4, 4], keyName: 'D major', keyPc: 2, mode: 'major',
      at: 0, end: durationSec, rigs,
      sections: [
        { at: 0.4, end: t + 2 * cycleSec, label: 'Ground Bass & First Canonical Entry', insight: 'Cello and Baroque clavier establish the eight-chord ostinato before Violin I enters overhead.', dynamic: 'p', energy: 0.35 },
        { at: t + 2 * cycleSec, end: t + 5 * cycleSec, label: 'Three-Voice Imitation & Eighth Divisions', insight: 'Notice how Violin II and Viola repeat Violin I’s exact line two and four bars later — strict Baroque counterpoint.', dynamic: 'mf', energy: 0.62 },
        { at: t + 5 * cycleSec, end: endPos, label: 'Soaring Climactic Divisions & Resolution', insight: 'All three upper voices interlace in shimmering Baroque subdivisions before settling gracefully home to D major.', dynamic: 'f', energy: 0.78 },
      ],
      paintingStyle: 'renaissance-fresco',
    }],
    events,
  };
}

// 8. Antonio Vivaldi — The Four Seasons: "Spring" (La Primavera), Op. 8 No. 1, RV 269 (I. Allegro)
function buildVivaldiSpring(): OpusScore {
  const bpm = 112;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(26901);
  let t = 0.4;
  const sections: OpusSectionMarker[] = [];

  // Joyous E-major Spring Ritornello!
  const ritornello: Array<[string | null, number, number?]> = [
    ['E5', 0.5, 0.92], ['G#5', 0.5, 1.0], ['G#5', 0.5, 1.0], ['G#5', 0.5, 1.0], ['F#5', 0.25, 0.92], ['E5', 0.25, 0.90], ['B5', 1.5, 1.12],
    ['B5', 0.25, 0.94], ['A5', 0.25, 0.92], ['G#5', 0.5, 1.0], ['G#5', 0.5, 1.0], ['G#5', 0.5, 1.0], ['F#5', 0.25, 0.92], ['E5', 0.25, 0.90], ['B5', 1.5, 1.12],
    ['B5', 0.25, 0.96], ['A5', 0.25, 0.94], ['G#5', 0.5, 1.0], ['A5', 0.5, 1.02], ['B5', 0.5, 1.06], ['A5', 0.5, 1.0], ['G#5', 0.5, 0.96], ['F#5', 0.5, 0.94], ['E5', 1.0, 1.02],
  ];

  // Birdsong Solo Episode (high singing trills & Baroque violin sparkles!)
  const birdsong: Array<[string | null, number, number?]> = [
    ['B5', 0.25, 0.92], ['C#6', 0.25, 0.96], ['B5', 0.25, 0.92], ['C#6', 0.25, 0.98], ['B5', 0.5, 0.90], ['G#5', 0.5, 0.86],
    ['E5', 0.5, 0.84], ['B5', 0.25, 0.94], ['A5', 0.25, 0.90], ['G#5', 0.25, 0.92], ['A5', 0.25, 0.94], ['B5', 1.0, 1.02],
    ['C#6', 0.25, 0.96], ['B5', 0.25, 0.92], ['A5', 0.25, 0.90], ['G#5', 0.25, 0.88], ['F#5', 0.5, 0.86], ['G#5', 0.5, 0.92], ['A5', 0.5, 0.96], ['B5', 0.5, 1.00],
    ['G#5', 0.5, 0.94], ['F#5', 0.5, 0.90], ['E5', 2.0, 0.96],
  ];

  const playRitornello = (startSec: number, dyn: number, label: string, insight: string) => {
    const endT = eng.addLine({ startSec, bpm, rig: 'violin1', role: 'melody', notes: ritornello, baseVel: dyn, legato: 0.86, articulation: 'detache' });
    // Ripieno Baroque Strings & Harpsichord Continuo in E major (I - V - I - IV - V - I)
    const bassProg = ['E2', 'E2', 'B1', 'E2', 'E2', 'B1', 'E2', 'A2', 'B1', 'E2'];
    for (let i = 0; i < bassProg.length; i++) {
      const at = startSec + i * spb * 1.2;
      eng.addNote({ atSec: at, rig: 'cello', pitch: bassProg[i], vel: dyn * 0.84, holdSec: spb * 1.05, role: 'bass' });
      eng.addNote({ atSec: at, rig: 'viola', pitch: noteToMidi(bassProg[i]) + 19, vel: dyn * 0.72, holdSec: spb * 1.0, role: 'harmony' });
      eng.addNote({ atSec: at, rig: 'violin2', pitch: noteToMidi(bassProg[i]) + 28, vel: dyn * 0.74, holdSec: spb * 1.0, role: 'harmony' });
      eng.addChord({ atSec: at, rig: 'harpsichord', pitches: [noteToMidi(bassProg[i]) + 12, noteToMidi(bassProg[i]) + 16, noteToMidi(bassProg[i]) + 19], vel: dyn * 0.56, holdSec: spb * 0.95, role: 'accompaniment' });
    }
    sections.push({ at: startSec, end: endT, label, insight, dynamic: dyn > 0.72 ? 'f' : 'p', energy: dyn });
    return endT;
  };

  t = playRitornello(t, 0.78, 'Ritornello · Spring Has Arrived (Forte)', 'Vivaldi’s accompanying sonnet declares: "Springtime is upon us" — bright E-major strings dance over harpsichord continuo.');
  t = playRitornello(t + spb * 0.5, 0.54, 'Echo Ritornello · Baroque Terraced Dynamics (Piano)', 'Classic Baroque terraced dynamics: the exact same theme repeats immediately as an intimate chamber echo.');

  const bStart = t + spb * 0.5;
  const bEnd = eng.addLine({ startSec: bStart, bpm, rig: 'violin1', role: 'melody', notes: birdsong, baseVel: 0.72, legato: 0.84 });
  eng.addLine({ startSec: bStart + spb * 1.0, bpm, rig: 'violin2', role: 'counter', notes: birdsong.slice(0, 12), baseVel: 0.62, legato: 0.82 });
  eng.addNote({ atSec: bStart, rig: 'harpsichord', pitch: 'E3', vel: 0.44, holdSec: bEnd - bStart, role: 'accompaniment' });
  sections.push({
    at: bStart, end: bEnd,
    label: 'Solo Episode · The Birds Greet Spring with Joyous Song',
    insight: 'Two solo violins trade bright Baroque trills and cascading arpeggios depicting songbirds in the Venetian sunlight.',
    dynamic: 'mf', energy: 0.68,
  });

  t = playRitornello(bEnd + spb * 0.5, 0.82, 'Final Ritornello · Radiant E-Major Tutti', 'The full chamber ensemble returns to seal Spring’s joyful opening concerto movement.');

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.4;
  return {
    id: 'pd-vivaldi-spring', seed: 26901, provenance: 'public-domain',
    title: 'The Four Seasons — Concerto No. 1 "Spring" (La Primavera)', subtitle: 'I. Allegro',
    composer: 'Antonio Vivaldi', composerFigureId: 'vivaldi',
    catalogue: 'Op. 8 No. 1, RV 269', year: '1720', era: 'Baroque', repertoireId: 'vivaldi-four-seasons',
    forces: 'Solo Violin, Baroque Chamber Strings & Harpsichord Continuo',
    venue: 'baroque-chapel', durationSec, keyName: 'E major', keyPc: 4, mode: 'major',
    programmeNote: 'Published with four pictorial sonnets — Vivaldi’s vibrant ritornello form became the blueprint for every solo concerto that followed.',
    rightsLabel: pdRightsSummary('Antonio Vivaldi', '1720'),
    movements: [{
      index: 0, title: 'I. Allegro', form: 'Baroque Ritornello Concerto', tempoMarking: 'Allegro',
      bpm, timeSignature: [4, 4], keyName: 'E major', keyPc: 4, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'impressionist-pleinair',
    }],
    events,
  };
}

// 9. Frédéric Chopin — Nocturne in E♭ major, Op. 9 No. 2
function buildChopinNocturne(): OpusScore {
  const bpm = 60;
  const spb = 60 / bpm; // dotted quarter feel
  const beat = spb / 3; // 12/8 eighth-note pulse
  const eng = new ScoreEngraver(9002);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Authentic opening Eb major Nocturne melody & waltz-like 12/8 left hand
  const measures: Array<{
    lh: Array<[string, [string, string, string], [string, string, string]]>; // 4 groups of 3 eighths per 12/8 bar (or 2 per half-bar)
    rh: Array<[number, string, number, number?]>; // [eighthIdx 0..11, pitch, durEighths, velMul]
  }> = [
    {
      lh: [['Eb2', ['G3', 'Bb3', 'Eb4'], ['G3', 'Bb3', 'Eb4']], ['G2', ['Bb3', 'Eb4', 'G4'], ['Bb3', 'Eb4', 'G4']]],
      rh: [[0, 'G5', 3.0, 1.05], [3, 'F5', 1.0, 0.92], [4, 'G5', 1.0, 0.96], [5, 'F5', 1.0, 0.90]],
    },
    {
      lh: [['C2', ['G3', 'C4', 'Eb4'], ['G3', 'C4', 'Eb4']], ['F2', ['A3', 'C4', 'Eb4'], ['A3', 'C4', 'Eb4']]],
      rh: [[0, 'Eb5', 2.0, 0.96], [2, 'Bb4', 1.0, 0.84], [3, 'G5', 2.0, 1.04], [5, 'C5', 1.0, 0.88]],
    },
    {
      lh: [['Bb1', ['F3', 'Bb3', 'D4'], ['F3', 'Bb3', 'D4']], ['Eb2', ['G3', 'Bb3', 'Eb4'], ['G3', 'Bb3', 'Eb4']]],
      rh: [[0, 'C6', 2.0, 1.12], [2, 'Bb5', 1.0, 0.98], [3, 'G5', 2.0, 0.96], [5, 'F5', 1.0, 0.90]],
    },
    {
      lh: [['Ab2', ['C4', 'Eb4', 'Ab4'], ['C4', 'Eb4', 'Ab4']], ['Bb1', ['Ab3', 'Bb3', 'D4'], ['Ab3', 'Bb3', 'D4']]],
      rh: [[0, 'G5', 1.5, 0.98], [1.5, 'F5', 0.5, 0.90], [2, 'Eb5', 1.0, 0.92], [3, 'D5', 1.5, 0.88], [4.5, 'F5', 1.5, 0.94]],
    },
    {
      lh: [['Eb2', ['G3', 'Bb3', 'Eb4'], ['G3', 'Bb3', 'Eb4']], ['C2', ['G3', 'Bb3', 'E4'], ['G3', 'Bb3', 'E4']]],
      rh: [[0, 'Eb5', 3.0, 0.92], [3, 'C5', 2.0, 0.88], [5, 'G5', 1.0, 1.0]],
    },
    {
      lh: [['F2', ['Ab3', 'C4', 'F4'], ['Ab3', 'C4', 'F4']], ['Bb1', ['F3', 'Ab3', 'D4'], ['F3', 'Ab3', 'D4']]],
      rh: [[0, 'F5', 2.0, 0.98], [2, 'Eb5', 1.0, 0.92], [3, 'D5', 2.0, 0.90], [5, 'C5', 1.0, 0.86]],
    },
    {
      lh: [['Eb2', ['G3', 'Bb3', 'Eb4'], ['G3', 'Bb3', 'Eb4']], ['Ab1', ['Eb3', 'Ab3', 'C4'], ['Eb3', 'Ab3', 'C4']]],
      rh: [[0, 'Bb4', 2.0, 0.86], [2, 'Eb5', 1.0, 0.94], [3, 'Ab5', 2.0, 1.04], [5, 'G5', 1.0, 0.96]],
    },
    {
      lh: [['Bb1', ['F3', 'Ab3', 'D4'], ['F3', 'Ab3', 'D4']], ['Eb2', ['G3', 'Bb3', 'Eb4'], ['G3', 'Bb3', 'Eb4']]],
      rh: [[0, 'F5', 2.0, 0.94], [2, 'D5', 1.0, 0.88], [3, 'Eb5', 3.0, 0.92]],
    },
  ];

  // Pickup Bb4 before first statement
  eng.addNote({ atSec: t, rig: 'concertGrand', pitch: 'Bb4', vel: 0.56, holdSec: beat * 1.1, role: 'melody' });
  t += beat;

  for (let pass = 0; pass < 3; pass++) {
    const pStart = t;
    const orn = pass >= 1;
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const rub = 1 + 0.055 * Math.sin((mi / measures.length) * Math.PI);
      const b = beat * rub;
      const dyn = (pass === 2 ? 0.50 : pass === 1 ? 0.62 : 0.56) * (0.92 + 0.14 * Math.sin((mi / measures.length) * Math.PI));

      // 6 eighth-note slots (two 3-eighth waltz beats per bar)
      for (let g = 0; g < 2; g++) {
        const [bass, ch1, ch2] = m.lh[g];
        const gAt = t + g * 3 * b;
        eng.addNote({ atSec: gAt, rig: 'concertGrand', pitch: bass, vel: dyn * 0.88, holdSec: b * 2.8, role: 'bass', humanSpreadSec: 0.008 });
        eng.addChord({ atSec: gAt + b, rig: 'concertGrand', pitches: ch1, vel: dyn * 0.62, holdSec: b * 1.4, role: 'accompaniment', rollSec: 0.010 });
        eng.addChord({ atSec: gAt + 2 * b, rig: 'concertGrand', pitches: ch2, vel: dyn * 0.54, holdSec: b * 1.1, role: 'accompaniment', rollSec: 0.010 });
      }
      // Bel canto singing right hand (with delicate Chopin turn ornaments on repeats!)
      for (const [off, pitch, dur, vm = 1.0] of m.rh) {
        const at = t + off * b;
        if (orn && dur >= 2.0 && off === 0 && mi % 2 === 0) {
          // Graceful Chopin upper neighbor turn
          const base = noteToMidi(pitch);
          eng.addNote({ atSec: at, rig: 'concertGrand', pitch: base, vel: dyn * 1.24 * vm, holdSec: b * 0.55, role: 'melody' });
          eng.addNote({ atSec: at + b * 0.55, rig: 'concertGrand', pitch: base + 2, vel: dyn * 1.14 * vm, holdSec: b * 0.45, role: 'melody' });
          eng.addNote({ atSec: at + b * 1.0, rig: 'concertGrand', pitch: base, vel: dyn * 1.22 * vm, holdSec: (dur - 1.0) * b * 1.05, role: 'melody' });
        } else {
          eng.addNote({ atSec: at, rig: 'concertGrand', pitch, vel: Math.min(0.88, dyn * 1.26 * vm), holdSec: dur * b * 1.05, role: 'melody', humanSpreadSec: 0.01 });
        }
      }
      t += 6 * b;
    }
    sections.push({
      at: pStart, end: t,
      label: pass === 0 ? 'Theme A · Bel Canto Melody in E♭ Major' : pass === 1 ? 'Ornamented Return · Salon Rubato' : 'Sotto Voce Coda · Candlelit Fade',
      insight: pass === 0
        ? 'Chopin modeled his nocturnal melodies on Bellini’s bel canto operas — the right hand sings freely while the left keeps a tender waltz pulse.'
        : pass === 1
          ? 'Notice the delicate Chopin embellishments blooming atop the sustained melody notes, never rushing the acoustic bloom of the room.'
          : 'A hushed final refrain settles gently into E♭ major.',
      dynamic: pass === 2 ? 'pp' : pass === 1 ? 'mf' : 'p',
      energy: pass === 2 ? 0.28 : pass === 1 ? 0.54 : 0.42,
    });
  }

  eng.addChord({ atSec: t, rig: 'concertGrand', pitches: ['Eb2', 'Bb2', 'G3', 'Bb3', 'Eb4', 'G4'], vel: 0.48, holdSec: 5.0, role: 'harmony', rollSec: 0.045 });
  t += 5.4;

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-chopin-op9-2', seed: 9002, provenance: 'public-domain',
    title: 'Nocturne in E♭ major', subtitle: 'Andante',
    composer: 'Frédéric Chopin', composerFigureId: 'chopin',
    catalogue: 'Op. 9 No. 2', year: '1832', era: 'Romantic', repertoireId: 'chopin-nocturnes',
    forces: '1926 Golden-Era Concert Grand Piano',
    venue: 'vienna-salon', durationSec: t + 2.5, keyName: 'E♭ major', keyPc: 3, mode: 'major',
    programmeNote: 'Written at age twenty — intimate Parisian salon lyricism where singing rubato floats effortlessly over a gentle triple-meter bass.',
    rightsLabel: pdRightsSummary('Frédéric Chopin', '1832'),
    movements: [{
      index: 0, title: 'Andante', form: 'Romantic Nocturne (A–A′–Coda)', tempoMarking: 'Andante',
      bpm, timeSignature: [12, 8], keyName: 'E♭ major', keyPc: 3, mode: 'major',
      at: 0, end: t + 2.5, rigs, sections, paintingStyle: 'nocturne-tonalist',
    }],
    events,
  };
}

// 10. Claude Debussy — Suite bergamasque: III. Clair de lune
function buildDebussyClairDeLune(): OpusScore {
  const bpm = 52;
  const spb = 60 / bpm;
  const eighth = spb / 3; // 9/8 moonlight pulse
  const eng = new ScoreEngraver(18903);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Opening veiled thirds in D-flat major (F5-Db5 -> Db5-Bb4 -> C5-Ab4 -> Bb4-Gb4 -> Ab4-F4...)
  const openingStart = t;
  const openingPairs: Array<[string, string, number, string?]> = [
    ['F5', 'Db5', 6, 'Db3'],
    ['Db5', 'Bb4', 3],
    ['C5', 'Ab4', 3, 'F2'],
    ['Db5', 'Bb4', 3],
    ['C5', 'Ab4', 6, 'Ab2'],
    ['Bb4', 'Gb4', 3],
    ['Ab4', 'F4', 3, 'Gb2'],
    ['Bb4', 'Gb4', 3],
    ['Ab4', 'F4', 6, 'F2'],
    ['Gb4', 'Eb4', 3],
    ['F4', 'Db4', 3, 'Eb2'],
    ['Gb4', 'Eb4', 3],
    ['F4', 'Db4', 6, 'Db2'],
    ['Eb4', 'C4', 3, 'Ab2'],
    ['Db4', 'Bb3', 6, 'Bb2'],
    ['C4', 'Ab3', 3, 'Ab2'],
  ];

  for (let i = 0; i < openingPairs.length; i++) {
    const [hi, lo, d8, bs] = openingPairs[i];
    const dur = d8 * eighth * (1 + 0.05 * Math.sin(i * 0.45));
    const dyn = 0.36 + 0.14 * Math.sin((i / openingPairs.length) * Math.PI);
    eng.addChord({ atSec: t, rig: 'concertGrand', pitches: [lo, hi], vel: dyn, holdSec: dur * 1.15, role: 'melody', rollSec: 0.022 });
    if (bs) {
      eng.addNote({ atSec: t, rig: 'concertGrand', pitch: bs, vel: dyn * 0.78, holdSec: dur * 1.6, role: 'bass' });
    }
    t += dur;
  }
  sections.push({
    at: openingStart, end: t,
    label: 'Andante très expressif · Suspended D♭ Thirds',
    insight: 'Debussy avoids strong downbeats in 9/8, floating parallel thirds in soft moonlight so the meter seems to dissolve in mist.',
    dynamic: 'pp', energy: 0.28,
  });

  // Un poco mosso: Cascading Impressionist moonlight arpeggios (Concert Grand + delicate Pedal Harp bloom!)
  const arpStart = t;
  const arpChords: Array<{ bass: string; arp: string[]; top: string }> = [
    { bass: 'Db2', arp: ['Ab2', 'Db3', 'F3', 'Ab3', 'Db4', 'F4', 'Ab4', 'Db5', 'F5'], top: 'Ab5' },
    { bass: 'Gb2', arp: ['Bb2', 'Db3', 'Gb3', 'Bb3', 'Db4', 'Gb4', 'Bb4', 'Db5', 'Gb5'], top: 'Bb5' },
    { bass: 'F2',  arp: ['C3', 'F3', 'Ab3', 'C4', 'Eb4', 'Ab4', 'C5', 'Eb5', 'Ab5'], top: 'C6' },
    { bass: 'Bb2', arp: ['F3', 'Ab3', 'Bb3', 'Db4', 'F4', 'Ab4', 'Db5', 'F5', 'Ab5'], top: 'Bb5' },
    { bass: 'Eb2', arp: ['Bb2', 'Eb3', 'Gb3', 'Bb3', 'Db4', 'Gb4', 'Bb4', 'Db5', 'Gb5'], top: 'Ab5' },
    { bass: 'Ab1', arp: ['Eb2', 'Ab2', 'C3', 'Gb3', 'Ab3', 'C4', 'Eb4', 'Ab4', 'C5'], top: 'Gb5' },
    { bass: 'Db2', arp: ['Ab2', 'Db3', 'F3', 'Ab3', 'C4', 'F4', 'Ab4', 'Db5', 'F5'], top: 'F5' },
    { bass: 'Db2', arp: ['Ab2', 'Db3', 'F3', 'Ab3', 'Db4', 'F4', 'Ab4', 'C5', 'Db5'], top: 'Db5' },
  ];

  for (let ci = 0; ci < arpChords.length; ci++) {
    const ch = arpChords[ci];
    const dyn = 0.44 + 0.24 * Math.sin((ci / arpChords.length) * Math.PI);
    eng.addNote({ atSec: t, rig: 'concertGrand', pitch: ch.bass, vel: dyn * 0.90, holdSec: eighth * 9.5, role: 'bass' });
    eng.addNote({ atSec: t + eighth * 1.0, rig: 'concertGrand', pitch: ch.top, vel: dyn * 1.18, holdSec: eighth * 7.5, role: 'melody' });
    for (let k = 0; k < ch.arp.length; k++) {
      const aAt = t + k * (eighth * 0.92);
      eng.addNote({ atSec: aAt, rig: 'concertGrand', pitch: ch.arp[k], vel: dyn * 0.72, holdSec: eighth * 4.2, role: 'accompaniment', humanSpreadSec: 0.008 });
      if (k % 2 === 1) {
        eng.addNote({ atSec: aAt + 0.02, rig: 'pedalHarp', pitch: ch.arp[k], vel: dyn * 0.36, holdSec: eighth * 5.0, role: 'counter' });
      }
    }
    t += eighth * 9;
  }
  sections.push({
    at: arpStart, end: t,
    label: 'Un poco mosso · Shimmering Moonlight Arpeggios',
    insight: 'Rolling D♭ major and extended ninth arpeggios ripple upward like silver reflections on nocturnal water.',
    dynamic: 'mf', energy: 0.56,
  });

  // Final serene vanishing chord
  eng.addChord({ atSec: t, rig: 'concertGrand', pitches: ['Db2', 'Ab2', 'F3', 'Db4', 'F4', 'Ab4', 'Db5'], vel: 0.44, holdSec: 5.5, role: 'harmony', rollSec: 0.055 });
  eng.addChord({ atSec: t + 0.15, rig: 'pedalHarp', pitches: ['Db4', 'F4', 'Ab4', 'Db5'], vel: 0.32, holdSec: 5.2, role: 'counter', rollSec: 0.065 });
  t += 6.0;

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-debussy-clair-de-lune', seed: 18903, provenance: 'public-domain',
    title: 'Suite bergamasque — III. Clair de lune', subtitle: 'Andante très expressif',
    composer: 'Claude Debussy', composerFigureId: 'debussy',
    catalogue: 'L. 75', year: '1905', era: 'Impressionist', repertoireId: 'debussy-preludes',
    forces: '1926 Concert Grand Piano & Pedal Harp Veil',
    venue: 'conservatory-stage', durationSec: t + 2.5, keyName: 'D♭ major', keyPc: 1, mode: 'major',
    programmeNote: 'Inspired by Paul Verlaine’s moonlit verse — colour, harmonic overtones, and pedal resonance take precedence over Classical drive.',
    rightsLabel: pdRightsSummary('Claude Debussy', '1905'),
    movements: [{
      index: 0, title: 'III. Clair de lune', form: 'Impressionist Ternary', tempoMarking: 'Andante très expressif',
      bpm, timeSignature: [9, 8], keyName: 'D♭ major', keyPc: 1, mode: 'major',
      at: 0, end: t + 2.5, rigs, sections, paintingStyle: 'impressionist-pleinair',
    }],
    events,
  };
}

// 11. Erik Satie — Gymnopédie No. 1 (Lent et douloureux)
function buildSatieGymnopedie1(): OpusScore {
  const bpm = 68;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(18881);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Exact iconic rocking Gmaj7 - Dmaj7 opening + melody!
  const bars: Array<{ bass: string; chord: string[]; mel?: Array<[number, string, number]> }> = [
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'] },
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'] },
    // Melody enters at bar 5!
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'], mel: [[1, 'F#5', 1], [2, 'A5', 1]] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'], mel: [[0, 'G5', 1], [1, 'F#5', 1], [2, 'C#5', 1]] },
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'], mel: [[0, 'B4', 1], [1, 'C#5', 1], [2, 'D5', 1]] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'], mel: [[0, 'A4', 3]] },
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'], mel: [[0, 'F#4', 3]] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'], mel: [[0, 'F#4', 3]] },
    { bass: 'G2', chord: ['B3', 'D4', 'F#4'], mel: [[0, 'F#4', 3]] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'], mel: [[0, 'F#4', 3]] },
    { bass: 'F#2', chord: ['A3', 'C#4', 'F#4'], mel: [[1, 'F#5', 1], [2, 'A5', 1]] },
    { bass: 'B2', chord: ['D4', 'F#4', 'B4'], mel: [[0, 'G5', 1], [1, 'F#5', 1], [2, 'C#5', 1]] },
    { bass: 'E2', chord: ['G3', 'B3', 'E4'], mel: [[0, 'B4', 1], [1, 'C#5', 1], [2, 'D5', 1]] },
    { bass: 'E2', chord: ['G3', 'B3', 'D4'], mel: [[0, 'A4', 3]] },
    { bass: 'A2', chord: ['E3', 'A3', 'C#4'], mel: [[0, 'C#5', 1], [1, 'D5', 1], [2, 'E5', 1]] },
    { bass: 'D2', chord: ['A3', 'D4', 'F#4'], mel: [[0, 'F#5', 3]] },
    { bass: 'D2', chord: ['A3', 'C#4', 'F#4'], mel: [[0, 'D5', 3]] },
  ];

  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    for (let bi = 0; bi < bars.length; bi++) {
      const bar = bars[bi];
      const rub = 1 + 0.03 * Math.sin(bi * 0.35);
      const b = spb * rub;
      const dyn = pass === 1 ? 0.44 : 0.48;
      eng.addNote({ atSec: t, rig: 'concertGrand', pitch: bar.bass, vel: dyn * 0.84, holdSec: b * 2.9, role: 'bass' });
      eng.addChord({ atSec: t + b, rig: 'concertGrand', pitches: bar.chord, vel: dyn * 0.68, holdSec: b * 1.9, role: 'accompaniment', rollSec: 0.018 });
      if (bar.mel) {
        for (const [bOff, pitch, dur] of bar.mel) {
          eng.addNote({ atSec: t + bOff * b, rig: 'concertGrand', pitch, vel: dyn * 1.18, holdSec: dur * b * 1.04, role: 'melody' });
        }
      }
      t += b * 3;
    }
    sections.push({
      at: pStart, end: t,
      label: pass === 0 ? 'Lent et douloureux · Suspended Major-Seventh Pendulum' : 'Second Stanza · Quiet Stillness',
      insight: 'Satie stripped away Romantic rhetoric, letting two gently rocking major-seventh chords suspend time in an intimate Parisian room.',
      dynamic: 'pp', energy: 0.26,
    });
  }

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-satie-gymnopedie-1', seed: 18881, provenance: 'public-domain',
    title: 'Trois Gymnopédies — No. 1', subtitle: 'Lent et douloureux',
    composer: 'Erik Satie', composerFigureId: 'debussy',
    catalogue: 'Gymnopédie No. 1', year: '1888', era: 'Impressionist', repertoireId: 'satie-gymnopedies',
    forces: '1926 Concert Grand Piano',
    venue: 'vienna-salon', durationSec: t + 4.0, keyName: 'D major', keyPc: 2, mode: 'major',
    programmeNote: 'Almost nothing happens, deliberately — the ancestor of ambient listening and still one of the purest chamber piano miniatures ever written.',
    rightsLabel: pdRightsSummary('Erik Satie', '1888'),
    movements: [{
      index: 0, title: 'Gymnopédie No. 1', form: 'Strophic Waltz Miniature', tempoMarking: 'Lent et douloureux',
      bpm, timeSignature: [3, 4], keyName: 'D major', keyPc: 2, mode: 'major',
      at: 0, end: t + 4.0, rigs, sections, paintingStyle: 'nocturne-tonalist',
    }],
    events,
  };
}

// 12. Beethoven — Symphony No. 9 "Ode to Joy" Theme & Orchestral Variations (D major)
function buildBeethovenOdeToJoy(): OpusScore {
  const bpm = 108;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(12509);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Exact 16-bar Ode to Joy melody in D major
  const odeMel: Array<[string, number]> = [
    ['F#4', 1], ['F#4', 1], ['G4', 1], ['A4', 1],
    ['A4', 1], ['G4', 1], ['F#4', 1], ['E4', 1],
    ['D4', 1], ['D4', 1], ['E4', 1], ['F#4', 1],
    ['F#4', 1.5], ['E4', 0.5], ['E4', 2],
    ['F#4', 1], ['F#4', 1], ['G4', 1], ['A4', 1],
    ['A4', 1], ['G4', 1], ['F#4', 1], ['E4', 1],
    ['D4', 1], ['D4', 1], ['E4', 1], ['F#4', 1],
    ['E4', 1.5], ['D4', 0.5], ['D4', 2],
    ['E4', 1], ['E4', 1], ['F#4', 1], ['D4', 1],
    ['E4', 1], ['F#4', 0.5], ['G4', 0.5], ['F#4', 1], ['D4', 1],
    ['E4', 1], ['F#4', 0.5], ['G4', 0.5], ['F#4', 1], ['E4', 1],
    ['D4', 1], ['E4', 1], ['A3', 2],
    ['F#4', 1], ['F#4', 1], ['G4', 1], ['A4', 1],
    ['A4', 1], ['G4', 1], ['F#4', 1], ['E4', 1],
    ['D4', 1], ['D4', 1], ['E4', 1], ['F#4', 1],
    ['E4', 1.5], ['D4', 0.5], ['D4', 2],
  ];

  // Authentic Bass/Chord roadmap (16 bars, 1 chord per 2 beats)
  const bassNotes = [
    'D2', 'A2', 'D2', 'A2', 'D2', 'G2', 'A2', 'A2',
    'D2', 'A2', 'D2', 'A2', 'D2', 'G2', 'A2', 'D2',
    'A2', 'D2', 'A2', 'D2', 'A2', 'E2', 'B2', 'A2',
    'D2', 'A2', 'D2', 'A2', 'D2', 'G2', 'A2', 'D2',
  ];

  // Variation 1: Whispered Solo Cellos & Contrabasses in unison (just as Beethoven wrote!)
  const v1Start = t;
  const v1End = eng.addLine({
    startSec: t, bpm, rig: 'cello', role: 'melody',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) - 12, b] as const),
    baseVel: 0.54, legato: 0.94, rubato: 0.015,
  });
  eng.addLine({
    startSec: t, bpm, rig: 'contrabass', role: 'bass',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) - 24, b] as const),
    baseVel: 0.42, legato: 0.92, rubato: 0.015,
  });
  sections.push({
    at: v1Start, end: v1End,
    label: 'Statement I · Cellos & Double Basses (pp)',
    insight: 'Beethoven introduces the world’s most famous hymn as a whisper in the lowest strings alone — no harmony, no brass, pure human warmth.',
    dynamic: 'pp', energy: 0.34,
  });
  t = v1End + spb * 0.5;

  // Variation 2: Violas & Cellos take the melody with Bassoon counterpoint!
  const v2Start = t;
  const v2End = eng.addLine({
    startSec: t, bpm, rig: 'viola', role: 'melody',
    notes: odeMel.map(([p, b]) => [noteToMidi(p), b] as const),
    baseVel: 0.66, legato: 0.92,
  });
  // Authentic diatonic D-major inner bassoon counterpoint (zero major-third clashes on Bm/Em!)
  const bassoonCounter = [
    'A3', 'F#3', 'A3', 'F#3', 'A3', 'G3', 'F#3', 'E3',
    'F#3', 'A3', 'F#3', 'A3', 'F#3', 'B3', 'A3', 'F#3',
  ];
  for (let i = 0; i < bassNotes.length; i++) {
    const at = t + i * spb * 2;
    eng.addNote({ atSec: at, rig: 'cello', pitch: bassNotes[i], vel: 0.58, holdSec: spb * 1.9, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'bassoon', pitch: bassoonCounter[i] ?? 'A3', vel: 0.54, holdSec: spb * 1.85, role: 'counter' });
  }
  sections.push({
    at: v2Start, end: v2End,
    label: 'Variation II · Violas & Lyrical Bassoon Counterpoint (mp)',
    insight: 'The theme rises into the violas while a solo bassoon weaves an independent baroque-like countermelody.',
    dynamic: 'mp', energy: 0.54,
  });
  t = v2End + spb * 0.5;

  // Variation 3: Full Orchestral & Choral Tutti (Strings, Winds, Piccolo, Horns, Trumpets, Trombones, Tuba, Choir, Cymbals, Triangle & Gran Cassa!)
  const v3Start = t;
  const v3End = eng.addLine({
    startSec: t, bpm, rig: 'violin1', role: 'melody',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) + 12, b] as const),
    baseVel: 0.86, legato: 0.94, articulation: 'legato',
  });
  eng.addLine({
    startSec: t, bpm, rig: 'flute', role: 'counter',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) + 12, b] as const),
    baseVel: 0.66, legato: 0.90,
  });
  eng.addLine({
    startSec: t, bpm, rig: 'piccolo', role: 'counter',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) + 24, b] as const),
    baseVel: 0.50, legato: 0.88,
  });
  eng.addLine({
    startSec: t, bpm, rig: 'oboe', role: 'counter',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) + 12, b] as const),
    baseVel: 0.60, legato: 0.90,
  });
  // Authentic Beethoven 9th Choral Finale: SATB Symphonic Choir singing the Ode to Joy hymn!
  eng.addLine({
    startSec: t, bpm, rig: 'symphonicChoir', role: 'melody',
    notes: odeMel.map(([p, b]) => [noteToMidi(p) + 12, b] as const),
    baseVel: 0.82, legato: 0.96, articulation: 'legato',
  });
  for (let i = 0; i < bassNotes.length; i++) {
    const at = t + i * spb * 2;
    const bs = noteToMidi(bassNotes[i]);
    eng.addNote({ atSec: at, rig: 'contrabass', pitch: bs, vel: 0.78, holdSec: spb * 1.9, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'cello', pitch: bs + 12, vel: 0.80, holdSec: spb * 1.9, role: 'bass' });
    eng.addNote({ atSec: at, rig: 'viola', pitch: bs + 19, vel: 0.72, holdSec: spb * 1.85, role: 'harmony' });
    eng.addNote({ atSec: at, rig: 'violin2', pitch: bs + 24, vel: 0.72, holdSec: spb * 1.85, role: 'harmony' });
    eng.addNote({ atSec: at, rig: 'frenchHorn', pitch: bs + 19, vel: 0.70, holdSec: spb * 1.9, role: 'brass' });
    eng.addNote({ atSec: at, rig: 'symphonicChoir', pitch: bs + 12, vel: 0.66, holdSec: spb * 1.9, role: 'harmony', articulation: 'legato' });
    if (i % 2 === 0) {
      eng.addNote({ atSec: at, rig: 'trumpet', pitch: bs + 24, vel: 0.64, holdSec: spb * 1.6, role: 'brass' });
      eng.addNote({ atSec: at, rig: 'trombone', pitch: bs + 19, vel: 0.64, holdSec: spb * 1.7, role: 'brass' });
      eng.addNote({ atSec: at, rig: 'tuba', pitch: bs, vel: 0.68, holdSec: spb * 1.8, role: 'bass' });
      eng.addNote({ atSec: at, rig: 'timpani', pitch: bassNotes[i] === 'A2' ? 'A2' : 'D2', vel: 0.74, holdSec: spb * 1.2, role: 'percussion' });
      if (i % 4 === 0) {
        eng.addNote({ atSec: at, rig: 'granCassa', pitch: 36, vel: 0.72, holdSec: spb * 1.1, role: 'percussion' });
        eng.addNote({ atSec: at, rig: 'triangle', pitch: 74, vel: 0.56, holdSec: spb * 1.2, role: 'percussion' });
      }
      if (i === 0 || i === 14 || i === 30) {
        eng.addNote({ atSec: at, rig: 'cymbals', pitch: 60, vel: 0.76, holdSec: spb * 2.4, role: 'percussion' });
      }
    }
  }
  sections.push({
    at: v3Start, end: v3End,
    label: 'Variation III · Full Symphonic & Choral Finale Tutti (ff)',
    insight: 'Full Philharmonic strings, piccolo, horns, trumpets, trombones, tuba, SATB Concert Choir, cymbals, triangle, bass drum, and timpani ignite Orchestra Hall in joyous D-major radiance.',
    dynamic: 'ff', energy: 0.94,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = v3End + 4.0;
  return {
    id: 'pd-beethoven-9-ode', seed: 12509, provenance: 'public-domain',
    title: 'Symphony No. 9 in D minor — "Ode to Joy" Choral Finale', subtitle: 'IV. Allegro assai (Orchestra & SATB Choir)',
    composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    catalogue: 'Op. 125', year: '1824', era: 'Romantic',
    forces: 'Full Symphony Orchestra, SATB Concert Choir & Percussion',
    venue: 'orchestra-hall-detroit', durationSec, keyName: 'D major', keyPc: 2, mode: 'major',
    programmeNote: 'Beethoven builds the Ode to Joy from a single whispered bass line into a blaze of orchestral and choral brotherhood — an eternal blueprint for symphonic orchestration.',
    rightsLabel: pdRightsSummary('Ludwig van Beethoven', '1824'),
    movements: [{
      index: 0, title: 'IV. Allegro assai — Ode to Joy', form: 'Theme, Variations & Choral Finale', tempoMarking: 'Allegro assai',
      bpm, timeSignature: [4, 4], keyName: 'D major', keyPc: 2, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'romantic-landscape',
    }],
    events,
  };
}

// 13. J. S. Bach — Orchestral Suite No. 3 in D major, BWV 1068 (II. Air — "Air on the G String")
function buildBachAir(): OpusScore {
  const bpm = 58;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(10682);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Walking octave bassline (Cello & Contrabass) + floating Violin I suspension cantabile
  const walkBass = [
    'D3', 'D2', 'C#3', 'C#2', 'B2', 'B1', 'A2', 'A1',
    'G2', 'G1', 'G#2', 'G#1', 'A2', 'A1', 'G2', 'F#2',
    'E2', 'E3', 'D#2', 'D#3', 'E2', 'G2', 'A2', 'A1',
    'D2', 'D3', 'C#3', 'B2', 'A2', 'G2', 'F#2', 'D2',
  ];
  const airMel: Array<[string, number]> = [
    ['F#5', 4],
    ['F#5', 0.5], ['B5', 0.5], ['G5', 0.5], ['E5', 0.5], ['C#5', 1.0], ['D5', 0.5], ['E5', 0.5],
    ['D5', 2.0], ['C#5', 1.0], ['B4', 1.0],
    ['E5', 2.0], ['D5', 1.0], ['C#5', 1.0],
    ['B4', 1.5], ['C#5', 0.5], ['D5', 1.0], ['F#5', 1.0],
    ['G5', 1.5], ['F#5', 0.5], ['E5', 1.0], ['D5', 1.0],
    ['C#5', 1.5], ['B4', 0.5], ['A4', 2.0],
    ['F#5', 1.5], ['E5', 0.5], ['D5', 2.0],
  ];

  // Authentic diatonic D-major Bach inner string voicings over the walking bass (zero chromatic clashes!)
  const airViola = [
    'A3', 'A3', 'A3', 'A3', 'F#3', 'F#3', 'F#3', 'F#3',
    'B3', 'B3', 'B3', 'B3', 'C#4', 'C#4', 'B3', 'A3',
    'G3', 'G3', 'F#3', 'F#3', 'G3', 'B3', 'C#4', 'C#4',
    'A3', 'A3', 'A3', 'F#3', 'F#3', 'B3', 'A3', 'A3',
  ];
  const airVln2 = [
    'D4', 'D4', 'E4', 'E4', 'D4', 'D4', 'C#4', 'C#4',
    'D4', 'D4', 'E4', 'E4', 'E4', 'E4', 'D4', 'D4',
    'B3', 'B3', 'B3', 'B3', 'B3', 'D4', 'E4', 'E4',
    'D4', 'D4', 'E4', 'D4', 'C#4', 'D4', 'D4', 'D4',
  ];

  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    const dyn = pass === 0 ? 0.62 : 0.70;
    const endT = eng.addLine({ startSec: t, bpm, rig: 'violin1', role: 'melody', notes: airMel, baseVel: dyn, legato: 0.97, rubato: 0.03 });
    for (let i = 0; i < walkBass.length; i++) {
      const at = t + i * spb;
      eng.addNote({ atSec: at, rig: 'cello', pitch: walkBass[i], vel: dyn * 0.78, holdSec: spb * 0.92, role: 'bass' });
      if (i % 2 === 0) {
        eng.addNote({ atSec: at, rig: 'contrabass', pitch: noteToMidi(walkBass[i]) - 12, vel: dyn * 0.64, holdSec: spb * 1.8, role: 'bass' });
        eng.addNote({ atSec: at, rig: 'viola', pitch: airViola[i] ?? 'A3', vel: dyn * 0.56, holdSec: spb * 1.9, role: 'harmony' });
        eng.addNote({ atSec: at, rig: 'violin2', pitch: airVln2[i] ?? 'D4', vel: dyn * 0.58, holdSec: spb * 1.9, role: 'counter' });
      }
    }
    sections.push({
      at: pStart, end: endT,
      label: pass === 0 ? 'Part A · Walking Octave Bass & Cantabile Suspension' : 'Part A′ · Deepened Harmonic Bloom',
      insight: 'First violins sustain long, vocal Baroque suspensions while the cellos walk downward in serene octave leaps.',
      dynamic: pass === 0 ? 'mp' : 'mf',
      energy: pass === 0 ? 0.42 : 0.54,
    });
    t = endT + spb;
  }

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-bach-air', seed: 10682, provenance: 'public-domain',
    title: 'Orchestral Suite No. 3 in D major — II. Air', subtitle: '"Air on the G String"',
    composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    catalogue: 'BWV 1068', year: '1731', era: 'Baroque',
    forces: 'Chamber String Orchestra & Continuo',
    venue: 'baroque-chapel', durationSec: t + 4.0, keyName: 'D major', keyPc: 2, mode: 'major',
    programmeNote: 'One of the most serene instrumental arias in Western music — soaring violin cantabile floating effortlessly over Bach’s steady walking bass.',
    rightsLabel: pdRightsSummary('Johann Sebastian Bach', '1731'),
    movements: [{
      index: 0, title: 'II. Air', form: 'Baroque Binary Aria', tempoMarking: 'Lento espressivo',
      bpm, timeSignature: [4, 4], keyName: 'D major', keyPc: 2, mode: 'major',
      at: 0, end: t + 4.0, rigs, sections, paintingStyle: 'baroque-chiaroscuro',
    }],
    events,
  };
}

// 14. Mozart — Clarinet Concerto in A major, K. 622 (II. Adagio)
function buildMozartClarinetAdagio(): OpusScore {
  const bpm = 56;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(62202);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Sublime opening A major -> D major Adagio solo clarinet aria!
  const clarinetSolo: Array<[string | null, number, number?]> = [
    ['F#5', 1.5, 0.94], ['E5', 0.5, 0.86], ['D5', 1.0, 0.90],
    ['C#5', 1.5, 0.88], ['D5', 0.5, 0.86], ['B4', 1.0, 0.84],
    ['A4', 1.0, 0.82], ['D5', 0.5, 0.88], ['F#5', 0.5, 0.94], ['A5', 1.0, 1.02],
    ['G5', 1.5, 0.96], ['F#5', 0.5, 0.90], ['E5', 1.0, 0.88],
    ['F#5', 1.0, 0.94], ['G5', 0.5, 0.96], ['E5', 0.5, 0.90], ['D5', 1.0, 0.88],
    ['C#5', 1.0, 0.86], ['B4', 1.0, 0.84], ['A4', 1.0, 0.88],
    ['B4', 1.0, 0.86], ['C#5', 0.5, 0.90], ['D5', 0.5, 0.94], ['E5', 1.0, 0.96],
    ['D5', 3.0, 0.92],
  ];

  const chords = [
    ['D2', 'F#3', 'A3', 'D4'], ['A2', 'E3', 'A3', 'C#4'], ['D2', 'F#3', 'A3', 'D4'], ['A2', 'E3', 'G3', 'C#4'],
    ['D2', 'F#3', 'B3', 'D4'], ['G2', 'D3', 'G3', 'B3'],  ['A2', 'E3', 'G3', 'C#4'], ['D2', 'F#3', 'A3', 'D4'],
  ];

  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    const endT = eng.addLine({
      startSec: t, bpm, rig: 'clarinet', role: 'melody',
      notes: clarinetSolo, baseVel: pass === 0 ? 0.66 : 0.72, legato: 0.97, rubato: 0.035,
    });
    // Warm velvet chamber strings respond gently underneath
    for (let i = 0; i < chords.length; i++) {
      const [bs, n1, n2, n3] = chords[i];
      const at = t + i * spb * 3;
      eng.addNote({ atSec: at, rig: 'cello', pitch: bs, vel: 0.52, holdSec: spb * 2.85, role: 'bass' });
      eng.addNote({ atSec: at, rig: 'viola', pitch: n1, vel: 0.48, holdSec: spb * 2.8, role: 'harmony' });
      eng.addNote({ atSec: at, rig: 'violin2', pitch: n2, vel: 0.46, holdSec: spb * 2.8, role: 'harmony' });
      if (pass === 1) {
        eng.addNote({ atSec: at + spb * 1.5, rig: 'violin1', pitch: noteToMidi(n3) + 12, vel: 0.42, holdSec: spb * 1.4, role: 'counter' });
      }
    }
    sections.push({
      at: pStart, end: endT,
      label: pass === 0 ? 'Solo Clarinet Statement · D Major Adagio' : 'Orchestral Answer · Strings & Clarinet Duet',
      insight: 'Written in Mozart’s final autumn (1791), this Adagio explores the clarinet’s singing clarion and warm chalumeau registers inside a luminous string halo.',
      dynamic: pass === 0 ? 'p' : 'mp',
      energy: pass === 0 ? 0.36 : 0.48,
    });
    t = endT + spb * 1.2;
  }

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-mozart-k622-adagio', seed: 62202, provenance: 'public-domain',
    title: 'Clarinet Concerto in A major', subtitle: 'II. Adagio',
    composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    catalogue: 'K. 622', year: '1791', era: 'Classical',
    forces: 'Solo Clarinet in B♭ & Chamber Strings',
    venue: 'vienna-salon', durationSec: t + 4.0, keyName: 'D major', keyPc: 2, mode: 'major',
    programmeNote: 'Mozart’s final instrumental masterpiece, composed two months before his death — pure vocal serenity for solo clarinet and chamber strings.',
    rightsLabel: pdRightsSummary('Wolfgang Amadeus Mozart', '1791'),
    movements: [{
      index: 0, title: 'II. Adagio', form: 'Classical Concerto Slow Movement', tempoMarking: 'Adagio',
      bpm, timeSignature: [3, 4], keyName: 'D major', keyPc: 2, mode: 'major',
      at: 0, end: t + 4.0, rigs, sections, paintingStyle: 'dutch-still-life',
    }],
    events,
  };
}

// 15. Joseph Haydn — String Quartet Op. 76 No. 3 ("Emperor"), II. Poco adagio cantabile
function buildHaydnEmperor(): OpusScore {
  const bpm = 64;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(76003);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Authentic 4-voice Emperor Hymn theme in G major
  const sop: Array<[string, number]> = [
    ['G4', 1.5], ['A4', 0.5], ['B4', 1], ['A4', 1],
    ['C5', 1], ['B4', 1], ['A4', 0.5], ['F#4', 0.5], ['G4', 1],
    ['E5', 1], ['D5', 1], ['C5', 1], ['B4', 1],
    ['A4', 1], ['B4', 0.5], ['G4', 0.5], ['D5', 2],
    ['A4', 1], ['B4', 1], ['A4', 0.5], ['F#4', 0.5], ['D4', 1],
    ['C5', 1], ['B4', 1], ['A4', 0.5], ['F#4', 0.5], ['D4', 1],
    ['D5', 1], ['C5', 1], ['B4', 1.5], ['B4', 0.5],
    ['C#5', 1.5], ['C#5', 0.5], ['D5', 2],
    ['G5', 1.5], ['F#5', 0.5], ['E5', 0.5], ['D5', 0.5], ['E5', 1],
    ['C5', 1], ['B4', 0.5], ['A4', 0.5], ['G4', 2],
  ];
  const bass = ['G2', 'D2', 'G2', 'D2', 'C2', 'G2', 'D2', 'G2', 'D2', 'G2'];

  // Statement 1: Violin I leads the chorale in 4-part quartet harmony
  // Statement 2: Cello takes the intact hymn melody (just as Haydn's famous Variation II does!) while Violin I & II weave chamber counterpoint above!
  for (let varIdx = 0; varIdx < 2; varIdx++) {
    const pStart = t;
    const leadRig: OpusRigId = varIdx === 0 ? 'violin1' : 'cello';
    const octShift = varIdx === 0 ? 0 : -12;
    const endT = eng.addLine({
      startSec: t, bpm, rig: leadRig, role: 'melody',
      notes: sop.map(([p, b]) => [noteToMidi(p) + octShift, b] as const),
      baseVel: 0.68, legato: 0.96, rubato: 0.025,
    });
    for (let i = 0; i < bass.length; i++) {
      const at = t + i * spb * 4;
      const bMidi = noteToMidi(bass[i]);
      if (varIdx === 0) {
        eng.addNote({ atSec: at, rig: 'cello', pitch: bMidi, vel: 0.58, holdSec: spb * 3.85, role: 'bass' });
        eng.addNote({ atSec: at, rig: 'viola', pitch: bMidi + 16, vel: 0.52, holdSec: spb * 3.8, role: 'harmony' });
        eng.addNote({ atSec: at, rig: 'violin2', pitch: bMidi + 19, vel: 0.52, holdSec: spb * 3.8, role: 'harmony' });
      } else {
        // Haydn Variation II: Cello sings the hymn while Violin I plays a flowing descant!
        eng.addNote({ atSec: at, rig: 'viola', pitch: bMidi + 12, vel: 0.50, holdSec: spb * 3.8, role: 'bass' });
        eng.addNote({ atSec: at, rig: 'violin2', pitch: bMidi + 19, vel: 0.52, holdSec: spb * 3.8, role: 'harmony' });
        const descant = [bMidi + 28, bMidi + 31, bMidi + 29, bMidi + 28];
        for (let k = 0; k < 4; k++) {
          eng.addNote({ atSec: at + k * spb, rig: 'violin1', pitch: descant[k], vel: 0.54, holdSec: spb * 0.94, role: 'counter' });
        }
      }
    }
    sections.push({
      at: pStart, end: endT,
      label: varIdx === 0 ? 'Theme · Four-Part Quartet Chorale' : 'Variation · Cello Takes the Hymn Below Violin Counterpoint',
      insight: varIdx === 0
        ? 'Haydn sets the stately hymn in four perfectly balanced string voices, like an intimate Viennese choir.'
        : 'Listen as the exact same melody passes intact down to the cello while the violins weave a luminous descant overhead.',
      dynamic: varIdx === 0 ? 'p' : 'mf',
      energy: varIdx === 0 ? 0.38 : 0.54,
    });
    t = endT + spb * 1.2;
  }

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-haydn-emperor', seed: 76003, provenance: 'public-domain',
    title: 'String Quartet in C major ("Emperor")', subtitle: 'II. Poco adagio cantabile',
    composer: 'Joseph Haydn', composerFigureId: 'haydn',
    catalogue: 'Op. 76 No. 3', year: '1797', era: 'Classical', repertoireId: 'haydn-emperor',
    forces: 'String Quartet (Violins I & II, Viola, Cello)',
    venue: 'vienna-salon', durationSec: t + 4.0, keyName: 'G major', keyPc: 7, mode: 'major',
    programmeNote: 'The clearest lesson in chamber texture ever written: Haydn passes his hymn intact from violin to cello while surrounding it with living counterpoint.',
    rightsLabel: pdRightsSummary('Joseph Haydn', '1797'),
    movements: [{
      index: 0, title: 'II. Poco adagio cantabile', form: 'Cantus Firmus Variations', tempoMarking: 'Poco adagio cantabile',
      bpm, timeSignature: [4, 4], keyName: 'G major', keyPc: 7, mode: 'major',
      at: 0, end: t + 4.0, rigs, sections, paintingStyle: 'renaissance-fresco',
    }],
    events,
  };
}

// 16. Beethoven — Bagatelle No. 25 in A minor ("Für Elise"), WoO 59
function buildBeethovenFurElise(): OpusScore {
  const bpm = 114;
  const spb = 60 / bpm;
  const eighth = spb / 2;
  const eng = new ScoreEngraver(59025);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  const aStart = t;
  const rondoA: Array<[string | null, number, number?]> = [
    ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['B4', 0.5], ['D5', 0.5], ['C5', 0.5], ['A4', 1.0],
    [null, 0.5], ['C4', 0.5], ['E4', 0.5], ['A4', 0.5], ['B4', 1.0],
    [null, 0.5], ['E4', 0.5], ['G#4', 0.5], ['B4', 0.5], ['C5', 1.0],
    [null, 0.5], ['E4', 0.5], ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['B4', 0.5], ['D5', 0.5], ['C5', 0.5], ['A4', 1.0],
    [null, 0.5], ['C4', 0.5], ['E4', 0.5], ['A4', 0.5], ['B4', 1.0],
    [null, 0.5], ['E4', 0.5], ['C5', 0.5], ['B4', 0.5], ['A4', 1.5],
  ];

  // Bright C-major B episode
  const rondoB: Array<[string | null, number, number?]> = [
    ['B4', 0.5], ['C5', 0.5], ['D5', 0.5], ['E5', 1.5], ['G4', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 1.5],
    ['F4', 0.5], ['E5', 0.5], ['D5', 0.5], ['C5', 1.5], ['E4', 0.5], ['D5', 0.5], ['C5', 0.5], ['B4', 1.5],
    ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['D#5', 0.5], ['E5', 0.5], ['B4', 0.5], ['D5', 0.5], ['C5', 0.5], ['A4', 1.5],
  ];

  const addRondoA = (startSec: number, dyn: number) => {
    const endT = eng.addLine({ startSec, bpm, rig: 'concertGrand', role: 'melody', notes: rondoA, baseVel: dyn, legato: 0.94, rubato: 0.03 });
    // Authentic broken arpeggio bass: A-E-A, E-E-G#, A-E-A...
    const lhPattern: Array<[number, string, string, string]> = [
      [4, 'A2', 'E3', 'A3'], [7, 'E2', 'E3', 'G#3'], [10, 'A2', 'E3', 'A3'],
      [16, 'A2', 'E3', 'A3'], [19, 'E2', 'E3', 'G#3'], [22, 'A2', 'E3', 'A3'],
    ];
    for (const [bOff, n1, n2, n3] of lhPattern) {
      const at = startSec + bOff * spb;
      eng.addNote({ atSec: at, rig: 'concertGrand', pitch: n1, vel: dyn * 0.74, holdSec: spb * 1.8, role: 'bass' });
      eng.addNote({ atSec: at + eighth, rig: 'concertGrand', pitch: n2, vel: dyn * 0.64, holdSec: spb * 1.4, role: 'accompaniment' });
      eng.addNote({ atSec: at + eighth * 2, rig: 'concertGrand', pitch: n3, vel: dyn * 0.66, holdSec: spb * 1.2, role: 'accompaniment' });
    }
    return endT;
  };

  t = addRondoA(aStart, 0.58);
  sections.push({ at: aStart, end: t, label: 'Refrain A · A Minor Salon Miniature', insight: 'The gentle semitone oscillation (E–D♯–E) opens into tender broken A-minor arpeggios.', dynamic: 'p', energy: 0.38 });

  const bStart = t + eighth;
  const bEnd = eng.addLine({ startSec: bStart, bpm, rig: 'concertGrand', role: 'melody', notes: rondoB, baseVel: 0.66, legato: 0.94, rubato: 0.028 });
  const lhB: Array<[number, string, string, string]> = [
    [1.5, 'C3', 'G3', 'C4'], [4.5, 'G2', 'G3', 'B3'], [7.5, 'A2', 'E3', 'A3'], [10.5, 'E2', 'E3', 'G#3'], [15.5, 'A2', 'E3', 'A3'],
  ];
  for (const [bOff, n1, n2, n3] of lhB) {
    const at = bStart + bOff * spb;
    eng.addNote({ atSec: at, rig: 'concertGrand', pitch: n1, vel: 0.52, holdSec: spb * 2.0, role: 'bass' });
    eng.addNote({ atSec: at + eighth, rig: 'concertGrand', pitch: n2, vel: 0.46, holdSec: spb * 1.6, role: 'accompaniment' });
    eng.addNote({ atSec: at + eighth * 2, rig: 'concertGrand', pitch: n3, vel: 0.48, holdSec: spb * 1.4, role: 'accompaniment' });
  }
  sections.push({ at: bStart, end: bEnd, label: 'Episode B · Luminous C Major Interlude', insight: 'A sunlit modulation to relative C major lifts the mood before drifting effortlessly back to A minor.', dynamic: 'mf', energy: 0.52 });

  const a2Start = bEnd + eighth;
  t = addRondoA(a2Start, 0.54);
  sections.push({ at: a2Start, end: t, label: 'Return A′ · Intimate Coda', insight: 'The opening A-minor refrain returns with hushed rubato.', dynamic: 'p', energy: 0.34 });

  const { events, rigs } = eng.finalize();
  return {
    id: 'pd-beethoven-fur-elise', seed: 59025, provenance: 'public-domain',
    title: 'Bagatelle No. 25 in A minor ("Für Elise")', subtitle: 'Poco moto',
    composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    catalogue: 'WoO 59', year: '1810', era: 'Classical',
    forces: '1926 Concert Grand Piano',
    venue: 'vienna-salon', durationSec: t + 3.8, keyName: 'A minor', keyPc: 9, mode: 'minor',
    programmeNote: 'Discovered forty years after Beethoven’s death — a graceful Classical rondo miniature balancing wistful A minor with warm C major daylight.',
    rightsLabel: pdRightsSummary('Ludwig van Beethoven', '1810'),
    movements: [{
      index: 0, title: 'Poco moto', form: 'Classical Rondo Miniature', tempoMarking: 'Poco moto',
      bpm, timeSignature: [3, 8], keyName: 'A minor', keyPc: 9, mode: 'minor',
      at: 0, end: t + 3.8, rigs, sections, paintingStyle: 'dutch-still-life',
    }],
    events,
  };
}

// 17. Mozart — Piano Concerto No. 21 in C major, K. 467 — II. Andante ("Elvira Madigan")
function buildMozartPianoConcerto21(): OpusScore {
  const bpm = 58;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(46721);
  let t = 0.6;
  const sections: OpusSectionMarker[] = [];

  // Authentic F-major harmonic progression with Mozart's famous pulsing chamber triplet accompaniment
  const bars: Array<{ bass: string; tri: [string, string, string]; mel: Array<[string | null, number, number?]>; wind?: string; horn?: string }> = [
    // Opening serene F major cantabile (C5–A4–F4 rising arch)
    { bass: 'F2', tri: ['F3', 'A3', 'C4'], mel: [['C5', 1.5, 0.88], ['A4', 0.5, 0.84], ['F4', 1.0, 0.82], ['A4', 1.0, 0.86]], horn: 'F3' },
    { bass: 'C2', tri: ['E3', 'G3', 'C4'], mel: [['G4', 1.5, 0.86], ['E4', 0.5, 0.82], ['G4', 1.0, 0.86], ['Bb4', 1.0, 0.90]], wind: 'C5' },
    { bass: 'F2', tri: ['F3', 'A3', 'C4'], mel: [['A4', 1.5, 0.90], ['C5', 0.5, 0.92], ['F5', 1.5, 0.98], ['E5', 0.5, 0.90]], wind: 'A4', horn: 'C4' },
    { bass: 'G2', tri: ['G3', 'Bb3', 'D4'], mel: [['D5', 1.5, 0.92], ['C5', 0.5, 0.88], ['Bb4', 1.0, 0.86], ['A4', 1.0, 0.84]] },
    { bass: 'C2', tri: ['G3', 'Bb3', 'E4'], mel: [['G4', 2.0, 0.88], ['A4', 0.5, 0.86], ['Bb4', 0.5, 0.90], ['C5', 1.0, 0.92]], horn: 'C4' },
    { bass: 'F2', tri: ['F3', 'A3', 'C4'], mel: [['F5', 1.5, 0.96], ['E5', 0.5, 0.92], ['D5', 1.0, 0.90], ['C5', 1.0, 0.88]], wind: 'F5' },
    { bass: 'Bb2', tri: ['F3', 'Bb3', 'D4'], mel: [['D5', 1.5, 0.94], ['F5', 0.5, 0.96], ['E5', 1.0, 0.92], ['D5', 1.0, 0.88]], horn: 'F3' },
    { bass: 'C2', tri: ['E3', 'G3', 'C4'], mel: [['C5', 2.0, 0.90], ['Bb4', 1.0, 0.84], ['G4', 1.0, 0.80]] },
    // Tender C-major / D-minor lyrical development dialogue
    { bass: 'A2', tri: ['E3', 'A3', 'C4'], mel: [['E5', 1.5, 0.92], ['C5', 0.5, 0.86], ['A4', 1.0, 0.84], ['C5', 1.0, 0.88]], wind: 'E5' },
    { bass: 'D2', tri: ['F3', 'A3', 'D4'], mel: [['D5', 1.5, 0.90], ['F5', 0.5, 0.94], ['A5', 1.0, 0.98], ['G5', 1.0, 0.92]], horn: 'D4' },
    { bass: 'G2', tri: ['G3', 'B3', 'D4'], mel: [['F5', 1.5, 0.90], ['E5', 0.5, 0.86], ['D5', 1.0, 0.84], ['C5', 1.0, 0.84]], wind: 'D5' },
    { bass: 'C2', tri: ['G3', 'Bb3', 'E4'], mel: [['E5', 1.5, 0.92], ['D5', 0.5, 0.88], ['C5', 1.0, 0.84], ['Bb4', 1.0, 0.82]], horn: 'C4' },
    // Radiant F-major reprise & hushed coda
    { bass: 'F2', tri: ['F3', 'A3', 'C4'], mel: [['C5', 1.5, 0.90], ['A4', 0.5, 0.86], ['F4', 1.0, 0.84], ['C5', 1.0, 0.90]], wind: 'C5', horn: 'F3' },
    { bass: 'Bb2', tri: ['F3', 'Bb3', 'D4'], mel: [['D5', 1.5, 0.92], ['C5', 0.5, 0.88], ['Bb4', 1.0, 0.86], ['G4', 1.0, 0.84]] },
    { bass: 'C2', tri: ['E3', 'G3', 'Bb3'], mel: [['A4', 1.5, 0.88], ['Bb4', 0.5, 0.90], ['G4', 1.5, 0.84], ['A4', 0.5, 0.82]], wind: 'G4' },
    { bass: 'F2', tri: ['F3', 'A3', 'C4'], mel: [['F4', 3.5, 0.86], [null, 0.5]], horn: 'F3' },
  ];

  // Pass 0: Muted Chamber Orchestra Exposition (Strings + Flute + 4-Horn warmth);
  // Pass 1: Solo 1926 Steinway Concert Grand enters with shimmering triplets & orchestral dialogue!
  for (let pass = 0; pass < 2; pass++) {
    const pStart = t;
    const isSoloPiano = pass === 1;
    for (let bi = 0; bi < bars.length; bi++) {
      const bar = bars[bi];
      const barAt = t;
      // Gentle Mozart pulsing triplets (12 eighth-triplets per 4/4 bar)
      for (let tr = 0; tr < 12; tr++) {
        const at = barAt + (tr / 3) * spb;
        const p = bar.tri[tr % 3];
        const accent = tr % 3 === 0 ? 1.08 : 0.86;
        if (isSoloPiano) {
          eng.addNote({ atSec: at, rig: 'concertGrand', pitch: p, vel: 0.44 * accent, holdSec: spb * 0.48, role: 'accompaniment' });
          if (tr % 3 === 0) {
            eng.addNote({ atSec: at, rig: 'viola', pitch: p, vel: 0.36, holdSec: spb * 0.88, role: 'harmony' });
          }
        } else {
          eng.addNote({ atSec: at, rig: 'violin2', pitch: p, vel: 0.42 * accent, holdSec: spb * 0.34, role: 'accompaniment' });
        }
      }
      // Deep pizzicato / bowed cello + piano left-hand bass on beat 1 & 3
      eng.addNote({ atSec: barAt, rig: 'cello', pitch: bar.bass, vel: isSoloPiano ? 0.52 : 0.62, holdSec: spb * 1.9, role: 'bass' });
      eng.addNote({ atSec: barAt + spb * 2, rig: 'cello', pitch: bar.bass, vel: isSoloPiano ? 0.44 : 0.54, holdSec: spb * 1.8, role: 'bass' });
      if (isSoloPiano) {
        eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: bar.bass, vel: 0.58, holdSec: spb * 3.6, role: 'bass' });
      }
      if (bar.horn) {
        eng.addNote({ atSec: barAt, rig: 'frenchHorn', pitch: bar.horn, vel: 0.44, holdSec: spb * 3.6, role: 'brass' });
      }
      if (bar.wind) {
        eng.addNote({ atSec: barAt + spb * 0.5, rig: bi % 2 === 0 ? 'flute' : 'oboe', pitch: bar.wind, vel: 0.48, holdSec: spb * 2.8, role: 'counter' });
      }
      // Singing solo line: Violins in orchestral exposition, 1926 Steinway Concert Grand in solo pass!
      eng.addLine({
        startSec: barAt,
        bpm,
        rig: isSoloPiano ? 'concertGrand' : 'violin1',
        role: 'melody',
        notes: bar.mel,
        baseVel: isSoloPiano ? 0.78 : 0.68,
        legato: 0.96,
        rubato: 0.022,
      });
      // Delicate solo piano octave filigree on lyrical peaks
      if (isSoloPiano && (bi === 2 || bi === 5 || bi === 9 || bi === 12)) {
        eng.addNote({ atSec: barAt + spb * 2.0, rig: 'concertGrand', pitch: noteToMidi(bar.tri[2]) + 24, vel: 0.54, holdSec: spb * 1.6, role: 'melody' });
      }
      t += spb * 4;
    }
    sections.push({
      at: pStart,
      end: t,
      label: isSoloPiano ? 'Solo Piano Cantabile · Steinway & Orchestra' : 'Orchestral Exposition · Muted Strings & Triplets',
      insight: isSoloPiano
        ? 'The solo piano floats effortlessly above Mozart’s pulsing accompaniment triplets, trading luminous phrases with flute, oboe, and warm French horns.'
        : 'Muted violins introduce the famous dreamlike F-major aria over gentle rhythmic triplets before yielding the stage to the solo pianist.',
      dynamic: isSoloPiano ? 'mp' : 'p',
      energy: isSoloPiano ? 0.54 : 0.38,
    });
    t += spb * 0.5;
  }

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.8;
  return {
    id: 'pd-mozart-k467-andante', seed: 46721, provenance: 'public-domain',
    title: 'Piano Concerto No. 21 in C major', subtitle: 'II. Andante ("Elvira Madigan")',
    composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    catalogue: 'K. 467', year: '1785', era: 'Classical',
    forces: 'Solo Concert Grand Piano & Classical Orchestra (Strings, Flute, Oboe, Horns)',
    venue: 'vienna-salon', durationSec, keyName: 'F major', keyPc: 5, mode: 'major',
    programmeNote: 'Completed in March 1785 at the height of Mozart’s Viennese subscription concerts — one of the most serene slow movements ever written for piano and orchestra.',
    rightsLabel: pdRightsSummary('Wolfgang Amadeus Mozart', '1785'),
    movements: [{
      index: 0, title: 'II. Andante', form: 'Classical Piano Concerto Slow Movement', tempoMarking: 'Andante',
      bpm, timeSignature: [4, 4], keyName: 'F major', keyPc: 5, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'dutch-still-life',
    }],
    events,
  };
}

// 18. Beethoven — Piano Concerto No. 5 in E♭ major, Op. 73 ("Emperor") — II. Adagio un poco mosso
function buildBeethovenEmperorAdagio(): OpusScore {
  const bpm = 52;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(73005);
  let t = 0.6;
  const sections: OpusSectionMarker[] = [];

  // Part 1: Hushed Hymnic B-Major Chorale in Philharmonic Strings
  const choraleStart = t;
  const hymnChords: Array<{ dur: number; bass: string; cel: string; vla: string; vln2: string; vln1: string; horn?: string }> = [
    { dur: 2, bass: 'B1', cel: 'B2', vla: 'F#3', vln2: 'B3', vln1: 'D#4', horn: 'F#3' },
    { dur: 2, bass: 'F#2', cel: 'F#2', vla: 'C#3', vln2: 'A#3', vln1: 'E4', horn: 'F#3' },
    { dur: 2, bass: 'B1', cel: 'B2', vla: 'F#3', vln2: 'B3', vln1: 'D#4' },
    { dur: 2, bass: 'E2', cel: 'E2', vla: 'G#3', vln2: 'B3', vln1: 'E4', horn: 'E3' },
    { dur: 2, bass: 'D#2', cel: 'F#2', vla: 'F#3', vln2: 'B3', vln1: 'F#4' },
    { dur: 2, bass: 'C#2', cel: 'E2', vla: 'G#3', vln2: 'C#4', vln1: 'E4' },
    { dur: 2, bass: 'F#2', cel: 'F#2', vla: 'F#3', vln2: 'A#3', vln1: 'C#4', horn: 'F#3' },
    { dur: 4, bass: 'B1', cel: 'B2', vla: 'F#3', vln2: 'B3', vln1: 'B3', horn: 'B2' },
  ];
  for (const ch of hymnChords) {
    const d = ch.dur * spb;
    eng.addNote({ atSec: t, rig: 'contrabass', pitch: ch.bass, vel: 0.46, holdSec: d * 0.94, role: 'bass' });
    eng.addNote({ atSec: t, rig: 'cello', pitch: ch.cel, vel: 0.54, holdSec: d * 0.95, role: 'bass' });
    eng.addNote({ atSec: t, rig: 'viola', pitch: ch.vla, vel: 0.50, holdSec: d * 0.95, role: 'harmony' });
    eng.addNote({ atSec: t, rig: 'violin2', pitch: ch.vln2, vel: 0.52, holdSec: d * 0.95, role: 'harmony' });
    eng.addNote({ atSec: t, rig: 'violin1', pitch: ch.vln1, vel: 0.62, holdSec: d * 0.96, role: 'melody' });
    if (ch.horn) eng.addNote({ atSec: t, rig: 'frenchHorn', pitch: ch.horn, vel: 0.42, holdSec: d * 0.92, role: 'brass' });
    t += d;
  }
  sections.push({
    at: choraleStart, end: t,
    label: 'Chorale · Muted Philharmonic Strings in B Major',
    insight: 'Beethoven opens the Emperor’s slow movement with a sacred, hymn-like string chorale in the distant, radiant key of B major.',
    dynamic: 'p', energy: 0.36,
  });

  // Part 2: Iconic Descending Solo Concert Grand Piano Cantabile with Silvery Arpeggio Filigree!
  const pianoStart = t;
  const soloBars: Array<{ bass: string; lh: [string, string, string]; rh: Array<[string | null, number, number?]>; strPad?: [string, string] }> = [
    { bass: 'B1', lh: ['B2', 'F#3', 'B3'], rh: [['F#5', 1.0, 0.88], ['E5', 0.5, 0.84], ['D#5', 0.5, 0.86], ['C#5', 1.0, 0.84], ['B4', 1.0, 0.82]], strPad: ['B3', 'D#4'] },
    { bass: 'F#2', lh: ['F#2', 'C#3', 'A#3'], rh: [['C#5', 1.0, 0.86], ['D#5', 0.5, 0.88], ['E5', 0.5, 0.90], ['D#5', 1.0, 0.86], ['C#5', 1.0, 0.82]], strPad: ['A#3', 'C#4'] },
    { bass: 'G#2', lh: ['G#2', 'D#3', 'B3'], rh: [['D#5', 1.0, 0.88], ['F#5', 0.5, 0.92], ['G#5', 0.5, 0.94], ['F#5', 1.0, 0.90], ['D#5', 1.0, 0.86]], strPad: ['B3', 'D#4'] },
    { bass: 'E2', lh: ['E2', 'B2', 'G#3'], rh: [['E5', 1.5, 0.92], ['D#5', 0.5, 0.88], ['C#5', 1.0, 0.86], ['B4', 1.0, 0.84]], strPad: ['G#3', 'B3'] },
    { bass: 'C#2', lh: ['C#3', 'G#3', 'E4'], rh: [['G#5', 1.0, 0.94], ['F#5', 0.5, 0.90], ['E5', 0.5, 0.88], ['D#5', 1.0, 0.86], ['C#5', 1.0, 0.84]], strPad: ['G#3', 'E4'] },
    { bass: 'F#2', lh: ['F#2', 'C#3', 'A#3'], rh: [['F#5', 0.5, 0.90], ['E5', 0.5, 0.88], ['D#5', 0.5, 0.86], ['C#5', 0.5, 0.84], ['B4', 1.0, 0.82], ['A#4', 1.0, 0.80]], strPad: ['F#3', 'C#4'] },
    { bass: 'B1', lh: ['B2', 'F#3', 'D#4'], rh: [['B4', 1.0, 0.84], ['D#5', 1.0, 0.88], ['F#5', 1.0, 0.92], ['B5', 1.0, 0.96]], strPad: ['F#3', 'D#4'] },
    { bass: 'B1', lh: ['B2', 'F#3', 'B3'], rh: [['A#5', 0.5, 0.88], ['G#5', 0.5, 0.86], ['F#5', 1.0, 0.84], ['D#5', 1.0, 0.82], ['B4', 1.0, 0.80]], strPad: ['F#3', 'B3'] },
  ];

  for (let pass = 0; pass < 2; pass++) {
    for (let bi = 0; bi < soloBars.length; bi++) {
      const b = soloBars[bi];
      const barAt = t;
      eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: b.bass, vel: 0.62, holdSec: spb * 3.8, role: 'bass' });
      // Flowing Concert Grand arpeggiated left-hand accompaniment (8 eighth-notes per bar)
      for (let e = 0; e < 8; e++) {
        const at = barAt + e * spb * 0.5;
        const p = b.lh[e % 3];
        eng.addNote({ atSec: at, rig: 'concertGrand', pitch: p, vel: 0.46 + (e === 0 ? 0.08 : 0), holdSec: spb * 0.85, role: 'accompaniment' });
      }
      // Singing solo piano melody (elevated with radiant octave shimmer on pass 1!)
      const rhNotes = pass === 1
        ? b.rh.map(([p, d, vm]) => [p ? noteToMidi(p) : null, d, (vm ?? 0.9) * 1.04] as const)
        : b.rh;
      eng.addLine({ startSec: barAt, bpm, rig: 'concertGrand', role: 'melody', notes: rhNotes, baseVel: pass === 1 ? 0.82 : 0.76, legato: 0.96, rubato: 0.028 });
      if (b.strPad) {
        eng.addNote({ atSec: barAt, rig: 'cello', pitch: b.bass, vel: pass === 1 ? 0.48 : 0.36, holdSec: spb * 3.8, role: 'bass' });
        eng.addNote({ atSec: barAt, rig: 'viola', pitch: b.strPad[0], vel: pass === 1 ? 0.44 : 0.34, holdSec: spb * 3.8, role: 'harmony' });
        eng.addNote({ atSec: barAt, rig: 'violin2', pitch: b.strPad[1], vel: pass === 1 ? 0.46 : 0.34, holdSec: spb * 3.8, role: 'harmony' });
        if (pass === 1 && bi % 2 === 0) {
          eng.addNote({ atSec: barAt, rig: 'flute', pitch: noteToMidi(b.strPad[1]) + 12, vel: 0.46, holdSec: spb * 3.4, role: 'counter' });
          eng.addNote({ atSec: barAt, rig: 'frenchHorn', pitch: b.strPad[0], vel: 0.46, holdSec: spb * 3.6, role: 'brass' });
        }
      }
      t += spb * 4;
    }
  }
  sections.push({
    at: pianoStart, end: t,
    label: 'Solo Piano Nocturne · Descending Cantabile & Filigree',
    insight: 'The Concert Grand enters from on high with luminous descending scales, accompanied by whispering strings, flute, and noble French horns.',
    dynamic: 'mp', energy: 0.56,
  });

  // Part 3: Famous Magical Semitone Shift (B -> Bb) heralding the E♭ Major Rondo!
  const bridgeStart = t;
  eng.addNote({ atSec: t, rig: 'bassoon', pitch: 'B2', vel: 0.50, holdSec: spb * 3.0, role: 'bass' });
  eng.addNote({ atSec: t, rig: 'frenchHorn', pitch: 'B3', vel: 0.48, holdSec: spb * 3.0, role: 'brass' });
  eng.addNote({ atSec: t + spb * 3.0, rig: 'bassoon', pitch: 'Bb2', vel: 0.56, holdSec: spb * 4.0, role: 'bass' });
  eng.addNote({ atSec: t + spb * 3.0, rig: 'frenchHorn', pitch: 'Bb3', vel: 0.56, holdSec: spb * 4.0, role: 'brass' });
  eng.addChord({ atSec: t + spb * 4.0, rig: 'concertGrand', pitches: ['Eb3', 'G3', 'Bb3', 'Eb4', 'G4'], vel: 0.76, holdSec: spb * 4.0, role: 'melody', rollSec: 0.04 });
  eng.addNote({ atSec: t + spb * 4.0, rig: 'cello', pitch: 'Eb2', vel: 0.56, holdSec: spb * 4.0, role: 'bass' });
  eng.addNote({ atSec: t + spb * 4.0, rig: 'violin1', pitch: 'Eb5', vel: 0.58, holdSec: spb * 4.0, role: 'harmony' });
  t += spb * 8.5;
  sections.push({
    at: bridgeStart, end: t,
    label: 'Attacca Bridge · The Magical B → B♭ Semitone Modulation',
    insight: 'Bassoon and horns drop a single hushed semitone from B to B♭, opening the door to a radiant E♭-major Concert Grand chord.',
    dynamic: 'pp', energy: 0.34,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = t + 3.8;
  return {
    id: 'pd-beethoven-emperor', seed: 73005, provenance: 'public-domain',
    title: 'Piano Concerto No. 5 ("Emperor")', subtitle: 'II. Adagio un poco mosso',
    composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    catalogue: 'Op. 73', year: '1809', era: 'Classical',
    forces: 'Solo Concert Grand Piano & Philharmonic Orchestra (Strings, Flute, Bassoon, 4 Horns)',
    venue: 'musikverein-hall', durationSec, keyName: 'B major', keyPc: 11, mode: 'major',
    programmeNote: 'Composed in Vienna during the 1809 Napoleonic siege — Beethoven’s grandest piano concerto pairs majestic orchestral architecture with transcendent nocturnal piano poetry.',
    rightsLabel: pdRightsSummary('Ludwig van Beethoven', '1809'),
    movements: [{
      index: 0, title: 'II. Adagio un poco mosso', form: 'Heroic Piano Concerto Slow Movement', tempoMarking: 'Adagio un poco mosso',
      bpm, timeSignature: [4, 4], keyName: 'B major', keyPc: 11, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'romantic-landscape',
    }],
    events,
  };
}

// 19. Rachmaninoff — Piano Concerto No. 2 in C minor, Op. 18 — I. Moderato
function buildRachmaninoffPC2(): OpusScore {
  const bpm = 68;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(18002);
  let t = 0.6;
  const sections: OpusSectionMarker[] = [];

  // Section 1: Iconic 8-bar Solo Piano Tolling Kremlin Bells (pp -> ff swell!)
  const bellStart = t;
  const bells: Array<{ bass: string; chord: string[]; vel: number }> = [
    { bass: 'F1', chord: ['C3', 'F3', 'Ab3', 'C4'], vel: 0.40 },
    { bass: 'F1', chord: ['C3', 'Eb3', 'Ab3', 'C4'], vel: 0.48 },
    { bass: 'F1', chord: ['B2', 'D3', 'G3', 'B3'], vel: 0.56 },
    { bass: 'F1', chord: ['C3', 'Eb3', 'G3', 'C4'], vel: 0.64 },
    { bass: 'F1', chord: ['Db3', 'F3', 'Ab3', 'Db4'], vel: 0.72 },
    { bass: 'F1', chord: ['D3', 'F3', 'Ab3', 'B3'], vel: 0.80 },
    { bass: 'G1', chord: ['D3', 'G3', 'B3', 'F4'], vel: 0.88 },
    { bass: 'C2', chord: ['C3', 'G3', 'C4', 'Eb4', 'G4'], vel: 0.94 },
  ];
  for (const b of bells) {
    eng.addNote({ atSec: t, rig: 'concertGrand', pitch: b.bass, vel: b.vel * 0.92, holdSec: spb * 2.4, role: 'bass' });
    eng.addChord({ atSec: t + spb * 0.65, rig: 'concertGrand', pitches: b.chord, vel: b.vel, holdSec: spb * 1.9, role: 'melody', rollSec: 0.022 });
    t += spb * 2.5;
  }
  sections.push({
    at: bellStart, end: t,
    label: 'Introduction · The Tolling Kremlin Bell Chords (pp → ff)',
    insight: 'Solo Concert Grand tolls eight slow, dark chromatic bell chords over a deep F pedal, swelling from a hushed whisper into a full Romantic wave.',
    dynamic: 'ff', energy: 0.84,
  });

  // Section 2: Sweeping Piano Ocean Arpeggios beneath the Immortal C-Minor Philharmonic Theme!
  const themeStart = t;
  const cMinorTheme: Array<{ bass: string; arp: string[]; mel: Array<[string | null, number, number?]>; horn: string; timp?: string }> = [
    { bass: 'C2', arp: ['C3', 'G3', 'C4', 'Eb4', 'G4', 'Eb4', 'C4', 'G3'], mel: [['G4', 1.5, 0.92], ['Eb4', 0.5, 0.86], ['F4', 1.0, 0.88], ['G4', 1.0, 0.94]], horn: 'G3', timp: 'C2' },
    { bass: 'Ab1', arp: ['Ab2', 'Eb3', 'Ab3', 'C4', 'Eb4', 'C4', 'Ab3', 'Eb3'], mel: [['Ab4', 1.5, 0.94], ['G4', 0.5, 0.90], ['F4', 1.0, 0.88], ['Eb4', 1.0, 0.86]], horn: 'Eb3' },
    { bass: 'F1', arp: ['F2', 'C3', 'F3', 'Ab3', 'C4', 'Ab3', 'F3', 'C3'], mel: [['F4', 1.5, 0.90], ['G4', 0.5, 0.92], ['Ab4', 1.0, 0.94], ['Bb4', 1.0, 0.96]], horn: 'F3' },
    { bass: 'G1', arp: ['G2', 'D3', 'G3', 'B3', 'D4', 'B3', 'G3', 'D3'], mel: [['B4', 1.5, 0.96], ['C5', 0.5, 0.98], ['D5', 2.0, 1.00]], horn: 'G3', timp: 'G2' },
    { bass: 'C2', arp: ['C3', 'G3', 'C4', 'Eb4', 'G4', 'C5', 'G4', 'Eb4'], mel: [['Eb5', 1.5, 1.00], ['D5', 0.5, 0.94], ['C5', 1.0, 0.92], ['Bb4', 1.0, 0.88]], horn: 'G3', timp: 'C2' },
    { bass: 'F2', arp: ['F2', 'C3', 'F3', 'Ab3', 'C4', 'F4', 'C4', 'Ab3'], mel: [['Ab4', 1.5, 0.92], ['G4', 0.5, 0.88], ['F4', 1.0, 0.86], ['Eb4', 1.0, 0.84]], horn: 'F3' },
    { bass: 'G1', arp: ['G2', 'D3', 'G3', 'B3', 'D4', 'F4', 'D4', 'B3'], mel: [['D4', 1.5, 0.88], ['Eb4', 0.5, 0.90], ['F4', 1.0, 0.92], ['D4', 1.0, 0.88]], horn: 'D4', timp: 'G2' },
    { bass: 'C2', arp: ['C3', 'G3', 'C4', 'Eb4', 'G4', 'Eb4', 'C4', 'G3'], mel: [['C4', 3.5, 0.90], [null, 0.5]], horn: 'G3', timp: 'C2' },
  ];

  for (let bi = 0; bi < cMinorTheme.length; bi++) {
    const b = cMinorTheme[bi];
    const barAt = t;
    // Rolling 1926 Steinway Concert Grand arpeggios
    eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: b.bass, vel: 0.76, holdSec: spb * 3.8, role: 'bass' });
    for (let k = 0; k < 8; k++) {
      eng.addNote({ atSec: barAt + k * spb * 0.5, rig: 'concertGrand', pitch: b.arp[k], vel: 0.58 + (k === 4 ? 0.10 : 0), holdSec: spb * 0.72, role: 'accompaniment' });
    }
    // Full Philharmonic Strings + Clarinet + 4-Horn Section singing the C-minor ocean theme!
    eng.addLine({ startSec: barAt, bpm, rig: 'violin1', role: 'melody', notes: b.mel, baseVel: 0.84, legato: 0.96, rubato: 0.02 });
    eng.addLine({ startSec: barAt, bpm, rig: 'clarinet', role: 'counter', notes: b.mel, baseVel: 0.64, legato: 0.96 });
    eng.addNote({ atSec: barAt, rig: 'cello', pitch: b.bass, vel: 0.78, holdSec: spb * 3.8, role: 'bass' });
    eng.addNote({ atSec: barAt, rig: 'contrabass', pitch: b.bass, vel: 0.68, holdSec: spb * 3.6, role: 'bass' });
    eng.addNote({ atSec: barAt, rig: 'viola', pitch: b.arp[1], vel: 0.64, holdSec: spb * 3.7, role: 'harmony' });
    eng.addNote({ atSec: barAt, rig: 'frenchHorn', pitch: b.horn, vel: 0.68, holdSec: spb * 3.6, role: 'brass' });
    if (b.timp) {
      eng.addNote({ atSec: barAt, rig: 'timpani', pitch: b.timp, vel: 0.72, holdSec: spb * 1.6, role: 'percussion' });
    }
    t += spb * 4;
  }
  sections.push({
    at: themeStart, end: t,
    label: 'First Subject · Sweeping Piano Waves & Philharmonic Strings',
    insight: 'While the solo piano unleashes torrential C-minor arpeggios, the Philharmonic strings, clarinets, and four horns sing Rachmaninoff’s passionate Russian melody.',
    dynamic: 'f', energy: 0.88,
  });

  // Section 3: Radiant E♭ Major Second Subject (Solo Concert Grand Cantabile -> Orchestral Bloom)
  const secondStart = t;
  const ebLyric: Array<{ bass: string; arp: string[]; mel: Array<[string | null, number, number?]>; horn: string }> = [
    { bass: 'Eb2', arp: ['Eb3', 'Bb3', 'Eb4', 'G4', 'Bb4', 'G4'], mel: [['G5', 1.5, 0.88], ['F5', 0.5, 0.84], ['Eb5', 1.0, 0.84], ['D5', 1.0, 0.82]], horn: 'Bb3' },
    { bass: 'C2', arp: ['C3', 'G3', 'C4', 'Eb4', 'G4', 'Eb4'], mel: [['Eb5', 1.5, 0.90], ['D5', 0.5, 0.86], ['C5', 1.0, 0.84], ['Bb4', 1.0, 0.82]], horn: 'G3' },
    { bass: 'Ab1', arp: ['Ab2', 'Eb3', 'Ab3', 'C4', 'Eb4', 'C4'], mel: [['C5', 1.0, 0.86], ['Eb5', 1.0, 0.92], ['Ab5', 1.5, 0.98], ['G5', 0.5, 0.92]], horn: 'Eb3' },
    { bass: 'Bb1', arp: ['Bb2', 'F3', 'Bb3', 'D4', 'F4', 'D4'], mel: [['F5', 2.0, 0.90], ['D5', 1.0, 0.86], ['Bb4', 1.0, 0.84]], horn: 'F3' },
    { bass: 'Eb2', arp: ['Eb3', 'Bb3', 'Eb4', 'G4', 'Bb4', 'G4'], mel: [['Bb5', 1.5, 0.96], ['Ab5', 0.5, 0.92], ['G5', 1.0, 0.90], ['F5', 1.0, 0.88]], horn: 'Bb3' },
    { bass: 'Ab1', arp: ['Ab2', 'Eb3', 'Ab3', 'C4', 'Eb4', 'C4'], mel: [['Eb5', 1.5, 0.90], ['D5', 0.5, 0.86], ['C5', 1.0, 0.84], ['Bb4', 1.0, 0.82]], horn: 'Eb3' },
    { bass: 'Bb1', arp: ['Bb2', 'F3', 'Ab3', 'D4', 'F4', 'D4'], mel: [['C5', 1.0, 0.86], ['D5', 1.0, 0.90], ['F5', 1.5, 0.92], ['D5', 0.5, 0.86]], horn: 'F3' },
    { bass: 'Eb2', arp: ['Eb3', 'Bb3', 'Eb4', 'G4', 'Bb4', 'Eb5'], mel: [['Eb5', 3.5, 0.90], [null, 0.5]], horn: 'Bb3' },
  ];
  for (const b of ebLyric) {
    const barAt = t;
    eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: b.bass, vel: 0.64, holdSec: spb * 3.8, role: 'bass' });
    for (let k = 0; k < 6; k++) {
      eng.addNote({ atSec: barAt + (k / 6) * spb * 4, rig: 'concertGrand', pitch: b.arp[k], vel: 0.48, holdSec: spb * 0.95, role: 'accompaniment' });
    }
    eng.addLine({ startSec: barAt, bpm, rig: 'concertGrand', role: 'melody', notes: b.mel, baseVel: 0.84, legato: 0.97, rubato: 0.03 });
    eng.addNote({ atSec: barAt, rig: 'cello', pitch: b.bass, vel: 0.54, holdSec: spb * 3.8, role: 'bass' });
    eng.addNote({ atSec: barAt, rig: 'viola', pitch: b.arp[1], vel: 0.48, holdSec: spb * 3.8, role: 'harmony' });
    eng.addNote({ atSec: barAt, rig: 'violin2', pitch: b.arp[3], vel: 0.48, holdSec: spb * 3.8, role: 'harmony' });
    eng.addNote({ atSec: barAt, rig: 'frenchHorn', pitch: b.horn, vel: 0.52, holdSec: spb * 3.6, role: 'brass' });
    t += spb * 4;
  }
  sections.push({
    at: secondStart, end: t,
    label: 'Second Subject · Soaring E♭ Major Cantabile',
    insight: 'The storm clears into E♭ major as the Concert Grand sings one of Romanticism’s most unforgettable melodies cushioned by warm strings and horns.',
    dynamic: 'mf', energy: 0.68,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = t + 4.0;
  return {
    id: 'pd-rachmaninoff-pc2', seed: 18002, provenance: 'public-domain',
    title: 'Piano Concerto No. 2 in C minor', subtitle: 'I. Moderato',
    composer: 'Sergei Rachmaninoff', composerFigureId: 'chopin',
    catalogue: 'Op. 18', year: '1901', era: 'Romantic',
    forces: 'Solo Concert Grand Piano & Full Philharmonic Orchestra (Strings, Clarinet, 4 Horns, Timpani)',
    venue: 'musikverein-hall', durationSec, keyName: 'C minor', keyPc: 0, mode: 'minor',
    programmeNote: 'Premiered in Moscow in 1901 — Rachmaninoff’s triumphant return to composition opens with unforgettable tolling bell chords in the solo piano before unleashing sweeping symphonic passion.',
    rightsLabel: pdRightsSummary('Sergei Rachmaninoff', '1901'),
    movements: [{
      index: 0, title: 'I. Moderato', form: 'Romantic Piano Concerto', tempoMarking: 'Moderato',
      bpm, timeSignature: [4, 4], keyName: 'C minor', keyPc: 0, mode: 'minor',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'romantic-landscape',
    }],
    events,
  };
}

// 20. Chopin — Prélude in D♭ major, Op. 28 No. 15 ("Raindrop")
function buildChopinRaindrop(): OpusScore {
  const bpm = 64;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(28015);
  let t = 0.6;
  const sections: OpusSectionMarker[] = [];

  // Part A: Serene D♭ Major Raindrop Cantabile (hypnotic repeated Ab3 pulse!)
  const aStart = t;
  const partABars: Array<{ bass: string; pulse: string; rh: Array<[string | null, number, number?]> }> = [
    { bass: 'Db2', pulse: 'Ab3', rh: [['F4', 2.0, 0.80], ['Db4', 1.5, 0.76], ['Eb4', 0.5, 0.78]] },
    { bass: 'Db2', pulse: 'Ab3', rh: [['F4', 1.5, 0.82], ['Gb4', 0.5, 0.84], ['F4', 1.0, 0.80], ['Eb4', 1.0, 0.78]] },
    { bass: 'Ab1', pulse: 'Ab3', rh: [['C4', 1.5, 0.76], ['Db4', 0.5, 0.78], ['Eb4', 1.0, 0.82], ['Gb4', 1.0, 0.86]] },
    { bass: 'Db2', pulse: 'Ab3', rh: [['F4', 3.0, 0.84], ['Eb4', 1.0, 0.78]] },
    { bass: 'Bb1', pulse: 'Ab3', rh: [['F4', 2.0, 0.84], ['Db5', 1.0, 0.90], ['C5', 1.0, 0.86]] },
    { bass: 'Gb1', pulse: 'Ab3', rh: [['Bb4', 1.5, 0.88], ['Ab4', 0.5, 0.84], ['Gb4', 1.0, 0.82], ['F4', 1.0, 0.80]] },
    { bass: 'Ab1', pulse: 'Ab3', rh: [['Eb4', 1.5, 0.82], ['F4', 0.5, 0.84], ['Gb4', 1.0, 0.86], ['C4', 1.0, 0.78]] },
    { bass: 'Db2', pulse: 'Ab3', rh: [['Db4', 3.5, 0.82], [null, 0.5]] },
  ];
  const emitRaindropPass = (bars: typeof partABars, velScale: number, octaveUp = false) => {
    for (const b of bars) {
      const barAt = t;
      eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: b.bass, vel: 0.56 * velScale, holdSec: spb * 3.8, role: 'bass' });
      // Hypnotic repeated Ab3 / G#3 raindrop eighth-note ostinato
      for (let e = 0; e < 8; e++) {
        eng.addNote({
          atSec: barAt + e * spb * 0.5,
          rig: 'concertGrand',
          pitch: b.pulse,
          vel: (e % 2 === 0 ? 0.40 : 0.34) * velScale,
          holdSec: spb * 0.58,
          role: 'accompaniment',
        });
      }
      const mel = octaveUp
        ? b.rh.map(([p, d, vm]) => [p ? noteToMidi(p) + 12 : null, d, vm] as const)
        : b.rh;
      eng.addLine({ startSec: barAt, bpm, rig: 'concertGrand', role: 'melody', notes: mel, baseVel: 0.74 * velScale, legato: 0.97, rubato: 0.032 });
      t += spb * 4;
    }
  };

  emitRaindropPass(partABars, 0.96, false);
  sections.push({
    at: aStart, end: t,
    label: 'Part A · D♭ Major Raindrop Cantabile',
    insight: 'A single repeated A♭ pulses like steady Majorcan rain while the Concert Grand right hand sings a serene bel canto nocturne.',
    dynamic: 'p', energy: 0.38,
  });

  // Part B: Stormy C♯ Minor Middle Section (G#3 pedal swells into dramatic chords!)
  const bStart = t;
  const stormBars: Array<{ bass: string; pulse: string; chord: string[]; vel: number }> = [
    { bass: 'C#2', pulse: 'G#3', chord: ['C#3', 'E3', 'G#3'], vel: 0.58 },
    { bass: 'G#1', pulse: 'G#3', chord: ['B2', 'D#3', 'G#3'], vel: 0.64 },
    { bass: 'A1',  pulse: 'G#3', chord: ['C#3', 'E3', 'A3'], vel: 0.70 },
    { bass: 'G#1', pulse: 'G#3', chord: ['B#2', 'D#3', 'G#3'], vel: 0.76 },
    { bass: 'C#2', pulse: 'G#3', chord: ['E3', 'G#3', 'C#4', 'E4'], vel: 0.84 },
    { bass: 'F#1', pulse: 'G#3', chord: ['C#3', 'F#3', 'A3', 'C#4'], vel: 0.88 },
    { bass: 'G#1', pulse: 'G#3', chord: ['D#3', 'G#3', 'B#3', 'D#4'], vel: 0.82 },
    { bass: 'C#2', pulse: 'G#3', chord: ['C#3', 'E3', 'G#3'], vel: 0.62 },
  ];
  for (const sb of stormBars) {
    const barAt = t;
    eng.addNote({ atSec: barAt, rig: 'concertGrand', pitch: sb.bass, vel: sb.vel, holdSec: spb * 3.8, role: 'bass' });
    for (let e = 0; e < 8; e++) {
      eng.addNote({ atSec: barAt + e * spb * 0.5, rig: 'concertGrand', pitch: sb.pulse, vel: sb.vel * (e % 2 === 0 ? 0.68 : 0.58), holdSec: spb * 0.62, role: 'accompaniment' });
    }
    eng.addChord({ atSec: barAt, rig: 'concertGrand', pitches: sb.chord, vel: sb.vel, holdSec: spb * 2.0, role: 'melody', rollSec: 0.018 });
    eng.addChord({ atSec: barAt + spb * 2.0, rig: 'concertGrand', pitches: sb.chord, vel: sb.vel * 0.92, holdSec: spb * 1.9, role: 'melody', rollSec: 0.018 });
    t += spb * 4;
  }
  sections.push({
    at: bStart, end: t,
    label: 'Part B · C♯ Minor Storm Swell',
    insight: 'Enharmonically pivoting from A♭ to G♯, the gentle raindrop darkens into brooding C♯-minor chords before subsiding.',
    dynamic: 'f', energy: 0.74,
  });

  // Part A': Luminous D♭ Major Return
  const a2Start = t;
  emitRaindropPass(partABars, 0.90, false);
  sections.push({
    at: a2Start, end: t,
    label: 'Part A′ · Radiant D♭ Major Resolution',
    insight: 'Sunlight breaks back through in D♭ major as the Concert Grand returns to its quiet nocturnal raindrop pulse.',
    dynamic: 'pp', energy: 0.34,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = t + 4.2;
  return {
    id: 'pd-chopin-prelude-15', seed: 28015, provenance: 'public-domain',
    title: 'Prélude in D♭ major ("Raindrop")', subtitle: 'Sostenuto',
    composer: 'Frédéric Chopin', composerFigureId: 'chopin',
    catalogue: 'Op. 28 No. 15', year: '1839', era: 'Romantic',
    forces: '1926 Golden-Era Concert Grand Piano',
    venue: 'vienna-salon', durationSec, keyName: 'D♭ major', keyPc: 1, mode: 'major',
    programmeNote: 'Composed during a winter storm at the Valldemossa monastery in Mallorca — the longest and most iconic of Chopin’s 24 Preludes.',
    rightsLabel: pdRightsSummary('Frédéric Chopin', '1839'),
    movements: [{
      index: 0, title: 'Sostenuto', form: 'Ternary Romantic Piano Prelude', tempoMarking: 'Sostenuto',
      bpm, timeSignature: [4, 4], keyName: 'D♭ major', keyPc: 1, mode: 'major',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'nocturne-tonalist',
    }],
    events,
  };
}

// 21. Sergei Rachmaninoff — Prelude in C♯ minor, Op. 3 No. 2 ("The Bells of Moscow")
//     Full 88-key 9-ft Concert Grand showcase descending all the way to A0 (27.5 Hz) & C♯1 (34.6 Hz)!
function buildRachmaninoffPreludeCSharpMinor(): OpusScore {
  const bpm = 54;
  const spb = 60 / bpm;
  const eng = new ScoreEngraver(3002);
  let t = 0.5;
  const sections: OpusSectionMarker[] = [];

  // Section I — Lento: Iconic tolling Moscow Kremlin Bass Bells (`A0 -> G#1 -> C#1`) + hushed `ppp` sighs!
  const sec1Start = t;
  eng.addChord({ atSec: t, rig: 'concertGrand', pitches: ['A0', 'A1', 'A2', 'C#3'], vel: 0.92, holdSec: spb * 2.2, role: 'bass' });
  t += spb * 2.0;
  eng.addChord({ atSec: t, rig: 'concertGrand', pitches: ['G#1', 'G#2', 'B2'], vel: 0.88, holdSec: spb * 1.9, role: 'bass' });
  t += spb * 2.0;
  eng.addChord({ atSec: t, rig: 'concertGrand', pitches: ['C#1', 'C#2', 'G#2', 'C#3'], vel: 0.94, holdSec: spb * 3.8, role: 'bass' });
  t += spb * 4.0;

  const lentoBars: Array<{ bass: string[]; rh: [string[], string[]]; vel: number }> = [
    { bass: ['C#1', 'C#2'], rh: [['E3', 'G#3', 'C#4', 'E4'], ['D#3', 'G#3', 'C#4', 'D#4']], vel: 0.44 },
    { bass: ['C#1', 'C#2'], rh: [['D#3', 'F#3', 'B#3', 'D#4'], ['C#3', 'E3', 'G#3', 'C#4']], vel: 0.42 },
    { bass: ['A0', 'A1'],   rh: [['C#3', 'E3', 'A3', 'C#4'], ['B2', 'D#3', 'G#3', 'B3']], vel: 0.48 },
    { bass: ['G#1', 'G#2'], rh: [['B#2', 'D#3', 'F#3', 'G#3'], ['C#3', 'E3', 'G#3', 'C#4']], vel: 0.46 },
    { bass: ['F#1', 'F#2'], rh: [['A2', 'C#3', 'F#3', 'A3'], ['G#2', 'B#2', 'F#3', 'G#3']], vel: 0.52 },
    { bass: ['G#1', 'G#2'], rh: [['G#2', 'C#3', 'E3', 'G#3'], ['G#2', 'B#2', 'D#3', 'G#3']], vel: 0.50 },
    { bass: ['A0', 'A1'],   rh: [['A2', 'C#3', 'E3', 'A3'], ['G#2', 'B2', 'E3', 'G#3']], vel: 0.56 },
    { bass: ['C#1', 'C#2'], rh: [['C#3', 'E3', 'G#3', 'C#4'], ['C#3', 'E3', 'G#3', 'C#4']], vel: 0.48 },
  ];
  for (const bar of lentoBars) {
    eng.addChord({ atSec: t, rig: 'concertGrand', pitches: bar.bass, vel: bar.vel + 0.14, holdSec: spb * 3.6, role: 'bass' });
    eng.addChord({ atSec: t + spb * 1.0, rig: 'concertGrand', pitches: bar.rh[0], vel: bar.vel, holdSec: spb * 1.4, role: 'harmony', rollSec: 0.025 });
    eng.addChord({ atSec: t + spb * 2.5, rig: 'concertGrand', pitches: bar.rh[1], vel: bar.vel * 0.90, holdSec: spb * 1.5, role: 'harmony', rollSec: 0.025 });
    t += spb * 4.0;
  }
  sections.push({
    at: sec1Start, end: t,
    label: 'Lento · The Bells of Moscow (A0–C♯1 Sub-Bass & Hushed Chords)',
    insight: 'Listen for the lowest copper-wound Steinway strings (A0 at 27.5 Hz & C♯1 at 34.6 Hz) answering hushed choral sighs and warm damper-pedal lifts.',
    dynamic: 'p', energy: 0.48,
  });

  // Section II — Agitato: Surging Romantic Triplets climbing into the upper treble (`E5–F#6`)!
  const sec2Start = t;
  const tripStep = (60 / 98) / 3;
  const agitatoChords: Array<{ bass: string; top: string[]; inner: string[] }> = [
    { bass: 'C#2', top: ['G#5', 'A5', 'G#5', 'F#5'], inner: ['C#4', 'E4', 'G#4'] },
    { bass: 'D#2', top: ['F#5', 'G#5', 'F#5', 'E5'], inner: ['B#3', 'D#4', 'F#4'] },
    { bass: 'E2',  top: ['G#5', 'A5', 'B5', 'A5'],   inner: ['E4', 'G#4', 'B4'] },
    { bass: 'F#2', top: ['A5', 'B5', 'C#6', 'B5'],   inner: ['F#4', 'A4', 'C#5'] },
    { bass: 'G#2', top: ['C#6', 'D#6', 'E6', 'D#6'], inner: ['G#4', 'C#5', 'E5'] },
    { bass: 'A1',  top: ['E6', 'F#6', 'E6', 'D#6'],  inner: ['A4', 'C#5', 'E5'] },
    { bass: 'G#1', top: ['D#6', 'E6', 'D#6', 'C#6'], inner: ['G#4', 'B#4', 'D#5'] },
    { bass: 'G#1', top: ['C#6', 'B#5', 'G#5', 'F#5'], inner: ['G#4', 'C#5', 'D#5'] },
  ];
  for (let c = 0; c < agitatoChords.length; c++) {
    const ch = agitatoChords[c];
    const cres = 0.56 + (c / agitatoChords.length) * 0.30;
    eng.addNote({ atSec: t, rig: 'concertGrand', pitch: ch.bass, vel: cres + 0.08, holdSec: tripStep * 11.5, role: 'bass' });
    for (let k = 0; k < 4; k++) {
      const bt = t + k * tripStep * 3;
      eng.addNote({ atSec: bt, rig: 'concertGrand', pitch: ch.top[k], vel: cres, holdSec: tripStep * 2.6, role: 'melody' });
      eng.addNote({ atSec: bt + tripStep, rig: 'concertGrand', pitch: ch.inner[k % ch.inner.length], vel: cres * 0.72, holdSec: tripStep * 1.4, role: 'accompaniment' });
      eng.addNote({ atSec: bt + tripStep * 2, rig: 'concertGrand', pitch: ch.inner[(k + 1) % ch.inner.length], vel: cres * 0.70, holdSec: tripStep * 1.4, role: 'accompaniment' });
    }
    t += tripStep * 12;
  }
  sections.push({
    at: sec2Start, end: t,
    label: 'Agitato · Cascading Triplets to Upper Treble (E5–F♯6)',
    insight: 'The triplets climb rapidly into the high treble register where real hammered steel wire inharmonicity and woody felt-shank acoustics shine.',
    dynamic: 'f', energy: 0.78,
  });

  // Section III — Tempo primo (Four-Stave `ffff` Bell Climax across ALL 88 Keys -> `ppp` Bass Fade!)
  const sec3Start = t;
  const climaxBells: Array<{ low: string[]; high: string[]; dur: number; vel: number }> = [
    { low: ['A0', 'A1', 'A2'],           high: ['E4', 'A4', 'C#5', 'E5', 'A5'],    dur: 2.0, vel: 0.94 },
    { low: ['G#1', 'G#2'],               high: ['D#4', 'G#4', 'B#4', 'D#5', 'G#5'], dur: 2.0, vel: 0.92 },
    { low: ['C#1', 'C#2', 'G#2'],        high: ['C#4', 'E4', 'G#4', 'C#5', 'E5'],  dur: 3.2, vel: 0.96 },
    { low: ['F#1', 'F#2', 'C#3'],        high: ['F#4', 'A4', 'C#5', 'F#5'],        dur: 2.2, vel: 0.90 },
    { low: ['B0', 'B1', 'F#2'],          high: ['D#4', 'F#4', 'B4', 'D#5'],        dur: 2.2, vel: 0.86 },
    { low: ['A0', 'A1', 'E2'],           high: ['C#4', 'E4', 'A4', 'C#5'],         dur: 2.4, vel: 0.80 },
    { low: ['G#1', 'G#2', 'D#3'],        high: ['B#3', 'D#4', 'G#4', 'B#4'],       dur: 2.6, vel: 0.70 },
    { low: ['C#1', 'C#2', 'G#2', 'C#3'], high: ['E3', 'G#3', 'C#4', 'E4'],         dur: 4.5, vel: 0.56 },
    { low: ['C#1', 'C#2'],               high: ['C#3', 'E3', 'G#3', 'C#4'],        dur: 5.5, vel: 0.34 },
  ];
  for (const b of climaxBells) {
    eng.addChord({ atSec: t, rig: 'concertGrand', pitches: b.low, vel: b.vel, holdSec: spb * b.dur * 1.15, role: 'bass' });
    eng.addChord({ atSec: t + 0.02, rig: 'concertGrand', pitches: b.high, vel: b.vel * 0.92, holdSec: spb * b.dur, role: 'melody', rollSec: 0.018 });
    t += spb * b.dur;
  }
  sections.push({
    at: sec3Start, end: t,
    label: 'Tempo primo · Four-Stave Bell Climax & Sub-Bass C♯1 Resolution',
    insight: 'Massive four-stave chords span A0 to A5 simultaneously before subsiding into a single hushed C♯1 sub-bass bell fading into Iron Port Orchestra Hall.',
    dynamic: 'ff', energy: 0.92,
  });

  const { events, rigs } = eng.finalize();
  const durationSec = t + 5.2;
  return {
    id: 'pd-rachmaninoff-op3-2', seed: 30021, provenance: 'public-domain',
    title: 'Prelude in C♯ minor ("The Bells of Moscow")', subtitle: 'Lento — Agitato — Tempo primo',
    composer: 'Sergei Rachmaninoff', composerFigureId: 'tchaikovsky',
    catalogue: 'Op. 3 No. 2', year: '1892', era: 'Romantic',
    forces: '1926 9-ft Concert Grand Piano (Full 88-Key A0–F♯6 Bass & Treble Showcase)',
    venue: 'orchestra-hall-detroit', durationSec, keyName: 'C♯ minor', keyPc: 1, mode: 'minor',
    programmeNote: 'Written when Rachmaninoff was nineteen, its thunderous lowest-register A0 and C♯1 octaves evoke Moscow’s great cathedral bells over intimate choral harmonies and soaring Agitato triplets.',
    rightsLabel: pdRightsSummary('Sergei Rachmaninoff', '1892'),
    movements: [{
      index: 0, title: 'Lento — Agitato — Tempo primo', form: 'Ternary Dramatic Prelude (A–B–A′)',
      tempoMarking: 'Lento', bpm, timeSignature: [4, 4], keyName: 'C♯ minor', keyPc: 1, mode: 'minor',
      at: 0, end: durationSec, rigs, sections, paintingStyle: 'nocturne-tonalist',
    }],
    events,
  };
}

// ── Curated Masterwork Registry ──────────────────────────────────────────────

export const MASTERWORK_CATALOG: readonly MasterworkMeta[] = [
  {
    id: 'pd-mozart-k525', composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    title: 'Eine kleine Nachtmusik (Serenade No. 13)', movementLabel: 'I. Allegro', catalogue: 'K. 525',
    year: '1787', era: 'Classical', forces: 'Chamber Strings', venue: 'vienna-salon',
    paintingStyle: 'renaissance-fresco', keyName: 'G major', keyPc: 7, mode: 'major', bpm: 126, timeSignature: [4, 4],
    programmeNote: 'Sparkling Viennese chamber serenade in G major.', build: buildMozartK525,
  },
  {
    id: 'pd-beethoven-5', composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    title: 'Symphony No. 5 in C minor', movementLabel: 'I. Allegro con brio', catalogue: 'Op. 67',
    year: '1808', era: 'Classical', forces: 'Symphony Orchestra', venue: 'musikverein-hall',
    paintingStyle: 'romantic-landscape', repertoireId: 'beethoven-5', keyName: 'C minor', keyPc: 0, mode: 'minor', bpm: 108, timeSignature: [2, 4],
    programmeNote: 'Four notes generating an entire symphonic universe.', build: buildBeethoven5,
  },
  {
    id: 'pd-bach-bwv1007', composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    title: 'Cello Suite No. 1 in G major', movementLabel: 'I. Prélude', catalogue: 'BWV 1007',
    year: '1720', era: 'Baroque', forces: 'Solo Cello', venue: 'baroque-chapel',
    paintingStyle: 'baroque-chiaroscuro', repertoireId: 'bach-cello-suites', keyName: 'G major', keyPc: 7, mode: 'major', bpm: 76, timeSignature: [4, 4],
    programmeNote: 'One unaccompanied cello evoking four-part Baroque harmony.', build: buildBachCelloSuite1,
  },
  {
    id: 'pd-mozart-k550', composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    title: 'Symphony No. 40 in G minor', movementLabel: 'I. Molto allegro', catalogue: 'K. 550',
    year: '1788', era: 'Classical', forces: 'Classical Orchestra', venue: 'musikverein-hall',
    paintingStyle: 'baroque-chiaroscuro', repertoireId: 'mozart-40', keyName: 'G minor', keyPc: 7, mode: 'minor', bpm: 134, timeSignature: [4, 4],
    programmeNote: 'Urgent G-minor drama and the pinnacle of Classical sonata clarity.', build: buildMozartK550,
  },
  {
    id: 'pd-beethoven-moonlight', composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    title: 'Piano Sonata No. 14 ("Moonlight")', movementLabel: 'I. Adagio sostenuto', catalogue: 'Op. 27 No. 2',
    year: '1801', era: 'Classical', forces: 'Concert Grand Piano', venue: 'conservatory-stage',
    paintingStyle: 'nocturne-tonalist', repertoireId: 'beethoven-moonlight', keyName: 'C♯ minor', keyPc: 1, mode: 'minor', bpm: 54, timeSignature: [4, 4],
    programmeNote: 'Hypnotic nocturnal triplets in C♯ minor.', build: buildBeethovenMoonlight,
  },
  {
    id: 'pd-vivaldi-spring', composer: 'Antonio Vivaldi', composerFigureId: 'vivaldi',
    title: 'The Four Seasons — "Spring" (La Primavera)', movementLabel: 'I. Allegro', catalogue: 'Op. 8 No. 1, RV 269',
    year: '1720', era: 'Baroque', forces: 'Solo Violin, Strings & Harpsichord', venue: 'baroque-chapel',
    paintingStyle: 'impressionist-pleinair', repertoireId: 'vivaldi-four-seasons', keyName: 'E major', keyPc: 4, mode: 'major', bpm: 112, timeSignature: [4, 4],
    programmeNote: 'Joyous Venetian Baroque ritornello and birdsong violin solos.', build: buildVivaldiSpring,
  },
  {
    id: 'pd-pachelbel-canon', composer: 'Johann Pachelbel', composerFigureId: 'bach',
    title: 'Canon in D major', movementLabel: 'Strict 3-Voice Canon', catalogue: 'P. 37',
    year: '1680', era: 'Baroque', forces: 'Three Violins, Cello & Continuo', venue: 'baroque-chapel',
    paintingStyle: 'renaissance-fresco', repertoireId: 'pachelbel-canon', keyName: 'D major', keyPc: 2, mode: 'major', bpm: 64, timeSignature: [4, 4],
    programmeNote: 'Strict two-bar imitation over an immortal Baroque ground bass.', build: buildPachelbelCanon,
  },
  {
    id: 'pd-chopin-op9-2', composer: 'Frédéric Chopin', composerFigureId: 'chopin',
    title: 'Nocturne in E♭ major', movementLabel: 'Andante', catalogue: 'Op. 9 No. 2',
    year: '1832', era: 'Romantic', forces: 'Concert Grand Piano', venue: 'vienna-salon',
    paintingStyle: 'nocturne-tonalist', repertoireId: 'chopin-nocturnes', keyName: 'E♭ major', keyPc: 3, mode: 'major', bpm: 60, timeSignature: [12, 8],
    programmeNote: 'Bel canto piano lyricism steeped in Parisian salon rubato.', build: buildChopinNocturne,
  },
  {
    id: 'pd-bach-bwv846', composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    title: 'The Well-Tempered Clavier I — Prelude No. 1', movementLabel: 'C Major Prelude', catalogue: 'BWV 846',
    year: '1722', era: 'Baroque', forces: 'Concert Grand & Pedal Harp', venue: 'baroque-chapel',
    paintingStyle: 'dutch-still-life', repertoireId: 'bach-wtc1', keyName: 'C major', keyPc: 0, mode: 'major', bpm: 74, timeSignature: [4, 4],
    programmeNote: 'All 35 bars of Bach’s translucent C-major harmonic study.', build: buildBachWtc1,
  },
  {
    id: 'pd-debussy-clair-de-lune', composer: 'Claude Debussy', composerFigureId: 'debussy',
    title: 'Suite bergamasque — Clair de lune', movementLabel: 'III. Andante très expressif', catalogue: 'L. 75',
    year: '1905', era: 'Impressionist', forces: 'Concert Grand & Pedal Harp', venue: 'conservatory-stage',
    paintingStyle: 'impressionist-pleinair', repertoireId: 'debussy-preludes', keyName: 'D♭ major', keyPc: 1, mode: 'major', bpm: 52, timeSignature: [9, 8],
    programmeNote: 'Floating Impressionist harmonies bathed in silver moonlight.', build: buildDebussyClairDeLune,
  },
  {
    id: 'pd-beethoven-9-ode', composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    title: 'Symphony No. 9 — "Ode to Joy" Choral Finale', movementLabel: 'IV. Allegro assai', catalogue: 'Op. 125',
    year: '1824', era: 'Romantic', forces: 'Full Symphony Orchestra & SATB Choir', venue: 'orchestra-hall-detroit',
    paintingStyle: 'romantic-landscape', keyName: 'D major', keyPc: 2, mode: 'major', bpm: 108, timeSignature: [4, 4],
    programmeNote: 'From whispered cellos to radiant full-orchestral and SATB choral triumph.', build: buildBeethovenOdeToJoy,
  },
  {
    id: 'pd-mozart-k622-adagio', composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    title: 'Clarinet Concerto in A major', movementLabel: 'II. Adagio', catalogue: 'K. 622',
    year: '1791', era: 'Classical', forces: 'Solo Clarinet & Chamber Strings', venue: 'vienna-salon',
    paintingStyle: 'dutch-still-life', keyName: 'D major', keyPc: 2, mode: 'major', bpm: 56, timeSignature: [3, 4],
    programmeNote: 'Mozart’s sublime final instrumental aria for solo clarinet.', build: buildMozartClarinetAdagio,
  },
  {
    id: 'pd-bach-air', composer: 'Johann Sebastian Bach', composerFigureId: 'bach',
    title: 'Orchestral Suite No. 3 — II. Air', movementLabel: '"Air on the G String"', catalogue: 'BWV 1068',
    year: '1731', era: 'Baroque', forces: 'Chamber String Orchestra', venue: 'baroque-chapel',
    paintingStyle: 'baroque-chiaroscuro', keyName: 'D major', keyPc: 2, mode: 'major', bpm: 58, timeSignature: [4, 4],
    programmeNote: 'Floating Baroque violin cantabile over a stately octave bass.', build: buildBachAir,
  },
  {
    id: 'pd-haydn-emperor', composer: 'Joseph Haydn', composerFigureId: 'haydn',
    title: 'String Quartet Op. 76 No. 3 ("Emperor")', movementLabel: 'II. Poco adagio cantabile', catalogue: 'Op. 76 No. 3',
    year: '1797', era: 'Classical', forces: 'String Quartet', venue: 'vienna-salon',
    paintingStyle: 'renaissance-fresco', repertoireId: 'haydn-emperor', keyName: 'G major', keyPc: 7, mode: 'major', bpm: 64, timeSignature: [4, 4],
    programmeNote: 'A hymn passed intact across all four chamber string voices.', build: buildHaydnEmperor,
  },
  {
    id: 'pd-satie-gymnopedie-1', composer: 'Erik Satie', composerFigureId: 'debussy',
    title: 'Trois Gymnopédies — No. 1', movementLabel: 'Lent et douloureux', catalogue: 'No. 1',
    year: '1888', era: 'Impressionist', forces: 'Concert Grand Piano', venue: 'vienna-salon',
    paintingStyle: 'nocturne-tonalist', repertoireId: 'satie-gymnopedies', keyName: 'D major', keyPc: 2, mode: 'major', bpm: 68, timeSignature: [3, 4],
    programmeNote: 'Unadorned major-seventh serenity from 1888 Paris.', build: buildSatieGymnopedie1,
  },
  {
    id: 'pd-beethoven-fur-elise', composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    title: 'Bagatelle No. 25 ("Für Elise")', movementLabel: 'Poco moto', catalogue: 'WoO 59',
    year: '1810', era: 'Classical', forces: 'Concert Grand Piano', venue: 'vienna-salon',
    paintingStyle: 'dutch-still-life', keyName: 'A minor', keyPc: 9, mode: 'minor', bpm: 114, timeSignature: [3, 8],
    programmeNote: 'Intimate Classical salon rondo in A minor and C major.', build: buildBeethovenFurElise,
  },
  {
    id: 'pd-mozart-k467-andante', composer: 'Wolfgang Amadeus Mozart', composerFigureId: 'mozart',
    title: 'Piano Concerto No. 21 in C major', movementLabel: 'II. Andante ("Elvira Madigan")', catalogue: 'K. 467',
    year: '1785', era: 'Classical', forces: 'Concert Grand Piano & Chamber Orchestra', venue: 'vienna-salon',
    paintingStyle: 'renaissance-fresco', keyName: 'F major', keyPc: 5, mode: 'major', bpm: 58, timeSignature: [4, 4],
    programmeNote: 'Luminous F-major piano cantabile floating over pizzicato bass, murmuring string triplets, woodwinds, and warm 4-horn pedals.', build: buildMozartPianoConcerto21,
  },
  {
    id: 'pd-beethoven-emperor', composer: 'Ludwig van Beethoven', composerFigureId: 'beethoven',
    title: 'Piano Concerto No. 5 in E♭ major ("Emperor")', movementLabel: 'II. Adagio un poco mosso', catalogue: 'Op. 73',
    year: '1809', era: 'Classical', forces: 'Concert Grand Piano & Symphony Orchestra', venue: 'musikverein-hall',
    paintingStyle: 'romantic-landscape', keyName: 'B major', keyPc: 11, mode: 'major', bpm: 52, timeSignature: [4, 4],
    programmeNote: 'Hymn-like B-major muted strings yielding to cascading Concert Grand arabesques and the magical B→B♭ attacca bridge.', build: buildBeethovenEmperorAdagio,
  },
  {
    id: 'pd-rachmaninoff-pc2', composer: 'Sergei Rachmaninoff', composerFigureId: 'tchaikovsky',
    title: 'Piano Concerto No. 2 in C minor', movementLabel: 'I. Moderato', catalogue: 'Op. 18',
    year: '1901', era: 'Romantic', forces: 'Concert Grand Piano & Full Symphony Orchestra', venue: 'musikverein-hall',
    paintingStyle: 'romantic-landscape', keyName: 'C minor', keyPc: 0, mode: 'minor', bpm: 78, timeSignature: [2, 2],
    programmeNote: 'Eight tolling Kremlin bell chords launch sweeping C-minor ocean arpeggios under surging Philharmonic strings and a radiant E♭-major second theme.', build: buildRachmaninoffPC2,
  },
  {
    id: 'pd-chopin-prelude-15', composer: 'Frédéric Chopin', composerFigureId: 'chopin',
    title: 'Prélude in D♭ major ("Raindrop")', movementLabel: 'Sostenuto', catalogue: 'Op. 28 No. 15',
    year: '1839', era: 'Romantic', forces: '1926 Golden-Era Concert Grand Piano', venue: 'vienna-salon',
    paintingStyle: 'nocturne-tonalist', repertoireId: 'chopin-nocturnes', keyName: 'D♭ major', keyPc: 1, mode: 'major', bpm: 64, timeSignature: [4, 4],
    programmeNote: 'Chopin’s iconic Valldemossa nocturnal meditation pivoting from silver D♭-major raindrops into a stormy C♯-minor swell and radiant return.', build: buildChopinRaindrop,
  },
  {
    id: 'pd-rachmaninoff-op3-2', composer: 'Sergei Rachmaninoff', composerFigureId: 'tchaikovsky',
    title: 'Prelude in C♯ minor ("The Bells of Moscow")', movementLabel: 'Lento — Agitato — Tempo primo', catalogue: 'Op. 3 No. 2',
    year: '1892', era: 'Romantic', forces: '9-ft Concert Grand Piano (Full A0 Bass & Treble)', venue: 'orchestra-hall-detroit',
    paintingStyle: 'nocturne-tonalist', keyName: 'C♯ minor', keyPc: 1, mode: 'minor', bpm: 54, timeSignature: [4, 4],
    programmeNote: 'Thunderous A0 & C♯1 lowest-register concert grand bell octaves, hushed damper-pedaled sighs, and soaring Agitato treble triplets.', build: buildRachmaninoffPreludeCSharpMinor,
  },
];

export function buildMasterworkById(id: string): OpusScore {
  const found = MASTERWORK_CATALOG.find((m) => m.id === id) ?? MASTERWORK_CATALOG[0];
  return found.build();
}
