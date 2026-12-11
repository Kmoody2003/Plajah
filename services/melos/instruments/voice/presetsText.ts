// VOX set 3: sung words and singer variety.
//  • women and men: the same short "Alleluia" sung by six different women and six different men,
//    one after another, so the voice types can be judged side by side
//  • Kyrie eleison in Byzantine style: a psaltis over the ison (held drone) of four basses
//  • Gospodi pomiluj in Russian Orthodox style: mixed choir with oktavists, three times, p–mf–pp
// Texts are liturgical and public domain; every melody and harmony is written for Plajah.

import type { VoiceParams, VNote } from './engine';
import type { Section } from './ensemble';
import type { VoxPreset } from './presets';
import { hymnLine, chantLine } from './latin';
import * as VT from './voiceTypes';

type P = Partial<VoiceParams>;
const ALLELUIA = ['Al', 'le', 'lu', 'ja'];
const ALL_PITCH: (number | number[])[] = [0, 200, [400, 500, 400], [200, 0, -100, 0]];
const ALL_DUR = [0.42, 0.42, 0.9];

function lineup(singers: [P, number][], gap = 4.4): Section[] {
  return singers.map(([params, hz], i) => ({
    notes: hymnLine(0.5 + i * gap, ALLELUIA, ALL_PITCH, ALL_DUR, 1.9, 0.85).notes,
    params: { ...params, tonicHz: hz }, voices: 1, panPos: 0, breathStagger: false,
  }));
}

const WOMEN: [P, number][] = [
  [VT.SOPRANO_SACRED, 349.23], [VT.ALTO_CHEST, 233.08], [VT.BALKAN_BRIGHT, 293.66],
  [VT.TARAB, 261.63], [VT.HINDUSTANI_F, 277.18], [VT.BREATHY_INTIMATE, 261.63],
];
export const WOMEN_TYPES: VoxPreset = {
  id: 'women-types', name: 'Six women sing "Alleluia"', seconds: 27,
  blurb: 'Sacred soprano (F4), chest alto (Bb3), Balkan bright (D4), tarab (C4), Hindustani (C#4), breathy intimate (C4): one phrase each, same words and tune.',
  params: { ...WOMEN[0][0], tonicHz: WOMEN[0][1] }, notes: () => lineup(WOMEN)[0].notes,
  ensemble: () => lineup(WOMEN),
  probe: { t0: 5.0, t1: 5.8, hz: 233.08 * Math.pow(2, 200 / 1200) },
};

const MEN: [P, number][] = [
  [VT.CHANT_BARITONE, 146.83], [VT.ORTHODOX_BASS, 73.42], [VT.TENOR_BRIGHT, 220],
  [VT.MAQAM_NASAL, 146.83], [VT.AFRICAN_CHEST, 110], [VT.HINDUSTANI_M, 130.81],
];
export const MEN_TYPES: VoxPreset = {
  id: 'men-types', name: 'Six men sing "Alleluia"', seconds: 27,
  blurb: 'Chant baritone (D3), Orthodox bass (D2), bright tenor (A3), maqam/psaltis (D3), African chest (A2), Hindustani (C3).',
  params: { ...MEN[0][0], tonicHz: MEN[0][1] }, notes: () => lineup(MEN)[0].notes,
  ensemble: () => lineup(MEN),
  probe: { t0: 5.0, t1: 5.8, hz: 73.42 * Math.pow(2, 200 / 1200) },
};

// ── Byzantine style: Kyrie eleison, psaltis over the ison ────────────────────────────────────
// Plagal-first-like scale on D with a soft (lowered) second and third, written in cents.
const BZ = { Pa: 0, Vou: 160, Ga: 300, Di: 500, Ke: 700, Zo: 860, Ni: 1000 };
const KYRIE = ['Ky', 'ri', 'e', 'e', 'le', 'i', 'son'];
function kyrie(t: number, ps: (number | number[])[], last = 1.6) { return chantLine(t, KYRIE, ps, [0.55, 0.45, 0.6, 0.45, 0.5, 0.55], last, 0.85); }
const PSALTIS: P = { ...VT.MAQAM_NASAL, tonicHz: 146.83, vibExt: 14, vibDelay: 0.7, release: 0.45 };
function kyrieNotes(): { psaltis: VNote[]; end: number } {
  const a = kyrie(0.8, [BZ.Di, BZ.Ke, [BZ.Di, BZ.Ga], BZ.Ga, [BZ.Di, BZ.Ke, BZ.Di], BZ.Ga, [BZ.Vou, BZ.Pa]], 1.8);
  const b = kyrie(a.end + 0.8, [BZ.Ke, [BZ.Zo, BZ.Ni], BZ.Zo, BZ.Ke, [BZ.Di, BZ.Ga], [BZ.Vou, BZ.Ga], [BZ.Vou, BZ.Pa]], 2.2);
  return { psaltis: [...a.notes, ...b.notes], end: b.end };
}
export const KYRIE_BYZANTINE: VoxPreset = {
  id: 'kyrie-byzantine', name: 'Kyrie eleison, Byzantine style (psaltis + 4 basses)', seconds: 16,
  blurb: 'A nasal, ornamented psaltis sings "Kyrie eleison" twice in a soft-chromatic mode on D, over the ison: four basses holding the tonic on "o", breathing at different times.',
  params: PSALTIS, notes: () => kyrieNotes().psaltis,
  ensemble: () => {
    const k = kyrieNotes();
    const ison: VNote[] = [{ t: 0.3, d: k.end - 0.1, c: -1200, v: 'o', a: 0.55, post: 'n' }];
    return [
      { notes: k.psaltis, params: PSALTIS, voices: 1, panPos: 0, gain: 1.1, breathStagger: false },
      { notes: ison, params: { ...VT.ORTHODOX_BASS, tonicHz: 146.83, vibExt: 3, phraseArc: 0 }, voices: 4, detune: 6, scatter: 0.12, pan: 0.6, gain: 0.55, breathStagger: true },
    ];
  },
  probe: { t0: 3.0, t1: 3.6, hz: 146.83 * Math.pow(2, BZ.Di / 1200) }, // psaltis on Di over the ison
};

// ── Russian Orthodox style: Gospodi pomiluj ─────────────────────────────────────────────────
// Four parts plus oktavists, in F, cents from F3. Plajah harmonisation: I I IV I V I.
const GP = ['Go', 'spo', 'di', 'po', 'mi', 'luy'];
const PARTS: Record<'S' | 'A' | 'T' | 'B', number[]> = {
  S: [1600, 1600, 1700, 1600, 1400, 1200],
  A: [1200, 1200, 1200, 1200, 1100, 900],
  T: [700, 700, 900, 700, 700, 400],
  B: [-1200, -1200, -700, -1200, -500, -1200],
};
function litany(part: keyof typeof PARTS, shift = 0): VNote[] {
  const out: VNote[] = [];
  let t = 0.8;
  ([[0.6, 1], [0.85, 1.06], [0.42, 1.25]] as const).forEach(([a, slow]) => {
    const l = chantLine(t, GP, PARTS[part].map((c) => c + shift), [0.5, 0.42, 0.75, 0.48, 0.5].map((d) => d * slow), 2.2 * slow, a);
    out.push(...l.notes);
    t = l.end + 0.9;
  });
  return out;
}
const F3 = 174.61;
export const GOSPODI_POMILUJ: VoxPreset = {
  id: 'gospodi-pomiluj', name: 'Gospodi pomiluj, Russian Orthodox style (31 voices)', seconds: 19,
  blurb: '"Lord, have mercy" three times: sopranos and altos, tenors, basses and three oktavists an octave below the basses; soft, then full, then a whisper of a final.',
  params: { ...VT.CHANT_BARITONE, tonicHz: F3 }, notes: () => litany('B'),
  ensemble: () => [
    { notes: litany('S'), params: { ...VT.SOPRANO_SACRED, tonicHz: F3, vibExt: 10, regBase: 0.3 }, voices: 8, detune: 9, scatter: 0.025, pan: 0.7, gain: 0.85, mix: [{}, VT.YOUNG_F, { regBase: 0.2, oq: 0.6 }] },
    { notes: litany('A'), params: { ...VT.ALTO_CHEST, tonicHz: F3, vibExt: 10 }, voices: 7, detune: 9, scatter: 0.025, pan: 0.8, gain: 0.85, mix: [{}, { tract: 1, oq: 0.56 }] },
    { notes: litany('T'), params: { ...VT.TENOR_BRIGHT, tonicHz: F3, vibExt: 10, singer: 0.4 }, voices: 6, detune: 9, scatter: 0.025, pan: 0.8, gain: 0.85, mix: [{}, VT.CHANT_BARITONE] },
    { notes: litany('B'), params: { ...VT.CHANT_BARITONE, tonicHz: F3, tract: 0.94 }, voices: 7, detune: 8, scatter: 0.025, pan: 0.7, gain: 1, mix: [{}, VT.ORTHODOX_BASS] },
    { notes: litany('B', -1200), params: { ...VT.ORTHODOX_BASS, tonicHz: F3 }, voices: 3, detune: 6, scatter: 0.03, pan: 0.4, gain: 1.1 },
  ],
  probe: { t0: 1.3, t1: 1.7, hz: F3 * Math.pow(2, -1200 / 1200) },
};

export const VOX_TEXT: VoxPreset[] = [WOMEN_TYPES, MEN_TYPES, KYRIE_BYZANTINE, GOSPODI_POMILUJ];
