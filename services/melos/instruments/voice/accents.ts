// VOX accents: how a language shapes the sounds a singer makes. An accent rewrites the sung text
// (VNote.pre / post, in the consonants.ts alphabet plus IPA) and colours the vowels (VNote.fx, a
// diphthong in VNote.off, a nasal vowel in VNote.nas). It is about LANGUAGE and how it is taught
// and sung, never about a body: any singer card can take any accent.
//
// What each one changes is the textbook phonetics of the language's standard or most widely sung
// form (sources: the Handbook of the IPA, 1999; Ladefoged & Maddieson, "The Sounds of the World's
// Languages", 1996; for Latin, the national pronunciation guides choirs were trained from).
// Regional forms differ. Before a voice goes on air in a language, a native speaker should hear it
// (docs/endless-hour/voice-study.md §6, §8).
//
// `latin` is the Church Latin that language's choirs sing (latin.ts LatinStyle). `tradition` names
// singer types (voiceTypes.ts) the language's sacred or best-known singing is usually done in; the
// panel offers it, it is never forced.

import { VOWELS, type VNote, type Vowel } from './engine';
import type { LatinStyle } from './latin';

/** Where a phoneme sits in the sung line. */
export interface PhoneCtx {
  coda: boolean;            // closes a syllable (VNote.post) rather than opening one (pre)
  prev: string | null;      // the phoneme before it in the same cluster
  next: string | null;      // the phoneme after it in the same cluster
  vBefore: Vowel | null;    // the vowel sung just before (same breath), if any
  vAfter: Vowel | null;     // the vowel sung just after (same breath), if any
  between: boolean;         // a lone consonant between two vowels (b, d, g soften; t flaps)
  phraseStart: boolean;     // first sound after a breath
  phraseEnd: boolean;       // last sound before a breath
  nextOnset: string | null; // for a coda: the first phoneme of the next syllable, if sung on
}

export interface Accent {
  id: string;
  name: string;
  blurb: string;
  latin: LatinStyle;
  /** vowel colour: F1, F2, F3 multipliers per vowel */
  vowels?: Partial<Record<Vowel, [number, number, number]>>;
  /** diphthongs on notes long enough to hear them */
  off?: Partial<Record<Vowel, Vowel>>;
  /** vowel + m/n closing a syllable before a consonant or a breath → a nasal vowel */
  nasalCoda?: boolean;
  /** a doubled consonant across syllables is held (Italian, Arabic, Hindi) */
  geminate?: boolean;
  /** a vowel after a breath starts with a light glottal attack (German) */
  hardOnset?: boolean;
  /** rewrite one phoneme; return it unchanged (or '' to drop it) */
  phone?: (ch: string, x: PhoneCtx) => string;
  tradition?: { label: string; female: string; male: string };
}

// ── vowel systems ──
// Most of what makes an accent audible in singing is its vowels: which ones it has, which it opens
// or closes, and which it weakens when unstressed. The engine sings eight vowel shapes; these
// targets reshape them (adult male F1, F2, F3 in Hz; the woman's voice takes the same ratios).
// Values: Hillenbrand et al. 1995 (English), Ladefoged & Johnson "A Course in Phonetics" (cardinal
// and language vowels), rounded.
export const VQ: Record<string, { base: Vowel; f: [number, number, number] }> = {
  'ə': { base: 'e', f: [500, 1450, 2450] },   // the weak "uh" (English, German, Hindi short a, Portuguese)
  'ɪ': { base: 'i', f: [400, 1920, 2550] },   // "bit"
  'ɛ': { base: 'e', f: [600, 1750, 2500] },   // "bet", Italian open è
  'e:': { base: 'e', f: [400, 2050, 2600] },  // closed long e (German See, Italian é, Hindi e)
  'ɔ': { base: 'o', f: [620, 900, 2450] },    // open o
  'o:': { base: 'o', f: [420, 760, 2350] },   // closed long o
  'ʊ': { base: 'u', f: [440, 1020, 2240] },   // "book"
  'ɯ': { base: 'u', f: [320, 1350, 2300] },   // Japanese u, lips flat
  'ɐ': { base: 'a', f: [640, 1260, 2450] },   // Russian / Portuguese weak a
  'ɑ': { base: 'a', f: [750, 1000, 2450] },   // back a (English father, US lot)
  'ä': { base: 'a', f: [760, 1320, 2500] },   // central a (Italian, Spanish, Swahili)
  'a+': { base: 'a', f: [700, 1560, 2500] },  // front a (Arabic next to plain consonants)
  'ɚ': { base: 'e', f: [500, 1350, 1650] },   // American "er": the r inside the vowel
  'œ': { base: 'oe', f: [520, 1450, 2300] },  // French weak e
  'ɨ': { base: 'i', f: [320, 1600, 2400] },
};
/** a vowel or vowel token as the engine's vowel plus formant multipliers */
export function vowelToken(tok: string): { v: Vowel; fx?: [number, number, number] } {
  const q = VQ[tok];
  if (!q) return { v: (tok in VOWELS ? tok : 'a') as Vowel };
  const b = VOWELS[q.base];
  return { v: q.base, fx: [q.f[0] / b[0], q.f[1] / b[1], q.f[2] / b[2]] };
}

export interface VowelCtx {
  stressed: boolean | null; // null: not known (a held key, no text)
  closed: boolean;          // a consonant closes the syllable
  wordEnd: boolean;
  soft: boolean;            // after a palatalized consonant (Russian)
  beforeR: boolean;         // an r closes the syllable
}
/** Each language's vowel rules: return a VQ token (or an engine vowel) to sing instead. */
const unstr = (x: VowelCtx) => x.stressed === false;
export const VOWEL_RULES: Record<string, (v: Vowel, x: VowelCtx) => string | undefined> = {
  it: (v, x) => (v === 'a' ? 'ä' : x.stressed && x.closed ? ({ e: 'ɛ', o: 'ɔ' } as Record<string, string>)[v] : ({ e: 'e:', o: 'o:' } as Record<string, string>)[v]),
  es: (v) => (v === 'a' ? 'ä' : undefined),
  pt: (v, x) => {
    if (unstr(x) && x.wordEnd) return ({ o: 'ʊ', e: 'ɪ', a: 'ɐ' } as Record<string, string>)[v];
    if (unstr(x) && v === 'a') return 'ɐ';
    if (x.stressed && x.closed) return ({ e: 'ɛ', o: 'ɔ' } as Record<string, string>)[v];
    return v === 'a' ? 'ä' : undefined;
  },
  fr: (v, x) => {
    if (unstr(x) && x.wordEnd && v === 'e') return 'œ';
    if (x.closed) return ({ e: 'ɛ', o: 'ɔ', a: 'ä' } as Record<string, string>)[v];
    return v === 'a' ? 'ä' : undefined;
  },
  de: (v, x) => {
    if (unstr(x) && x.wordEnd && v === 'e') return 'ə';
    if (x.closed) return ({ i: 'ɪ', e: 'ɛ', o: 'ɔ', u: 'ʊ', a: 'ä' } as Record<string, string>)[v];
    return ({ e: 'e:', o: 'o:', a: 'ä' } as Record<string, string>)[v];
  },
  'en-us': (v, x) => {
    if (x.beforeR) return 'ɚ';
    if (unstr(x)) return v === 'i' ? 'ɪ' : 'ə';
    if (x.closed) return ({ i: 'ɪ', e: 'ɛ', u: 'ʊ', o: 'ɑ', a: 'ɑ' } as Record<string, string>)[v];
    return v === 'a' ? 'ɑ' : undefined;
  },
  'en-gb': (v, x) => {
    if (unstr(x)) return v === 'i' ? 'ɪ' : 'ə';
    if (x.closed) return ({ i: 'ɪ', e: 'ɛ', u: 'ʊ', o: 'ɔ', a: 'ɑ' } as Record<string, string>)[v];
    return v === 'a' ? 'ɑ' : undefined;
  },
  ru: (v, x) => {
    // akanye: an unstressed o is said as a; after a soft consonant a, e and o close toward i
    if (unstr(x)) return x.soft ? ({ a: 'ɪ', e: 'ɪ', o: 'ɪ' } as Record<string, string>)[v] : ({ o: 'ɐ', a: 'ɐ', e: 'ɪ' } as Record<string, string>)[v];
    if (x.soft && v === 'a') return 'a+';
    return undefined;
  },
  el: (v) => (v === 'a' ? 'ä' : undefined),
  ar: (v) => ({ e: 'ɪ', o: 'ʊ', a: 'a+' } as Record<string, string>)[v],
  hi: (v, x) => (unstr(x) && v === 'a' ? 'ə' : ({ e: 'e:', o: 'o:', a: 'ä' } as Record<string, string>)[v]),
  ja: (v) => (v === 'u' ? 'ɯ' : v === 'a' ? 'ä' : undefined),
  sw: (v) => (v === 'a' ? 'ä' : undefined),
};
/** The whole voice's articulatory setting: where the language holds the tongue and lips at rest
 *  (F1, F2, F3 multipliers on every vowel) and how much of the nose stays open. */
export const SETTING: Record<string, { f: [number, number, number]; nas?: number }> = {
  it: { f: [1, 1.03, 1.02] },
  es: { f: [1, 1.02, 1] },
  pt: { f: [1, 0.98, 1], nas: 0.12 },
  fr: { f: [1, 0.95, 0.96], nas: 0.08 },      // lips forward and rounded
  de: { f: [1, 0.98, 1] },
  'en-us': { f: [1, 0.98, 0.93] },            // the bunched r colours everything
  'en-gb': { f: [1, 1, 0.99] },
  ru: { f: [1.02, 0.93, 0.98] },              // tongue back: the "dark" Russian sound
  el: { f: [1, 1.02, 1] },
  ar: { f: [1.05, 0.96, 1] },                 // pharynx narrowed
  hi: { f: [1, 1.01, 1] },
  ja: { f: [0.98, 1.03, 1] },                 // lips spread, little jaw
  sw: { f: [1, 1.02, 1] },
};

const DENT = '̪';
const FRONTV = new Set<Vowel>(['i', 'e', 'ae', 'y', 'oe']);
const VOICED_TO_VOICELESS: Record<string, string> = { b: 'p', d: 't', g: 'k', v: 'f', z: 's', Z: 'S', D: 'T', G: 'x' };
const isStop = (ch: string) => 'ptk'.includes(ch);
/** the next sound is the vowel, or a liquid before it (aspiration carries through: "play", "Preis") */
const beforeVowel = (x: PhoneCtx) => !x.next || 'lrRjwɹʁ'.includes(x.next);
/** dental t d n l, unless they start an affricate (tS, dZ) */
const dental = (ch: string, x: PhoneCtx) => ('tdnl'.includes(ch) && x.next !== 'S' && x.next !== 'Z' ? ch + DENT : ch);
const unasp = (ch: string) => (isStop(ch) ? ch + '˭' : ch);
const devoiceFinal = (ch: string, x: PhoneCtx) => (x.coda && x.phraseEnd && VOICED_TO_VOICELESS[ch] ? VOICED_TO_VOICELESS[ch] : ch);

export const ACCENTS: Accent[] = [
  {
    id: 'neutral', name: 'Neutral', latin: 'roman',
    blurb: 'The plain VOX sounds: pure vowels, light consonants. A starting point, not a language.',
  },
  {
    id: 'it', name: 'Italian', latin: 'roman', geminate: true,
    blurb: 'Pure, open vowels; dental t, d, n, l; no puff after p, t, k; tapped and rolled r; doubled consonants held.',
    vowels: { e: [0.93, 1.02, 1], o: [0.93, 0.96, 1] },
    phone: (ch, x) => unasp(dental(ch, x)),
    tradition: { label: 'Bel canto', female: 'BEL_CANTO_F', male: 'TENOR_BRIGHT' },
  },
  {
    id: 'es', name: 'Spanish', latin: 'roman',
    blurb: 'Five pure vowels; dental t, d; soft b, d, g between vowels; tapped r, rolled at the start.',
    phone: (ch, x) => {
      if (ch === 'v') ch = 'b';
      if (x.between && ch === 'b') return 'β';
      if (x.between && ch === 'd') return 'D';
      if (x.between && ch === 'g') return 'G';
      if (ch === 'r' && (x.phraseStart || (x.prev && 'nls'.includes(x.prev)))) return 'R';
      if (ch === 'd' && x.coda) return 'D';
      return unasp(dental(ch, x));
    },
    tradition: { label: 'Cante (flamenco)', female: 'CANTE_F', male: 'CANTE_M' },
  },
  {
    id: 'pt', name: 'Portuguese (Brazil)', latin: 'roman', nasalCoda: true,
    blurb: 'Nasal vowels before m and n; t and d turn to ch and j before i; l at the end becomes w; strong r breathed.',
    phone: (ch, x) => {
      if ((ch === 't' || ch === 'd') && !x.coda && x.vAfter === 'i' && !x.next) return ch === 't' ? 'tS' : 'dZ';
      if (ch === 'l' && x.coda) return 'w';
      if (ch === 'R' || (ch === 'r' && (x.phraseStart || x.coda))) return 'h'; // "Senhor" ends breathed
      return unasp(dental(ch, x));
    },
    tradition: { label: 'Fado', female: 'FADO_F', male: 'CHANT_BARITONE' },
  },
  {
    id: 'fr', name: 'French', latin: 'french', nasalCoda: true,
    blurb: 'Uvular r at the back of the throat; nasal vowels; no puff after p, t, k; dental t, d; rounded vowels pushed forward.',
    vowels: { u: [0.95, 0.9, 1], o: [0.92, 0.94, 1], y: [1, 0.98, 1] },
    phone: (ch, x) => (ch === 'r' || ch === 'R' ? 'ʁ' : unasp(dental(ch, x))),
    tradition: { label: 'Gregorian (Solesmes)', female: 'SOPRANO_SACRED', male: 'CHANT_BARITONE' },
  },
  {
    id: 'de', name: 'German', latin: 'germanic', hardOnset: true,
    blurb: 'Breathy p, t, k; final b, d, g hardened; uvular r, softened to a vowel at a syllable end; closed long e and o.',
    vowels: { e: [0.88, 1.05, 1.03], o: [0.9, 0.92, 1] },
    phone: (ch, x) => {
      if (ch === 'r' || ch === 'R') return x.coda && x.vBefore ? '' : 'ʁ';
      ch = devoiceFinal(ch, x);
      if (ch === 's' && !x.coda && !x.next && !x.prev) return 'z'; // s before a vowel is voiced (Sanctus → zanktus)
      if (isStop(ch) && !x.coda && beforeVowel(x)) return ch + 'ʰ';
      return ch;
    },
    tradition: { label: 'Chorale and Lied', female: 'SOPRANO_SACRED', male: 'CHANT_BARITONE' },
  },
  {
    id: 'en-us', name: 'English (American)', latin: 'roman',
    blurb: 'The American r (tongue bunched, lips rounded); breathy p, t, k; t between vowels tapped; dark l; "ay" and "oh" glide.',
    vowels: { u: [1, 1.22, 1], o: [1, 1.06, 1] },
    off: { e: 'i', o: 'u' },
    phone: (ch, x) => {
      if (ch === 'r' || ch === 'R') return 'ɹ';
      if (ch === 'l' && x.coda) return 'lˠ';
      if (isStop(ch) && !x.coda && beforeVowel(x) && x.prev !== 's') return ch + 'ʰ';
      return ch;
    },
    tradition: { label: 'Gospel', female: 'ALTO_CHEST', male: 'AFRICAN_CHEST' },
  },
  {
    id: 'en-gb', name: 'English (British choral)', latin: 'roman',
    blurb: 'No r after a vowel; breathy p, t, k; dark l at the end; "ay" and "oh" glide, the oh fronted.',
    vowels: { o: [1, 1.12, 1], u: [1, 1.1, 1] },
    off: { e: 'i', o: 'u' },
    phone: (ch, x) => {
      if (ch === 'r' || ch === 'R') return x.coda && x.vBefore ? '' : 'ɹ';
      if (ch === 'l' && x.coda) return 'lˠ';
      if (isStop(ch) && !x.coda && beforeVowel(x) && x.prev !== 's') return ch + 'ʰ';
      return ch;
    },
    tradition: { label: 'Cathedral choir', female: 'YOUNG_F', male: 'CHANT_BARITONE' },
  },
  {
    id: 'ru', name: 'Russian / Church Slavonic', latin: 'germanic',
    blurb: 'Consonants softened before e and i, hard and dark elsewhere; rolled r; no puff after p, t, k; final consonants hardened.',
    phone: (ch, x) => {
      ch = devoiceFinal(ch, x);
      const soft = !x.coda && !x.next && x.vAfter !== null && FRONTV.has(x.vAfter);
      if (ch === 'r') ch = x.coda ? 'r' : 'R';
      if (soft && 'tdnlszmpbvR'.includes(ch)) return unasp(ch === 'R' ? 'r' : ch) + 'ʲ';
      if (ch === 'l') return 'lˠ';
      return unasp(ch);
    },
    tradition: { label: 'Orthodox choir', female: 'SOPRANO_SACRED', male: 'ORTHODOX_BASS' },
  },
  {
    id: 'el', name: 'Greek', latin: 'roman',
    blurb: 'Five pure vowels; dental t, d; tapped r; no h (it becomes the throat sound kh); g softened.',
    phone: (ch, x) => {
      if (ch === 'h') return 'x';
      if (ch === 'g' && !x.next) return x.vAfter && FRONTV.has(x.vAfter) ? 'j' : 'G';
      if (ch === 'R') return 'r';
      return unasp(dental(ch, x));
    },
    tradition: { label: 'Byzantine chant', female: 'BALKAN_BRIGHT', male: 'MAQAM_NASAL' },
  },
  {
    id: 'ar', name: 'Arabic', latin: 'roman', geminate: true, hardOnset: true,
    blurb: 'Three-vowel ear (e closer to i, o to u); rolled r; dental t, d; p becomes b, v becomes f; doubled consonants held.',
    vowels: { e: [0.82, 1.06, 1], o: [0.84, 0.95, 1] },
    phone: (ch, x) => {
      if (ch === 'p') return 'b';
      if (ch === 'v') return 'f';
      if (ch === 'r') return 'R';
      return dental(ch, x);
    },
    tradition: { label: 'Tarab', female: 'TARAB', male: 'MAQAM_NASAL' },
  },
  {
    id: 'hi', name: 'Hindi / Urdu', latin: 'roman', geminate: true,
    blurb: 'Dental t, d; plain p, t, k with no puff; v and w the same soft sound; tapped r; closed e and o.',
    vowels: { e: [0.9, 1.03, 1], o: [0.9, 0.95, 1] },
    phone: (ch, x) => {
      if (ch === 'v' || ch === 'w') return 'ʋ';
      if (ch === 'R') return 'r';
      return unasp(dental(ch, x));
    },
    tradition: { label: 'Hindustani', female: 'HINDUSTANI_F', male: 'HINDUSTANI_M' },
  },
  {
    id: 'ja', name: 'Japanese', latin: 'roman',
    blurb: 'Five vowels, the u unrounded; one r (a light tap) for r and l; s, t, h change before i and u.',
    vowels: { u: [1.05, 1.35, 1] },
    phone: (ch, x) => {
      if (ch === 'l' || ch === 'R') return 'r';
      if (ch === 'v') return 'b';
      if (ch === 'f') return 'ɸ';
      if (!x.coda && !x.next && x.vAfter === 'i') { if (ch === 's') return 'ɕ'; if (ch === 't') return 'tɕ'; if (ch === 'h') return 'ç'; }
      if (!x.coda && !x.next && x.vAfter === 'u') { if (ch === 't') return 'ts'; if (ch === 'h') return 'ɸ'; }
      return ch;
    },
  },
  {
    id: 'sw', name: 'Swahili', latin: 'roman',
    blurb: 'Five pure vowels; tapped r; no puff after p, t, k; m and n run straight into b, d, g.',
    phone: (ch, x) => {
      if (ch === 'R') return 'r';
      if ((ch === 'm' || ch === 'n' || ch === 'N') && x.coda && x.nextOnset !== null && 'bdg'.includes(x.nextOnset)) return ch + '̆';
      return unasp(ch);
    },
    tradition: { label: 'Church choir', female: 'ALTO_CHEST', male: 'AFRICAN_CHEST' },
  },
];

export const ACCENT_BY_ID: Record<string, Accent> = Object.fromEntries(ACCENTS.map((a) => [a.id, a]));

/** Split a cluster into phonemes, keeping the IPA marks with the phoneme they change. */
export function splitPhones(cluster: string): string[] {
  const out: string[] = [];
  for (const ch of cluster) {
    if (/[ʰ˭ʱˠʲˤː̪̥̆]/u.test(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

const BREATH_GAP = 0.15; // seconds of silence that count as a breath

/** The line as this accent sings it. Notes are copied, never changed in place. */
export function accentNotes(notesIn: VNote[], id: string | undefined, longNote = 0.3): VNote[] {
  const acc = id ? ACCENT_BY_ID[id] : undefined;
  if (!acc || acc.id === 'neutral') return notesIn;
  const notes = notesIn.map((n) => ({ ...n })).sort((a, b) => a.t - b.t);
  const joined = (i: number) => i > 0 && notes[i].t - (notes[i - 1].t + notes[i - 1].d) < BREATH_GAP;

  // doubled consonants: a coda and the next onset on the same sound become one long consonant
  if (acc.geminate) {
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1], b = notes[i];
      if (!joined(i) || !a.post || !b.pre) continue;
      const pa = splitPhones(a.post), pb = splitPhones(b.pre);
      if (pa[pa.length - 1] === pb[0] && pb[0] !== 'R') { a.post = pa.slice(0, -1).join(''); b.pre = pb[0] + 'ː' + pb.slice(1).join(''); }
    }
  }

  const rewrite = (cluster: string, coda: boolean, i: number): string => {
    const n = notes[i];
    const ph = splitPhones(cluster);
    const prevN = joined(i) ? notes[i - 1] : null;
    const nextN = i + 1 < notes.length && joined(i + 1) ? notes[i + 1] : null;
    const vBefore = coda ? (n.v ?? null) : prevN ? (prevN.v ?? null) : null;
    const vAfter = coda ? (nextN ? nextN.v ?? null : null) : (n.v ?? null);
    const lone = ph.length === 1 && (coda ? !!nextN && !nextN.pre : !!prevN && !prevN.post);
    return ph.map((p, k) => {
      const base = p[0], marks = p.slice(1);
      if (!acc.phone) return p;
      const x: PhoneCtx = {
        coda, prev: ph[k - 1]?.[0] ?? null, next: ph[k + 1]?.[0] ?? null, vBefore, vAfter,
        between: lone && vBefore !== null && vAfter !== null,
        phraseStart: !coda && !prevN && k === 0,
        phraseEnd: coda && !nextN && k === ph.length - 1,
        nextOnset: coda && nextN?.pre ? nextN.pre[0] : null,
      };
      return acc.phone(base, x) + marks;
    }).join('');
  };

  notes.forEach((n, i) => {
    const v = n.v;
    const closed = !!n.post; // before any r is dropped: "ter" stays a closed syllable
    const beforeR = !!n.post && /^[rRɹʁ]/u.test(n.post);
    if (n.pre) n.pre = rewrite(n.pre, false, i) || undefined;
    if (n.post) n.post = rewrite(n.post, true, i) || undefined;
    // the vowel the language sings here (a vowel token written in the text wins)
    const rule = VOWEL_RULES[acc.id];
    let ruled = !!n.fx;
    if (v && rule && !n.fx) {
      const tok = rule(v, { stressed: n.stress === undefined ? null : n.stress > 0, closed, wordEnd: !!n.wend, soft: /ʲ/u.test(n.pre ?? ''), beforeR });
      if (tok && tok !== v) { const q = vowelToken(tok); n.v = q.v; if (q.fx) n.fx = q.fx; ruled = true; }
    }
    if (acc.nasalCoda && n.post && /^[mnN]/.test(n.post) && !n.post.startsWith('m̆')) {
      const nextN = i + 1 < notes.length && joined(i + 1) ? notes[i + 1] : null;
      if (!nextN || nextN.pre) { n.nas = Math.max(n.nas ?? 0, 0.8); n.post = n.post.slice(1).replace(/^[̪˭]+/u, '') || undefined; }
    }
    if (v && !ruled && acc.vowels?.[v]) n.fx = acc.vowels[v];
    const set = SETTING[acc.id];
    if (set) {
      const f = n.fx ?? [1, 1, 1];
      n.fx = [f[0] * set.f[0], f[1] * set.f[1], f[2] * set.f[2]];
      if (set.nas) n.nas = Math.max(n.nas ?? 0, set.nas);
    }
    // diphthongs live in open syllables ("day", "go"), not before a closing consonant ("bet")
    if (v && !ruled && acc.off?.[v] && n.d >= longNote && !closed) n.off = acc.off[v];
    if (acc.hardOnset && !n.pre && !joined(i)) n.onset = n.onset ?? 'hard';
  });
  return notes;
}

/** Vowel colour for the live voice (no text there, only the vowel). */
export function accentVowel(id: string | undefined, v: Vowel): { fx?: [number, number, number]; off?: Vowel } {
  const acc = id ? ACCENT_BY_ID[id] : undefined;
  if (!acc) return {};
  // a held key: a stressed open syllable
  const tok = VOWEL_RULES[acc.id]?.(v, { stressed: true, closed: false, wordEnd: false, soft: false, beforeR: false });
  const q = tok && tok !== v ? vowelToken(tok) : null;
  // keep the key's vowel (the throat prefit is per vowel): fold the token into multipliers
  let fx: [number, number, number] = acc.vowels?.[v] ?? [1, 1, 1];
  if (q) { const b = VOWELS[v], t = VOWELS[q.v]; fx = [0, 1, 2].map((k) => (t[k] * (q.fx?.[k] ?? 1)) / b[k]) as [number, number, number]; }
  const set = SETTING[acc.id];
  if (set) fx = [fx[0] * set.f[0], fx[1] * set.f[1], fx[2] * set.f[2]];
  return { fx, off: q ? undefined : acc.off?.[v] };
}
