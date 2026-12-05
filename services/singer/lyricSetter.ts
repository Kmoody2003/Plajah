// The lyric setter: words in, a sung line out.
//
// Shared by every channel that wants a singer (8.9 jazz first; Pulse hooks, Opus arias and the
// kids' songs next). It takes lyrics written with syllable breaks ("Mer-cer"), a chord chart and a
// tempo, and writes the melody a songwriter would: stressed syllables on the beat, light ones on the
// swung "and", each line landing on a long chord tone, and every A section sung to the same tune so
// the song is learnable. The result is plain notes with words; services/singer/soulxScore.ts turns
// them into the score the singing model reads.
//
// Lyric format: one line per sung phrase, syllables split with "-", a leading "'" marks the stressed
// syllable of a longer word ("a-'noth-er"). Blank lines separate sections. A trailing "~" on a word
// lets the singer bend it over two notes.

import { chordAt, chordPcs, chordScale, guideTones, pc, type ChordBar } from '../jazz/harmony';

export interface SungNote {
  /** Start, seconds from the top of the tune. */
  t: number;
  dur: number;
  midi: number;
  /** The whole word this note belongs to (the model sings the word, the notes share it). */
  word: string;
  /** First note of its word (false = the word carries on over this note). */
  onset: boolean;
  line: number;
}

export interface SingerStyle {
  /** Lowest and highest comfortable notes (MIDI). A contralto sits about F3–C5. */
  range: [number, number];
  /** Where the voice likes to sit. */
  centre: number;
  /** How far behind the beat the singer lays back, seconds. Jazz singers drag; pop sits on it. */
  layBack: number;
  /** Chance a landing note is anticipated by half a beat (sung early), as jazz singers do. */
  anticipate: number;
  /** Blue notes over dominant chords. */
  blues: boolean;
  /** Chance a stressed, longer note is scooped into from a step below. */
  scoop?: number;
  /** Chance a held line end falls off at its tail (the smoky drop at the end of a phrase). */
  fall?: number;
}

/** Low, laid back, scooping into notes and letting phrase ends fall away: a torch singer at 2 a.m. */
export const SMOKY_CONTRALTO: SingerStyle = { range: [50, 67], centre: 58, layBack: 0.1, anticipate: 0.3, blues: true, scoop: 0.45, fall: 0.4 };

export interface SetLyricsInput {
  lyrics: string;
  /** Bars of the chart the singer reads, one per bar. */
  chart: ChordBar[];
  keyPc: number;
  bpm: number;
  /** Placement of the swung eighth inside the beat (0.5 straight, 0.64 a ballad lilt). */
  swing: number;
  /** Bar (of the whole tune) where the first line's downbeat falls. */
  startBar: number;
  /** Bars each line gets (2 for a 32-bar ballad sung a line per two bars). */
  barsPerLine?: number;
  style?: SingerStyle;
  seed?: number;
  /** Syllables for plain (unhyphenated) words. */
  dict?: SyllableSource;
}

const LIGHT = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'in', 'on', 'at', 'is', 'are', 'was', 'i', 'you', 'my', 'your', 'me', 'it', 'its', 'for', 'but', 'so', 'as', 'or', 'if', 'we', 'he', 'she', 'they', 'his', 'her', 'our', 'their', 'be', 'been', 'from', 'by', 'with', 'that', 'this', 'just', 'will', "i'm", "it's", "i'll", 'do', 'can']);

interface Syl { text: string; word: string; wi: number; first: boolean; stress: boolean; bend: boolean; lastOfWord: boolean }

/** Optional dictionary: splits a plain word into its syllables with their stress ('1'/'0'). */
export interface SyllableSource { lookup(word: string): { stress: string } | null }

function parseLine(line: string, dict?: SyllableSource): Syl[] {
  const out: Syl[] = [];
  const words = line.trim().split(/\s+/).filter(Boolean);
  words.forEach((raw, wi) => {
    const bend = raw.endsWith('~');
    const clean = raw.replace(/~$/, '');
    let parts = clean.split('-');
    if (parts.length === 1 && dict) {
      // a plain word: the dictionary knows its syllables; mark the stressed one with "'"
      const p = dict.lookup(clean.replace(/[,.;!?]/g, ''));
      if (p && p.stress.length > 1) {
        const k = p.stress.indexOf('1');
        // syllable text doesn't matter to the singer (she sings the whole word); stress does
        parts = Array.from({ length: p.stress.length }, (_, i) => (i === k && k > 0 ? "'" : '') + `s${i}`);
      }
    }
    const word = clean.split('-').map((p) => p.replace(/^'/, '')).join('');
    const marked = parts.findIndex((p) => p.startsWith("'"));
    const bare = word.toLowerCase().replace(/[^a-z']/g, '');
    parts.forEach((p, k) => {
      const stress = parts.length === 1 ? !LIGHT.has(bare) : marked >= 0 ? k === marked : k === 0;
      out.push({ text: p.replace(/^'/, ''), word: word.replace(/[,.;!?]/g, ''), wi, first: k === 0, stress, bend: bend && k === parts.length - 1, lastOfWord: k === parts.length - 1 });
    });
  });
  return out;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/**
 * Place a line's syllables in beats (0 = the line's first downbeat). The last stressed syllable
 * lands at the top of the line's second bar and holds; earlier stresses fall one per beat before
 * it, light syllables between them on the swung "and" (or in triplets when two share a gap), light
 * syllables before the first stress become a pickup.
 */
function rhythm(syls: Syl[], beatsPerLine: number, r: () => number, anticipate: number): Array<{ at: number; len: number }> {
  const n = syls.length;
  let stressIdx = syls.map((s, i) => (s.stress ? i : -1)).filter((i) => i >= 0);
  if (!stressIdx.length) stressIdx = [n - 1];
  const land = Math.max(stressIdx[stressIdx.length - 1], 0);
  const landBeat = Math.min(4, beatsPerLine - 3);
  const at: number[] = new Array(n).fill(0);
  // stresses: one beat apart walking back from the landing; squeeze to half beats if crowded
  const room = landBeat + 0.5; // how far back we may go (a pickup half a beat before the bar)
  const step = stressIdx.length - 1 > 0 ? Math.min(1, room / (stressIdx.length - 1 + 0.5)) : 1;
  stressIdx.forEach((si, k) => { at[si] = landBeat - (stressIdx.length - 1 - k) * step; });
  // a jazz singer often anticipates the landing: sung on the "and" before the bar line
  // (only when nothing sits between the last two stresses, so the early landing has room)
  const prevStress = stressIdx.length > 1 ? stressIdx[stressIdx.length - 2] : -1;
  const gapBefore = prevStress >= 0 ? at[land] - at[prevStress] : 1;
  if (r() < anticipate && gapBefore >= 1 && (prevStress < 0 ? land === 0 : land - prevStress === 1)) at[land] -= 0.5;
  // light syllables between stresses
  for (let k = 0; k < stressIdx.length - 1; k++) {
    const a = stressIdx[k], b = stressIdx[k + 1];
    const gap = b - a - 1;
    for (let j = 1; j <= gap; j++) at[a + j] = at[a] + (step * j) / (gap + 1);
  }
  // light syllables before the first stress: pickups on the half beats just before it
  const first = stressIdx[0];
  for (let j = first - 1, k = 1; j >= 0; j--, k++) at[j] = at[first] - k * Math.min(0.5, step / 2);
  // light syllables after the landing (a feminine ending: "keep-ing") carry on beats after it
  for (let j = land + 1, k = 1; j < n; j++, k++) at[j] = at[land] + k * 1.0;
  const lineEnd = beatsPerLine - 0.75; // breathe before the next pickup
  return at.map((x, i) => {
    const next = i + 1 < n ? at[i + 1] : lineEnd;
    return { at: x, len: Math.max(0.2, next - x) };
  });
}

/** The pitch a stressed syllable reaches for: a chord tone near where the tune wants to be. */
function nearestOf(pcs: number[], target: number, lo: number, hi: number): number {
  let best = target, bestD = 1e9;
  for (let m = lo; m <= hi; m++) {
    if (!pcs.includes(pc(m))) continue;
    const d = Math.abs(m - target);
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}

function stepToward(scale: number[], from: number, to: number, lo: number, hi: number): number {
  if (from === to) return from;
  const dir = to > from ? 1 : -1;
  for (let m = from + dir; m >= lo && m <= hi; m += dir) if (scale.includes(pc(m))) return m;
  return from;
}

export function setLyrics(input: SetLyricsInput): SungNote[] {
  const style = input.style ?? SMOKY_CONTRALTO;
  const bpl = input.barsPerLine ?? 2;
  const beatSec = 60 / input.bpm;
  const r = rng(input.seed ?? 7);
  const [lo, hi] = style.range;
  const sections = input.lyrics.trim().split(/\n\s*\n/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean));

  // Section shapes: each section's lines get a contour target (the peak and the landing). Sections
  // sung to the same music (A, A, A) share targets so the tune repeats; the bridge reaches higher.
  const linesPerSection = sections[0]?.length ?? 4;
  const aShape = Array.from({ length: linesPerSection }, (_, i) => {
    const arc = Math.sin((Math.PI * (i + 0.5)) / linesPerSection);
    // the voice lives around its centre: lines peak a few steps above it and land near it
    return { peak: style.centre + 1 + Math.round(arc * 3), land: style.centre - 2 + Math.round(arc * 2) - (i === linesPerSection - 1 ? 2 : 0) };
  });
  const bShape = aShape.map((s, i) => ({ peak: s.peak + 3, land: s.land + (i === linesPerSection - 1 ? 4 : 2) }));
  const isBridge = (si: number) => sections.length >= 4 && si === sections.length - 2;

  const keyScale = [0, 2, 4, 5, 7, 9, 11].map((i) => pc(input.keyPc + i));
  const notes: SungNote[] = [];
  let lineNo = 0;
  let prev = style.centre;
  sections.forEach((sec, si) => {
    const shape = isBridge(si) ? bShape : aShape;
    sec.forEach((line, li) => {
      const syls = parseLine(line, input.dict);
      const lineBar = input.startBar + lineNo * bpl;
      const chartBar = (b: number) => input.chart[((b - input.startBar) % input.chart.length + input.chart.length) % input.chart.length];
      const placed = rhythm(syls, bpl * 4, r, style.anticipate);
      const target = shape[li % shape.length];
      const landIdx = syls.reduce((k, s, i) => (s.stress ? i : k), syls.length - 1);

      // pass 1: when, and over which chord
      const info = syls.map((s, i) => {
        const beatAbs = placed[i].at;
        const bar = lineBar + Math.floor(beatAbs / 4);
        const beatIn = ((beatAbs % 4) + 4) % 4;
        const chord = chordAt(chartBar(bar), Math.floor(beatIn));
        const frac = beatIn - Math.floor(beatIn);
        // swing: a syllable on the half beat sits late in the beat
        const swung = Math.abs(frac - 0.5) < 0.01 ? input.swing : frac;
        const t = (lineBar * 4 + Math.floor(beatAbs) + swung) * beatSec + style.layBack + (r() - 0.5) * 0.025;
        const blue = style.blues && (chord.quality === '7' || chord.quality === '9' || chord.quality === '13');
        const cs = chordScale(chord, input.keyPc, blue);
        // passing tones stay in the key unless the chord itself leaves it
        const pass = [...new Set([...chordPcs(chord), ...cs.filter((p) => keyScale.includes(p))])];
        return { s, t, chord, tones: chordPcs(chord), pass };
      });

      // pass 2: the stressed syllables trace an arch from near the last note, up to the line's
      // peak, down to its landing; each takes the chord tone nearest the arch
      const pitch: number[] = new Array(syls.length).fill(0);
      const startAim = Math.round((prev + target.peak) / 2);
      const stressList = info.map((x, i) => (x.s.stress || i === landIdx ? i : -1)).filter((i) => i >= 0);
      let last = prev;
      stressList.forEach((i, k) => {
        const u = stressList.length > 1 ? k / (stressList.length - 1) : 1;
        if (i === landIdx) {
          // land on a guide tone (3rd or 7th) or the 9th near the line's landing target
          const landPcs = [...guideTones(info[i].chord), pc(info[i].chord.root + 2)];
          pitch[i] = nearestOf(landPcs, target.land, lo, hi);
        } else {
          const arch = u < 0.55 ? startAim + (target.peak - startAim) * (u / 0.55) : target.peak + (target.land - target.peak) * ((u - 0.55) / 0.45);
          let p = nearestOf(info[i].tones, Math.round(arch), lo, hi);
          if (p === last && r() < 0.6) p = nearestOf(info[i].tones.filter((x) => x !== pc(p)), Math.round(arch) + (r() < 0.5 ? 2 : -2), lo, hi);
          pitch[i] = p;
        }
        last = pitch[i];
      });
      // pass 3: light syllables step between their neighbours (or repeat, as speech-like lines do)
      for (let i = 0; i < syls.length; i++) {
        if (pitch[i]) continue;
        const before = i > 0 ? pitch[i - 1] : prev;
        const nextIdx = pitch.findIndex((p, k) => k > i && p > 0);
        const after = nextIdx >= 0 ? pitch[nextIdx] : before;
        if (before === after) pitch[i] = r() < 0.5 ? before : stepToward(info[i].pass, before, before + 2, lo, hi);
        else pitch[i] = stepToward(info[i].pass, before, after, lo, hi);
        if (Math.abs(pitch[i] - after) > 4) pitch[i] = stepToward(info[i].pass, after, before, lo, hi);
      }

      // pass 4: lengths run legato into the next syllable; the last holds to a breath before the
      // next line's pickup
      const lineEndT = (lineBar * 4 + bpl * 4 - 0.6) * beatSec + style.layBack;
      info.forEach((x, i) => {
        const nextT = i + 1 < info.length ? info[i + 1].t : lineEndT;
        const len = Math.max(0.12, nextT - x.t);
        const midi = Math.max(lo, Math.min(hi, pitch[i]));
        const hold = i === syls.length - 1;
        if (x.s.bend && hold && len > 1) {
          // a turn on a held word: the note, the neighbour above, back (the word carries over all three)
          const up = stepToward(x.pass, midi, midi + 2, lo, hi);
          const parts: Array<[number, number]> = [[midi, 0.4], [up, 0.15], [midi, 0.45]];
          let tt = x.t;
          parts.forEach(([m, f], k) => { notes.push({ t: tt, dur: len * f * (k === 2 ? 0.9 : 1), midi: m, word: x.s.word, onset: k === 0 && x.s.first, line: lineNo }); tt += len * f; });
        } else {
          let t = x.t, d = hold ? len * 0.9 : len, onset = x.s.first;
          // scoop: a quick grace a step or two below, sliding up into the stressed note
          if (x.s.stress && x.s.first && len >= 0.45 && r() < (style.scoop ?? 0)) {
            const g = Math.min(0.09, len * 0.2);
            notes.push({ t, dur: g, midi: Math.max(lo, midi - (r() < 0.6 ? 1 : 2)), word: x.s.word, onset: true, line: lineNo });
            t += g; d -= g; onset = false;
          }
          // fall: the held end of a phrase drops away under the breath
          if (hold && d > 1.2 && r() < (style.fall ?? 0)) {
            const tail = Math.min(0.28, d * 0.15);
            notes.push({ t, dur: d - tail, midi, word: x.s.word, onset, line: lineNo });
            notes.push({ t: t + d - tail, dur: tail, midi: midi - (r() < 0.5 ? 2 : 3), word: x.s.word, onset: false, line: lineNo });
          } else {
            notes.push({ t, dur: d, midi, word: x.s.word, onset, line: lineNo });
          }
        }
      });
      prev = pitch[syls.length - 1];
      lineNo++;
    });
  });
  return notes;
}

/** Bars the lyrics need (for laying out a chorus). */
export function lyricLineCount(lyrics: string): number {
  return lyrics.trim().split('\n').filter((l) => l.trim()).length;
}
