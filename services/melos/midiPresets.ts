// MIDI Scoring & Chord Progression Preset Engine.
//
// Organizes 138 production MIDI progressions by Emotion, Genre, Style, and Era across
// Nu-Metal, Metal, Rock, Cinema, Jazz, Blues, EDM, Hip-Hop, R&B, and Classical — and
// renders any preset in any of the 12 keys as either its signature rhythm pattern OR
// clean sustained block chords ready to paint, slice, and draw over in the Piano Roll.

import { chordById, pcName } from './theory';
import { chordSymbol } from './beats/chordAssist';
import { grooveUid, type NoteEvent, type TimelineClip } from './beats/grooveDoc';
import {
  MIDI_PRESETS,
  type MidiChordStep,
  type MidiEmotion,
  type MidiEra,
  type MidiGenre,
  type MidiRhythmPattern,
  type MidiScoringPreset,
} from './midiPresetsData';

export {
  MIDI_PRESETS,
  type MidiChordStep,
  type MidiEmotion,
  type MidiEra,
  type MidiGenre,
  type MidiRhythmPattern,
  type MidiScoringPreset,
};

export const MIDI_GENRE_LABELS: Record<MidiGenre, string> = {
  numetal: 'Nu-Metal',
  metal: 'Metal',
  rock: 'Rock',
  cinema: 'Cinema & Score',
  jazz: 'Jazz',
  blues: 'Blues',
  edm: 'EDM',
  hiphop: 'Hip-Hop',
  rnb: 'R&B / Soul',
  classical: 'Classical',
};

export const MIDI_EMOTION_LABELS: Record<MidiEmotion, string> = {
  heroic: 'Heroic',
  dark: 'Dark',
  melancholic: 'Melancholic',
  aggressive: 'Aggressive',
  tense: 'Tense',
  euphoric: 'Euphoric',
  dreamy: 'Dreamy',
  romantic: 'Romantic',
  groovy: 'Groovy',
  mysterious: 'Mysterious',
  rebellious: 'Rebellious',
  bittersweet: 'Bittersweet',
  haunting: 'Haunting',
  triumphant: 'Triumphant',
  chill: 'Chill',
};

export const MIDI_ERA_LABELS: Record<MidiEra, string> = {
  '1930s-40s': '1930s–40s',
  '1950s': '1950s',
  '1960s': '1960s',
  '1970s': '1970s',
  '1980s': '1980s',
  '1990s': '1990s',
  '2000s': '2000s',
  '2010s': '2010s',
  '2020s': '2020s',
  timeless: 'Timeless',
};

export const MIDI_GENRES: MidiGenre[] = Object.keys(MIDI_GENRE_LABELS) as MidiGenre[];
export const MIDI_EMOTIONS: MidiEmotion[] = Object.keys(MIDI_EMOTION_LABELS) as MidiEmotion[];
export const MIDI_ERAS: MidiEra[] = Object.keys(MIDI_ERA_LABELS) as MidiEra[];

export interface MidiPresetFilter {
  genre?: MidiGenre | 'all';
  emotion?: MidiEmotion | 'all';
  era?: MidiEra | 'all';
  style?: string;
  query?: string;
}

export function getMidiPreset(id: string): MidiScoringPreset | undefined {
  return MIDI_PRESETS.find((p) => p.id === id);
}

export function filterMidiPresets(filter: MidiPresetFilter = {}): MidiScoringPreset[] {
  const q = filter.query?.trim().toLowerCase() ?? '';
  const st = filter.style?.trim().toLowerCase() ?? '';
  return MIDI_PRESETS.filter((preset) => {
    if (filter.genre && filter.genre !== 'all' && preset.genre !== filter.genre) return false;
    if (filter.emotion && filter.emotion !== 'all' && !preset.emotions.includes(filter.emotion)) return false;
    if (filter.era && filter.era !== 'all' && preset.era !== filter.era) return false;
    if (st && st !== 'all' && preset.style.toLowerCase() !== st) return false;
    if (q) {
      const hay = `${preset.name} ${preset.style} ${preset.genre} ${preset.era} ${preset.emotions.join(' ')} ${preset.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function midiPresetFacets() {
  const genres = MIDI_GENRES.map((genre) => ({
    genre,
    label: MIDI_GENRE_LABELS[genre],
    count: MIDI_PRESETS.filter((p) => p.genre === genre).length,
  })).filter((x) => x.count > 0);

  const emotions = MIDI_EMOTIONS.map((emotion) => ({
    emotion,
    label: MIDI_EMOTION_LABELS[emotion],
    count: MIDI_PRESETS.filter((p) => p.emotions.includes(emotion)).length,
  })).filter((x) => x.count > 0);

  const eras = MIDI_ERAS.map((era) => ({
    era,
    label: MIDI_ERA_LABELS[era],
    count: MIDI_PRESETS.filter((p) => p.era === era).length,
  })).filter((x) => x.count > 0);

  const styles = [...new Set(MIDI_PRESETS.map((p) => p.style))].sort();
  return { genres, emotions, eras, styles };
}

/** Human-readable chord symbol preview list for a preset transposed to `rootPc` (0=C..11=B). */
export function midiPresetChordSymbols(preset: MidiScoringPreset, rootPc: number, flats = false): string[] {
  const r = ((rootPc % 12) + 12) % 12;
  return preset.steps.map((step) => {
    const stepPc = ((r + step.offsetSemis) % 12 + 12) % 12;
    const bassPc = step.bassOffset === undefined ? undefined : ((r + step.bassOffset) % 12 + 12) % 12;
    return chordSymbol(stepPc, step.chordId, flats, bassPc);
  });
}

export interface RenderMidiPresetOpts {
  /** Override base MIDI root octave (defaults to preset.baseOctave). */
  baseMidi?: number;
  /** Offset added to every note's startBeats (e.g. append at cursor in Piano Roll). */
  offsetBeats?: number;
  /** Override clip startBeats on timeline. */
  startBeats?: number;
  /** Base MIDI velocity (1..127, default 94). */
  velocity?: number;
  /** True = ignore rhythm pattern and render clean sustained block chords for manual painting/slicing. */
  blockMode?: boolean;
  /** Optional rhythm override. */
  pattern?: MidiRhythmPattern;
}

const clampMidi = (n: number) => Math.max(12, Math.min(115, Math.round(n)));
const clampVel = (v: number) => Math.max(1, Math.min(127, Math.round(v)));

/** Voice one chromatic chord step into sorted MIDI note numbers. */
function voiceStep(step: MidiChordStep, rootPc: number, baseOctave: number): number[] {
  const def = chordById(step.chordId);
  const rootMidi = baseOctave + ((rootPc % 12) + 12) % 12 + step.offsetSemis;
  const notes = def.intervals.map((iv) => clampMidi(rootMidi + iv));
  if (step.bassOffset !== undefined) {
    const bassPc = (((rootPc + step.bassOffset) % 12) + 12) % 12;
    let bass = Math.min(...notes) - 1;
    while (((bass % 12) + 12) % 12 !== bassPc) bass -= 1;
    notes.unshift(clampMidi(bass));
  }
  return [...new Set(notes)].sort((a, b) => a - b);
}

/** Render one chord step with its stylistic rhythm pattern into NoteEvents. */
function renderStepPattern(
  keys: number[],
  start: number,
  dur: number,
  pattern: MidiRhythmPattern,
  baseVel: number,
): NoteEvent[] {
  const out: NoteEvent[] = [];
  const pushChord = (t: number, len: number, vel: number, subset = keys) => {
    if (t >= start + dur - 1e-4) return;
    const clipped = Math.max(0.06, Math.min(len, start + dur - t));
    const v = clampVel(vel);
    for (const k of subset) {
      out.push({ id: grooveUid(), startBeats: t, lengthBeats: clipped, key: k, vel: v });
    }
  };
  const pushNote = (t: number, len: number, key: number, vel: number) => {
    if (t >= start + dur - 1e-4) return;
    const clipped = Math.max(0.06, Math.min(len, start + dur - t));
    out.push({ id: grooveUid(), startBeats: t, lengthBeats: clipped, key, vel: clampVel(vel) });
  };

  if (pattern === 'sustain') {
    pushChord(start, dur * 0.96, baseVel);
    return out;
  }

  if (pattern === 'epic-swell') {
    const bass = clampMidi(keys[0] - 12);
    pushNote(start, dur * 0.96, bass, baseVel * 0.92);
    pushChord(start, dur * 0.96, baseVel * 0.95);
    return out;
  }

  if (pattern === 'chug-8th') {
    const count = Math.max(1, Math.round(dur * 2));
    for (let i = 0; i < count; i++) {
      const accent = i === 0 ? 1.12 : i % 2 === 0 ? 0.95 : 0.78;
      pushChord(start + i * 0.5, 0.36, baseVel * accent);
    }
    return out;
  }

  if (pattern === 'numetal-sync') {
    // Heavy drop-tuned syncopated groove: 1, 1.5, 2.25, 2.75, 3.5 (repeats per 4 beats)
    const hits: Array<[number, number, number]> = [
      [0, 0.4, 1.15], [0.5, 0.32, 0.86], [1.25, 0.36, 1.05], [1.75, 0.22, 0.8],
      [2.0, 0.42, 1.1], [2.75, 0.45, 0.98], [3.5, 0.42, 1.04],
    ];
    for (let bar = 0; bar < dur; bar += 4) {
      for (const [off, len, mult] of hits) {
        if (bar + off < dur - 1e-4) pushChord(start + bar + off, len, baseVel * mult);
      }
    }
    return out;
  }

  if (pattern === 'gallop') {
    // Iron Maiden / Metal gallop: 8th + two 16ths per beat
    const beats = Math.max(1, Math.floor(dur));
    for (let b = 0; b < beats; b++) {
      pushChord(start + b, 0.38, baseVel * (b === 0 ? 1.14 : 1.0));
      pushChord(start + b + 0.5, 0.2, baseVel * 0.8);
      pushChord(start + b + 0.75, 0.2, baseVel * 0.86);
    }
    return out;
  }

  if (pattern === 'power-stab') {
    pushChord(start, Math.min(1.85, dur * 0.48), baseVel * 1.12);
    if (dur >= 3) {
      pushChord(start + 2.0, 0.42, baseVel * 0.92);
      pushChord(start + 2.5, Math.min(1.4, dur - 2.55), baseVel * 1.04);
    } else if (dur >= 2) {
      pushChord(start + 1.0, 0.92, baseVel * 0.94);
    }
    return out;
  }

  if (pattern === 'djent-poly') {
    // Polymetric 3+3+2+3+3+2 16th-note djent accents
    const steps = Math.max(1, Math.round(dur * 4));
    const accentMask = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];
    for (let i = 0; i < steps; i++) {
      const m = accentMask[i % accentMask.length];
      if (m) {
        pushChord(start + i * 0.25, 0.22, baseVel * (i % 8 === 0 ? 1.15 : 0.96));
      } else if (i % 2 === 1) {
        // Palm-muted root chug in between accents
        pushNote(start + i * 0.25, 0.16, keys[0], baseVel * 0.64);
      }
    }
    return out;
  }

  if (pattern === 'ostinato-16th') {
    const steps = Math.max(1, Math.round(dur * 4));
    for (let i = 0; i < steps; i++) {
      const k = keys[i % keys.length];
      const accent = i % 4 === 0 ? 1.08 : i % 2 === 0 ? 0.86 : 0.72;
      pushNote(start + i * 0.25, 0.2, k, baseVel * accent);
      if (i % 4 === 0 && keys.length > 1) {
        pushNote(start + i * 0.25, 0.22, keys[0], baseVel * 0.98);
      }
    }
    return out;
  }

  if (pattern === 'arpeggio-8th' || pattern === 'arpeggio-16th') {
    const stepLen = pattern === 'arpeggio-16th' ? 0.25 : 0.5;
    const count = Math.max(1, Math.round(dur / stepLen));
    const seq = keys.length > 2 ? [...keys, ...keys.slice(1, -1).reverse()] : keys;
    for (let i = 0; i < count; i++) {
      const k = seq[i % seq.length];
      const accent = i === 0 ? 1.06 : i % 4 === 0 ? 0.95 : 0.8;
      pushNote(start + i * stepLen, stepLen * 1.45, k, baseVel * accent);
    }
    return out;
  }

  if (pattern === 'jazz-comp') {
    // Classic swung jazz Charleston comping
    if (dur >= 3.5) {
      pushChord(start, 1.35, baseVel * 0.96);
      pushChord(start + 1.66, 0.65, baseVel * 0.84);
      pushChord(start + 3.0, 0.85, baseVel * 0.9);
    } else {
      pushChord(start, Math.min(1.2, dur * 0.58), baseVel * 0.94);
      if (dur >= 1.5) pushChord(start + dur * 0.66, dur * 0.3, baseVel * 0.82);
    }
    return out;
  }

  if (pattern === 'blues-shuffle') {
    // Triplet blues shuffle: beat + "a" of each beat
    const beats = Math.max(1, Math.floor(dur));
    for (let b = 0; b < beats; b++) {
      pushChord(start + b, 0.55, baseVel * (b % 2 === 0 ? 1.04 : 0.92));
      pushChord(start + b + 0.6667, 0.28, baseVel * 0.8);
    }
    return out;
  }

  if (pattern === 'bossa-clave') {
    const hits: Array<[number, number, number]> = [
      [0, 0.85, 0.96], [1.5, 0.85, 0.88], [3.0, 0.85, 0.92],
    ];
    for (let bar = 0; bar < dur; bar += 4) {
      for (const [off, len, mult] of hits) {
        if (bar + off < dur - 1e-4) pushChord(start + bar + off, len, baseVel * mult);
      }
    }
    return out;
  }

  if (pattern === 'waltz-34') {
    const bass = keys[0];
    const upper = keys.length > 1 ? keys.slice(1) : keys;
    for (let bar = 0; bar < dur; bar += 3) {
      pushNote(start + bar, 0.92, bass, baseVel * 1.05);
      pushChord(start + bar + 1, 0.82, baseVel * 0.82, upper);
      pushChord(start + bar + 2, 0.82, baseVel * 0.78, upper);
    }
    return out;
  }

  // broken-ballad: warm bass + upper chord pulse
  const bass = keys[0];
  const upper = keys.length > 1 ? keys.slice(1) : keys;
  pushNote(start, dur * 0.96, bass, baseVel * 0.96);
  const half = Math.min(2, dur * 0.5);
  pushChord(start + 0.5, Math.max(0.45, half - 0.5), baseVel * 0.84, upper);
  if (dur >= 3) {
    pushChord(start + 2.0, 0.9, baseVel * 0.9, upper);
    pushChord(start + 3.0, 0.9, baseVel * 0.82, upper);
  }
  return out;
}

/** Render a MIDI Scoring Preset into absolute NoteEvents in any key (rootPc 0=C..11=B). */
export function renderMidiPresetNotes(
  presetId: string,
  rootPc: number,
  opts: RenderMidiPresetOpts = {},
): { notes: NoteEvent[]; lengthBeats: number; preset: MidiScoringPreset } | null {
  const preset = getMidiPreset(presetId);
  if (!preset) return null;
  const r = ((rootPc % 12) + 12) % 12;
  const baseOctave = opts.baseMidi ?? preset.baseOctave;
  const vel = clampVel(opts.velocity ?? 96);
  const pattern: MidiRhythmPattern = opts.blockMode ? 'sustain' : (opts.pattern ?? preset.pattern);
  const offset = opts.offsetBeats ?? 0;

  let cursor = 0;
  const notes: NoteEvent[] = [];
  for (const step of preset.steps) {
    const keys = voiceStep(step, r, baseOctave);
    notes.push(...renderStepPattern(keys, offset + cursor, step.beats, pattern, vel));
    cursor += step.beats;
  }
  return { notes, lengthBeats: cursor, preset };
}

/** Render a MIDI Scoring Preset straight into a TimelineClip ready to insert onto a track. */
export function renderMidiPresetToClip(
  presetId: string,
  rootPc: number,
  opts: RenderMidiPresetOpts = {},
): { clip: TimelineClip; name: string; preset: MidiScoringPreset } | null {
  const rendered = renderMidiPresetNotes(presetId, rootPc, { ...opts, offsetBeats: 0 });
  if (!rendered) return null;
  const clip: TimelineClip = {
    id: grooveUid(),
    startBeats: opts.startBeats ?? 0,
    lengthBeats: rendered.lengthBeats,
    notes: rendered.notes,
  };
  return {
    clip,
    name: `${rendered.preset.name} (${pcName(rootPc)})`,
    preset: rendered.preset,
  };
}
