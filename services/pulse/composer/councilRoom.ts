// Pulse 8.3 — The council room: the Producer Council produces every Pulse song, and the Composer
// Council sits in with a lighter vote.
//
// The 16 seats live in services/melos/council/signatureCouncils.ts. Each one is an ORIGINAL persona.
// This file translates each seat's documented taste into EDM production levers, and every lever is
// decided by a weighted vote. The weights work like this:
//   • producers vote at full weight; composers at COMPOSER_WEIGHT (a lighter voice in the chain)
//   • a seat that lives in electronic music, or whose tempo range fits the song (or its half-time),
//     counts for more
//   • one producer leads each song (rotated by seed, best fits a little more often) and votes LEAD_WEIGHT×
//
// The levers then change real decisions, in order:
//   progression pick → hook pick → arrangement (layers, fills, early hook, hook return) → groove
//   (swing, syncopation) → polish (a gap before the drop, human timing).
//
// Pure and deterministic: the same plan always gets the same room, the same votes and the same song.
// Only seat names (original) reach the credits; `inspiredBy` is never read here.

import type { PulseTaste } from '../taste';
import { SIGNATURE_COUNCILS, type SignatureSeat } from '../../melos/council/signatureCouncils';
import type { PulseDrumHit, PulseNoteEvent } from '../algorithms';
import type { PulseProgression } from '../harmony';
import { chooseProgression } from './progressionWriter';
import type { FillId, GenreGrammar, PhraseSpec, SectionSpec } from './grammar';

export type LeverId =
  | 'syncopation' // off-grid kick ghosts + percussion syncopations
  | 'swing'       // 0.5 = the genre's own swing; above swings harder, below straightens
  | 'humanize'    // timing + velocity looseness on drums and keys
  | 'space'       // silence before the drop
  | 'reduce'      // layers that don't earn their place come out
  | 'contrast'    // bigger fills, deeper breakdown, the hook an octave up in the last drop
  | 'earlyHook'   // the hook teased in the intro
  | 'hookReturn'  // the hook comes back in the outro (and alone in the breakdown)
  | 'darkness'    // borrowed flat-side chords (bVI, bIII, bII)
  | 'colour'      // 7ths / 9ths / 6ths over plain triads
  | 'simplicity'  // fewer distinct chords, fewer hook notes
  | 'riff'        // a repeating riff hook over a sung melody
  | 'offbeatHook' // hook onsets off the beat
  | 'lyric';      // a wider, singing melodic line

export const LEVERS: LeverId[] = [
  'syncopation', 'swing', 'humanize', 'space', 'reduce', 'contrast', 'earlyHook',
  'hookReturn', 'darkness', 'colour', 'simplicity', 'riff', 'offbeatHook', 'lyric',
];

/** How strong the Composer Council's vote is next to a producer's. */
export const COMPOSER_WEIGHT = 0.4;
/** The lead producer's vote multiplier. */
export const LEAD_WEIGHT = 2.5;

type Votes = Partial<Record<LeverId, number>>;

/**
 * Each seat's taste in EDM terms (0 = against, 0.5 = no opinion, 1 = for). Read from the seat's
 * written signatures, harmony, rhythm and form in signatureCouncils.ts.
 */
const VOTES: Record<string, Votes> = {
  // ── Producers (calibrated to the 28-track Apex bar: crisp silence pockets, real contrast, early hooks & outro payoff) ──
  'juno-ratchett': { syncopation: 0.95, swing: 0.62, humanize: 0.42, space: 0.92, reduce: 0.6, contrast: 0.72, earlyHook: 0.62, hookReturn: 0.58, darkness: 0.6, colour: 0.28, simplicity: 0.85, riff: 0.8, offbeatHook: 0.92, lyric: 0.32 },
  'kip-marrow': { syncopation: 0.74, swing: 0.52, humanize: 0.34, space: 0.78, reduce: 0.46, contrast: 0.92, earlyHook: 0.95, hookReturn: 0.72, darkness: 0.55, colour: 0.30, simplicity: 0.82, riff: 0.75, offbeatHook: 0.72, lyric: 0.42 },
  'dorian-vale': { syncopation: 0.28, swing: 0.32, humanize: 0.20, space: 0.62, reduce: 0.48, contrast: 0.72, earlyHook: 0.90, hookReturn: 0.76, darkness: 0.95, colour: 0.38, simplicity: 0.70, riff: 0.52, offbeatHook: 0.38, lyric: 0.60 },
  'marlowe-crane': { syncopation: 0.48, swing: 0.75, humanize: 0.35, space: 0.64, reduce: 0.64, contrast: 0.66, earlyHook: 0.68, hookReturn: 0.68, darkness: 0.55, colour: 0.62, simplicity: 0.88, riff: 0.92, offbeatHook: 0.58, lyric: 0.38 },
  'ezra-bloom': { syncopation: 0.42, swing: 0.56, humanize: 0.52, space: 0.68, reduce: 0.22, contrast: 0.96, earlyHook: 0.68, hookReturn: 0.95, darkness: 0.45, colour: 0.92, simplicity: 0.30, riff: 0.42, offbeatHook: 0.44, lyric: 0.72 },
  'rook-hollis': { syncopation: 0.36, swing: 0.60, humanize: 0.92, space: 0.62, reduce: 0.82, contrast: 0.68, earlyHook: 0.56, hookReturn: 0.62, darkness: 0.50, colour: 0.16, simplicity: 0.78, riff: 0.90, offbeatHook: 0.42, lyric: 0.36 },
  'abbot-lane': { syncopation: 0.32, swing: 0.50, humanize: 0.72, space: 0.95, reduce: 0.92, contrast: 0.78, earlyHook: 0.60, hookReturn: 0.64, darkness: 0.50, colour: 0.24, simplicity: 0.90, riff: 0.60, offbeatHook: 0.42, lyric: 0.48 },
  'kai-rennick': { syncopation: 0.48, swing: 0.46, humanize: 0.34, space: 0.82, reduce: 0.58, contrast: 0.94, earlyHook: 0.72, hookReturn: 0.92, darkness: 0.72, colour: 0.36, simplicity: 0.64, riff: 0.65, offbeatHook: 0.52, lyric: 0.54 },
  // ── Composers (lighter vote; they pull toward melody, themes and form) ──
  'aldric-vane': { contrast: 0.85, earlyHook: 0.6, hookReturn: 0.95, darkness: 0.35, colour: 0.45, simplicity: 0.4, riff: 0.2, offbeatHook: 0.3, lyric: 0.95, swing: 0.45 },
  'elsbeth-moor': { space: 0.75, hookReturn: 0.9, darkness: 0.8, colour: 0.3, simplicity: 0.7, riff: 0.3, lyric: 0.85, contrast: 0.6 },
  'tavi-rook': { syncopation: 0.78, darkness: 0.75, hookReturn: 0.85, simplicity: 0.7, riff: 0.72, offbeatHook: 0.65, contrast: 0.62, humanize: 0.6 },
  'brannoch-hale': { space: 0.88, contrast: 0.92, reduce: 0.62, darkness: 0.8, simplicity: 0.82, riff: 0.6, hookReturn: 0.82, lyric: 0.55, swing: 0.35 },
  'mortimer-glass': { darkness: 0.85, colour: 0.6, hookReturn: 0.85, contrast: 0.6, lyric: 0.72, riff: 0.45 },
  'iris-calder': { space: 0.88, reduce: 0.8, darkness: 0.72, colour: 0.72, simplicity: 0.75, lyric: 0.6, contrast: 0.55, riff: 0.35 },
  'severin-kade': { syncopation: 0.72, contrast: 0.85, darkness: 0.7, colour: 0.4, simplicity: 0.3, riff: 0.6, offbeatHook: 0.65 },
  'lio-marchetti': { colour: 0.95, swing: 0.68, hookReturn: 0.92, lyric: 0.88, contrast: 0.62, darkness: 0.3, simplicity: 0.35, offbeatHook: 0.55 },
};

/** What each seat says to the room about a Pulse song (shown in the lab and the session record). */
const STANCE: Record<string, string> = {
  'juno-ratchett': 'Knock the kick off the grid, ratchet into the drop, and leave a hole right before it.',
  'kip-marrow': 'Hook in the first minute, then make the second drop bigger than the first.',
  'dorian-vale': 'Darken it: lean on the flat six and keep the hook sticky.',
  'marlowe-crane': 'Lock the pocket, keep the chords still, and let the riff be the hook.',
  'ezra-bloom': 'Richer chords, a big fill into the drop, and bring that hook home at the end.',
  'rook-hollis': 'Let it breathe like players: loosen the timing and cut what a band could not play.',
  'abbot-lane': 'Take things out until it hurts, then stop. Silence before the drop does the work.',
  'kai-rennick': 'Quiet against loud. Strip the breakdown to the motif alone, then hit the last drop hard.',
  'aldric-vane': 'Give the hook a shape you can whistle, and pay it off at the end.',
  'elsbeth-moor': 'Modal and dark, slow chords, and the theme should come back changed.',
  'tavi-rook': 'One signature sound, polyrhythm under it, and the motif in every section.',
  'brannoch-hale': 'Terrace it: add a layer each pass, peak, then cut to silence.',
  'mortimer-glass': 'Minor with a twist, a theme that changes costume each time it returns.',
  'iris-calder': 'Atmosphere first. Suspended colour, no hurry to resolve.',
  'severin-kade': 'Accents in odd places. Make the climax a collision.',
  'lio-marchetti': 'Warm extended chords and a big emotional reprise of the theme.',
};

export interface CouncilSeatInRoom {
  id: string;
  name: string;
  title: string;
  /** 'band' = a Chora Session Band player sitting in on this song. */
  council: 'producer' | 'composer' | 'band';
  weight: number;
  stance: string;
  /** This seat's vote on each lever (0 against … 1 for); absent = no opinion. */
  votes: Partial<Record<LeverId, number>>;
}

export interface CouncilChange {
  what: string;
  /** Names of the seats that pushed hardest for it. */
  by: string[];
}

export interface CouncilSession {
  mode: CouncilMode;
  lead: { id: string; name: string; title: string } | null;
  seats: CouncilSeatInRoom[];
  levers: Record<LeverId, number>;
  changes: CouncilChange[];
}

/** 'full' = producers + composers (default), 'producers' = Producer Council only, 'off' = A/B baseline. */
export type CouncilMode = 'full' | 'producers' | 'off';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inRange = (v: number, r?: [number, number]) => Boolean(r && v >= r[0] && v <= r[1]);

/** How much a seat's taste fits this song (before the council weight and the lead bonus). */
export function seatFit(seat: SignatureSeat, bpm: number): number {
  let w = seat.taste.families.includes('electronic') ? 1 : 0.6;
  const t = seat.taste.tempo;
  if (!t) w += 0.15;
  else if (inRange(bpm, t)) w += 0.3;
  else if (inRange(bpm / 2, t) || inRange(bpm * 2, t)) w += 0.15;
  return w;
}

const NEUTRAL: Record<LeverId, number> = Object.fromEntries(LEVERS.map((l) => [l, 0.5])) as Record<LeverId, number>;

/** Convene the room for one song. */
export function conveneCouncil(opts: { seed: number; bpm: number; mode?: CouncilMode; taste?: PulseTaste | null }): CouncilSession {
  const mode = opts.mode ?? 'full';
  if (mode === 'off') return { mode, lead: null, seats: [], levers: { ...NEUTRAL }, changes: [] };

  const producers = SIGNATURE_COUNCILS.producer.seats;
  const composers = mode === 'full' ? SIGNATURE_COUNCILS.composer.seats : [];

  // Lead producer: a weighted draw by fit so the best fits lead more often, but everyone gets songs.
  const r = rng(opts.seed ^ 0x51ed270b);
  // Listeners' votes lean the draw toward producers whose songs they liked (services/pulse/taste.ts).
  const fits = producers.map((s) => seatFit(s, opts.bpm) * (opts.taste ? opts.taste.w(`lead:${s.id}`) : 1));
  let pick = r() * fits.reduce((a, b) => a + b, 0);
  let leadIdx = 0;
  for (; leadIdx < fits.length - 1; leadIdx++) { pick -= fits[leadIdx]; if (pick <= 0) break; }
  const lead = producers[leadIdx];

  const seats: CouncilSeatInRoom[] = [...producers, ...composers].map((s) => {
    const base = seatFit(s, opts.bpm) * (s.council === 'composer' ? COMPOSER_WEIGHT : 1);
    return {
      id: s.id, name: s.name, title: s.title, council: s.council,
      weight: Math.round(base * (s.id === lead.id ? LEAD_WEIGHT : 1) * 100) / 100,
      stance: STANCE[s.id] ?? '',
      votes: { ...(VOTES[s.id] ?? {}) },
    };
  });

  const session: CouncilSession = { mode, lead: { id: lead.id, name: lead.name, title: lead.title }, seats, levers: { ...NEUTRAL }, changes: [] };
  tally(session);
  return session;
}

/** Count every seat's vote into the levers (call again when someone joins the room). */
export function tally(session: CouncilSession): void {
  const levers = { ...NEUTRAL };
  for (const l of LEVERS) {
    let num = 0, den = 0;
    for (const s of session.seats) {
      const v = s.votes[l];
      if (v === undefined) continue;
      num += s.weight * v;
      den += s.weight;
    }
    if (den > 0) levers[l] = Math.round((num / den) * 1000) / 1000;
  }
  session.levers = levers;
}

/** A Session Band player's vote weight next to a producer's. */
export const BAND_WEIGHT = 0.6;

/**
 * A Chora Session Band player sits in: their personality's playing traits become votes, so the
 * players collaborate with the councils on how the song is produced (a loose, behind-the-beat
 * player argues for swing and human timing; a busy one against stripping the layers).
 */
export function seatBandPlayer(session: CouncilSession, guest: {
  id: string; name: string; title: string; stance: string;
  traits: { pocket: number; tightness: number; density: number; dynamics: number; complexity: number; fills: number; swing: number; space: number };
}, extraVotes: Partial<Record<LeverId, number>> = {}): void {
  if (session.mode === 'off') return;
  const t = guest.traits;
  const c = (x: number) => Math.max(0.05, Math.min(0.95, x));
  session.seats.push({
    id: guest.id, name: guest.name, title: guest.title, council: 'band', weight: BAND_WEIGHT, stance: guest.stance,
    votes: {
      swing: c(0.5 + t.swing * 1.5 + Math.max(0, t.pocket) * 8),
      humanize: c(1 - t.tightness),
      syncopation: c(0.45 + t.complexity * 0.45),
      reduce: c(0.5 - t.density * 0.35),
      space: c(t.space),
      contrast: c(0.45 + t.fills * 0.3 + t.dynamics * 0.2),
      colour: c(0.35 + t.complexity * 0.55),
      offbeatHook: c(0.45 + t.complexity * 0.3),
      ...extraVotes,
    },
  });
  tally(session);
}

/** The two seats that pushed a lever hardest in the given direction (for the session record). */
function pushers(session: CouncilSession, lever: LeverId, up = true): string[] {
  return session.seats
    .map((s) => ({ s, push: s.weight * ((s.votes[lever] ?? 0.5) - 0.5) * (up ? 1 : -1) }))
    .filter((x) => x.push > 0)
    .sort((a, b) => b.push - a.push)
    .slice(0, 2)
    .map((x) => x.s.name);
}

export function note(session: CouncilSession, what: string, lever: LeverId, up = true) {
  session.changes.push({ what, by: pushers(session, lever, up) });
}

const centred = (v: number) => v - 0.5;

// ── 1. Progression ───────────────────────────────────────────────────────────

/** Lower = the council's favourite wins more often; higher = more variety. */
const PROG_TEMPERATURE = 0.8;

const DARK = /^b(VI|III|II|VII)/;
const EXTENDED = /(7|9|11|13|6)/;

export function scoreProgression(p: PulseProgression, levers: Record<LeverId, number>): number {
  const n = Math.max(1, p.chords.length);
  const dark = p.chords.filter((c) => DARK.test(c.roman)).length / n;
  const ext = p.chords.filter((c) => EXTENDED.test(c.chordId)).length / n;
  const distinct = new Set(p.chords.map((c) => `${c.rootPc}:${c.chordId}`)).size;
  return centred(levers.darkness) * dark * 6
    + centred(levers.colour) * ext * 5
    + centred(levers.simplicity) * (4 - distinct) * 1.2;
}

/** The council hears several written progressions and keeps the one it votes for. */
export function councilProgression(
  session: CouncilSession,
  opts: { pool: PulseProgression[]; keyPc: number; colour: 0 | 1 | 2 | 3; seed: number },
): PulseProgression {
  const first = chooseProgression(opts);
  if (session.mode === 'off') return first;
  // The room hears six written progressions and votes; the vote tilts the odds (softmax) rather than
  // always taking the top scorer, so the channel keeps its harmonic variety.
  const cands = [first];
  for (let k = 1; k < 6; k++) cands.push(chooseProgression({ ...opts, seed: (opts.seed + Math.imul(k, 0x9e3779b1)) >>> 0 }));
  const weights = cands.map((c) => Math.exp(scoreProgression(c, session.levers) / PROG_TEMPERATURE));
  let pick = rng(opts.seed ^ 0x3c6ef372)() * weights.reduce((a, b) => a + b, 0);
  let best = cands[cands.length - 1];
  for (let i = 0; i < cands.length; i++) { pick -= weights[i]; if (pick <= 0) { best = cands[i]; break; } }
  if (best.romanDisplay !== first.romanDisplay) {
    const L = session.levers;
    const lever: LeverId = Math.abs(centred(L.darkness)) >= Math.abs(centred(L.colour)) && Math.abs(centred(L.darkness)) >= Math.abs(centred(L.simplicity))
      ? 'darkness'
      : Math.abs(centred(L.colour)) >= Math.abs(centred(L.simplicity)) ? 'colour' : 'simplicity';
    note(session, `Chose the progression ${best.romanDisplay} over ${first.romanDisplay}`, lever, L[lever] >= 0.5);
  }
  return best;
}

// ── 2. Hook taste (read by hookWriter.writeHook) ─────────────────────────────

export interface HookTaste { riff: number; offbeat: number; simplicity: number; lyric: number }

export const hookTasteOf = (session: CouncilSession): HookTaste | undefined =>
  session.mode === 'off'
    ? undefined
    : { riff: session.levers.riff, offbeat: session.levers.offbeatHook, simplicity: session.levers.simplicity, lyric: session.levers.lyric };

/** Council bonus for one hook candidate, capped so the critic's clash rules always win. */
export function hookTasteBonus(t: HookTaste, cand: { form: string; offbeatFrac: number; notesPerBar: number; span: number; clashes: number }): number {
  let b = 0;
  const riffy = cand.form === 'riff' || cand.form === 'AAAB' || cand.form === 'dialogue';
  b += centred(t.riff) * (riffy ? 6 : -2);
  if (cand.form === 'dialogue') b += centred(t.simplicity) * 2.2;
  b += centred(t.offbeat) * (cand.offbeatFrac - 0.4) * 8;
  b += centred(t.simplicity) * -(cand.notesPerBar - 2.5) * 1.5;
  b += centred(t.lyric) * (Math.min(cand.span, 12) / 12 - 0.5) * 8;
  if (cand.clashes > 0 && b > 0) b = 0;
  return Math.max(-6, Math.min(6, b));
}

// ── 3. Arrangement + groove ──────────────────────────────────────────────────

const clone = (g: GenreGrammar): GenreGrammar => ({
  ...g,
  pocket: { ...g.pocket },
  grooves: g.grooves.map((t) => ({ ...t, lanes: { ...t.lanes } })),
  form: g.form.map((s) => ({ ...s, energy: [...s.energy] as [number, number], phrases: s.phrases.map((p) => ({ ...p, layers: { ...p.layers } })) })),
});

function addSteps(lane: string | undefined, steps: number[], vel: number): string {
  const base = (lane ?? '.'.repeat(16)).split('');
  const ch = String(Math.max(1, Math.min(9, Math.round(vel * 10))));
  for (let i = 0; i < base.length; i++) {
    if (steps.includes(i % 16) && base[i] === '.') base[i] = ch;
  }
  return base.join('');
}

const SOFT_FILLS: FillId[] = ['none', 'snareFlam', 'openHat'];

/** Rewrite a genre grammar the way the room voted. */
export function councilGrammar(session: CouncilSession, g: GenreGrammar): GenreGrammar {
  if (session.mode === 'off') return g;
  const L = session.levers;
  const out = clone(g);

  // Swing: the genre keeps its feel; the room nudges it.
  const sw = Math.max(0, Math.min(0.45, g.swing + centred(L.swing) * 0.16));
  if (Math.abs(sw - g.swing) > 0.008) {
    out.swing = Math.round(sw * 1000) / 1000;
    note(session, `${sw > g.swing ? 'Swung' : 'Straightened'} the 16ths (${g.swing.toFixed(2)} → ${out.swing.toFixed(2)})`, 'swing', sw > g.swing);
  }

  // Syncopation: percussion off the beat, and a ghost kick on the last 16th of the bar.
  if (L.syncopation > 0.52) {
    const thin = g.thinGroove;
    const ghostKick = L.syncopation > 0.6;
    for (const t of out.grooves) {
      if (t.id === thin) continue;
      t.lanes.perc = addSteps(t.lanes.perc, [3, 10], 0.25 + 0.4 * L.syncopation);
      if (ghostKick && t.lanes.kick && t.lanes.kick.length >= 16) t.lanes.kick = addSteps(t.lanes.kick, [14], 0.35);
    }
    note(session, ghostKick ? 'Syncopated percussion and a ghost kick before every downbeat' : 'Added off-beat percussion', 'syncopation');
  }

  const isBeforeBuild = (i: number) => out.form[i + 1]?.section === 'build';
  const drops = out.form.filter((s) => s.section === 'drop');
  const firstDrop = drops[0];
  const lastDrop = drops[drops.length - 1];
  const breakdown = out.form.find((s) => s.section === 'breakdown');
  const intro = out.form.find((s) => s.section === 'intro');
  const outro = out.form.find((s) => s.section === 'outro');

  // Fills into the builds: big snare runs (contrast) or ratchets (syncopation). Never into a drop:
  // the arrangement leaves a breath there.
  if (L.contrast > 0.6 || L.syncopation > 0.62) {
    const fill: FillId = L.syncopation > L.contrast ? 'ratchet' : 'snare16';
    let changed = 0;
    out.form.forEach((s, i) => {
      if (!isBeforeBuild(i)) return;
      const last = s.phrases[s.phrases.length - 1];
      if (SOFT_FILLS.includes(last.fill ?? 'none')) { last.fill = fill; changed++; }
    });
    if (changed) note(session, fill === 'ratchet' ? 'Ratchet fills into the builds' : 'Big snare fills into the builds', fill === 'ratchet' ? 'syncopation' : 'contrast');
  }

  // Reduction: drop 1 earns its layers; drop 2 gets everything back.
  if (L.reduce > 0.55 && firstDrop && firstDrop !== lastDrop) {
    const ph = firstDrop.phrases[0];
    const took: string[] = [];
    if (ph.layers.pad && ph.layers.pad !== 'off') { ph.layers.pad = 'off'; took.push('pad'); }
    if (L.reduce > 0.66 && ph.layers.perc && ph.layers.perc !== 'off') { ph.layers.perc = 'off'; took.push('percussion'); }
    if (took.length) note(session, `Held the ${took.join(' and ')} back from the first half of drop 1`, 'reduce');
  }
  if (breakdown && L.reduce > 0.6) {
    const took: string[] = [];
    for (const ph of breakdown.phrases) {
      if (ph.layers.hats && ph.layers.hats !== 'off') { ph.layers.hats = 'off'; if (!took.includes('hats')) took.push('hats'); }
      if (L.hookReturn > 0.66 && ph.layers.pad && ph.layers.pad !== 'off' && ph.layers.lead) { ph.layers.pad = 'off'; if (!took.includes('pad')) took.push('pad'); }
    }
    if (took.length) note(session, `Stripped the breakdown (no ${took.join(', no ')})${took.includes('pad') ? ', leaving the motif alone' : ''}`, 'reduce');
  }

  // Contrast: a deeper breakdown and the hook an octave up in the last drop.
  if (L.contrast > 0.62) {
    if (breakdown) breakdown.energy = [breakdown.energy[0] * 0.85, breakdown.energy[1] * 0.85];
    if (lastDrop && lastDrop !== firstDrop) {
      const ph = lastDrop.phrases[lastDrop.phrases.length - 1];
      if (ph.layers.lead === 'on') ph.layers.lead = 'octave';
    }
    note(session, 'Deeper breakdown, and the hook jumps an octave for the end of the last drop', 'contrast');
  }

  // Early hook: tease it before the first build.
  if (L.earlyHook > 0.6 && intro) {
    const ph = intro.phrases[intro.phrases.length - 1];
    if (!ph.layers.lead || ph.layers.lead === 'off') {
      ph.layers.lead = 'tease';
      note(session, 'Teased the hook in the intro', 'earlyHook');
    }
  }

  // Hook return: the theme comes home in the outro.
  if (L.hookReturn > 0.6 && outro) {
    const ph = outro.phrases[0];
    if (!ph.layers.lead || ph.layers.lead === 'off') {
      ph.layers.lead = 'soft';
      note(session, 'Brought the hook back, softly, in the outro', 'hookReturn');
    }
  }
  return out;
}

// ── 4. Polish: silence before the drop + human timing (every genre, grammar or legacy) ──

export function councilPolish(
  session: CouncilSession,
  track: { sections: Array<{ section: string; startBar: number }>; hits: PulseDrumHit[]; notes: PulseNoteEvent[]; kicks: number[]; seed: number },
): void {
  if (session.mode === 'off') return;
  const L = session.levers;

  // Silence before the drop ("Hold Still—Then Move"): everything stops for 1 or 2 beats so the drop lands.
  const gap = L.space >= 0.70 ? 2 : L.space >= 0.54 ? 1 : 0;
  if (gap) {
    const drops = track.sections.filter((s) => s.section === 'drop' && s.startBar > 0).map((s) => s.startBar * 4);
    for (const d of drops) {
      const a = d - gap;
      for (let i = track.hits.length - 1; i >= 0; i--) {
        const h = track.hits[i];
        if (h.beat >= a - 0.01 && h.beat < d - 0.01) track.hits.splice(i, 1);
      }
      for (let i = track.kicks.length - 1; i >= 0; i--) {
        if (track.kicks[i] >= a - 0.01 && track.kicks[i] < d - 0.01) track.kicks.splice(i, 1);
      }
      for (let i = track.notes.length - 1; i >= 0; i--) {
        const n = track.notes[i];
        if (n.beat >= a - 0.01 && n.beat < d - 0.01) track.notes.splice(i, 1);
        else if (n.beat < a && n.beat + n.len > a) n.len = Math.max(0.05, a - n.beat);
      }
    }
    if (drops.length) note(session, `${gap === 2 ? 'Two beats' : 'One beat'} of silence before every drop`, 'space');
  }

  // Human timing: drums (never the kick, it drives the sidechain and the DJ grid) and keys.
  const h = Math.max(0, Math.min(1, (L.humanize - 0.35) / 0.5));
  if (h > 0.05) {
    // Jitter comes from each event's own identity (not a running stream), so the listener's private
    // notes never change the timing of the shared sections on another device.
    const jit = (beat: number, salt: number) => {
      let x = (track.seed ^ 0x2f6b1a93 ^ Math.imul(Math.round(beat * 960) + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
      x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
      return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
    };
    const voiceSalt = (id: string) => { let v = 0; for (let i = 0; i < id.length; i++) v = (v * 31 + id.charCodeAt(i)) | 0; return v; };
    // The last beat before a section change keeps its written timing, so no hit slides into a
    // breath the arrangement left before a drop.
    const edges = track.sections.map((s) => s.startBar * 4);
    // Events on a section's first beat stay put too, so nothing slips back into the previous section.
    const nearEdge = (beat: number) => edges.some((e) => beat < e + 0.05 && beat > e - 1.05);
    for (const hit of track.hits) {
      if (hit.drum === 'kick' || hit.drum === 'subKick') continue;
      const sv = voiceSalt(hit.drum);
      const j = (jit(hit.beat, sv) - 0.5) * 0.02 * h;
      const v = jit(hit.beat, sv + 1) - 0.5;
      if (!nearEdge(hit.beat)) hit.beat = Math.max(0, hit.beat + j);
      hit.vel = Math.max(0.05, Math.min(1, hit.vel * (1 + v * 0.2 * h)));
    }
    for (const n of track.notes) {
      if (n.seat === 'bass') continue;
      const sv = voiceSalt(n.seat) + n.midi * 131;
      const j = (jit(n.beat, sv) - 0.5) * 0.012 * h;
      const v = jit(n.beat, sv + 1) - 0.5;
      if (!nearEdge(n.beat)) n.beat = Math.max(0, n.beat + j);
      n.vel = Math.max(0.05, Math.min(1, n.vel * (1 + v * 0.14 * h)));
    }
    note(session, 'Loosened the drum and key timing like players', 'humanize');
  }
}

/** One line for the on-air credits. */
export function councilCredit(session: CouncilSession): string | null {
  if (!session.lead) return null;
  return session.mode === 'full'
    ? `Produced by the Pulse Producer Council, led by ${session.lead.name}, with the Composer Council`
    : `Produced by the Pulse Producer Council, led by ${session.lead.name}`;
}

export type { PhraseSpec, SectionSpec };
