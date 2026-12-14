// Opus 8.4 — Core Types for the Classical, Chamber & Generative Symphonic Channel.

export type OpusEra =
  | 'Renaissance'
  | 'Baroque'
  | 'Classical'
  | 'Romantic'
  | 'Impressionist';

export type OpusProvenance =
  | 'public-domain'
  | 'shared-generative'
  | 'device-symphony'
  | 'user-symphony';

export type AcousticVenueId =
  | 'orchestra-hall-detroit'
  | 'vienna-salon'
  | 'baroque-chapel'
  | 'musikverein-hall'
  | 'conservatory-stage'
  // channel 8.9 (services/jazz): invented rooms, like every Opus venue
  | 'crescent-dance-hall'
  | 'starlight-ballroom'
  | 'marquee-theatre'
  | 'blue-cellar';

export type PaintingStyleId =
  | 'baroque-chiaroscuro'
  | 'romantic-landscape'
  | 'impressionist-pleinair'
  | 'renaissance-fresco'
  | 'dutch-still-life'
  | 'nocturne-tonalist';

export type OpusRigId =
  | 'violin1'
  | 'violin2'
  | 'viola'
  | 'cello'
  | 'contrabass'
  | 'stringQuartet'
  | 'stringOrchestra'
  | 'pizzicato'
  | 'spiccato'
  | 'piccolo'
  | 'flute'
  | 'oboe'
  | 'englishHorn'
  | 'clarinet'
  | 'bassClarinet'
  | 'bassoon'
  | 'contrabassoon'
  | 'frenchHorn'
  | 'piccoloTrumpet'
  | 'trumpet'
  | 'trombone'
  | 'bassTrombone'
  | 'tuba'
  | 'concertGrand'
  | 'fortepiano'
  | 'harpsichord'
  | 'pipeOrgan'
  | 'celesta'
  | 'pedalHarp'
  | 'lute'
  | 'timpani'
  | 'granCassa'
  | 'concertSnare'
  | 'glockenspiel'
  | 'cymbals'
  | 'tamTam'
  | 'triangle'
  | 'symphonicChoir'
  | JazzRigId;

/**
 * The jazz band's chairs (channel 8.9, services/jazz). They live in the same rig table so the Opus
 * renderer and stream engine play them, but they are not part of the orchestra (`ALL_OPUS_RIG_IDS`).
 */
export type JazzRigId =
  | 'jzCornet'
  | 'jzTrumpet'
  | 'jzHarmon'
  | 'jzTrumpets'
  | 'jzClarinet'
  | 'jzAlto'
  | 'jzTenor'
  | 'jzVelvet'
  | 'jzBari'
  | 'jzSaxes'
  | 'jzTrombone'
  | 'jzTrombones'
  | 'jzTuba'
  | 'jzBanjo'
  | 'jzGuitar'
  | 'jzBass'
  | 'jzPiano'
  | 'jzUpright'
  | 'jzKick'
  | 'jzSnare'
  | 'jzBlock'
  | 'jzRide'
  | 'jzHat'
  | 'jzCrash'
  | 'jzTom'
  | 'jzVibes'
  | 'jzSoprano'
  | 'jzElecGuitar'
  | 'jzOrgan'
  | 'jzRhodes'
  | 'jzFeltPiano'
  | 'jzElecBass';

export type OpusArticulation =
  | 'legato'
  | 'detache'
  | 'spiccato'
  | 'staccato'
  | 'pizzicato'
  | 'tremolo'
  | 'sul-tasto'
  | 'sul-ponticello'
  | 'marcato'
  | 'sforzando'
  | 'con-sordino';

export type OpusEventRole =
  | 'melody'
  | 'counter'
  | 'harmony'
  | 'bass'
  | 'accompaniment'
  | 'brass'
  | 'percussion';

export interface OpusNoteEvent {
  /** Absolute start time in seconds from t = 0 of the score. */
  at: number;
  rig: OpusRigId;
  /** MIDI pitch (clamped to the acoustic compass of the instrument). */
  note: number;
  /** Musical dynamic velocity (0.08..0.96). */
  velocity: number;
  /** Note sounding duration in seconds. */
  holdSec: number;
  /** Optional orchestral articulation hint. */
  articulation?: OpusArticulation;
  /** Musical voice role. */
  role: OpusEventRole;
  /** Movement index (0-based) this event belongs to. */
  movementIndex: number;
}

export interface OpusSectionMarker {
  /** Start time in seconds. */
  at: number;
  /** End time in seconds. */
  end: number;
  /** Structural label (e.g., "Exposition · First Subject", "Development", "Trio", "Coda"). */
  label: string;
  /** Short musicological insight shown in the Concert Hall programme. */
  insight: string;
  /** Target dynamic marking for HUD & visual breathing. */
  dynamic: 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';
  /** Relative emotional/dynamic energy 0..1. */
  energy: number;
}

export interface OpusMovement {
  index: number;
  /** Roman numeral + tempo marking (e.g., "I. Allegro con brio"). */
  title: string;
  /** Form name (e.g., "Sonata-Allegro", "Adagio Ternary", "Minuet & Trio", "Rondo Finale"). */
  form: string;
  tempoMarking: string;
  bpm: number;
  timeSignature: [number, number];
  keyName: string;
  keyPc: number;
  mode: 'major' | 'minor' | 'dorian' | 'lydian';
  at: number;
  end: number;
  rigs: OpusRigId[];
  sections: OpusSectionMarker[];
  /** Curatorial painting style matched to this movement. */
  paintingStyle: PaintingStyleId;
}

export interface OpusCryptogramMotto {
  /** Listener name / dedication or device badge that generated the motto. */
  sourceLabel: string;
  /** Letters mapped onto classical pitch classes (e.g., ["K","E","N","N","E"] -> ["E","E","A","A","E"]). */
  letters: string[];
  /** Note names of the germinal motto (e.g., ["D4", "F4", "E4", "A4"]). */
  noteNames: string[];
  /** MIDI pitches of the motto cell. */
  midiNotes: number[];
}

export interface OpusScore {
  id: string;
  seed: number;
  provenance: OpusProvenance;
  title: string;
  subtitle?: string;
  composer: string;
  catalogue?: string;
  year?: string;
  era: OpusEra;
  forces: string;
  venue: AcousticVenueId;
  durationSec: number;
  keyName: string;
  keyPc: number;
  mode: 'major' | 'minor' | 'dorian' | 'lydian';
  /** Optional link back to `data/repertoire.ts` work id for Conservatory notes & PD rights. */
  repertoireId?: string;
  /** Optional link to `data/musicFigures.ts` composer id. */
  composerFigureId?: string;
  /** Short curatorial programme note for this work. */
  programmeNote: string;
  /** Rights / provenance line displayed transparently on the concert programme. */
  rightsLabel: string;
  /** Optional musical cryptogram motto for Device & User Symphonies. */
  motto?: OpusCryptogramMotto;
  /** Dedicated listener label (for user-unique symphonies) or room badge (for device symphonies). */
  dedication?: string;
  movements: OpusMovement[];
  events: OpusNoteEvent[];
  /**
   * Groove music (the 8.9 jazz band): steady time. The renderer skips the conductor's rubato and
   * timing jitter, because the score already carries the band's swing and pocket.
   */
  groove?: boolean;
  /** How the wind and brass chairs move a held note (vibrato, scoops, falls, breath); see
   *  `services/opus/hornExpression.ts`. Unset = the engine's own fixed vibrato. */
  hornFeel?: import('./hornExpression').HornFeel;
  /** Virtual Musician Ensemble + Musical Director (MD) live feedback-loop performance plan
   *  (room air temperature, MD coaching cues, per-player pocket & slur nuance); see
   *  `services/jazz/virtualBandDirector.ts`. */
  performance?: import('../jazz/virtualBandDirector').VirtualBandPerformance;
}

export interface OpusVenueSpec {
  id: AcousticVenueId;
  name: string;
  subtitle: string;
  /** Physical hall dimensions in meters (length, width, height) for image-source reflections. */
  lengthM: number;
  widthM: number;
  heightM: number;
  /** Nominal reverberation time RT60 in seconds. */
  rt60: number;
  /** Early reflection wet level relative to direct sound. */
  earlyGain: number;
  /** Late diffuse hall tail level. */
  lateGain: number;
  /** High-frequency air & wall absorption (0.15 = stone bright, 0.55 = warm wood salon). */
  wallDamping: number;
  /** Warmth low-shelf gain in dB (+0..+2.5 dB for wooden halls). */
  woodWarmthDb: number;
  /** Subtle ambient room-floor noise level (linear, ~0.00012 = -78 dBFS). */
  roomAirLevel: number;
  /** Descriptive acoustic note for the Concert Hall HUD. */
  acousticNote: string;
}

export interface OpusTelemetry {
  sampleRate: number;
  bufferAheadSec: number;
  lastRtf: number;
  chunksRendered: number;
  activeRigs: OpusRigId[];
  underrunCount: number;
  qualityTier: 'concert-48k' | 'chamber-44k' | 'salon-32k';
  venue: AcousticVenueId;
  /** Live smoothed orchestral dynamic energy (0..1) derived directly from the score. */
  dynamicEnergy: number;
}
