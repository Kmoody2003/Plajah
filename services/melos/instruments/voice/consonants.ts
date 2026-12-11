// VOX consonants: the phonemes a singer puts around the vowels, as articulatory events the
// engine turns into closures, bursts, frication, aspiration, nasal murmur and — most important for
// intelligibility — formant transitions toward each place of articulation (Delattre 1955 loci;
// Klatt 1980 parallel frication branch; Stevens, "Acoustic Phonetics" 1998).
//
// One ASCII letter per phoneme, written in VNote.pre (onset, sung BEFORE the beat so the vowel lands
// on it) and VNote.post (coda, taken from the end of the note):
//   stops      p b t d k g q(uvular)  '(glottal stop)
//   fricatives f v s z S(sh) Z(zh) T(th) D(dh) x(kh) G(gh) h H(pharyngeal ḥ)
//   nasals     m n N(ng) J(ny, Latin "gn")
//   liquids    l r(tap) R(trill)
//   glides     j(y) w
//
// Accents (accents.ts) add the sounds other languages need, written in IPA, and IPA marks that
// change the sound before them:
//   ʈ ɖ ɳ ɽ (retroflex)  ɹ (English r)  ʁ χ (uvular r, kh)  ʕ (ʿayn)  β ɸ (two-lip fricatives)
//   ç ɕ (palatal hiss)  ʋ (Hindi v/w)
//   ʰ aspirated   ˭ unaspirated   ʱ breathy release   ̪ dental   ˠ dark (velarized)   ʲ soft (palatalized)
//   ˤ emphatic (pharyngealized)   ː long (doubled)   ̆ short   ̥ voiceless

export type Manner = 'stop' | 'fric' | 'nasal' | 'lat' | 'tap' | 'trill' | 'glide' | 'h' | 'glottal';
export type Place = 'lab' | 'ld' | 'den' | 'alv' | 'ret' | 'post' | 'pal' | 'vel' | 'uvu' | 'phar' | 'glot';

export interface Cons {
  m: Manner;
  place: Place;
  voiced: boolean;
  dur: number;        // seconds at an ordinary sung tempo
  fric?: number;      // frication level (s = 1)
  fc?: number;        // frication centre Hz (0 = locked to the vowel's F2: velar)
  fq?: number;        // frication Q
  burst?: number;     // release burst level
  bfc?: number;       // burst centre Hz (0 = F2-locked)
  bq?: number;
  asp?: number;       // aspiration after the release, seconds
  zf?: number;        // nasal antiresonance Hz (male tract)
  /** a second tongue gesture riding on the consonant (dark l, soft Russian consonants, Arabic
   *  emphatics): pulls F1 by f1 and F2 toward f2 Hz (male) with weight k, in the vowels beside it */
  sec?: { f1: number; f2: number; f3?: number; k: number };
}

export const CONS: Record<string, Cons> = {
  p: { m: 'stop', place: 'lab', voiced: false, dur: 0.075, burst: 0.35, bfc: 1100, bq: 0.6, asp: 0.008 },
  b: { m: 'stop', place: 'lab', voiced: true, dur: 0.06, burst: 0.2, bfc: 1000, bq: 0.6 },
  t: { m: 'stop', place: 'alv', voiced: false, dur: 0.07, burst: 0.55, bfc: 4600, bq: 1.1, asp: 0.01 },
  d: { m: 'stop', place: 'alv', voiced: true, dur: 0.055, burst: 0.35, bfc: 4200, bq: 1.1 },
  k: { m: 'stop', place: 'vel', voiced: false, dur: 0.075, burst: 0.45, bfc: 0, bq: 1.6, asp: 0.014 },
  g: { m: 'stop', place: 'vel', voiced: true, dur: 0.06, burst: 0.22, bfc: 0, bq: 1.6 },
  q: { m: 'stop', place: 'uvu', voiced: false, dur: 0.08, burst: 0.55, bfc: 1300, bq: 2.4, asp: 0.01 },
  "'": { m: 'glottal', place: 'glot', voiced: false, dur: 0.045 },
  f: { m: 'fric', place: 'ld', voiced: false, dur: 0.09, fric: 0.22, fc: 7000, fq: 0.45 },
  v: { m: 'fric', place: 'ld', voiced: true, dur: 0.065, fric: 0.1, fc: 6500, fq: 0.45 },
  T: { m: 'fric', place: 'den', voiced: false, dur: 0.085, fric: 0.18, fc: 7500, fq: 0.45 },
  D: { m: 'fric', place: 'den', voiced: true, dur: 0.06, fric: 0.08, fc: 7000, fq: 0.45 },
  s: { m: 'fric', place: 'alv', voiced: false, dur: 0.08, fric: 1, fc: 6300, fq: 1.3 },
  z: { m: 'fric', place: 'alv', voiced: true, dur: 0.075, fric: 0.45, fc: 6000, fq: 1.3 },
  S: { m: 'fric', place: 'post', voiced: false, dur: 0.085, fric: 1.3, fc: 3000, fq: 1.4 },
  Z: { m: 'fric', place: 'post', voiced: true, dur: 0.075, fric: 0.4, fc: 2900, fq: 1.4 },
  x: { m: 'fric', place: 'vel', voiced: false, dur: 0.09, fric: 1.2, fc: 0, fq: 2.6 },
  G: { m: 'fric', place: 'vel', voiced: true, dur: 0.07, fric: 0.45, fc: 0, fq: 2.6 },
  h: { m: 'h', place: 'glot', voiced: false, dur: 0.07 },
  H: { m: 'h', place: 'phar', voiced: false, dur: 0.09 },
  m: { m: 'nasal', place: 'lab', voiced: true, dur: 0.075, zf: 1000 },
  n: { m: 'nasal', place: 'alv', voiced: true, dur: 0.07, zf: 1700 },
  N: { m: 'nasal', place: 'vel', voiced: true, dur: 0.07, zf: 2700 },
  J: { m: 'nasal', place: 'pal', voiced: true, dur: 0.08, zf: 2200 },
  l: { m: 'lat', place: 'alv', voiced: true, dur: 0.065, zf: 2100 },
  r: { m: 'tap', place: 'alv', voiced: true, dur: 0.03 },
  R: { m: 'trill', place: 'alv', voiced: true, dur: 0.08 },
  j: { m: 'glide', place: 'pal', voiced: true, dur: 0.055 },
  w: { m: 'glide', place: 'lab', voiced: true, dur: 0.06 },
  // ── for accents (IPA) ──
  'ʈ': { m: 'stop', place: 'ret', voiced: false, dur: 0.07, burst: 0.45, bfc: 3000, bq: 1.1, asp: 0.006 },
  'ɖ': { m: 'stop', place: 'ret', voiced: true, dur: 0.055, burst: 0.3, bfc: 2800, bq: 1.1 },
  'ɳ': { m: 'nasal', place: 'ret', voiced: true, dur: 0.07, zf: 1900 },
  'ɽ': { m: 'tap', place: 'ret', voiced: true, dur: 0.03 },
  'ɹ': { m: 'glide', place: 'ret', voiced: true, dur: 0.07, sec: { f1: 1.05, f2: 1250, f3: 1700, k: 0.85 } }, // bunched tongue + rounded lips: F3 drops
  // the French / German r: a voiced rasp at the uvula; the tongue back pulls F2 down and F1 up
  'ʁ': { m: 'fric', place: 'uvu', voiced: true, dur: 0.075, fric: 0.5, fc: 1300, fq: 1.4, sec: { f1: 1.2, f2: 1150, f3: 2250, k: 0.8 } },
  'χ': { m: 'fric', place: 'uvu', voiced: false, dur: 0.09, fric: 0.9, fc: 1600, fq: 1.5 },
  'ʕ': { m: 'glide', place: 'phar', voiced: true, dur: 0.08, sec: { f1: 1.3, f2: 1150, k: 0.7 } },
  'β': { m: 'fric', place: 'lab', voiced: true, dur: 0.05, fric: 0.05, fc: 2500, fq: 0.4 },
  'ɸ': { m: 'fric', place: 'lab', voiced: false, dur: 0.08, fric: 0.2, fc: 3500, fq: 0.4 },
  'ç': { m: 'fric', place: 'pal', voiced: false, dur: 0.085, fric: 0.9, fc: 4300, fq: 1.4 },
  'ɕ': { m: 'fric', place: 'pal', voiced: false, dur: 0.085, fric: 1.1, fc: 4000, fq: 1.4 },
  'ʋ': { m: 'glide', place: 'ld', voiced: true, dur: 0.055 },
};

/** IPA marks that change the phoneme before them. */
const MOD: Record<string, (c: Cons) => Cons> = {
  'ʰ': (c) => (c.m === 'stop' ? { ...c, voiced: false, asp: 0.055 } : c),
  '˭': (c) => (c.m === 'stop' ? { ...c, asp: 0 } : c),
  '\u032A': (c) => ({ ...c, place: 'den', bfc: c.m === 'stop' && c.bfc ? c.bfc * 0.85 : c.bfc }),
  'ˠ': (c) => ({ ...c, sec: { f1: 1.05, f2: 950, k: 0.75 } }),
  'ʲ': (c) => ({ ...c, sec: { f1: 0.95, f2: 2250, k: 0.6 } }),
  'ˤ': (c) => ({ ...c, sec: { f1: 1.18, f2: 1000, k: 0.65 } }),
  'ː': (c) => ({ ...c, dur: c.dur * 1.9 }),
  '\u0306': (c) => ({ ...c, dur: c.dur * 0.5 }),
  '\u0325': (c) => ({ ...c, voiced: false }),
};

/** Formant targets (F1, F2, F3, male) each place pulls toward, and how far F2/F3 get there. */
export function locus(c: Cons, vowelF2: number): { F: [number, number, number]; k: number } | null {
  const front = vowelF2 > 1500;
  switch (c.m) {
    case 'nasal':
      return { F: c.place === 'lab' ? [260, 1000, 2200] : c.place === 'alv' ? [260, 1500, 2500] : c.place === 'pal' ? [260, 2100, 2800] : [260, 1900, 2500], k: 1 };
    case 'lat': return { F: [330, 1250, 2750], k: 1 };
    case 'glide': return c.place === 'pal' ? { F: [270, 2250, 3000], k: 1 }
      : c.place === 'ret' ? { F: [350, 1250, 1700], k: 1 }        // English r: the low F3 is the r
      : c.place === 'phar' ? { F: [700, 1100, 2400], k: 0.9 }
      : c.place === 'ld' ? { F: [300, 1150, 2300], k: 0.9 }
      : { F: [300, 720, 2250], k: 1 };
    case 'tap': case 'trill': return { F: [320, 1600, 2350], k: 0.85 };
    case 'glottal': return null;
    case 'h': return c.place === 'phar' ? { F: [720, 1150, 2450], k: 0.8 } : null;
    default: break;
  }
  const k = c.m === 'stop' ? 0.75 : 0.7;
  switch (c.place) {
    case 'lab': return { F: [230, 850, 2250], k };
    case 'ld': return { F: [280, 1150, 2350], k };
    case 'den': return { F: [280, 1500, 2600], k };
    case 'alv': return { F: [260, 1750, 2650], k };
    case 'ret': return { F: [270, 1650, 2150], k };
    case 'post': return { F: [280, 2000, 2450], k };
    case 'pal': return { F: [270, 2250, 2950], k };
    case 'vel': return { F: front ? [260, 2150, 2450] : [260, 1250, 2050], k };
    case 'uvu': return { F: [450, 1150, 2400], k };
    case 'phar': return { F: [720, 1150, 2450], k };
    default: return null;
  }
}

/** Split a written cluster ("st", "kr", "tS") into known phonemes; unknown letters are dropped. */
export function phonemes(cluster: string | undefined): Cons[] {
  if (!cluster) return [];
  const out: Cons[] = [];
  for (const ch of cluster) {
    const c = CONS[ch];
    if (c) { out.push(c); continue; }
    if (ch === 'ʱ' && out.length) { out.push({ ...CONS.h, dur: 0.035 }); continue; } // breathy release
    const mod = MOD[ch];
    if (mod && out.length) out[out.length - 1] = mod(out[out.length - 1]);
  }
  return out;
}
