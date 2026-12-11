// One sung line per accent, in the language itself: the opening of the Sanctus ("Holy, holy, holy
// Lord") as that language's churches sing it. A language's accent is clearest in its own words; in
// Latin choirs aim for one shared sound. These are the standard liturgical translations.
//
// Written broadly phonetically, so the line does not depend on spelling rules: words are separated
// by spaces, syllables by "-", and each syllable is onset.vowel.coda, the last dot optional (onset and coda in the
// consonants.ts alphabet, IPA marks allowed). A leading ' marks the stressed syllable. The vowel is
// an engine vowel (a e i o u y oe ae m) or a token from accents.ts VQ (ə ɪ ɛ ɔ ʊ ɯ ɐ ɑ ...), with
// ~ for a nasal vowel and >x for a glide onto x ("a>i"). A leading ! keeps a plain vowel as written
// (no accent vowel rule).

import type { Ornament, VNote, Vowel } from './engine';
import { accentNotes, vowelToken } from './accents';

export interface AccentLine { id: string; text: string; sung: string }

export const ACCENT_LINES: AccentLine[] = [
  { id: 'it', text: 'Santo, santo, santo Dio dell’universo', sung: "'s.a.n-t.o 's.a.n-t.o 's.a.n-t.o 'd.i.-.o d.e.l-l.u.-n.i.-'v.ɛ.r-s.o" },
  { id: 'es', text: 'Santo, santo, santo es el Señor', sung: "'s.a.n-t.o 's.a.n-t.o 's.a.n-t.o .e.s .e.l s.e.-'J.o.r" },
  { id: 'pt', text: 'Santo, santo, santo é o Senhor', sung: "'s.a.n-t.o 's.a.n-t.o 's.a.n-t.o '.ɛ. .o. s.e.-'J.ɔ.r" },
  { id: 'fr', text: 'Saint, saint, saint le Seigneur', sung: "'s.ɛ~. 's.ɛ~. 's.ɛ~. l.œ. s.ɛ.-'J.œ.r" },
  { id: 'de', text: 'Heilig, heilig, heilig ist der Herr', sung: "'h.a>i.-l.ɪ.ç 'h.a>i.-l.ɪ.ç 'h.a>i.-l.ɪ.ç .ɪ.st d.e.r 'h.ɛ.r" },
  { id: 'en-us', text: 'Holy, holy, holy, Lord God almighty', sung: "'h.o>u.-l.i. 'h.o>u.-l.i. 'h.o>u.-l.i. 'l.ɔ.rd 'g.ɑ.d .ɑ.l-'m.a>i.-t.i." },
  { id: 'en-gb', text: 'Holy, holy, holy, Lord God almighty', sung: "'h.ə>u.-l.i. 'h.ə>u.-l.i. 'h.ə>u.-l.i. 'l.ɔ.rd 'g.ɔ.d .ɔ.l-'m.a>i.-t.i." },
  { id: 'ru', text: 'Свят, свят, свят Господь Саваоф (Svyat, svyat, svyat Gospod Savaof)', sung: "'svʲ.a.t 'svʲ.a.t 'svʲ.a.t g.!o.-'sp.o.tʲ s.!a.-v.!a.-'.o.f" },
  { id: 'el', text: 'Άγιος, άγιος, άγιος Κύριος Σαβαώθ (Agios, agios, agios Kyrios Savaoth)', sung: "'.a.-j.o.s '.a.-j.o.s '.a.-j.o.s 'k.i.-r.i.-.o.s s.a.-v.a.-'.o.T" },
  { id: 'ar', text: 'قدوس قدوس قدوس الرب (Quddus, quddus, quddus ar-Rabb)', sung: "q.u.d-'d.u.s q.u.d-'d.u.s q.u.d-'d.u.s .a.r-'r.a.b" },
  { id: 'hi', text: 'पवित्र, पवित्र, पवित्र प्रभु (Pavitra, pavitra, pavitra Prabhu)', sung: "p.a.-'v.ɪ.t-r.a p.a.-'v.ɪ.t-r.a p.a.-'v.ɪ.t-r.a 'pr.ə.-bʱ.u." },
  { id: 'ja', text: '聖なるかな、聖なるかな、聖なるかな (Sei naru kana)', sung: "s.e.-.e. n.a.-r.u. k.a.-n.a. s.e.-.e. n.a.-r.u. k.a.-n.a. s.e.-.e. n.a.-r.u. k.a.-n.a." },
  { id: 'sw', text: 'Mtakatifu, mtakatifu, mtakatifu Bwana', sung: ".m. t.a.-k.a.-'t.i.-f.u. .m. t.a.-k.a.-'t.i.-f.u. .m. t.a.-k.a.-'t.i.-f.u. 'bw.a.-n.a." },
];

interface Syl { pre: string; v: Vowel; fx?: [number, number, number]; off?: Vowel; nas?: number; post: string; stress: number; wend: boolean }

/** Parse a line's sung transcription into syllables. */
export function parseSung(sung: string): Syl[] {
  const out: Syl[] = [];
  for (const word of sung.trim().split(/\s+/)) {
    const syls = word.split('-');
    syls.forEach((raw, k) => {
      let s = raw, stress = 0;
      if (s.startsWith("'")) { stress = 1; s = s.slice(1); }
      const parts = s.split('.');
      if (parts.length === 2) parts.push(''); // no coda: "t.o"
      if (parts.length !== 3) throw new Error(`bad syllable "${raw}" in "${word}"`);
      const [pre, , post] = parts;
      let vt = parts[1];
      let keep = false, nas: number | undefined, off: Vowel | undefined;
      if (vt.startsWith('!')) { keep = true; vt = vt.slice(1); }
      if (vt.endsWith('~')) { nas = 0.85; vt = vt.slice(0, -1); }
      const g = vt.indexOf('>');
      if (g > 0) { off = vt.slice(g + 1) as Vowel; vt = vt.slice(0, g); }
      const q = vowelToken(vt);
      out.push({ pre, v: q.v, fx: q.fx ?? (keep ? [1, 1, 1] : undefined), off, nas, post, stress, wend: k === syls.length - 1 });
    });
  }
  return out;
}

/** How a language's own singers set its words to a tune. With one shared melody and rhythm all the
 *  languages sounded alike (heard 12-10): sung, the tune and the rhythm carry a language as much as
 *  its vowels do. So each line gets its own rhythm class (stress-timed English, German and Russian
 *  hold stressed syllables long and hurry the rest; Italian, Spanish, French, Greek and Swahili give
 *  syllables near-equal time; Japanese gives each mora one even beat) and the scale, contour and
 *  ornaments of the tradition its sacred or best-known singing lives in (accents.ts `tradition`). */
export interface LineIdiom {
  /** the scale, cents above the tonic (quarter tones allowed) */
  mode: number[];
  /** shift of the whole line, cents (a low Orthodox line, a dark fado) */
  key?: number;
  /** seconds for an unstressed syllable */
  beat: number;
  /** a stressed syllable's length as a multiple of `beat`: the rhythm class */
  stressX: number;
  /** arch: rise to the middle and home; fall: start high and step down; recite: intone on a
   *  reciting note with a rising start and a falling cadence; motif: every word on one small figure */
  shape: 'arch' | 'fall' | 'recite' | 'motif';
  /** highest scale degree the contour reaches (arch, fall), the reciting degree (recite), or the figure (motif) */
  span: number;
  motif?: number[];
  /** a stressed syllable steps up this many degrees */
  lift?: number;
  /** portamento into each note, seconds */
  glide?: number;
  /** ornaments on stressed notes, and on the last note */
  orn?: Ornament[];
  lastOrn?: Ornament[];
  /** a run (scale steps from the note) sung on the closing vowel before it holds */
  melisma?: number[];
  /** register of the line, 0 chest … 1 head; style of the notes */
  reg?: number;
  style?: VNote['style'];
}

const MAJOR = [0, 200, 400, 500, 700, 900, 1100];

export const LINE_IDIOMS: Record<string, LineIdiom> = {
  // bel canto: a wide arch, long stressed vowels on the vibrato, a turn before the close
  it: { mode: MAJOR, beat: 0.42, stressX: 1.7, shape: 'arch', span: 4, lift: 1, glide: 0.1, melisma: [1, 0, -1, 0] },
  // cante: Phrygian, pressed, falling from the cry, a run on the last stressed vowel
  es: { mode: [0, 100, 400, 500, 700, 800, 1000], beat: 0.36, stressX: 1.5, shape: 'fall', span: 5, glide: 0.07,
    orn: [{ k: 'scoop', c: 60, d: 0.08 }], melisma: [1, 2, 1, 0, 1, 0], lastOrn: [{ k: 'shake', rate: 7, ext: 35 }] },
  // fado: minor, slow, the sob (a fall) at the end of each word
  pt: { mode: [0, 200, 300, 500, 700, 800, 1000], key: -200, beat: 0.5, stressX: 1.5, shape: 'arch', span: 4, lift: 1, glide: 0.12,
    lastOrn: [{ k: 'fall', c: 80, d: 0.25 }], melisma: [1, 0] },
  // Gregorian: Dorian, light even syllables on a reciting note, a two-note neume on the stresses
  fr: { mode: [0, 200, 300, 500, 700, 900, 1000], beat: 0.34, stressX: 1.25, shape: 'recite', span: 3, lift: 1, glide: 0.05, melisma: [-1, 0] },
  // chorale: one firm note per syllable, a stepwise fall, a held close
  de: { mode: MAJOR, beat: 0.4, stressX: 1.7, shape: 'fall', span: 4, glide: 0.03, style: 'tenuto' },
  // gospel: pentatonic with the blue third, swung long stresses, scoops, a run on the close
  'en-us': { mode: [0, 200, 300, 400, 700, 900], beat: 0.3, stressX: 2.0, shape: 'arch', span: 4, lift: 1, glide: 0.08,
    orn: [{ k: 'scoop', c: 120, d: 0.12 }], melisma: [2, 1, 0, -1, 0] },
  // cathedral choir: plain major, strong stress-timing, no ornament
  'en-gb': { mode: MAJOR, beat: 0.32, stressX: 2.0, shape: 'arch', span: 4, lift: 1, glide: 0.06 },
  // Orthodox: low minor, slow, narrow, intoned
  ru: { mode: [0, 200, 300, 500, 700, 800, 1000], key: -500, beat: 0.45, stressX: 1.8, shape: 'recite', span: 2, lift: 1, glide: 0.08 },
  // Byzantine: a chromatic mode, kampita on the stresses, a melisma on the last stressed vowel
  el: { mode: [0, 120, 400, 500, 700, 820, 1000], beat: 0.38, stressX: 1.5, shape: 'arch', span: 3, lift: 1, glide: 0.08,
    orn: [{ k: 'kampita', rate: 5.5, ext: 30, delay: 0.15 }], melisma: [1, 2, 1, 0, -1, 0] },
  // maqam Rast: three-quarter-tone third and seventh, long vowels long, a tahrir run on the close
  ar: { mode: [0, 200, 350, 500, 700, 900, 1050], beat: 0.36, stressX: 1.8, shape: 'arch', span: 4, lift: 1, glide: 0.1,
    melisma: [1, 2, 1, 2, 1, 0, -1, 0], lastOrn: [{ k: 'shake', rate: 6.5, ext: 40 }] },
  // Hindustani (Yaman): slow meend between notes, andolan on the stresses, a slide home
  hi: { mode: [0, 200, 400, 600, 700, 900, 1100], beat: 0.44, stressX: 1.7, shape: 'arch', span: 4, lift: 1, glide: 0.22,
    orn: [{ k: 'andolan', rate: 1.2, ext: 25 }], melisma: [2, 1, 0], lastOrn: [{ k: 'scoop', c: 200, d: 0.3 }] },
  // Japanese: the yo scale, one even beat per mora, no stress lengthening
  ja: { mode: [0, 200, 500, 700, 900], beat: 0.3, stressX: 1, shape: 'motif', span: 0, motif: [2, 3, 2, 1, 2, 2], glide: 0.04 },
  // Swahili church: pentatonic, bright, a repeated call figure on each word, penult stressed
  sw: { mode: [0, 200, 400, 700, 900], beat: 0.3, stressX: 1.6, shape: 'motif', span: 0, motif: [0, 1, 2, 3, 2], glide: 0.05, style: 'accent' },
};

const DEFAULT_IDIOM: LineIdiom = { mode: MAJOR, beat: 0.46, stressX: 1.55, shape: 'arch', span: 3, lift: 1, glide: 0.09 };

/** The line as that language's singers would sing it: the idiom's rhythm, scale, contour and
 *  ornaments. Then the accent's consonant and vowel rules, then any run on the last stressed vowel. */
export function accentLineNotes(line: AccentLine, t0 = 0.35, a = 0.8): { notes: VNote[]; end: number } {
  const id = LINE_IDIOMS[line.id] ?? DEFAULT_IDIOM;
  const syl = parseSung(line.sung);
  const L = id.mode.length;
  const cents = (deg: number) => id.mode[((deg % L) + L) % L] + 1200 * Math.floor(deg / L) + (id.key ?? 0);
  // word index of each syllable, and each syllable's place in its word
  const word: number[] = [], inWord: number[] = []; let w = 0, k = 0;
  syl.forEach((x) => { word.push(w); inWord.push(k++); if (x.wend) { w++; k = 0; } });
  const nW = w;
  const notes: VNote[] = [];
  let t = t0;
  syl.forEach((x, i) => {
    const wi = word[i], pos = nW > 1 ? wi / (nW - 1) : 0;
    const lastWord = wi === nW - 1, last = i === syl.length - 1;
    let deg: number;
    if (id.shape === 'fall') deg = lastWord ? (last ? 0 : 1) : Math.round(id.span * (1 - pos));
    else if (id.shape === 'recite') deg = wi === 0 ? Math.min(id.span, inWord[i]) : lastWord ? (last ? 0 : id.span - 1) : id.span;
    else if (id.shape === 'motif') { const m = id.motif ?? [0]; deg = lastWord && last ? 0 : m[inWord[i] % m.length]; }
    else deg = lastWord ? (last ? 0 : 1) : Math.round(id.span * Math.sin(Math.PI * Math.min(pos, 0.92)));
    if (x.stress && !last) deg += id.lift ?? 0;
    const slow = lastWord ? 1.25 : 1;
    const d = last ? 2.0 : id.beat * (x.stress ? id.stressX : 1) * slow + (x.wend ? 0.06 : 0);
    const amp = a * (0.86 + 0.14 * Math.sin(Math.PI * (i + 0.5) / syl.length)) * (x.stress ? 1.04 : 0.96);
    const orn = last ? id.lastOrn : x.stress ? id.orn : undefined;
    notes.push({
      t, d, c: cents(deg), v: x.v, a: Math.min(0.95, amp), glide: id.glide ?? 0.09, pre: x.pre || undefined, post: x.post || undefined,
      stress: x.stress, wend: x.wend,
      ...(orn ? { orn } : {}), ...(id.reg !== undefined ? { reg: id.reg } : {}), ...(id.style ? { style: id.style } : {}),
      ...(x.fx ? { fx: x.fx } : {}), ...(x.off ? { off: x.off } : {}), ...(x.nas ? { nas: x.nas } : {}),
    });
    t += d;
  });
  const out = accentNotes(notes, line.id);
  // the run: the closing vowel moves through the steps, then holds home (a cadential melisma, the
  // close of a gospel line, a tahrir, a Byzantine cadence); the last note's ornament goes on the hold
  if (id.melisma?.length && out.length) {
    const j = out.length - 1, n = out[j], steps = [0, ...id.melisma];
    const rel = n.c - (id.key ?? 0);
    const deg0 = id.mode.indexOf(((rel % 1200) + 1200) % 1200), oct = Math.floor(rel / 1200) * L;
    const first = 0.24, each = 0.15;
    const pieces: VNote[] = steps.map((s, q) => {
      const lastP = q === steps.length - 1;
      const start = q === 0 ? n.t : n.t + first + each * (q - 1);
      const p: VNote = { ...n, t: start, d: q === 0 ? first : lastP ? n.t + n.d - start : each };
      if (deg0 >= 0) p.c = cents(oct + deg0 + s);
      if (q > 0) { delete p.pre; delete p.onset; p.glide = 0.05; }
      if (!lastP) { delete p.post; delete p.off; delete p.orn; }
      return p;
    });
    out.splice(j, 1, ...pieces);
  }
  return { notes: out, end: t };
}
