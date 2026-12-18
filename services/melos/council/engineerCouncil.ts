// The Engineer Council: ten recording and mix engineers, one per tradition. Each seat is an
// ORIGINAL persona. Their craft comes from the documented practice of a genre and an era, not
// from any one real engineer, so no real person is named or imitated anywhere in this file.
//
// A seat is words (philosophy, habits, what they avoid) plus `style`: the numbers
// fx/recordingChains.ts reads to build that engineer's signal chain for an instrument. That
// covers which mic, how far, what pattern, a second mic, the room, the preamp, the EQ, the
// compressor and whether it goes to tape. Pure and deterministic, so no AI key is needed.

export type EngineerSpecialty =
  | 'vintage-analog' | 'modern-digital' | 'edm' | 'classical' | 'jazz'
  | 'rock' | 'hip-hop' | 'rnb' | 'country' | 'world-folk';

/** How a seat builds a chain. Mic indices = MIC_MODELS (fx/micModels.ts). */
export interface EngineerStyle {
  /** Main mic by source family (falls back to `anyMic`). */
  mics: Partial<Record<SourceFamily, number>>;
  anyMic: number;
  /** Multiplies the source's starting distance: < 1 closer, > 1 further back. */
  distance: number;
  /** Polar pattern index for multi-pattern mics (MIC_PATTERNS). */
  pattern: number;
  /** Far / room mic (−1 = none), its distance in m, and the close↔far blend. */
  farMic: number; farDist: number; blend: number;
  /** Room liveness 0 (dead booth) … 1 (hall). */
  room: number;
  /** Time-align the far mic to the close one. */
  align: boolean;
  /** Mic preamp (MIC_PREAMPS) and how hard it is driven. */
  pre: number; preDrive: number;
  /** The channel EQ they reach for. */
  eq: 'ferrostrip' | 'wexford' | 'programeq' | 'eq' | 'none';
  /** The compressor they reach for, and how hard (0 … 1). */
  comp: 'fetcomp' | 'optocomp' | 'ferrobus' | 'comp' | 'none';
  compAmount: number;
  /** Print to tape on the way in (speed index, record level dB) or not. */
  tape: { speed: number; level: number; formula: number } | null;
}

export type SourceFamily = 'vocal' | 'guitar' | 'keys' | 'strings' | 'bass' | 'drums' | 'perc' | 'brass' | 'woodwind' | 'ensemble' | 'amp' | 'world';

export interface EngineerSeat {
  id: string;
  name: string;
  title: string;
  specialty: EngineerSpecialty;
  philosophy: string;
  habits: string[];
  avoids: string[];
  /** How this engineer talks, for the AI path and the notes. */
  voice: string;
  style: EngineerStyle;
}

// Mic indices (micModels.ts): 0 Tube Velvet, 1 Tube Silk, 2 FET Studio, 3 Tube Bright, 4 FET Multi,
// 5 SDC Pencil, 6 Dyn Snare/Amp, 7 Dyn Broadcast, 8 Dyn Tom/Guitar, 9 Dyn Variable-D,
// 10 Ribbon Vintage, 11 Ribbon Modern, 12 Dyn Kick, 13 Omni Measurement.

export const ENGINEER_SEATS: EngineerSeat[] = [
  {
    id: 'mae-halloran', name: 'Mae Halloran', title: 'The Valve Room', specialty: 'vintage-analog',
    philosophy: 'Get it right at the mic and commit it to tape. A good room, a great tube mic, the console driven just into colour, and a 2-inch machine at 15 ips do most of the mixing for you.',
    habits: ['Moves the mic before touching an EQ', 'Hits tape a few dB hot for the glue', 'Leans on a ribbon for anything bright', 'Leaves the room mic up more than you expect'],
    avoids: ['Fixing it in the mix', 'Gating natural room sound', 'Fast digital limiting on the way in'],
    voice: 'Warm, unhurried, tells you what the room is doing.',
    style: {
      mics: { vocal: 0, guitar: 10, keys: 1, strings: 10, bass: 0, drums: 8, perc: 10, brass: 10, woodwind: 1, ensemble: 1, amp: 6, world: 10 },
      anyMic: 0, distance: 1.2, pattern: 2, farMic: 10, farDist: 3.5, blend: 0.3, room: 0.55, align: false,
      pre: 2, preDrive: 0.45, eq: 'wexford', comp: 'optocomp', compAmount: 0.45,
      tape: { speed: 1, level: 3, formula: 1 },
    },
  },
  {
    id: 'jonah-pike', name: 'Jonah Pike', title: 'The Clean Line', specialty: 'modern-digital',
    philosophy: 'Capture it clean and close, keep every option open, and shape it later with precision. Transparent pre, a flat FET condenser, surgical EQ, and no colour you cannot undo.',
    habits: ['Records a dry close mic and a separate room track', 'Cuts before boosting', 'Time-aligns every multi-mic source', 'Leaves 12 dB of headroom'],
    avoids: ['Printing compression on the way in', 'Tape hiss', 'Mystery boxes in the chain'],
    voice: 'Precise and technical, quotes numbers.',
    style: {
      mics: { vocal: 2, guitar: 5, keys: 4, strings: 5, bass: 2, drums: 6, perc: 5, brass: 4, woodwind: 5, ensemble: 13, amp: 6, world: 5 },
      anyMic: 2, distance: 0.9, pattern: 2, farMic: 4, farDist: 2.5, blend: 0.15, room: 0.25, align: true,
      pre: 0, preDrive: 0.1, eq: 'eq', comp: 'comp', compAmount: 0.25, tape: null,
    },
  },
  {
    id: 'koa-vasquez', name: 'Koa Vasquez', title: 'The Club Signal', specialty: 'edm',
    philosophy: 'In a club, the real instrument has to sit in a synthetic world. Mic it tight in a dead room, crush it with intent, and let the sound design do the space.',
    habits: ['Dead room, close mic, no spill', 'Tight 280–360 ms club/808 kick with 95–135 Hz chest knock and 3.2 kHz click so separate mono sub stays surgical', 'High-pass everything that is not kick or bass (lush cinema strings >= 220 Hz, wide >= 85%)', 'Keeps handclaps, laughing rimshots, congas, booming toms and plucked oud dead-dry (<8% verb) in front of wide flared-bell brass stabs (+3 dB @ 2.8 kHz) and strings', 'Carves 1/2–2 beat dead-air silence pockets before drops so mono sub returns hit twice as hard'],
    avoids: ['Natural reverb on the way in', 'Low-end mud from proximity', 'Dynamic range that fights the sidechain'],
    voice: 'Fast, energetic, talks in drops and impact.',
    style: {
      mics: { vocal: 3, guitar: 5, keys: 2, strings: 5, bass: 9, drums: 6, perc: 5, brass: 6, woodwind: 5, ensemble: 4, amp: 6, world: 5 },
      anyMic: 2, distance: 0.6, pattern: 4, farMic: -1, farDist: 2, blend: 0, room: 0.05, align: true,
      pre: 3, preDrive: 0.4, eq: 'ferrostrip', comp: 'fetcomp', compAmount: 0.85, tape: null,
    },
  },
  {
    id: 'ilse-marchetti', name: 'Ilse Marchetti', title: 'The Concert Hall', specialty: 'classical',
    philosophy: 'The hall is the instrument. A spaced pair of omnis at the right height and distance is the recording; spot mics only support it, and nothing should be audibly compressed.',
    habits: ['Starts from a main pair at the conductor', 'Spot mics low in the blend and time-aligned', 'Omni wherever the room allows', 'Rides gain by hand instead of compressing'],
    avoids: ['Close-miking a violin from above the bridge', 'Proximity bass', 'Audible compression or tape colour'],
    voice: 'Measured and exacting, speaks about balance and depth.',
    style: {
      mics: { vocal: 13, guitar: 13, keys: 13, strings: 13, bass: 13, drums: 13, perc: 13, brass: 13, woodwind: 13, ensemble: 13, amp: 4, world: 13 },
      anyMic: 13, distance: 3.0, pattern: 0, farMic: 13, farDist: 6, blend: 0.45, room: 0.85, align: true,
      pre: 0, preDrive: 0.05, eq: 'none', comp: 'none', compAmount: 0, tape: null,
    },
  },
  {
    id: 'calvin-boyd', name: 'Calvin Boyd', title: 'The Small Room Swing', specialty: 'jazz',
    philosophy: 'A band in a room, with the bleed as part of the sound. Ribbons and tubes, mics at a polite distance, a touch of opto, and tape at 15 so the cymbals stay soft.',
    habits: ['Ribbon on horns and upright bass (preserving 130–380 Hz woody knock for noir verses and breakdowns)', 'One overhead and a kick mic for the kit', 'Lets bleed glue the band', 'Barely compresses, only to tame peaks', 'Holds solo muted trumpet warm and smoky behind the beat'],
    avoids: ['Gating', 'Hyped top end', 'Separating musicians who play together'],
    voice: 'Relaxed, talks about the players and the feel.',
    style: {
      mics: { vocal: 0, guitar: 10, keys: 1, strings: 10, bass: 0, drums: 11, perc: 10, brass: 10, woodwind: 10, ensemble: 10, amp: 11, world: 10 },
      anyMic: 10, distance: 1.4, pattern: 2, farMic: 1, farDist: 3, blend: 0.35, room: 0.5, align: false,
      pre: 1, preDrive: 0.3, eq: 'programeq', comp: 'optocomp', compAmount: 0.3,
      tape: { speed: 1, level: 0, formula: 1 },
    },
  },
  {
    id: 'dex-calloway', name: 'Dex Calloway', title: 'The Big Room', specialty: 'rock',
    philosophy: 'Close dynamics for punch, a big room for size, and a console pushed hard. Make the drums huge and the guitars a wall, then glue it all on the bus.',
    habits: ['Dynamic close, condenser room, blend for size', 'FET on the room mics, slammed', 'Console pre driven into colour', 'Tape at 30 for punch'],
    avoids: ['Polite drum sounds', 'Thin guitars from too much distance', 'Over-tidy editing'],
    voice: 'Loud, decisive, talks about size and attitude.',
    style: {
      mics: { vocal: 7, guitar: 5, keys: 2, strings: 2, bass: 9, drums: 6, perc: 6, brass: 6, woodwind: 2, ensemble: 4, amp: 6, world: 2 },
      anyMic: 6, distance: 0.7, pattern: 2, farMic: 4, farDist: 4, blend: 0.3, room: 0.65, align: false,
      pre: 3, preDrive: 0.6, eq: 'ferrostrip', comp: 'fetcomp', compAmount: 0.65,
      tape: { speed: 2, level: 4, formula: 2 },
    },
  },
  {
    id: 'nia-rourke', name: 'Nia Rourke', title: 'The Boom Booth', specialty: 'hip-hop',
    philosophy: 'The vocal is the record. Close, dense and forward, with a pre that adds weight, FET into opto so it never moves, and enough colour that it sounds like a record, not a demo.',
    habits: ['Vocal 10–15 cm, cardioid, pop filter', 'FET then opto in series', 'Tight punchy kick ducking a dead-center mono portamento 808 sub with warm 2nd-harmonic tube edge (95–240 Hz)', 'Bouncing stereo handclaps and dry rimshots upfront against wide 8-player brass section stabs and lush pre-chorus strings'],
    avoids: ['Room sound on vocals', 'Sibilance', 'Dynamic vocals that fall behind the beat'],
    voice: 'Direct and confident, talks about presence and bounce.',
    style: {
      mics: { vocal: 7, guitar: 5, keys: 2, strings: 2, bass: 9, drums: 12, perc: 6, brass: 6, woodwind: 2, ensemble: 2, amp: 6, world: 5 },
      anyMic: 2, distance: 0.7, pattern: 2, farMic: -1, farDist: 2, blend: 0, room: 0.1, align: true,
      pre: 2, preDrive: 0.5, eq: 'wexford', comp: 'fetcomp', compAmount: 0.7,
      tape: { speed: 1, level: 5, formula: 0 },
    },
  },
  {
    id: 'simone-achebe', name: 'Simone Achebe', title: 'The Velvet Lane', specialty: 'rnb',
    philosophy: 'Intimacy first. A silky tube condenser close enough to hear the breath, a smooth opto, a sweet top end from the program EQ, and nothing harsh anywhere.',
    habits: ['Tube LDC at pop distance for every sultry vocal whisper and scarred post-grunge belt', 'Opto for the whole phrase, not the syllable', 'Program EQ air on vocals, lush strings and keys', 'Warm, close keys and woody upright bass that hands off cleanly to mono sub on club drops'],
    avoids: ['Harsh 3–5 kHz', 'Clipped, fast compression on vocals', 'Big rooms'],
    voice: 'Soft-spoken and exact, talks about breath and warmth.',
    style: {
      mics: { vocal: 0, guitar: 1, keys: 1, strings: 1, bass: 0, drums: 8, perc: 5, brass: 10, woodwind: 1, ensemble: 1, amp: 11, world: 1 },
      anyMic: 0, distance: 0.85, pattern: 2, farMic: -1, farDist: 2, blend: 0, room: 0.2, align: true,
      pre: 1, preDrive: 0.35, eq: 'programeq', comp: 'optocomp', compAmount: 0.55,
      tape: { speed: 2, level: 0, formula: 0 },
    },
  },
  {
    id: 'wade-tillman', name: 'Wade Tillman', title: 'The Front Porch', specialty: 'country',
    philosophy: 'Acoustic instruments should sound like the wood they are made of. Small-diaphragm pairs on guitars, a tube mic on the voice, a class-A pre, and gentle leveling so the story is clear.',
    habits: ['SDC at the 12th fret plus a body mic', 'Vocal forward and natural', 'Fiddle and steel miked from a little back', 'Gentle tape at 15'],
    avoids: ['Boomy soundhole miking', 'Over-compressed acoustic strumming', 'Effects that hide the lyric'],
    voice: 'Plainspoken, talks about the song and the wood.',
    style: {
      mics: { vocal: 3, guitar: 5, keys: 1, strings: 5, bass: 0, drums: 4, perc: 5, brass: 10, woodwind: 5, ensemble: 4, amp: 6, world: 5 },
      anyMic: 5, distance: 1.0, pattern: 2, farMic: 4, farDist: 1.5, blend: 0.25, room: 0.35, align: true,
      pre: 2, preDrive: 0.35, eq: 'wexford', comp: 'optocomp', compAmount: 0.35,
      tape: { speed: 1, level: 0, formula: 0 },
    },
  },
  {
    id: 'amara-ndiaye', name: 'Amara Ndiaye', title: 'The Open Field', specialty: 'world-folk',
    philosophy: 'Every tradition has its own idea of a good sound. Find where the instrument really speaks, record the players where they are comfortable, and keep the air around them.',
    habits: ['Listens around the instrument before placing anything', 'Ribbon or omni for natural tone', 'Records the ensemble together, in a circle', 'Keeps the hand, oud pluck and breath sounds dry and forward against wide orchestral halls'],
    avoids: ['Imposing pop-production EQ', 'Close-miking that loses the instrument’s body', 'Quantising the feel away'],
    voice: 'Curious and respectful, asks about the tradition first.',
    style: {
      mics: { vocal: 10, guitar: 13, keys: 13, strings: 10, bass: 10, drums: 13, perc: 11, brass: 10, woodwind: 13, ensemble: 13, amp: 11, world: 10 },
      anyMic: 13, distance: 1.6, pattern: 1, farMic: 13, farDist: 3, blend: 0.35, room: 0.5, align: true,
      pre: 0, preDrive: 0.15, eq: 'programeq', comp: 'none', compAmount: 0, tape: null,
    },
  },
];

export const engineerById = (id: string): EngineerSeat | undefined => ENGINEER_SEATS.find((s) => s.id === id);

export const SPECIALTY_LABEL: Record<EngineerSpecialty, string> = {
  'vintage-analog': 'Vintage analog', 'modern-digital': 'Modern digital', edm: 'EDM / electronic',
  classical: 'Classical', jazz: 'Jazz', rock: 'Rock', 'hip-hop': 'Hip-hop', rnb: 'R&B',
  country: 'Country', 'world-folk': 'World & folk',
};
