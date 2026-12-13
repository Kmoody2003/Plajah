// Pulse 8.3 — The sample library: sung phrases and designed FX the instruments can't play live.
//
// Kenne (2026-12-11): "start creating samples that can be chopped and played back, mainly vocals and FX
// that can't be done live, like precise stutter edits and tricky ear candy", "singing vocals,
// background, ad-libs and vocal runs, and vocal phrases, man and woman, that we can integrate
// throughout the compositions".
//
// v1 was made with Vesper Hale's voice on SoulX-Singer (female phrases, rendered in four tonics so a
// phrase never moves more than 1.5 semitones), Magnific for the male phrases and the FX. The files are
// Opus in Storage `pulse-samples/v1/` (the lab serves D:/plajah-tmp/pulse-samples/v1). The composer
// (composer/sampleArranger.ts) places them; the renderer plays them as buffers (no instrument voice,
// so they cost almost nothing to render).

export type SampleKind =
  | 'ooh' | 'aah' | 'hum' | 'adlib' | 'run' | 'hook' | 'chop'
  | 'riser' | 'downlifter' | 'impact' | 'sweep' | 'reverse' | 'stutter' | 'glitch' | 'candy' | 'texture'
  /** A spoken DJ drop ("here it comes"): keyless, goes into a drop, never on it. */
  | 'spoken';

export interface SampleEntry {
  id: string;
  file: string;
  kind: SampleKind;
  voice: 'female' | 'male' | null;
  lyric: string | null;
  keyPc: number | null;
  mode: 'minor' | 'major' | 'neutral' | null;
  rootMidi: number | null;
  bpm: number | null;
  beats: number | null;
  lengthSec: number;
  onsetSec: number;
  source: string;
  license: string;
  notes?: string;
}

export interface SampleLibrary {
  version: string;
  base: string;
  entries: SampleEntry[];
}

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
/** Where v1 lives on air. The lab overrides it (window.__pulseSampleBase). */
export const SAMPLE_STORAGE_BASE = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/`;

let library: SampleLibrary | null = null;

/** Install the library (the manifest). The composer only uses samples once one is installed, so a
 *  screen that can't fetch it composes exactly as before. */
export function setSampleLibrary(lib: SampleLibrary | null): void { library = lib; }
export function sampleLibrary(): SampleLibrary | null { return library; }

export function sampleUrl(lib: SampleLibrary, e: SampleEntry): string {
  const base = (globalThis as { __pulseSampleBase?: string }).__pulseSampleBase ?? lib.base;
  if (base.startsWith(SAMPLE_STORAGE_BASE)) return `${base}${encodeURIComponent(`pulse-samples/${lib.version}/${e.file}`)}?alt=media`;
  return `${base.replace(/\/$/, '')}/${e.file}`;
}

/** Load the manifest from a URL and install it. Failure leaves Pulse without samples (never throws). */
export async function loadSampleLibrary(manifestUrl: string, base: string): Promise<SampleLibrary | null> {
  try {
    const res = await fetch(manifestUrl);
    if (!res.ok) return null;
    const raw = await res.json();
    const entries: SampleEntry[] = Array.isArray(raw) ? raw : raw.entries;
    const lib: SampleLibrary = { version: (raw && raw.version) || 'v1', base, entries: entries.filter((e) => e && e.id && e.file) };
    setSampleLibrary(lib);
    return lib;
  } catch {
    return null;
  }
}

/** Semitones from `from` to `to` (pitch classes), the shortest way (−6…+5). */
export const pcShift = (from: number, to: number) => (((to - from) % 12) + 18) % 12 - 6;

export interface Pick { entry: SampleEntry; semis: number; rate: number }

/**
 * The take of a phrase that fits the song: same mode, closest tonic. A tempo-locked phrase plays at
 * the song tempo only if the resampling also lands in key (within 30 cents); otherwise it plays as a
 * free phrase (in key, a little off tempo), which only the free kinds accept.
 */
export function fitTake(takes: SampleEntry[], keyPc: number, minor: boolean, bpm: number): Pick | null {
  let best: Pick | null = null;
  let bestCost = Infinity;
  for (const e of takes) {
    if (e.mode && e.mode !== 'neutral' && (e.mode === 'minor') !== minor) continue;
    if (e.keyPc === null) {
      // Unpitched: tempo-locked FX (a riser of N beats) play at the song tempo.
      const rate = e.bpm ? bpm / e.bpm : 1;
      const cost = Math.abs(Math.log2(rate));
      if (cost < bestCost && rate > 0.8 && rate < 1.25) { best = { entry: e, semis: 12 * Math.log2(rate), rate }; bestCost = cost; }
      continue;
    }
    const need = pcShift(e.keyPc, keyPc);
    if (e.bpm && e.beats) {
      const rate = bpm / e.bpm;
      const rateSemis = 12 * Math.log2(rate);
      // Resampling to the song tempo moves the pitch by rateSemis; the take must already sit there.
      const off = Math.abs(need - rateSemis);
      const cost = off * 4 + Math.abs(rateSemis);
      if (off <= 0.3 && cost < bestCost) { best = { entry: e, semis: need, rate }; bestCost = cost; }
    } else {
      const cost = Math.abs(need);
      if (cost <= 3 && cost < bestCost) { best = { entry: e, semis: need, rate: Math.pow(2, need / 12) }; bestCost = cost; }
    }
  }
  return best;
}

/** All takes of a phrase (the same id stem across tonics): ids look like `<phrase>_<tonic>` or carry
 *  the same lyric + kind + voice. */
export function phrasesOf(lib: SampleLibrary, kind: SampleKind, voice?: 'female' | 'male'): Map<string, SampleEntry[]> {
  const out = new Map<string, SampleEntry[]>();
  for (const e of lib.entries) {
    if (e.kind !== kind || (voice && e.voice !== voice)) continue;
    const stem = `${e.voice ?? ''}|${e.lyric ?? e.id.replace(/[_-](?:[A-G](?:b|#|s)?|\d+)(?:[_-](?:min|maj|minor|major))?(?:[_-]\d+bpm)?$/i, '')}`;
    const list = out.get(stem);
    if (list) list.push(e); else out.set(stem, [e]);
  }
  return out;
}

let priming: Promise<SampleLibrary | null> | null = null;
/** Fetch the on-air library once per session (Storage `pulse-samples/v1/manifest.json`). Until it is
 *  uploaded, or when the fetch fails, Pulse simply plays without samples. */
export function primePulseSamples(version = 'v1'): Promise<SampleLibrary | null> {
  if (library) return Promise.resolve(library);
  if (!priming) {
    const url = `${SAMPLE_STORAGE_BASE}${encodeURIComponent(`pulse-samples/${version}/manifest.json`)}?alt=media`;
    priming = loadSampleLibrary(url, SAMPLE_STORAGE_BASE).then((lib) => {
      if (lib) lib.version = version;
      return lib;
    });
  }
  return priming;
}
