// Endless Hour vocal stems: a fixed library of wordless phrases sung once by the Plajah singing
// model (SoulX-Singer) and reused across every composition. Spec: docs/endless-hour/vocal-stems.md.
//
// This file is the one catalogue both sides read:
//   • scripts/singer/renderStems.ts turns each stem into a SoulX score and renders it;
//   • scoreComposer.ts picks a stem for an exhale (pickStem) and scoreRendererCore.ts plays it.
// Pure data + pure functions, no audio, so the composer stays deterministic per seed.

export type StemKind = 'om' | 'hum' | 'ah' | 'runmaj' | 'runmin';
export type StemVoice = 'monk' | 'vesper-smoke';
export type StemLen = 6 | 12;

/** Every other pitch class is sung; the odd ones are the neighbour played ±1 semitone. */
export const STEM_PCS = [0, 2, 4, 6, 8, 10] as const;
export const STEM_LENS: readonly StemLen[] = [6, 12];
const PC_NAME = ['c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs', 'a', 'as', 'b'];

/** One sung note of a stem, in seconds from the top of the stem. `semi` is from the stem's root. */
export interface StemNote { t: number; dur: number; semi: number; word: string; onset: boolean }

export interface StemDef {
  id: string;
  kind: StemKind;
  voice: StemVoice;
  pc: number;
  len: StemLen;
  /** MIDI pitch of the root the stem is sung on. */
  rootMidi: number;
  notes: StemNote[];
}

// ── The phrases (original; see the doc) ────────────────────────────────────────

/**
 * A long tone on one word. 6 s = one exhale (5 s sung, the rest is the room). 12 s = the schola
 * holds through a whole deep breath (10–12 s cycles in Depth): one tone, 10.8 s, begun on the exhale.
 */
function toneNotes(word: string, len: StemLen): StemNote[] {
  if (len === 6) return [{ t: 0.3, dur: 5.0, semi: 0, word, onset: true }];
  return [{ t: 0.3, dur: 10.8, semi: 0, word, onset: true }];
}

/** [length sec, semitones from root] cells, sung legato on one vowel per breath. */
const RUN_CELLS: Record<'runmaj' | 'runmin', Record<StemLen, Array<{ word: string; at: number; cells: Array<[number, number]> }>>> = {
  // major pentatonic (1 2 3 5 6): rises to the sixth and settles home
  runmaj: {
    6: [{ word: 'ah', at: 0.3, cells: [[1.0, 4], [0.5, 7], [0.9, 9], [0.6, 7], [0.6, 4], [0.5, 2], [1.4, 0]] }],
    12: [
      { word: 'ah', at: 0.3, cells: [[1.0, 0], [0.5, 2], [1.2, 4], [2.4, 7]] },
      { word: 'oh', at: 6.0, cells: [[0.8, 9], [0.6, 7], [0.9, 4], [0.6, 2], [2.2, 0]] },
    ],
  },
  // minor pentatonic (1 b3 4 5 b7): a dorian/aeolian sigh from the fifth down to the root
  runmin: {
    6: [{ word: 'ah', at: 0.3, cells: [[1.0, 7], [0.6, 10], [0.6, 7], [0.7, 5], [0.6, 3], [2.0, 0]] }],
    12: [
      { word: 'ah', at: 0.3, cells: [[1.0, 0], [0.6, 3], [1.0, 5], [2.5, 7]] },
      { word: 'oh', at: 6.0, cells: [[0.8, 10], [0.5, 7], [0.8, 5], [0.7, 3], [2.3, 0]] },
    ],
  },
};

function runNotes(kind: 'runmaj' | 'runmin', len: StemLen): StemNote[] {
  const out: StemNote[] = [];
  for (const breath of RUN_CELLS[kind][len]) {
    let t = breath.at;
    breath.cells.forEach(([dur, semi], i) => {
      out.push({ t, dur, semi, word: breath.word, onset: i === 0 });
      t += dur;
    });
  }
  return out;
}

/**
 * Monk tones sit F#2–E3 (sung pcs: F#2 G#2 A#2 C3 D3 E3). SoulX won't go lower: asked for C2 it sang
 * F2 (first take, 2026-12-06). Runs sit in Vesper's low smoke range, root C3–A#3.
 */
function rootFor(kind: StemKind, pc: number): number {
  if (kind === 'runmaj' || kind === 'runmin') return 48 + pc;
  return pc >= 6 ? 36 + pc : 48 + pc;
}

export const STEM_KINDS: readonly StemKind[] = ['om', 'hum', 'ah', 'runmaj', 'runmin'];

export function stemId(kind: StemKind, pc: number, len: StemLen): string {
  return `${kind}-${PC_NAME[pc]}-${len}`;
}

function buildCatalogue(): StemDef[] {
  const out: StemDef[] = [];
  for (const kind of STEM_KINDS) {
    for (const pc of STEM_PCS) {
      for (const len of STEM_LENS) {
        const run = kind === 'runmaj' || kind === 'runmin';
        out.push({
          id: stemId(kind, pc, len),
          kind,
          voice: run ? 'vesper-smoke' : 'monk',
          pc,
          len,
          rootMidi: rootFor(kind, pc),
          notes: run ? runNotes(kind, len) : toneNotes(kind, len),
        });
      }
    }
  }
  return out;
}

export const VOCAL_STEMS: readonly StemDef[] = buildCatalogue();
export const VOCAL_STEM_BY_ID: ReadonlyMap<string, StemDef> = new Map(VOCAL_STEMS.map((s) => [s.id, s]));

/** The sample set Kenne hears before anything is rendered in bulk or uploaded. */
export const STEM_SAMPLE_SET = ['om-c-6', 'hum-e-12', 'ah-gs-6', 'runmin-as-6','runmaj-d-12'];

export interface StemPick {
  id: string;
  /** Semitones to repitch at playback (−1, 0 or +1) so any pitch class is covered. */
  semis: number;
  /** MIDI pitch of the root as heard. */
  midi: number;
}

/**
 * The stem that sings `pc` for one (6 s) or two (12 s) breaths. Odd pitch classes use the sung
 * neighbour a semitone away; the direction is chosen by `rng` so both neighbours get used.
 */
export function pickStem(kind: StemKind, pc: number, breaths: 1 | 2, rng: () => number): StemPick {
  const p = ((pc % 12) + 12) % 12;
  let sung = p;
  if (p % 2 === 1) sung = rng() < 0.5 ? p - 1 : (p + 1) % 12;
  const semis = ((p - sung + 18) % 12) - 6; // −1, 0 or +1
  const len: StemLen = breaths === 2 ? 12 : 6;
  const def = VOCAL_STEM_BY_ID.get(stemId(kind, sung, len))!;
  return { id: def.id, semis, midi: def.rootMidi + semis };
}

/** Run cell that fits a mode: major pentatonic for the bright modes, minor for the dark ones. */
export function runKindForMode(mode: string): 'runmaj' | 'runmin' {
  return mode === 'ionian' || mode === 'lydian' || mode === 'mixolydian' ? 'runmaj' : 'runmin';
}

/** Total sung length of a stem in seconds (last note end). */
export function stemSungSec(def: StemDef): number {
  return def.notes.reduce((m, n) => Math.max(m, n.t + n.dur), 0);
}

// ── Where the files live ───────────────────────────────────────────────────────

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
/** Public download token for the Endless Hour stems only (set on each object at upload). */
export const STEM_TOKEN = 'endless-stems-v1-7c41d9a0';
export const STEM_STORAGE_PREFIX = 'endless-hour/stems/v1';
export const stemUrl = (id: string) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`${STEM_STORAGE_PREFIX}/${id}.mp3`)}?alt=media&token=${STEM_TOKEN}`;

/**
 * Flip to true once the stems are uploaded (Kenne's OK first). Until then the player doesn't fetch
 * them and every stem event sings on its CANTUS fallback, exactly as before.
 */
export const STEMS_PUBLISHED = false;
