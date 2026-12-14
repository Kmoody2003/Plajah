// Quality gates a lyric must pass before Vesper sings it on air.
//
// Deterministic checks a person would make with a pencil: does every line fit the tune (syllable
// count close to its partner lines in the other A sections), do the rhyme lines really rhyme, is
// there a hook that comes back, no cliché or filler, every word pronounceable, family-safe. The
// Songwriter Council's critic seat judges the rest (images, story, freshness). A song needs both.

import { clean, type Pronouncer } from './pronounce';

export interface SongSection { label: 'A' | 'B' | 'verse' | 'chorus' | 'bridge' | 'tag'; lines: string[] }
export interface SongLyrics { title: string; sections: SongSection[] }

export interface GateIssue { kind: 'structure' | 'meter' | 'rhyme' | 'hook' | 'cliche' | 'filler' | 'words' | 'safety' | 'repeat' | 'duplicate'; text: string; cost: number }
export interface GateReport { score: number; pass: boolean; issues: GateIssue[]; syllables: number[][] }

export interface FormSpec {
  /** Section labels in order, e.g. AABA. */
  shape: SongSection['label'][];
  linesPerSection: number;
  /** Comfortable syllables per line for this tune. */
  syllables: [number, number];
  /** Which line pairs in a section must rhyme (0-based), e.g. [[1, 3]] for ABCB. */
  rhymePairs: Array<[number, number]>;
}

/** A 32-bar ballad sung a line per two bars: AABA, four lines a section, ABCB rhyme. */
export const AABA_BALLAD: FormSpec = { shape: ['A', 'A', 'B', 'A'], linesPerSection: 4, syllables: [5, 10], rhymePairs: [[1, 3]] };

/** A dance-floor song (Pulse 8.3): verse, chorus, verse, bridge, each sung once and placed by the
 *  arranger (the chorus returns over the drops). Shorter lines than a ballad; the chorus carries the title. */
export const DANCE_SONG: FormSpec = { shape: ['verse', 'chorus', 'verse', 'bridge'], linesPerSection: 4, syllables: [4, 10], rhymePairs: [[1, 3]] };

const CLICHES = [
  'heart of gold', 'end of time', 'take my hand', 'set me free', 'fire in my soul', 'tears like rain', 'broken heart',
  'love is blind', 'meant to be', 'end of the day', 'deep inside', 'touch the sky', 'till the end', 'forever and ever',
  'fly away', 'dance the night away', 'you complete me', 'stars above', 'heart and soul', 'rain on my parade',
  'cold as ice', 'by my side', 'one in a million', 'light of my life', 'spread my wings', 'burning desire',
];
const FILLER = /\b(yeah|uh|ooh+ ooh+|baby baby|na na|la la|whoa)\b/i;
// family-safe for daytime air (a short list; the critic seat and a person cover the rest)
const UNSAFE = /\b(damn|hell|sexy|drunk|whiskey|cocaine|kill|suicide|naked|bitch|shit|fuck)\b/i;

export function checkLyrics(song: SongLyrics, form: FormSpec, pron: Pronouncer, bank: SongLyrics[] = []): GateReport {
  const issues: GateIssue[] = [];
  const add = (kind: GateIssue['kind'], text: string, cost: number) => issues.push({ kind, text, cost });
  const words = (l: string) => l.split(/\s+/).map(clean).filter(Boolean);
  const stem = (w: string) => w.replace(/'s$/, '');
  const count = (l: string) => words(l).reduce((n, w) => n + pron.syllables(w), 0);
  const lastWord = (l: string) => words(l).pop() ?? '';

  // structure
  const shape = song.sections.map((s) => s.label).join('');
  if (shape !== form.shape.join('')) add('structure', `sections are ${shape || 'missing'}, the tune is ${form.shape.join('')}`, 30);
  song.sections.forEach((s, i) => {
    if (s.lines.length !== form.linesPerSection) add('structure', `section ${i + 1} has ${s.lines.length} lines, needs ${form.linesPerSection}`, 15);
  });
  const syl = song.sections.map((s) => s.lines.map(count));

  // meter: each line in range; A sections sing the same tune, so their lines must match
  song.sections.forEach((s, si) => s.lines.forEach((l, li) => {
    const n = syl[si][li];
    if (n < form.syllables[0] || n > form.syllables[1]) add('meter', `"${l}" has ${n} syllables (fits ${form.syllables[0]}–${form.syllables[1]})`, 6);
  }));
  // sections with the same label sing the same tune (A of a ballad, the verses of a dance song)
  for (const label of new Set(song.sections.map((x) => x.label))) {
    const idx = song.sections.map((s, i) => (s.label === label ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) continue;
    for (let li = 0; li < form.linesPerSection; li++) {
      const ns = idx.map((si) => syl[si]?.[li]).filter((n) => n != null) as number[];
      if (ns.length > 1 && Math.max(...ns) - Math.min(...ns) > 2) add('meter', `line ${li + 1} of the ${label} sections runs ${ns.join('/')} syllables: too uneven to sing to one tune`, 5);
    }
  }

  // rhyme
  song.sections.forEach((s, si) => {
    for (const [a, b] of form.rhymePairs) {
      if (!s.lines[a] || !s.lines[b]) continue;
      const wa = lastWord(s.lines[a]), wb = lastWord(s.lines[b]);
      const r = pron.rhymes(wa, wb);
      if (wa === wb) add('rhyme', `section ${si + 1} rhymes "${wa}" with itself`, 8);
      else if (r === 0) add('rhyme', `section ${si + 1}: "${wa}" / "${wb}" don't rhyme`, 15);
      else if (r === 1) add('rhyme', `section ${si + 1}: "${wa}" / "${wb}" only half-rhyme`, 5);
    }
  });

  // hook: the title (or its key words) comes back at least twice, at a line end or start
  const titleWords = words(song.title).map(stem).filter((w) => w.length > 3);
  const all = song.sections.flatMap((s) => s.lines);
  const hookHits = all.filter((l) => titleWords.length && titleWords.every((w) => words(l).map(stem).includes(w))).length;
  if (hookHits < 2) add('hook', `the title "${song.title}" returns ${hookHits} time(s); a standard brings it back at least twice`, 10);

  // cliché, filler, safety, unknown words
  for (const l of all) {
    const low = l.toLowerCase();
    for (const c of CLICHES) if (low.includes(c)) add('cliche', `"${c}" is a cliché`, 6);
    if (FILLER.test(l)) add('filler', `"${l}" leans on filler`, 4);
    if (UNSAFE.test(l)) add('safety', `"${l}" is not for daytime air`, 40);
  }
  const unknown = [...new Set(all.flatMap(words).filter((w) => !pron.known(w)))];
  if (unknown.length) add('words', `not in the pronouncing dictionary (she may stumble): ${unknown.join(', ')}`, Math.min(12, unknown.length * 3));

  // repeats (outside the hook) and copying our own bank
  const seen = new Map<string, number>();
  for (const l of all) seen.set(clean(l.replace(/\s+/g, ' ')), (seen.get(clean(l.replace(/\s+/g, ' '))) ?? 0) + 1);
  for (const [l, n] of seen) if (n > 1 && !titleWords.every((w) => l.includes(w))) add('repeat', `a line repeats ${n} times`, 4);
  const bankLines = new Set(bank.flatMap((b) => b.sections.flatMap((s) => s.lines)).map((l) => l.toLowerCase().trim()));
  const copied = all.filter((l) => bankLines.has(l.toLowerCase().trim()));
  if (copied.length > 1) add('duplicate', `${copied.length} lines already in another of her songs`, 10);

  const score = Math.max(0, 100 - issues.reduce((s, i) => s + i.cost, 0));
  // a rhyme line that doesn't rhyme at all is a hard fail: the ear hears it every time
  const hard = issues.some((i) => i.kind === 'safety' || (i.kind === 'structure' && i.cost >= 30) || (i.kind === 'rhyme' && i.cost >= 15));
  return { score, pass: score >= 75 && !hard, issues, syllables: syl };
}

/** The lyric setter's text format (sections split by blank lines; dictionary does the syllables). */
export function lyricsToSetterText(song: SongLyrics): string {
  return song.sections.map((s) => s.lines.join('\n')).join('\n\n');
}
