// The drummer preset browser: one entry per groove × drummer who plays it, grouped by style
// family, each with a tempo range and the kit it was made for. Applying one has the drummer perform
// the groove for a phrase (4, 8 or 16 bars — their fill spacing by default) and writes it into the
// Group as MEKA patterns (four bars each, the fill in the last), optionally loading the era kit
// first. Swing is played into the hits' timing, so the project swing is set to 0. Pure doc mutation.

import { grooveUid, type GrooveDoc, type Pattern } from '../grooveDoc';
import { applyEraKit, eraKitById } from './eraKits';
import { performDrums, seedOf, toPatterns, type Drummer, type Groove } from './performer';
import { drummerLayoutPads, resolveRolePads } from './roles';
import { DRUMMERS, GROOVES, STYLE_FAMILIES, type StyleFamily } from './styles';

export interface DrummerPreset {
  id: string;
  name: string;
  family: StyleFamily;
  groove: Groove;
  drummer: Drummer;
  bpm: number;
  tempo: [number, number];
  /** Era kit id (eraKits.ts) and a recorded MEKA kit id (factoryKitData.ts), when one suits. */
  kit: string;
  recorded?: string;
  hint: string;
}

export const DRUMMER_PRESETS: DrummerPreset[] = STYLE_FAMILIES.flatMap((family) =>
  GROOVES.filter((g) => g.family === family.id).flatMap((g) =>
    DRUMMERS.filter((d) => d.grooves.includes(g.id)).map((d): DrummerPreset => ({
      id: `${g.id}:${d.id}`,
      name: `${g.name} · ${d.name}`,
      family,
      groove: g,
      drummer: d,
      bpm: g.bpm,
      tempo: g.tempo,
      kit: g.kit,
      recorded: g.recorded,
      hint: `${g.hint} ${d.blurb}`,
    }))));

export const drummerPresetById = (id: string) => DRUMMER_PRESETS.find((p) => p.id === id);

/** Find a preset from a loose query ("trap", "neo soul ayo", "jungle"). */
export function findDrummerPreset(q: string): DrummerPreset | undefined {
  const words = q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return undefined;
  let best: DrummerPreset | undefined;
  let bestScore = 0;
  for (const p of DRUMMER_PRESETS) {
    const hay = `${p.name} ${p.family.name} ${p.groove.id} ${p.drummer.id}`.toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
    const score = words.filter((w) => hay.includes(w)).length;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

export interface ApplyDrummerOptions {
  /** The Group (bank of 16 pads) to play into. */
  bank: number;
  seed: number;
  /** Phrase length; defaults to the drummer's fill spacing. */
  bars?: 4 | 8 | 16;
  /** Tempo (clamped to the style's range); defaults to the groove's. */
  bpm?: number;
  /** 'era' loads the style's era kit into the Group first; 'keep' plays whatever kit is there. */
  kit: 'era' | 'keep';
  /** Set the project tempo (and swing to 0 — the drummer's swing is in the timing). */
  setTempo: boolean;
}

export interface ApplyDrummerResult { patternIds: string[]; bank: number; kitLoaded: string | null }

export function applyDrummerPreset(doc: GrooveDoc, preset: DrummerPreset, o: ApplyDrummerOptions): ApplyDrummerResult {
  let kitLoaded: string | null = null;
  const era = eraKitById(preset.kit);
  if (o.kit === 'era' && era) { applyEraKit(doc, o.bank, era); kitLoaded = era.name; }
  const pads = resolveRolePads(doc, o.bank);
  const bpm = Math.round(Math.max(preset.tempo[0], Math.min(preset.tempo[1], o.bpm ?? preset.bpm)));
  const bars = o.bars ?? Math.max(4, preset.drummer.fills.every);
  const perf = performDrums({ groove: preset.groove, drummer: preset.drummer, bars, bpm, seed: o.seed });
  const pats = toPatterns(perf, pads, preset.name, () => grooveUid() + grooveUid(), o.bank);
  doc.patterns.push(...pats);
  if (o.setTempo) { doc.bpm = bpm; doc.swing = 0; }
  return { patternIds: pats.map((p) => p.id), bank: o.bank, kitLoaded };
}

/** One bar of the groove as this drummer plays it, on the drummer layout — for browser thumbnails. */
export function drummerPreviewPattern(preset: DrummerPreset): Pattern {
  const perf = performDrums({ groove: preset.groove, drummer: preset.drummer, bars: 1, seed: seedOf(preset.id), fillEvery: 0 });
  return toPatterns(perf, drummerLayoutPads(0), preset.name, () => `preview-${preset.id}`)[0];
}
