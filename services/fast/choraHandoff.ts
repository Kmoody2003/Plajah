// FAST music channel → Chora Studio hand-off: a song from a channel opens as a project laid out the
// way Chora Studio is used — MEKA → Glass → Timeline → Mixer — not as a pile of tracks.
//
//   MEKA      Group A = the drum kit (drummer layout: kick 0, snare 4, hats 8/9 …), Group B = the
//             percussion, Group C = the bass when it is a pad instrument (808, wobble, reese).
//             Each section of the song is cut into four-bar patterns per Group (a fill bar gets its
//             own pattern); identical bars are one pattern, so a chorus that comes back reuses it.
//   Scenes    one per distinct (A, B, C) combination, named after the section it first plays in.
//   Sections  the song's structure (intro, verse, hook, bridge, drop, outro …) as scene sections of
//             the right length; syncSongFromSections turns them into the Timeline's Group tracks.
//   Timeline  every other part is an instrument track with its real instrument and factory preset
//             (presetHub), notes in one clip per section, inside a folder per family.
//   Mixer     pads ride bus A/B/C by Group; the folders are the track groups; FX 1 = Reverb and
//             FX 2 = Delay returns with each part's sends.
//
// Pure: no audio, no DOM. Ids are deterministic (same song → same project).

import {
  PAD_BANK, emptyPad, newGrooveDoc,
  type ArrangeTrack, type GrooveDoc, type MeloNote, type NoteEvent, type PadConfig, type Pattern, type Scene,
  type SongKey, type SongSection, type Step, type TimelineClip, type TrackAutomationLane, type InstrumentType,
  type ChannelOrigin,
} from '../melos/beats/grooveDoc';

export type { ChannelOrigin };
import type { DrumSynthPatch } from '../melos/beats/drumSynth';
import { SCENE_COLORS, syncSongFromSections } from '../melos/beats/songSections';
import { makeInstrumentTrack, instrumentLabel } from '../melos/beats/instrumentFactory';
import { applyPresetToDoc, listPresets } from '../melos/beats/presetHub';
import { newModularPatch, serializeModularPatch } from '../melos/instruments/modular/host';
import { newInstance } from '../melos/beats/fx/devices';
import { engineAvailable, type ChannelBassEngine } from './channelBass';

// ── the song, channel-neutral ───────────────────────────────────────────────

/** Drum roles in MEKA's drummer layout (services/melos/beats/drummers/roles.ts ROLE_SLOT), so the
 *  Drummers browser recognises the kit, plus percussion roles that go to Group B. */
export type HandoffDrumRole =
  | 'kick' | 'kick2' | 'sub' | 'tomLow' | 'snare' | 'clap' | 'snare2' | 'rim'
  | 'chat' | 'ohat' | 'phat' | 'ride' | 'tomHi' | 'tomMid' | 'crash' | 'perc';

/** Group A slot per role — the drummer layout. Kept in step with drummers/roles.ts ROLE_SLOT. */
export const DRUM_SLOT: Record<HandoffDrumRole, number> = {
  kick: 0, kick2: 1, sub: 2, tomLow: 3,
  snare: 4, clap: 5, snare2: 6, rim: 7,
  chat: 8, ohat: 9, phat: 10, ride: 11,
  tomHi: 12, tomMid: 13, crash: 14, perc: 15,
};

export interface ChannelDrumVoice {
  /** 'drums' → Group A on its role's slot; 'perc' → Group B, in order. */
  bus: 'drums' | 'perc';
  role?: HandoffDrumRole;
  /** Group A slot when the voice has no drummer role of its own (a snare roll); default the role's. */
  slot?: number;
  name: string;
  color?: string;
  patch?: DrumSynthPatch;
  gainDb?: number;
  pan?: number;
  choke?: number;
}

export interface ChannelHit {
  beat: number;
  voice: string;
  /** 0..1 */
  vel: number;
  semis?: number;
  pan?: number;
}

export interface ChannelNote {
  beat: number;
  len: number;
  midi: number;
  /** 0..1 */
  vel: number;
}

export interface ChannelInstrument {
  type: InstrumentType | ChannelBassEngine | string;
  /** Factory preset id in that instrument's bank (presetHub ids without the f_ prefix; ONDA: name). */
  preset?: string;
  /** When `type` is not in this build (GRAVIS/KLASMA), play this instead. */
  fallback?: { type: InstrumentType; preset?: string };
  /** Raw [paramId, value] the channel set on top of the preset (e.g. KLASMA's stereo stage on air). */
  params?: Array<[number, number]>;
}

export type PartFolder = 'Bass' | 'Keys & Pads' | 'Leads & Solos' | 'Horns' | 'Guitars';

export interface ChannelPart {
  id: string;
  label: string;
  credit?: string;
  color: string;
  instrument: ChannelInstrument;
  notes: ChannelNote[];
  gainDb: number;
  pan: number;
  /** 0..1 send levels to the Reverb (FX 1) and Delay (FX 2) returns. */
  reverb?: number;
  delay?: number;
  /** Absolute song beats. */
  automation?: TrackAutomationLane[];
  /** The bass as a MEKA pad instrument in Group C (club bass); otherwise a Timeline track. */
  padBased?: boolean;
  folder: PartFolder;
  /** The Chora Session Band player who played it on air (band/roster.ts id): the track becomes
   *  that player's seat in the project, so the band strip and the councils know who it is. */
  player?: string;
}

export interface ChannelSection {
  /** As the channel names it: "intro", "verse 1", "drop 2", "head out" … */
  label: string;
  startBar: number;
  bars: number;
  /** 0..1, how hard the section hits (drives the Timeline marker's dynamic). */
  energy?: number;
}

export interface ChannelSong {
  /** "8.3", "8.9" … */
  channel: string;
  channelName: string;
  title: string;
  bpm: number;
  swing: number;
  key?: SongKey;
  bars: number;
  sections: ChannelSection[];
  drumVoices: Record<string, ChannelDrumVoice>;
  hits: ChannelHit[];
  parts: ChannelPart[];
  masterPreset?: string;
  targetLufs?: number;
  /** The Session Band style the guests played in (band genre id). */
  bandGenre?: string;
  /** Where it aired and who made it; kept on the project as `channelOrigin`. */
  origin?: ChannelOrigin;
}

// ── layout constants ─────────────────────────────────────────────────────────

export const GROUP_DRUMS = 0;
export const GROUP_PERC = 1;
export const GROUP_BASS = 2;
const GROUP_META = [
  { name: 'Drums', color: '#FF8C00' },
  { name: 'Percussion', color: '#D0BCFF' },
  { name: 'Bass', color: '#D40055' },
];
const FOLDER_COLORS: Record<PartFolder, string> = {
  Bass: '#D40055', 'Keys & Pads': '#00DAF3', 'Leads & Solos': '#FF8C00', Horns: '#F29F4B', Guitars: '#06D6A0',
};
const FOLDER_ORDER: PartFolder[] = ['Bass', 'Guitars', 'Keys & Pads', 'Horns', 'Leads & Solos'];
const BLOCK_BARS = 4;
const STEPS_PER_BAR = 16;

const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

const roman = (n: number): string => {
  const t: Array<[number, string]> = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, r] of t) while (n >= v) { out += r; n -= v; }
  return out;
};
type Dyn = 'ppp' | 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'fff' | 'sfz';
const DYNAMICS: Dyn[] = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const dynamicFor = (e?: number): Dyn => (e === undefined ? 'mf' : DYNAMICS[Math.max(0, Math.min(5, Math.round(e * 5)))]);

/** "drop 1" → "Drop 1", "pre-chorus" → "Pre-Chorus". */
export const sectionTitle = (label: string) => cap(label.trim());

// ── building ────────────────────────────────────────────────────────────────

interface Ids { next: (p: string) => string }
const idMaker = (): Ids => { let n = 0; return { next: (p) => `${p}${(n++).toString(36)}` }; };

function tunedPad(idx: number, ids: Ids, v: ChannelDrumVoice | null, group: 0 | 1 | 2): PadConfig {
  const pad = emptyPad(idx);
  pad.id = ids.next('pad');
  pad.group = group;
  if (!v) return pad;
  pad.empty = false;
  pad.name = v.name;
  pad.color = v.color ?? GROUP_META[group].color;
  pad.source = 'synth';
  if (v.patch) pad.drumSynth = v.patch;
  pad.gainDb = v.gainDb ?? 0;
  pad.pan = v.pan ?? 0;
  pad.choke = v.choke ?? 0;
  return pad;
}

/** Choose the instrument actually written: the asked-for one if this build has it, else its fallback. */
export function resolveInstrument(ins: ChannelInstrument, installed?: readonly { type: string; ready?: boolean }[]): { type: InstrumentType; preset?: string } {
  const t = ins.type;
  const known = t === 'gravis' || t === 'klasma' || t === 'upright'
    ? t !== 'upright' && engineAvailable(t as ChannelBassEngine, installed)
    : true;
  if (known) return { type: t as InstrumentType, preset: ins.preset };
  return ins.fallback ?? { type: 'onda' };
}

/** Put a factory preset on a track the way the instrument panels do (real patch, preset name). */
function applyFactoryPreset(doc: GrooveDoc, track: ArrangeTrack, preset: string | undefined): boolean {
  if (!preset || !track.instrument) return false;
  const type = track.instrument.type;
  const entries = listPresets(type);
  const hit = entries.find((e) => e.id === `f_${preset}`) ?? entries.find((e) => e.name === preset);
  return !!hit && applyPresetToDoc(doc, track.id, hit.id);
}

/** Param blocks of the channel engines; their patches key params by absolute id (KL.*, GV.*, FG.*). */
const ENGINE_BASE: Record<string, number> = { fulgur: 3100, gravis: 3200, klasma: 3300 };

/** Write the channel's on-air param overrides into the track's patch, so the project sounds like the air. */
function applyEngineParams(track: ArrangeTrack, params: Array<[number, number]> | undefined): void {
  const base = track.instrument ? ENGINE_BASE[track.instrument.type] : undefined;
  const patch = track.instrument?.patch as { params?: Record<string, number> } | undefined;
  if (!params?.length || base === undefined || !patch) return;
  const next = { ...(patch.params ?? {}) };
  for (const [id, v] of params) if (id >= base && id < base + 100) next[String(id)] = v;
  track.instrument!.patch = { ...patch, params: next } as typeof track.instrument.patch;
}

function instrumentTrack(doc: GrooveDoc, part: ChannelPart, ids: Ids, installed?: readonly { type: string; ready?: boolean }[]): ArrangeTrack {
  const ins = resolveInstrument(part.instrument, installed);
  const count = doc.arrangement.filter((t) => t.kind === 'instrument').length;
  const track = makeInstrumentTrack(ins.type, count);
  track.id = ids.next('trk');
  track.armed = false;
  doc.arrangement.push(track);
  if (ins.type === 'modular' && ins.preset && track.instrument) {
    // Chora Modular: the ensemble that aired, as the track's patch (instruments/modular/host.ts).
    track.instrument.patch = serializeModularPatch(newModularPatch(ins.preset)) as typeof track.instrument.patch;
    track.instrument.presetName = (track.instrument.patch as { name?: string }).name ?? ins.preset;
  } else {
    applyFactoryPreset(doc, track, ins.preset);
  }
  if (ins.type === part.instrument.type) applyEngineParams(track, part.instrument.params);
  track.name = `${part.label} — ${part.credit ?? track.instrument?.presetName ?? instrumentLabel(ins.type)}`;
  track.color = part.color;
  track.gainDb = part.gainDb;
  track.pan = part.pan;
  if ((part.reverb ?? 0) > 0 || (part.delay ?? 0) > 0) track.sends = [round2(part.reverb ?? 0), round2(part.delay ?? 0)];
  if (part.automation?.length) track.automationLanes = part.automation;
  return track;
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
const vel127 = (v: number) => Math.max(1, Math.min(127, Math.round(v * 127)));

/** Notes in one clip per section (clip-relative beats), so the Timeline shows the song's form. */
function sectionClips(notes: ChannelNote[], sections: ChannelSection[], bars: number, name: string, ids: Ids): TimelineClip[] {
  const clips: TimelineClip[] = [];
  const spans = sections.length ? sections : [{ label: name, startBar: 0, bars }];
  for (const s of spans) {
    const start = s.startBar * 4;
    const end = (s.startBar + s.bars) * 4;
    const inside = notes.filter((n) => n.beat >= start - 1e-6 && n.beat < end - 1e-6);
    if (!inside.length) continue;
    clips.push({
      id: ids.next('clp'),
      name: sectionTitle(s.label),
      startBeats: start,
      lengthBeats: end - start,
      notes: inside.map((n): NoteEvent => ({
        id: ids.next('n'),
        startBeats: round3(n.beat - start),
        lengthBeats: Math.max(0.0625, round3(n.len)),
        key: Math.max(0, Math.min(127, Math.round(n.midi))),
        vel: vel127(n.vel),
      })),
    });
  }
  return clips;
}

/** Base note for a pad bass: the median pitch, so the ±24 semitone pitch roll covers the line. */
export function padBassBase(notes: ChannelNote[]): number | null {
  if (!notes.length) return null;
  const sorted = notes.map((n) => Math.round(n.midi)).sort((a, b) => a - b);
  const base = sorted[Math.floor(sorted.length / 2)];
  return sorted[0] - base >= -24 && sorted[sorted.length - 1] - base <= 24 ? base : null;
}

/** One block's content per Group, as a pattern body and a dedupe key. */
interface BlockBody { steps: Pattern['steps']; melo?: Pattern['melo']; key: string }

function drumBody(hits: ChannelHit[], startBeat: number, padOf: (voice: string) => number | undefined, len: number): BlockBody | null {
  if (!hits.length) return null;
  const steps: Pattern['steps'] = {};
  for (const h of hits) {
    const pad = padOf(h.voice);
    if (pad === undefined) continue;
    const raw = (h.beat - startBeat) * 4;
    const idx = Math.max(0, Math.min(len - 1, Math.round(raw)));
    const micro = Math.max(-0.48, Math.min(0.48, raw - idx));
    const v = vel127(h.vel);
    const row = (steps[pad] ??= {});
    const prev = row[idx];
    if (prev && prev.v >= v) continue;
    const step: Step = { v };
    if (Math.abs(micro) > 0.02) step.micro = round2(micro);
    if (h.semis) step.pitch = Math.max(-24, Math.min(24, Math.round(h.semis)));
    if (h.pan !== undefined && Math.abs(h.pan) > 0.01) step.pan = round2(h.pan);
    row[idx] = step;
  }
  if (!Object.keys(steps).length) return null;
  return { steps, key: JSON.stringify(steps) };
}

function bassBody(notes: ChannelNote[], startBeat: number, pad: number, base: number, len: number): BlockBody | null {
  if (!notes.length) return null;
  const row: Record<number, MeloNote[]> = {};
  for (const n of notes) {
    const raw = (n.beat - startBeat) * 4;
    const idx = Math.max(0, Math.min(len - 1, Math.round(raw)));
    const micro = Math.max(-0.48, Math.min(0.48, raw - idx));
    const note: MeloNote = { semi: Math.round(n.midi) - base, v: vel127(n.vel), len: Math.max(1, Math.round(n.len * 4)) };
    if (Math.abs(micro) > 0.02) note.micro = round2(micro);
    (row[idx] ??= []).push(note);
  }
  const melo = { [pad]: row };
  return { steps: {}, melo, key: JSON.stringify(melo) };
}

export interface HandoffOptions {
  /** Instruments this build has (default: instrumentFactory INSTRUMENTS). Tests pass their own. */
  installed?: readonly { type: string; ready?: boolean }[];
}

/** Build the structured Chora Studio project for a channel song. */
export function buildChoraHandoff(song: ChannelSong, ownerId: string, opts: HandoffOptions = {}): GrooveDoc {
  const ids = idMaker();
  const doc = newGrooveDoc(ownerId, `${song.title} · ${song.channelName}`);
  doc.bpm = Math.round(song.bpm * 100) / 100;
  doc.swing = song.swing;
  if (song.key) doc.key = song.key;
  doc.arrangement = [];
  doc.patterns = [];
  doc.createdAt = 0;
  doc.updatedAt = 0;

  // ── MEKA kit: Group A drums, Group B percussion, Group C bass ─────────────
  const voices = Object.entries(song.drumVoices).filter(([v]) => song.hits.some((h) => h.voice === v));
  const padOfVoice = new Map<string, number>();
  const groupA: (ChannelDrumVoice | null)[] = Array(PAD_BANK).fill(null);
  const percVoices: Array<[string, ChannelDrumVoice]> = [];
  for (const [id, v] of voices) {
    const slot = v.slot ?? (v.role !== undefined ? DRUM_SLOT[v.role] : -1);
    if (v.bus === 'drums' && slot >= 0 && slot < PAD_BANK && !groupA[slot]) {
      groupA[slot] = v;
      padOfVoice.set(id, slot);
    } else {
      percVoices.push([id, v]);
    }
  }
  // Two voices on one role (a second snare): the second sits on the perc Group, never dropped.
  const percPads = percVoices.slice(0, PAD_BANK);
  percPads.forEach(([id], i) => padOfVoice.set(id, PAD_BANK * GROUP_PERC + i));

  const bassPart = song.parts.find((p) => p.padBased && p.notes.length);
  const bassBase = bassPart ? padBassBase(bassPart.notes) : null;
  const padBass = bassPart && bassBase !== null ? bassPart : null;
  const banks = padBass ? 3 : percPads.length ? 2 : 1;

  const kit: PadConfig[] = [];
  for (let i = 0; i < PAD_BANK; i++) kit.push(tunedPad(i, ids, groupA[i], 0));
  if (banks >= 2) for (let i = 0; i < PAD_BANK; i++) kit.push(tunedPad(PAD_BANK + i, ids, percPads[i]?.[1] ?? null, 1));
  doc.kit = kit;
  doc.groupMeta = GROUP_META.slice(0, banks).map((g) => ({ ...g }));

  let bassPad = -1;
  if (padBass) {
    for (let i = 0; i < PAD_BANK; i++) kit.push(tunedPad(PAD_BANK * GROUP_BASS + i, ids, null, 2));
    bassPad = PAD_BANK * GROUP_BASS;
    const track = instrumentTrack(doc, padBass, ids, opts.installed);
    track.padOwned = true;
    track.padIndex = bassPad;
    track.clips = [];
    const pad = kit[bassPad];
    pad.empty = false;
    pad.source = 'instrument';
    pad.instrumentTrackId = track.id;
    pad.instrumentNote = bassBase!;
    pad.name = padBass.credit ?? track.instrument?.presetName ?? 'Bass';
    pad.color = padBass.color;
    pad.env = { attackMs: 0, holdMs: 0, decayMs: 400, sustain: 1, releaseMs: 120 };
    pad.gainDb = padBass.gainDb;
    if ((padBass.reverb ?? 0) > 0 || (padBass.delay ?? 0) > 0) pad.sends = [round2(padBass.reverb ?? 0), round2(padBass.delay ?? 0)];
  }

  // ── patterns, scenes and sections ────────────────────────────────────────
  const sections = song.sections.length ? song.sections : [{ label: 'song', startBar: 0, bars: song.bars }];
  const groupHits = (g: number) => song.hits.filter((h) => {
    const pad = padOfVoice.get(h.voice);
    return pad !== undefined && Math.floor(pad / PAD_BANK) === g;
  });
  const hitsA = groupHits(GROUP_DRUMS);
  const hitsB = groupHits(GROUP_PERC);
  const patternByKey = new Map<string, Pattern>();
  const sceneByKey = new Map<string, Scene>();
  const scenes: Scene[] = [];
  const songSections: SongSection[] = [];

  const patternFor = (g: number, body: BlockBody | null, len: Pattern['length'], name: string): string | null => {
    if (!body) return null;
    const key = `${g}|${len}|${body.key}`;
    let p = patternByKey.get(key);
    if (!p) {
      p = { id: ids.next('pat'), name, groupIdx: g, length: len, steps: body.steps, ...(body.melo ? { melo: body.melo } : {}) };
      patternByKey.set(key, p);
      doc.patterns.push(p);
    }
    return p.id;
  };

  let lastOwner: ChannelSection | null = null;
  for (const sec of sections) {
    const title = sectionTitle(sec.label);
    for (let bar = sec.startBar; bar < sec.startBar + sec.bars; bar += BLOCK_BARS) {
      const blockBars = Math.min(BLOCK_BARS, sec.startBar + sec.bars - bar);
      const len = (blockBars * STEPS_PER_BAR) as Pattern['length'];
      const b0 = bar * 4;
      const b1 = (bar + blockBars) * 4;
      const inBlock = <T extends { beat: number }>(xs: T[]) => xs.filter((x) => x.beat >= b0 - 1e-6 && x.beat < b1 - 1e-6);
      const blocks = Math.ceil(sec.bars / BLOCK_BARS);
      const k = Math.round((bar - sec.startBar) / BLOCK_BARS);
      const name = blocks > 1 ? `${title} (${k + 1}/${blocks})` : title;
      const slots: Record<number, string | null> = {
        [GROUP_DRUMS]: patternFor(GROUP_DRUMS, drumBody(inBlock(hitsA), b0, (v) => padOfVoice.get(v), len), len, name),
      };
      if (banks >= 2) slots[GROUP_PERC] = patternFor(GROUP_PERC, drumBody(inBlock(hitsB), b0, (v) => padOfVoice.get(v), len), len, name);
      if (padBass) slots[GROUP_BASS] = patternFor(GROUP_BASS, bassBody(inBlock(padBass.notes), b0, bassPad, bassBase!, len), len, name);
      const sceneKey = `${len}|${JSON.stringify(slots)}`;
      let scene = sceneByKey.get(sceneKey);
      if (!scene) {
        scene = { id: ids.next('scn'), name, color: SCENE_COLORS[scenes.length % SCENE_COLORS.length], slots };
        sceneByKey.set(sceneKey, scene);
        scenes.push(scene);
      }
      // Consecutive bars of one section on one scene are one section of the song.
      const last = songSections[songSections.length - 1];
      if (last && lastOwner === sec && last.sceneId === scene.id) {
        last.bars += blockBars;
      } else {
        songSections.push({ id: ids.next('sec'), sceneId: scene.id, bars: blockBars, name });
        lastOwner = sec;
      }
    }
  }
  doc.scenes = scenes;
  doc.sections = songSections;
  syncSongFromSections(doc);
  // The song's form at full length on the Timeline's section lane (MEKA sections are ≤ 4 bars).
  doc.sectionMarkers = sections.map((sec, i) => ({
    id: ids.next('mk'),
    romanNumeral: roman(i + 1),
    title: sectionTitle(sec.label),
    dramaticCue: `${sec.bars} bars`,
    startBeats: sec.startBar * 4,
    lengthBeats: sec.bars * 4,
    dynamicMarking: dynamicFor(sec.energy),
    tempoBpm: doc.bpm,
    color: SCENE_COLORS[i % SCENE_COLORS.length],
  }));
  for (const t of doc.arrangement) {
    if (t.songGroup === undefined) continue;
    t.name = `${GROUP_META[t.songGroup]?.name ?? t.name} (MEKA Group ${'ABC'[t.songGroup] ?? ''})`;
    t.color = GROUP_META[t.songGroup]?.color ?? t.color;
  }

  // ── instrument tracks in folders ─────────────────────────────────────────
  const folders = new Map<PartFolder, ArrangeTrack>();
  for (const folder of FOLDER_ORDER) {
    const parts = song.parts.filter((p) => p.folder === folder && p !== padBass && p.notes.length);
    if (!parts.length) continue;
    const f: ArrangeTrack = { id: ids.next('fld'), kind: 'pattern', isFolder: true, collapsed: false, name: folder, color: FOLDER_COLORS[folder], mute: false, solo: false, gainDb: 0, pan: 0, clips: [] };
    folders.set(folder, f);
    doc.arrangement.push(f);
    for (const part of parts) {
      const track = instrumentTrack(doc, part, ids, opts.installed);
      track.folderId = f.id;
      track.clips = sectionClips(part.notes, sections, song.bars, part.label, ids);
      if (part.player) {
        doc.band ??= { genre: song.bandGenre ?? '', seats: {} };
        doc.band.seats[part.player] = track.id;
      }
    }
  }

  // ── mixer: Group buses, FX returns, master ───────────────────────────────
  doc.mixer.groups.forEach((g, i) => { g.gainDb = 0; g.mute = false; g.solo = false; if (i < banks) g.sends = [i === GROUP_BASS ? 0 : 0.1, 0]; });
  const reverb = newInstance('reverb');
  const delay = newInstance('delay');
  if (reverb) reverb.id = ids.next('fx');
  if (delay) delay.id = ids.next('fx');
  doc.mixer.sendBuses = [
    { name: 'Reverb', gainDb: 0, ...(reverb ? { inserts: [reverb] } : {}) },
    { name: 'Delay', gainDb: -3, ...(delay ? { inserts: [delay] } : {}) },
  ];
  if (song.masterPreset) doc.mixer.master.preset = song.masterPreset;
  if (song.targetLufs !== undefined) doc.mixer.master.targetLufs = song.targetLufs;
  doc.loop = { on: false, startBeats: 0, endBeats: song.bars * 4 };
  if (song.origin) doc.channelOrigin = song.origin;
  return doc;
}

/** What a hand-off holds, for tests and the claim card ("8 sections · 5 scenes · 3 Groups · 6 tracks"). */
export function handoffSummary(doc: GrooveDoc): { sections: number; scenes: number; groups: number; tracks: number; folders: number; patterns: number } {
  return {
    sections: doc.sections?.length ?? 0,
    scenes: doc.scenes?.length ?? 0,
    groups: doc.groupMeta?.length ?? 0,
    tracks: doc.arrangement.filter((t) => t.kind === 'instrument' && !t.padOwned).length,
    folders: doc.arrangement.filter((t) => t.isFolder).length,
    patterns: doc.patterns.length,
  };
}
