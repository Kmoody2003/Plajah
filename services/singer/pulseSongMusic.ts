// The music each Pulse seed song is sung over: tempo, key, the chords under each section and which
// of Vesper's voices sings it. The vocal is rendered once against these; every airing builds a new
// band (drums, bass, sound, arrangement, counter-lines) around the same harmony, because a song's
// chords are part of the song. Browser-safe.

import type { VoiceId } from './voices';

export type DanceSection = 'verse' | 'chorus' | 'bridge';

export interface PulseSongMusic {
  bpm: number;
  keyPc: number;
  mode: 'major' | 'minor';
  voice: VoiceId;
  /** Bars per sung line (2 for house tempos, 4 for drum & bass sung half-time). */
  barsPerLine: number;
  /** Jazz-style Roman charts, one bar per `|` (services/jazz/harmony.ts parseChart). */
  charts: Record<DanceSection, string>;
}

const FAMILY = {
  // minor, plain triads: the emotive anthem shape
  M1: { verse: 'i | i | bVI | bVI | bIII | bIII | bVII | bVII', chorus: 'bVI | bVII | i | i | bVI | bVII | iv | V7', bridge: 'iv | iv | bVI | bVI | bIII | bIII | V7 | V7' },
  // minor sevenths: deep house, garage
  M2: { verse: 'i7 | i7 | iv7 | iv7 | i7 | i7 | bVII | bVII', chorus: 'bVImaj7 | bVImaj7 | bVII | bVII | i7 | i7 | v7 | v7', bridge: 'bIIImaj7 | bIIImaj7 | bVII | bVII | bVImaj7 | bVImaj7 | V7 | V7' },
  // modal and dark: techno, dub
  M3: { verse: 'i | i | i | i | bVII | bVII | bVI | bVI', chorus: 'i | bVII | bVI | bVII | i | bVII | bVI | V7', bridge: 'bII | bII | i | i | bII | bII | V7 | V7' },
  // major, plain: uplifting
  J1: { verse: 'I | I | V | V | vi | vi | IV | IV', chorus: 'IV | V | vi | vi | IV | V | I | I', bridge: 'vi | vi | IV | IV | ii | ii | V | V' },
  // major sevenths: soulful, French, liquid
  J2: { verse: 'Imaj7 | Imaj7 | vi7 | vi7 | ii7 | ii7 | V7 | V7', chorus: 'IVmaj7 | IVmaj7 | iii7 | vi7 | ii7 | ii7 | V7 | V7', bridge: 'vi7 | vi7 | iii7 | iii7 | IVmaj7 | IVmaj7 | V7 | V7' },
} as const;

const m = (bpm: number, keyPc: number, fam: keyof typeof FAMILY, voice: VoiceId = 'vesper-day', barsPerLine = 2): PulseSongMusic => ({
  bpm, keyPc, mode: fam.startsWith('M') ? 'minor' : 'major', voice, barsPerLine, charts: { ...FAMILY[fam] },
});

export const PULSE_SONG_MUSIC: Record<string, PulseSongMusic> = {
  'ps-hold-the-light': m(122, 9, 'M2'),
  'ps-sunrise-on-the-water': m(136, 2, 'J1'),
  'ps-neon-prayer': m(124, 6, 'M3'),
  'ps-gold-dust': m(122, 7, 'M1'),
  'ps-afterglow-avenue': m(120, 10, 'J2'),
  'ps-satellite-heart': m(150, 5, 'J1'),
  'ps-runaway-morning': m(132, 1, 'M2'),
  'ps-paper-planes': m(120, 4, 'M1'),
  'ps-fever-tide': m(126, 2, 'M3'),
  'ps-lighthouse': m(138, 0, 'M1'),
  'ps-midnight-market': m(116, 11, 'M2'),
  'ps-echoes-in-blue': m(120, 5, 'M3', 'vesper-smoke'),
  'ps-rooftop-summer': m(124, 9, 'J1'),
  'ps-signal-fire': m(128, 7, 'J1'),
  'ps-slow-motion-city': m(110, 3, 'J2', 'vesper-smoke'),
  'ps-aurora-line': m(134, 8, 'M1'),
  'ps-weightless': m(174, 4, 'J2', 'vesper-day', 4),
  'ps-kingdom-of-strangers': m(124, 0, 'M3', 'vesper-smoke'),
  'ps-daylight-saving': m(130, 6, 'J2'),
  'ps-open-road-hymn': m(126, 0, 'J1'),
};

/** The Pulse styles a song's genre can air in (first = home). Any 4/4 style at a near tempo works. */
export const GENRE_TO_STYLES: Record<string, string[]> = {
  'deep-house': ['deep-house', 'tokyo-deep', 'organic-house'],
  trance: ['trance', 'vyra-melodic'],
  'melodic-trance': ['trance', 'vyra-melodic'],
  'melodic-techno': ['melodic-techno', 'vyra-melodic'],
  'afro-house': ['afro-house', 'organic-house'],
  'french-house': ['french-house', 'piano-house'],
  'future-bass': ['future-bass'],
  'uk-garage': ['uk-garage'],
  'melodic-house': ['deep-house', 'melodic-techno'],
  'tech-house': ['tech-house', 'latin-house'],
  'organic-house': ['organic-house', 'afro-house'],
  'dub-techno': ['melodic-techno', 'deep-house'],
  'future-house': ['piano-house', 'tech-house'],
  progressive: ['trance', 'melodic-techno'],
  'chill-house': ['tokyo-deep', 'deep-house'],
  'liquid-dnb': ['liquid-dnb'],
};

/** Where each section sits in the rendered stem: sung once each, two bars of air between. */
export function stemLayout(music: PulseSongMusic, order: DanceSection[] = ['verse', 'chorus', 'verse', 'bridge']) {
  const bars = 4 * music.barsPerLine;
  const barSec = (4 * 60) / music.bpm;
  return order.map((section, i) => ({ section, index: i, startBar: i * (bars + 2), bars, startSec: i * (bars + 2) * barSec, durSec: bars * barSec }));
}
