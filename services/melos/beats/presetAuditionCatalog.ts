// Unified catalog of all 1,013+ factory presets across all 14 Chora instruments, built for
// instant search, vibe/section filtering, and zero-latency MIDI controller auditioning.

import { newGrooveDoc, type ArrangeTrack, type InstrumentType } from './grooveDoc';
import { makeInstrumentTrack } from './instrumentFactory';
import { applyPresetToDoc } from './presetHub';
import { CHORDS } from '../theory';
import { FACTORY_PRESETS as ONDA_PRESETS } from '../instruments/onda/presets';
import { VOLTA_PRESETS, VOLTA_CATEGORY_LABELS } from '../instruments/volta/presets';
import { CLAVIS_PRESETS, CLAVIS_CATEGORY_LABELS } from '../instruments/clavis/presets';
import { ELEKTRA_PRESETS, ELEKTRA_CATEGORY_LABELS } from '../instruments/elektra/presets';
import { FULGUR_PRESETS, FULGUR_CATEGORY_LABELS } from '../instruments/fulgur/presets';
import { KLASMA_PRESETS, KLASMA_CATEGORY_LABELS } from '../instruments/klasma/presets';
import { GRAVIS_PRESETS, GRAVIS_CATEGORY_LABELS } from '../instruments/gravis/presets';
import { AURA_PRESETS, AURA_CATEGORY_LABELS } from '../instruments/aura/presets';
import { A as AURA_A } from '../instruments/aura/params';
import { BAJO_PRESETS } from '../instruments/bajo/presets';
import { G as BAJO_G } from '../instruments/bajo/params';
import { VELA_PRESETS } from '../instruments/vela/presets';
import { CANTUS_PRESETS, ISON_PRESETS, PNEUMA_PRESETS } from '../instruments/vela/suite';
import { ARCO_PRESETS, CORNU_PRESETS, AULOS_PRESETS } from '../instruments/orchestra/presets';
import { LYRA_PRESETS } from '../instruments/lyra/presets';
import { LYRA_MODEL_LABELS } from '../instruments/lyra/params';
import { SOMA_PRESETS, SOMA_CATEGORY_LABELS } from '../instruments/soma/presets';
import { TONOS_PRESETS } from '../instruments/tonos/presets';
import { TONOS_INSTRUMENTS, TONOS_REGIONS } from '../instruments/tonos/catalog';

export type AuditionVibe =
  | 'arp'
  | 'gated'
  | 'edm'
  | 'hiphop'
  | 'rnb'
  | 'cinematic'
  | 'rock-metal'
  | 'fx';

export interface AuditionEngineMeta {
  id: InstrumentType;
  label: string;
  shortRole: string;
  group: 'synth' | 'orchestra' | 'acoustic';
  accent: string;
  defaultNote: number;
}

export const AUDITION_ENGINES: AuditionEngineMeta[] = [
  { id: 'onda', label: 'ONDA', shortRole: 'Wavetable & VA Flagship', group: 'synth', accent: '#00DAF3', defaultNote: 60 },
  { id: 'volta', label: 'VOLTA', shortRole: 'Circuit-Modeled Super-Synth', group: 'synth', accent: '#F59E0B', defaultNote: 60 },
  { id: 'clavis', label: 'CLAVIS', shortRole: 'Concert Pianos, Pipe & B3 Organs', group: 'acoustic', accent: '#EAB308', defaultNote: 60 },
  { id: 'elektra', label: 'ELEKTRA', shortRole: 'Rhodes, Wurlitzer, Clavinet & CP-70', group: 'acoustic', accent: '#38BDF8', defaultNote: 60 },
  { id: 'fulgur', label: 'FULGUR', shortRole: 'Physical Electric Guitar & Tube Amps', group: 'acoustic', accent: '#EF4444', defaultNote: 52 },
  { id: 'gravis', label: 'GRAVIS', shortRole: 'Physical Electric Bass', group: 'acoustic', accent: '#F97316', defaultNote: 40 },
  { id: 'aura', label: 'AURA', shortRole: 'Vintage Analog & Tape Poly', group: 'synth', accent: '#F472B6', defaultNote: 60 },
  { id: 'klasma', label: 'KLASMA', shortRole: 'Growl, Wobble, Reese & Neuro Bass', group: 'synth', accent: '#A3E635', defaultNote: 36 },
  { id: 'bajo', label: 'BAJO', shortRole: 'Sub, 808 & Ghost-Gate Bass', group: 'synth', accent: '#FF6B35', defaultNote: 36 },
  { id: 'vela', label: 'VELA', shortRole: 'Modal Harmonic Synth', group: 'synth', accent: '#A78BFA', defaultNote: 60 },
  { id: 'cantus', label: 'CANTUS', shortRole: 'Vocal Overtone Choir', group: 'synth', accent: '#E879F9', defaultNote: 60 },
  { id: 'ison', label: 'ISON', shortRole: 'Sacred & Cinema Drone', group: 'synth', accent: '#818CF8', defaultNote: 48 },
  { id: 'pneuma', label: 'PNEUMA', shortRole: 'Breath & Air Texture', group: 'synth', accent: '#38BDF8', defaultNote: 60 },
  { id: 'lyra', label: 'LYRA', shortRole: 'Guitars, Keys, Horns & Strings', group: 'acoustic', accent: '#FBBF24', defaultNote: 60 },
  { id: 'arco', label: 'ARCO', shortRole: 'Symphonic Strings', group: 'orchestra', accent: '#FB7185', defaultNote: 60 },
  { id: 'cornu', label: 'CORNU', shortRole: 'Symphonic Brass', group: 'orchestra', accent: '#F59E0B', defaultNote: 55 },
  { id: 'aulos', label: 'AULOS', shortRole: 'Symphonic Woodwinds', group: 'orchestra', accent: '#34D399', defaultNote: 64 },
  { id: 'soma', label: 'SOMA', shortRole: 'Physical Percussion & Drums', group: 'acoustic', accent: '#EF4444', defaultNote: 48 },
  { id: 'tonos', label: 'TONOS', shortRole: '52 World Plucked & Bowed Strings', group: 'acoustic', accent: '#10B981', defaultNote: 60 },
];

export const AUDITION_ENGINE_MAP = new Map<InstrumentType, AuditionEngineMeta>(
  AUDITION_ENGINES.map((e) => [e.id, e]),
);

export const AUDITION_VIBES: { id: AuditionVibe; label: string; color: string }[] = [
  { id: 'arp', label: 'Arpeggiated', color: '#38BDF8' },
  { id: 'gated', label: 'Gated', color: '#F59E0B' },
  { id: 'edm', label: 'EDM / Club', color: '#00DAF3' },
  { id: 'hiphop', label: 'Hip-Hop / Trap', color: '#FB7185' },
  { id: 'rnb', label: 'R&B / Soul', color: '#C084FC' },
  { id: 'cinematic', label: 'Cinematic', color: '#818CF8' },
  { id: 'rock-metal', label: 'Rock / Metal', color: '#EF4444' },
  { id: 'fx', label: 'Crazy & FX', color: '#2DD4BF' },
];

export interface AuditionPresetItem {
  /** Globally unique key (`${engine}:${presetId}`). */
  uid: string;
  engine: InstrumentType;
  engineLabel: string;
  engineGroup: 'synth' | 'orchestra' | 'acoustic';
  /** Preset ID expected by `presetHub.applyPresetToDoc` (`f_...`). */
  presetId: string;
  name: string;
  category: string;
  tags: string[];
  description: string;
  defaultNote: number;
  hasArp: boolean;
  hasGate: boolean;
  vibes: AuditionVibe[];
  searchHaystack: string;
}

function classifyVibes(
  haystack: string,
  hasArp: boolean,
  hasGate: boolean,
  engine: InstrumentType,
): AuditionVibe[] {
  const vibes: AuditionVibe[] = [];
  if (hasArp) vibes.push('arp');
  if (hasGate) vibes.push('gated');

  if (/\b(edm|trance|house|techno|dubstep|dnb|drum ?& ?bass|future ?bass|psytrance|rave|club|hyperpop|ukg|garage|electro|acid|supersaw|reese|neuro|riddim|hardstyle|melodic techno|big room|festival|synthwave|afro house|amapiano)\b/.test(haystack)) {
    vibes.push('edm');
  }
  if (/\b(hip[- ]?hop|trap|drill|boom ?bap|808|g[- ]?funk|lo[- ]?fi|chillhop|phonk|atlanta|memphis|west coast|trap soul)\b/.test(haystack)) {
    vibes.push('hiphop');
  }
  if (/\b(r&b|rnb|neo[- ]?soul|soul|gospel|funk|boogie|rhodes|wurli|quiet storm|smooth jazz|talkbox|suitcase|slow jam)\b/.test(haystack)) {
    vibes.push('rnb');
  }
  if (
    engine === 'arco' || engine === 'cornu' || engine === 'aulos' || engine === 'ison' || engine === 'pneuma'
    || /\b(cinema|cinematic|trailer|score|scoring|film|horror|sci[- ]?fi|fantasy|orchestr|epic|noir|thriller|suspense|drone|ambient|pad|choir|soundtrack|imax|hans|blade runner|cyberpunk|cathedral|symphon)\b/.test(haystack)
  ) {
    vibes.push('cinematic');
  }
  if (/\b(rock|metal|nu[- ]?metal|numetal|djent|grunge|punk|thrash|doom|sludge|shoegaze|industrial|distort|fuzz|shred|recto|chug|blues|deftones|sabbath|breakdown|guitar)\b/.test(haystack)) {
    vibes.push('rock-metal');
  }
  if (/\b(fx|riser|impact|glitch|laser|crazy|chaos|downlifter|sub drop|alien|noise|siren|experimental|idm|sweep|scrape|meltdown|telemetry|zap|mutant|weird)\b/.test(haystack)) {
    vibes.push('fx');
  }
  return vibes;
}

function makeItem(input: {
  engine: InstrumentType;
  presetId: string;
  name: string;
  category: string;
  tags?: string[];
  description: string;
  defaultNote?: number;
  hasArp: boolean;
  hasGate: boolean;
}): AuditionPresetItem {
  const meta = AUDITION_ENGINE_MAP.get(input.engine)!;
  const tags = (input.tags ?? []).filter(Boolean);
  const searchHaystack = `${meta.label} ${input.name} ${input.category} ${tags.join(' ')} ${input.description}`.toLowerCase();
  const vibes = classifyVibes(searchHaystack, input.hasArp, input.hasGate, input.engine);
  return {
    uid: `${input.engine}:${input.presetId}`,
    engine: input.engine,
    engineLabel: meta.label,
    engineGroup: meta.group,
    presetId: input.presetId,
    name: input.name,
    category: input.category,
    tags,
    description: input.description,
    defaultNote: input.defaultNote ?? meta.defaultNote,
    hasArp: input.hasArp,
    hasGate: input.hasGate,
    vibes,
    searchHaystack,
  };
}

let cachedCatalog: AuditionPresetItem[] | null = null;

/** Complete catalog of all factory presets across all 14 Chora instruments (cached singleton). */
export function getAuditionCatalog(): AuditionPresetItem[] {
  if (cachedCatalog) return cachedCatalog;
  const out: AuditionPresetItem[] = [];

  for (const p of ONDA_PRESETS) {
    out.push(makeItem({
      engine: 'onda',
      presetId: `f_${p.name}`,
      name: p.name,
      category: p.category || 'Synth',
      tags: p.tags,
      description: p.description || '',
      defaultNote: p.category === 'Bass' ? 36 : 60,
      hasArp: Boolean(p.arp?.enabled),
      hasGate: Boolean(p.gate || p.category === 'Gated'),
    }));
  }

  for (const p of VOLTA_PRESETS) {
    const cat = VOLTA_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'volta',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, p.era],
      description: p.circuitNotes || '',
      defaultNote: /\bbass\b|808|sub/i.test(`${cat} ${p.name}`) ? 36 : 60,
      hasArp: Boolean(p.arp?.enabled),
      hasGate: Boolean(p.gate || p.category === 'gated'),
    }));
  }

  for (const p of CLAVIS_PRESETS) {
    const cat = CLAVIS_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'clavis',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, 'piano', 'organ', 'keys', 'acoustic'],
      description: p.description || '',
      defaultNote: 60,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of KLASMA_PRESETS) {
    const cat = KLASMA_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'klasma',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, ...p.genres, 'bass', 'dubstep', 'drum and bass'],
      description: p.description || '',
      defaultNote: p.note,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of ELEKTRA_PRESETS) {
    const cat = ELEKTRA_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'elektra',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, 'electric piano', 'keys', 'rhodes', 'wurlitzer', 'clavinet'],
      description: p.description || '',
      defaultNote: 60,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of FULGUR_PRESETS) {
    const cat = FULGUR_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'fulgur',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, 'guitar', 'electric guitar', 'amp', 'rock'],
      description: p.description || '',
      defaultNote: 52,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of GRAVIS_PRESETS) {
    const cat = GRAVIS_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'gravis',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, 'bass', 'electric bass', 'fingerstyle', 'slap', 'fretless'],
      description: p.description || '',
      defaultNote: 40,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of AURA_PRESETS) {
    const cat = AURA_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'aura',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [String(p.year), p.inspiration],
      description: `${p.year} · ${p.inspiration} — ${p.description}`,
      defaultNote: /\bbass\b|808|sub/i.test(`${cat} ${p.name}`) ? 36 : 60,
      hasArp: Boolean(p.arp?.enabled),
      hasGate: p.params[AURA_A.GATE_ON] === 1 || p.category === 'gatedPulse',
    }));
  }

  for (const p of BAJO_PRESETS) {
    out.push(makeItem({
      engine: 'bajo',
      presetId: `f_${p.id}`,
      name: p.name,
      category: p.genre,
      tags: [p.genre, 'bass'],
      description: p.description || '',
      defaultNote: 36,
      hasArp: Boolean(p.arp?.enabled),
      hasGate: p.params[BAJO_G.ENABLE] === 1 || p.genre === 'Gated',
    }));
  }

  for (const p of VELA_PRESETS) {
    out.push(makeItem({
      engine: 'vela',
      presetId: `f_${p.id}`,
      name: p.name,
      category: p.family,
      tags: [p.family, 'modal'],
      description: p.description || p.blurb || '',
      defaultNote: 60,
      hasArp: Boolean(p.arp?.enabled),
      hasGate: Boolean(p.gate || p.family.toLowerCase().includes('gate')),
    }));
  }

  const suiteBanks: Array<[InstrumentType, typeof CANTUS_PRESETS]> = [
    ['cantus', CANTUS_PRESETS],
    ['ison', ISON_PRESETS],
    ['pneuma', PNEUMA_PRESETS],
  ];
  for (const [eng, bank] of suiteBanks) {
    for (const p of bank) {
      out.push(makeItem({
        engine: eng,
        presetId: `f_${p.id}`,
        name: p.name,
        category: p.family,
        tags: [p.family, eng],
        description: p.description || p.blurb || '',
        defaultNote: eng === 'ison' ? 48 : 60,
        hasArp: Boolean(p.arp?.enabled),
        hasGate: Boolean(p.gate || p.family.toLowerCase().includes('gate')),
      }));
    }
  }

  const orchBanks: Array<[InstrumentType, string, typeof ARCO_PRESETS]> = [
    ['arco', 'ARCO Strings', ARCO_PRESETS],
    ['cornu', 'CORNU Brass', CORNU_PRESETS],
    ['aulos', 'AULOS Woodwinds', AULOS_PRESETS],
  ];
  for (const [eng, cat, bank] of orchBanks) {
    for (const p of bank) {
      out.push(makeItem({
        engine: eng,
        presetId: `f_${p.id}`,
        name: p.name,
        category: cat,
        tags: [eng, 'orchestra', 'cinematic'],
        description: p.description || '',
        defaultNote: eng === 'cornu' ? 55 : eng === 'aulos' ? 64 : 60,
        hasArp: false,
        hasGate: false,
      }));
    }
  }

  for (const p of LYRA_PRESETS) {
    const cat = LYRA_MODEL_LABELS[p.model] ?? p.model;
    out.push(makeItem({
      engine: 'lyra',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.model, cat],
      description: p.description || '',
      defaultNote: p.defaultNote ?? 60,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of SOMA_PRESETS) {
    const cat = SOMA_CATEGORY_LABELS[p.category] ?? p.category;
    out.push(makeItem({
      engine: 'soma',
      presetId: `f_${p.id}`,
      name: p.name,
      category: cat,
      tags: [p.category, 'percussion', 'drums'],
      description: `${p.origin} · ${p.acoustics} — ${p.description}`,
      defaultNote: p.defaultNote ?? 48,
      hasArp: false,
      hasGate: false,
    }));
  }

  for (const p of TONOS_PRESETS) {
    const instInfo = TONOS_INSTRUMENTS[p.instrument];
    const regionLabel = TONOS_REGIONS.find((r) => r.id === instInfo?.region)?.label ?? 'World Strings';
    out.push(makeItem({
      engine: 'tonos',
      presetId: `f_${p.id}`,
      name: p.name,
      category: regionLabel,
      tags: [instInfo?.name ?? 'string', regionLabel],
      description: p.description || '',
      defaultNote: 60,
      hasArp: false,
      hasGate: false,
    }));
  }

  cachedCatalog = out;
  return out;
}

export interface AuditionFilter {
  /** 'all' | 'synths' | specific InstrumentType */
  engine?: 'all' | 'synths' | InstrumentType;
  vibe?: AuditionVibe | null;
  category?: string | null;
  query?: string;
  favoritesOnly?: boolean;
  favorites?: ReadonlySet<string>;
}

export function filterAuditionPresets(
  catalog: readonly AuditionPresetItem[],
  f: AuditionFilter,
): AuditionPresetItem[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  return catalog.filter((item) => {
    if (f.engine === 'synths' && item.engineGroup !== 'synth') return false;
    if (f.engine && f.engine !== 'all' && f.engine !== 'synths' && item.engine !== f.engine) return false;
    if (f.vibe && !item.vibes.includes(f.vibe)) return false;
    if (f.category && item.category !== f.category) return false;
    if (f.favoritesOnly && (!f.favorites || !f.favorites.has(item.uid))) return false;
    if (terms.length > 0 && !terms.every((t) => item.searchHaystack.includes(t))) return false;
    return true;
  });
}

export function auditionEngineCounts(catalog: readonly AuditionPresetItem[]): Record<string, number> {
  const counts: Record<string, number> = { all: catalog.length, synths: 0 };
  for (const e of AUDITION_ENGINES) counts[e.id] = 0;
  for (const item of catalog) {
    counts[item.engine] = (counts[item.engine] ?? 0) + 1;
    if (item.engineGroup === 'synth') counts.synths++;
  }
  return counts;
}

/** Build an ephemeral ArrangeTrack with the exact serialized patch + Arp/Gate NoteFX for any preset. */
export function buildAuditionTrack(item: AuditionPresetItem): ArrangeTrack {
  const doc = newGrooveDoc('Audition');
  const track = makeInstrumentTrack(item.engine, 0);
  doc.arrangement.push(track);
  applyPresetToDoc(doc, track.id, item.presetId);
  return track;
}

/** Expand a pressed MIDI note by an optional chord ID (from CHORDS in theory.ts). */
export function expandAuditionChord(rootKey: number, chordId: string | null, engine?: InstrumentType): number[] {
  const clamped = Math.max(0, Math.min(127, Math.round(rootKey)));
  if (!chordId || engine === 'soma') return [clamped];
  const def = CHORDS.find((c) => c.id === chordId);
  if (!def) return [clamped];
  return def.intervals
    .map((semi) => Math.round(clamped + semi))
    .filter((k) => k >= 0 && k <= 127);
}
