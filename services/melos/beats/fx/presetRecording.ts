// Presets and recording templates that carry mic chains.
//
// A strip's recording slot is OFF until a chain, a recording template or an instrument preset
// turns it on (fx/recordingChains.ts). This file is the preset and template half:
//
//   • Instrument presets. Loading a factory preset on an acoustic instrument fits the chain that
//     suits it: a jazz piano gets the jazz engineer's chain, a hall string section the concert
//     engineer's, a plain preset the textbook "near" placement. A chain you picked yourself
//     stays: a preset only replaces a chain that a preset or template put there.
//   • User presets save the strip's chain with the sound, and bring it back when loaded.
//   • Recording templates set up the whole project at once: one engineer's way for every
//     acoustic track, the textbook placements, or the best engineer for each instrument.
//
// Instruments that place their own mics (fx/inModelMic.ts) get the chain's mic placed in the model.
// Every device carries `data.chain` like any chain, plus `data.by` saying who put it there.

import type { FxInstance } from './devices';
import type { ArrangeTrack, InstrumentType } from '../grooveDoc';
import { applyChain, sourceFamily, sourceForInstrument, markInModel } from './recordingChains';
import { inModelMicSource } from './inModelMic';
import type { SourceFamily } from '../../council/engineerCouncil';

export type ChainOwner = 'preset' | 'template' | 'user';

/** Engines whose sound is "recorded": acoustic models, the guitar amp (a mic on the cab) and the voice. */
const RECORDED_ENGINES = new Set<InstrumentType>(['lyra', 'clavis', 'soma', 'tonos', 'arco', 'cornu', 'aulos', 'vox', 'fulgur']);

/** CLAVIS params: engine 0 is the piano; pipe and tonewheel organs are recorded another way. */
const CLAVIS_ENGINE = 2601;

/** The MIC_SOURCES index a track is recorded as, or null when it isn't a recorded instrument. */
export function recordingSource(track: Pick<ArrangeTrack, 'instrument'>): number | null {
  const inst = track.instrument;
  if (!inst || !RECORDED_ENGINES.has(inst.type)) return null;
  if (inst.type === 'clavis') {
    const params = (inst.patch?.params ?? {}) as Record<string, unknown>;
    if (Math.round(Number(params[String(CLAVIS_ENGINE)] ?? 0)) !== 0) return null;
  }
  const geo = inModelMicSource(inst);
  if (geo !== null) return geo;
  // LYRA's tine keys and electric guitar have no mic geometry and aren't miked by default.
  if (inst.type === 'lyra') return null;
  return sourceForInstrument(inst.type, inst.presetName);
}

// ── Which chain suits a preset ───────────────────────────────────────────────
// Read from the preset's own words (name, category, description). Order matters: the first match
// wins, so "jazz club" is jazz, not club music.
const STYLE_SEATS: [RegExp, string][] = [
  [/jazz|swing|bebop|be-bop|bossa|big band|ballad trio|lounge|speakeasy/i, 'calvin-boyd'],
  [/gospel|\bsoul\b|r&b|\brnb\b|neo.?soul|velvet|quiet storm/i, 'simone-achebe'],
  [/country|bluegrass|americana|honky|porch|nashville|western/i, 'wade-tillman'],
  [/world|folk|celtic|african|andean|oud|kora|sitar|griot|flamenco|tabla|djembe|taiko|klezmer/i, 'amara-ndiaye'],
  [/hip.?hop|boom.?bap|lo.?fi|\btrap\b|\bdrill\b|dusty|\bcrate/i, 'nia-rourke'],
  [/\bedm\b|\bhouse\b|techno|\btrance\b|\brave\b|festival|\bclub\b/i, 'koa-vasquez'],
  [/\brock\b|arena|stadium|grunge|\bpunk\b|\bmetal\b|big room/i, 'dex-calloway'],
  [/orchestra|symphon|philharm|concert|hall|chamber|cathedral|baroque|romantic|cinema|film|score|quartet|quintet|section|ensemble|choir/i, 'ilse-marchetti'],
  [/vintage|valve|tube|1950s|1960s|1970s|'50s|'60s|'70s|motown|retro|classic soul/i, 'mae-halloran'],
  [/modern|pop|studio|clean|bright|hi-?fi|tight/i, 'jonah-pike'],
];

/**
 * The chain a preset brings: an engineer's chain when its words name a style, else the textbook
 * near placement. Give the words most specific first (name, then category, then description):
 * the name decides when it names a style; a description's list of genres only breaks the tie.
 */
export function chainForPreset(words: string | readonly (string | undefined)[]): string {
  const layers = typeof words === 'string' ? [words] : words;
  for (const text of layers) {
    if (!text) continue;
    for (const [re, seat] of STYLE_SEATS) if (re.test(text)) return `seat:${seat}`;
  }
  return 'place:1';
}

/** Who owns the chain now on a strip: the first chain device's `data.by` (old chains are the user's). */
export function chainOwner(inserts: readonly FxInstance[]): ChainOwner | null {
  const dev = inserts.find((f) => f.data && typeof f.data.chain === 'string');
  if (!dev) return null;
  const by = dev.data?.by;
  return by === 'preset' || by === 'template' ? by : 'user';
}

const own = (chain: FxInstance[], by: ChainOwner): FxInstance[] => chain.map((f) => (f.data && typeof f.data.chain === 'string' ? { ...f, data: { ...f.data, by } } : f));

/** The chain devices fitted to a track: placed in the model when the instrument has a geometry. */
function fit(track: Pick<ArrangeTrack, 'instrument'>, inserts: FxInstance[]): FxInstance[] {
  return inModelMicSource(track.instrument) !== null ? markInModel(inserts) : inserts;
}

/**
 * After a factory preset loads on a track: put its recording chain on the strip, unless the user
 * chose a chain there themselves. A preset on a non-recorded engine takes away a preset's chain.
 * Returns true when the strip changed.
 */
export function applyPresetRecording(track: ArrangeTrack, presetWords: string | readonly (string | undefined)[]): boolean {
  const inserts = track.inserts ?? [];
  const owner = chainOwner(inserts);
  if (owner === 'user') return false;
  const source = recordingSource(track);
  if (source === null) {
    if (owner !== 'preset') return false;
    track.inserts = inserts.filter((f) => !(f.data && typeof f.data.chain === 'string'));
    return true;
  }
  const next = applyChain(inserts, chainForPreset(presetWords), source);
  track.inserts = fit(track, own(next, 'preset'));
  return true;
}

// ── User presets keep their chain ────────────────────────────────────────────
/** The strip's chain devices, to save with a user preset (null when there's no chain). */
export function chainToSave(track: Pick<ArrangeTrack, 'inserts'>): FxInstance[] | undefined {
  const chain = (track.inserts ?? []).filter((f) => f.data && typeof f.data.chain === 'string');
  return chain.length ? (JSON.parse(JSON.stringify(chain)) as FxInstance[]) : undefined;
}

/** Load a user preset's saved chain: it replaces the strip's chain, the user's other devices stay. */
export function restoreSavedChain(track: ArrangeTrack, saved: readonly FxInstance[] | undefined): boolean {
  if (!saved?.length) return false;
  const keep = (track.inserts ?? []).filter((f) => !(f.data && typeof f.data.chain === 'string'));
  const fresh = (JSON.parse(JSON.stringify(saved)) as FxInstance[]).map((f) => ({ ...f, id: `fx${Math.random().toString(36).slice(2, 9)}` }));
  track.inserts = [...own(fresh, 'user'), ...keep];
  return true;
}

// ── Recording templates: the whole project at once ───────────────────────────
export interface RecordingTemplate {
  id: string;
  name: string;
  /** One line on the sound it gives. */
  note: string;
  /** The chain for a track of this source, or null to leave the track unmiked. */
  pick: (source: number, family: SourceFamily) => string | null;
}

/** Which engineer a "best seat per instrument" session gives each family. */
const FAMILY_SEAT: Record<SourceFamily, string> = {
  vocal: 'simone-achebe', guitar: 'wade-tillman', keys: 'calvin-boyd', strings: 'ilse-marchetti', bass: 'calvin-boyd',
  drums: 'dex-calloway', perc: 'amara-ndiaye', brass: 'calvin-boyd', woodwind: 'ilse-marchetti', ensemble: 'ilse-marchetti',
  amp: 'dex-calloway', world: 'amara-ndiaye',
};

const seat = (id: string) => () => `seat:${id}`;

export const RECORDING_TEMPLATES: RecordingTemplate[] = [
  { id: 'textbook', name: 'Textbook placements', note: 'Every instrument miked the standard way, near and natural.', pick: () => 'place:1' },
  { id: 'best-seat', name: 'Best engineer per instrument', note: 'Each instrument goes to the council seat who knows it best: drums to the big room, strings to the hall, horns and keys to the small jazz room.', pick: (_s, fam) => `seat:${FAMILY_SEAT[fam]}` },
  { id: 'close-clean', name: 'Close and clean studio', note: 'Close mics, clean preamps, a controlled modern sound.', pick: seat('jonah-pike') },
  { id: 'valve-room', name: 'Vintage valve session', note: 'Tube mics and preamps, gentle opto, to tape.', pick: seat('mae-halloran') },
  { id: 'concert-hall', name: 'Concert hall', note: 'Spaced pairs out in the hall, spots only where needed, no squash.', pick: seat('ilse-marchetti') },
  { id: 'jazz-room', name: 'Jazz trio, one room', note: 'Ribbons and a shared room sound, played as a band.', pick: seat('calvin-boyd') },
  { id: 'big-room', name: 'Big rock room', note: 'Room mics up, hard FET compression, loud and wide.', pick: seat('dex-calloway') },
  { id: 'boom-booth', name: 'Boom-bap booth', note: 'Tight and dry, dynamics in close, tape grit.', pick: seat('nia-rourke') },
  { id: 'velvet', name: 'Velvet soul', note: 'Warm and smooth, valve mics and a gentle leveler.', pick: seat('simone-achebe') },
  { id: 'front-porch', name: 'Front porch acoustic', note: 'Honest acoustic sound with a little air around it.', pick: seat('wade-tillman') },
  { id: 'open-field', name: 'Open field folk', note: 'Natural, distant and spacious, the room is part of it.', pick: seat('amara-ndiaye') },
  { id: 'club', name: 'Club tracking', note: 'Close, punchy and pre-compressed for a dance mix.', pick: seat('koa-vasquez') },
  { id: 'none', name: 'No mics', note: 'Take every recording chain off; your own devices stay.', pick: () => null },
];

export const recordingTemplateById = (id: string) => RECORDING_TEMPLATES.find((t) => t.id === id);

/**
 * Apply a recording template to every recorded track. It replaces each track's chain (yours
 * too: a template is a choice for the whole session) and leaves your other devices in place.
 * Returns how many tracks changed.
 */
export function applyRecordingTemplate(tracks: ArrangeTrack[], templateId: string): number {
  const tpl = recordingTemplateById(templateId);
  if (!tpl) return 0;
  let n = 0;
  for (const t of tracks) {
    if (t.kind !== 'instrument') continue;
    const inserts = t.inserts ?? [];
    const source = recordingSource(t);
    const choice = source === null ? null : tpl.pick(source, sourceFamily(source));
    if (source === null || choice === null) {
      const keep = inserts.filter((f) => !(f.data && typeof f.data.chain === 'string'));
      if (keep.length !== inserts.length) { t.inserts = keep; n++; }
      continue;
    }
    t.inserts = fit(t, own(applyChain(inserts, choice, source), 'template'));
    n++;
  }
  return n;
}
