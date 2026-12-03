// Opus 8.4 — 24/7 Grand Concert Hall Broadcast Schedule & EPG.
//
// Follows Endless Hour (`generativeChannel.ts`) and Pulse (`schedule.ts`):
//   • Pure, deterministic function of the UTC clock (`opus:<YYYY-MM-DD>:<slotHour>`).
//   • Nine curated concert programmes across the 24-hour day, blending Public-Domain Masterworks,
//     On-Platform Catalog Scores, Broadcast Generative Symphonies, and designated Device-Unique
//     Symphony Premiere slots!

import { MASTERWORK_CATALOG, buildMasterworkById } from './repertoireCatalog';
import { composeDeviceSymphony, composePianoConcerto, composeSymphony, fnv1a } from './symphonyComposer';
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
    description: 'Mozart K. 467, Beethoven “Emperor”, Rachmaninoff No. 2, Chopin, and original 3-movement Piano Concertos.',
    defaultVenue: 'musikverein-hall',
    masterworkIds: ['pd-rachmaninoff-pc2', 'pd-mozart-k467-andante', 'pd-beethoven-emperor', 'pd-chopin-prelude-15', 'pd-beethoven-moonlight', 'pd-chopin-op9-2'],
    includesPianoConcerto: true,
  },
  {
    id: 'solo-piano',
    label: 'Solo Piano & Nocturnes Stretch',
    shortLabel: 'Solo Piano',
    description: 'Uninterrupted 1926 Golden-Era Concert Grand piano masterworks — Chopin, Beethoven, Debussy, Satie, and Bach.',
    defaultVenue: 'vienna-salon',
    masterworkIds: ['pd-chopin-prelude-15', 'pd-beethoven-moonlight', 'pd-chopin-op9-2', 'pd-debussy-clair-de-lune', 'pd-satie-gymnopedie-1', 'pd-beethoven-fur-elise', 'pd-bach-bwv846'],
  },
  {
    id: 'strings-chamber',
    label: 'Strings & Chamber Quartets Stretch',
    shortLabel: 'Strings & Chamber',
    description: 'Velvety Cremonese strings — Haydn Emperor Quartet, Mozart Serenades, Bach Cello Suites, Air & Pachelbel Canon.',
    defaultVenue: 'vienna-salon',
    masterworkIds: ['pd-haydn-emperor', 'pd-mozart-k525', 'pd-bach-air', 'pd-bach-bwv1007', 'pd-pachelbel-canon'],
  },
  {
    id: 'winds-brass',
    label: 'Woodwinds & Philharmonic Brass Stretch',
    shortLabel: 'Winds & Brass',
    description: 'Mozart Clarinet Concerto K. 622, 4-horn orchestral masterworks, and noble symphonic brass & woodwind repertoire.',
    defaultVenue: 'musikverein-hall',
    masterworkIds: ['pd-mozart-k622-adagio', 'pd-beethoven-5', 'pd-mozart-k550', 'pd-beethoven-9-ode'],
    includesSymphony: true,
  },
  {
    id: 'baroque-plucked',
    label: 'Baroque Violins & Clavier Stretch',
    shortLabel: 'Baroque & Clavier',
    description: 'Vivaldi Four Seasons, Bach Well-Tempered Clavier, Pachelbel Canon, and vaulted Leipzig stone chapel acoustics.',
    defaultVenue: 'baroque-chapel',
    masterworkIds: ['pd-vivaldi-spring', 'pd-bach-bwv846', 'pd-pachelbel-canon', 'pd-bach-air', 'pd-bach-bwv1007'],
  },
  {
    id: 'full-philharmonic',
    label: 'Full Philharmonic Symphony & Gala Stretch',
    shortLabel: 'Full Philharmonic',
    description: 'Complete Beethoven & Mozart symphonies, Grand Piano Concertos, and freshly composed 4-movement Philharmonic premieres.',
    defaultVenue: 'musikverein-hall',
    masterworkIds: ['pd-beethoven-5', 'pd-rachmaninoff-pc2', 'pd-mozart-k550', 'pd-beethoven-9-ode', 'pd-beethoven-emperor'],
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
    name: 'Vienna String Quartet Salon',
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
    defaultVenue: 'musikverein-hall',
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
    defaultVenue: 'musikverein-hall',
    paintingFocus: ['romantic-landscape', 'baroque-chiaroscuro'],
    masterworkIds: ['pd-beethoven-5', 'pd-beethoven-9-ode', 'pd-mozart-k550'],
    includesSymphony: true, includesDevicePremiere: true,
  },
  {
    startHourUtc: 20, endHourUtc: 22, id: 'evening-gala',
    name: 'Evening Gala Concert',
    subtitle: 'Grand Golden Hall gala uniting great Piano Concertos, Beethoven & Mozart symphonies, and bespoke premieres.',
    instrumentFocus: 'full-philharmonic',
    focusLabel: 'Philharmonic Gala & Concertos',
    eraFocus: ['Romantic', 'Classical', 'Baroque'],
    defaultVenue: 'musikverein-hall',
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

export type ConcertItemKind = 'masterwork' | 'piano-concerto' | 'broadcast-symphony' | 'device-symphony';

export interface PlannedConcertItem {
  index: number;
  kind: ConcertItemKind;
  seed: number;
  masterworkId?: string;
  era: OpusEra;
  venue: AcousticVenueId;
  titlePreview: string;
  composerPreview: string;
}

export interface ConcertBroadcastPosition {
  slot: OpusProgrammeSlot;
  slotSeed: number;
  bill: PlannedConcertItem[];
  currentItem: PlannedConcertItem;
  nextItem: PlannedConcertItem;
  /** Seconds elapsed inside the current hour slot. */
  secIntoHour: number;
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

/** Build the deterministic concert bill for a given UTC hour slot. */
export function planConcertBill(ms: number): { slot: OpusProgrammeSlot; slotSeed: number; bill: PlannedConcertItem[] } {
  const d = new Date(ms);
  const hour = d.getUTCHours();
  const slot = concertSlotAt(ms);
  const slotSeed = fnv1a(`opus:${dateKeyUtc(ms)}:${hour}`);

  const bill: PlannedConcertItem[] = [];
  const mwPool = slot.masterworkIds.length ? slot.masterworkIds : MASTERWORK_CATALOG.map((m) => m.id);
  const rot = slotSeed % mwPool.length;

  const pushMasterwork = (pickIdx: number) => {
    const id = mwPool[(rot + pickIdx) % mwPool.length];
    const meta = MASTERWORK_CATALOG.find((m) => m.id === id) ?? MASTERWORK_CATALOG[0];
    bill.push({
      index: bill.length,
      kind: 'masterwork',
      seed: fnv1a(`opus:mw:${slotSeed}:${bill.length}:${meta.id}`),
      masterworkId: meta.id,
      era: meta.era,
      venue: meta.venue,
      titlePreview: `${meta.title} (${meta.catalogue})`,
      composerPreview: meta.composer,
    });
  };

  // Interleave public-domain masterworks, piano concertos, broadcast symphonies, and device premieres
  pushMasterwork(0);

  if (slot.includesPianoConcerto) {
    const era = slot.eraFocus[slotSeed % slot.eraFocus.length];
    bill.push({
      index: bill.length,
      kind: 'piano-concerto',
      seed: fnv1a(`opus:pconc:${slotSeed}`),
      era,
      venue: slot.defaultVenue,
      titlePreview: `Original ${era} 3-Movement Piano Concerto`,
      composerPreview: 'Opus Generative Orchestra · Piano Concerto',
    });
  } else if (slot.includesSymphony) {
    const era = slot.eraFocus[slotSeed % slot.eraFocus.length];
    bill.push({
      index: bill.length,
      kind: 'broadcast-symphony',
      seed: fnv1a(`opus:bsym:${slotSeed}`),
      era,
      venue: slot.defaultVenue,
      titlePreview: `Broadcast ${era} Symphony in 4 Movements`,
      composerPreview: 'Opus Generative Orchestra',
    });
  } else {
    pushMasterwork(1);
  }

  pushMasterwork(2);

  if (slot.includesDevicePremiere) {
    const era = slot.eraFocus[(slotSeed >>> 4) % slot.eraFocus.length];
    bill.push({
      index: bill.length,
      kind: 'device-symphony',
      seed: fnv1a(`opus:dsym:${slotSeed}`),
      era,
      venue: slot.defaultVenue,
      titlePreview: 'Device-Unique 4-Movement Symphony (Only in Your Room)',
      composerPreview: 'Opus Generative Orchestra · Device Premiere',
    });
  } else {
    pushMasterwork(3);
  }

  return { slot, slotSeed, bill };
}

/** Resolve the exact live broadcast concert position at UTC timestamp `ms`. */
export function concertPositionAt(ms: number): ConcertBroadcastPosition {
  const { slot, slotSeed, bill } = planConcertBill(ms);
  const d = new Date(ms);
  const secIntoHour = d.getUTCMinutes() * 60 + d.getUTCSeconds();
  // Divide hour cleanly across the planned concert bill slots
  const itemIdx = Math.floor((secIntoHour / 3600) * bill.length) % bill.length;
  const currentItem = bill[itemIdx];
  const nextItem = bill[(itemIdx + 1) % bill.length];
  return { slot, slotSeed, bill, currentItem, nextItem, secIntoHour };
}

/** Materialize any `PlannedConcertItem` into a full playable `OpusScore`. */
export function buildConcertItemScore(
  item: PlannedConcertItem,
  opts: { deviceSeed: number; venueOverride?: AcousticVenueId | null },
): OpusScore {
  let score: OpusScore;
  if (item.kind === 'masterwork' && item.masterworkId) {
    score = buildMasterworkById(item.masterworkId);
  } else if (item.kind === 'piano-concerto') {
    score = composePianoConcerto({
      seed: item.seed,
      era: item.era,
      venue: opts.venueOverride ?? item.venue,
    });
  } else if (item.kind === 'device-symphony') {
    score = composeDeviceSymphony({
      deviceSeed: opts.deviceSeed,
      editionIndex: item.seed % 12,
      era: item.era,
      venue: opts.venueOverride ?? item.venue,
    });
  } else {
    score = composeSymphony({
      seed: item.seed,
      provenance: 'shared-generative',
      era: item.era,
      venue: opts.venueOverride ?? item.venue,
    });
  }
  if (opts.venueOverride) {
    score = { ...score, venue: opts.venueOverride };
  }
  return score;
}

/**
 * Build the `workIndex`-th continuous work in an on-demand Instrument Focus stretch
 * (e.g. a dedicated Piano Concertos stretch, Solo Piano stretch, or Strings & Chamber stretch).
 */
export function buildInstrumentFocusWork(
  focus: OpusInstrumentFocus,
  workIndex: number,
  opts: { seedBase?: number; venueOverride?: AcousticVenueId | null } = {},
): OpusScore {
  const spec = OPUS_INSTRUMENT_FOCUSES.find((f) => f.id === focus) ?? OPUS_INSTRUMENT_FOCUSES[0];
  const seedBase = (opts.seedBase ?? 0x8401) >>> 0;
  const idx = Math.max(0, Math.floor(workIndex));
  const poolLen = spec.masterworkIds.length;
  const hasGen = Boolean(spec.includesPianoConcerto || spec.includesSymphony);
  const cycleLen = hasGen ? poolLen + 1 : poolLen;
  const pos = idx % cycleLen;

  let score: OpusScore;
  if (hasGen && pos === poolLen) {
    const genSeed = fnv1a(`opus:focus:${focus}:${seedBase}:${idx}`);
    score = spec.includesPianoConcerto
      ? composePianoConcerto({ seed: genSeed, venue: opts.venueOverride ?? spec.defaultVenue })
      : composeSymphony({ seed: genSeed, provenance: 'shared-generative', venue: opts.venueOverride ?? spec.defaultVenue });
  } else {
    score = buildMasterworkById(spec.masterworkIds[pos % poolLen]);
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
    const { slot, bill } = planConcertBill(t);
    rows.push({
      startMs: t,
      endMs: t + 3_600_000,
      slotId: slot.id,
      title: slot.name,
      subtitle: slot.subtitle,
      instrumentFocus: slot.instrumentFocus,
      focusLabel: slot.focusLabel,
      venue: slot.defaultVenue,
      featuredWork: bill[0]?.titlePreview ?? 'Classical Masterworks',
    });
  }
  return rows;
}
