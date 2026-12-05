// Sync for sung songs: which word is being sung, and what shape a mouth makes. Pure functions of time.
export type Word = [text: string, start: number, end: number];
/** `seconds` is where playback stops; `fade` marks a take stopped before its file ends, so it fades out */
export interface TakeTiming { seconds: number; lines: Word[][]; fade?: boolean }
export const FADE_SECONDS = 1.5;
export const fadeVolume = (take: TakeTiming, t: number) => (take.fade ? Math.min(1, Math.max(0, (take.seconds - t) / FADE_SECONDS)) : 1);
export type Mouth = 'rest' | 'A' | 'E' | 'O' | 'M' | 'F';

/** the aligner marks line breaks inside the word strings (",\nwe", "see!\n\n"); turn that into lines */
export function linesFromAlignment(words: { word: string; start_s: number; end_s: number }[]): Word[][] {
  const lines: Word[][] = [[]];
  let glue = false;                                   // the aligner sometimes splits a word: "po" "in" "ty"
  for (const w of words) {
    if (/\n[^\n]*[A-Za-z]/.test(w.word) && lines[lines.length - 1].length) lines.push([]);
    const text = w.word.replace(/^[^A-Za-z']+/, '').trim();
    const line = lines[lines.length - 1], last = line[line.length - 1];
    if (glue && last && /^[A-Za-z']/.test(w.word)) { last[0] += text; last[2] = w.end_s; }
    else if (text) line.push([text, w.start_s, w.end_s]);
    glue = /[A-Za-z']$/.test(w.word);
    if (/[A-Za-z][^A-Za-z]*\n\s*$/.test(w.word)) lines.push([]);
  }
  return lines.filter((l) => l.length);
}

/** line on show, and the word being sung (or last sung) in it; word is -1 before the line starts */
export function songPosition(take: TakeTiming, t: number): { line: number; word: number; singing: boolean } {
  let line = 0;
  // a line comes up a moment before it is sung, so children can get ready
  for (let l = 1; l < take.lines.length; l++) if (t >= Math.max(take.lines[l][0][1] - 0.5, take.lines[l - 1][take.lines[l - 1].length - 1][2])) line = l;
  let word = -1, singing = false;
  take.lines[line].forEach(([, start, end], i) => { if (t >= start) { word = i; singing = t < end + 0.1; } });
  return { line, word, singing };
}

export function mouthAt(take: TakeTiming, t: number): Mouth {
  const { line, word, singing } = songPosition(take, t);
  if (!singing || word < 0) return 'rest';
  const [text, start, end] = take.lines[line][word];
  const w = text.toLowerCase().replace(/[^a-z]/g, '');
  const u = Math.min(0.999, Math.max(0, (t - start) / Math.max(0.08, end - start)));
  if (u < 0.16 && /^[mbp]/.test(w)) return 'M';
  if (u < 0.16 && /^[fv]/.test(w)) return 'F';
  if (u > 0.86 && /[mbp]$/.test(w)) return 'M';
  // one mouth opening per vowel group; a trailing silent e does not count
  const groups = w.replace(/(?<=[^aeiouy])e$/, '').match(/[aeiouy]+/g) ?? ['a'];
  const i = Math.min(groups.length - 1, Math.floor(u * groups.length));
  // close slightly between syllables
  if (groups.length > 1 && (u * groups.length) % 1 > 0.82) return 'E';
  const v = groups[i];
  if (/^(o|u)/.test(v)) return 'O';
  if (/^a/.test(v)) return 'A';
  return v === 'y' && u > 0.5 ? 'A' : 'E';
}

/** the same shape of timing for the synth tune, from the written notes */
export function timingFromLines(lines: { words: string[]; beats: number[] }[], bpm: number): TakeTiming {
  const spb = 60 / bpm;
  let at = 0.6;
  const timed = lines.map((l) => l.words.map((w, i): Word => { const start = at; at += l.beats[i] * spb; return [w, start, at - 0.06]; }));
  return { seconds: at + 0.9, lines: timed };
}

/** the tempo the take was really sung at: whole beats per line, picked nearest to the tempo asked for */
export function tempoOf(take: TakeTiming, asked: number): number {
  const gaps = take.lines.slice(1).map((l, i) => l[0][1] - take.lines[i][0][1]).sort((a, b) => a - b);
  if (!gaps.length) return asked;
  const gap = gaps[Math.floor((gaps.length - 1) / 2)];
  const found = Array.from({ length: 15 }, (_, i) => (60 * (i + 2)) / gap).reduce((a, b) => (Math.abs(b - asked) < Math.abs(a - asked) ? b : a));
  return Math.abs(found - asked) < asked * 0.2 ? found : asked;
}

/** musical beats since the first sung word; negative during an intro */
export const beatsAt = (take: TakeTiming, t: number, bpm: number) => (t - take.lines[0][0][1]) / (60 / bpm);
