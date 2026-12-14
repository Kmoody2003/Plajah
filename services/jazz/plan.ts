// Channel 8.9 — a tune's plan (form, key, tempo, who solos, how long) and the clock that lays
// tunes end to end through every hour.
//
// Plans are cheap and contain no notes, so a whole hour can be planned to know exactly where every
// tune starts; the notes are written only for the tune that is playing (composer.ts). Every hour is
// planned on its own from :00, so any screen can join from the clock alone. When the next tune would
// overrun the hour, the band trims solo choruses to fit; if even the shortest version would not fit,
// the intermission pianist plays a short solo until the top of the hour.

import {
  A_FINAL, A_SECTIONS, ABAC, BLUES_BASIC, BLUES_INTROS, BLUES_JAZZ, BLUES_MINOR, BRIDGES, INTROS, RHYTHM_A,
  STANDARDS, STRAINS, VERSES, BLUES_BIRD,
  MODAL_CHARTS, COLTRANE_CHARTS, HARD_BOP_CHARTS, BOSSA_CHARTS, FUSION_CHARTS, MODERN_JAZZ_CHARTS,
  parseChart, type ChordBar, type FormKind,
} from './harmony';
import { bandName, playerName, tuneTitle } from './names';
import { swingAt } from './feel';
import { HOUR_STOPS, JAZZ_STYLES, NIGHT_STOPS, RIG_LABEL, type JazzStyleId } from './styles';
import type { AcousticVenueId, OpusRigId } from '../opus/types';
import { vocalSlot, type VocalSlot } from '../singer/rotation';
import { vocalWindows } from '../singer/jazzVocals';

export type SectionKind = 'intro' | 'verse' | 'head' | 'ensemble' | 'solo' | 'soli' | 'trade' | 'shout' | 'headOut' | 'rideOut' | 'tag' | 'cadenza' | 'ending';

/** Who plays in a thinned-out stretch (everyone else lays out). `lead` is the featured player. */
export type TextureMember = 'lead' | 'bass' | 'drums' | 'comp' | 'piano';

/**
 * An arranger's texture: the first `bars` bars of a section (all of it if unset) played by only
 * some of the band. A solo piano intro, a horn and bass alone for the first eight, a chorus where
 * the piano strolls, a drum break into the shout, an unaccompanied cadenza.
 */
export interface SectionTexture {
  keep: TextureMember[];
  lead: OpusRigId;
  bars?: number;
  /** The lead improvises a line here (intros and cadenzas have no written part for it). */
  line?: boolean;
  /** The texture covers the section's last `bars` bars instead of its first. */
  atEnd?: boolean;
}

// ── The arranger ──────────────────────────────────────────────────────────────────────────────
// Not every chorus is the whole band. Each tune gets a few textural choices, the kind an arranger
// or a band leader calls on the stand, weighted by era: ballads open on solo piano and close on
// an unaccompanied cadenza, bebop heads start with bass and drums, cool soloists stroll without
// the piano, a big band stops dead for a drum break before the shout.

type IntroKind = 'band' | 'piano' | 'rhythm' | 'horn' | 'duo';
const INTRO_LABEL: Record<IntroKind, string> = {
  band: 'Intro', piano: 'Intro, piano alone', rhythm: 'Intro, bass and drums', horn: 'Intro, the horn alone', duo: 'Intro, piano and bass',
};

interface Arrangement {
  introKind: IntroKind;
  intro?: Omit<SectionTexture, 'lead'> & { lead: OpusRigId | 'lead' };
  headOpen?: { keep: TextureMember[]; label: string };
  /** Per solo: how its first stretch is thinned (decided as the solos are laid out). */
  soloDraw: number[];
  drumBreak: boolean;
  cadenza?: OpusRigId | 'lead';
}

type Weights<T extends string> = Partial<Record<T, number>>;
function choose<T extends string>(r: () => number, w: Weights<T>, fallback: T): T {
  let x = r();
  for (const [k, v] of Object.entries(w) as Array<[T, number]>) { if ((x -= v) < 0) return k; }
  return fallback;
}

function arrangeTune(seed: number, styleId: JazzStyleId, slow: boolean, blues: boolean): Arrangement {
  const r = rng(hashSeed(seed, 'arranger'));
  const st = JAZZ_STYLES[styleId];
  const small = !st.sections && !st.pit;
  const introW: Record<JazzStyleId, Weights<IntroKind>> = {
    nola: { piano: 0.08, horn: 0.06 },
    'classic-blues': { piano: 0.35, horn: 0.08 },
    kc: { piano: 0.32, rhythm: 0.12 },
    'big-band': { piano: 0.22, rhythm: 0.1 },
    broadway: { piano: 0.15 },
    bebop: { rhythm: 0.25, piano: 0.08, horn: 0.06 },
    cool: { piano: 0.25, duo: 0.15, rhythm: 0.12 },
    'hard-bop': { piano: 0.24, rhythm: 0.18, horn: 0.06 },
    modal: { rhythm: 0.28, piano: 0.24, duo: 0.14 },
    bossa: { piano: 0.28, duo: 0.18, rhythm: 0.12 },
    spiritual: { piano: 0.30, duo: 0.20, horn: 0.12 },
    fusion: { rhythm: 0.32, piano: 0.22 },
    'modern-jazz': { piano: 0.34, rhythm: 0.24, duo: 0.14 },
    'after-hours': { piano: 0.38, rhythm: 0.12 },
  };
  const w = { ...introW[styleId] };
  if (slow) w.piano = Math.min(0.45, (w.piano ?? 0) + 0.08);
  const introKind = choose<IntroKind>(r, w, 'band');
  const intro: Arrangement['intro'] =
    introKind === 'piano' ? { keep: ['lead'], lead: st.comp.rig, line: true }
    : introKind === 'rhythm' ? { keep: ['bass', 'drums'], lead: st.bass.rig }
    : introKind === 'horn' ? { keep: ['lead'], lead: 'lead', line: true }
    : introKind === 'duo' ? { keep: ['lead', 'bass'], lead: st.comp.rig, line: true }
    : undefined;

  // the first eight of the head, lighter: horn with bass, or with the piano on a ballad
  let headOpen: Arrangement['headOpen'];
  const ho = r();
  if (small && st.lead !== 'jzPiano') {
    if (slow && ho < 0.3) headOpen = { keep: ['lead', 'piano'], label: 'horn and piano' };
    else if ((styleId === 'cool' || styleId === 'after-hours' || styleId === 'bebop') && ho < 0.22) headOpen = { keep: ['lead', 'bass'], label: 'horn and bass' };
    else if (styleId === 'bebop' && ho < 0.34) headOpen = { keep: ['lead', 'bass', 'drums'], label: 'no piano' };
  }

  // only some tunes thin out a solo at all (bebop and cool most, the dance bands least)
  const gate: Record<JazzStyleId, number> = {
    nola: 0.3, 'classic-blues': 0.35, kc: 0.38, 'big-band': 0.25, broadway: 0.15, bebop: 0.5, cool: 0.45,
    'hard-bop': 0.4, modal: 0.45, bossa: 0.3, spiritual: 0.48, fusion: 0.32, 'modern-jazz': 0.42, 'after-hours': 0.25,
  };
  const thinSolos = r() < gate[styleId];
  const soloDraw = Array.from({ length: 8 }, () => (thinSolos ? r() : 1));
  const drumBreak = (st.sections ? r() < 0.35 : styleId === 'kc' ? r() < 0.22 : styleId === 'nola' ? r() < 0.25 : styleId === 'bebop' ? r() < 0.1 : false) && !blues;
  const cad = r();
  const cadOdds = slow ? 0.3 : styleId === 'cool' || styleId === 'after-hours' || styleId === 'broadway' ? 0.22 : styleId === 'bebop' ? 0.06 : 0.1;
  // one player alone: in a big band, a sax soloist steps out of the section
  const cadHorn = st.sections ? st.soloists.find((x) => x === 'jzTenor' || x === 'jzAlto') ?? st.soloists[0] : 'lead';
  const cadenza = cad < cadOdds && !st.pit ? (r() < 0.25 && small ? st.comp.rig : cadHorn) : undefined;
  return { introKind, intro, headOpen, soloDraw, drumBreak, cadenza };
}

/** A solo's first stretch: unaccompanied stride, strolling without the piano, or horn and bass. */
function soloTexture(arr: Arrangement, who: OpusRigId, i: number, L: number, styleId: JazzStyleId): { texture: SectionTexture; label: string } | null {
  const x = arr.soloDraw[i % arr.soloDraw.length];
  const span = Math.min(L, L >= 32 ? 16 : L);
  const isKeyChair = (w: OpusRigId) => w === 'jzPiano' || w === 'jzUpright' || w === 'jzOrgan' || w === 'jzRhodes' || w === 'jzFeltPiano';
  const comping = isKeyChair(who) || who === 'jzGuitar' || who === 'jzElecGuitar' || who === 'jzVibes' || who === 'jzBanjo';
  if (isKeyChair(who)) {
    const odds = styleId === 'nola' || styleId === 'classic-blues' || styleId === 'kc' ? 0.25 : styleId === 'after-hours' || styleId === 'cool' || styleId === 'modern-jazz' ? 0.18 : 0.08;
    if (x < odds) return { texture: { keep: ['lead'], lead: who, bars: span }, label: 'alone' };
    if (x < odds + 0.15) return { texture: { keep: ['lead', 'bass'], lead: who, bars: span }, label: 'with bass' };
    return null;
  }
  if (comping) return null;
  const stroll = styleId === 'bebop' || styleId === 'cool' ? 0.3 : styleId === 'kc' ? 0.15 : styleId === 'after-hours' ? 0.1 : 0;
  if (x < stroll) return { texture: { keep: ['lead', 'bass', 'drums'], lead: who, bars: L }, label: 'strolling, no piano' };
  if (x < stroll + (styleId === 'bebop' || styleId === 'cool' ? 0.1 : 0.04)) return { texture: { keep: ['lead', 'bass'], lead: who, bars: Math.min(8, L) }, label: 'with bass' };
  return null;
}

export interface TuneSection {
  kind: SectionKind;
  /** First bar of the section in the whole tune. */
  startBar: number;
  bars: number;
  /** Which bar of the chorus chart the section starts on (a half chorus starts at 16). */
  chartOffset: number;
  soloist?: OpusRigId;
  /** Semitones the section is lifted (Broadway's last eight). */
  keyShift: number;
  label: string;
  texture?: SectionTexture;
}

export interface TunePlan {
  id: string;
  seed: number;
  style: JazzStyleId | 'intermission';
  title: string;
  band: string;
  leader: string;
  /** Soloist rig → invented player name. */
  players: Partial<Record<OpusRigId, string>>;
  year: number;
  keyPc: number;
  bpm: number;
  swing: number;
  form: FormKind;
  chorus: ChordBar[];
  intro: ChordBar[];
  verse: ChordBar[];
  /** How the chorus is built, for the melody writer (a standard's shape, or the form's). */
  shape: 'aaba' | 'abac' | 'strain' | 'blues';
  sections: TuneSection[];
  totalBars: number;
  /** Bars + the ring of the last chord. */
  durationSec: number;
  venue: AcousticVenueId;
  /** Set when Vesper Hale sings this tune (services/singer/rotation.ts): which rendition. */
  vocal?: { songId: string; style: string; mode: string; voice: string; week: number; frameSeed: number };
}

export const BEATS_PER_BAR = 4;
export const ENDING_RING_SEC = 2.6;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const isBluesFormKind = (f: FormKind) => f === 'blues12' || f === 'jazzBlues' || f === 'minorBlues';
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A standard's changes for this stop and shape, or null (then the band builds a chorus from stock
 * eight-bar sections). Most tunes are on real standard changes; a few are fresh builds.
 */
function standardFor(style: JazzStyleId, shapes: Array<'aaba' | 'abac'>, ballad: boolean, keyPc: number, r: () => number): ChordBar[] | null {
  const pool = STANDARDS.filter((x) => x.styles.includes(style) && shapes.includes(x.shape) && !!x.ballad === ballad);
  if (!pool.length || r() < 0.2) return null;
  const std = pick(r, pool);
  lastShape = std.shape;
  return parseChart(std.chart, keyPc);
}

let lastShape: 'aaba' | 'abac' | null = null;

function chorusFor(form: FormKind, keyPc: number, r: () => number, style: JazzStyleId): ChordBar[] {
  lastShape = null;
  switch (form) {
    case 'blues12': return parseChart(pick(r, BLUES_BASIC), keyPc);
    case 'jazzBlues': return parseChart(style === 'bebop' && r() < 0.5 ? BLUES_BIRD : pick(r, BLUES_JAZZ), keyPc);
    case 'minorBlues': return parseChart(pick(r, BLUES_MINOR), keyPc);
    case 'rhythm': {
      const std = standardFor(style, ['aaba'], false, keyPc, r);
      if (std) return std;
      const a = pick(r, RHYTHM_A);
      return parseChart(`${a} | ${a} | ${BRIDGES[0]} | ${a}`, keyPc);
    }
    case 'strain': {
      const i = Math.floor(r() * STRAINS.length);
      const j = (i + 1 + Math.floor(r() * (STRAINS.length - 1))) % STRAINS.length;
      return parseChart(`${STRAINS[i]} | ${STRAINS[j]}`, keyPc);
    }
    case 'abac': return standardFor(style, ['abac'], false, keyPc, r) ?? parseChart(pick(r, ABAC), keyPc);
    case 'modal': return parseChart(style === 'hard-bop' ? pick(r, HARD_BOP_CHARTS) : pick(r, MODAL_CHARTS), keyPc);
    case 'coltrane': return parseChart(pick(r, COLTRANE_CHARTS), keyPc);
    case 'bossa': return parseChart(pick(r, BOSSA_CHARTS), keyPc);
    case 'fusionVamp': return parseChart(pick(r, FUSION_CHARTS), keyPc);
    case 'modernCycle': return parseChart(pick(r, MODERN_JAZZ_CHARTS), keyPc);
    case 'aaba':
    case 'ballad': {
      const std = standardFor(style, form === 'ballad' ? ['aaba', 'abac'] : ['aaba', 'abac'], form === 'ballad', keyPc, r);
      if (std) return std;
      const a = pick(r, A_SECTIONS);
      const fin = pick(r, A_FINAL);
      return parseChart(`${a} | ${fin} | ${pick(r, BRIDGES)} | ${fin}`, keyPc);
    }
  }
}

export interface PlanOptions {
  /** Where the tune falls in its stop (0 … 1): the year on screen moves with it. */
  stopProgress?: number;
  /** Longest the tune may run; solos are trimmed to fit. */
  maxSec?: number;
}

/** Plan a tune for a stop. Deterministic for (seed, style, options). */
export function planTune(seed: number, styleId: JazzStyleId, opts: PlanOptions = {}): TunePlan {
  const st = JAZZ_STYLES[styleId];
  const r = rng(seed);
  const form = pick(r, st.forms);
  const keyPc = pick(r, st.keys);
  const ballad = form === 'ballad';
  const bpm = Math.round(ballad ? lerp(58, 76, r()) : lerp(st.bpm[0], st.bpm[1], r()));
  const swing = swingAt(st.swing, ballad ? [58, 76] : st.bpm, bpm, r());
  const chorus = chorusFor(form, keyPc, r, styleId);
  const shape = lastShape ?? (form === 'abac' ? 'abac' : form === 'strain' ? 'strain' : isBluesFormKind(form) ? 'blues' : 'aaba');
  const isBlues = form === 'blues12' || form === 'jazzBlues' || form === 'minorBlues';
  const isModernForm = form === 'modal' || form === 'coltrane' || form === 'fusionVamp' || form === 'modernCycle';
  const intro = isModernForm
    ? chorus.slice(0, Math.min(4, chorus.length))
    : parseChart(isBlues ? pick(r, BLUES_INTROS).replace(/I7/g, form === 'minorBlues' ? 'i7' : 'I7') : pick(r, INTROS), keyPc);
  const verse = styleId === 'broadway' ? parseChart(pick(r, VERSES), keyPc) : [];

  const leader = playerName(r);
  const band = bandName(styleId, r, leader);
  const title = tuneTitle(styleId, r);
  const year = Math.round(lerp(st.years[0], st.years[1], Math.max(0, Math.min(1, opts.stopProgress ?? r()))));

  // soloists, in a seeded order
  const order = [...st.soloists].sort(() => r() - 0.5);
  const players: Partial<Record<OpusRigId, string>> = {};
  for (const s of new Set<OpusRigId>([...st.soloists, st.lead])) players[s] = playerName(r);

  const L = chorus.length;
  const passes = isBlues ? 2 : 1; // a blues soloist takes at least two choruses
  const soloBudget = Math.round(lerp(st.soloChoruses[0], st.soloChoruses[1], r()));

  // a tag ending (the turnaround three times and out) on about a third of the swing-era tunes
  const tag = !isBlues && styleId !== 'nola' && styleId !== 'classic-blues' && r() < 0.35;
  const arr = arrangeTune(seed, styleId, ballad || bpm < 84, isBlues);
  const build = (soloChorusesEach: number[], withExtras: boolean): TuneSection[] => {
    const out: TuneSection[] = [];
    let bar = 0;
    const add = (kind: SectionKind, bars: number, extra: Partial<TuneSection> = {}) => {
      out.push({ kind, startBar: bar, bars, chartOffset: 0, keyShift: 0, label: '', ...extra });
      bar += bars;
    };
    let thinnedSolo = false;
    const introTex = arr.intro ? { ...arr.intro, lead: arr.intro.lead === 'lead' ? st.lead : arr.intro.lead } : undefined;
    add('intro', intro.length, { label: introTex ? INTRO_LABEL[arr.introKind] : 'Intro', texture: introTex });
    if (verse.length) add('verse', verse.length, { label: 'The verse' });
    add('head', L * (isBlues ? 2 : 1), {
      label: arr.headOpen ? `The head (${arr.headOpen.label})` : 'The head',
      texture: arr.headOpen ? { keep: arr.headOpen.keep, lead: st.lead, bars: isBlues ? 4 : Math.min(8, L) } : undefined,
    });
    if (styleId === 'nola' && withExtras) add('ensemble', L, { label: 'Everybody in' });
    soloChorusesEach.forEach((n, i) => {
      const who = order[i % order.length];
      if (n <= 0) return;
      const tex = thinnedSolo ? null : soloTexture(arr, who, i, L, styleId);
      if (tex) thinnedSolo = true;
      add('solo', L * n, { soloist: who, label: `${players[who] ?? 'Solo'}, ${RIG_LABEL[who] ?? 'solo'}${tex ? ` (${tex.label})` : ''}`, texture: tex?.texture });
      if (st.sections && i === 0 && withExtras) add('soli', L, { label: 'Saxophone soli' });
    });
    if ((styleId === 'bebop' || styleId === 'kc' || styleId === 'hard-bop' || styleId === 'modal') && withExtras) {
      add('trade', L, { soloist: order[0], label: 'Trading fours with the drums' });
    }
    if (arr.drumBreak && withExtras) {
      // the bar before the out-chorus: the band stops and the drummer sets it up alone
      const prev = out[out.length - 1];
      if (prev && !prev.texture && prev.bars >= 4) out[out.length - 1] = { ...prev, texture: { keep: ['drums'], lead: 'jzSnare', bars: 1, atEnd: true } };
    }
    if (st.sections) {
      add('shout', L, { label: 'The shout chorus' });
    } else if (styleId === 'broadway') {
      const half = Math.floor(L / 2);
      add('headOut', L - half, { chartOffset: half, keyShift: 1, label: 'Up a key for the last time' });
    } else if (styleId === 'nola') {
      add('rideOut', L, { label: 'The ride-out' });
    } else {
      add('headOut', L * (isBlues ? 1 : 1), { label: 'The head, one more time' });
    }
    if (tag && withExtras) add('tag', 4, { label: 'The tag' });
    if (arr.cadenza && withExtras) {
      const who = arr.cadenza === 'lead' ? st.lead : arr.cadenza;
      add('cadenza', 2, { soloist: who, label: `${players[who] ?? leader}, alone`, texture: { keep: ['lead'], lead: who, line: true } });
    }
    add('ending', 2, { label: 'Ending' });
    return out;
  };

  const secPerBar = (60 / bpm) * BEATS_PER_BAR;
  const dur = (s: TuneSection[]) => {
    const last = s[s.length - 1];
    return (last.startBar + last.bars) * secPerBar + ENDING_RING_SEC;
  };

  const soloists = Math.max(soloBudget > 0 ? 1 : 0, Math.min(order.length, soloBudget + (r() < 0.5 ? 1 : 0)));
  let each = Array.from({ length: soloists }, () => passes * (1 + (r() < 0.25 ? 1 : 0)));
  let sections = build(each, true);
  // Keep tunes to a radio-friendly length (≤ 6½ min), then fit the slot.
  const limit = Math.min(330, opts.maxSec ?? Infinity);
  while (dur(sections) > limit && each.some((n) => n > 0)) {
    const i = each.lastIndexOf(Math.max(...each));
    each = each.map((n, k) => (k === i ? n - 1 : n));
    sections = build(each, true);
  }
  if (dur(sections) > limit) sections = build([], false);
  const last = sections[sections.length - 1];
  const totalBars = last.startBar + last.bars;

  return {
    id: `jazz-${styleId}-${seed.toString(36)}`,
    seed, style: styleId, title, band, leader, players, year, keyPc, bpm, swing, form,
    chorus, intro, verse, shape, sections, totalBars, durationSec: dur(sections), venue: st.venue,
  };
}

/** The intermission pianist: a solo piano chorus or two that ends exactly at `sec`. */
export function planIntermission(seed: number, sec: number): TunePlan {
  const r = rng(seed);
  const keyPc = pick(r, [5, 10, 3, 0]);
  const chorus = parseChart(`${pick(r, A_SECTIONS)} | ${pick(r, A_FINAL)}`, keyPc);
  const bars = Math.max(4, Math.floor(((sec - ENDING_RING_SEC) / 4) * (84 / 60)));
  const bpm = Math.max(40, Math.min(120, ((bars * 4) / Math.max(1, sec - ENDING_RING_SEC)) * 60));
  const leader = playerName(r);
  const bodyBars = Math.max(2, bars - 2);
  return {
    id: `jazz-intermission-${seed.toString(36)}`,
    seed, style: 'intermission', title: 'Intermission', band: `${leader} at the piano`, leader,
    players: { jzPiano: leader }, year: 0, keyPc, bpm, swing: 0.6, form: 'aaba',
    chorus, intro: [], verse: [], shape: 'aaba',
    sections: [
      { kind: 'solo', startBar: 0, bars: bodyBars, chartOffset: 0, keyShift: 0, soloist: 'jzPiano', label: `${leader}, solo piano` },
      { kind: 'ending', startBar: bodyBars, bars: 2, chartOffset: 0, keyShift: 0, label: 'Ending' },
    ],
    totalBars: bodyBars + 2,
    durationSec: sec,
    venue: 'blue-cellar',
  };
}

// ── The clock ─────────────────────────────────────────────────────────────────────────────────

export interface ScheduledTune {
  /** Hour index since the epoch (UTC). */
  hour: number;
  index: number;
  /** Seconds after the top of the hour. */
  startSec: number;
  plan: TunePlan;
}

const HOUR_SEC = 3600;
const GAP_SEC = 3; // applause and a breath between tunes
const MIN_TUNE_SEC = 110;
const hourCache = new Map<number, ScheduledTune[]>();

/** Every tune of an hour, end to end from :00. Every stop gets at least one tune, in order. */
export function planHour(hour: number): ScheduledTune[] {
  const hit = hourCache.get(hour);
  if (hit) return hit;
  const hourUtc = ((hour % 24) + 24) % 24;
  const stops = hourUtc < 6 ? NIGHT_STOPS : HOUR_STOPS;
  const out: ScheduledTune[] = [];
  const recent = new Set<string>();
  const sungHalves = new Set<number>();
  let t = 0;
  let i = 0;
  let k = 0; // current stop
  let inStop = 0; // tunes already played in it
  while (t < HOUR_SEC - 1) {
    const left = HOUR_SEC - t;
    // move on once the clock is within ~75 s of the next stop (so a second tune never crowds a slow ballad stop)
    if (inStop > 0 && k + 1 < stops.length && t >= stops[k + 1].fromMin * 60 - 75) {
      k++;
      inStop = 0;
    }
    const style = stops[k].style;
    const stopStart = stops[k].fromMin * 60;
    const stopEnd = (stops[k + 1]?.fromMin ?? 60) * 60;
    const stopProgress = Math.max(0, Math.min(1, (t - stopStart) / Math.max(60, stopEnd - stopStart)));
    // stops still to come need room too (including the 3 s applause gap after each tune!)
    const stopsLeft = stops.length - k;
    const reserve = (stopsLeft - 1) * (MIN_TUNE_SEC + GAP_SEC);
    const fairShare = Math.floor((left - GAP_SEC * stopsLeft) / Math.max(1, stopsLeft));
    const slotRoom = Math.max(MIN_TUNE_SEC, Math.min(Math.max(stopEnd - t, 150) + 30, fairShare + 40));
    const budget = Math.max(MIN_TUNE_SEC, Math.min(left - GAP_SEC - reserve, slotRoom));
    let plan: TunePlan;
    if (left < MIN_TUNE_SEC) {
      plan = planIntermission(hashSeed('jazz-int', hour, i), left);
    } else {
      // Vesper's turn this half hour? (heavy rotation: once a half hour, first stop with a sung version)
      const half = hour * 2 + (t >= 1800 ? 1 : 0);
      const slot = sungHalves.has(half) ? null : vocalSlot(half, hour, style);
      const sung = slot ? vesperTune(slot, style, hour, i, budget) : null;
      if (sung) sungHalves.add(half);
      let seed = hashSeed('jazz', hour, i);
      plan = sung ?? planTune(seed, style, { stopProgress, maxSec: budget });
      for (let tries = 0; !sung && recent.has(plan.title) && tries < 4; tries++) {
        seed = hashSeed('jazz', hour, i, tries);
        plan = planTune(seed, style, { stopProgress, maxSec: budget });
      }
      // too long for what is left of the hour: try a few other tunes before calling the pianist
      for (let tries = 0; !sung && plan.durationSec > budget && tries < 6; tries++) {
        plan = planTune(hashSeed('jazz-fit', hour, i, tries), style, { stopProgress, maxSec: budget });
      }
      if (plan.durationSec > left) plan = planIntermission(hashSeed('jazz-int', hour, i), left);
    }
    recent.add(plan.title);
    out.push({ hour, index: i, startSec: t, plan });
    t += plan.durationSec + (plan.style === 'intermission' ? 0 : GAP_SEC);
    i++;
    inStop++;
  }
  if (hourCache.size > 6) hourCache.delete(hourCache.keys().next().value as number);
  hourCache.set(hour, out);
  return out;
}

// One frame per rendition (song × style × week): same key, tempo, chart and sections every airing.
const frameCache = new Map<string, TunePlan | null>();
/** Longest frame we'll use, so her tune still fits inside a stop. */
const VESPER_MAX_SEC = 330;
/** Fastest tempo she sings a lyric at (two bars a line); faster frames are skipped. */
const VESPER_MAX_BPM = 176;

function vesperFrame(slot: VocalSlot, style: JazzStyleId): TunePlan | null {
  const k = `${slot.week}|${slot.song.id}|${style}|${slot.version.mode}`;
  if (frameCache.has(k)) return frameCache.get(k)!;
  let frame: TunePlan | null = null;
  for (const seed of slot.frameSeeds) {
    const p = planTune(seed, style, { stopProgress: 0.5, maxSec: VESPER_MAX_SEC });
    if (p.durationSec <= VESPER_MAX_SEC && p.bpm <= VESPER_MAX_BPM && vocalWindows(p)) { frame = p; break; }
  }
  if (frameCache.size > 200) frameCache.delete(frameCache.keys().next().value as string);
  frameCache.set(k, frame);
  return frame;
}

/** Her rendition's frame with a new band for this airing (the band is always new; the vocal is not). */
function vesperTune(slot: VocalSlot, style: JazzStyleId, hour: number, i: number, budget: number): TunePlan | null {
  const frame = vesperFrame(slot, style);
  if (!frame || frame.durationSec > budget) return null;
  return {
    ...frame,
    id: `${frame.id}-v${hour.toString(36)}.${i}`,
    seed: hashSeed('jazz', hour, i),
    title: slot.song.title,
    vocal: { songId: slot.song.id, style, mode: slot.version.mode, voice: slot.voice, week: slot.week, frameSeed: frame.seed },
  };
}

/** What is on air at `ms`, and how far into it. */
export function jazzOnAir(ms: number): { tune: ScheduledTune; offsetSec: number; next: ScheduledTune } {
  const hour = Math.floor(ms / 3_600_000);
  const sec = (ms - hour * 3_600_000) / 1000;
  const list = planHour(hour);
  let cur = list[0];
  for (const t of list) if (t.startSec <= sec) cur = t;
  const nextInHour = list[cur.index + 1];
  const next = nextInHour ?? planHour(hour + 1)[0];
  return { tune: cur, offsetSec: Math.max(0, sec - cur.startSec), next };
}

/** Wall-clock ms when a scheduled tune starts. */
export function tuneStartMs(t: ScheduledTune): number {
  return t.hour * 3_600_000 + t.startSec * 1000;
}
