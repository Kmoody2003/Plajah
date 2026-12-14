// Channel 8.9 — the eight stops of the night, 1920 → 1959 (docs/jazz/jazz-channel-spec.md §2).
//
// A style is everything the band needs to know to play a tune in that stop: tempo, swing, forms,
// who is on the stand and what each player does, the room, and the look on screen.

import type { AcousticVenueId, JazzRigId, OpusRigId } from '../opus/types';
import type { FormKind } from './harmony';

export type JazzStyleId =
  | 'nola' | 'classic-blues' | 'kc' | 'big-band' | 'broadway' | 'bebop' | 'cool'
  | 'hard-bop' | 'modal' | 'bossa' | 'spiritual' | 'fusion' | 'modern-jazz'
  | 'after-hours';

export type DrumFeel =
  | 'twenties' | 'brushes' | 'shuffle' | 'swing' | 'bebop' | 'show' | 'straight'
  | 'hard-bop' | 'elvin' | 'bossa' | 'funk-fusion' | 'dilla-modern';
export type BassFeel =
  | 'two-beat' | 'walk' | 'ballad' | 'straight'
  | 'modal-pedal' | 'tumbao-bossa' | 'funk-fusion' | 'dilla-sub';
export type CompFeel =
  | 'stride' | 'blues-triplets' | 'basie' | 'charleston' | 'bebop' | 'ballad' | 'straight'
  | 'organ-soul' | 'quartal-tyner' | 'bossa-comp' | 'fusion-rhodes' | 'modern-neo';

export interface JazzStyle {
  id: JazzStyleId;
  /** The stop's name on screen. */
  stop: string;
  /** Where we are on the trip. */
  place: string;
  years: [number, number];
  bpm: [number, number];
  /** Where the offbeat eighth lands in the beat: 0.5 = straight, 0.667 = triplet swing. */
  swing: [number, number];
  forms: FormKind[];
  /** Number of passes through the form after the head, by length of form (choruses of soloing). */
  soloChoruses: [number, number];
  /** Main voice for the melody (heads). In big band / Broadway, a section plays it. */
  lead: OpusRigId;
  /** Voices that solo, in a seeded order. */
  soloists: JazzRigId[];
  /** New Orleans counterpoint voices (clarinet above, trombone below the lead). */
  counter?: { high?: JazzRigId; low?: JazzRigId };
  /** Big-band sections; when present the head is harmonised and there is a shout chorus. */
  sections?: { saxes: true; trumpets: true; trombones: true; bari?: true };
  /** Broadway pit: strings play the tune, winds double, horns pad. */
  pit?: { strings: OpusRigId; second?: OpusRigId; winds: OpusRigId; horns: OpusRigId };
  bass: { rig: JazzRigId; feel: BassFeel };
  comp: { rig: JazzRigId; feel: CompFeel };
  /** Four-to-the-bar chord strummer (banjo in the 1920s, guitar in the swing era). */
  rhythmGuitar?: JazzRigId;
  drums: DrumFeel;
  /** Era of harmony: false = triads, sixths, dominants; true = sevenths, ninths, alterations. */
  modernHarmony: boolean;
  blues: boolean;
  venue: AcousticVenueId;
  /** On-screen palette: background, accent, ink, and a film-grain amount. */
  look: { bg: string; glow: string; accent: string; ink: string; grain: number; motif: 'sunburst' | 'deco' | 'marquee' | 'smoke' | 'neon' | 'lantern' };
  /** Typical keys (pitch classes): flat keys for horns. */
  keys: number[];
  blurb: string;
}

const Bb = 10, Eb = 3, F = 5, Ab = 8, C = 0, G = 7, Db = 1;

export const JAZZ_STYLES: Record<JazzStyleId, JazzStyle> = {
  nola: {
    id: 'nola', stop: 'New Orleans', place: 'A dance hall on the river', years: [1920, 1925],
    bpm: [168, 208], swing: [0.58, 0.62], forms: ['strain', 'strain', 'blues12'], soloChoruses: [2, 3],
    lead: 'jzCornet', soloists: ['jzClarinet', 'jzCornet', 'jzSoprano', 'jzTrombone'],
    counter: { high: 'jzClarinet', low: 'jzTrombone' },
    bass: { rig: 'jzTuba', feel: 'two-beat' }, comp: { rig: 'jzUpright', feel: 'stride' }, rhythmGuitar: 'jzBanjo',
    drums: 'twenties', modernHarmony: false, blues: false, venue: 'crescent-dance-hall',
    look: { bg: '#1b120a', glow: '#e9b45a', accent: '#c8742c', ink: '#f6e6c4', grain: 0.22, motif: 'sunburst' },
    keys: [Bb, Eb, F, C, Ab],
    blurb: 'Cornet lead, clarinet weaving above, trombone sliding underneath: everyone improvising at once.',
  },
  'classic-blues': {
    id: 'classic-blues', stop: 'Classic Blues', place: 'A tent show on the circuit', years: [1923, 1931],
    bpm: [72, 100], swing: [0.64, 0.68], forms: ['blues12'], soloChoruses: [2, 3],
    lead: 'jzCornet', soloists: ['jzCornet', 'jzClarinet', 'jzUpright'],
    counter: { high: 'jzClarinet' },
    bass: { rig: 'jzBass', feel: 'two-beat' }, comp: { rig: 'jzUpright', feel: 'blues-triplets' },
    drums: 'brushes', modernHarmony: false, blues: true, venue: 'crescent-dance-hall',
    look: { bg: '#120d10', glow: '#b75a3c', accent: '#7a2f2a', ink: '#f0dccb', grain: 0.24, motif: 'lantern' },
    keys: [Bb, Eb, F, C, G],
    blurb: 'Slow twelve-bar blues, barrelhouse piano rolling triplets, the cornet answering every line.',
  },
  kc: {
    id: 'kc', stop: 'Kansas City', place: 'An all-night jam on the river bluffs', years: [1932, 1938],
    bpm: [150, 196], swing: [0.64, 0.67], forms: ['blues12', 'jazzBlues', 'aaba'], soloChoruses: [3, 5],
    lead: 'jzTenor', soloists: ['jzTenor', 'jzTrumpet', 'jzPiano', 'jzTrombone'],
    bass: { rig: 'jzBass', feel: 'walk' }, comp: { rig: 'jzPiano', feel: 'basie' }, rhythmGuitar: 'jzGuitar',
    drums: 'swing', modernHarmony: false, blues: true, venue: 'blue-cellar',
    look: { bg: '#0f1012', glow: '#d9a441', accent: '#8f5b22', ink: '#f2e3c2', grain: 0.18, motif: 'lantern' },
    keys: [Bb, F, Eb, C, Ab],
    blurb: 'Riffs stacked on riffs, the rhythm section walking four to the bar, solos that go till dawn.',
  },
  'big-band': {
    id: 'big-band', stop: 'Big Band Ballroom', place: 'The ballroom on the boulevard', years: [1935, 1945],
    bpm: [150, 210], swing: [0.62, 0.66], forms: ['aaba', 'aaba', 'jazzBlues'], soloChoruses: [1, 2],
    lead: 'jzSaxes', soloists: ['jzTenor', 'jzTrumpet', 'jzClarinet', 'jzElecGuitar', 'jzTrombone', 'jzAlto'],
    sections: { saxes: true, trumpets: true, trombones: true, bari: true },
    bass: { rig: 'jzBass', feel: 'walk' }, comp: { rig: 'jzPiano', feel: 'basie' }, rhythmGuitar: 'jzGuitar',
    drums: 'swing', modernHarmony: true, blues: false, venue: 'starlight-ballroom',
    look: { bg: '#0a0d14', glow: '#e8c66a', accent: '#b8862e', ink: '#f5ead0', grain: 0.12, motif: 'deco' },
    keys: [Bb, Eb, F, Ab, Db],
    blurb: 'Sixteen pieces: a saxophone soli, the brass shouting the last chorus, and the floor full of dancers.',
  },
  broadway: {
    id: 'broadway', stop: 'Broadway', place: 'Eight o’clock curtain on the Great Street', years: [1927, 1957],
    bpm: [108, 160], swing: [0.56, 0.62], forms: ['abac', 'aaba'], soloChoruses: [0, 1],
    lead: 'violin1', soloists: ['jzClarinet', 'jzTrumpet', 'jzAlto'],
    pit: { strings: 'violin1', second: 'violin2', winds: 'flute', horns: 'frenchHorn' },
    bass: { rig: 'jzBass', feel: 'two-beat' }, comp: { rig: 'jzPiano', feel: 'charleston' },
    drums: 'show', modernHarmony: true, blues: false, venue: 'marquee-theatre',
    look: { bg: '#140a12', glow: '#ffcf6e', accent: '#d2344e', ink: '#fff2dc', grain: 0.08, motif: 'marquee' },
    keys: [C, F, Bb, Eb, G],
    blurb: 'A verse, then the chorus everyone came to hear, and the last eight bars lifted a key higher.',
  },
  bebop: {
    id: 'bebop', stop: 'Bebop', place: 'A basement club after the big bands go home', years: [1945, 1950],
    bpm: [200, 260], swing: [0.58, 0.62], forms: ['rhythm', 'jazzBlues', 'aaba'], soloChoruses: [2, 3],
    lead: 'jzAlto', soloists: ['jzAlto', 'jzTrumpet', 'jzElecGuitar', 'jzPiano'],
    counter: { high: 'jzTrumpet' },
    bass: { rig: 'jzBass', feel: 'walk' }, comp: { rig: 'jzPiano', feel: 'bebop' },
    drums: 'bebop', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#07090f', glow: '#4d86ff', accent: '#2a4fb0', ink: '#dfe8ff', grain: 0.14, motif: 'smoke' },
    keys: [Bb, F, Eb, Ab, C],
    blurb: 'Unison heads at a blistering tempo, long lines of eighth notes, and the drummer dropping bombs.',
  },
  cool: {
    id: 'cool', stop: 'Cool & Ballads', place: 'A supper club by the ocean', years: [1949, 1958],
    bpm: [64, 132], swing: [0.6, 0.64], forms: ['aaba', 'ballad', 'minorBlues'], soloChoruses: [1, 2],
    lead: 'jzHarmon', soloists: ['jzHarmon', 'jzTenor', 'jzVibes', 'jzPiano', 'jzBari'],
    counter: { low: 'jzBari' },
    bass: { rig: 'jzBass', feel: 'walk' }, comp: { rig: 'jzPiano', feel: 'ballad' },
    drums: 'brushes', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#0b1218', glow: '#7fd0d8', accent: '#2f7f8f', ink: '#e4f4f4', grain: 0.1, motif: 'neon' },
    keys: [F, Bb, Eb, C, Db],
    blurb: 'Harmon-mute trumpet, baritone sax underneath, brushes, and all the space in the world.',
  },
  'hard-bop': {
    id: 'hard-bop', stop: 'Hard Bop & Organ Trio', place: 'A brick-walled room on the avenue', years: [1958, 1965],
    bpm: [118, 204], swing: [0.62, 0.66], forms: ['jazzBlues', 'minorBlues', 'aaba', 'modal'], soloChoruses: [2, 3],
    lead: 'jzTenor', soloists: ['jzTenor', 'jzTrumpet', 'jzOrgan', 'jzElecGuitar'],
    counter: { high: 'jzTrumpet' },
    bass: { rig: 'jzBass', feel: 'walk' }, comp: { rig: 'jzOrgan', feel: 'organ-soul' },
    drums: 'hard-bop', modernHarmony: true, blues: true, venue: 'blue-cellar',
    look: { bg: '#130b08', glow: '#f0943a', accent: '#9e3e1c', ink: '#faead4', grain: 0.14, motif: 'lantern' },
    keys: [F, Bb, Eb, C, G],
    blurb: 'Hammond B3 growl, tenor and trumpet in gospel-blues harmony, and Art-Blakey press-roll heat.',
  },
  modal: {
    id: 'modal', stop: 'Modal & Post-Bop', place: 'A late-night studio in midtown', years: [1959, 1968],
    bpm: [112, 188], swing: [0.6, 0.65], forms: ['modal', 'modal', 'coltrane'], soloChoruses: [2, 3],
    lead: 'jzTenor', soloists: ['jzTenor', 'jzHarmon', 'jzSoprano', 'jzPiano'],
    counter: { high: 'jzHarmon' },
    bass: { rig: 'jzBass', feel: 'modal-pedal' }, comp: { rig: 'jzPiano', feel: 'quartal-tyner' },
    drums: 'elvin', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#070b14', glow: '#5ca9e6', accent: '#234a8a', ink: '#e2effc', grain: 0.12, motif: 'smoke' },
    keys: [2, 5, 10, 3, 0], // D Dorian, F, Bb, Eb, C
    blurb: 'Stacked quartal chords over open Dorian and sus4 skies, rolling triplets and wide breath.',
  },
  bossa: {
    id: 'bossa', stop: 'Bossa Nova & Latin', place: 'A seaside terrace above the bay', years: [1962, 1978],
    bpm: [118, 144], swing: [0.5, 0.51], forms: ['bossa'], soloChoruses: [1, 2],
    lead: 'jzTenor', soloists: ['jzTenor', 'jzVibes', 'jzPiano', 'jzGuitar'],
    bass: { rig: 'jzBass', feel: 'tumbao-bossa' }, comp: { rig: 'jzPiano', feel: 'bossa-comp' }, rhythmGuitar: 'jzGuitar',
    drums: 'bossa', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#091414', glow: '#4fd1b5', accent: '#1e786c', ink: '#e6faf5', grain: 0.08, motif: 'sunburst' },
    keys: [F, C, Db, Eb, Bb],
    blurb: 'Whispered tenor sax, cross-stick bossa clave, chromatic major-ninths and swaying bass.',
  },
  spiritual: {
    id: 'spiritual', stop: 'Spiritual Jazz', place: 'A candlelit loft in the East Village', years: [1965, 1976],
    bpm: [88, 142], swing: [0.58, 0.64], forms: ['modal', 'coltrane'], soloChoruses: [2, 3],
    lead: 'jzSoprano', soloists: ['jzSoprano', 'jzTenor', 'jzPiano', 'jzVibes'],
    counter: { low: 'jzTenor' },
    bass: { rig: 'jzBass', feel: 'modal-pedal' }, comp: { rig: 'jzPiano', feel: 'quartal-tyner' },
    drums: 'elvin', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#120a18', glow: '#d99b52', accent: '#6d3182', ink: '#f5e8d8', grain: 0.14, motif: 'lantern' },
    keys: [5, 2, 0, 10, 8],
    blurb: 'Soprano and tenor soaring over open-fifth piano thunder, Coltrane cycles and cascading waves.',
  },
  fusion: {
    id: 'fusion', stop: 'Jazz-Funk & Fusion', place: 'An electric loft with warm tape reels', years: [1971, 1984],
    bpm: [98, 130], swing: [0.5, 0.52], forms: ['fusionVamp'], soloChoruses: [2, 3],
    lead: 'jzTrumpet', soloists: ['jzTrumpet', 'jzRhodes', 'jzElecGuitar', 'jzTenor', 'jzSoprano'],
    counter: { low: 'jzTenor' },
    bass: { rig: 'jzElecBass', feel: 'funk-fusion' }, comp: { rig: 'jzRhodes', feel: 'fusion-rhodes' },
    drums: 'funk-fusion', modernHarmony: true, blues: true, venue: 'blue-cellar',
    look: { bg: '#100a14', glow: '#ff8a3d', accent: '#b8326a', ink: '#fff0e0', grain: 0.09, motif: 'neon' },
    keys: [Bb, F, Eb, G, 2],
    blurb: 'Suitcase Rhodes bark, singing fretless electric bass, linear funk drums and unison electric horns.',
  },
  'modern-jazz': {
    id: 'modern-jazz', stop: 'Modern Jazz', place: 'A South London & Brooklyn late session', years: [2012, 2026],
    bpm: [80, 114], swing: [0.56, 0.62], forms: ['modernCycle'], soloChoruses: [2, 3],
    lead: 'jzTenor', soloists: ['jzTenor', 'jzRhodes', 'jzHarmon', 'jzFeltPiano', 'jzVibes'],
    counter: { high: 'jzHarmon' },
    bass: { rig: 'jzElecBass', feel: 'dilla-sub' }, comp: { rig: 'jzRhodes', feel: 'modern-neo' },
    drums: 'dilla-modern', modernHarmony: true, blues: true, venue: 'blue-cellar',
    look: { bg: '#080a12', glow: '#64d2ff', accent: '#4d48c4', ink: '#eaf2ff', grain: 0.06, motif: 'neon' },
    keys: [Eb, F, Db, Ab, C],
    blurb: 'Unquantized Dilla pocket, gospel-soul m11 Rhodes & felt piano, deep electric bass and luminous horns.',
  },
  'after-hours': {
    id: 'after-hours', stop: 'After Hours', place: 'The lounge, last call', years: [1990, 2026],
    bpm: [76, 98], swing: [0.5, 0.52], forms: ['aaba', 'ballad'], soloChoruses: [1, 1],
    lead: 'jzVelvet', soloists: ['jzVelvet', 'jzVibes', 'jzFeltPiano'],
    bass: { rig: 'jzBass', feel: 'straight' }, comp: { rig: 'jzFeltPiano', feel: 'straight' },
    drums: 'straight', modernHarmony: true, blues: false, venue: 'blue-cellar',
    look: { bg: '#0c0812', glow: '#ff7ab8', accent: '#8a3d9e', ink: '#f7e6f4', grain: 0.06, motif: 'neon' },
    keys: [F, Bb, Eb, Ab, Db],
    blurb: 'A velvet alto over felt piano and soft straight-eighths: smooth jazz for the last hour of the night.',
  },
};

export const JAZZ_STYLE_IDS = Object.keys(JAZZ_STYLES) as JazzStyleId[];

/** The stops of every hour, travelling chronologically from 1920 New Orleans to 2026 Modern Jazz. */
export const HOUR_STOPS: Array<{ fromMin: number; style: JazzStyleId }> = [
  { fromMin: 0, style: 'nola' },
  { fromMin: 4, style: 'classic-blues' },
  { fromMin: 8, style: 'kc' },
  { fromMin: 12, style: 'big-band' },
  { fromMin: 16, style: 'broadway' },
  { fromMin: 20, style: 'bebop' },
  { fromMin: 24, style: 'cool' },
  { fromMin: 28, style: 'hard-bop' },
  { fromMin: 32, style: 'modal' },
  { fromMin: 36, style: 'bossa' },
  { fromMin: 40, style: 'spiritual' },
  { fromMin: 44, style: 'fusion' },
  { fromMin: 49, style: 'modern-jazz' },
  { fromMin: 54, style: 'after-hours' },
];

/** Overnight (00:00–06:00 UTC) the trip slows: ballads, cool, modal, bossa, spiritual, modern & after hours. */
export const NIGHT_STOPS: Array<{ fromMin: number; style: JazzStyleId }> = [
  { fromMin: 0, style: 'nola' },
  { fromMin: 5, style: 'classic-blues' },
  { fromMin: 11, style: 'broadway' },
  { fromMin: 17, style: 'cool' },
  { fromMin: 24, style: 'modal' },
  { fromMin: 31, style: 'bossa' },
  { fromMin: 38, style: 'spiritual' },
  { fromMin: 45, style: 'modern-jazz' },
  { fromMin: 53, style: 'after-hours' },
];

export function stopAt(minuteOfHour: number, hourUtc: number): JazzStyleId {
  const stops = hourUtc < 6 ? NIGHT_STOPS : HOUR_STOPS;
  let cur = stops[0].style;
  for (const s of stops) if (minuteOfHour >= s.fromMin) cur = s.style;
  return cur;
}

/** Instruments a listener would name, for the screen. */
export const RIG_LABEL: Partial<Record<OpusRigId, string>> = {
  jzCornet: 'cornet', jzTrumpet: 'trumpet', jzHarmon: 'muted trumpet', jzTrumpets: 'trumpets',
  jzClarinet: 'clarinet', jzAlto: 'alto sax', jzTenor: 'tenor sax', jzVelvet: 'alto sax', jzBari: 'baritone sax', jzSoprano: 'soprano sax', jzElecGuitar: 'guitar',
  jzSaxes: 'saxophones', jzTrombone: 'trombone', jzTrombones: 'trombones', jzTuba: 'sousaphone',
  jzBanjo: 'banjo', jzGuitar: 'guitar', jzBass: 'bass', jzElecBass: 'electric bass',
  jzPiano: 'piano', jzUpright: 'piano', jzOrgan: 'organ', jzRhodes: 'electric piano', jzFeltPiano: 'felt piano',
  jzKick: 'drums', jzSnare: 'drums', jzBlock: 'drums', jzRide: 'drums', jzHat: 'drums', jzCrash: 'drums', jzTom: 'drums', jzVibes: 'vibraphone',
  stringOrchestra: 'strings', violin1: 'strings', violin2: 'strings', viola: 'strings', cello: 'strings', flute: 'flute', frenchHorn: 'horns',
};
