// The hymnal's band: the Chora Session Band performing under a producer, checked by the composer council.
//
// The composer (hymnDirector) writes the form, the tune, its harmony and the parts that ARE the
// composition — the Schola's chorale, a solo line, a chant. Where a section wants accompaniment, it
// hands this file a chart (phrases, the chord under every beat, which instruments are free) and the
// producer takes over:
//
//   1. Talkback. The producer briefs the band in words — "everybody out except Theo and Dwayne.
//      Theo, Midnight, sparse. Dwayne, Sunday Morning, hold, softer." — and those words go through
//      the Session Band's own direction parser (applyDirection), exactly as a producer's typed
//      talkback does in Chora. The players answer in their own voices.
//   2. Performance. Each bar, the seated players perform it with playBar under the personality
//      they were asked for: their pocket, their dynamics, their voicings and ornaments, their sense
//      of when to leave space. Nothing here writes their notes; they play.
//   3. The composer council. The band's take goes through the council's critic (range, key,
//      strong-beat rubs against the composed parts, doubling, flat dynamics) and its repair pass,
//      and what the council said is logged with the talkback.
//
// The result is the section's accompaniment as HymnEvents on the runner's instruments, plus a feed
// of everything said — shown in the lab and admin, so the room's "who is playing and why" is visible.

import { BAND, playerRange, type BandPlayer } from '../../melos/beats/band/roster';
import { applyDirection, energyAt, newBandDirection } from '../../melos/beats/band/direction';
import { genreById } from '../../melos/beats/band/styles';
import { hashSeed, playBar, type BandShared, type BarFrame, type FrameChord } from '../../melos/beats/band/performer';
import { critiqueComposition, type Composition, type ComposedPart } from '../../melos/beats/council/composeCouncil';
import { repairComposition } from '../../melos/beats/council/councilRepair';
import type { ComposeContext, PartRole } from '../../melos/beats/council/composeContext';
import { pcName, scalePitchClasses } from '../../melos/theory';
import { MINOR_MODES, type ModeName } from './hymnal';
import type { HymnEvent, RigId } from './hymnDirector';

// ── shapes ───────────────────────────────────────────────────────────────────────────────────────

/** One breath-length phrase of a section, on its own beat grid (phrases start on the breath). */
export interface ChartPhrase {
  /** Seconds from the start of the hour. */
  start: number;
  beatSec: number;
  /** Length in beats (the held last note included). */
  beats: number;
  /** Chords, in beats from the phrase start. */
  chords: FrameChord[];
  /** Ritardando: how much the last two beats broaden (0 = strict; 0.3 = the cadence breathes). */
  rit: number;
}

export interface BandChart {
  /** "chorale" | "processional" | "arpeggio" … — how the producer briefs. */
  texture: string;
  /** Instruments the band plays (the section's other instruments are the composer's). */
  bandRigs: RigId[];
  mode: ModeName;
  tonicPc: number;
  phrases: ChartPhrase[];
  /** What the composer already wrote in this section — for the council's rub and doubling checks. */
  written: HymnEvent[];
  /** Someone holds long chords (the Schola): the band can comp lighter. */
  padding: boolean;
  /** 0 … 1 — the section's place in the arc (depth is low, the Return a little higher). */
  energy: number;
  seed: number;
  tuneTitle?: string;
}

export type TalkKind = 'producer' | 'ack' | 'player' | 'council';
export interface TalkLine {
  at: number;
  kind: TalkKind;
  /** "Producer", "Composer council", or a player's name. */
  who: string;
  /** The personality a player spoke in. */
  persona?: string;
  text: string;
}

export interface BandTake { events: HymnEvent[]; talk: TalkLine[] }

// ── the seats ────────────────────────────────────────────────────────────────────────────────────

/** Who plays each of the runner's instruments, in which personality. */
interface Seat { player: string; persona: string; role: PartRole | null; range: [number, number]; pan: number }
const SEATS: Partial<Record<RigId, Seat>> = {
  bass:    { player: 'dwayne', persona: 'sunday',   role: 'bass',            range: [28, 52], pan: 0 },
  drum:    { player: 'amara',  persona: 'griot',    role: null,              range: [36, 72], pan: -0.2 },
  harp:    { player: 'theo',   persona: 'midnight', role: 'arp',             range: [43, 76], pan: 0.3 },
  piano:   { player: 'theo',   persona: 'midnight', role: 'arp',             range: [40, 76], pan: 0.2 },
  pluck:   { player: 'nova',   persona: 'neon',     role: 'arp',             range: [48, 69], pan: -0.3 },
  cello:   { player: 'ingrid', persona: 'lantern',  role: 'harmony',         range: [36, 67], pan: -0.3 },
  strings: { player: 'elena',  persona: 'chamber',  role: 'pad',             range: [43, 74], pan: -0.1 },
  flute:   { player: 'felix',  persona: 'pastoral', role: 'counter-melody',  range: [57, 74], pan: 0.35 },
  ney:     { player: 'felix',  persona: 'pastoral', role: 'counter-melody',  range: [55, 72], pan: 0.35 },
};

/** The producer's word for what each seat should do in each kind of section. */
function brief(texture: string, rig: RigId): string {
  switch (rig) {
    // Not "hold": a held bass under a held choir is the wall of sustain the hymnal must not be.
    case 'bass': return texture === 'arpeggio' ? 'Sunday Morning, softer' : 'Sunday Morning, simpler, softer';
    case 'drum': return texture === 'processional' ? 'The Griot, simpler' : 'The Griot, sparse, softer';
    case 'harp': case 'piano': return 'Midnight, sparse';
    case 'pluck': return texture === 'solo' ? 'Neon, sparse, softer, chill' : 'Neon, simpler, softer';
    case 'cello': return 'Lantern, simpler';
    case 'strings': return 'Chamber, softer';
    case 'flute': case 'ney': return 'Pastoral, sparse';
    default: return '';
  }
}

const SCALE_ID: Record<ModeName, string> = { ionian: 'major', dorian: 'dorian', phrygian: 'phrygian', lydian: 'lydian', mixolydian: 'mixolydian', aeolian: 'minor' };

/** Seconds of a beat position inside a phrase, with the cadence broadening over its last two beats. */
export function phraseTime(ph: Pick<ChartPhrase, 'start' | 'beatSec' | 'beats' | 'rit'>, beat: number): number {
  const from = Math.max(0, ph.beats - 2);
  const over = Math.max(0, beat - from);
  // Tempo slows linearly across the last two beats: integral of (1 + rit * x/2) dx.
  return ph.start + ph.beatSec * (beat + ph.rit * (over * over) / 4);
}

const pick = <T,>(xs: T[], n: number): T => xs[((n % xs.length) + xs.length) % xs.length];

// ── the take ─────────────────────────────────────────────────────────────────────────────────────

export function performBand(chart: BandChart): BandTake {
  const talk: TalkLine[] = [];
  const events: HymnEvent[] = [];
  const seated = chart.bandRigs.filter((r) => SEATS[r]);
  if (!seated.length || !chart.phrases.length) return { events, talk };
  const t0 = chart.phrases[0].start;
  const say = (kind: TalkKind, who: string, text: string, persona?: string, at = t0) => talk.push({ at, kind, who, persona, text });

  // 1. Talkback — through the band's own parser.
  const dir = newBandDirection('sacred');
  const names = [...new Set(seated.map((r) => BAND.find((p) => p.id === SEATS[r]!.player)!.name.split(' ')[0]))];
  const lines = [
    `everybody out except ${names.join(' and ')}`,
    ...seated.map((r) => `${BAND.find((p) => p.id === SEATS[r]!.player)!.name.split(' ')[0]}, ${brief(chart.texture, r)}`),
  ];
  const what = chart.tuneTitle ? `"${chart.tuneTitle}", ${chart.texture}` : chart.texture;
  const lead = chart.padding ? 'The Schola has the hymn — you are under it.' : 'Room tone first; let it ring.';
  say('producer', 'Producer', `${what[0].toUpperCase()}${what.slice(1)}. ${lead} ${lines.join('. ')}.`);
  const outcome = applyDirection(dir, lines.join('. '), 0);
  let n = Math.floor(chart.seed % 97);
  for (const a of outcome.acks) {
    const p = BAND.find((x) => x.id === a.playerId);
    if (!p || !dir.players[p.id].in) continue;
    const persona = p.personas.find((x) => x.id === dir.players[p.id].persona) ?? p.personas[0];
    say('ack', p.name, `${pick(persona.lines.ack, n++)} (${a.did})`, persona.name);
  }

  // 2. Performance — bar by bar, each seated player under their pinned personality.
  const genre = genreById('sacred');
  const scale = scalePitchClasses(chart.tonicPc, SCALE_ID[chart.mode]);
  const minor = MINOR_MODES.includes(chart.mode);
  const mem: Record<string, Record<string, unknown>> = {};
  /** Notes by rig, in GLOBAL beats (phrases laid end to end) — the council's timeline. */
  const parts = new Map<RigId, { start: number; length: number; pitch: number; velocity: number }[]>();
  const ctxBars: ComposeContext['bars'] = [];
  const offsets: number[] = [];
  let gBeat = 0, bar = 0;
  chart.phrases.forEach((ph, pi) => {
    offsets.push(gBeat);
    const nBars = Math.max(1, Math.ceil(ph.beats / 4 - 1e-6));
    for (let k = 0; k < nBars; k++) {
      const b0 = k * 4;
      const inBar = (c: FrameChord) => c.at < b0 + 4 - 1e-6 && c.at + c.beats > b0 + 1e-6;
      let chords = ph.chords.filter(inBar).map((c) => ({ at: Math.max(0, c.at - b0), beats: Math.min(c.at + c.beats, b0 + 4) - Math.max(c.at, b0), pcs: c.pcs }));
      if (!chords.length) chords = [{ at: 0, beats: 4, pcs: ph.chords[ph.chords.length - 1]?.pcs ?? [chart.tonicPc] }];
      const nextPh = k + 1 < nBars ? ph : chart.phrases[pi + 1];
      const nextAt = k + 1 < nBars ? b0 + 4 : 0;
      const next = nextPh?.chords.find((c) => c.at + c.beats > nextAt + 1e-6)?.pcs ?? chords[0].pcs;
      const f: BarFrame = {
        bar, beats: 4, chords, next, keyPc: chart.tonicPc, scale, minor,
        phrasePos: k, phraseLen: nBars, genre,
        energy: Math.max(0.05, Math.min(0.6, chart.energy * 0.6 + energyAt(dir, bar) * 0.4)),
        breakdown: false, seed: hashSeed('hymnal', chart.seed, bar),
      };
      ctxBars.push({ bar: bar + 1, at: gBeat + b0, beats: 4, sig: '4/4', inRegion: true, chordPcs: chords[0].pcs });
      const shared: BandShared = { kicks: [], padding: chart.padding };
      for (const p of BAND) {
        const rigs = seated.filter((r) => SEATS[r]!.player === p.id);
        if (!rigs.length || !dir.players[p.id].in) continue;
        const rig = rigs[0];
        const seat = SEATS[rig]!;
        const [lo, hi] = playerRange(p, 'sacred');
        const player: BandPlayer = { ...p, range: [Math.max(lo, seat.range[0]), Math.min(hi, seat.range[1])] };
        const persona = p.personas.find((x) => x.id === (dir.players[p.id].persona ?? seat.persona)) ?? p.personas[0];
        mem[p.id] ??= {};
        const out = playBar({ player, persona, dir: dir.players[p.id], mem: mem[p.id] }, f, shared);
        const list = parts.get(rig) ?? [];
        for (const note of out.notes) {
          if (b0 + note.at >= ph.beats - 1e-6) continue;           // past the phrase's held last note
          list.push({ start: gBeat + b0 + note.at, length: Math.min(note.len, ph.beats - b0 - note.at), pitch: note.key, velocity: note.vel });
        }
        parts.set(rig, list);
      }
      bar++;
    }
    gBeat += ph.beats;
  });

  // 3. The composer council: critique, repair, and say what it found.
  const toBeat = (sec: number): number => {
    for (let i = chart.phrases.length - 1; i >= 0; i--) {
      const ph = chart.phrases[i];
      if (sec >= ph.start - 1e-6) return offsets[i] + (sec - ph.start) / ph.beatSec;
    }
    return 0;
  };
  const writtenByRig = new Map<string, [number, number, number, number][]>();
  for (const e of chart.written) {
    const l = writtenByRig.get(e.rig) ?? [];
    l.push([toBeat(e.at), e.holdSec / (chart.phrases[0].beatSec || 1), e.note, Math.round(e.velocity * 127)]);
    writtenByRig.set(e.rig, l);
  }
  const ctx = {
    song: {
      title: chart.tuneTitle ?? 'Hymnal', key: `${pcName(chart.tonicPc)} ${chart.mode}`,
      scaleTones: scale.map((on, pc) => (on ? pcName(pc) : '')).filter(Boolean).join(' '),
      keyPc: chart.tonicPc, scaleId: SCALE_ID[chart.mode], tempo: '', meter: '4/4', sections: [], totalBars: bar,
    },
    region: { startBar: 1, endBar: bar, beats: gBeat, seconds: 0 },
    bars: ctxBars,
    tracks: [...writtenByRig].map(([rig, notes]) => ({ id: `composer:${rig}`, name: `the Schola's ${rig}`, kind: 'instrument' as const, notes })),
    lyrics: [],
    request: { description: '', startBeats: 0, endBeats: gBeat, targets: [], targetLabels: [] },
  } as unknown as ComposeContext;
  const compParts: ComposedPart[] = [];
  for (const [rig, notes] of parts) {
    const seat = SEATS[rig]!;
    if (!seat.role || !notes.length) continue;
    compParts.push({ target: rig, name: rig, role: seat.role, instrument: 'onda', intent: '', notes });
  }
  const comp: Composition = { brief: '', lyricReading: '', parts: compParts, critique: '' };
  const issues = critiqueComposition(comp, ctx).filter((i) => !/only spans/.test(i.message));
  const repaired = repairComposition(comp, ctx);
  for (const p of repaired.composition.parts) parts.set(p.target as RigId, p.notes);
  const who = (rig: string) => BAND.find((p) => p.id === SEATS[rig as RigId]?.player)?.name.split(' ')[0] ?? rig;
  if (!issues.length && !repaired.fixes.length) say('council', 'Composer council', `Clean take — in the mode, in range, no rubs${chart.padding ? ' against the Schola' : ''}.`);
  else {
    const heard = issues.slice(0, 2).map((i) => `${who(i.target)}: ${i.message}`);
    const fixed = repaired.fixes.slice(0, 2).map((f) => `${who(f.target)} — ${f.message}`);
    say('council', 'Composer council', [heard.length ? `Heard ${heard.join(' ')}` : '', fixed.length ? `Fixed: ${fixed.join('; ')}.` : ''].filter(Boolean).join(' '));
  }

  // One player says something at the top of the second phrase — a band, not a sequencer.
  if (chart.phrases.length > 1) {
    const r = seated[n % seated.length];
    const p = BAND.find((x) => x.id === SEATS[r]!.player)!;
    const persona = p.personas.find((x) => x.id === (dir.players[p.id].persona ?? SEATS[r]!.persona)) ?? p.personas[0];
    say('player', p.name, pick(persona.lines.groove, n + 3), persona.name, chart.phrases[1].start);
  }

  // Back to seconds, onto the runner's instruments.
  const toSec = (gb: number): number => {
    let i = offsets.length - 1;
    while (i > 0 && gb < offsets[i] - 1e-6) i--;
    return phraseTime(chart.phrases[i], gb - offsets[i]);
  };
  for (const [rig, notes] of parts) {
    const seat = SEATS[rig]!;
    for (const note of notes) {
      const at = toSec(note.start);
      const end = toSec(note.start + Math.max(0.1, note.length));
      if (rig === 'drum') {
        const off = note.pitch <= 50 ? -2 : note.pitch <= 58 ? 0 : note.pitch <= 64 ? 3 : 5;
        events.push({ at, rig, note: off, velocity: 0.04 + (note.velocity / 127) * 0.17, holdSec: 0.12, pan: seat.pan });
      } else {
        events.push({ at, rig, note: note.pitch, velocity: 0.06 + (note.velocity / 127) * 0.32, holdSec: Math.max(0.12, end - at), pan: seat.pan });
      }
    }
  }
  events.sort((a, b) => a.at - b.at);
  return { events, talk };
}
