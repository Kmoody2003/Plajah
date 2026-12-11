// VOX set 4: singers as bodies. Every voice here is built by singer.ts from a person — voice type,
// age, height, training, lungs — not from hand-set engine numbers. The same short line is sung by
// each, placed in that singer's own tessitura, so the differences you hear are the body's.
// Text: "Ave Regina caelorum" (Marian antiphon, public domain); melody written for Plajah.

import type { VNote } from './engine';
import type { Section } from './ensemble';
import type { VoxPreset } from './presets';
import { hymnLine } from './latin';
import { singer, type SingerBody } from './singer';

const AVE = ['A', 've', 'Re', 'gi', 'na', 'cae', 'lo', 'rum'];
const AVE_PITCH: (number | number[])[] = [0, 400, 700, 900, 1200, [1400, 1200], 900, [700, 400, 0]];
const AVE_DUR = [0.45, 0.45, 0.45, 0.45, 0.95, 0.75, 0.5];
const LINE_S = 6.9;

/** One singer's line, starting 9 semitones under the middle of their range (it climbs 14). */
function line(b: SingerBody, t0: number): Section {
  const s = singer(b);
  const tonic = s.center * Math.pow(2, -9 / 12);
  return {
    notes: hymnLine(t0, AVE, AVE_PITCH, AVE_DUR, 1.7, 0.8).notes,
    params: { ...s.params, tonicHz: tonic }, voices: 1, panPos: 0, breathStagger: false,
  };
}
const lineup = (bodies: SingerBody[]) => bodies.map((b, i) => line(b, 0.6 + i * LINE_S));
function preset(id: string, name: string, blurb: string, bodies: SingerBody[]): VoxPreset {
  const first = line(bodies[0], 0.6);
  return {
    id, name, blurb, seconds: Math.ceil(0.6 + bodies.length * LINE_S),
    params: first.params, notes: () => first.notes, ensemble: () => lineup(bodies),
    probe: { t0: 0.6 + 2.0, t1: 0.6 + 2.6, hz: (first.params.tonicHz ?? 220) * Math.pow(2, 1200 / 1200) },
  };
}

export const BODY_WOMEN = preset('body-women', 'Voice types: treble girl, soprano, mezzo, contralto',
  'A 10-year-old girl treble, a soprano (28), a mezzo-soprano (35) and a contralto (45), each singing "Ave Regina caelorum" in her own range, crossing her own first passaggio.',
  [{ fach: 'treble', age: 10 }, { fach: 'soprano', age: 28, training: 0.85 }, { fach: 'mezzo', age: 35, training: 0.8 }, { fach: 'contralto', age: 45, training: 0.75, weight: 0.4 }]);

export const BODY_MEN = preset('body-men', 'Voice types: boy treble, countertenor, tenor, baritone, bass',
  'A 10-year-old boy treble, a countertenor (falsetto-based), a tenor, a baritone and a bass, each in his own range; the trained men darken ("cover") their top notes.',
  [{ fach: 'treble', age: 10, heightCm: 140 }, { fach: 'countertenor', age: 32, training: 0.85 }, { fach: 'tenor', age: 30, training: 0.8 }, { fach: 'baritone', age: 40, training: 0.8 }, { fach: 'bass', age: 50, training: 0.8, weight: 0.5, heightCm: 188 }]);

export const AGES_WOMEN = preset('ages-women', 'One woman across a lifetime: 9, 20, 45, 70, 85',
  'The same mezzo body at 9 (a treble), 20, 45, 70 and 85: the tract grows, then the voice lowers, roughens, gains a tremor and a wider, slower vibrato.',
  [{ fach: 'treble', age: 9 }, { fach: 'mezzo', age: 20, training: 0.6 }, { fach: 'mezzo', age: 45, training: 0.6 }, { fach: 'mezzo', age: 70, training: 0.6 }, { fach: 'mezzo', age: 85, training: 0.6 }]);

export const AGES_MEN = preset('ages-men', 'One man across a lifetime: 10, 20, 45, 70, 85',
  'A boy treble at 10, then the same baritone body at 20, 45, 70 and 85: older men rise in pitch a little, grow breathier and shakier.',
  [{ fach: 'treble', age: 10, heightCm: 140 }, { fach: 'baritone', age: 20, training: 0.6 }, { fach: 'baritone', age: 45, training: 0.6 }, { fach: 'baritone', age: 70, training: 0.6 }, { fach: 'baritone', age: 85, training: 0.6 }]);

export const HEIGHTS = preset('heights', 'Body size: short and tall sopranos, short and tall baritones',
  'A 150 cm and a 178 cm soprano, then a 163 cm and a 196 cm baritone, everything else equal: the taller body has a longer vocal tract and a darker colour at the same pitch.',
  [{ fach: 'soprano', heightCm: 150, training: 0.8 }, { fach: 'soprano', heightCm: 178, training: 0.8 }, { fach: 'baritone', heightCm: 163, training: 0.8 }, { fach: 'baritone', heightCm: 196, training: 0.8 }]);

// ── articulation: one mezzo, eight ways of singing ─────────────────────────────────────────
function artNotes(): Section[] {
  const s = singer({ fach: 'mezzo', age: 32, training: 0.85 });
  const P = { ...s.params, tonicHz: s.center * Math.pow(2, -5 / 12) };
  const n: VNote[] = [];
  const sec: Section[] = [];
  let t = 0.6;
  const scale = [0, 200, 400, 500, 700];
  // 1 legato scale on "a", one breath
  scale.forEach((c, i) => n.push({ t: t + i * 0.42, d: i === 4 ? 1.0 : 0.43, c, v: 'a', a: 0.75 }));
  t += 3.4;
  // 2 staccato: the same notes detached
  scale.forEach((c, i) => n.push({ t: t + i * 0.42, d: 0.42, c, v: 'a', a: 0.75, style: 'staccato' }));
  t += 2.8;
  // 3 marcato: accented, hard-attacked
  [700, 500, 400, 0].forEach((c, i) => n.push({ t: t + i * 0.55, d: 0.5, c, v: 'a', a: 0.8, style: 'marcato' }));
  t += 3.0;
  // 4 portamento: leaps carried through the slide
  [[0, 0], [900, 0.28], [400, 0.22], [1200, 0.35]].forEach(([c, g], i) => n.push({ t: t + i * 0.7, d: i === 3 ? 1.3 : 0.71, c, v: 'o', a: 0.75, glide: g }));
  t += 3.6;
  // 5 breathy onsets, 6 hard (glottal) onsets, on separate "a"s
  [0, 400, 700].forEach((c, i) => n.push({ t: t + i * 0.8, d: 0.6, c, v: 'a', a: 0.65, onset: 'breathy' }));
  t += 2.7;
  [0, 400, 700].forEach((c, i) => n.push({ t: t + i * 0.8, d: 0.6, c, v: 'a', a: 0.8, onset: 'hard' }));
  t += 2.9;
  sec.push({ notes: n, params: P, voices: 1, panPos: 0, breathStagger: false });
  // 7 messa di voce: one long note, pp → ff → pp (its own section: a full swell inside the note)
  sec.push({ notes: [{ t, d: 4.5, c: 500, v: 'a', a: 0.95, style: 'legato' }], params: { ...P, bloom: 1, phraseArc: 0, vibDelay: 0.9 }, voices: 1, panPos: 0, breathStagger: false });
  return sec;
}
export const ARTICULATION: VoxPreset = {
  id: 'articulation', name: 'Articulation: one mezzo, seven ways', seconds: 25,
  blurb: 'Legato scale, the same scale staccato, marcato, portamento leaps, breathy onsets, hard (glottal) onsets, and a messa di voce (soft → loud → soft on one note).',
  params: artNotes()[0].params, notes: () => artNotes()[0].notes, ensemble: artNotes,
  probe: { t0: 2.5, t1: 3.2, hz: singer({ fach: 'mezzo', age: 32, training: 0.85 }).center * Math.pow(2, 2 / 12) },
};

// ── breath and training: the same long phrase and the same passaggio, untrained vs. trained ──
function longPhrase(t0: number): VNote[] {
  const cs = [0, 200, 400, 200, 0, 400, 700, 500, 400, 200, 400, 500, 700, 900, 700, 500, 400, 200, 0];
  return cs.map((c, i) => ({ t: t0 + i * 0.62, d: i === cs.length - 1 ? 1.6 : 0.63, c, v: (['a', 'e', 'o', 'a'] as const)[i % 4], a: 0.8 }));
}
function passaggio(t0: number): VNote[] {
  // a slow fifth-and-octave climb from well below the first passaggio to above it, and back
  const cs = [0, 200, 400, 500, 700, 900, 1100, 1200, 1100, 900, 700, 500, 400, 200, 0];
  return cs.map((c, i) => ({ t: t0 + i * 0.4, d: i === cs.length - 1 ? 1.0 : 0.41, c, v: 'a', a: 0.8 }));
}
function trainingSecs(): Section[] {
  const out: Section[] = [];
  const pair: [SingerBody, number][] = [
    [{ fach: 'soprano', age: 24, training: 0.1, heightCm: 155, support: 0.2 }, 0.6],
    [{ fach: 'soprano', age: 24, training: 0.95, heightCm: 155 }, 15.0],
  ];
  for (const [b, t] of pair) {
    const s = singer(b);
    // start a fifth under her first passaggio so the climb crosses it in the middle
    const tonic = s.params.pass1Hz! * Math.pow(2, -7 / 12);
    out.push({ notes: [...passaggio(t), ...longPhrase(t + 7.3)], params: { ...s.params, tonicHz: tonic }, voices: 1, panPos: 0, breathStagger: false });
  }
  return out;
}
export const TRAINING: VoxPreset = {
  id: 'training-breath', name: 'Untrained vs. trained soprano: register break and breath', seconds: 37,
  blurb: 'An untrained soprano with little support climbs through her first passaggio (the voice flips) and then sings an 11-second phrase on one breath (it runs out: flat, breathy, shaky). Then a trained soprano of the same size does both: the registers blend and the breath holds.',
  params: trainingSecs()[0].params, notes: () => trainingSecs()[0].notes, ensemble: trainingSecs,
  probe: { t0: 0.7, t1: 1.0, hz: trainingSecs()[0].params.tonicHz! },
};

export const VOX_BODY: VoxPreset[] = [BODY_WOMEN, BODY_MEN, AGES_WOMEN, AGES_MEN, HEIGHTS, ARTICULATION, TRAINING];
