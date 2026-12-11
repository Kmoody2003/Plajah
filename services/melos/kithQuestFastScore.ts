/**
 * Kith Quest on the FAST-channel music system (Kenne 2026-12-10: "upgrade the music to the new instrument and
 * composer system upgrades, that was in the fast channels").
 *
 * The written score (data/gameScores/kithQuest.ts) is performed by the same engine the FAST channels run on air:
 * ScoreRendererCore (services/ora/stillness) with its continuous WASM chairs and the AetherHall. Each written part
 * gets its own chair, and the strings move from LYRA samples-style patches to the physical ARCO sections
 * (bowed-string models with real players per desk: Violins I/II, Violas, Celli, Basses, solo violin and cello,
 * spiccato and pizzicato articulations). Harp and piano take the FAST channels' LYRA chairs; winds and brass stay
 * on their LYRA presets (the Opus choice: AULOS oboe and the CORNU dynamics are still open); SOMA keeps the drums.
 *
 * The composer council (the Chora band's critique) reads every cue's melody, counter and bass against its chords
 * and its notes are logged with the render; the written pitches stay as written (see COUNCIL_REPAIRS).
 */
import { QUEST_CUES, type Cue, type CuePart } from '../../data/gameScores/kithQuest';
import { partNotes, partDynDb } from './kithQuestChoraProjects';
import type { ChannelRigSpec, ChannelRigId } from '../ora/stillness/channelInstruments';
import type { ScoreEvent, ScoreMovement, EventRole } from '../ora/stillness/scoreComposer';
import type { SerializedEndlessScore } from '../ora/stillness/scoreRendererCore';
import { lyraEngineParams, lyraPatchFor } from './instruments/lyra/patch';
import { RV as LYRA_RV } from './instruments/lyra/params';
import { orchestraEngineParams, newOrchestraPatch } from './instruments/orchestra/patch';
import { presetsForOrchestra } from './instruments/orchestra/presets';
import { AR, RV as ORC_RV } from './instruments/orchestra/params';
import { somaEngineParams, newSomaPatch } from './instruments/soma/patch';
import { SOMA_PRESETS } from './instruments/soma/presets';
import { RV as SOMA_RV } from './instruments/soma/params';
import { critiqueComposition, type Composition, type ComposedPart } from './beats/council/composeCouncil';
import { repairComposition } from './beats/council/councilRepair';
import type { ComposeContext, PartRole } from './beats/council/composeContext';

/**
 * The council critiques every cue but re-pitches none: its ranges and key checks are the Chora band's (melody
 * G3–E6, natural-minor scale), so its repairs would fold the flute's high line down an octave and "fix" the
 * leading tones and borrowed chords the score writes on purpose (D♯ in Frostfern, A♭ in Dreamtide). Its notes are
 * logged with each render for a human to weigh.
 */
const COUNCIL_REPAIRS = (_id: string) => false;

/* ── Chairs ───────────────────────────────────────────────────────────────────────────────── */

type Build = () => Array<[number, number]>;
const asMap = (base: Array<[number, number]>, mixId: number, over: Record<number, number> = {}) => {
  const m = new Map<number, number>(base);
  m.set(mixId, 0);                       // the AetherHall is the room
  for (const [k, v] of Object.entries(over)) m.set(Number(k), v);
  return [...m.entries()];
};
const lyra = (preset: string): Build => () => asMap(lyraEngineParams(lyraPatchFor(preset)), LYRA_RV.MIX);
const arco = (preset: string, over: Record<number, number> = {}): Build => () => {
  const p = presetsForOrchestra('arco').find((x) => x.id === preset) ?? presetsForOrchestra('arco')[0]!;
  return asMap(orchestraEngineParams(newOrchestraPatch('arco', p)), ORC_RV.MIX, over);
};
const soma = (preset: string): Build => () => {
  const p = SOMA_PRESETS.find((x) => x.id === preset) ?? SOMA_PRESETS[0]!;
  return asMap(somaEngineParams(newSomaPatch(p)), SOMA_RV.MIX);
};

/** ARCO desk: one instrument kind, a section of real players, an articulation. Sizes index ARCO_SECTION_SIZES. */
const DESK = { violins: [0, 5], violas: [1, 4], celli: [2, 4], basses: [3, 3] } as const;
const ART = { sustain: 0, detache: 1, spiccato: 2, pizz: 3, tremolo: 5, sulTasto: 8, marcato: 9 } as const;
function desk(kind: keyof typeof DESK, artic: number, extra: Record<number, number> = {}): Build {
  const [inst, size] = DESK[kind];
  return arco('arco-full-strings', { [AR.ENSEMBLE]: 0, [AR.INSTRUMENT]: inst, [AR.SECTION]: size, [AR.ARTIC]: artic, [AR.DYNAMICS]: 0.55, [AR.VIB_DEPTH]: 0.5, [AR.BOW_POS]: artic === ART.sulTasto ? 0.82 : 0.5, ...extra });
}

const STRING_KIND: Record<string, keyof typeof DESK> = {
  'lyra-silk-strings': 'violins', 'lyra-concert-violin': 'violins', 'lyra-viola': 'violas', 'lyra-cello': 'celli',
  'lyra-double-bass-arco': 'basses', 'lyra-pizzicato': 'celli', 'lyra-sul-tasto': 'violins', 'lyra-string-quartet': 'violins',
};

/** Which chair performs a written part. */
export function chairFor(c: Cue, p: CuePart): { build: Build; engine: ChannelRigSpec['engine']; name: string } {
  const short = (p.gate ?? 1) < 0.7 || p.src === 'spic' || p.src === 'tick';
  if (p.inst === 'lyra' && STRING_KIND[p.preset]) {
    // solo lines on the solo bowed models, sections on ARCO desks
    if (p.src === 'melody' || p.src === 'line' || p.src === 'counter') {
      if (p.preset === 'lyra-cello') return { build: arco('arco-solo-cello-expressive'), engine: 'arco', name: 'ARCO solo cello' };
      if (p.preset === 'lyra-concert-violin' || p.preset === 'lyra-silk-strings') return { build: arco('arco-solo-violin', { [AR.DYNAMICS]: 0.6 }), engine: 'arco', name: 'ARCO solo violin' };
    }
    if (p.preset === 'lyra-string-quartet') return { build: arco('arco-string-quartet'), engine: 'arco', name: 'ARCO string quartet' };
    const kind = STRING_KIND[p.preset];
    const artic = p.preset === 'lyra-pizzicato' || p.src === 'pizz' ? ART.pizz : p.preset === 'lyra-sul-tasto' ? ART.sulTasto : short ? ART.spiccato : ART.sustain;
    return { build: desk(kind, artic), engine: 'arco', name: `ARCO ${kind}${artic === ART.pizz ? ' pizz' : artic === ART.spiccato ? ' spiccato' : ''}` };
  }
  if (p.inst === 'vela' && p.preset === 'tremolo-strings') return { build: desk('violins', ART.tremolo), engine: 'arco', name: 'ARCO violins tremolo' };
  if (p.inst === 'lyra' && p.preset === 'lyra-harp') return { build: lyra('lyra-orchestral-pedal-harp'), engine: 'lyra', name: 'Salzedo pedal harp' };
  if (p.inst === 'lyra' && p.preset === 'lyra-felt') return { build: lyra('lyra-nordic-cinematic-felt'), engine: 'lyra', name: 'Felt piano' };
  if (p.inst === 'lyra') return { build: lyra(p.preset), engine: 'lyra', name: p.preset };
  if (p.inst === 'soma') return { build: soma(p.preset), engine: 'soma', name: p.preset };
  // the voices and world strings the FAST engine doesn't carry are played by their nearest orchestral chair
  if (p.inst === 'tonos') {
    if (/nyckelharpa|hardanger/.test(p.preset)) return { build: arco('arco-solo-violin', { [AR.DYNAMICS]: 0.5 }), engine: 'arco', name: 'ARCO solo violin (fiddle)' };
    if (/lute|bouzouki|ngoni/.test(p.preset)) return { build: lyra('lyra-torres-1888-cedar'), engine: 'lyra', name: '1888 Torres guitar' };
    return { build: lyra('lyra-orchestral-pedal-harp'), engine: 'lyra', name: 'Salzedo pedal harp' };
  }
  if (p.inst === 'pneuma') return { build: lyra('lyra-alto-flute'), engine: 'lyra', name: 'Alto flute' };
  // choirs, drones and pads: hushed sul tasto strings (Kenne: no choir on the FAST engine — it reads bell-like)
  if (p.inst === 'ison') return { build: desk('basses', ART.sulTasto), engine: 'arco', name: 'ARCO basses sul tasto' };
  return { build: desk(p.key.includes('lo') ? 'violas' : 'violins', ART.sulTasto, { [AR.DYNAMICS]: 0.4 }), engine: 'arco', name: 'ARCO strings sul tasto' };
}

/* ── Level calibration: every chair rendered alone at one reference note, so `gainDb` means the same on all ── */
export type Calibration = Record<string, number>;
/** Chair key for the calibration table (one per engine build). */
export const chairKey = (c: Cue, p: CuePart) => chairFor(c, p).name + (p.inst === 'soma' ? `:${p.preset}` : '');

/* ── The score ────────────────────────────────────────────────────────────────────────────── */

const ROLE: Record<string, EventRole> = { melody: 'melody', line: 'melody', counter: 'counter', bass: 'bass', root: 'bass', drum: 'percussion', timp: 'percussion', pad: 'pad', divisi: 'harmony', harp: 'arp', arp: 'arp', figure: 'arp', spic: 'arp', pizz: 'bass', stab: 'harmony', tick: 'arp' };
function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Chora's ARP device, written out: the held chord broken at `rate` notes per beat over `octaves`. */
function arpNotes(c: Cue, p: CuePart): { t: number; d: number; key: number; vel: number }[] {
  const held = partNotes(c, p), a = p.arp!, out: { t: number; d: number; key: number; vel: number }[] = [];
  const byStart = new Map<number, typeof held>();
  for (const n of held) { const l = byStart.get(n.startBeats) ?? []; l.push(n); byStart.set(n.startBeats, l); }
  const r = rng(hash(`${c.id}:${p.key}:arp`));
  for (const [t0, chord] of byStart) {
    const keys = chord.map((n) => n.key).sort((x, y) => x - y);
    let seq: number[] = [];
    for (let o = 0; o < Math.max(1, a.octaves); o++) seq.push(...keys.map((k) => k + 12 * o));
    if (a.order === 'down') seq.reverse();
    else if (a.order === 'updown' || a.order === 'upDownInclusive') seq = [...seq, ...seq.slice(1, -1).reverse()];
    else if (a.order === 'spiral') seq = seq.flatMap((k, i) => (i % 2 ? [seq[seq.length - 1 - i] ?? k] : [k]));
    const len = chord[0].lengthBeats, step = 1 / a.rate;
    for (let i = 0; i * step < len - 1e-6; i++) {
      const key = a.order === 'random' ? seq[Math.floor(r() * seq.length)] : seq[i % seq.length];
      out.push({ t: t0 + i * step, d: step * 0.9, key, vel: chord[0].vel - (i % Math.max(1, Math.round(a.rate)) ? 10 : 0) });
    }
  }
  return out;
}

export interface FastCue { score: SerializedEndlessScore; rigs: Record<string, ChannelRigSpec>; bodySec: number; totalSec: number; council: string[] }

/**
 * The cue as a FAST score: one movement, every part an event list on its own chair. `tailBars` of silence follow
 * the body so the hall and the last notes ring out (the mastering wraps that ring-out onto the loop's start).
 */
export function buildFastCue(cueId: string, cal: Calibration = {}, tailBars = 2): FastCue {
  const c = QUEST_CUES.find((x) => x.id === cueId);
  if (!c) throw new Error(`Unknown Kith Quest cue ${cueId}`);
  const beat = 60 / c.bpm, bars = c.chords.length, bodySec = bars * c.beats * beat;
  const rigs: Record<string, ChannelRigSpec> = {};
  const events: ScoreEvent[] = [];
  const council: string[] = [];
  const humanize = rng(hash(`kq-fast:${c.id}`));

  // the council reads the written lines against the chords
  const parts = c.parts.filter((p) => p.src === 'melody' || p.src === 'counter' || p.src === 'bass' || p.src === 'line');
  const repaired = councilPass(c, parts, council);

  for (const p of c.parts) {
    const chair = chairFor(c, p);
    const id = `kq:${c.id}:${p.key}`;
    const calDb = cal[chairKey(c, p)] ?? 0;
    rigs[id] = {
      id: id as ChannelRigId, name: chair.name, performer: p.label, engine: chair.engine,
      ceiling: 108, floor: 21,
      // the written gain (the composer's balance); the Chora mix trims corrected Chora's engine levels, which the calibration already does
      // 18 dB under the AetherHall limiter (−2 dBTP) so even the battle tutti only grazes it; the mastering sets loudness
      gain: Math.pow(10, ((p.gainDb ?? -10) + calDb - 8) / 20),
      pan: p.pan ?? 0, reverbSend: Math.min(0.9, (p.hall ?? 0.3) * 1.35), echoSend: (p.echo ?? 0) * 0.8,
      knob: 'ensemble', buildParams: chair.build,
    };
    const notes = p.src === 'arp' && p.arp ? arpNotes(c, p) : partNotes(c, p).map((n) => ({ t: n.startBeats, d: n.lengthBeats, key: n.key, vel: n.vel }));
    const fixed = repaired.get(p.key);
    const perc = p.inst === 'soma';
    notes.sort((a, b) => a.t - b.t).forEach((n, i) => {
      const bar = n.t / c.beats;
      const dynDb = partDynDb(p, bar);
      const vel = Math.max(0.05, Math.min(0.95, (n.vel / 127) * Math.pow(10, dynDb / 40)));
      const jitter = perc ? (humanize() - 0.5) * 0.006 : (humanize() - 0.5) * 0.016;
      events.push({
        at: Math.max(0, n.t * beat + jitter), rig: id as ChannelRigId, note: fixed?.[i] ?? n.key,
        velocity: Math.max(0.05, Math.min(0.95, vel + (perc ? 0 : (humanize() - 0.5) * 0.05))),
        holdSec: Math.max(0.06, n.d * beat * (perc ? 1 : 0.985)), pan: p.pan ?? 0, role: ROLE[p.src] ?? 'harmony',
      });
    });
  }
  events.sort((a, b) => a.at - b.at);
  const totalSec = bodySec + tailBars * c.beats * beat + 2;
  const mov: ScoreMovement = {
    id: c.id, index: 0, at: 0, end: totalSec, archetype: 'sacred_chorale', title: c.title,
    mode: c.scale === 'minor' ? 'aeolian' : c.scale === 'major' ? 'ionian' : (c.scale as ScoreMovement['mode']),
    tonicPc: c.tonicPc, bpm: c.bpm, rigs: Object.keys(rigs) as ChannelRigId[], gateDepth: 0, gateRate: 0.5,
    brightness: /^(calm|title|clear)/.test(c.id) ? 0.42 : 0.55,
    // a concert hall for the lullabies, tighter for action so the ostinatos stay clear
    reverbRt60: /^calm|gameover/.test(c.id) ? 3.2 : /^title|clear/.test(c.id) ? 2.6 : 1.9,
    label: c.title, originalTheme: true,
  };
  return { score: { seed: hash(c.id), daypart: 'dusk', durationSec: totalSec, tonicPc: c.tonicPc, baseMode: mov.mode, movements: [mov], events }, rigs, bodySec, totalSec, council };
}

/** Critique (+ repair on new cues) of the written lines; returns re-pitched notes per part key, in time order. */
function councilPass(c: Cue, parts: CuePart[], log: string[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  if (!parts.length) return out;
  const pcsByBar: number[][] = Array.from({ length: c.chords.length }, () => []);
  for (const n of partNotes(c, { key: '_pad', inst: 'lyra', preset: 'x', label: 'x', src: 'pad' })) {
    const bar = Math.floor(n.startBeats / c.beats + 1e-6);
    if (pcsByBar[bar] && !pcsByBar[bar].includes(n.key % 12)) pcsByBar[bar].push(n.key % 12);
  }
  const role = (p: CuePart): PartRole => (p.src === 'bass' ? 'bass' : p.src === 'counter' ? 'counter-melody' : 'melody');
  const totalBars = c.chords.length;
  const ctx = {
    song: { title: c.title, key: `${c.tonicPc} ${c.scale}`, scaleTones: '', keyPc: c.tonicPc, scaleId: c.scale, tempo: String(c.bpm), meter: `${c.beats}/4`, sections: [], totalBars },
    region: { startBar: 1, endBar: totalBars, beats: totalBars * c.beats, seconds: totalBars * c.beats * 60 / c.bpm },
    bars: pcsByBar.map((pcs, k) => ({ bar: k + 1, at: k * c.beats, beats: c.beats, sig: `${c.beats}/4`, inRegion: true, chordPcs: pcs.length ? pcs : [c.tonicPc] })),
    tracks: [], lyrics: [],
    request: { description: '', startBeats: 0, endBeats: totalBars * c.beats, targets: [], targetLabels: [] },
  } as unknown as ComposeContext;
  const comp: Composition = {
    brief: '', lyricReading: '', critique: '',
    parts: parts.map((p): ComposedPart => ({
      target: p.key, name: p.label, role: role(p), instrument: 'vela', intent: '',
      notes: partNotes(c, p).sort((a, b) => a.startBeats - b.startBeats).map((n) => ({ start: n.startBeats, length: n.lengthBeats, pitch: n.key, velocity: n.vel })),
    })),
  };
  try {
    const issues = critiqueComposition(comp, ctx).filter((i) => !/only spans/.test(i.message));
    for (const i of issues.slice(0, 4)) log.push(`heard ${i.target}: ${i.message}`);
    if (COUNCIL_REPAIRS(c.id)) {
      const { composition, fixes } = repairComposition(comp, ctx);
      for (const f of fixes.slice(0, 4)) log.push(`fixed ${f.target}: ${f.message}`);
      for (const p of composition.parts) {
        const orig = comp.parts.find((x) => x.target === p.target)!;
        if (p.notes.length === orig.notes.length) out.set(p.target, [...p.notes].sort((a, b) => a.start - b.start).map((n) => Math.round(n.pitch)));
      }
    }
    if (!issues.length) log.push('clean take: in key, in range, no rubs');
  } catch (e) { log.push(`council skipped (${e instanceof Error ? e.message : e})`); }
  return out;
}
