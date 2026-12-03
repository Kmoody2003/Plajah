// The Endless Hour's hymnal — sacred-music theory and an original score library to riff from.
//
// The channel's music is no longer a pad holding chords. It is led by WRITTEN music: original hymn
// tunes, chants and Pärt-style tintinnabuli lines, kept here as data in scale degrees so any of
// them can be sung in any mode the hour is in. The hymn director (hymnDirector.ts) chooses what to
// play and how; this file is the craft it draws on:
//
//   modes          the church modes, plus how each one likes to cadence
//   harmonize()    chorale harmony for a melody — a small Viterbi over diatonic triads that prefers
//                  the strong, consonant progressions of the hymnal (I–IV–V–vi, ii–V) and forces the
//                  phrase's cadence: plagal "Amen" IV–I, authentic V–I, half cadence, the modal
//                  bVII–I, the Lydian II–I, and the Picardy third (a minor hymn ending in major).
//   voiceSATB()    four-part voicing with smooth voice-leading: soprano is the tune, bass the root,
//                  alto and tenor take the nearest chord tones and never cross.
//   psalmTone()    monastic recitation: intonation, reciting tone, mediant, termination.
//   tintinnabuli() Arvo Pärt's two-voice technique: a stepwise melodic voice with a triad voice
//                  orbiting it, so every note is held inside the tonic chord.
//
// All the tunes are original to Plajah. Pure data and pure functions — unit-testable.

export type ModeName = 'ionian' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'aeolian';

export const MODES: Record<ModeName, number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

/** Modes whose tonic triad is minor — the ones a Picardy third can lift. */
export const MINOR_MODES: ModeName[] = ['dorian', 'phrygian', 'aeolian'];

/** Map an Inflection song's mode name onto ours. */
export function modeFromSong(m?: string): ModeName | null {
  switch (m) {
    case 'major': return 'ionian';
    case 'minor': return 'aeolian';
    case 'dorian': case 'phrygian': case 'aeolian': case 'lydian': case 'mixolydian': return m;
    default: return null;
  }
}

/** Semitone above the tonic for a scale degree (0-based; 7 = the octave, -1 = the step below). */
export function degreeSemis(mode: ModeName, deg: number): number {
  const s = MODES[mode];
  const oct = Math.floor(deg / 7);
  return s[((deg % 7) + 7) % 7] + oct * 12;
}

// ── Chords ──────────────────────────────────────────────────────────────────────

/**
 * A chord on a scale degree (1..7). `colour` adds the hymnal's softer sonorities:
 *   sus4 / sus2  suspended (the 4–3 suspension before it resolves; or open, unresolving)
 *   add9         an added ninth — clarity, light
 *   picardy      raise the third: the minor tonic made major at the very end
 */
export interface Chord { degree: number; colour?: 'sus4' | 'sus2' | 'add9' | 'picardy' }

/** Pitch classes (semitones above tonic, 0..11) of a chord in a mode. */
export function chordPcs(mode: ModeName, c: Chord): number[] {
  const d = c.degree - 1;
  const root = degreeSemis(mode, d);
  let third = degreeSemis(mode, d + 2);
  const fifth = degreeSemis(mode, d + 4);
  if (c.colour === 'picardy') third = root + 4;
  const tones = [root, third, fifth];
  if (c.colour === 'sus4') tones[1] = degreeSemis(mode, d + 3);
  if (c.colour === 'sus2') tones[1] = degreeSemis(mode, d + 1);
  if (c.colour === 'add9') tones.push(degreeSemis(mode, d + 1) + 12);
  return [...new Set(tones.map((x) => ((x % 12) + 12) % 12))];
}

/** True if the plain triad on this degree is diminished — the hymnal avoids those. */
export function isDiminished(mode: ModeName, degree: number): boolean {
  const d = degree - 1;
  const r = degreeSemis(mode, d);
  const fifth = degreeSemis(mode, d + 4) - r;
  return fifth === 6;
}

export type Cadence = 'authentic' | 'plagal' | 'half' | 'modal' | 'lydian' | 'picardy' | 'open';

/** The cadence each mode reaches for when a phrase says only "close". */
export function homeCadence(mode: ModeName): Cadence {
  switch (mode) {
    case 'mixolydian': return 'modal';      // bVII–I
    case 'lydian': return 'lydian';         // II–I, the raised fourth resolving
    case 'dorian': case 'aeolian': case 'phrygian': return 'picardy';
    default: return 'authentic';
  }
}

/** The last two chords a cadence forces (penultimate, final). Null = not forced. */
function cadenceChords(cad: Cadence, mode: ModeName): [Chord | null, Chord] {
  switch (cad) {
    case 'authentic': return [{ degree: 5 }, { degree: 1 }];
    case 'plagal': return [{ degree: 4 }, { degree: 1 }];
    case 'half': return [null, { degree: 5 }];
    case 'modal': return [{ degree: 7 }, { degree: 1 }];
    case 'lydian': return [{ degree: 2 }, { degree: 1 }];
    case 'picardy': return [{ degree: MINOR_MODES.includes(mode) ? 4 : 5 }, { degree: 1, colour: MINOR_MODES.includes(mode) ? 'picardy' : undefined }];
    case 'open': return [null, { degree: 1, colour: 'sus2' }];
  }
}

/** How much the hymnal likes moving from one chord degree to another. Higher is better. */
const MOTION: Record<number, Record<number, number>> = {
  1: { 4: 3, 5: 3, 6: 2.5, 2: 1.5, 3: 1, 7: 1 },
  2: { 5: 3.5, 4: 1, 1: 1, 6: 0.8 },
  3: { 6: 3, 4: 2.5, 1: 0.8 },
  4: { 1: 3, 5: 3, 2: 2, 6: 1 },
  5: { 1: 3.5, 6: 2.5, 4: 1.2 },
  6: { 4: 3, 2: 2.5, 5: 1.6, 1: 1.2, 3: 1 },
  7: { 1: 3, 4: 1.5, 3: 1 },
};

/**
 * Harmonize a phrase: one chord per melody note, ending in the phrase's cadence.
 * A small Viterbi over diatonic triads that contain the melody note. Returns one Chord per note.
 */
export function harmonize(mode: ModeName, melody: number[], cadence: Cadence, tieBreak = 0): Chord[] {
  const n = melody.length;
  if (!n) return [];
  const [pen, fin] = cadenceChords(cadence, mode);
  const cands: Chord[][] = melody.map((deg, i) => {
    const pc = ((degreeSemis(mode, deg) % 12) + 12) % 12;
    if (i === n - 1) return [fin];
    if (i === n - 2 && pen) return [pen];
    const out: Chord[] = [];
    for (let d = 1; d <= 7; d++) {
      if (isDiminished(mode, d)) continue;
      if (chordPcs(mode, { degree: d }).includes(pc)) out.push({ degree: d });
    }
    return out.length ? out : [{ degree: 1 }];
  });
  // Viterbi.
  const score: number[][] = cands.map((c) => c.map(() => -Infinity));
  const back: number[][] = cands.map((c) => c.map(() => 0));
  cands[0].forEach((c, j) => { score[0][j] = c.degree === 1 ? 2 : c.degree === 4 || c.degree === 6 ? 0.8 : 0; });
  for (let i = 1; i < n; i++) {
    cands[i].forEach((c, j) => {
      cands[i - 1].forEach((p, k) => {
        let s = score[i - 1][k];
        if (p.degree === c.degree) s += i === n - 1 ? 0 : 0.6;     // holding a chord is fine, briefly
        else s += MOTION[p.degree]?.[c.degree] ?? -1;
        s += (((c.degree * 7 + i * 3 + tieBreak) % 5) * 0.01);     // deterministic tie-break
        if (s > score[i][j]) { score[i][j] = s; back[i][j] = k; }
      });
    });
  }
  let j = score[n - 1].indexOf(Math.max(...score[n - 1]));
  const out: Chord[] = new Array(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = cands[i][j]; j = back[i][j]; }
  return out;
}

// ── Voicing ─────────────────────────────────────────────────────────────────────

export interface SATB { s: number; a: number; t: number; b: number }

const nearestPc = (pcs: number[], target: number, lo: number, hi: number): number => {
  let best = target, bestD = Infinity;
  for (let n = lo; n <= hi; n++) {
    if (!pcs.includes(((n % 12) + 12) % 12)) continue;
    const d = Math.abs(n - target);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
};

/**
 * Four-part voicing. `tonic` is the MIDI note of the tonic in the soprano's octave (e.g. 62 or 60).
 * Soprano = the tune; bass = the chord root (or the fifth below a sus2 open close); alto and tenor
 * the nearest chord tones to where they were, so the inner voices barely move — which is most of
 * why a chorale sounds calm.
 */
export function voiceSATB(mode: ModeName, tonic: number, melody: number[], chords: Chord[]): SATB[] {
  const out: SATB[] = [];
  let prevA = tonic - 3, prevT = tonic - 9;
  melody.forEach((deg, i) => {
    const c = chords[i];
    const pcs = chordPcs(mode, c);
    const s = tonic + degreeSemis(mode, deg);
    const rootPc = ((degreeSemis(mode, c.degree - 1) % 12) + 12) % 12;
    let b = tonic - 24 + rootPc;
    while (b > tonic - 14) b -= 12;
    while (b < tonic - 29) b += 12;
    // Alto: below the soprano, prefer the chord tone the soprano is NOT singing (fuller chord).
    const aPcs = pcs.filter((p) => p !== ((s % 12) + 12) % 12);
    let a = nearestPc(aPcs.length ? aPcs : pcs, prevA, s - 9, s - 1);
    if (a >= s) a = s - 3;
    // Tenor: below the alto, a chord tone that completes the triad if it can.
    const have = new Set([s, a, b].map((n) => ((n % 12) + 12) % 12));
    const tPcs = pcs.filter((p) => !have.has(p));
    let t = nearestPc(tPcs.length ? tPcs : pcs, prevT, Math.max(b + 3, a - 10), a - 1);
    if (t >= a) t = a - 3;
    if (t <= b) t = b + 7;
    prevA = a; prevT = t;
    out.push({ s, a, t, b });
  });
  return out;
}

// ── Monastic recitation ──────────────────────────────────────────────────────────

/** The reciting tone (tenor) of each mode, as a degree — where a psalm is chanted from. */
const TENOR: Record<ModeName, number> = { ionian: 4, dorian: 4, phrygian: 5, lydian: 4, mixolydian: 4, aeolian: 4 };

/**
 * A psalm-tone verse: intonation rising to the tenor, a run of syllables on it, a mediant inflection,
 * more recitation, and a termination falling home. Returns [degree, pulses] pairs.
 */
export function psalmTone(mode: ModeName, r: () => number): Array<[number, number]> {
  const t = TENOR[mode];
  const recite = (n: number) => Array.from({ length: n }, () => [t, 1] as [number, number]);
  return [
    [t - 2, 1], [t - 1, 1],
    ...recite(4 + Math.floor(r() * 4)),
    [t + 1, 1], [t, 1], [t - 1, 2],                                   // mediant
    ...recite(3 + Math.floor(r() * 4)),
    ...Array.from({ length: t }, (_, i) => [t - 1 - i, i === t - 1 ? 3 : 1] as [number, number]), // termination
  ];
}

// ── Tintinnabuli ────────────────────────────────────────────────────────────────

/**
 * The T-voice for an M-voice line: for each melody degree, the nearest tonic-triad tone above it
 * ("first position, superior") or below it ("inferior"), alternating as Pärt often does.
 * Returns semitones above tonic.
 */
export function tintinnabuli(mode: ModeName, mVoice: number[], alternate = true): number[] {
  const triad = chordPcs(mode, { degree: 1 });
  return mVoice.map((deg, i) => {
    const m = degreeSemis(mode, deg);
    const above = !alternate || i % 2 === 0;
    for (let k = 1; k <= 12; k++) {
      const n = above ? m + k : m - k;
      if (triad.includes(((n % 12) + 12) % 12)) return n;
    }
    return m;
  });
}

// ── The progressions the arpeggios and ostinati walk ─────────────────────────────

/** Chord-degree progressions per mode — the "divine" ones the hymnal returns to. */
export const PROGRESSIONS: Record<ModeName, number[][]> = {
  ionian: [[1, 4, 6, 5], [1, 6, 4, 1], [4, 1, 5, 6], [1, 3, 4, 1], [6, 4, 1, 5], [1, 4, 1, 5]],
  dorian: [[1, 4, 1, 4], [1, 7, 4, 1], [1, 3, 4, 1], [1, 4, 7, 1]],
  phrygian: [[1, 2, 1, 7], [1, 7, 6, 2]],
  lydian: [[1, 2, 1, 2], [1, 2, 6, 1], [1, 5, 2, 1]],
  mixolydian: [[1, 7, 4, 1], [1, 4, 7, 1], [1, 5, 4, 1]],
  aeolian: [[1, 6, 3, 7], [1, 4, 6, 7], [6, 7, 1, 1], [1, 6, 4, 1]],
};

// ── The score library ────────────────────────────────────────────────────────────

export interface Phrase {
  /** [degree, beats]. Degrees are 0-based scale steps from the tonic; 7 = octave, negatives below. */
  notes: Array<[number, number]>;
  cadence: Cadence | 'home';
}

export interface Tune {
  id: string;
  title: string;
  /** The mode it was written in. It may be sung in another — that is part of the riffing. */
  mode: ModeName;
  kind: 'hymn' | 'chant';
  /** What it is for — the director leans on this. */
  mood: 'still' | 'tender' | 'rising' | 'dark';
  phrases: Phrase[];
  /** Sung "Amen" (plagal IV–I) after the last phrase. */
  amen?: boolean;
}

/** Original Plajah hymn tunes and chants. Each line is one breath-length phrase, ending in a hold. */
export const HYMNAL: Tune[] = [
  {
    id: 'stillwater', title: 'Stillwater', mode: 'ionian', kind: 'hymn', mood: 'tender', amen: true,
    phrases: [
      { notes: [[0, 2], [2, 1], [1, 1], [3, 2], [2, 2]], cadence: 'open' },
      { notes: [[4, 1], [5, 1], [4, 1], [2, 1], [3, 2], [1, 2]], cadence: 'half' },
      { notes: [[2, 1], [4, 1], [7, 2], [6, 1], [5, 1], [4, 2]], cadence: 'half' },
      { notes: [[5, 1], [4, 1], [3, 1], [2, 1], [1, 2], [0, 2]], cadence: 'authentic' },
    ],
  },
  {
    id: 'vesper-lamp', title: 'Vesper Lamp', mode: 'dorian', kind: 'hymn', mood: 'still',
    phrases: [
      { notes: [[0, 1], [2, 1], [3, 1], [4, 2], [3, 1], [2, 2]], cadence: 'open' },
      { notes: [[4, 1], [6, 1], [5, 1], [4, 1], [3, 1], [2, 1], [3, 2]], cadence: 'half' },
      { notes: [[4, 1], [4, 1], [5, 1], [4, 1], [3, 1], [1, 1], [2, 2]], cadence: 'half' },
      { notes: [[3, 1], [2, 1], [1, 1], [0, 1], [1, 1], [-1, 1], [0, 2]], cadence: 'picardy' },
    ],
  },
  {
    id: 'evensong-sea', title: 'Evensong at Sea', mode: 'aeolian', kind: 'hymn', mood: 'dark',
    phrases: [
      { notes: [[4, 2], [3, 1], [2, 1], [1, 1], [2, 1], [0, 2]], cadence: 'open' },
      { notes: [[2, 1], [3, 1], [4, 1], [5, 1], [4, 1], [3, 1], [4, 2]], cadence: 'half' },
      { notes: [[7, 2], [6, 1], [5, 1], [4, 1], [5, 1], [3, 2]], cadence: 'half' },
      { notes: [[2, 1], [3, 1], [1, 1], [2, 1], [-1, 2], [0, 2]], cadence: 'picardy' },
    ],
  },
  {
    id: 'lantern-hill', title: 'Lantern Hill', mode: 'mixolydian', kind: 'hymn', mood: 'rising', amen: true,
    phrases: [
      { notes: [[0, 1], [0, 1], [1, 1], [2, 1], [4, 2], [2, 2]], cadence: 'open' },
      { notes: [[3, 1], [2, 1], [1, 1], [0, 1], [-1, 2], [0, 2]], cadence: 'modal' },
      { notes: [[4, 1], [5, 1], [6, 1], [7, 1], [6, 1], [4, 1], [5, 2]], cadence: 'half' },
      { notes: [[4, 1], [2, 1], [3, 1], [1, 1], [0, 4]], cadence: 'plagal' },
    ],
  },
  {
    id: 'morning-bell', title: 'Morning Bell', mode: 'lydian', kind: 'hymn', mood: 'rising',
    phrases: [
      { notes: [[0, 1], [2, 1], [3, 1], [4, 2], [3, 1], [2, 2]], cadence: 'open' },
      { notes: [[4, 1], [5, 1], [6, 1], [7, 2], [4, 1], [5, 2]], cadence: 'half' },
      { notes: [[7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [4, 1], [2, 2]], cadence: 'half' },
      { notes: [[1, 1], [3, 1], [2, 1], [1, 1], [0, 4]], cadence: 'lydian' },
    ],
  },
  {
    id: 'shelter', title: 'Shelter', mode: 'ionian', kind: 'hymn', mood: 'tender', amen: true,
    phrases: [
      { notes: [[4, 2], [5, 1], [4, 1], [2, 2], [0, 2]], cadence: 'open' },
      { notes: [[1, 1], [2, 1], [3, 1], [4, 1], [2, 2], [1, 2]], cadence: 'half' },
      { notes: [[4, 2], [5, 1], [7, 1], [6, 2], [4, 2]], cadence: 'half' },
      { notes: [[5, 1], [4, 1], [2, 1], [1, 1], [0, 4]], cadence: 'authentic' },
    ],
  },
  {
    id: 'deep-well', title: 'The Deep Well', mode: 'aeolian', kind: 'hymn', mood: 'still',
    phrases: [
      { notes: [[0, 3], [2, 1], [4, 3], [3, 1]], cadence: 'open' },
      { notes: [[2, 2], [1, 2], [0, 2], [-2, 2]], cadence: 'half' },
      { notes: [[2, 3], [4, 1], [5, 2], [4, 2]], cadence: 'half' },
      { notes: [[3, 1], [2, 1], [1, 2], [0, 4]], cadence: 'picardy' },
    ],
  },
  {
    id: 'canticle-of-light', title: 'Canticle of Light', mode: 'ionian', kind: 'hymn', mood: 'rising', amen: true,
    phrases: [
      { notes: [[0, 1], [1, 1], [2, 1], [4, 1], [5, 2], [4, 2]], cadence: 'open' },
      { notes: [[5, 1], [7, 1], [6, 1], [5, 1], [4, 2], [2, 2]], cadence: 'half' },
      { notes: [[3, 1], [4, 1], [5, 1], [6, 1], [7, 2], [9, 2]], cadence: 'half' },
      { notes: [[8, 1], [7, 1], [5, 1], [4, 1], [6, 2], [7, 2]], cadence: 'plagal' },
    ],
  },
  {
    id: 'kyoto-dusk', title: 'Kyoto Dusk', mode: 'dorian', kind: 'hymn', mood: 'tender',
    phrases: [
      { notes: [[0, 2], [1, 1], [2, 1], [4, 2], [3, 2]], cadence: 'open' },
      { notes: [[2, 1], [3, 1], [4, 2], [6, 2], [4, 2]], cadence: 'half' },
      { notes: [[5, 1], [6, 1], [7, 2], [5, 1], [4, 1], [3, 2]], cadence: 'half' },
      { notes: [[2, 1], [4, 1], [3, 1], [1, 1], [0, 4]], cadence: 'picardy' },
    ],
  },
  {
    id: 'cedar-rain', title: 'First Rain on Cedar', mode: 'lydian', kind: 'hymn', mood: 'still', amen: true,
    phrases: [
      { notes: [[2, 2], [4, 1], [3, 1], [2, 2], [0, 2]], cadence: 'open' },
      { notes: [[1, 1], [2, 1], [4, 2], [6, 2], [4, 2]], cadence: 'half' },
      { notes: [[5, 1], [6, 1], [7, 2], [6, 1], [4, 1], [3, 2]], cadence: 'half' },
      { notes: [[2, 1], [3, 1], [2, 1], [1, 1], [0, 4]], cadence: 'lydian' },
    ],
  },
  {
    id: 'glass-cloister', title: 'Glass Cloister', mode: 'mixolydian', kind: 'hymn', mood: 'rising', amen: true,
    phrases: [
      { notes: [[4, 2], [2, 1], [3, 1], [4, 2], [6, 2]], cadence: 'open' },
      { notes: [[4, 1], [3, 1], [2, 1], [1, 1], [0, 2], [2, 2]], cadence: 'modal' },
      { notes: [[3, 1], [4, 1], [6, 2], [7, 2], [6, 2]], cadence: 'half' },
      { notes: [[4, 1], [3, 1], [2, 1], [1, 1], [0, 4]], cadence: 'plagal' },
    ],
  },
  {
    id: 'still-horizon', title: 'Still Horizon', mode: 'ionian', kind: 'hymn', mood: 'still', amen: true,
    phrases: [
      { notes: [[2, 2], [1, 1], [0, 1], [2, 2], [4, 2]], cadence: 'open' },
      { notes: [[5, 2], [4, 1], [2, 1], [1, 2], [2, 2]], cadence: 'half' },
      { notes: [[4, 1], [5, 1], [6, 1], [7, 1], [5, 2], [4, 2]], cadence: 'half' },
      { notes: [[3, 1], [2, 1], [1, 2], [0, 4]], cadence: 'plagal' },
    ],
  },
  {
    id: 'mercy-of-dawn', title: 'Mercy of Dawn', mode: 'aeolian', kind: 'hymn', mood: 'tender',
    phrases: [
      { notes: [[0, 2], [2, 1], [3, 1], [4, 2], [2, 2]], cadence: 'open' },
      { notes: [[5, 1], [4, 1], [3, 1], [2, 1], [1, 2], [2, 2]], cadence: 'half' },
      { notes: [[4, 2], [5, 1], [6, 1], [7, 2], [4, 2]], cadence: 'half' },
      { notes: [[3, 1], [2, 1], [1, 1], [2, 1], [0, 4]], cadence: 'picardy' },
    ],
  },
  {
    id: 'sakura-wind', title: 'Petals on the Road', mode: 'ionian', kind: 'hymn', mood: 'tender', amen: true,
    phrases: [
      { notes: [[4, 1], [5, 1], [7, 2], [5, 1], [4, 1], [2, 2]], cadence: 'open' },
      { notes: [[0, 1], [2, 1], [4, 2], [2, 1], [1, 1], [2, 2]], cadence: 'half' },
      { notes: [[4, 1], [5, 1], [7, 1], [8, 1], [7, 2], [5, 2]], cadence: 'half' },
      { notes: [[4, 1], [2, 1], [1, 1], [2, 1], [0, 4]], cadence: 'plagal' },
    ],
  },
  // Chants: free rhythm, one beat = one syllable-pulse; longer values end a neume group.
  {
    id: 'kyrie-of-the-hour', title: 'Kyrie of the Hour', mode: 'dorian', kind: 'chant', mood: 'still',
    phrases: [
      { notes: [[0, 1], [2, 1], [3, 1], [4, 1], [4, 1], [3, 1], [4, 1], [5, 1], [4, 2]], cadence: 'open' },
      { notes: [[4, 1], [3, 1], [2, 1], [3, 1], [1, 1], [0, 1], [0, 2]], cadence: 'home' },
      { notes: [[4, 1], [6, 1], [5, 1], [4, 1], [3, 1], [4, 1], [2, 1], [3, 2]], cadence: 'open' },
      { notes: [[3, 1], [2, 1], [1, 1], [0, 1], [0, 3]], cadence: 'home' },
    ],
  },
  {
    id: 'alleluia-of-waters', title: 'Alleluia of the Waters', mode: 'mixolydian', kind: 'chant', mood: 'rising',
    phrases: [
      { notes: [[0, 1], [1, 1], [2, 1], [1, 1], [2, 1], [4, 1], [4, 2]], cadence: 'open' },
      { notes: [[5, 1], [4, 1], [2, 1], [4, 1], [3, 1], [2, 1], [1, 1], [2, 2]], cadence: 'open' },
      { notes: [[2, 1], [4, 1], [5, 1], [7, 1], [5, 1], [4, 1], [4, 2]], cadence: 'open' },
      { notes: [[3, 1], [2, 1], [1, 1], [2, 1], [0, 1], [0, 3]], cadence: 'home' },
    ],
  },
  {
    id: 'salve-of-evening', title: 'Salve of Evening', mode: 'aeolian', kind: 'chant', mood: 'dark',
    phrases: [
      { notes: [[4, 1], [4, 1], [5, 1], [4, 1], [2, 1], [3, 1], [4, 2]], cadence: 'open' },
      { notes: [[2, 1], [1, 1], [0, 1], [1, 1], [2, 1], [2, 2]], cadence: 'open' },
      { notes: [[0, 1], [2, 1], [4, 1], [5, 1], [7, 1], [5, 1], [4, 2]], cadence: 'open' },
      { notes: [[3, 1], [2, 1], [1, 1], [0, 3]], cadence: 'home' },
    ],
  },
  {
    id: 'compline-light', title: 'Compline Light', mode: 'lydian', kind: 'chant', mood: 'tender',
    phrases: [
      { notes: [[0, 1], [1, 1], [2, 1], [3, 1], [2, 1], [4, 2]], cadence: 'open' },
      { notes: [[4, 1], [5, 1], [4, 1], [3, 1], [2, 1], [1, 2]], cadence: 'open' },
      { notes: [[2, 1], [3, 1], [4, 1], [2, 1], [1, 1], [0, 3]], cadence: 'home' },
    ],
  },
];

export const tuneById = (id: string): Tune | undefined => HYMNAL.find((t) => t.id === id);
