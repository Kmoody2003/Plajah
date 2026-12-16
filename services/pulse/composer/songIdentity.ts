// Pulse 8.3 — Song identity: what makes THIS song sound like itself.
//
// Kenne (2026-12-11, car ride): "breakdowns are the same but different sound", "the same 4-measure
// loop over and over", "even drum patterns need to feel different from song to song", "I don't even
// think we are using chords and chord progressions, let alone the articulations", "we're not even
// using our piano". Each genre had 2–3 fixed drum loops and one breakdown recipe, so every deep-house
// song shared the same drums and the same breakdown, with only the patch changing.
//
// The identity is drawn once per song from the SHARED seed (every device hears the same song), in
// the genre's vocabulary, and the passes that follow apply it to whatever the composer wrote, legacy
// genres included:
//   • drums     (drumIdentity.ts)   hat family, snare ghosts/pickups, clap layering, kick variant,
//                                    a percussion lane, and a kit borrowed from the genre's neighbours
//   • comping   (compStyles.ts)     how the chords are played: stabs, pushes, gates, arps, strums…
//   • breakdown (breakdownBeds.ts)  one of 12 designed breakdowns, with the piano, reharmonised
//                                    chords, a bass voice or a percussion break
//   • arcs      (arcs.ts)           4/8/12/16/24/32-bar shapes: bass and arps that build over 8–16
//                                    bars, drop 2 that differs from drop 1, and a few DJ moves
//   • keys      the piano / electric keys chair (CLAVIS grands + organs, ELEKTRA Rhodes/Wurli/Clav/CP)

import { fnv1a, mulberry32 } from '../algorithms';
import type { PulseKitSpec } from '../pulseKit';
import type { PulseStyleDef } from '../styles';
import { relatedCompEvolution, relatedHatEvolution } from './bandGroove';

export type HatFamily =
  | 'offbeat8'     // the classic house "tss" on the &
  | 'straight16'   // driving 16ths, accented on the 8ths
  | 'gallop'       // x.xx gallop (techno, tribal)
  | 'skip16'       // 16ths with holes: garage/broken feel
  | 'shuffle16'    // swung 16ths, ghosted e and a
  | 'eighths'      // straight 8ths, pop/rock
  | 'triplet'      // 8th triplets (trap, half-time)
  | 'trap-roll'    // 8ths with 16th/32nd/triplet rolls on phrase ends
  | 'drill-332'    // UK/NY Drill 3-3-2 gallop with descending-pitch triplet rolls
  | 'disco-bark'   // Earl Young closed 16ths with breathing open-hat barks on every &
  | 'ride-swing'   // the jazz ride: ding, ding-a-ding
  | 'sparse-tick'; // one tick per beat on the &, room to breathe

export type PercLaneId =
  | 'none' | 'conga' | 'bongo' | 'tamb16' | 'rim-clave' | 'cowbell-off'
  | 'woodblock-332' | 'tom-tribal' | 'shaker-push' | 'rim-dembow';

export type CompStyle =
  | 'keep'           // the genre's own comping (algorithms.ts)
  | 'block-pulse'    // piano-house quarter-note chords
  | 'offbeat-stab'   // organ/skank on the &
  | 'pushed'         // 1, the & of 2, an anticipation into the next chord
  | 'charleston'     // 1 and the & of 2 (jazz, swing, neo-soul)
  | 'broken'         // broken chord in 8ths, low–high
  | 'arp-up16'       // trance 16th arpeggio over 2 octaves
  | 'arp-pattern'    // 1-5-8-10 pattern arp in 8ths
  | 'strum'          // a played strum, staggered strings, D-DU-UDU
  | 'gospel-pump'    // 8th pump, root octave on 1 and 3
  | 'sustain-swell'  // whole-bar chords, voice-led
  | 'gate-16'        // 16th trance gate with a 2-bar accent shape
  | 'gate-trance'    // 3-3-2 gated chords
  | 'two-four-stab'  // short chords on 2 and 4
  | 'montuno'        // syncopated octave montuno (latin)
  | 'funk-chuck'     // Nile Rodgers 16th muted-string scratches + bright upper-triad stabs
  | 'neo-soul-hammer'// sustained m7 shell with +2 st hammer-on into the 9th/11th
  | 'disco-octave'   // Giorgio Moroder / Chic syncopated root/octave chord bounce
  | 'stutter-gate'   // Fred again.. emotional 16th/32nd stutter-chopped chord pulses
  | 'braam-hit';     // Colossal low-mid cinema horn braam blast + syncopated brass stab

export type BreakdownBed =
  | 'swell'          // the old one: sustained chords, pedal, pad
  | 'piano-alone'    // the piano, alone, then the room joins
  | 'keys-strings'   // broken piano chords over a pad swell
  | 'arp-cascade'    // a 16th arp that grows over the section, bass pedal underneath
  | 'stab-echo'      // sparse chord stabs, each one thrown into the delay
  | 'bass-voice'     // the bass sings a melodic line under a pad
  | 'reharm-lift'    // borrowed chords (iv, bVI, bVII, the relative) — the song changes colour
  | 'perc-break'     // drums and percussion carry it, a pedal under them
  | 'counterline'    // the piano's melody against a bass counter-melody
  | 'gospel'         // 4-stage church arc: Talk Music -> passing dim7 walk-up -> 3-part SAT choir + B3 fast -> +1 st lift
  | 'pulse-chords'   // repeated 8th chords with a gate, the filter opening
  | 'halftime'       // the groove at half time, stabs on the backbeat
  | 'trip-hop-noir'  // Bristol dub bass + moody harpsichord/piano drops + slow dusty vinyl break
  | 'underwater-40'  // Noah "40" / Frank Ocean low-passed harmony/pad cushion under open gleaming lead
  | 'philly-strings' // Salsoul/Philly Disco soaring unison/octave violin call-and-response runs & 16th falls
  | 'scarred-rodeo'; // Abrupt stripped-back breakdown: zero drums, vocal/throat sustain, horn braams & rubber sub pulse

export type KeysRole = 'breakdown' | 'verse-comp' | 'solo';

export interface KeysCasting {
  engine: 'clavis' | 'elektra';
  preset: string;
  credit: string;
  role: KeysRole;
  /** The keys double the comping in grooves/verses (chords up, harmony seat a touch lower). */
  comps: boolean;
}

export interface SongIdentity {
  hat: HatFamily;
  /** A second family for the B half of long sections and drop 2. */
  hatB: HatFamily;
  /** Ghost-snare density 0..1 in grooves and drops. */
  ghosts: number;
  /** A 16th pickup into beat 3 or the & of 4, every other bar. */
  pickup: 'none' | 'into3' | 'and4';
  /** The backbeat: the clap alone, the clap with a snare under it, or a flammed clap. */
  backbeat: 'as-written' | 'layer-snare' | 'flam';
  /** Four-on-the-floor variants; broken genres only take 'as-written' or 'push'. */
  kick: 'as-written' | 'ghost16' | 'push' | 'skip-4';
  perc: PercLaneId;
  /** The kit borrowed for this song (hat/snare/clap character). */
  kit: PulseKitSpec;
  comp: CompStyle;
  /** What drop 2 does to the comping (the 32-bar arc). */
  compDrop2: CompStyle;
  breakdown: BreakdownBed;
  /** The bed under the listener's own section (a soloist plays over it). */
  soloBed: BreakdownBed;
  keys: KeysCasting | null;
  /** The bass builds over 8 or 16 bars in builds / first drop phrases. */
  bassBuildBars: 0 | 8 | 16;
  /** An arp layer that builds over a long section (on the harmony seat, or the keys). */
  arpBuild: boolean;
  /** At most this many DJ moves (flanger, stutter, tape stop, filter dip) per song. */
  djMoves: number;
  /** For the credits line and the lab. */
  summary: string[];
}

interface Family {
  fourFloor: boolean;
  mix: 'club' | 'pop' | 'band';
  jazz: boolean;
  latin: boolean;
  funk: boolean;
  /** Bass music / trap / dnb: broken kicks, half-time feel. */
  broken: boolean;
}

const BROKEN_IDS = /dubstep|riddim|trap|grime|glitch|dnb|neurofunk|jungle|jersey-club|footwork|ghettotech|future-bass|boom-bap|booty|uk-garage|sa-3step/;
const LATIN_IDS = /reggaeton|latin|brazilian|afro|amapiano/;
const FUNK_IDS = /funk|disco|neo-soul/;

export function familyOf(style: PulseStyleDef): Family {
  const id = style.id;
  const mix = style.mix ?? 'club';
  const broken = BROKEN_IDS.test(id);
  return {
    fourFloor: !broken && mix !== 'band',
    mix,
    jazz: /jazz/.test(id),
    latin: LATIN_IDS.test(id),
    funk: FUNK_IDS.test(id),
    broken,
  };
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length) % list.length];
}

function pickW<T>(r: () => number, list: ReadonlyArray<readonly [T, number]>): T {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [v, w] of list) { x -= w; if (x <= 0) return v; }
  return list[list.length - 1][0];
}

// ── The keys chair ──────────────────────────────────────────────────────────

const CLAVIS_IDS = new Set([
  'concert-grand-d', 'bosendorfer-imperial', 'fazioli-f308', 'bluthner-aliquot', 'nordic-felt-upright',
  'jazz-club-grand', 'cathedral-grand-tutti', 'b3-jazz-888', 'b3-gospel-full', 'b3-soul-rnb-c3', 'b3-rock-overdrive',
  'orchestral-celesta',
]);
const KEYS_CREDIT: Record<string, string> = {
  'concert-grand-d': 'CLAVIS (Concert Grand D)',
  'bosendorfer-imperial': 'CLAVIS (Bösendorfer Imperial)',
  'fazioli-f308': 'CLAVIS (Fazioli F308)',
  'bluthner-aliquot': 'CLAVIS (Blüthner Aliquot)',
  'nordic-felt-upright': 'CLAVIS (Felt Upright)',
  'jazz-club-grand': 'CLAVIS (Jazz Club Grand)',
  'cathedral-grand-tutti': 'CLAVIS (Cathedral Grand)',
  'b3-jazz-888': 'CLAVIS (Hammond B3 Jazz)',
  'b3-gospel-full': 'CLAVIS (Hammond B3 Gospel)',
  'b3-soul-rnb-c3': 'CLAVIS (Hammond C3 Soul)',
  'b3-rock-overdrive': 'CLAVIS (Hammond B3 Overdrive)',
  'orchestral-celesta': 'CLAVIS (Celesta)',
  'rhodes-73-suitcase': "ELEKTRA ('73 Suitcase Rhodes)",
  'rhodes-stage-mk1': 'ELEKTRA (Rhodes Stage Mk I)',
  'rhodes-dyno-neosoul': 'ELEKTRA (Dyno Rhodes)',
  'rhodes-phased-fusion': 'ELEKTRA (Phased Rhodes)',
  'rhodes-velvet-lofi': 'ELEKTRA (Velvet Rhodes Mk II)',
  'wurli-200a-soul': 'ELEKTRA (Wurlitzer 200A)',
  'wurli-200a-ballad': 'ELEKTRA (Wurlitzer Dream Vibrato)',
  'clavinet-d6-superstition': 'ELEKTRA (Clavinet D6)',
  'clavinet-d6-autowah': 'ELEKTRA (Clavinet Auto-Wah)',
  'cp70-electric-grand': 'ELEKTRA (CP-70 Electric Grand)',
  'cp80-arena-chorus': 'ELEKTRA (CP-80 Chorus)',
  'pianet-dream-bell': 'ELEKTRA (Pianet Dream)',
};

function keysFor(f: Family, style: PulseStyleDef, r: () => number): KeysCasting | null {
  // Pure dark-club / hard-bass genres keep acoustic keys strictly for cinematic breakdowns, never
  // dropping a soul B3 organ into Melodic Techno or Dubstep drops!
  const darkClub = /^(melodic-techno|peak-techno|hard-techno|trance|psytrance|hardstyle|vyra-melodic|dubstep-wobble|riddim|glitchcore|neurofunk|dark-house|tribal-techno)$/.test(style.id);
  if (r() < (darkClub ? 0.35 : 0.2)) return null;
  let pool: Array<readonly [string, number]>;
  if (f.jazz) pool = [['jazz-club-grand', 4], ['rhodes-stage-mk1', 2], ['b3-jazz-888', 2], ['wurli-200a-soul', 1]];
  else if (f.funk) pool = [['clavinet-d6-superstition', 3], ['rhodes-stage-mk1', 2], ['wurli-200a-soul', 2], ['b3-soul-rnb-c3', 2], ['clavinet-d6-autowah', 1]];
  else if (darkClub) pool = [['fazioli-f308', 3], ['concert-grand-d', 3], ['nordic-felt-upright', 2], ['cathedral-grand-tutti', 1]];
  else if (f.mix === 'band') pool = [['concert-grand-d', 2], ['wurli-200a-soul', 2], ['b3-gospel-full', 2], ['rhodes-dyno-neosoul', 2], ['b3-rock-overdrive', 1]];
  else if (f.mix === 'pop') pool = [['cp80-arena-chorus', 2], ['concert-grand-d', 2], ['nordic-felt-upright', 2], ['rhodes-velvet-lofi', 2], ['wurli-200a-ballad', 1]];
  else if (f.broken) pool = [['nordic-felt-upright', 3], ['fazioli-f308', 2], ['rhodes-velvet-lofi', 2], ['pianet-dream-bell', 2], ['orchestral-celesta', 1]];
  else pool = [
    // House piano, organ house, the CP-70 of 90s piano anthems, the Rhodes of deep house.
    ['cp70-electric-grand', 3], ['concert-grand-d', 2], ['rhodes-73-suitcase', 3], ['b3-soul-rnb-c3', 2],
    ['bosendorfer-imperial', 1], ['nordic-felt-upright', 2], ['wurli-200a-ballad', 1], ['pianet-dream-bell', 1], ['rhodes-dyno-neosoul', 2],
  ];
  // The harmony seat already a Rhodes: the keys take a grand or an organ, not a second Rhodes.
  const harm = style.seats.harmony.preset.toLowerCase();
  if (/rhodes|suitcase|cp70|wurli/.test(harm)) pool = pool.filter(([id]) => !/rhodes|wurli|cp70|cp80/.test(id));
  if (!pool.length) pool = [['concert-grand-d', 1]];
  const preset = pickW(r, pool);
  const role = pickW<KeysRole>(
    r,
    darkClub
      ? [['breakdown', 5], ['solo', 2]]
      : f.jazz || f.mix === 'band'
        ? [['breakdown', 2], ['verse-comp', 3], ['solo', 3]]
        : [['breakdown', 4], ['verse-comp', 2], ['solo', 2]],
  );
  return {
    engine: CLAVIS_IDS.has(preset) ? 'clavis' : 'elektra',
    preset,
    credit: KEYS_CREDIT[preset] ?? `Keys (${preset})`,
    role,
    comps: !darkClub && (role === 'verse-comp' || (f.mix === 'band' && r() < 0.5)),
  };
}

// ── Kits borrowed from the genre's neighbours ────────────────────────────────

function kitFor(style: PulseStyleDef, f: Family, r: () => number): PulseKitSpec {
  const k = { ...style.kit };
  // Hats and percussion character move freely; the kick stays the genre's (it is tuned to the key and
  // carries the low end), the snare moves only between archetypes the genre would use.
  const hatPool: PulseKitSpec['hatStyle'][] = f.broken ? ['808', 'tight', 'dusty'] : f.mix === 'band' ? ['dusty', 'tight'] : ['909', 'tight', 'dusty', '808'];
  if (r() < 0.65) k.hatStyle = pick(r, hatPool);
  const percPool: PulseKitSpec['percStyle'][] = ['log', 'fm', 'membrane'];
  if (r() < 0.6) k.percStyle = pick(r, percPool);
  const snarePool: PulseKitSpec['snare'][] = f.jazz ? ['brush', 'acoustic'] : f.mix === 'band' ? ['acoustic', 'tight', 'crack'] : f.broken ? ['dubstep', '808-snap', 'crack', 'tight'] : ['crack', 'tight', 'anthem', 'garage'];
  if (r() < 0.5) k.snare = pick(r, snarePool);
  const clapPool: PulseKitSpec['clap'][] = ['club', 'wide', '808-crisp'];
  if (r() < 0.5) k.clap = pick(r, clapPool);
  return k;
}

// ── The draw ────────────────────────────────────────────────────────────────

export function drawSongIdentity(style: PulseStyleDef, seed: number, opts: { harmonyStyle?: string }): SongIdentity {
  const r = mulberry32((seed ^ fnv1a(`identity:${style.id}`)) >>> 0);
  const f = familyOf(style);

  const hats: Array<readonly [HatFamily, number]> = f.jazz
    ? [['ride-swing', 1]]
    : f.mix === 'band'
      ? [['eighths', 3], ['shuffle16', 2], ['straight16', 2], ['disco-bark', f.funk ? 3 : 1], ['sparse-tick', 1]]
      : f.broken
        ? [['straight16', 2], ['trap-roll', 3], ['drill-332', 2], ['eighths', 2], ['triplet', 2], ['skip16', 1], ['sparse-tick', 1]]
        : f.mix === 'pop'
          ? [['eighths', 2], ['straight16', 2], ['offbeat8', 2], ['disco-bark', 2], ['gallop', 1], ['skip16', 1]]
          : [['offbeat8', 2], ['disco-bark', 2], ['straight16', 2], ['gallop', 2], ['skip16', 2], ['shuffle16', 2], ['sparse-tick', 1], ['eighths', 1]];
  const hat = pickW(r, hats);
  const hatB = relatedHatEvolution(hat, hats.map(([h]) => h), r);

  const percs: Array<readonly [PercLaneId, number]> = f.latin
    ? [['conga', 3], ['bongo', 2], ['cowbell-off', 2], ['rim-dembow', 2], ['woodblock-332', 1]]
    : f.jazz ? [['none', 1]]
      : f.broken ? [['none', 3], ['rim-clave', 1], ['tom-tribal', 1], ['shaker-push', 2]]
        : f.mix === 'band' ? [['none', 2], ['tamb16', 3], ['shaker-push', 2], ['conga', 1]]
          : [['none', 1], ['conga', 2], ['bongo', 2], ['tamb16', 2], ['rim-clave', 2], ['cowbell-off', 1], ['woodblock-332', 2], ['tom-tribal', 1], ['shaker-push', 2]];

  const isRodeo = style.id === 'footwork-ghettotech' || style.id === 'apex-ritual';
  const comps: Array<readonly [CompStyle, number]> = opts.harmonyStyle === 'flute-counter'
    ? [['keep', 1]]
    : isRodeo
      ? [['braam-hit', 4], ['keep', 3], ['two-four-stab', 1], ['sustain-swell', 1]]
      : f.jazz
        ? [['keep', 2], ['charleston', 3], ['broken', 1], ['pushed', 2]]
        : f.latin
          ? [['montuno', 3], ['offbeat-stab', 2], ['pushed', 2], ['keep', 1], ['arp-pattern', 1]]
          : f.funk
            ? [['funk-chuck', 3], ['disco-octave', 2], ['two-four-stab', 2], ['pushed', 2], ['neo-soul-hammer', 2], ['strum', 1], ['keep', 1]]
            : f.mix === 'band'
              ? [['strum', 3], ['neo-soul-hammer', 2], ['broken', 2], ['gospel-pump', 2], ['pushed', 2], ['charleston', 1], ['keep', 1]]
              : f.broken
                ? [['sustain-swell', 3], ['braam-hit', 2], ['stutter-gate', 2], ['gate-16', 2], ['two-four-stab', 2], ['arp-pattern', 2], ['pushed', 1], ['keep', 1]]
                : f.mix === 'pop'
                  ? [['pushed', 3], ['stutter-gate', 2], ['strum', 2], ['block-pulse', 2], ['broken', 2], ['arp-pattern', 2], ['sustain-swell', 1]]
                  : [['block-pulse', 3], ['offbeat-stab', 3], ['pushed', 3], ['stutter-gate', 2], ['disco-octave', 2], ['funk-chuck', 1], ['arp-up16', 2], ['arp-pattern', 2], ['gate-16', 2], ['gate-trance', 2], ['sustain-swell', 1], ['keep', 1]];
  const comp = pickW(r, comps);
  const compDrop2 = relatedCompEvolution(comp, comps.map(([c]) => c), r);

  // Both beds are always drawn (same random stream on every device), so a screen with its own
  // section and the shared song agree on everything else.
  const darkClub = /^(melodic-techno|peak-techno|hard-techno|trance|psytrance|hardstyle|vyra-melodic|dubstep-wobble|riddim|glitchcore|neurofunk|dark-house|tribal-techno)$/.test(style.id);
  const beds: Array<readonly [BreakdownBed, number]> = isRodeo
    ? [['scarred-rodeo', 6], ['trip-hop-noir', 2], ['underwater-40', 1], ['bass-voice', 1]]
    : darkClub
      ? [['piano-alone', 3], ['keys-strings', 3], ['arp-cascade', 3], ['reharm-lift', 3], ['underwater-40', 2], ['trip-hop-noir', 2], ['bass-voice', 2], ['pulse-chords', 2], ['stab-echo', 2], ['counterline', 2], ['perc-break', 2], ['halftime', 1], ['swell', 1]]
      : f.mix === 'band'
        ? [['piano-alone', 3], ['keys-strings', 2], ['bass-voice', 2], ['reharm-lift', 2], ['gospel', 3], ['philly-strings', f.funk ? 3 : 1], ['underwater-40', 2], ['trip-hop-noir', 2], ['counterline', 2], ['halftime', 1], ['perc-break', 2]]
        : [['piano-alone', 3], ['keys-strings', 2], ['gospel', 2], ['philly-strings', 2], ['underwater-40', 2], ['trip-hop-noir', 2], ['scarred-rodeo', f.broken ? 3 : 1], ['arp-cascade', 3], ['stab-echo', 2], ['bass-voice', 2], ['reharm-lift', 3], ['perc-break', 2], ['counterline', 2], ['pulse-chords', 2], ['halftime', 2], ['swell', 1]];
  // A soloist owns the air: beds that support, nothing that competes for the melody.
  const soloBeds: Array<readonly [BreakdownBed, number]> = isRodeo
    ? [['scarred-rodeo', 5], ['underwater-40', 2], ['reharm-lift', 1], ['swell', 1]]
    : darkClub
      ? [['keys-strings', 3], ['underwater-40', 2], ['arp-cascade', 3], ['reharm-lift', 3], ['pulse-chords', 2], ['halftime', 2], ['swell', 1]]
      : f.mix === 'band'
        ? [['keys-strings', 3], ['gospel', 2], ['underwater-40', 2], ['reharm-lift', 3], ['halftime', 2], ['pulse-chords', 1], ['swell', 1]]
        : [['keys-strings', 3], ['underwater-40', 2], ['scarred-rodeo', f.broken ? 2 : 1], ['arp-cascade', 3], ['reharm-lift', 3], ['pulse-chords', 2], ['halftime', 2], ['perc-break', 1], ['swell', 1]];
  let breakdown = pickW(r, beds);
  const soloBed = pickW(r, soloBeds);

  let keys = keysFor(f, style, r);
  // A piano/organ breakdown needs a keys chair (and Gospel breakdowns prefer the Hammond B3 on soulful genres!).
  if (!keys && (breakdown === 'piano-alone' || breakdown === 'counterline' || breakdown === 'gospel')) {
    keys = keysFor(f, style, () => 0.5 + r() * 0.5);
  }
  if (!darkClub && breakdown === 'gospel' && keys && r() < 0.65) {
    keys = { ...keys, engine: 'clavis', preset: 'b3-gospel-full', credit: KEYS_CREDIT['b3-gospel-full'] };
  }
  if (keys && breakdown === 'piano-alone' && keys.role === 'breakdown' && r() < 0.5) keys = { ...keys, role: 'solo' };

  const ghosts = f.jazz ? 0.15 : f.mix === 'band' || f.funk ? 0.35 + r() * 0.4 : f.broken ? r() * 0.3 : r() < 0.4 ? 0 : 0.1 + r() * 0.35;
  const pickup = pickW<SongIdentity['pickup']>(r, [['none', 3], ['into3', 2], ['and4', 2]]);
  const backbeat = pickW<SongIdentity['backbeat']>(r, f.jazz ? [['as-written', 1]] : [['as-written', 3], ['layer-snare', 2], ['flam', 1]]);
  const kick = f.fourFloor
    ? pickW<SongIdentity['kick']>(r, [['as-written', 3], ['ghost16', 2], ['push', 2], ['skip-4', 1]])
    : pickW<SongIdentity['kick']>(r, f.jazz ? [['as-written', 1]] : [['as-written', 3], ['push', 1]]);

  const bassBuildBars = f.jazz ? 0 : pickW<SongIdentity['bassBuildBars']>(r, [[0, 1], [8, 2], [16, 2]]);
  const arpBuild = f.jazz ? false : r() < (f.mix === 'band' ? 0.2 : 0.55);
  const djRoll = r();
  const djMoves = f.mix === 'band' ? 0 : f.mix === 'pop' ? 1 + Math.floor(djRoll * 2) : 2 + Math.floor(djRoll * 2);

  const id: SongIdentity = {
    hat, hatB, ghosts, pickup, backbeat, kick,
    perc: pickW(r, percs),
    kit: kitFor(style, f, r),
    comp, compDrop2, breakdown, soloBed, keys, bassBuildBars, arpBuild, djMoves,
    summary: [],
  };
  id.summary = describe(id);
  return id;
}

const BED_LABEL: Record<BreakdownBed, string> = {
  swell: 'swelling chords', 'piano-alone': 'solo piano', 'keys-strings': 'piano over strings', 'arp-cascade': 'arpeggio cascade',
  'stab-echo': 'echoed stabs', 'bass-voice': 'the bass sings', 'reharm-lift': 'borrowed chords', 'perc-break': 'percussion break',
  counterline: 'piano + bass counterpoint', gospel: '4-stage church gospel arc', 'pulse-chords': 'gated chords', halftime: 'half-time',
  'trip-hop-noir': 'Bristol trip-hop noir', 'underwater-40': 'underwater low-pass cushion', 'philly-strings': 'Philly disco string runs',
  'scarred-rodeo': 'abrupt stripped-back rodeo (braams & vocal sustain)',
};

function describe(id: SongIdentity): string[] {
  const out = [`Drums: ${id.hat} hats → ${id.hatB}${id.perc !== 'none' ? `, ${id.perc}` : ''}${id.ghosts > 0.2 ? ', ghost notes' : ''}${id.kick !== 'as-written' ? `, kick ${id.kick}` : ''}`];
  out.push(`Chords: ${id.comp}${id.compDrop2 !== id.comp ? ` → ${id.compDrop2} in drop 2` : ''}`);
  out.push(`Breakdown: ${BED_LABEL[id.breakdown]}`);
  if (id.keys) out.push(`Keys: ${id.keys.credit} (${id.keys.role})`);
  return out;
}
