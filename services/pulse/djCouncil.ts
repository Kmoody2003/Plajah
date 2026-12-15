// Pulse 8.3 — The booth: the DJ council designs each hour's set.
//
// A set used to follow one fixed energy curve per daypart. Now a lead DJ (two others in the booth at
// a lighter vote) chooses a journey for the hour: where the set takes the listener, in named
// chapters, with the energy arc that gets there and a liner note in the lead DJ's words. The arc
// stays inside the daypart's band, so Afterhours still feels like Afterhours. Each track gets a role
// in the journey (opener, lifter, peak, breather, turn, closer), and the lead DJ's key habit shapes
// how the set moves round the Camelot wheel.
//
// Eight original personas. Pure and deterministic from the hour's slot seed, so every screen plays
// the same set. It draws from its own random stream and never disturbs planSet's.

import { fnv1a, mulberry32 } from './algorithms';
import type { DaypartDef, DaypartId } from './schedule';

export type TrackRole = 'opener' | 'lifter' | 'peak' | 'breather' | 'turn' | 'closer';
export type KeyHabit = 'home' | 'climb' | 'bold';

export type JourneyId = 'long-climb' | 'descent-return' | 'two-peaks' | 'slow-sunrise' | 'drive-home' | 'tide' | 'heartbeat' | 'noir-rodeo';

export interface Journey {
  id: JourneyId;
  name: string;
  /** Where this journey takes the listener, in one line. */
  promise: string;
  /** 0..1 energy across the hour, before it is fitted to the daypart's band. */
  shape: (u: number) => number;
  /** Where the hour's parts begin (0..1) and what each part is for. */
  chapters: Array<{ at: number; name: string; mood: string }>;
}

export const JOURNEYS: Record<JourneyId, Journey> = {
  'long-climb': {
    id: 'long-climb', name: 'The long climb', promise: 'We start low and we keep going up.',
    shape: (u) => 0.08 + 0.92 * Math.pow(u, 1.35),
    chapters: [{ at: 0, name: 'Base camp', mood: 'patient' }, { at: 0.45, name: 'The ascent', mood: 'rising' }, { at: 0.8, name: 'Summit', mood: 'euphoric' }],
  },
  'descent-return': {
    id: 'descent-return', name: 'Descent and return', promise: 'We go down deep, then we come back up together.',
    shape: (u) => 0.55 + 0.45 * Math.cos(u * Math.PI * 2),
    chapters: [{ at: 0, name: 'Surface', mood: 'bright' }, { at: 0.3, name: 'The deep', mood: 'inward' }, { at: 0.65, name: 'Coming up', mood: 'hopeful' }],
  },
  'two-peaks': {
    id: 'two-peaks', name: 'Two peaks and a valley', promise: 'Up twice, with a valley to breathe in between.',
    shape: (u) => 0.25 + 0.75 * Math.pow(Math.abs(Math.sin(u * Math.PI * 2)), 0.8) * (u > 0.5 ? 1 : 0.85),
    chapters: [{ at: 0, name: 'First rise', mood: 'driving' }, { at: 0.42, name: 'The valley', mood: 'tender' }, { at: 0.6, name: 'Second peak', mood: 'all in' }],
  },
  'slow-sunrise': {
    id: 'slow-sunrise', name: 'Slow sunrise', promise: 'It warms up so slowly you only notice it once it is bright.',
    shape: (u) => 0.12 + 0.6 * u + 0.18 * Math.sin(u * Math.PI),
    chapters: [{ at: 0, name: 'First light', mood: 'hushed' }, { at: 0.5, name: 'Warmth', mood: 'open' }, { at: 0.85, name: 'Full day', mood: 'glowing' }],
  },
  'drive-home': {
    id: 'drive-home', name: 'The drive home', promise: 'We start loud and ease off, mile by mile.',
    shape: (u) => 0.9 - 0.75 * Math.pow(u, 1.2),
    chapters: [{ at: 0, name: 'Still buzzing', mood: 'loud' }, { at: 0.4, name: 'Open road', mood: 'steady' }, { at: 0.75, name: 'Streetlights', mood: 'reflective' }],
  },
  tide: {
    id: 'tide', name: 'The tide', promise: 'It comes in, goes out, and comes in higher.',
    shape: (u) => 0.5 + 0.38 * Math.sin(u * Math.PI * 3 - Math.PI / 2) * (0.6 + 0.4 * u),
    chapters: [{ at: 0, name: 'Low water', mood: 'calm' }, { at: 0.33, name: 'Swell', mood: 'surging' }, { at: 0.66, name: 'High water', mood: 'vast' }],
  },
  heartbeat: {
    id: 'heartbeat', name: 'Heartbeat', promise: 'One steady pulse the whole way, lifting in the middle.',
    shape: (u) => 0.62 + 0.3 * Math.sin(u * Math.PI) + 0.08 * Math.sin(u * Math.PI * 8),
    chapters: [{ at: 0, name: 'Pulse', mood: 'locked in' }, { at: 0.5, name: 'Flow', mood: 'lifted' }, { at: 0.85, name: 'Afterglow', mood: 'warm' }],
  },
  'noir-rodeo': {
    id: 'noir-rodeo', name: 'Velvet and thunder', promise: 'Low-lit lush strings and upright warmth collide with high-speed ritual chaos, silence pockets, and full-force club pressure.',
    shape: (u) => u < 0.24 ? 0.22 + 0.5 * (u / 0.24) : u < 0.52 ? 0.88 + 0.12 * Math.sin((u - 0.24) * Math.PI * 6) : u < 0.66 ? 0.24 : 0.94 + 0.06 * Math.sin(u * Math.PI * 4),
    chapters: [
      { at: 0, name: 'Velvet noir', mood: 'sultry' },
      { at: 0.24, name: 'The rodeo', mood: 'rowdy' },
      { at: 0.52, name: 'Air goes thin', mood: 'stripped' },
      { at: 0.66, name: 'Full collision', mood: 'feral' },
    ],
  },
};

export interface DjPersona {
  id: string;
  name: string;
  title: string;
  /** What they believe a set is for. */
  philosophy: string;
  /** Their sign-off on the liner note, in their own voice. */
  signoff: string;
  journeys: Partial<Record<JourneyId, number>>;
  dayparts: Partial<Record<DaypartId, number>>;
  keyHabit: KeyHabit;
}

/** Original personas. Names and words are Plajah's own. */
export const DJ_COUNCIL: readonly DjPersona[] = [
  {
    id: 'mara-vey', name: 'Mara Vey', title: 'The Cartographer',
    philosophy: 'A set is a map. You should know where you are, and trust me about where we are going.',
    signoff: "I've drawn the route; every turn has a reason.",
    journeys: { 'long-climb': 3, 'descent-return': 2, tide: 1 }, dayparts: { 'the-drive': 2, 'golden-hour': 2, daylight: 1 }, keyHabit: 'climb',
  },
  {
    id: 'osei-blackwood', name: 'Osei Blackwood', title: 'The Deep Listener',
    philosophy: 'The quiet parts are where people find themselves. The loud parts are where they find each other.',
    signoff: "Listen for the quiet parts. That is where it happens.",
    journeys: { 'descent-return': 3, tide: 2, heartbeat: 1 }, dayparts: { 'deep-hours': 3, afterhours: 2 }, keyHabit: 'home',
  },
  {
    id: 'lux-arden', name: 'Lux Arden', title: 'The Firestarter',
    philosophy: 'Tension is a promise. Keep it, and keep it big.',
    signoff: "Keep the promise of the build. Hold on.",
    journeys: { 'two-peaks': 3, 'long-climb': 2, 'noir-rodeo': 2, heartbeat: 1 }, dayparts: { 'peak-time': 3, 'vyra-set': 2, 'the-drive': 2, 'midday-lift': 1 }, keyHabit: 'bold',
  },
  {
    id: 'sol-okafor', name: 'Sol Okafor', title: 'The Sunrise Keeper',
    philosophy: 'Music should feel like the light changing: you never see it move, then it is morning.',
    signoff: "Nothing sudden. Let it warm up around you.",
    journeys: { 'slow-sunrise': 3, 'long-climb': 1, tide: 1 }, dayparts: { sunrise: 3, daylight: 2 }, keyHabit: 'climb',
  },
  {
    id: 'kit-marlowe', name: 'Kit Marlowe', title: 'The Night Driver',
    philosophy: 'The best sets end somewhere other than where they started, and you feel the miles.',
    signoff: "Windows down. Feel the miles go by.",
    journeys: { 'drive-home': 3, 'descent-return': 1, tide: 1 }, dayparts: { 'last-call': 3, afterhours: 1 }, keyHabit: 'home',
  },
  {
    id: 'ines-calder', name: 'Ines Calder', title: 'The Architect',
    philosophy: 'Structure is freedom. Build the frame well and the floor can do anything inside it.',
    signoff: "Three rooms, one house. Walk through with me.",
    journeys: { tide: 2, 'two-peaks': 2, 'long-climb': 1 }, dayparts: { 'midday-lift': 2, 'the-drive': 2, 'golden-hour': 1 }, keyHabit: 'climb',
  },
  {
    id: 'remy-oduya', name: 'Remy Oduya', title: 'The Groove Keeper',
    philosophy: 'Never break the pulse. Change everything else.',
    signoff: "The beat stays with you the whole way; the colours are what move.",
    journeys: { heartbeat: 3, tide: 1, 'two-peaks': 1 }, dayparts: { daylight: 2, 'midday-lift': 2, 'peak-time': 1 }, keyHabit: 'home',
  },
  {
    id: 'yara-solenne', name: 'Yara Solenne', title: 'The Storyteller',
    philosophy: 'Every hour is a story with a turn in it. If nothing changes, nothing happened.',
    signoff: "There's a turn in the middle. You'll know it when it comes.",
    journeys: { 'descent-return': 2, 'two-peaks': 2, 'noir-rodeo': 2, 'slow-sunrise': 1, 'drive-home': 1 }, dayparts: { 'golden-hour': 2, 'last-call': 1, 'vyra-set': 1 }, keyHabit: 'bold',
  },
  {
    id: 'sable-kane', name: 'Sable Kane', title: 'The Velvet Provocateur',
    philosophy: 'Lure the floor in with lush strings and upright bass, drop the air out to a whisper, then let straight stomp and broken footwork collide.',
    signoff: "Hold your breath when the floor goes still — here comes the low end.",
    journeys: { 'noir-rodeo': 3, 'two-peaks': 2, 'descent-return': 1 }, dayparts: { 'peak-time': 2, afterhours: 3, 'the-drive': 2, 'vyra-set': 2 }, keyHabit: 'bold',
  },
];

export interface DjSession {
  lead: { id: string; name: string; title: string; philosophy: string };
  support: Array<{ id: string; name: string }>;
  journey: { id: JourneyId; name: string };
  chapters: Journey['chapters'];
  /** The lead DJ's line for this hour, for the guide and the info card. */
  liner: string;
  keyHabit: KeyHabit;
  /** The daypart's energy band the arc is fitted into. */
  band: [number, number];
}

function weighted<T>(items: T[], w: (t: T) => number, r: () => number): T {
  const total = items.reduce((a, t) => a + Math.max(0, w(t)), 0);
  let roll = r() * total;
  for (const t of items) { roll -= Math.max(0, w(t)); if (roll <= 0) return t; }
  return items[items.length - 1];
}

/** The daypart's own curve sets the band; the journey moves inside it (a little wider, so a peak
 *  can really peak and a breather can really breathe). */
function bandOf(daypart: DaypartDef): [number, number] {
  let lo = 1, hi = 0;
  for (let i = 0; i <= 24; i++) { const e = daypart.energyAt(i / 24); lo = Math.min(lo, e); hi = Math.max(hi, e); }
  return [Math.max(0.2, lo - 0.08), Math.min(1, hi + 0.06)];
}

/** Convene the booth for one hour. */
export function conveneBooth(slotSeed: number, daypart: DaypartDef): DjSession {
  const r = mulberry32(fnv1a(`pulse:booth:${slotSeed}`));
  const lead = weighted([...DJ_COUNCIL], (p) => 0.4 + (p.dayparts[daypart.id] ?? 0), r);
  const rest = DJ_COUNCIL.filter((p) => p.id !== lead.id);
  const s1 = weighted(rest, (p) => 0.4 + (p.dayparts[daypart.id] ?? 0), r);
  const s2 = weighted(rest.filter((p) => p.id !== s1.id), (p) => 0.4 + (p.dayparts[daypart.id] ?? 0), r);
  // The journey vote: the lead at full weight, the two others at 0.4.
  const ids = Object.keys(JOURNEYS) as JourneyId[];
  const vote = (id: JourneyId) => (lead.journeys[id] ?? 0) * 1 + ((s1.journeys[id] ?? 0) + (s2.journeys[id] ?? 0)) * 0.4 + 0.15;
  const jid = weighted(ids, vote, r);
  const journey = JOURNEYS[jid];
  return {
    lead: { id: lead.id, name: lead.name, title: lead.title, philosophy: lead.philosophy },
    support: [s1, s2].map((p) => ({ id: p.id, name: p.name })),
    journey: { id: jid, name: journey.name },
    chapters: journey.chapters,
    liner: `${journey.name}. ${journey.promise} ${lead.signoff}`,
    keyHabit: lead.keyHabit,
    band: bandOf(daypart),
  };
}

/** The set's target energy at this point of the hour. */
export function boothEnergyAt(session: DjSession, u: number): number {
  const shape = JOURNEYS[session.journey.id].shape(Math.max(0, Math.min(1, u)));
  const [lo, hi] = session.band;
  return Math.round((lo + (hi - lo) * Math.max(0, Math.min(1, shape))) * 1000) / 1000;
}

/** Which chapter of the hour this point is in. */
export function chapterAt(session: DjSession, u: number): Journey['chapters'][number] {
  let cur = session.chapters[0];
  for (const c of session.chapters) if (u >= c.at) cur = c;
  return cur;
}

/** A track's job in the journey, from where the arc is heading across it. */
export function roleFor(session: DjSession, uStart: number, uEnd: number, isFirst: boolean, isLast: boolean): TrackRole {
  if (isFirst) return 'opener';
  if (isLast) return 'closer';
  const a = boothEnergyAt(session, uStart), b = boothEnergyAt(session, uEnd);
  const [lo, hi] = session.band;
  const top = lo + (hi - lo) * 0.85;
  if (Math.max(a, b) >= top) return 'peak';
  if (b < a - 0.04) return 'breather';
  if (b > a + 0.04) return 'lifter';
  // A chapter boundary inside the track is where the story turns.
  if (session.chapters.some((c) => c.at > uStart && c.at <= uEnd)) return 'turn';
  return b >= a ? 'lifter' : 'breather';
}

/** How much a style suits the energy the booth wants here: in this daypart, faster styles carry
 *  more energy. Returns a weight multiplier around 1. */
export function energyFit(target: number, band: [number, number], styleBpmMid: number, bpmLo: number, bpmHi: number): number {
  const eN = (target - band[0]) / Math.max(0.01, band[1] - band[0]);
  const bN = bpmHi > bpmLo ? (styleBpmMid - bpmLo) / (bpmHi - bpmLo) : 0.5;
  return 0.6 + 1.2 * (1 - Math.min(1, Math.abs(eN - bN)));
}

/** The lead DJ's key habit, as a bonus on a candidate key's Camelot move from the previous track. */
export function keyMoveBonus(habit: KeyHabit, prevNum: number, prevLetter: 'A' | 'B', num: number, letter: 'A' | 'B'): number {
  const step = (((num - prevNum) % 12) + 12) % 12;
  if (habit === 'home') return step === 0 || step === 1 || step === 11 ? 0.25 : 0;
  if (habit === 'climb') return step === 1 && letter === prevLetter ? 0.35 : step === 2 ? 0.15 : 0;
  // bold: the relative switch (same number, other letter) or a +2 energy lift
  return (step === 0 && letter !== prevLetter) || step === 2 ? 0.3 : 0;
}

// ── The booth's brief to the songwriter ─────────────────────────────────────

type RoleForm = { section: string; energy: [number, number]; phrases: Array<{ layers: { hats?: unknown; lead?: unknown } }> };

/**
 * Shape a song's arrangement to its job in the hour, on the council's copy of the genre grammar:
 * the booth's energy target scales the sections (a 0.4 slot plays softer than a 0.95 one), a
 * breather gets a deeper, thinner breakdown, a peak puts the hook up an octave in the last drop,
 * the opener eases in and the closer lets go. Returns what changed, for the council's notes.
 * Only for songs the booth placed (a role is set); standalone songs are left alone.
 */
export function applyBoothRole<G extends { form: RoleForm[] }>(grammar: G, role: TrackRole | undefined, targetEnergy: number): { grammar: G; changes: string[] } {
  if (!role) return { grammar, changes: [] };
  const changes: string[] = [];
  const f = Math.max(0.85, Math.min(1.12, 0.78 + 0.36 * targetEnergy));
  const cl = (v: number) => Math.max(0.05, Math.min(1, v));
  for (const s of grammar.form) s.energy = [cl(s.energy[0] * f), cl(s.energy[1] * f)];
  if (Math.abs(f - 1) > 0.03) changes.push(f > 1 ? 'pushed the energy for its place in the set' : 'held the energy down for its place in the set');
  const of = (k: string) => grammar.form.filter((s) => s.section === k);
  if (role === 'breather') {
    for (const s of of('breakdown')) {
      s.energy = [cl(s.energy[0] * 0.85), cl(s.energy[1] * 0.85)];
      for (const ph of s.phrases) if (ph.layers.hats && ph.layers.hats !== 'off') ph.layers.hats = 'off';
    }
    changes.push('a deeper, thinner breakdown so the set can breathe');
  } else if (role === 'peak') {
    const drops = of('drop');
    const last = drops[drops.length - 1];
    if (last) {
      const ph = last.phrases[last.phrases.length - 1];
      if (ph && ph.layers.lead === 'on') ph.layers.lead = 'octave';
      for (const s of drops) s.energy = [cl(s.energy[0] * 1.04), cl(s.energy[1] * 1.04)];
      changes.push('the last drop goes higher: this is the peak of the hour');
    }
  } else if (role === 'opener') {
    for (const s of of('intro')) s.energy = [cl(s.energy[0] * 0.88), cl(s.energy[1] * 0.92)];
    changes.push('eases in to open the hour');
  } else if (role === 'closer') {
    for (const s of of('outro')) s.energy = [cl(s.energy[0] * 0.9), cl(s.energy[1] * 0.8)];
    changes.push('lets go at the end to close the hour');
  }
  return { grammar, changes };
}
