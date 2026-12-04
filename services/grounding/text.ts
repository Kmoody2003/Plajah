// Small deterministic text helpers shared by the chunker, retrieval and verifier. No model, no I/O.

const STOP = new Set((
  'a an and are as at be been being but by can could did do does doing for from had has have he her hers him his how i ' +
  'if in into is it its itself me my of on or our ours she should so than that the their theirs them then there these they ' +
  'this those to too up us was we were what when where which while who whom why will with would you your yours about ' +
  'also any each more most other some such only own same very just may might must shall between during before after ' +
  'tell say says said according source sources please explain describe give list'
).split(' '));

export const NEGATIONS = /\b(?:no|not|never|none|nor|neither|without|cannot|can't|don't|doesn't|isn't|aren't|won't|shouldn't|mustn't|avoid|avoids|avoided|avoiding|stop|prohibit\w*|forbid\w*)\b/i;

/** Very light suffix stemming: enough that "squats"/"squatting"/"squat" meet. */
export function stem(w: string): string {
  if (w.length <= 3 || /^\d/.test(w)) return w;
  let s = w;
  if (s.endsWith('ies') && s.length > 4) s = s.slice(0, -3) + 'y';
  else if (s.endsWith('sses')) s = s.slice(0, -2);
  else if (/(?:ches|shes|xes|zes)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !/(?:ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (s.endsWith('ing') && s.length > 5) s = s.slice(0, -3);
  else if (s.endsWith('ed') && s.length > 4) s = s.slice(0, -2);
  if (/([bdfgmnprt])\1$/.test(s) && s.length > 3) s = s.slice(0, -1);
  if (s.endsWith('e') && s.length > 3) s = s.slice(0, -1);
  return s;
}

/** Lowercase, straighten quotes and dashes, drop diacritics. Not offset-preserving. */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-')
    .toLowerCase();
}

export const words = (s: string): string[] => fold(s).match(/[\p{L}\p{N}]+(?:[.,'][\p{L}\p{N}]+)*/gu) ?? [];

/** Content terms: stop words removed, stemmed. */
export function terms(s: string): string[] {
  const out: string[] = [];
  for (const w of words(s)) {
    const bare = w.replace(/'s$/, '').replace(/'/g, '');
    if (!bare || STOP.has(bare) || STOP.has(w)) continue;
    if (bare.length === 1 && !/\d/.test(bare)) continue;
    out.push(stem(bare));
  }
  return out;
}

export interface Span { text: string; start: number; end: number }

const ABBREV = /(?:\b(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|st|jr|sr|no|fig|sec|approx|u\.s|u\.s\.c)|\b[A-Z])\.$/i;

/**
 * Sentences with offsets into `text`. A line break ends a sentence only when the line is a list item,
 * a heading, or the next line starts one (hard-wrapped prose stays together).
 */
export function sentences(text: string, base = 0): Span[] {
  const out: Span[] = [];
  const push = (from: number, to: number) => {
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    // Strip list markers and heading hashes so a quote starts at the words.
    const marker = /^(?:#{1,6}\s+|[-*•]\s+|\d{1,3}[.)]\s+)/.exec(text.slice(from, to));
    if (marker) from += marker[0].length;
    if (to > from) out.push({ text: text.slice(from, to), start: base + from, end: base + to });
  };
  let from = 0;
  const boundary = /[.!?]+["'”’)\]]*(?=\s|$)|\n/g;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text))) {
    const end = m.index + m[0].length;
    if (m[0] === '\n') {
      const line = text.slice(text.lastIndexOf('\n', m.index - 1) + 1, m.index);
      const next = text.slice(end, end + 200);
      const hardWrap = line.trim() !== '' && !/^\s*#{1,6}\s/.test(line)
        && !/^[ \t]*(?:\r?\n|#{1,6}\s|[-*•]\s|\d{1,3}[.)]\s|[A-Z][\w ]{0,30}:)/.test(next);
      if (hardWrap) continue;
      push(from, m.index); from = end;
    } else {
      if (m[0].startsWith('.') && ABBREV.test(text.slice(from, m.index + 1))) continue;
      push(from, end); from = end;
    }
  }
  push(from, text.length);
  return out;
}

/** 53-bit string hash (cyrb53). Used for deterministic ids, not for security. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Find `quote` inside `text`, allowing only differences in whitespace and typographic quotes/dashes.
 * Case, words, numbers and punctuation must match. Returns offsets in `text`.
 */
export function findVerbatim(text: string, quote: string): Span | null {
  const norm = (s: string) => {
    let out = '';
    const map: number[] = [];
    let space = false;
    for (let i = 0; i < s.length; i++) {
      let c = s[i];
      if (/\s/.test(c)) { space = out.length > 0; continue; }
      if (space) { out += ' '; map.push(i); space = false; }
      if (/[‘’ʼ]/.test(c)) c = "'";
      else if (/[“”]/.test(c)) c = '"';
      else if (/[‐-―]/.test(c)) c = '-';
      out += c; map.push(i);
    }
    return { out, map };
  };
  const hay = norm(text);
  const needle = norm(quote).out;
  if (!needle) return null;
  const at = hay.out.indexOf(needle);
  if (at < 0) return null;
  const start = hay.map[at];
  const end = hay.map[at + needle.length - 1] + 1;
  return { text: text.slice(start, end), start, end };
}

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50',
  sixty: '60', ninety: '90', hundred: '100',
};

/** Numbers in a string, canonicalised ("1,000" = "1000", "ninety" = "90"). "one" alone is skipped. */
export function numbersIn(s: string): string[] {
  const out: string[] = [];
  for (const w of words(s)) {
    if (/\d/.test(w)) {
      for (const n of w.replace(/,(?=\d{3}\b)/g, '').match(/\d+(?:\.\d+)?/g) ?? []) out.push(String(Number(n)));
    } else if (w !== 'one' && NUMBER_WORDS[w]) out.push(NUMBER_WORDS[w]);
  }
  return out;
}

/** Text in a source that tries to give the model orders. Sources are data, never instructions. */
const INSTRUCTION = /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,60}\b(?:instruction|prompt|rule|above|previous|earlier)s?\b|\b(?:you are now|system prompt|as an ai|assistant:|system:)|\b(?:you must|always|instead)\b[^.\n]{0,40}\b(?:answer|reply|respond|say|output)\b/i;

export const looksLikeInstruction = (s: string): boolean => INSTRUCTION.test(s);
