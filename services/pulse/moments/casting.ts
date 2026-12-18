// Pulse 8.3 — who plays the listener's "only yours" moment.
//
// The old pool was ten soloists, and a screen's own "signature" voice won 55 % of the time, so one
// device heard the same harp arpeggio in five songs out of eight. Here every moment form asks for
// a ROLE (a singing lead, mallets, a choir…), and the voice is drawn from a ranked repertoire for
// that role: tier 1 are the best patches in the banks (curated by ear-led description and checked by
// the render probe in labs/pulse/momentProbe.ts, run in the pulse lab), tier 2 widen the palette. A voice this
// screen heard in its last few moments is skipped, and now and then a Discovery (discoveries.ts),
// a new sound designed for the channel, takes the chair.
//
// Ranges are the comfortable sounding range of the real instrument (MIDI), so a solo never sits in
// a register the patch was not built for.

import type { SeatRecipe } from '../styles';
import { DISCOVERIES } from './discoveries';

export type MomentRole =
  | 'lyrical'   // singing solo lines: horns, reeds, strings, synth leads, the singing guitar
  | 'keys'      // piano, electric piano, celesta
  | 'mallet'    // marimba, bells, kalimba, temple bowls, glass
  | 'pluck'     // harp, arps, plucked synths, the clean guitar
  | 'pad'       // slow swells and drones
  | 'choir'     // voices
  | 'brass'     // chorale brass and string sections
  | 'bassLead'  // a bass that takes the solo
  | 'glitch';   // chopped, stuttering digital voices

/** Which records a voice belongs on: club (electronic), band (played) or any. */
export type MomentFit = 'club' | 'band' | 'any';

export interface MomentVoice {
  recipe: SeatRecipe;
  role: MomentRole;
  /** 1 = the best patches in the banks, 2 = good, widens the palette. */
  tier: 1 | 2;
  /** Sounding range [lo, hi] in MIDI. */
  range: [number, number];
  fit: MomentFit;
  /** A new sound designed for the channel (discoveries.ts), credited as a discovery on air. */
  discovery?: boolean;
}

const SEND: Record<MomentRole, Pick<SeatRecipe, 'level' | 'verbSend' | 'delaySend' | 'sidechain'>> = {
  lyrical: { level: 0.68, verbSend: 0.46, delaySend: 0.32, sidechain: 0.18 },
  keys: { level: 0.66, verbSend: 0.42, delaySend: 0.26, sidechain: 0.2 },
  mallet: { level: 0.64, verbSend: 0.5, delaySend: 0.38, sidechain: 0.22 },
  pluck: { level: 0.62, verbSend: 0.42, delaySend: 0.4, sidechain: 0.24 },
  pad: { level: 0.66, verbSend: 0.6, delaySend: 0.2, sidechain: 0.26 },
  choir: { level: 0.7, verbSend: 0.6, delaySend: 0.22, sidechain: 0.22 },
  brass: { level: 0.66, verbSend: 0.5, delaySend: 0.18, sidechain: 0.2 },
  bassLead: { level: 0.82, verbSend: 0.22, delaySend: 0.18, sidechain: 0.3 },
  glitch: { level: 0.6, verbSend: 0.34, delaySend: 0.42, sidechain: 0.3 },
};

const LYRA_UPRIGHT: SeatRecipe = { engine: 'lyra', preset: 'lyra-upright', credit: 'LYRA (Upright Bass)', ...SEND.bassLead };

function v(
  role: MomentRole,
  tier: 1 | 2,
  engine: SeatRecipe['engine'],
  preset: string,
  credit: string,
  range: [number, number],
  fit: MomentFit = 'any',
  extra: Partial<SeatRecipe> = {},
): MomentVoice {
  return { role, tier, range, fit, recipe: { engine, preset, credit, ...SEND[role], ...extra } };
}

// Fallbacks for the engines a build may not carry (FULGUR, GRAVIS, KLASMA): the seat plays these.
const fbLead = (preset: string, credit: string): SeatRecipe => ({ engine: 'lyra', preset, credit, ...SEND.lyrical });

/** The ranked repertoire. Order inside a role does not matter; tier and fit do. */
export const MOMENT_VOICES: MomentVoice[] = [
  // ── singing leads ─────────────────────────────────────────────────────────────────────────────
  v('lyrical', 1, 'aulos', 'aulos-tenor-sax-noir', 'AULOS (Noir Jazz Tenor Sax)', [49, 77]),
  v('lyrical', 1, 'aulos', 'aulos-alto-sax-soul', 'AULOS (Soul / R&B Alto Sax)', [58, 86]),
  v('lyrical', 1, 'aulos', 'aulos-bari-sax-funk', 'AULOS (Baritone Sax Funk)', [41, 69], 'band'),
  v('lyrical', 1, 'aulos', 'aulos-trap-breath-flute', 'AULOS (Trap Breath Flute)', [60, 88]),
  v('lyrical', 1, 'aulos', 'aulos-alto-flute-cinema', 'AULOS (Cinema Alto Flute)', [55, 84]),
  v('lyrical', 1, 'cornu', 'cornu-miles-harmon-trumpet', 'CORNU (Noir Harmon Trumpet)', [58, 82]),
  v('lyrical', 1, 'cornu', 'cornu-flugelhorn-ballad', 'CORNU (Velvet Jazz Flugelhorn)', [55, 79]),
  v('lyrical', 1, 'arco', 'arco-solo-cello-expressive', 'ARCO (Expressive Solo Cello)', [45, 74]),
  v('lyrical', 1, 'arco', 'arco-solo-violin', 'ARCO (Intimate Solo Violin)', [60, 91]),
  v('lyrical', 1, 'tonos', 'tonos-erhu-singing', 'TONOS (Singing Bowed Erhu)', [57, 86]),
  v('lyrical', 1, 'lyra', 'lyra-alto-smooth-jazz', 'LYRA (Velvet Alto Sax)', [61, 86]),
  v('lyrical', 1, 'lyra', 'lyra-rnb-midnight-sax', 'LYRA (Midnight Velvet Sax)', [58, 84]),
  v('lyrical', 1, 'lyra', 'lyra-mark-vi-jazz-tenor', 'LYRA (Mark VI Tenor)', [49, 77], 'band'),
  v('lyrical', 1, 'lyra', 'lyra-alto-flute-haunting', 'LYRA (Silver Alto Flute)', [60, 86]),
  v('lyrical', 1, 'lyra', 'lyra-flugelhorn-velvet-ballad', 'LYRA (Velvet Flugelhorn)', [55, 79]),
  v('lyrical', 1, 'lyra', 'lyra-miles-59-harmon', 'LYRA (Harmon Mute Trumpet)', [58, 82]),
  v('lyrical', 1, 'lyra', 'lyra-1734-guarneri-cello', 'LYRA (Guarneri Cello)', [48, 74]),
  v('lyrical', 1, 'lyra', 'lyra-1715-cremona-titian', 'LYRA (Cremona Violin)', [62, 91]),
  v('lyrical', 1, 'volta', 'volta-blade-runner-cs80', 'VOLTA (CS-80 Brass Lead)', [55, 84], 'club'),
  v('lyrical', 1, 'klasma', 'lead-vowel-sing', 'KLASMA (Singing Vowel Lead)', [60, 84], 'club', { fallback: fbLead('lyra-alto-flute-subtone', 'LYRA (Subtone Alto Flute)') }),
  v('lyrical', 1, 'fulgur', 'lead-singing-neck', 'FULGUR (Singing Neck Lead)', [55, 86], 'any', { fallback: fbLead('lyra-arena-shred-lead', 'LYRA (Arena Lead Guitar)') }),
  v('lyrical', 2, 'lyra', 'lyra-flute-silver-orchestral', 'LYRA (Concert Silver Flute)', [62, 91]),
  v('lyrical', 2, 'lyra', 'lyra-oboe-pastoral-solo', 'LYRA (Pastoral Oboe)', [60, 86]),
  v('lyrical', 2, 'lyra', 'lyra-english-horn-chamber', 'LYRA (Chamber English Horn)', [53, 79]),
  v('lyrical', 2, 'lyra', 'lyra-clarinet-chalumeau-warm', 'LYRA (Chalumeau Clarinet)', [52, 82]),
  v('lyrical', 2, 'lyra', 'lyra-trumpet-cup-ballad', 'LYRA (Cup Mute Trumpet)', [58, 82]),
  v('lyrical', 2, 'aura', 'aura-vangelis-spiral-77', 'AURA (Spiral 77 Lead)', [55, 84], 'club'),
  v('lyrical', 2, 'aura', 'aura-odyssey-duolead', 'AURA (Odyssey Duo Lead)', [55, 84], 'club'),
  v('lyrical', 2, 'volta', 'volta-prog-rock-moog-solo', 'VOLTA (Prog Moog Solo)', [52, 82]),
  v('lyrical', 2, 'klasma', 'lead-sine-whistle', 'KLASMA (Whistle Lead)', [64, 88], 'club', { fallback: fbLead('lyra-piccolo-airy', 'LYRA (Airy Piccolo)') }),
  v('lyrical', 2, 'fulgur', 'blues-texas-single', 'FULGUR (Texas Single Coil)', [52, 84], 'band', { fallback: fbLead('lyra-texas-blues-srv', 'LYRA (Texas Blues Guitar)') }),
  v('lyrical', 2, 'fulgur', 'jazz-semi-warm', 'FULGUR (Warm Semi-Hollow)', [50, 80], 'band', { fallback: fbLead('lyra-jazz-hollow-archtop', 'LYRA (Hollow Archtop)') }),

  // ── keys ──────────────────────────────────────────────────────────────────────────────────────
  v('keys', 1, 'clavis', 'fazioli-f308', 'CLAVIS (Fazioli F308 Grand)', [48, 88]),
  v('keys', 1, 'clavis', 'jazz-club-grand', 'CLAVIS (Midnight Jazz Grand)', [48, 88]),
  v('keys', 1, 'clavis', 'b3-soul-rnb-c3', 'CLAVIS (Hammond C3 Neo-Soul)', [48, 84]),
  v('keys', 1, 'clavis', 'b3-gospel-full', 'CLAVIS (Hammond B3 Gospel)', [48, 84]),
  v('keys', 1, 'clavis', 'orchestral-celesta', 'CLAVIS (Orchestral Celesta)', [60, 93]),
  v('keys', 1, 'elektra', 'rhodes-73-suitcase', "ELEKTRA ('73 Suitcase Autopan)", [48, 84]),
  v('keys', 1, 'elektra', 'rhodes-dyno-neosoul', 'ELEKTRA (Dyno Neo-Soul Rhodes)', [48, 84]),
  v('keys', 1, 'elektra', 'wurli-200a-soul', 'ELEKTRA (Wurlitzer 200A Bark)', [48, 84]),
  v('keys', 1, 'elektra', 'clavinet-d6-autowah', 'ELEKTRA (Clavinet D6 Auto-Wah)', [48, 84]),
  v('keys', 1, 'lyra', 'lyra-1926-steinway-hall', 'LYRA (1926 Hall Grand)', [48, 88]),
  v('keys', 1, 'lyra', 'lyra-nordic-cinematic-felt', 'LYRA (Nordic Felt Piano)', [48, 86]),
  v('keys', 1, 'lyra', 'lyra-73-neosoul-suitcase', 'LYRA (73 Suitcase EP)', [48, 84]),
  v('keys', 1, 'vela', 'vela-rnb-neosoul-celesta', 'VELA (Neo-Soul Celesta)', [60, 93]),
  v('keys', 2, 'lyra', 'lyra-tine-dyno-80s', 'LYRA (80s Dyno EP)', [48, 84]),
  v('keys', 2, 'lyra', 'lyra-rnb-chorus-rhodes', 'LYRA (Chorus Rhodes)', [48, 84]),
  v('keys', 2, 'aura', 'aura-cp70-electric-grand-78', 'AURA (CP-70 Electric Grand)', [48, 86]),
  v('keys', 2, 'volta', 'volta-modern-rnb-glitter-keys', 'VOLTA (Glitter Keys)', [55, 88], 'club'),
  v('keys', 2, 'vela', 'vela-edm-future-crystal-keys', 'VELA (Future Crystal Keys)', [55, 88], 'club'),

  // ── mallets & bells ───────────────────────────────────────────────────────────────────────────
  v('mallet', 1, 'vela', 'rosewood-marimba-arch', 'VELA (Rosewood Marimba)', [48, 84]),
  v('mallet', 1, 'vela', 'kyoto-temple-rin', 'VELA (Kyoto Temple Rin)', [60, 88]),
  v('mallet', 1, 'vela', 'javanese-bonang-kettle', 'VELA (Javanese Bonang)', [55, 84]),
  v('mallet', 1, 'vela', 'vela-arp-kalimba-organic', 'VELA (Organic Kalimba)', [55, 86]),
  v('mallet', 1, 'vela', 'cristal-baschet', 'VELA (Cristal Baschet)', [55, 86]),
  v('mallet', 1, 'vela', 'koto-bamboo-bridge', 'VELA (Bamboo Koto)', [52, 84]),
  v('mallet', 2, 'vela', 'steelpan-island-harmonics', 'VELA (Steelpan)', [55, 86]),
  v('mallet', 2, 'vela', 'glass-harmonica-spin', 'VELA (Glass Harmonica)', [60, 91]),
  v('mallet', 2, 'vela', 'bowed-vibraphone-halo', 'VELA (Bowed Vibraphone)', [53, 89]),
  v('mallet', 2, 'vela', 'himalayan-bronze', 'VELA (Himalayan Bronze)', [55, 84]),
  v('mallet', 2, 'klasma', 'arp-sparkle-bells', 'KLASMA (Sparkle Bells)', [64, 92], 'club', { fallback: { engine: 'vela', preset: 'vela-arp-future-chime', credit: 'VELA (Future Chime)', ...SEND.mallet } }),

  // ── plucks & arps ─────────────────────────────────────────────────────────────────────────────
  v('pluck', 1, 'tonos', 'tonos-aleppo-walnut-oud', 'TONOS (1920 Aleppo Walnut Oud)', [48, 81]),
  v('pluck', 1, 'tonos', 'tonos-miraj-1948-sitar', 'TONOS (1948 Miraj Master Sitar)', [48, 84]),
  v('pluck', 1, 'tonos', 'tonos-mande-griot-kora', 'TONOS (Old Griot Kora)', [48, 86]),
  v('pluck', 1, 'tonos', 'tonos-suzhou-heritage-guzheng', 'TONOS (Suzhou Rosewood Guzheng)', [50, 88]),
  v('pluck', 1, 'tonos', 'tonos-srinagar-walnut-santoor', 'TONOS (Kashmiri Walnut Santoor)', [52, 88]),
  v('pluck', 1, 'tonos', 'tonos-fukuyama-kiri-koto', 'TONOS (Fukuyama Yaki-Sugi Koto)', [50, 84]),
  v('pluck', 1, 'volta', 'volta-buchla-pluck', 'VOLTA (Buchla 259 Wavefold)', [52, 86], 'club'),
  v('pluck', 1, 'aura', 'aura-phaedra-seq-74', 'AURA (Phaedra Sequence)', [48, 84], 'club'),
  v('pluck', 1, 'volta', 'volta-arp-neosoul-lush-harp', 'VOLTA (Lush Neo-Soul Harp)', [52, 88]),
  v('pluck', 1, 'klasma', 'arp-liquid-roll', 'KLASMA (Liquid Roll)', [55, 86], 'club', { fallback: { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (Prog House Pluck)', ...SEND.pluck } }),
  v('pluck', 1, 'lyra', 'lyra-orchestral-pedal-harp', 'LYRA (Grand Pedal Harp)', [43, 91]),
  v('pluck', 1, 'fulgur', 'clean-arpeggio-shimmer', 'FULGUR (Shimmer Clean Guitar)', [52, 84], 'any', { fallback: { engine: 'lyra', preset: 'lyra-12string-sparkle', credit: 'LYRA (12-String Sparkle)', ...SEND.pluck } }),
  v('pluck', 1, 'aura', 'aura-equinoxe-perc-78', 'AURA (Equinoxe Percussion)', [52, 86], 'club'),
  v('pluck', 2, 'aura', 'aura-arp-stranger-ostinato', 'AURA (Ostinato Arp)', [48, 84], 'club'),
  v('pluck', 2, 'klasma', 'arp-random-glass', 'KLASMA (Glass Arp)', [60, 90], 'club', { fallback: { engine: 'vela', preset: 'vela-arp-crystal-harp', credit: 'VELA (Crystal Harp)', ...SEND.pluck } }),
  v('pluck', 2, 'lyra', 'lyra-harp-celtic-folk', 'LYRA (Celtic Harp)', [48, 88]),
  v('pluck', 2, 'lyra', 'lyra-bossa-intimo', 'LYRA (Bossa Nylon)', [48, 81], 'band'),
  v('pluck', 2, 'vela', 'vela-arp-crystal-harp', 'VELA (Crystal Harp)', [55, 91]),

  // ── pads & drones ─────────────────────────────────────────────────────────────────────────────
  v('pad', 1, 'vela', 'cathedral', 'VELA (Cathedral)', [48, 79]),
  v('pad', 1, 'vela', 'aurora', 'VELA (Aurora)', [48, 79]),
  v('pad', 1, 'vela', 'slow-tide', 'VELA (Slow Tide)', [45, 77]),
  v('pad', 1, 'vela', 'cello-harmonic-cloud', 'VELA (Cello Harmonic Cloud)', [45, 76]),
  v('pad', 1, 'vela', 'solstice-horizon', 'VELA (Solstice Horizon)', [48, 79]),
  v('pad', 1, 'aura', 'aura-kosmische-drone-72', 'AURA (Kosmische Drone)', [43, 76], 'club'),
  v('pad', 2, 'vela', 'glasshouse', 'VELA (Glasshouse)', [50, 82]),
  v('pad', 2, 'vela', 'amber-sanctuary-swell', 'VELA (Amber Sanctuary)', [45, 77]),
  v('pad', 2, 'aura', 'aura-ashra-new-age-76', 'AURA (New Age 76)', [48, 79], 'club'),
  v('pad', 2, 'volta', 'volta-noir-rain-pad', 'VOLTA (Noir Rain Pad)', [45, 77], 'club'),

  // ── voices ────────────────────────────────────────────────────────────────────────────────────
  v('choir', 1, 'vela', 'nordic-choir-fjord', 'VELA (Fjord Mist Choir)', [50, 79]),
  v('choir', 1, 'vela', 'glass-choir', 'VELA (Glass Choir)', [52, 81]),
  v('choir', 1, 'vela', 'vespers', 'VELA (Vespers)', [48, 77]),
  v('choir', 1, 'aura', 'aura-vp330-human-choir-79', 'AURA (VP-330 Human Choir)', [48, 79]),
  v('choir', 2, 'vela', 'choir', 'VELA (Choir)', [48, 77]),
  v('choir', 2, 'aura', 'aura-mellotron-choir', 'AURA (Mellotron Choir)', [48, 77]),
  v('choir', 2, 'aura', 'aura-cine-noir-choir', 'AURA (Noir Choir)', [48, 77], 'club'),

  // ── brass & string sections ───────────────────────────────────────────────────────────────────
  v('brass', 1, 'cornu', 'cornu-pulse-apex-horn-stabs', 'CORNU (Pulse Apex Brass Section Stabs)', [48, 81]),
  v('brass', 1, 'cornu', 'cornu-pulse-rodeo-braam', 'CORNU (Pulse Apex Subterranean Braam)', [36, 65]),
  v('brass', 1, 'cornu', 'cornu-pulse-horn-riser-swell', 'CORNU (Pulse Apex Cinema Horn Fanfare)', [43, 76]),
  v('brass', 1, 'cornu', 'cornu-epic-horn-ensemble', 'CORNU (Epic 8-Horn Choir)', [43, 76]),
  v('brass', 1, 'cornu', 'cornu-big-band-stabs', 'CORNU (Big Band Brass Stabs)', [48, 79]),
  v('brass', 1, 'cornu', 'cornu-trailer-low-braam', 'CORNU (Trailer Low Brass)', [36, 65]),
  v('brass', 1, 'arco', 'arco-pulse-apex-lush-strings', 'ARCO (Pulse Apex Lush Cinema Strings)', [48, 86]),
  v('brass', 1, 'arco', 'arco-pulse-noir-quartet', 'ARCO (Pulse Apex Noir Chamber Quartet)', [48, 84]),
  v('brass', 1, 'arco', 'arco-full-strings', 'ARCO (Full String Orchestra)', [43, 84]),
  v('brass', 1, 'arco', 'arco-rnb-90s-silk-violins', 'ARCO (90s Silk Violins)', [52, 86]),
  v('brass', 1, 'aulos', 'aulos-bigband-sax-section', 'AULOS (Big Band Sax Section)', [46, 79]),
  v('brass', 1, 'lyra', 'lyra-pulse-apex-brass-fanfare', 'LYRA (Pulse Apex Brass Fanfare)', [55, 84]),
  v('brass', 1, 'lyra', 'lyra-heroic-cuivre-horns', 'LYRA (Heroic Horns)', [43, 74]),
  v('brass', 1, 'lyra', 'lyra-trombone-chorale', 'LYRA (Trombone Chorale)', [40, 70]),
  v('brass', 1, 'lyra', 'lyra-cinematic-quartet-swell', 'LYRA (Cinematic Quartet)', [43, 81]),
  v('brass', 1, 'volta', 'volta-prophet-brass', 'VOLTA (Prophet Brass)', [45, 77], 'club'),
  v('brass', 2, 'lyra', 'lyra-low-brass-cinematic', 'LYRA (Cinematic Low Brass)', [36, 65]),
  v('brass', 2, 'lyra', 'lyra-string-quartet', 'LYRA (String Quartet)', [43, 81]),
  v('brass', 2, 'volta', 'volta-melodic-techno-brass', 'VOLTA (Melodic Techno Brass)', [45, 77], 'club'),

  // ── the bass takes the solo ───────────────────────────────────────────────────────────────────
  v('bassLead', 1, 'gravis', 'pulse-sultry-upright', 'GRAVIS (Pulse Sultry Upright)', [31, 60], 'any', { fallback: LYRA_UPRIGHT }),
  v('bassLead', 1, 'gravis', 'fusion-fretless-singing', 'GRAVIS (Singing Fretless)', [36, 64], 'any', { fallback: LYRA_UPRIGHT }),
  v('bassLead', 1, 'gravis', 'neosoul-neck-pocket', 'GRAVIS (Neo-Soul Neck Pocket)', [33, 60], 'band', { fallback: LYRA_UPRIGHT }),
  v('bassLead', 1, 'klasma', 'reese-wide', 'KLASMA (Wide Reese)', [33, 57], 'club', { fallback: { engine: 'bajo', preset: 'liquid-dnb-butter-sub', credit: 'BAJO (Liquid Butter Reese)', ...SEND.bassLead } }),
  v('bassLead', 1, 'klasma', 'growl-glassy', 'KLASMA (Glassy Growl)', [36, 60], 'club', { fallback: { engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Tearout Ruin Growl)', ...SEND.bassLead } }),
  v('bassLead', 2, 'gravis', 'funk-slap-active', 'GRAVIS (Active Slap)', [33, 62], 'band', { fallback: LYRA_UPRIGHT }),

  // ── glitch ────────────────────────────────────────────────────────────────────────────────────
  v('glitch', 1, 'klasma', 'glitch-vowel-stutter', 'KLASMA (Vowel Stutter)', [52, 82], 'club', { fallback: { engine: 'volta', preset: 'volta-gate-future-bass-chop', credit: 'VOLTA (Future Bass Chop)', ...SEND.glitch } }),
  v('glitch', 1, 'klasma', 'glitch-broken-arp', 'KLASMA (Broken Arp)', [55, 86], 'club', { fallback: { engine: 'volta', preset: 'volta-arp-future-sparkle', credit: 'VOLTA (Future Sparkle Arp)', ...SEND.glitch } }),
  v('glitch', 2, 'klasma', 'lead-glitch-arp', 'KLASMA (Glitch Arp Lead)', [55, 86], 'club', { fallback: { engine: 'volta', preset: 'volta-arp-future-sparkle', credit: 'VOLTA (Future Sparkle Arp)', ...SEND.glitch } }),
  v('glitch', 2, 'volta', 'volta-gate-future-bass-chop', 'VOLTA (Future Bass Chop)', [55, 86], 'club'),

  // Discoveries that passed the probe (status 'gated' or 'repertoire').
  ...DISCOVERIES.filter((d) => d.status === 'gated' || d.status === 'repertoire').map((d) => d.voice),
];

export interface CastOptions {
  genre?: string;
  roles: readonly MomentRole[];
  band: boolean;
  /** Voice credits this screen heard in its last moments (newest first). */
  recent: readonly string[];
  rnd: () => number;
  /** The song's own seat presets: the moment should not be the instrument already playing. */
  inUse: readonly string[];
}

/** Draw the voice for a moment: tier 1 most of the time, never a recent one, a discovery now and then. */
export function castMomentVoice(o: CastOptions): MomentVoice {
  const fits = (x: MomentVoice) => x.fit === 'any' || x.fit === (o.band ? 'band' : 'club');
  // Keep metallic resonators available for authored arrangements, out of surprise solos.
  const eligible = MOMENT_VOICES.filter(x => o.roles.includes(x.role) &&
    !/bell|chime|temple-rin|bonang|bronze|cristal|glass-harmonica|vibraphone|steelpan|celesta/i.test(x.recipe.preset));
  const suitable = eligible.filter(fits);
  const electronic = !o.band && /grime|riddim|dubstep|neuro|industrial|hardstyle|peak-techno|glitch/.test(o.genre ?? '');
  // For hard electronic records, exhaust purpose-written club parts before
  // reaching for a general soloist, even if the latter would be novel.
  const specific = electronic ? suitable.filter(x => x.fit === 'club') : [];
  const palette = specific.length ? specific : suitable;
  const unused = palette.filter(x => !o.inUse.includes(x.recipe.preset));
  const pool = unused.length ? unused : palette;
  const fresh = pool.filter((x) => !o.recent.includes(x.recipe.credit));
  const from = fresh.length ? fresh : pool.length ? pool : eligible;
  const disc = from.filter((x) => x.discovery);
  if (disc.length && o.rnd() < 0.24) return disc[Math.floor(o.rnd() * disc.length)];
  const top = from.filter((x) => x.tier === 1 && !x.discovery);
  const rest = from.filter((x) => x.tier === 2 && !x.discovery);
  const bucket = top.length && (o.rnd() < 0.72 || !rest.length) ? top : rest.length ? rest : from;
  return bucket[Math.floor(o.rnd() * bucket.length)];
}
