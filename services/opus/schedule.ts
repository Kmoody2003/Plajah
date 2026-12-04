// Opus 8.4 — 24/7 Grand Concert Hall Broadcast Schedule & EPG.
//
// Follows Endless Hour (`generativeChannel.ts`) and Pulse (`schedule.ts`):
//   • Pure, deterministic function of the UTC clock (`opus:<YYYY-MM-DD>:<slotHour>`).
//   • Ten programme slots across the UTC day, each filled with COMPLETE works from the score archive
//     (symphonies and quartets with every movement, complete keyboard, organ and string pieces),
//     plus the slot's generative premiere. A whole day is planned at once (`planConcertDay`), so no
//     work repeats within a day and every device agrees on what is on air and how far into it.

import { buildMasterworkById } from './repertoireCatalog';
import { composeDeviceSymphony, composePianoConcerto, composeSymphony, fnv1a } from './symphonyComposer';
import { FULL_WORKS, fullWorkByKey, loadFullWorkScore, type FullWork } from './fullWorks';
import type { AcousticVenueId, OpusEra, OpusScore, PaintingStyleId } from './types';

export type OpusInstrumentFocus =
  | 'piano-concertos'
  | 'solo-piano'
  | 'strings-chamber'
  | 'winds-brass'
  | 'baroque-plucked'
  | 'full-philharmonic';

export interface OpusInstrumentFocusSpec {
  id: OpusInstrumentFocus;
  label: string;
  shortLabel: string;
  description: string;
  defaultVenue: AcousticVenueId;
  masterworkIds: readonly string[];
  includesPianoConcerto?: boolean;
  includesSymphony?: boolean;
}

export const OPUS_INSTRUMENT_FOCUSES: readonly OpusInstrumentFocusSpec[] = [
  {
    id: 'piano-concertos',
    label: 'Piano Concertos & Grand Piano Stretch',
    shortLabel: 'Piano Concertos',
    description: 'Complete piano works from the archive, alternating with freshly composed 3-movement piano concertos with orchestra.',
    defaultVenue: 'orchestra-hall-detroit',
    masterworkIds: ['pd-rachmaninoff-op3-2', 'pd-rachmaninoff-pc2', 'pd-mozart-k467-andante', 'pd-beethoven-emperor', 'pd-chopin-prelude-15', 'pd-beethoven-moonlight', 'pd-chopin-op9-2'],
    includesPianoConcerto: true,
  },
  {
    id: 'solo-piano',
    label: 'Solo Piano & Nocturnes Stretch',
    shortLabel: 'Solo Piano',
    description: 'Complete piano works and sets: Chopin, Beethoven, Schubert, Schumann, Bach and more, every piece in order.',
    defaultVenue: 'vienna-salon',
    masterworkIds: ['pd-rachmaninoff-op3-2', 'pd-chopin-prelude-15', 'pd-beethoven-moonlight', 'pd-chopin-op9-2', 'pd-debussy-clair-de-lune', 'pd-satie-gymnopedie-1', 'pd-beethoven-fur-elise', 'pd-bach-bwv846'],
  },
  {
    id: 'strings-chamber',
    label: 'Strings & Chamber Quartets Stretch',
    shortLabel: 'Strings & Chamber',
    description: 'Complete string quartets, all movements, plus Bach’s solo violin partitas and cello suites.',
    defaultVenue: 'vienna-salon',
    masterworkIds: ['pd-haydn-emperor', 'pd-mozart-k525', 'pd-bach-air', 'pd-bach-bwv1007', 'pd-pachelbel-canon'],
  },
  {
    id: 'winds-brass',
    label: 'Woodwinds & Philharmonic Brass Stretch',
    shortLabel: 'Winds & Brass',
    description: 'Complete symphonies with full wind and brass sections: Beethoven, Brahms, Bruckner, Haydn, Schubert, Amy Beach.',
    defaultVenue: 'orchestra-hall-detroit',
    masterworkIds: ['pd-mozart-k622-adagio', 'pd-beethoven-5', 'pd-mozart-k550', 'pd-beethoven-9-ode'],
    includesSymphony: true,
  },
  {
    id: 'baroque-plucked',
    label: 'Baroque Violins & Clavier Stretch',
    shortLabel: 'Baroque & Clavier',
    description: 'Complete Baroque works: Brandenburg Concertos, harpsichord suites and Bach’s solo string works.',
    defaultVenue: 'baroque-chapel',
    masterworkIds: ['pd-vivaldi-spring', 'pd-bach-bwv846', 'pd-pachelbel-canon', 'pd-bach-air', 'pd-bach-bwv1007'],
  },
  {
    id: 'full-philharmonic',
    label: 'Full Philharmonic Symphony & Gala Stretch',
    shortLabel: 'Full Philharmonic',
    description: 'All 22 complete orchestral works: Beethoven 1–9, Brahms 1–4, Bruckner 5, the B Minor Mass, with an occasional composed premiere.',
    defaultVenue: 'orchestra-hall-detroit',
    masterworkIds: ['pd-beethoven-9-ode', 'pd-beethoven-5', 'pd-rachmaninoff-pc2', 'pd-mozart-k550', 'pd-beethoven-emperor'],
    includesSymphony: true,
    includesPianoConcerto: true,
  },
];

export interface OpusProgrammeSlot {
  startHourUtc: number;
  endHourUtc: number;
  id: string;
  name: string;
  subtitle: string;
  instrumentFocus: OpusInstrumentFocus;
  focusLabel: string;
  eraFocus: OpusEra[];
  defaultVenue: AcousticVenueId;
  paintingFocus: PaintingStyleId[];
  /** Curated masterwork IDs featured in this concert programme. */
  masterworkIds: string[];
  /** True when this hour schedules a full 4-movement Generative Symphony (shared or device-unique). */
  includesSymphony: boolean;
  /** True when this hour schedules an original 3-movement Generative Piano Concerto. */
  includesPianoConcerto?: boolean;
  /** True when this slot opens a Device-Unique Symphony slot for every listener's room! */
  includesDevicePremiere: boolean;
}

export const OPUS_DAY_SLOTS: readonly OpusProgrammeSlot[] = [
  {
    startHourUtc: 0, endHourUtc: 3, id: 'nocturne-candlelight',
    name: 'Nocturne & Candlelight',
    subtitle: 'Intimate solo piano nocturnes, Raindrop & Moonlight meditations, and hushed late-night clavier.',
    instrumentFocus: 'solo-piano',
    focusLabel: 'Solo Piano & Nocturnes',
    eraFocus: ['Romantic', 'Impressionist', 'Classical'],
    defaultVenue: 'vienna-salon',
    paintingFocus: ['nocturne-tonalist', 'dutch-still-life'],
    masterworkIds: ['pd-chopin-prelude-15', 'pd-beethoven-moonlight', 'pd-chopin-op9-2', 'pd-debussy-clair-de-lune', 'pd-satie-gymnopedie-1', 'pd-beethoven-fur-elise'],
    includesSymphony: false, includesDevicePremiere: false,
  },
  {
    startHourUtc: 3, endHourUtc: 6, id: 'vigil-polyphony',
    name: 'Vigil & Polyphony',
    subtitle: 'Unaccompanied Bach cello suites, Baroque strings, and vaulted stone chapel resonance.',
    instrumentFocus: 'strings-chamber',
    focusLabel: 'Cello & Baroque Strings',
    eraFocus: ['Baroque', 'Renaissance'],
    defaultVenue: 'baroque-chapel',
    paintingFocus: ['baroque-chiaroscuro', 'renaissance-fresco'],
    masterworkIds: ['pd-bach-bwv1007', 'pd-bach-air', 'pd-pachelbel-canon', 'pd-haydn-emperor'],
    includesSymphony: false, includesDevicePremiere: false,
  },
  {
    startHourUtc: 6, endHourUtc: 9, id: 'baroque-dawn',
    name: 'Matins & Baroque Dawn',
    subtitle: 'Vivaldi violin concertos, Well-Tempered Clavier, and radiant morning Baroque counterpoint.',
    instrumentFocus: 'baroque-plucked',
    focusLabel: 'Baroque Violins & Clavier',
    eraFocus: ['Baroque', 'Classical'],
    defaultVenue: 'baroque-chapel',
    paintingFocus: ['renaissance-fresco', 'impressionist-pleinair'],
    masterworkIds: ['pd-vivaldi-spring', 'pd-bach-bwv846', 'pd-pachelbel-canon', 'pd-bach-air'],
    includesSymphony: false, includesDevicePremiere: false,
  },
  {
    startHourUtc: 9, endHourUtc: 12, id: 'piano-concerto-matinee',
    name: 'Piano Concerto Matinee',
    subtitle: 'A dedicated morning stretch of Mozart K. 467, Beethoven “Emperor”, Rachmaninoff No. 2, and original 3-movement Piano Concertos.',
    instrumentFocus: 'piano-concertos',
    focusLabel: 'Piano Concertos & Grand Piano',
    eraFocus: ['Classical', 'Romantic'],
    defaultVenue: 'conservatory-stage',
    paintingFocus: ['renaissance-fresco', 'romantic-landscape'],
    masterworkIds: ['pd-mozart-k467-andante', 'pd-beethoven-emperor', 'pd-rachmaninoff-pc2', 'pd-chopin-prelude-15', 'pd-beethoven-fur-elise'],
    includesSymphony: false, includesPianoConcerto: true, includesDevicePremiere: false,
  },
  {
    startHourUtc: 12, endHourUtc: 14, id: 'vienna-strings-salon',
    name: 'String Quartet Salon',
    subtitle: 'Haydn quartets, Mozart serenades, and luminous chamber string counterpoint.',
    instrumentFocus: 'strings-chamber',
    focusLabel: 'Strings & Chamber Quartets',
    eraFocus: ['Classical', 'Baroque'],
    defaultVenue: 'vienna-salon',
    paintingFocus: ['dutch-still-life', 'renaissance-fresco'],
    masterworkIds: ['pd-haydn-emperor', 'pd-mozart-k525', 'pd-bach-air', 'pd-pachelbel-canon'],
    includesSymphony: false, includesDevicePremiere: false,
  },
  {
    startHourUtc: 14, endHourUtc: 16, id: 'winds-brass-serenade',
    name: 'Woodwind & 4-Horn Serenade',
    subtitle: 'Mozart Clarinet Concerto K. 622, noble Philharmonic 4-horn passages, and winds in concert.',
    instrumentFocus: 'winds-brass',
    focusLabel: 'Woodwinds & Philharmonic Brass',
    eraFocus: ['Classical', 'Romantic'],
    defaultVenue: 'musikverein-hall',
    paintingFocus: ['impressionist-pleinair', 'baroque-chiaroscuro'],
    masterworkIds: ['pd-mozart-k622-adagio', 'pd-mozart-k550', 'pd-beethoven-5', 'pd-beethoven-9-ode'],
    includesSymphony: true, includesDevicePremiere: false,
  },
  {
    startHourUtc: 16, endHourUtc: 18, id: 'grand-piano-hour',
    name: 'Grand Piano & Concerto Hour',
    subtitle: 'Afternoon showcase of the 1926 Concert Grand — Rachmaninoff No. 2, Beethoven “Emperor”, Mozart K. 467, and Chopin.',
    instrumentFocus: 'piano-concertos',
    focusLabel: 'Piano Concertos & Solo Piano',
    eraFocus: ['Romantic', 'Classical'],
    defaultVenue: 'orchestra-hall-detroit',
    paintingFocus: ['romantic-landscape', 'nocturne-tonalist'],
    masterworkIds: ['pd-rachmaninoff-pc2', 'pd-beethoven-emperor', 'pd-mozart-k467-andante', 'pd-chopin-op9-2', 'pd-beethoven-moonlight'],
    includesSymphony: false, includesPianoConcerto: true, includesDevicePremiere: true,
  },
  {
    startHourUtc: 18, endHourUtc: 20, id: 'symphony-hour',
    name: 'The Symphony Hour',
    subtitle: 'Full four-movement Philharmonic symphonies — including an original premiere composed uniquely for your room.',
    instrumentFocus: 'full-philharmonic',
    focusLabel: 'Full Philharmonic Orchestra',
    eraFocus: ['Romantic', 'Classical'],
    defaultVenue: 'orchestra-hall-detroit',
    paintingFocus: ['romantic-landscape', 'baroque-chiaroscuro'],
    masterworkIds: ['pd-beethoven-9-ode', 'pd-beethoven-5', 'pd-mozart-k550'],
    includesSymphony: true, includesDevicePremiere: true,
  },
  {
    startHourUtc: 20, endHourUtc: 22, id: 'evening-gala',
    name: 'Evening Gala Concert',
    subtitle: 'Grand Orchestra Hall gala uniting great Piano Concertos, Beethoven & Mozart symphonies, Choral Finale, and bespoke premieres.',
    instrumentFocus: 'full-philharmonic',
    focusLabel: 'Philharmonic Gala & Concertos',
    eraFocus: ['Romantic', 'Classical', 'Baroque'],
    defaultVenue: 'orchestra-hall-detroit',
    paintingFocus: ['romantic-landscape', 'baroque-chiaroscuro', 'impressionist-pleinair'],
    masterworkIds: ['pd-rachmaninoff-pc2', 'pd-beethoven-9-ode', 'pd-beethoven-emperor', 'pd-mozart-k550'],
    includesSymphony: true, includesPianoConcerto: true, includesDevicePremiere: true,
  },
  {
    startHourUtc: 22, endHourUtc: 24, id: 'late-piano-salon',
    name: 'Late Piano & Impressionist Salon',
    subtitle: 'Debussy Clair de lune, Chopin Raindrop & Nocturnes, Satie serenity, and solo Concert Grand.',
    instrumentFocus: 'solo-piano',
    focusLabel: 'Solo Piano & Harp Salon',
    eraFocus: ['Impressionist', 'Romantic', 'Baroque'],
    defaultVenue: 'conservatory-stage',
    paintingFocus: ['nocturne-tonalist', 'impressionist-pleinair'],
    masterworkIds: ['pd-debussy-clair-de-lune', 'pd-chopin-prelude-15', 'pd-satie-gymnopedie-1', 'pd-chopin-op9-2', 'pd-beethoven-moonlight', 'pd-bach-bwv846'],
    includesSymphony: false, includesDevicePremiere: false,
  },
];

export type ConcertItemKind = 'full-work' | 'masterwork' | 'piano-concerto' | 'broadcast-symphony' | 'device-symphony';

export interface PlannedConcertItem {
  /** Position of this item in its UTC day. */
  index: number;
  kind: ConcertItemKind;
  seed: number;
  /** `FULL_WORKS` key for complete works from the score archive. */
  workKey?: string;
  /** Legacy built-in excerpt id (manual lab modes only; never scheduled on air). */
  masterworkId?: string;
  era: OpusEra;
  venue: AcousticVenueId;
  titlePreview: string;
  composerPreview: string;
  slotId: string;
  /** Wall-clock start of this item (UTC ms). */
  startMs: number;
  /** Performed length of the music itself. */
  durationSec: number;
  /** Wall-clock start of the next item (the gap holds applause and the host). */
  endMs: number;
}

export interface ConcertBroadcastPosition {
  slot: OpusProgrammeSlot;
  slotSeed: number;
  /** Every item of the current programme slot, in order. */
  bill: PlannedConcertItem[];
  currentItem: PlannedConcertItem;
  nextItem: PlannedConcertItem;
  /** Seconds elapsed inside the current hour. */
  secIntoHour: number;
  /** Seconds elapsed inside `currentItem`'s music (0 when it is about to start). */
  secIntoItem: number;
}

export function dateKeyUtc(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function concertSlotAt(ms: number): OpusProgrammeSlot {
  const h = new Date(ms).getUTCHours();
  return OPUS_DAY_SLOTS.find((s) => h >= s.startHourUtc && h < s.endHourUtc) ?? OPUS_DAY_SLOTS[0];
}

// ── Which complete works suit which programme ────────────────────────────────

/** Applause, host words and the hall settling between two works. */
export const INTER_WORK_SEC = 24;

const KEYBOARD_ROMANTIC = /chopin|schumann|mendelssohn|field|liszt|brahms|grieg|satie|debussy|faur|tchaik|schubert|franck|alk/i;
const BACH_HANDEL = /bach|handel|händel|scarlatti|couperin|rameau|purcell|telemann|buxtehude|pachelbel|frescobaldi|byrd|bull|gibbons|sweelinck/i;
const VIENNA_KEYS = /mozart|haydn|beethoven|clementi|schubert|hummel/i;
const SACRED = /mass|requiem|messe|magnificat|passion/i;

/** Ordered candidate pools per slot: the first pool is preferred, later ones fill if it runs dry. */
function slotPools(slotId: string): Array<(w: FullWork) => boolean> {
  const sym = (w: FullWork) => w.kind === 'symphonic' && !SACRED.test(w.title);
  switch (slotId) {
    case 'nocturne-candlelight':
      return [(w) => w.kind === 'keyboard' && KEYBOARD_ROMANTIC.test(w.composer), (w) => w.kind === 'keyboard'];
    case 'vigil-polyphony':
      return [(w) => w.kind === 'symphonic' && SACRED.test(w.title), (w) => w.kind === 'organ' || (w.kind === 'strings' && BACH_HANDEL.test(w.composer)), (w) => w.kind === 'organ' || w.kind === 'strings'];
    case 'baroque-dawn':
      return [(w) => /brandenburg/i.test(w.title), (w) => (w.kind === 'keyboard' || w.kind === 'strings') && BACH_HANDEL.test(w.composer), (w) => w.era === 'Baroque'];
    case 'piano-concerto-matinee':
      return [(w) => w.kind === 'keyboard' && VIENNA_KEYS.test(w.composer), (w) => w.kind === 'keyboard'];
    case 'vienna-strings-salon':
      return [(w) => w.kind === 'quartet' && /haydn|mozart|beethoven|schubert/i.test(w.composer), (w) => w.kind === 'quartet', (w) => w.kind === 'strings'];
    case 'winds-brass-serenade':
      return [(w) => sym(w) && (w.era === 'Classical' || /haydn|schubert|symphony no\. [12],/i.test(`${w.composer} ${w.title}`)), sym];
    case 'grand-piano-hour':
      return [(w) => w.kind === 'keyboard' && (VIENNA_KEYS.test(w.composer) || KEYBOARD_ROMANTIC.test(w.composer)), (w) => w.kind === 'keyboard'];
    case 'symphony-hour':
      return [sym, (w) => w.kind === 'quartet'];
    case 'evening-gala':
      return [(w) => w.kind === 'symphonic' && (w.era === 'Romantic' || /no\. 9|requiem/i.test(w.title)), (w) => w.kind === 'symphonic'];
    case 'late-piano-salon':
      return [(w) => w.kind === 'keyboard' && /debussy|satie|chopin|schumann|faur|field|mendelssohn/i.test(w.composer), (w) => w.kind === 'keyboard'];
    default:
      return [() => true];
  }
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const generativeDurationCache = new Map<string, number>();
function generativeItemSec(kind: ConcertItemKind, seed: number, era: OpusEra, venue: AcousticVenueId): number {
  const key = `${kind}:${seed}:${era}`;
  let sec = generativeDurationCache.get(key);
  if (sec === undefined) {
    const s = kind === 'piano-concerto'
      ? composePianoConcerto({ seed, era, venue })
      : composeSymphony({ seed, provenance: 'shared-generative', era, venue });
    sec = s.durationSec;
    generativeDurationCache.set(key, sec);
  }
  return sec;
}

const dayPlanCache = new Map<string, PlannedConcertItem[]>();

/**
 * Plan a whole UTC day of complete works. Pure function of the date: every device computes the
 * same timeline. Each programme slot is filled with complete works that suit it (no work twice in
 * a day while the archive allows), plus the slot's generative premiere; whatever time is left is
 * spread across the gaps between works, so the music runs continuously.
 */
export function planConcertDay(ms: number): PlannedConcertItem[] {
  const dayKey = dateKeyUtc(ms);
  const hit = dayPlanCache.get(dayKey);
  if (hit) return hit;

  const dayStart = Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate());
  const usedToday = new Set<string>();
  const items: PlannedConcertItem[] = [];

  for (const slot of OPUS_DAY_SLOTS) {
    const slotSeed = fnv1a(`opus:${dayKey}:${slot.id}`);
    const rand = mulberry(slotSeed);
    const slotStart = dayStart + slot.startHourUtc * 3_600_000;
    const slotEnd = dayStart + slot.endHourUtc * 3_600_000;
    const slotItems: Array<Omit<PlannedConcertItem, 'index' | 'startMs' | 'endMs'>> = [];
    let budget = (slotEnd - slotStart) / 1000;

    // The slot's generative premiere (shared symphony, piano concerto or device-unique symphony)
    const genKind: ConcertItemKind | null = slot.includesPianoConcerto
      ? 'piano-concerto'
      : slot.includesSymphony ? 'broadcast-symphony' : slot.includesDevicePremiere ? 'device-symphony' : null;
    let genItem: Omit<PlannedConcertItem, 'index' | 'startMs' | 'endMs'> | null = null;
    if (genKind) {
      const era = slot.eraFocus[slotSeed % slot.eraFocus.length];
      const seed = fnv1a(`opus:gen:${dayKey}:${slot.id}`);
      const sec = generativeItemSec(genKind === 'device-symphony' ? 'broadcast-symphony' : genKind, seed, era, slot.defaultVenue);
      genItem = {
        kind: genKind,
        seed,
        era,
        venue: slot.defaultVenue,
        slotId: slot.id,
        durationSec: sec,
        titlePreview: genKind === 'piano-concerto'
          ? `Original ${era} Piano Concerto in 3 Movements`
          : genKind === 'device-symphony' ? 'Device-Unique Symphony (Only in Your Room)' : `Broadcast ${era} Symphony in 4 Movements`,
        composerPreview: genKind === 'device-symphony' ? 'Opus Generative Orchestra · Device Premiere' : 'Opus Generative Orchestra',
      };
      budget -= sec + INTER_WORK_SEC;
    }

    // Fill with complete works, preferred pool first
    const pools = slotPools(slot.id);
    for (;;) {
      let pick: FullWork | undefined;
      for (const pool of pools) {
        const fits = FULL_WORKS.filter((w) => pool(w) && !usedToday.has(w.key) && w.totalSec + INTER_WORK_SEC <= budget);
        if (fits.length) { pick = fits[Math.floor(rand() * fits.length)]; break; }
      }
      if (!pick) {
        // Archive exhausted for today: allow a repeat rather than dead air
        const fits = FULL_WORKS.filter((w) => pools.some((p) => p(w)) && w.totalSec + INTER_WORK_SEC <= budget && !slotItems.some((s) => s.workKey === w.key));
        if (fits.length) pick = fits[Math.floor(rand() * fits.length)];
      }
      if (!pick) break;
      usedToday.add(pick.key);
      budget -= pick.totalSec + INTER_WORK_SEC;
      slotItems.push({
        kind: 'full-work',
        seed: fnv1a(`opus:work:${dayKey}:${pick.key}`),
        workKey: pick.key,
        era: pick.era,
        venue: pick.venue,
        slotId: slot.id,
        durationSec: pick.totalSec,
        titlePreview: pick.title,
        composerPreview: pick.composer,
      });
    }
    if (genItem) slotItems.splice(Math.min(1, slotItems.length), 0, genItem);

    // Lay the slot out on the clock; leftover time widens the gaps evenly
    const spare = Math.max(0, budget) / Math.max(1, slotItems.length);
    let t = slotStart;
    for (const it of slotItems) {
      const gap = INTER_WORK_SEC + spare;
      const startMs = Math.round(t);
      t += (it.durationSec + gap) * 1000;
      items.push({ ...it, index: items.length, startMs, endMs: Math.round(t) });
    }
  }

  if (dayPlanCache.size > 3) dayPlanCache.delete(dayPlanCache.keys().next().value as string);
  dayPlanCache.set(dayKey, items);
  return items;
}

/** The items of one programme slot (kept for the playbill / EPG). */
export function planConcertBill(ms: number): { slot: OpusProgrammeSlot; slotSeed: number; bill: PlannedConcertItem[] } {
  const slot = concertSlotAt(ms);
  const slotSeed = fnv1a(`opus:${dateKeyUtc(ms)}:${slot.id}`);
  const bill = planConcertDay(ms).filter((it) => it.slotId === slot.id);
  return { slot, slotSeed, bill };
}

/** Resolve exactly what is on air at UTC timestamp `ms`, and how far into it we are. */
export function concertPositionAt(ms: number): ConcertBroadcastPosition {
  const { slot, slotSeed, bill } = planConcertBill(ms);
  const day = planConcertDay(ms);
  let idx = day.findIndex((it) => ms >= it.startMs && ms < it.endMs);
  if (idx < 0) idx = ms < (day[0]?.startMs ?? 0) ? 0 : day.length - 1;
  let currentItem = day[idx];
  let secIntoItem = Math.max(0, (ms - currentItem.startMs) / 1000);
  const nextOf = (i: number) => day[i + 1] ?? planConcertDay(day[i].endMs + 1000)[0];
  // In the applause gap after a work: the next work is "starting now"
  if (secIntoItem > currentItem.durationSec - 4) {
    currentItem = nextOf(idx);
    idx = day.indexOf(currentItem);
    secIntoItem = 0;
  }
  const nextItem = idx >= 0 ? nextOf(idx) : planConcertDay(currentItem.endMs + 1000)[1] ?? currentItem;
  const d = new Date(ms);
  return {
    slot,
    slotSeed,
    bill,
    currentItem,
    nextItem,
    secIntoHour: d.getUTCMinutes() * 60 + d.getUTCSeconds(),
    secIntoItem,
  };
}

/**
 * Materialize a planned item into a playable `OpusScore`. Complete works are fetched from the
 * score archive (all movements, joined); generative items are composed on the spot.
 */
export async function buildConcertItemScore(
  item: PlannedConcertItem,
  opts: { deviceSeed: number; venueOverride?: AcousticVenueId | null },
): Promise<OpusScore> {
  let score: OpusScore;
  if (item.kind === 'full-work' && item.workKey) {
    const work = fullWorkByKey(item.workKey);
    if (!work) throw new Error(`Unknown work ${item.workKey}`);
    score = await loadFullWorkScore(work);
  } else if (item.kind === 'masterwork' && item.masterworkId) {
    score = buildMasterworkById(item.masterworkId);
  } else if (item.kind === 'piano-concerto') {
    score = composePianoConcerto({ seed: item.seed, era: item.era, venue: opts.venueOverride ?? item.venue });
  } else if (item.kind === 'device-symphony') {
    score = composeDeviceSymphony({
      deviceSeed: opts.deviceSeed,
      editionIndex: item.seed % 12,
      era: item.era,
      venue: opts.venueOverride ?? item.venue,
    });
  } else {
    score = composeSymphony({ seed: item.seed, provenance: 'shared-generative', era: item.era, venue: opts.venueOverride ?? item.venue });
  }
  if (opts.venueOverride) score = { ...score, venue: opts.venueOverride };
  return score;
}

/**
 * What a player should perform right now: the on-air item and where to join it. Joining within the
 * first 25 s starts the work from the top (nobody wants to miss an opening for a few seconds).
 */
export function onAirJoinPoint(ms: number): { item: PlannedConcertItem; offsetSec: number } {
  const pos = concertPositionAt(ms);
  const off = pos.secIntoItem < 25 ? 0 : pos.secIntoItem;
  return { item: pos.currentItem, offsetSec: off };
}

/**
 * After a work ends on a device: what to play next. If the device finished early (the on-air
 * item is still the one that just ended) it moves straight on to the next work from the top;
 * otherwise it rejoins whatever is on air now.
 */
export function nextAfterFinished(ms: number, finished: PlannedConcertItem | null): { item: PlannedConcertItem; offsetSec: number } {
  const pos = concertPositionAt(ms);
  if (finished && pos.currentItem.startMs === finished.startMs && pos.currentItem.index === finished.index) {
    return { item: pos.nextItem, offsetSec: 0 };
  }
  if (finished && pos.currentItem.startMs <= finished.startMs) {
    return { item: pos.nextItem, offsetSec: 0 };
  }
  return onAirJoinPoint(ms);
}

/** Complete works from the archive that belong to each Instrument Focus stretch. */
const FOCUS_POOLS: Record<OpusInstrumentFocus, (w: FullWork) => boolean> = {
  'piano-concertos': (w) => w.kind === 'keyboard' && !/harpsichord|clavier/i.test(w.forces) && w.era !== 'Baroque',
  'solo-piano': (w) => w.kind === 'keyboard' && !/harpsichord|clavier/i.test(w.forces),
  'strings-chamber': (w) => w.kind === 'quartet' || w.kind === 'strings',
  'winds-brass': (w) => w.kind === 'symphonic' && w.rigs.filter((r) => WIND_BRASS_RIGS.has(r)).length >= 5,
  'baroque-plucked': (w) => w.era === 'Baroque' && (w.kind === 'symphonic' || w.kind === 'strings' || (w.kind === 'keyboard' && /harpsichord|clavier/i.test(w.forces))),
  'full-philharmonic': (w) => w.kind === 'symphonic',
};
const WIND_BRASS_RIGS = new Set<string>(['flute', 'piccolo', 'oboe', 'englishHorn', 'clarinet', 'bassClarinet', 'bassoon', 'frenchHorn', 'trumpet', 'trombone', 'bassTrombone', 'tuba']);
/** How often a stretch slots in a freshly composed full-length work (0 = never). */
const FOCUS_GENERATIVE_EVERY: Record<OpusInstrumentFocus, number> = {
  'piano-concertos': 2, // the archive has no piano concertos with orchestra: every other work is a composed 3-movement concerto
  'solo-piano': 0,
  'strings-chamber': 0,
  'winds-brass': 0,
  'baroque-plucked': 0,
  'full-philharmonic': 6,
};

/** The stretch's running order: every complete work in its pool, shuffled once per device seed. */
export function instrumentFocusOrder(focus: OpusInstrumentFocus, seedBase = 0x8401): FullWork[] {
  const pool = FULL_WORKS.filter(FOCUS_POOLS[focus]);
  const rnd = mulberry(fnv1a(`opus:focus-order:${focus}:${seedBase >>> 0}`));
  const order = [...pool];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** What the `workIndex`-th item of a stretch is, without loading it. */
export function instrumentFocusItem(
  focus: OpusInstrumentFocus,
  workIndex: number,
  seedBase = 0x8401,
): { kind: 'full-work'; work: FullWork } | { kind: 'generative' } {
  const idx = Math.max(0, Math.floor(workIndex));
  const every = FOCUS_GENERATIVE_EVERY[focus];
  const order = instrumentFocusOrder(focus, seedBase);
  if (order.length === 0 || (every > 0 && idx % every === every - 1)) return { kind: 'generative' };
  const archiveIdx = every > 0 ? idx - Math.floor((idx + 1) / every) : idx;
  return { kind: 'full-work', work: order[archiveIdx % order.length] };
}

/**
 * Build the `workIndex`-th continuous work in an on-demand Instrument Focus stretch. Every item
 * is a COMPLETE work (all movements) from the score archive, or, where the archive has none
 * (piano concertos), a freshly composed full-length work.
 */
export async function buildInstrumentFocusWork(
  focus: OpusInstrumentFocus,
  workIndex: number,
  opts: { seedBase?: number; venueOverride?: AcousticVenueId | null } = {},
): Promise<OpusScore> {
  const spec = OPUS_INSTRUMENT_FOCUSES.find((f) => f.id === focus) ?? OPUS_INSTRUMENT_FOCUSES[0];
  const seedBase = (opts.seedBase ?? 0x8401) >>> 0;
  const item = instrumentFocusItem(spec.id, workIndex, seedBase);
  let score: OpusScore;
  if (item.kind === 'full-work') {
    score = await loadFullWorkScore(item.work);
  } else {
    const genSeed = fnv1a(`opus:focus:${spec.id}:${seedBase}:${workIndex}`);
    score = spec.includesPianoConcerto
      ? composePianoConcerto({ seed: genSeed, venue: opts.venueOverride ?? spec.defaultVenue })
      : composeSymphony({ seed: genSeed, provenance: 'shared-generative', venue: opts.venueOverride ?? spec.defaultVenue });
  }
  return opts.venueOverride ? { ...score, venue: opts.venueOverride } : score;
}

/** Generate upcoming 24-hour EPG guide rows for Plajah TV Guide (`PlajahEpgGuide`). */
export function opusEpg(fromMs: number, hoursAhead = 24): Array<{
  startMs: number;
  endMs: number;
  slotId: string;
  title: string;
  subtitle: string;
  instrumentFocus: OpusInstrumentFocus;
  focusLabel: string;
  venue: AcousticVenueId;
  featuredWork: string;
}> {
  const rows: Array<{
    startMs: number;
    endMs: number;
    slotId: string;
    title: string;
    subtitle: string;
    instrumentFocus: OpusInstrumentFocus;
    focusLabel: string;
    venue: AcousticVenueId;
    featuredWork: string;
  }> = [];
  const startHourMs = Math.floor(fromMs / 3_600_000) * 3_600_000;
  for (let h = 0; h < hoursAhead; h++) {
    const t = startHourMs + h * 3_600_000;
    const { slot } = planConcertBill(t);
    const onAir = concertPositionAt(t).currentItem;
    rows.push({
      startMs: t,
      endMs: t + 3_600_000,
      slotId: slot.id,
      title: slot.name,
      subtitle: slot.subtitle,
      instrumentFocus: slot.instrumentFocus,
      focusLabel: slot.focusLabel,
      venue: slot.defaultVenue,
      featuredWork: `${onAir.composerPreview} — ${onAir.titlePreview}`,
    });
  }
  return rows;
}
