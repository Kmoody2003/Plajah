// Melos Beats — who plays a council part. When the composer council writes a new part, the Session
// Band member who owns that role in the song's style sits down at their own seat for it: the bass in
// a funk tune is Dwayne on the GRAVIS electric, the pad in a film cue is Elena's ARCO strings, the
// comping in a gospel song is Hez on the tonewheel organ. With no style to go on the council keeps its
// own default instruments. Pure.

import { COUNCIL_INSTRUMENTS, type CouncilInstrument, type PartRole } from './composeContext';
import { playerById, resolveSeat } from '../band/roster';
import { GENRES } from '../band/styles';

export interface CouncilSeat {
  /** Session Band player id. */
  player: string;
  /** Band genre the seat was chosen for (the seat factory resolves the preset from it). */
  genre: string;
  /** The engine that seat plays. */
  instrument: CouncilInstrument;
}

const GENRE_IDS = GENRES.map((g) => g.id);
const ALIASES: [RegExp, string][] = [
  [/\bboom[- ]?bap\b/i, 'hiphop'], [/\br&b|rnb\b/i, 'soul'],
  [/\bfilm|score|trailer|epic\b/i, 'cinematic'], [/\bbossa|samba\b/i, 'bossa'], [/\bchurch|worship|praise\b/i, 'gospel'],
  [/\bedm|techno|trance|dubstep|dnb|drum (and|&|n) bass\b/i, 'house'], [/\borchestral|symphon/i, 'classical'],
];

/** The band genre a request is in: named in the producer's words, else what the band last played. */
export function councilGenre(description: string, docGenre?: string | null): string | null {
  // Spelled-apart names first, so "neo-soul" isn't read as soul.
  const text = description.toLowerCase().replace(/\bneo[- ]soul\b/g, 'neosoul').replace(/\bhip[- ]hop\b/g, 'hiphop');
  // Longest names first so "neosoul" wins over "soul".
  for (const id of [...GENRE_IDS].sort((a, b) => b.length - a.length)) if (new RegExp(`\\b${id}\\b`).test(text)) return id;
  for (const [re, id] of ALIASES) if (re.test(text)) return id;
  return docGenre && GENRE_IDS.includes(docGenre) ? docGenre : null;
}

const ANY = (id: string) => () => id;

/** Which player takes each role, by style. Fills keep the council's own textures. */
const ROLE_PLAYER: Partial<Record<PartRole, (genre: string, sung: boolean) => string | null>> = {
  bass: ANY('dwayne'),
  harmony: (g) => (['rock', 'metal', 'blues', 'country', 'funk', 'afrobeat', 'reggae'].includes(g) ? 'rosa'
    : ['gospel', 'sacred'].includes(g) ? 'hez' : 'theo'),
  pad: (g) => (['house', 'trap', 'pop', 'hiphop'].includes(g) ? 'nova' : ['gospel', 'soul'].includes(g) ? 'hez' : 'elena'),
  arp: (g) => (['bossa', 'country', 'ballad'].includes(g) ? 'rosa' : 'nova'),
  // A sung melody stays with the council's voice; an instrumental lead goes to the style's soloist.
  melody: (g, sung) => (sung ? null
    : ['jazz', 'blues', 'soul', 'neosoul', 'rock'].includes(g) ? 'lena'
      : ['funk', 'salsa', 'afrobeat'].includes(g) ? 'corny'
        : ['country', 'classical', 'cinematic', 'ballad'].includes(g) ? 'priya'
          : ['bossa'].includes(g) ? 'felix'
            : ['house', 'trap', 'pop', 'hiphop'].includes(g) ? 'nova' : null),
  'counter-melody': (g) => (['classical', 'cinematic', 'ballad'].includes(g) ? 'ingrid'
    : ['jazz', 'funk', 'salsa', 'soul'].includes(g) ? 'corny'
      : ['country', 'pop', 'gospel'].includes(g) ? 'priya' : 'felix'),
};

/** The band seat for a council role in a style, or null to keep the council's own instrument. */
export function councilSeat(role: PartRole, genre: string | null, sung: boolean): CouncilSeat | null {
  if (!genre) return null;
  const id = ROLE_PLAYER[role]?.(genre, sung);
  const player = id ? playerById(id) : undefined;
  const seat = player ? resolveSeat(player, genre) : null;
  if (!player || !seat) return null;
  // A LYRA preset reached from another seat type plays on LYRA (same rule as the seat factory).
  const instrument = seat.preset.startsWith('lyra-') ? 'lyra' : seat.type;
  if (!(COUNCIL_INSTRUMENTS as readonly string[]).includes(instrument)) return null;
  return { player: player.id, genre, instrument: instrument as CouncilInstrument };
}
