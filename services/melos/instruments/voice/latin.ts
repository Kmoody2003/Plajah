// Sung text for VOX: syllables → vowel notes with real consonants (onsets sung before the beat,
// codas at the end of the note), so a schola can sing any public-domain Latin hymn text in
// Ecclesiastical (Roman/Italianate) pronunciation, and other sacred texts can be sung from a
// simple romanization.
//
// Ecclesiastical Latin rules used (Liber Usualis pronunciation notes):
//   c, sc before e/i/ae/oe/y → tS, S       g before e/i → dZ       gn → ny (J)
//   qu → kw, ngu+vowel → ngw               ti + vowel (not after s/t/x) → tsi
//   h silent, ch → k, ph → f, th → t, x → ks, z → dz, j → y glide, rr → trilled r
//   ae, oe → e; au → a…w (diphthong closes onto u)
//
// National Latin (how choirs outside Italy were taught to sing it; LatinStyle):
//   germanic   c before e/i → ts, g stays hard, gn → g+n, qu → kv, ti + vowel → tsi, ch → x,
//              s between vowels → z, z → ts          (German, Austrian, Czech, Scandinavian, Slavic choirs)
//   french     c before e/i → s, g before e/i → zh, j → zh, qu → k, u → ü, a vowel + m/n at the
//              end of a syllable → a nasal vowel       (French choirs before the Solesmes reform)

export type LatinStyle = 'roman' | 'germanic' | 'french';

import type { VNote, Vowel } from './engine';

const VOWEL: Record<string, Vowel> = { a: 'a', e: 'e', i: 'i', o: 'o', u: 'u', y: 'i', ae: 'e', oe: 'e', au: 'a' };
const FRONT = /^(e|i|y|ae|oe)/;

export interface Syllable { onset: string; vowel: Vowel; coda: string; vowelOrth?: string }

/** Orthographic split of one Latin syllable. */
export function parseSyllable(sIn: string): Syllable {
  const s = sIn.toLowerCase().replace(/[^a-z]/g, '');
  let onset = '', rest = s;
  if (/^(qu|gu)/.test(s) && /[aeiouy]/.test(s.slice(2, 3))) { onset = s.slice(0, 2); rest = s.slice(2); }
  const m = rest.match(/^([^aeiouy]*)(ae|oe|au|[aeiouy])(.*)$/);
  if (!m) return { onset: s, vowel: 'a', coda: '' };
  return { onset: onset + m[1], vowel: VOWEL[m[2]] ?? 'a', coda: m[3], vowelOrth: m[2] };
}

/** Latin letters → VOX phonemes (consonants.ts alphabet). `vowelAfter` decides soft c/g. */
export function latinPhones(orth: string, vowelAfter: string | null, style: LatinStyle = 'roman'): string {
  let out = '';
  const s = orth.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    const softNext = nx === undefined && vowelAfter !== null && FRONT.test(vowelAfter);
    if (ch === 'q' && nx === 'u') { out += style === 'germanic' ? 'kv' : style === 'french' ? 'k' : 'kw'; i++; continue; }
    if (style === 'germanic') {
      if (ch === 'g' && nx === 'n') { out += 'gn'; i++; continue; }
      if (ch === 'c' && nx === 'h') { out += 'x'; i++; continue; }
      if (ch === 'c') { out += softNext ? 'ts' : 'k'; continue; }
      if (ch === 'g') { out += 'g'; continue; }
      if (ch === 'z') { out += 'ts'; continue; }
    } else if (style === 'french') {
      if (ch === 'c' && nx !== 'h') { out += softNext ? 's' : 'k'; continue; }
      if (ch === 'g' && nx !== 'n' && nx !== 'u') { out += softNext ? 'Z' : 'g'; continue; }
      if (ch === 'j') { out += 'Z'; continue; }
    }
    if (ch === 'g' && nx === 'u' && vowelAfter && i + 2 === s.length) { out += 'gw'; i++; continue; }
    if (ch === 'g' && nx === 'n') { out += 'J'; i++; continue; }
    if (ch === 'c' && nx === 'h') { out += 'k'; i++; continue; }
    if (ch === 'p' && nx === 'h') { out += 'f'; i++; continue; }
    if (ch === 't' && nx === 'h') { out += 't'; i++; continue; }
    if (ch === 'r' && nx === 'r') { out += 'R'; i++; continue; }
    if (ch === 'h') continue;
    if (ch === 'c') { out += softNext ? 'tS' : 'k'; continue; }
    if (ch === 'g') { out += softNext ? 'dZ' : 'g'; continue; }
    if (ch === 'x') { out += 'ks'; continue; }
    if (ch === 'z') { out += 'dz'; continue; }
    if (ch === 'j') { out += 'j'; continue; }
    if ('bdfklmnprstvw'.includes(ch)) out += ch;
  }
  return out;
}

/** Phonemes for a syllable in context: soft c/g, "ti" + vowel → tsi, au diphthong, rr. */
export function latinSyllable(raw: string, next?: string, prevCoda?: string, style: LatinStyle = 'roman'): { pre: string; v: Vowel; post: string; nas?: number } {
  const sy = parseSyllable(raw);
  const vo = sy.vowelOrth ?? 'a';
  // sc before a front vowel is one sound (S); handle it before letter mapping
  let pre = /^sc/.test(sy.onset) && FRONT.test(vo) && sy.onset.length === 2 ? (style === 'roman' ? 'S' : style === 'germanic' ? 'sts' : 's') : latinPhones(sy.onset, vo, style);
  const nextSy = next ? parseSyllable(next) : null;
  if (sy.onset === 't' && vo === 'i' && nextSy && nextSy.onset === '' && !/[stx]$/.test(prevCoda ?? '')) pre = style === 'french' ? 's' : 'ts';
  // germanic: a single s between vowels is voiced (mi-se-re-re)
  if (style === 'germanic' && pre === 's' && prevCoda === '' ) pre = 'z';
  let post = latinPhones(sy.coda, null, style);
  if (vo === 'au') post = 'w' + post;
  let v = sy.vowel, nas: number | undefined;
  if (style === 'french') {
    if (v === 'u') v = 'y';
    // a vowel + m/n closing the syllable is sung as a nasal vowel (Dominum, sanctus)
    if (/^[mn]/.test(post) && (!nextSy || nextSy.onset !== '')) { nas = 0.8; post = post.slice(1); }
  }
  // a coda r followed by an onset r is one trilled r (te-rra)
  if (post.endsWith('r') && nextSy && nextSy.onset.startsWith('r')) post = post.slice(0, -1) + 'R';
  return { pre, v, post, ...(nas ? { nas } : {}) };
}

/**
 * One line of a hymn. `syl` are syllables ("Ve","ni","Cre","a","tor"…), `pitch` one entry per
 * syllable: cents, or an array of cents for a neume (several notes on one syllable).
 * `dur` per syllable in seconds (or one number for all); the last syllable is held `last` s.
 * The vowel of each syllable lands on its beat; onsets are sung just before it, codas at its end.
 */
export function hymnLine(t0: number, syl: string[], pitch: (number | number[])[], dur: number | number[], last: number, a = 0.8, style: LatinStyle = 'roman'): { notes: VNote[]; end: number } {
  return sungLine(t0, syl, pitch, dur, last, a, (s, i) => latinSyllable(s, syl[i + 1], i > 0 ? parseSyllable(syl[i - 1]).coda : undefined, style));
}

// ── other sacred texts: a plain romanization written straight in VOX phonemes ─────────────────
// Lower-case letters as in English, with: sh→S zh→Z kh→x gh→G ch→tS j→dZ ng→N ny→J th→T dh→D,
// y before a vowel → j, ' → glottal stop, capital H → pharyngeal ḥ. Vowels a e i o u (ae, oe kept).
const RV: Record<string, Vowel> = { a: 'a', e: 'e', i: 'i', o: 'o', u: 'u', ae: 'ae', oe: 'oe', y: 'i' };
export function romanPhones(s: string): string {
  return s
    .replace(/sh/g, 'S').replace(/zh/g, 'Z').replace(/kh/g, 'x').replace(/gh/g, 'G').replace(/ch/g, 'tS')
    .replace(/ng/g, 'N').replace(/ny/g, 'J').replace(/th/g, 'T').replace(/dh/g, 'D').replace(/j/g, 'dZ')
    .replace(/y/g, 'j').replace(/c/g, 'k');
}
export function romanSyllable(raw: string): { pre: string; v: Vowel; post: string } {
  const m = raw.replace(/[^A-Za-z']/g, '').replace(/[A-GI-Z]/g, (ch) => ch.toLowerCase()).match(/^([^aeiou]*?)(ae|oe|[aeiou]|y(?![aeiou]))(.*)$/);
  if (!m) return { pre: romanPhones(raw), v: 'a', post: '' };
  return { pre: romanPhones(m[1]), v: RV[m[2]] ?? 'a', post: romanPhones(m[3]) };
}
export function chantLine(t0: number, syl: string[], pitch: (number | number[])[], dur: number | number[], last: number, a = 0.8): { notes: VNote[]; end: number } {
  return sungLine(t0, syl, pitch, dur, last, a, (s) => romanSyllable(s));
}

/** Latin word stress, for accents that weaken unstressed vowels. A word starts at a capitalized
 *  syllable (write "Sanctus Dominus" as San ctus Do mi nus). Two syllables: the first; more: the
 *  next-to-last if it is closed (ends in a consonant), else the one before it. Vowel length is not
 *  written, so a long open penult (al-le-LU-ia) is missed: mark it by capitalizing nothing else. */
export function latinStress(syl: string[]): { stress: number[]; wend: boolean[] } {
  const starts = syl.map((x, i) => i === 0 || /^[A-ZÀ-Ý]/.test(x));
  const stress = syl.map(() => 0), wend = syl.map((_, i) => i === syl.length - 1 || starts[i + 1]);
  for (let i = 0; i < syl.length;) {
    let j = i + 1; while (j < syl.length && !starts[j]) j++;
    const n = j - i;
    const pen = j - 2;
    stress[n === 1 ? i : n === 2 ? i : parseSyllable(syl[pen]).coda !== '' || (syl[pen + 1] && /^(.)/.test(syl[pen + 1].toLowerCase())) ? pen : j - 3] = 1;
    i = j;
  }
  return { stress, wend };
}

function sungLine(t0: number, syl: string[], pitch: (number | number[])[], dur: number | number[], last: number, a: number,
  phon: (s: string, i: number) => { pre: string; v: Vowel; post: string; nas?: number }): { notes: VNote[]; end: number } {
  const notes: VNote[] = [];
  const st = latinStress(syl);
  let t = t0;
  syl.forEach((raw, i) => {
    const { pre, v, post, nas } = phon(raw, i);
    const d = i === syl.length - 1 ? last : Array.isArray(dur) ? dur[i] ?? dur[dur.length - 1] : dur;
    const ps = ([] as number[]).concat(pitch[i]);
    ps.forEach((c, k) => {
      const nd = d / ps.length;
      notes.push({ t, d: nd, c, v, a, glide: k === 0 ? 0.07 : 0.09, pre: k === 0 && pre ? pre : undefined, post: k === ps.length - 1 && post ? post : undefined, ...(nas ? { nas } : {}), stress: st.stress[i], ...(st.wend[i] && k === ps.length - 1 ? { wend: true } : {}) });
      t += nd;
    });
  });
  return { notes, end: t };
}
