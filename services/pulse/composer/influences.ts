// Pulse 8.3 — Influences: the rest of music inside the EDM.
//
// Real dance music is built out of everything else: funk guitar, jazz chords and swing, reggae
// skank and dub, reggaeton's dembow, clave, samba and cumbia, maqam colour, pentatonic East Asian
// lines and taiko, the frame drum, country shuffle and fiddle, gospel organ, Afrobeat bells. Every
// Pulse song now carries one or two of these, and each one changes the music itself:
//
//   • drums    — its rhythm cell on MEKA's percussion voices (dembow, clave, maqsum, train beat …)
//   • feel     — real swing: more 16th swing, and/or an 8th-note shuffle (jazz, country, reggae)
//   • melody   — the scale the hook is written in (harmonic minor, hirajoshi, pentatonic, dorian …)
//   • players  — a Chora Session Band player sits in and plays a real part through the band's own
//                performer (Rosa's chop guitar, Priya's fiddle, Hez's skank organ, Amara's congas …)
//   • the room — the influence and the guest both vote with the Producer and Composer Councils
//
// Which influences a song gets depends on its genre (afro house leans Afrobeat, dubstep leans
// reggae) and on who is in the room (the lead producer's tastes count most), but anything can
// happen — country can turn up in a techno record.
//
// Pure and deterministic.

import type { PulseTaste } from '../taste';
import { playBar, type BandShared, type BarFrame, type Performance } from '../../melos/beats/band/performer';
import { parseSeatId, playerById, resolveSeat, type BandPlayer, type Persona } from '../../melos/beats/band/roster';
import type { InstrumentType } from '../../melos/beats/grooveDoc';
import { neutralDirection } from '../../melos/beats/band/direction';
import { genreById, type GenreStyle } from '../../melos/beats/band/styles';
import { scalePitchClasses } from '../../melos/theory';
import type { PulseDrumHit, PulseFxEvent, PulseNoteEvent, PulseSectionKind } from '../algorithms';
import type { PulseProgression } from '../harmony';
import type { PulseDrumVoice } from '../pulseKit';
import type { SeatRecipe } from '../styles';
import { seatBandPlayer, type CouncilSession, type LeverId } from './councilRoom';

export type InfluenceId =
  | 'funk' | 'jazz' | 'reggae' | 'reggaeton' | 'latin' | 'south-american'
  | 'middle-eastern' | 'east-asian' | 'native-american' | 'country' | 'gospel' | 'afrobeat'
  | 'disco' | 'city-pop' | 'trip-hop' | 'drill-trap' | 'footwork-ghettotech' | 'apex-ritual';

/** A Session Band player this influence can bring in. */
interface GuestOption {
  player: string;
  persona: string;
  /** The band genre whose idioms they play (band/styles.ts), or a custom idiom below. */
  genre: string;
  /** Override the seat's preset (else the roster's genre preset). */
  preset?: string;
}

export interface Influence {
  id: InfluenceId;
  label: string;
  /** What it brings, in a line (shown in the lab and the session record). */
  brings: string;
  /** 16-step lanes on MEKA's non-kick voices, layered over the genre's groove. */
  drums: Partial<Record<PulseDrumVoice, string>>;
  /** Added to the genre's 16th swing (Pulse units, see swungStepBeat). */
  swing16?: number;
  /** 8th-note shuffle 0 … 1 (1 = full triplet) for jazz, country, reggae. */
  swing8?: number;
  /** The hook's scale in a minor / major key (null keeps the song's own). */
  scale?: { minor: string; major: string };
  /** The influence's own votes in the room. */
  votes: Partial<Record<LeverId, number>>;
  /** Melodic players it can bring (one is picked per song). */
  guests: GuestOption[];
  /** Amara on hand percussion, mapped to MEKA's conga/tom voices. */
  percussion?: { persona: 'havana' | 'griot' | 'shaker'; genre: string };
  /** Dub-style delay throws on the last beat of every 4 bars in drops. */
  dubThrows?: boolean;
  /** Bounce claps/rims/toms wide L/R across the stereo field (Footwork × GhettoTech). */
  stereoBounce?: boolean;
  /** Layer huge horn braams & reversed sultry moans on drop boundaries. */
  braamHits?: boolean;
}

export const INFLUENCES: Record<InfluenceId, Influence> = {
  funk: {
    id: 'funk', label: 'Funk', brings: 'ghost-note snare, open-hat lifts, a chop guitar or horn stabs, dorian hook',
    drums: { ghostSnare: '.......4.4.....4', hatO: '..............6.' },
    swing16: 0.08, scale: { minor: 'dorian', major: 'mixolydian' },
    votes: { syncopation: 0.82, colour: 0.72, riff: 0.85, humanize: 0.6 },
    guests: [
      { player: 'rosa', persona: 'porch', genre: 'funk', preset: 'lyra-funk-chop' },
      { player: 'corny', persona: 'fanfare', genre: 'funk' },
      { player: 'lena', persona: 'honker', genre: 'funk' },
      { player: 'hez', persona: 'lounge', genre: 'funk' },
    ],
  },
  jazz: {
    id: 'jazz', label: 'Jazz & swing', brings: 'a swung ride, 8th-note shuffle, extended chords, jazz piano or sax',
    drums: { ride: 'x...x.6.x...x.6.' },
    swing8: 0.5, scale: { minor: 'dorian', major: 'mixolydian' },
    votes: { colour: 0.92, swing: 0.8, lyric: 0.65, humanize: 0.7 },
    guests: [
      { player: 'theo', persona: 'professor', genre: 'jazz' },
      { player: 'lena', persona: 'smoke', genre: 'jazz' },
      { player: 'corny', persona: 'coolblue', genre: 'jazz' },
    ],
  },
  reggae: {
    id: 'reggae', label: 'Reggae & dub', brings: 'the one-drop rim, an off-beat skank, a light shuffle and dub delay throws',
    drums: { rim: '........x.......', hatC: '..4...4...4...4.' },
    swing8: 0.28, scale: { minor: 'minor-pent', major: 'major-pent' },
    votes: { space: 0.85, reduce: 0.7, simplicity: 0.75, offbeatHook: 0.7 },
    guests: [
      { player: 'hez', persona: 'lounge', genre: 'reggae', preset: 'aura-farfisa-compact-67' },
      { player: 'rosa', persona: 'porch', genre: 'reggae', preset: 'lyra-tele-clean' },
    ],
    dubThrows: true,
  },
  reggaeton: {
    id: 'reggaeton', label: 'Reggaeton', brings: 'the dembow on rim and timbal, an off-beat hook, nylon guitar or club keys',
    drums: { rim: '...x..x....x..x.', perc: '...........5..5.' },
    scale: { minor: 'harmonic-minor', major: 'major' },
    votes: { offbeatHook: 0.88, simplicity: 0.8, earlyHook: 0.85, syncopation: 0.72 },
    guests: [
      { player: 'rosa', persona: 'glass', genre: 'reggaeton', preset: 'lyra-nylon' },
      { player: 'nova', persona: 'club', genre: 'house', preset: 'Bloom Pluck' },
    ],
    percussion: { persona: 'havana', genre: 'salsa' },
  },
  latin: {
    id: 'latin', label: 'Latin (clave)', brings: 'son clave and cowbell, conga tumbao, a montuno piano or brass',
    drums: { rim: 'x..x..x...x.x...', cowbell: '5...5...5...5...' },
    scale: { minor: 'dorian', major: 'major' },
    votes: { syncopation: 0.78, colour: 0.62, contrast: 0.7 },
    guests: [
      { player: 'theo', persona: 'professor', genre: 'salsa' },
      { player: 'corny', persona: 'fanfare', genre: 'salsa' },
    ],
    percussion: { persona: 'havana', genre: 'salsa' },
  },
  'south-american': {
    id: 'south-american', label: 'Samba, cumbia & bossa', brings: 'a cumbia guacharaca, a samba surdo on two, bossa nylon or flute',
    drums: { shaker: 'x.66x.66x.66x.66', tom: '....6.......6...' },
    swing16: 0.06, scale: { minor: 'dorian', major: 'major' },
    votes: { syncopation: 0.7, colour: 0.7, humanize: 0.62 },
    guests: [
      { player: 'rosa', persona: 'porch', genre: 'bossa', preset: 'lyra-nylon' },
      { player: 'felix', persona: 'pastoral', genre: 'bossa' },
    ],
    percussion: { persona: 'shaker', genre: 'bossa' },
  },
  'middle-eastern': {
    id: 'middle-eastern', label: 'Middle Eastern', brings: 'the maqsum doum-tek, a harmonic-minor (hijaz) hook, violin or clarinet',
    drums: { tom: 'x.......x.......', rim: '..6...6.....6...' },
    scale: { minor: 'harmonic-minor', major: 'mixolydian' },
    votes: { darkness: 0.82, lyric: 0.72, syncopation: 0.6 },
    guests: [
      { player: 'priya', persona: 'prima', genre: 'maqam' },
      { player: 'felix', persona: 'klezmer', genre: 'maqam', preset: 'lyra-clarinet' },
    ],
  },
  'east-asian': {
    id: 'east-asian', label: 'East Asian', brings: 'taiko and woodblock, a hirajoshi or pentatonic hook, synth or bamboo-flute lines',
    drums: { tom: 'x.......x.x.....', perc: '....5.......5...' },
    scale: { minor: 'hirajoshi', major: 'major-pent' },
    votes: { space: 0.78, lyric: 0.72, simplicity: 0.72 },
    guests: [
      { player: 'nova', persona: 'neon', genre: 'pentatonic', preset: 'Bloom Pluck' },
      { player: 'felix', persona: 'pastoral', genre: 'pentatonic', preset: 'lyra-alto-flute' },
    ],
  },
  'native-american': {
    id: 'native-american', label: 'Native American', brings: 'a heartbeat frame drum and rattle, a pentatonic hook, a breathy flute line',
    drums: { tom: 'x..6....x..6....', shaker: '4.4.4.4.4.4.4.4.' },
    scale: { minor: 'minor-pent', major: 'major-pent' },
    votes: { space: 0.82, lyric: 0.78, reduce: 0.66, hookReturn: 0.82 },
    guests: [
      { player: 'felix', persona: 'pastoral', genre: 'pentatonic', preset: 'lyra-alto-flute' },
      { player: 'ingrid', persona: 'lantern', genre: 'pentatonic' },
    ],
  },
  country: {
    id: 'country', label: 'Country', brings: 'a train-beat snare, a shuffle, fiddle or front-porch guitar, a pentatonic hook',
    drums: { ghostSnare: '3.33.3.33.3.33.3' },
    swing8: 0.3, scale: { minor: 'minor-pent', major: 'major-pent' },
    votes: { simplicity: 0.88, colour: 0.25, hookReturn: 0.82, humanize: 0.7 },
    guests: [
      { player: 'priya', persona: 'fiddle', genre: 'country', preset: 'lyra-fiddle' },
      { player: 'rosa', persona: 'porch', genre: 'country' },
    ],
  },
  gospel: {
    id: 'gospel', label: 'Gospel', brings: 'tambourine & clap lifts, Hammond B3 swells, passing dim7 church piano & soaring choir colour',
    drums: { shaker: 'x.6.x.6.x.6.x.6.', clap: '....6.......7...' },
    swing16: 0.1, scale: { minor: 'dorian', major: 'major' },
    votes: { colour: 0.94, contrast: 0.88, hookReturn: 0.92, humanize: 0.68 },
    guests: [
      { player: 'hez', persona: 'sanctuary', genre: 'gospel' },
      { player: 'theo', persona: 'professor', genre: 'gospel', preset: 'lyra-gospel-bright-grand' },
    ],
  },
  afrobeat: {
    id: 'afrobeat', label: 'Afrobeat', brings: 'a bell pattern and polyrhythmic congas, interlocking guitar or horns',
    drums: { cowbell: 'x.x..x.x..x.x...', hatO: '..5...5...5...5.' },
    swing16: 0.05, scale: { minor: 'dorian', major: 'mixolydian' },
    votes: { syncopation: 0.86, humanize: 0.7, riff: 0.75 },
    guests: [
      { player: 'rosa', persona: 'porch', genre: 'afrobeat', preset: 'lyra-tele-clean' },
      { player: 'corny', persona: 'fanfare', genre: 'afrobeat' },
    ],
    percussion: { persona: 'griot', genre: 'afrobeat' },
  },
  disco: {
    id: 'disco', label: 'Philly Disco', brings: 'Earl Young hi-hat bark, Nile Rodgers funk guitar chucking and soaring Philly string runs',
    drums: { hatO: '..7...7...7...7.', shaker: '4262426242624262' },
    swing16: 0.06, scale: { minor: 'dorian', major: 'mixolydian' },
    votes: { colour: 0.78, contrast: 0.74, hookReturn: 0.86, riff: 0.82 },
    guests: [
      { player: 'priya', persona: 'prima', genre: 'soul', preset: 'lyra-silk-strings' },
      { player: 'rosa', persona: 'porch', genre: 'funk', preset: 'lyra-funk-chop' },
      { player: 'corny', persona: 'fanfare', genre: 'funk' },
    ],
  },
  'city-pop': {
    id: 'city-pop', label: '80s City Pop', brings: 'Tokyo Royal-Road extended chords, shimmering Dyno bell EP and 80s sunset sax lifts',
    drums: { rim: '....5.......5.4.', hatO: '..............6.' },
    swing16: 0.05, scale: { minor: 'dorian', major: 'major' },
    votes: { colour: 0.92, lyric: 0.84, hookReturn: 0.88, earlyHook: 0.72 },
    guests: [
      { player: 'theo', persona: 'professor', genre: 'pop', preset: 'lyra-tine-dyno-80s' },
      { player: 'lena', persona: 'smoke', genre: 'jazz' },
    ],
  },
  'trip-hop': {
    id: 'trip-hop', label: 'Bristol Trip-Hop', brings: 'heavy behind-the-beat dusty groove, noir bass clarinet or tape strings and dub delay throws',
    drums: { ghostSnare: '.......4......3.', rim: '........6.......' },
    swing16: 0.14, scale: { minor: 'harmonic-minor', major: 'dorian' },
    votes: { darkness: 0.86, space: 0.9, reduce: 0.76, humanize: 0.78 },
    guests: [
      { player: 'felix', persona: 'pastoral', genre: 'jazz', preset: 'lyra-bass-clarinet-noir' },
      { player: 'priya', persona: 'prima', genre: 'soul', preset: 'lyra-silk-strings' },
    ],
    dubThrows: true,
  },
  'drill-trap': {
    id: 'drill-trap', label: 'UK Drill & Trap', brings: 'syncopated 3-3-2 drill percussion, dark sliding 808 energy and icy bell stabs',
    drums: { rim: '...6..5.....6...', perc: 'x..5..5.x..5..5.' },
    scale: { minor: 'phrygian', major: 'minor' },
    votes: { darkness: 0.9, syncopation: 0.88, space: 0.78, riff: 0.82 },
    guests: [
      { player: 'nova', persona: 'club', genre: 'house', preset: 'Atlanta Dark Trap Bell' },
    ],
  },
  'footwork-ghettotech': {
    id: 'footwork-ghettotech', label: 'Footwork × GhettoTech Noir',
    brings: 'frantic footwork rims, rolling toms, stereo-bouncing claps, lush velvet strings, woody upright bass, sultry noir trumpet, huge brass braams & scarred post-grunge grit',
    drums: { rim: '.6....7...6..7..', tom: '..........7.6..5', clap: '....8..6..8...7.' },
    swing16: 0.05, scale: { minor: 'phrygian', major: 'minor' },
    votes: { syncopation: 0.94, darkness: 0.88, contrast: 0.94, colour: 0.72, riff: 0.85 },
    guests: [
      { player: 'priya', persona: 'prima', genre: 'soul', preset: 'lyra-pulse-velvet-strings' },
      { player: 'corny', persona: 'coolblue', genre: 'jazz', preset: 'lyra-pulse-noir-trumpet' },
      { player: 'corny', persona: 'fanfare', genre: 'funk', preset: 'lyra-trombone-big-band' },
      { player: 'rosa', persona: 'porch', genre: 'rock', preset: 'lyra-grunge-90s-fuzz' },
      { player: 'ingrid', persona: 'engine', genre: 'cinematic' },
    ],
    stereoBounce: true,
    braamHits: true,
  },
  'apex-ritual': {
    id: 'apex-ritual', label: 'Apex Cinema Ritual',
    brings: 'dry front-plane Afro-Latin hand drums, hypnotic 16th oud ostinatos, spiccato chase strings, weeping noir trumpet & colossal horn braams',
    drums: { rim: 'x..6..7...6.7...', tom: 'x.......6..7.6..', shaker: '5363536353635363' },
    swing16: 0.04, scale: { minor: 'phrygian', major: 'dorian' },
    votes: { syncopation: 0.88, darkness: 0.78, contrast: 0.92, riff: 0.84, hookReturn: 0.88 },
    guests: [
      { player: 'priya', persona: 'prima', genre: 'maqam', preset: 'lyra-pulse-spiccato-chase' },
      { player: 'corny', persona: 'coolblue', genre: 'jazz', preset: 'lyra-pulse-noir-trumpet' },
      { player: 'corny', persona: 'fanfare', genre: 'salsa' },
      { player: 'nova', persona: 'club', genre: 'house', preset: 'Pulse Phrygian Oud Arp' },
    ],
    percussion: { persona: 'havana', genre: 'salsa' },
    braamHits: true,
  },
};

export const INFLUENCE_IDS = Object.keys(INFLUENCES) as InfluenceId[];

/** Band idioms the Session Band doesn't have as a genre yet (built on its own data shape). */
const CUSTOM_IDIOMS: Record<string, Partial<GenreStyle>> = {
  reggaeton: { label: 'Reggaeton', swing: 0, swingGrid: 16, color: 1, comp: 'arpeggio', lead: 'harmonic', bass: '808' },
  maqam: { label: 'Maqam', swing: 0, swingGrid: 16, color: 0, comp: 'pad', lead: 'harmonic', bass: 'sustain' },
  pentatonic: { label: 'Pentatonic', swing: 0, swingGrid: 16, color: 0, comp: 'arpeggio', lead: 'pent', bass: 'sustain' },
};

/** How much each genre leans toward each influence (unlisted = 0.6: anything can happen). */
const STYLE_AFFINITY: Record<string, Partial<Record<InfluenceId, number>>> = {
  'deep-house': { jazz: 4, funk: 3, gospel: 4, disco: 3, latin: 1.2, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'afro-house': { afrobeat: 5, 'south-american': 2, gospel: 1.5, 'apex-ritual': 2.2 },
  'french-house': { disco: 5, funk: 5, 'city-pop': 2, jazz: 2, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'piano-house': { gospel: 5, disco: 4, funk: 2, jazz: 2, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'latin-house': { latin: 5, reggaeton: 3, 'south-american': 3, disco: 2, 'apex-ritual': 2.5 },
  'brazilian-bass': { 'south-american': 5, reggaeton: 2, funk: 2, 'apex-ritual': 1.2 },
  'organic-house': { 'middle-eastern': 4, 'native-american': 3, 'trip-hop': 2.5, 'east-asian': 2, 'south-american': 2, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'chicago-acid': { funk: 3, disco: 2, jazz: 2, gospel: 2, 'footwork-ghettotech': 2.5 },
  'tokyo-deep': { 'city-pop': 5, 'east-asian': 5, jazz: 3, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'sa-3step': { afrobeat: 5, gospel: 1.5, 'apex-ritual': 1.2 },
  'tech-house': { funk: 3, disco: 2.5, latin: 3, reggaeton: 1.2, 'footwork-ghettotech': 1.8, 'apex-ritual': 1.8 },
  'melodic-techno': { 'middle-eastern': 4, 'trip-hop': 2, 'east-asian': 2, 'native-american': 2, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'peak-techno': { 'middle-eastern': 2, 'native-american': 2, afrobeat: 1.2, 'footwork-ghettotech': 1.8, 'apex-ritual': 1.5 },
  trance: { 'middle-eastern': 3, gospel: 1.8, 'east-asian': 2, 'native-american': 1.2, country: 1, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'liquid-dnb': { jazz: 4, gospel: 3, reggae: 3, 'trip-hop': 2.5, 'city-pop': 1.8, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'future-bass': { 'city-pop': 3.5, 'east-asian': 4, gospel: 2, country: 1, 'apex-ritual': 0 },
  'uk-garage': { gospel: 3.5, jazz: 2.5, funk: 2, 'drill-trap': 2, reggae: 1.5, 'footwork-ghettotech': 2, 'apex-ritual': 0 },
  amapiano: { jazz: 4, afrobeat: 3.5, gospel: 3, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'booty-bass': { 'footwork-ghettotech': 5, 'drill-trap': 3, funk: 3, reggaeton: 2, latin: 2, 'apex-ritual': 1.5 },
  'dubstep-wobble': { reggae: 5, 'drill-trap': 3, 'footwork-ghettotech': 2.5, 'trip-hop': 2, 'middle-eastern': 2, 'apex-ritual': 1.2 },
  riddim: { reggae: 4, 'drill-trap': 3, 'footwork-ghettotech': 2.5, reggaeton: 2, 'apex-ritual': 1 },
  'uk-grime': { 'drill-trap': 5, 'footwork-ghettotech': 3.5, reggae: 3, 'east-asian': 2, funk: 1.2, 'apex-ritual': 1.2 },
  glitchcore: { 'footwork-ghettotech': 4, 'east-asian': 3, 'drill-trap': 2.5, country: 2, 'apex-ritual': 1.5 },
  'trap-festival': { 'drill-trap': 5, 'footwork-ghettotech': 2.5, 'apex-ritual': 2, reggaeton: 3, latin: 2, 'middle-eastern': 2 },
  hardstyle: { 'middle-eastern': 3, 'native-american': 2, 'east-asian': 1.2, 'apex-ritual': 0 },
  'vyra-melodic': { 'city-pop': 3, 'east-asian': 2, 'middle-eastern': 2, gospel: 2.5, country: 1, 'apex-ritual': 0 },
  'stutter-house': { gospel: 4, 'city-pop': 3, 'trip-hop': 2.5, jazz: 2.5, 'apex-ritual': 0, 'footwork-ghettotech': 0 },
  'hard-techno': { 'middle-eastern': 2.5, 'drill-trap': 2, 'footwork-ghettotech': 2.5, 'apex-ritual': 1.5, 'native-american': 2 },
  psytrance: { 'middle-eastern': 5, 'east-asian': 2, 'native-american': 2, 'apex-ritual': 0 },
  neurofunk: { 'drill-trap': 3.5, 'footwork-ghettotech': 3, 'apex-ritual': 2.5, 'trip-hop': 2.5, reggae: 2 },
  jungle: { reggae: 5, 'footwork-ghettotech': 3.5, 'apex-ritual': 2.5, jazz: 3.5, gospel: 2.5, 'trip-hop': 2 },
  'jersey-club': { 'footwork-ghettotech': 4.5, 'drill-trap': 4, funk: 3, gospel: 2.5, disco: 2, 'apex-ritual': 1.2 },
  'footwork-ghettotech': { 'footwork-ghettotech': 6, 'apex-ritual': 3, funk: 3, 'drill-trap': 3, 'trip-hop': 2.5, jazz: 2, reggae: 2 },
  'apex-ritual': { 'apex-ritual': 6, latin: 3.5, afrobeat: 3.5, 'middle-eastern': 3, 'footwork-ghettotech': 2.5, jazz: 2 },
};

/** What the council seats like to bring in (0 … 1; unlisted = 0.3). */
const SEAT_AFFINITY: Record<string, Partial<Record<InfluenceId, number>>> = {
  'juno-ratchett': { 'footwork-ghettotech': 0.85, 'apex-ritual': 0.72, 'middle-eastern': 0.85, funk: 0.6, 'east-asian': 0.6, afrobeat: 0.55 },
  'kip-marrow': { reggaeton: 1, latin: 0.9, 'south-american': 0.9, afrobeat: 0.8, 'apex-ritual': 0.85, 'footwork-ghettotech': 0.62, reggae: 0.65 },
  'dorian-vale': { 'middle-eastern': 0.55, 'east-asian': 0.45 },
  'marlowe-crane': { funk: 1, jazz: 0.65, gospel: 0.5 },
  'ezra-bloom': { gospel: 1, funk: 0.75, jazz: 0.75 },
  'rook-hollis': { country: 1, 'footwork-ghettotech': 0.72, funk: 0.45, jazz: 0.35 },
  'abbot-lane': { country: 0.85, 'native-american': 0.6, gospel: 0.45 },
  'kai-rennick': { 'footwork-ghettotech': 0.65, 'east-asian': 0.5, country: 0.45, reggae: 0.4 },
  'aldric-vane': { country: 0.35 },
  'elsbeth-moor': { 'middle-eastern': 0.8, 'native-american': 0.75, 'east-asian': 0.6 },
  'tavi-rook': { afrobeat: 0.9, 'apex-ritual': 0.95, 'middle-eastern': 0.8, 'native-american': 0.75, 'east-asian': 0.75 },
  'brannoch-hale': { 'apex-ritual': 0.78, 'footwork-ghettotech': 0.55, 'east-asian': 0.4 },
  'mortimer-glass': { 'middle-eastern': 0.55, latin: 0.4 },
  'iris-calder': { 'east-asian': 0.65, 'native-american': 0.55 },
  'severin-kade': { 'footwork-ghettotech': 0.62, 'east-asian': 0.45, 'middle-eastern': 0.4 },
  'lio-marchetti': { latin: 1, jazz: 0.9, 'apex-ritual': 0.82, 'south-american': 0.85 },
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The weight each influence gets for this song: stay genre-true (unlisted = 0.06 rare spice, never random nylon in dubstep!). */
export function influenceWeights(session: CouncilSession, styleId: string): Record<InfluenceId, number> {
  const aff = STYLE_AFFINITY[styleId] ?? {};
  const out = {} as Record<InfluenceId, number>;
  const room = session.seats.filter((s) => s.council !== 'band');
  const den = room.reduce((a, s) => a + s.weight, 0);
  for (const id of INFLUENCE_IDS) {
    const liking = den > 0 ? room.reduce((a, s) => a + s.weight * (SEAT_AFFINITY[s.id]?.[id] ?? 0.3), 0) / den : 0.3;
    out[id] = (aff[id] ?? 0.06) * (0.4 + liking * 1.6);
  }
  return out;
}

/** One influence on every song, a second on about a third of them. */
export function chooseInfluences(session: CouncilSession, styleId: string, seed: number, taste?: PulseTaste | null): InfluenceId[] {
  if (session.mode === 'off') return [];
  const r = rng(seed ^ 0x1f83d9ab);
  const w = influenceWeights(session, styleId);
  if (taste) for (const id of INFLUENCE_IDS) w[id] *= taste.w(`inf:${id}`);
  const draw = (exclude: InfluenceId[]): InfluenceId => {
    const ids = INFLUENCE_IDS.filter((i) => !exclude.includes(i));
    let pick = r() * ids.reduce((a, i) => a + w[i], 0);
    for (const i of ids) { pick -= w[i]; if (pick <= 0) return i; }
    return ids[ids.length - 1];
  };
  const first = draw([]);
  return r() < 0.33 ? [first, draw([first])] : [first];
}

// ── Guests ──────────────────────────────────────────────────────────────────

export interface GuestMusician {
  player: BandPlayer;
  persona: Persona;
  genre: GenreStyle;
  influence: InfluenceId;
  /** 'guest' seat for a melodic player; percussion plays on MEKA's voices. */
  kind: 'melodic' | 'percussion';
  recipe?: SeatRecipe;
}

function bandGenreFor(id: string, swing16: number, swing8: number): GenreStyle {
  const custom = CUSTOM_IDIOMS[id];
  const base = custom ? { ...genreById('house'), ...custom, id } as GenreStyle : genreById(id);
  // The guest plays in the track's pocket, not the band genre's own swing.
  return swing8 > 0.05
    ? { ...base, swing: swing8, swingGrid: 8 }
    : { ...base, swing: Math.min(1, (swing16 * 0.16) / (1 / 3 - 0.25)), swingGrid: 16 };
}

const PULSE_ENGINES: InstrumentType[] = ['lyra', 'onda', 'aura', 'bajo', 'vela', 'volta'];

/** Where a player sat before the band moved onto CLAVIS, ELEKTRA, FULGUR, GRAVIS and ARCO. Pulse
 *  renders on air with its own six engines, so a guest whose studio seat is on an engine Pulse doesn't
 *  render yet plays the seat they always had here — the channel's sound doesn't change underneath it. */
const PULSE_SEATS: Record<string, { type: InstrumentType; preset: string; byGenre?: Record<string, string> }> = {
  dwayne: { type: 'bajo', preset: 'fingered-electric', byGenre: { jazz: 'upright-jazz', blues: 'upright-jazz', bossa: 'upright-jazz', trap: '808-cathedral', hiphop: 'memphis-sine', house: 'deep-round', rock: 'picked-p-bass', metal: 'picked-p-bass', classical: 'bowed-contrabass', cinematic: 'bowed-contrabass', neosoul: 'fretless-glass' } },
  rosa: { type: 'lyra', preset: 'lyra-dreadnought', byGenre: { rock: 'lyra-rock-crunch', metal: 'lyra-rock-crunch', blues: 'lyra-blues-drive', funk: 'lyra-funk-chop', house: 'lyra-funk-chop', jazz: 'lyra-jazz-box', neosoul: 'lyra-jazz-box', bossa: 'lyra-nylon', classical: 'lyra-nylon', salsa: 'lyra-nylon', pop: 'lyra-tele-clean', soul: 'lyra-tele-clean', gospel: 'lyra-tele-clean', reggae: 'lyra-tele-clean', afrobeat: 'lyra-tele-clean' } },
  theo: { type: 'lyra', preset: 'lyra-concert-grand', byGenre: { jazz: 'lyra-jazz-grand', bossa: 'lyra-jazz-grand', blues: 'lyra-upright', pop: 'lyra-studio-grand', rock: 'lyra-studio-grand', gospel: 'lyra-studio-grand', soul: 'lyra-tine-suitcase', neosoul: 'lyra-tine-stage', funk: 'lyra-tine-bark', house: 'lyra-tine-stage', hiphop: 'lyra-tine-mellow' } },
  hez: { type: 'aura', preset: 'aura-vox-continental-66', byGenre: { reggae: 'aura-farfisa-compact-67', rock: 'aura-farfisa-compact-67' } },
  ingrid: { type: 'bajo', preset: 'cello-menace' },
  priya: { type: 'lyra', preset: 'lyra-concert-violin', byGenre: { country: 'lyra-fiddle', soul: 'lyra-silk-strings', neosoul: 'lyra-silk-strings', ballad: 'lyra-silk-strings', pop: 'lyra-silk-strings' } },
  elena: { type: 'aura', preset: 'aura-solina-74', byGenre: { cinematic: 'lyra-string-quartet', classical: 'lyra-string-quartet', ballad: 'lyra-string-quartet' } },
};

function seatFor(player: BandPlayer, opt: GuestOption): SeatRecipe | undefined {
  if (player.seat.kind !== 'instrument') return undefined;
  const legacy = PULSE_SEATS[player.id] ?? player.seat;
  // A guest option's own preset was written for the seat Pulse knows.
  let seat = opt.preset ? parseSeatId(opt.preset, legacy.type) : resolveSeat(player, opt.genre)!;
  if (!PULSE_ENGINES.includes(seat.type)) seat = parseSeatId(legacy.byGenre?.[opt.genre] ?? legacy.preset, legacy.type);
  if (!PULSE_ENGINES.includes(seat.type)) return undefined;
  const engine = seat.type;
  const preset = seat.preset;
  return {
    engine: engine as SeatRecipe['engine'],
    preset,
    credit: `${player.name} (${player.instrument})`,
    level: 0.38,
    pan: player.id.charCodeAt(0) % 2 === 0 ? -0.32 : 0.32,
    verbSend: 0.3,
    delaySend: 0.14,
    sidechain: 0.3,
  };
}

/** Pick who sits in: one melodic player for the main influence, plus Amara when it wants hands. */
export function chooseGuests(influences: InfluenceId[], seed: number, swing16: number, swing8: number, taste?: PulseTaste | null): GuestMusician[] {
  const r = rng(seed ^ 0x6b43a9b5);
  const out: GuestMusician[] = [];
  for (const id of influences) {
    const inf = INFLUENCES[id];
    if (!out.some((g) => g.kind === 'melodic')) {
      // A weighted draw (uniform with no votes, so the same pick as before).
      const gw = inf.guests.map((g) => (taste ? taste.w(`guest:${g.player}`) : 1));
      let pick = r() * gw.reduce((a, b) => a + b, 0);
      let gi = 0;
      for (; gi < gw.length - 1; gi++) { pick -= gw[gi]; if (pick < 0) break; }
      const opt = inf.guests[gi];
      const player = playerById(opt.player);
      const persona = player?.personas.find((p) => p.id === opt.persona) ?? player?.personas[0];
      const recipe = player ? seatFor(player, opt) : undefined;
      if (player && persona && recipe) out.push({ player, persona, genre: bandGenreFor(opt.genre, swing16, swing8), influence: id, kind: 'melodic', recipe });
    }
    if (inf.percussion && !out.some((g) => g.kind === 'percussion')) {
      const player = playerById('amara');
      const persona = player?.personas.find((p) => p.id === inf.percussion!.persona);
      if (player && persona) out.push({ player, persona, genre: bandGenreFor(inf.percussion.genre, swing16, swing8), influence: id, kind: 'percussion' });
    }
  }
  return out;
}

// ── Feel ────────────────────────────────────────────────────────────────────

export interface InfluenceFeel { swing16: number; swing8: number }

export function influenceFeel(influences: InfluenceId[]): InfluenceFeel {
  let swing16 = 0, swing8 = 0;
  for (const id of influences) {
    swing16 += INFLUENCES[id].swing16 ?? 0;
    swing8 = Math.max(swing8, INFLUENCES[id].swing8 ?? 0);
  }
  return { swing16: Math.min(0.15, swing16), swing8 };
}

/** The hook's scale for this song (the main influence decides; null = the song's own). */
export function influenceScale(influences: InfluenceId[], scaleId: string): string | null {
  const first = influences[0];
  if (!first) return null;
  const sc = INFLUENCES[first].scale;
  if (!sc) return null;
  const minorish = ['minor', 'dorian', 'phrygian', 'harmonic-minor', 'minor-pent', 'blues', 'hirajoshi', 'locrian'].includes(scaleId);
  return minorish ? sc.minor : sc.major;
}

// ── Seating everyone in the room ───────────────────────────────────────────

/** The influences vote, the guests take their seats and vote, and the record says who came. */
export function seatInfluences(session: CouncilSession, influences: InfluenceId[], guests: GuestMusician[]): void {
  if (session.mode === 'off') return;
  for (const id of influences) {
    const inf = INFLUENCES[id];
    // An influence votes through the seat that champions it most (or as its own voice).
    const champ = session.seats
      .filter((s) => s.council !== 'band')
      .map((s) => ({ s, like: s.weight * (SEAT_AFFINITY[s.id]?.[id] ?? 0) }))
      .sort((a, b) => b.like - a.like)[0];
    session.seats.push({
      id: `influence:${id}`, name: inf.label, title: 'Influence', council: 'band', weight: 0.5,
      stance: `Brings ${inf.brings}.`, votes: { ...inf.votes },
    });
    session.changes.push({ what: `${inf.label} influence: ${inf.brings}`, by: champ && champ.like > 0 ? [champ.s.name] : [] });
  }
  for (const g of guests) {
    seatBandPlayer(session, {
      id: `band:${g.player.id}`,
      name: g.player.name,
      title: `${g.player.instrument} · ${g.persona.name}`,
      stance: g.persona.tagline,
      traits: g.persona.traits,
    });
    session.changes.push({
      what: g.kind === 'percussion'
        ? `${g.player.name} sat in on hand percussion (${g.persona.name}: ${g.persona.tagline})`
        : `${g.player.name} sat in on ${g.player.instrument.toLowerCase()} (${g.persona.name}: ${g.persona.tagline})`,
      by: [g.player.name],
    });
  }
}

// ── Making it sound ────────────────────────────────────────────────────────

interface SectionLike { section: PulseSectionKind; startBar: number; bars: number; energyStart: number; energyEnd: number; isUnique: boolean }

const parse = (lane: string) => {
  const out: Array<{ step: number; vel: number }> = [];
  for (let i = 0; i < lane.length; i++) {
    const ch = lane[i];
    if (ch === '.') continue;
    out.push({ step: i % 16, vel: ch === 'x' ? 1 : Number(ch) / 10 });
  }
  return out;
};

/** Where an influence plays: drops and grooves in full, builds and outros lighter, never the breakdown. */
function influenceGain(s: SectionLike, barInSection: number): number {
  if (s.isUnique && s.section !== 'drop' && s.section !== 'groove') return 0;
  switch (s.section) {
    case 'drop': return 1;
    case 'groove': return 0.85;
    case 'build': return barInSection < s.bars / 2 ? 0.6 : 0;
    case 'intro': return barInSection >= s.bars / 2 ? 0.45 : 0;
    case 'outro': return barInSection < s.bars / 2 ? 0.55 : 0;
    default: return 0;
  }
}

/** Swung beat for a 16th step (same maths as swungStepBeat) plus the 8th shuffle. */
function feelBeat(step: number, swing16: number, swing8: number): number {
  let b = step * 0.25;
  if (swing8 > 0.05) {
    const pos = step % 4;
    if (pos === 2) b += swing8 * (2 / 3 - 0.5);
    else if (pos === 1 || pos === 3) b += swing8 * 0.04;
  } else if (step % 2 === 1) b += swing16 * 0.16;
  return b;
}

/** Lay each influence's rhythm cell over the groove. */
export function influenceDrums(influences: InfluenceId[], sections: SectionLike[], feel: { swing16: number; swing8: number }, seed: number): PulseDrumHit[] {
  const hits: PulseDrumHit[] = [];
  const r = rng(seed ^ 0x2545f491);
  influences.forEach((id, k) => {
    const lanes = Object.entries(INFLUENCES[id].drums) as Array<[PulseDrumVoice, string]>;
    const level = k === 0 ? 0.82 : 0.62; // a second influence sits further back
    for (const s of sections) {
      for (let b = 0; b < s.bars; b++) {
        const g = influenceGain(s, b) * level;
        if (g <= 0) continue;
        const bar = s.startBar + b;
        for (const [voice, lane] of lanes) {
          const bounce = Boolean(INFLUENCES[id].stereoBounce);
          const tomPitches = [5, 1, -4];
          const tomPans = [-0.60, 0.06, 0.64];
          parse(lane).forEach((h, hi) => {
            const pan = bounce
              ? voice === 'clap'
                ? ((bar + hi) % 2 === 0 ? -0.74 : 0.76)
                : voice === 'rim'
                  ? ((bar + hi) % 2 === 0 ? 0.62 : -0.64)
                  : voice === 'tom'
                    ? tomPans[hi % tomPans.length]
                    : undefined
              : undefined;
            const semis = voice === 'tom'
              ? (bounce ? tomPitches[hi % tomPitches.length] : (h.step % 8 === 0 ? -5 : 0))
              : undefined;
            hits.push({
              // Only ever a hair late, so a downbeat never slips back into the previous section.
              beat: bar * 4 + feelBeat(h.step, feel.swing16, feel.swing8) + r() * 0.004,
              drum: voice,
              vel: Math.max(0.08, Math.min(1, h.vel * g * (0.92 + r() * 0.16))),
              ...(semis !== undefined ? { semis } : {}),
              ...(pan !== undefined ? { pan } : {}),
            });
          });
        }
      }
    }
  });
  return hits;
}

/** Influence FX: dub delay throws (reggae) and horn braams / reverse moans (footwork-ghettotech). */
export function influenceFx(influences: InfluenceId[], sections: SectionLike[], kickHz = 55): PulseFxEvent[] {
  const fx: PulseFxEvent[] = [];
  if (influences.some((i) => INFLUENCES[i].dubThrows)) {
    for (const s of sections) {
      if (s.section !== 'drop') continue;
      for (let b = 3; b < s.bars; b += 4) fx.push({ kind: 'delayThrow', beat: (s.startBar + b) * 4 + 3, len: 1, intensity: 0.6 });
    }
  }
  if (influences.some((i) => INFLUENCES[i].braamHits)) {
    const drops = sections.filter((s) => s.section === 'drop');
    drops.forEach((d, idx) => {
      fx.push({ kind: 'hornBraam', beat: d.startBar * 4, len: 3.0, intensity: idx > 0 ? 0.88 : 0.78, hz: kickHz });
      if (d.startBar >= 1) {
        fx.push({ kind: 'reverseMoan', beat: d.startBar * 4 - 2.0, len: 1.5, intensity: 0.72, hz: kickHz * 3, pan: idx % 2 === 0 ? -0.3 : 0.3 });
      }
    });
  }
  return fx;
}

/**
 * The 8th-note shuffle on everything already written (drums except the kick, keys, hook, bass):
 * the off 8th moves toward the triplet and the 16ths around it follow, like a band shuffling.
 */
export function applyShuffle(hits: PulseDrumHit[], notes: PulseNoteEvent[], swing8: number): void {
  if (swing8 <= 0.05) return;
  const shift = (beat: number) => {
    const inBeat = beat - Math.floor(beat);
    const pos = Math.round(inBeat * 4);
    if (Math.abs(inBeat * 4 - pos) > 0.12) return beat; // not on the 16th grid (already ornamented)
    if (pos === 2) return beat + swing8 * (2 / 3 - 0.5);
    if (pos === 1 || pos === 3) return beat + swing8 * 0.04;
    return beat;
  };
  for (const h of hits) if (h.drum !== 'kick' && h.drum !== 'subKick') h.beat = shift(h.beat);
  for (const n of notes) n.beat = shift(n.beat);
}

/** Players who answer the hook at phrase ends rather than comping. */
const ANSWER_ROLES = new Set(['trumpet', 'sax', 'woodwinds', 'violin']);

const DRUM_FOR_KEY = (key: number): { drum: PulseDrumVoice; semis: number } =>
  key <= 50 ? { drum: 'tom', semis: -5 } : key <= 57 ? { drum: 'perc', semis: -3 } : key <= 64 ? { drum: 'perc', semis: 2 } : { drum: 'rim', semis: 0 };

/**
 * The guests play. Each bar is performed by the Session Band's own performer from the song's real
 * chords, the section's energy and the kicks MEKA just played, so the bass-drum pocket, the chord
 * voicings and the guest's personality (pocket, density, ornaments) all come through.
 */
export function performGuests(opts: {
  guests: GuestMusician[];
  sections: SectionLike[];
  progression: PulseProgression;
  uniqueProgression?: PulseProgression;
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
  kicks: number[];
  seed: number;
}): { notes: PulseNoteEvent[]; hits: PulseDrumHit[] } {
  const notes: PulseNoteEvent[] = [];
  const hits: PulseDrumHit[] = [];
  if (!opts.guests.length) return { notes, hits };
  const scale = scalePitchClasses(opts.keyPc, opts.scaleId);
  const minor = scale[(opts.keyPc + 3) % 12];
  const kicksByBar = new Map<number, number[]>();
  for (const k of opts.kicks) {
    const bar = Math.floor(k / 4);
    const list = kicksByBar.get(bar) ?? [];
    list.push(k - bar * 4);
    kicksByBar.set(bar, list);
  }

  for (const g of opts.guests) {
    const perf: Performance = {
      player: g.player,
      persona: g.persona,
      // Guest answers in the breathing pockets instead of crowding the main ensemble.
      dir: { ...neutralDirection(true), density: -0.45 },
      mem: {},
    };
    for (const s of opts.sections) {
      // Fresh memory each section: a listener's private section never changes how the guest plays
      // the shared sections after it.
      perf.mem = {};
      for (let b = 0; b < s.bars; b++) {
        let gain = influenceGain(s, b);
        if (s.section === 'breakdown' && g.kind === 'melodic' && !s.isUnique) gain = 0.5; // a soft line in the breakdown
        if (gain <= 0) continue;
        const bar = s.startBar + b;
        const prog = s.isUnique && opts.uniqueProgression ? opts.uniqueProgression : opts.progression;
        const bpc = s.isUnique ? 1 : opts.barsPerChord;
        const n = Math.max(1, prog.chords.length);
        const chord = prog.chords[Math.floor(bar / bpc) % n];
        const next = prog.chords[Math.floor((bar + 1) / bpc) % n];
        const frac = b / Math.max(1, s.bars - 1);
        const frame: BarFrame = {
          bar,
          beats: 4,
          chords: [{ at: 0, beats: 4, pcs: chord.pcs }],
          next: next.pcs,
          keyPc: opts.keyPc,
          scale,
          minor,
          phrasePos: b % 4,
          phraseLen: 4,
          genre: g.genre,
          energy: Math.max(0, Math.min(1, (s.energyStart + (s.energyEnd - s.energyStart) * frac) * 0.9)),
          breakdown: s.section === 'breakdown',
          seed: opts.seed,
        };
        // Horns, reeds and strings answer the hook: they take the last bar of every 4-bar phrase
        // in the drops and grooves as their own (call and response), and lay back the rest.
        const answers = ANSWER_ROLES.has(g.player.role) && (s.section === 'drop' || s.section === 'groove') && b % 4 === 3;
        const band: BandShared = { kicks: kicksByBar.get(bar) ?? [], padding: true, ...(answers ? { soloist: g.player.id } : {}) };
        const played = playBar(perf, frame, band);
        const secStart = s.startBar * 4;
        for (const nt of played.notes) {
          // Never let negative humanize push a section's downbeat back into the preceding section.
          const beat = Math.max(secStart, bar * 4 + nt.at);
          if (beat < 0) continue;
          if (g.kind === 'percussion') {
            const d = DRUM_FOR_KEY(nt.key);
            hits.push({ beat, drum: d.drum, vel: Math.max(0.08, Math.min(1, (nt.vel / 127) * 0.72 * gain)), semis: d.semis });
          } else {
            notes.push({ beat, seat: 'guest', midi: nt.key, vel: Math.max(0.08, Math.min(1, (nt.vel / 127) * gain)), len: Math.max(0.06, nt.len) });
          }
        }
      }
    }
  }
  return { notes, hits };
}

/** One line for the credits. */
export function influenceCredit(influences: InfluenceId[], guests: GuestMusician[]): string | null {
  if (!influences.length) return null;
  const inf = `Influences: ${influences.map((i) => INFLUENCES[i].label).join(' + ')}`;
  return guests.length ? `${inf} · Sitting in: ${guests.map((g) => `${g.player.name} (${g.player.instrument})`).join(', ')}` : inf;
}

