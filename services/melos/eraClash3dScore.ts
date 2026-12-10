// Era Clash 3D, Chapter I "The Falling Petal": the adaptive score (Otsu-no-ura, 1570s; wakō raiders
// on the harbour road, a hidden shrine glade in the forest, the city, the castle). Five looping cues,
// each one a Chora Studio project the game plays a bounce of, like 3d-ch1 (eraClash3dChoraProjects.ts):
//
//   3d-explore    72 bpm, D in-sen   forest road and town: koto, shakuhachi, harp, shamisen, cello, soft taiko
//   3d-combat    144 bpm, D in-sen   taiko ensemble, spiccato + marcato strings, tsugaru shamisen, koto
//   3d-boss      144 bpm, D in-sen   heavier: war taiko, biwa, double basses, 16th strings; the road theme returns
//   3d-shrine     64 bpm, D yo       the archangel Michael glade: VOX low choir, sul tasto strings, harp, koto
//   3d-narration  72 bpm, D in-sen   bed under story narration: muted koto, low strings
//
// Explore, combat and boss share the tonic, the scale and a 2:1 tempo (a 16th at 72 = an 8th at 144),
// so the game can crossfade them. Combat's theme opens with explore's rising fifth (D up to A).
//
// The instruments are the platform's physical models: TONOS koto / shamisen / biwa (real string
// physics, ABI 17+), ARCO strings (bowed, ABI 19), SOMA taiko, LYRA harp, PNEUMA shakuhachi, and for the
// shrine the VOX choir, which renderGroove does not bounce yet: it is rendered offline by
// scripts/games/eraClash3dVox.ts as an extra stem. No CORNU brass (the 25 dB dynamics test still
// fails), no AULOS (cones and jets were not trusted), no drone or pad synth (Kenne, 2026-11-10: the
// held ISON drone and LYRA oboe were a "whiny synth"). Everything sustained here is bowed or sung and moves.
//
// The Composer Council's notes on each brief (scripts/games/eraClash3dCouncil.ts) are in
// docs/era-clash-3d-score.md with what each one changed here.
//
// Form: intro · body · body · tail. The game loops the second body (its start carries the first
// body's tails), cut by scripts/games/buildEraClashAudio.ts music3d.
//
// Pure: no engine, no DOM.

import { emptyPad, type ArrangeTrack, type GrooveDoc, type MeloNote, type NoteEvent, type Pattern, type Scene, type SongSection } from './beats/grooveDoc';
import { SCENE_COLORS } from './beats/songSections';
import { humanizeDrumPattern } from './beats/patterns/humanizeDrums';
import { performHandDrum, type HandMood, type HandRole } from './beats/patterns/handDrumPerformer';
import { performDoc } from './beats/patterns/performNotes';
import { strokeKey } from './instruments/soma/handMap';
import { serializeTonosPatch, tonosPatchFor } from './instruments/tonos/patch';
import { newOrchestraPatch, serializeOrchestraPatch } from './instruments/orchestra/patch';
import { orchestraPresetById } from './instruments/orchestra/presets';
import { AR } from './instruments/orchestra/params';
import { COLORS, V, clamp, fx, patchFor, persona, presetName, seedOf, type Voice } from './eraClashChoraProjects';
import {
  B, DRUMS, TAIKO, VEL, kotsuIdea, midi, rep, shell, finish, somaTracks, stickRow, clipsFor,
  type Drum, type DrumParts, type SomaPad, type Span,
} from './eraClash3dChoraProjects';

/* ── Types ────────────────────────────────────────────────────────────────────────────────── */

interface Kotsu { strokes: string; role: HandRole; mood: HandMood }
interface SecDef {
  name: string;
  bars: number;
  /** melodic dynamic (MIDI velocity base) */
  dyn: number;
  taiko?: DrumParts;
  kotsu?: Kotsu;
  parts: Record<string, string>;
  /** crescendo across the section for every melodic part [from, to] × dyn */
  swell?: [number, number];
}
interface VoiceDef { v: Voice; tonos?: string; arco?: { preset: string; section?: number; ensemble?: number; artic?: number; params?: Record<number, number> } }

export interface Score3dCue {
  id: string; title: string; bpm: number; tonicPc: number; scale: string; key: string; blurb: string;
  drums: Drum[];
  voices: Record<string, VoiceDef>;
  intro: SecDef; body: SecDef[]; tail: SecDef;
  /** stem levels and loudness for the build script */
  mix: { music: number; soma: number; vox?: number; lufs: number };
  /** instruments, for the doc and the lab */
  uses: string[];
}

/* ── Voices ───────────────────────────────────────────────────────────────────────────────── */

const tonos = (preset: string, label: string, gainDb: number, pan: number): VoiceDef => ({ v: V('tonos', preset, label, gainDb, pan), tonos: preset });
const arco = (preset: string, label: string, gainDb: number, pan: number, o: Omit<NonNullable<VoiceDef['arco']>, 'preset'> = {}): VoiceDef =>
  ({ v: V('arco', preset, label, gainDb, pan), arco: { preset, ...o } });
const shaku = (gainDb: number, pan = -0.1): VoiceDef => ({ v: V('pneuma', 'pneuma-shakuhachi', 'Shakuhachi', gainDb, pan) });
const harp = (gainDb: number, pan = 0.3): VoiceDef => ({ v: V('lyra', 'lyra-harp', 'Harp', gainDb, pan) });

function patchOf(d: VoiceDef): Record<string, unknown> {
  if (d.tonos) return serializeTonosPatch(tonosPatchFor(d.tonos));
  if (d.arco) {
    const p = orchestraPresetById(d.arco.preset);
    if (!p) throw new Error(`eraClash3dScore: no ARCO preset ${d.arco.preset}`);
    // Smaller sections than the factory presets: the bounce simulates every player.
    const patch = newOrchestraPatch('arco', {
      ...p,
      section: d.arco.section ?? p.section, ensemble: d.arco.ensemble ?? p.ensemble, artic: d.arco.artic ?? p.artic,
      params: { ...p.params, ...(d.arco.section !== undefined ? { [AR.SECTION]: d.arco.section } : {}), ...(d.arco.ensemble !== undefined ? { [AR.ENSEMBLE]: d.arco.ensemble } : {}), ...(d.arco.artic !== undefined ? { [AR.ARTIC]: d.arco.artic } : {}), ...(d.arco.params ?? {}) },
    });
    return serializeOrchestraPatch(patch);
  }
  return patchFor(d.v);
}
function voiceName(d: VoiceDef): string {
  if (d.tonos) return tonosPatchFor(d.tonos).name;
  if (d.arco) return orchestraPresetById(d.arco.preset)?.name ?? d.arco.preset;
  return presetName(d.v);
}

const drum = (key: Drum['key'], gainDb: number): Drum => ({ ...DRUMS.find((d) => d.key === key)!, gainDb });

/* ── Phrases ──────────────────────────────────────────────────────────────────────────────── */

interface Ph { beat: number; len: number; keys: number[] }
/** "D5:1.5 Eb5:0.5 r:1 D3+A3:4" — lengths in beats; must fill no more than the section. */
function phrase(src: string, maxBeats: number, where: string): Ph[] {
  const out: Ph[] = [];
  let t = 0;
  for (const tok of src.split(/\s+/).filter((x) => x && x !== '|')) {
    const [n, l] = tok.split(':');
    const len = Number(l);
    if (!(len > 0)) throw new Error(`eraClash3dScore: bad length "${tok}" in ${where}`);
    if (n !== 'r') out.push({ beat: t, len, keys: n.split('+').map(midi) });
    t += len;
  }
  if (t > maxBeats + 1e-6) throw new Error(`eraClash3dScore: ${where} is ${t} beats, the section has ${maxBeats}`);
  return out;
}
/** Taiko string for a section: pads with rests, refuses overflow. */
function tk(s: string, bars: number): string {
  const x = B(s);
  if (x.length > bars * 16) throw new Error(`eraClash3dScore: taiko line longer than ${bars} bars: ${s}`);
  return x.padEnd(bars * 16, '-');
}
const x2 = (src: string) => `${src} ${src}`;
const x4 = (src: string) => `${src} ${src} ${src} ${src}`;

/* ══ 3d-explore ═══════════════════════════════════════════════════════════════════════════════
   D in-sen (D E♭ G A C), 72 bpm. Council: Elsbeth Moor (hint the theme long before stating it),
   Tavi Rook (one protagonist source: the shakuhachi), Iris Calder (keep it to four colours at a time),
   Severin Kade (an ostinato, then the same figure upside down), Aldric Vane (more contrast: one
   section drops to koto alone, one peaks with shakuhachi + cello in octaves). */

const KOTO_UP = 'D3:0.5 A3:0.5 D4:0.5 A4:1 G4:0.5 A4:1  G3:0.5 C4:0.5 G4:0.5 C5:1 A4:0.5 G4:1  D3:0.5 G3:0.5 D4:0.5 G4:1 Eb4:0.5 D4:1  D3:0.5 A3:0.5 D4:0.5 Eb4:1 D4:0.5 A3:1';
const KOTO_DOWN = 'A4:0.5 Eb4:0.5 D4:0.5 A3:1 C4:0.5 D4:1  G4:0.5 D4:0.5 C4:0.5 G3:1 A3:0.5 C4:1  C5:0.5 G4:0.5 D4:0.5 C4:1 D4:0.5 G4:1  A4:0.5 Eb4:0.5 D4:0.5 A3:1 G3:0.5 A3:1';
const ROAD_T1 = 'D4:1 A4:2 C5:1  D5:1.5 Eb5:0.5 D5:1 C5:1  A4:3 G4:1  A4:4';
const ROAD_T2 = 'C5:1 D5:2 A4:1  G4:1.5 A4:0.5 G4:1 Eb4:1  D4:3 Eb4:1  D4:4';
const HARP_LOW = 'D2+A2:4 r:4 G2+D3:4 r:4';
const HARP_ARP = 'D3:1 A3:1 D4:1 A3:1  C3:1 G3:1 C4:1 G3:1  G2:1 D3:1 G3:1 D3:1  D3:1 A3:1 Eb4:1 A3:1';
const SHAMI_EX = 'D3:1 r:0.5 A3:0.5 G3:1 A3:1  D3:1 r:0.5 A3:0.5 C4:1 A3:1  D3:1 r:0.5 G3:0.5 Eb3:1 G3:1  C4:0.5 A3:0.5 G3:1 D3:2';
const EX_HEART = 'o---------------|----------------|o-------.-------|----------------';
const EX_KOTSU: Kotsu = { strokes: 'T.......S.......', role: 'adlib', mood: 'tender' };

export const EXPLORE: Score3dCue = {
  id: '3d-explore', title: 'The Harbour Road', bpm: 72, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'Travel through the forest road and the town: koto ostinato and its mirror, a shakuhachi road theme hinted then stated, harp, a soft shamisen, a bowed cello line, a taiko heartbeat.',
  drums: [drum('o', -9), drum('chu', -13), drum('kotsu', -15)],
  voices: {
    koto: tonos('tonos-koto', 'Koto (TONOS)', -7, -0.25),
    shaku: shaku(-16), // sparse and low (Kenne liked it that way in 3d-ch1); at -11 it jumped the theme sections ~7 dB
    harp: harp(-13, 0.32),
    shami: tonos('tonos-shamisen-nagauta-clean', 'Shamisen (TONOS, nagauta)', -15, 0.22),
    cello: arco('arco-solo-cello-expressive', 'Cello (ARCO)', -12, 0.12),
  },
  intro: { name: 'Intro', bars: 2, dyn: 60, taiko: { o: tk('o---------------', 2) }, parts: { harp: 'D2+A2:4 r:4', koto: 'r:4 D4:1 A4:1 D5:2' } },
  body: [
    { name: 'Road · koto', bars: 4, dyn: 66, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_UP, harp: HARP_LOW, shaku: 'r:8 D4:1 A4:2 r:5' } },
    { name: 'Road · mirror', bars: 4, dyn: 70, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_DOWN, cello: 'D3:4 C3:4 G2:4 A2:4', shaku: 'r:4 D4:1 A4:2 C5:1 r:8' } },
    { name: 'Theme', bars: 4, dyn: 76, taiko: { o: tk(EX_HEART, 4), chu: tk('----------------|------o-o-------|----------------|------o-o-------', 4) }, kotsu: EX_KOTSU, parts: { shaku: ROAD_T1, koto: KOTO_UP, harp: HARP_LOW, shami: SHAMI_EX } },
    { name: 'Answer', bars: 4, dyn: 80, taiko: { o: tk(EX_HEART, 4), chu: tk('----------------|------o-o-------|----------------|------o-o-o-o---', 4) }, kotsu: EX_KOTSU, parts: { shaku: ROAD_T2, koto: KOTO_DOWN, cello: 'A3:2 G3:2 Eb3:4 D3:2 C3:2 D3:4', shami: SHAMI_EX } },
    { name: 'Clearing · koto alone', bars: 4, dyn: 56, parts: { koto: 'D4:2 A4:2 r:4 G4:2 Eb4:2 D4:4', harp: 'r:12 D5+A5:4' } },
    { name: 'Koto theme', bars: 4, dyn: 72, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: ROAD_T1, harp: HARP_ARP, cello: 'D3:8 C3:4 D3:4' } },
    { name: 'Peak', bars: 4, dyn: 90, taiko: { o: tk('x---------------|o-------o-------|x---------------|o-------o---o---', 4), chu: tk(rep('------o-o-------'), 4) }, kotsu: { strokes: 'T.....S.....T...', role: 'groove', mood: 'steady' },
      parts: { shaku: ROAD_T1, cello: 'D3:1 A3:2 C4:1  D4:1.5 Eb4:0.5 D4:1 C4:1  A3:3 G3:1  A3:4', koto: KOTO_UP, shami: SHAMI_EX, harp: HARP_LOW } },
    { name: 'Settle', bars: 4, dyn: 70, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_DOWN, cello: 'D3:4 C3:4 Eb3:4 D3:4', harp: 'D2+A2:4 r:12' } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 64, taiko: { o: tk('o---------------', 4) }, parts: { koto: 'D3+A3+D4:8', harp: 'D2+A2:8' } },
  mix: { music: 1.0, soma: 0.55, lufs: -16 },
  uses: ['TONOS koto', 'TONOS shamisen (nagauta)', 'PNEUMA shakuhachi', 'LYRA harp', 'ARCO solo cello', 'SOMA O-Daiko, Chu-Daiko, kotsuzumi role'],
};

/* ══ 3d-combat ════════════════════════════════════════════════════════════════════════════════
   D in-sen, 144 bpm (2× explore). Council: Tavi Rook (write the rhythm section first: the taiko
   are the 3d-ch1 ensemble's writing, then everything fits around them), Aldric Vane (theme opens
   with a rising fifth, answered stepwise), Brannoch Hale (one small motif, layered louder every
   pass: the string ostinato), Elsbeth Moor (a breakdown that really drops: the ma). */

const CT1 = 'D4:1 A4:1.5 G4:0.5 A4:1  C5:1 A4:1 G4:1 Eb4:1  D4:1 A4:1.5 G4:0.5 A4:1  Eb5:1 D5:1 C5:1 A4:1';
const CT2 = 'D5:1 C5:1.5 A4:0.5 G4:1  A4:1 G4:1 Eb4:1 D4:1  Eb4:1 G4:1.5 A4:0.5 C5:1  D5:2 D4:2';
const oct = (src: string, by: number) => src.replace(/([A-G](?:b|#)?)(\d)/g, (_, n: string, o: string) => `${n}${Number(o) + by}`);
const OST_BAR = 'D4:0.5 D4:0.5 Eb4:0.5 D4:0.5 D4:0.5 D4:0.5 C4:0.5 D4:0.5';
const OST = x4(OST_BAR);
const OST_RISE = `${x2(OST_BAR)} ${x2('D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 D4:0.25 D4:0.25 C4:0.25 D4:0.25 D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 G4:0.25 A4:0.25 C5:0.25 D5:0.25')}`;
const LOW_MARC = 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:2 A2:2';
const KOTO_8 = x4('D4:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5 G4:0.5 A4:0.5');
const SHAMI_PICK = 'r:12 D4:0.5 Eb4:0.5 G4:0.5 A4:0.5';
const BAT_KOTSU: Kotsu = { strokes: 'S...T..S..T.S...', role: 'groove', mood: 'intense' };

export const COMBAT: Score3dCue = {
  id: '3d-combat', title: 'Wakō on the Road', bpm: 144, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'Driving taiko ensemble (call and response, battle kizami, a ma breakdown and an oroshi rise) under a spiccato string ostinato, marcato low strings, a tsugaru shamisen theme and koto runs.',
  drums: [drum('o', -3), drum('chu', -6), drum('shime', -11), drum('hira', -7), drum('kotsu', -13)],
  voices: {
    shami: tonos('tonos-tsugaru-bachi-snap', 'Shamisen (TONOS, tsugaru)', -6, -0.2),
    ost: arco('arco-spiccato-strings', 'Spiccato strings (ARCO)', -12, 0.28, { section: 3 }),
    low: arco('arco-trailer-marcato', 'Marcato celli (ARCO)', -9, -0.12, { section: 3 }),
    str: arco('arco-full-strings', 'Strings (ARCO)', -12, 0.05, { section: 3, ensemble: 3 }),
    koto: tonos('tonos-koto-ikuta-tremolo', 'Koto (TONOS, square pick)', -12, 0.35),
    cello: arco('arco-solo-cello-expressive', 'Cello (ARCO)', -11, 0.1),
    shaku: shaku(-12),
  },
  intro: { name: 'Intro', bars: 4, dyn: 84, taiko: TAIKO.intro, parts: { low: 'r:12 D3:1 D3:1 D3:1 D3:1', shami: SHAMI_PICK } },
  body: [
    { name: 'Call 1', bars: 4, dyn: 84, taiko: TAIKO.call1, kotsu: { strokes: 'T.....S.....T...', role: 'groove', mood: 'steady' }, parts: { ost: OST, shami: SHAMI_PICK } },
    { name: 'Call 2', bars: 4, dyn: 90, taiko: TAIKO.call2, kotsu: { strokes: 'T.....S.....T...', role: 'fills', mood: 'steady' }, parts: { ost: OST, low: LOW_MARC, shami: SHAMI_PICK } },
    { name: 'Theme', bars: 4, dyn: 100, taiko: TAIKO.bat1, kotsu: BAT_KOTSU, parts: { shami: CT1, ost: OST, low: LOW_MARC } },
    { name: 'Answer', bars: 4, dyn: 104, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT2, ost: OST, low: LOW_MARC, koto: KOTO_8 } },
    { name: 'Theme + strings', bars: 4, dyn: 108, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1, str: oct(CT1, 1), ost: OST, low: LOW_MARC } },
    { name: 'Answer + strings', bars: 4, dyn: 112, taiko: TAIKO.bat4, parts: { shami: CT2, str: oct(CT2, 1), low: 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:1' } },
    { name: 'Ma · breakdown', bars: 4, dyn: 64, taiko: TAIKO.ma, kotsu: { strokes: 'T.......S...T.T.', role: 'break', mood: 'tender' }, parts: { koto: 'D4+A4:8 C4+G4:8', cello: 'D3:8 Eb3:4 D3:4', shaku: 'r:4 A4:1.5 G4:0.5 Eb4:1 r:5 D4:2 r:2' } },
    { name: 'Oroshi · rise', bars: 4, dyn: 76, swell: [0.75, 1.35], taiko: TAIKO.rise, parts: { ost: OST_RISE, low: 'D3:4 D3:4 D3:2 D3:2 D3:1 D3:1 D3:1 D3:1' } },
    { name: 'Theme (low)', bars: 4, dyn: 104, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT1, cello: oct(CT1, -1), ost: OST, koto: KOTO_8, low: LOW_MARC } },
    { name: 'Answer (low)', bars: 4, dyn: 106, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT2, cello: oct(CT2, -1), ost: OST, low: LOW_MARC } },
    { name: 'Tutti', bars: 4, dyn: 114, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1, str: oct(CT1, 1), koto: CT1, ost: OST, low: LOW_MARC } },
    { name: 'Tutti · into the call', bars: 4, dyn: 116, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT2, str: oct(CT2, 1), ost: OST, low: LOW_MARC } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 100, taiko: TAIKO.tail, parts: { low: 'D3:4', shami: 'D4+A4:2', str: 'D5+A5:4' } },
  mix: { music: 0.8, soma: 1.0, lufs: -16 },
  uses: ['SOMA taiko ensemble (O-Daiko, Chu-Daiko, Shime, hira and kotsuzumi roles)', 'TONOS shamisen (tsugaru)', 'TONOS koto (square pick)', 'ARCO spiccato strings, marcato celli, string ensemble, solo cello', 'PNEUMA shakuhachi (breakdown only)'],
};

/* ══ 3d-boss ══════════════════════════════════════════════════════════════════════════════════
   Same key and tempo as combat, heavier. Council: Aldric Vane (the combat motif transformed:
   augmented on the biwa, then fragmented), Brannoch Hale (a 16th string ostinato against long low
   notes), Severin Kade (a koto cell that locks like a machine and breaks), Lio Marchetti (a gentle
   motif returning as the saddest moment: the road theme from 3d-explore, on the shakuhachi, in the
   breakdown). Iris Calder's drones were declined (no held drones, Kenne's rule). */

const OST16_BAR = 'D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 D4:0.25 D4:0.25 C4:0.25 D4:0.25 D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 G4:0.25 Eb4:0.25 D4:0.25 C4:0.25';
const OST16 = x4(OST16_BAR);
const HAMMER = { o: rep('X---X---X---X---'), chu: rep('--X---X---X-X-X-'), shime: rep('X.x.X.x.X.x.X.x.'), hira: rep('X-------X-------') };
const BASS_PULSE = 'D2:1 D2:1 D2:1 D2:1  C2:1 C2:1 C2:1 C2:1  Eb2:1 Eb2:1 Eb2:1 Eb2:1  D2:1 D2:1 A1:1 A1:1';
const CT1_FRAG = 'D4:1 A4:1.5 G4:0.5 r:1  D4:1 A4:1.5 G4:0.5 r:1  Eb5:1 D5:1 C5:1 A4:1  D4:1 A4:1.5 G4:0.5 r:1';
const KOTO_CELL = x4('D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5');

export const BOSS: Score3dCue = {
  id: '3d-boss', title: 'The Wakō Captain', bpm: 144, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'The combat cue made heavier: the full taiko ensemble hammering, double basses, marcato celli, 16th spiccato strings, the combat motif augmented on a buzzing biwa then fragmented; the road theme returns on the shakuhachi in the breakdown.',
  drums: [drum('o', -2), drum('chu', -5), drum('shime', -10), drum('hira', -5), drum('kotsu', -13)],
  voices: {
    biwa: tonos('tonos-biwa-heike-buzz', 'Biwa (TONOS, heike)', -6, -0.18),
    shami: tonos('tonos-tsugaru-bachi-snap', 'Shamisen (TONOS, tsugaru)', -8, 0.2),
    ost: arco('arco-spiccato-strings', 'Spiccato strings (ARCO)', -12, 0.28, { section: 3 }),
    low: arco('arco-trailer-marcato', 'Marcato celli (ARCO)', -8, -0.1, { section: 3 }),
    bass: arco('arco-contrabass-dark', 'Double basses (ARCO)', -8, 0, { section: 2 }),
    str: arco('arco-full-strings', 'Strings (ARCO)', -11, 0.05, { section: 3, ensemble: 3 }),
    koto: tonos('tonos-koto-ikuta-tremolo', 'Koto (TONOS, square pick)', -13, 0.35),
    shaku: shaku(-9),
  },
  intro: { name: 'Intro', bars: 4, dyn: 96, taiko: { o: tk('X---------------|X---------------|X-------X-------|X---X---X-X-XXXX', 4), hira: tk('X---------------|X---------------|X-------X-------|X---X---X-X-XXXX', 4), shime: tk('----------------|----------------|----------------|x.x.x.x.xxxxXXXX', 4) }, parts: { bass: 'D2:4 D2:4 D2:4 D2:2 A1:2', biwa: 'D3:8 A3:8' } },
  body: [
    { name: 'Hammer · augmented', bars: 4, dyn: 104, taiko: HAMMER, parts: { biwa: 'D3:4 A3:4 G3:2 Eb3:2 D3:4', bass: BASS_PULSE, low: LOW_MARC } },
    { name: 'Hammer · 16ths', bars: 4, dyn: 108, taiko: HAMMER, kotsu: BAT_KOTSU, parts: { biwa: 'D3:4 A3:4 C4:2 A3:2 Eb4:4', bass: BASS_PULSE, low: LOW_MARC, ost: OST16 } },
    { name: 'Theme', bars: 4, dyn: 110, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { biwa: oct(CT1, -1), shami: CT1, ost: OST16, bass: BASS_PULSE } },
    { name: 'Answer', bars: 4, dyn: 112, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { biwa: oct(CT2, -1), shami: CT2, ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
    { name: 'Fragments', bars: 4, dyn: 116, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1_FRAG, biwa: oct(CT1_FRAG, -1), str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE } },
    { name: 'Strike · silence', bars: 4, dyn: 118, taiko: TAIKO.bat4, parts: { shami: CT2, str: oct(CT2, 1), bass: 'D2:2 D2:1 D2:1  C2:2 C2:1 C2:1  Eb2:2 Eb2:1 Eb2:1  D2:1', low: 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:1' } },
    { name: 'Lament · road theme', bars: 4, dyn: 74, taiko: { o: tk('x---------------|----------------|o---------------|----------------', 4) }, parts: { shaku: 'D4:2 A4:4 C5:2  D5:3 Eb5:1 D5:2 C5:2', bass: 'D2:8 C2:8', low: 'A2:8 G2:8' } },
    { name: 'Lament · cell', bars: 4, dyn: 70, taiko: { o: tk('x---------------|----------------|o-------o-------|----------------', 4) }, parts: { shaku: 'A4:6 G4:2 A4:8', koto: KOTO_CELL, bass: 'Eb2:8 D2:8', low: 'G2:8 A2:8' } },
    { name: 'Rise · the cell breaks', bars: 4, dyn: 80, swell: [0.75, 1.35], taiko: TAIKO.rise, parts: { koto: `${x2('D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5')} D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:2 r:4`, ost: OST_RISE, bass: 'D2:2 D2:2 D2:2 D2:2 D2:1 D2:1 D2:1 D2:1 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5' } },
    { name: 'Tutti theme', bars: 4, dyn: 116, taiko: { ...HAMMER, shime: rep('XxXxXxXxXxXxXxXx') }, kotsu: BAT_KOTSU, parts: { shami: CT1, biwa: oct(CT1, -1), str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
    { name: 'Tutti answer', bars: 4, dyn: 118, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT2, biwa: oct(CT2, -1), str: oct(CT2, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
    { name: 'Into the hammer', bars: 4, dyn: 118, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT1_FRAG, str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 110, taiko: TAIKO.tail, parts: { bass: 'D2:4', low: 'D3:4', biwa: 'D3+A3:4', str: 'D5+A5:4' } },
  mix: { music: 0.85, soma: 1.0, lufs: -16 },
  uses: ['SOMA taiko ensemble (all five roles, hammer patterns)', 'TONOS biwa (heike, sawari buzz)', 'TONOS shamisen (tsugaru)', 'TONOS koto (square pick)', 'ARCO double basses, marcato celli, 16th spiccato strings, string ensemble', 'PNEUMA shakuhachi (lament only)'],
};

/* ══ 3d-shrine ════════════════════════════════════════════════════════════════════════════════
   D yo (D E G A B: no semitones), 64 bpm, 16-bar loop = 60 s. Reverent, still, warm; not a church
   pastiche: no organ, no cadences in the hymn style, no Latin text. Council: Lio Marchetti (a small
   theme introduced on the koto, reprised by the strings at the turn), Tavi Rook (one source in front:
   the koto), Iris Calder (space). The council wanted minor/dorian and more contrast; declined: the
   glade has to be still, and yo is the warm Japanese pentatonic, not Western major.
   The VOX choir (low men, then soft women in the third phrase) is rendered by eraClash3dVox.ts. */

const SHRINE_T = 'D4:2 E4:1 G4:1  A4:3 B4:1  A4:2 G4:2  E4:4';
const SHRINE_T2 = 'G4:2 A4:1 B4:1  D5:3 B4:1  A4:2 G4:1 E4:1  D4:4';
const SHRINE_STR = 'D3+A3:4 G2+D3:4 E3+B3:4 A2+E3:4';

export const SHRINE: Score3dCue = {
  id: '3d-shrine', title: 'Glade of the Archangel', bpm: 64, tonicPc: 2, scale: 'yo', key: 'D yo',
  blurb: 'Still and warm: a low VOX choir breathing slow chords, sul tasto strings, a few harp notes, a small koto theme the strings take over; no drums.',
  drums: [],
  voices: {
    koto: tonos('tonos-koto', 'Koto (TONOS)', -9, -0.22),
    harp: harp(-14, 0.35),
    str: arco('arco-sul-tasto-film', 'Sul tasto strings (ARCO)', -12, 0.05, { section: 3 }),
    viola: arco('arco-viola-melancholy', 'Solo viola (ARCO)', -12, 0.15),
  },
  intro: { name: 'Intro', bars: 2, dyn: 56, parts: { harp: 'D3:1 A3:1 E4:2 r:4', str: 'D3+A3:8' } },
  body: [
    { name: 'Theme · koto', bars: 4, dyn: 64, parts: { koto: SHRINE_T, str: SHRINE_STR } },
    { name: 'Harp · breath', bars: 4, dyn: 58, parts: { harp: 'D3:1 A3:1 E4:1 B4:1 r:4  G3:1 D4:1 A4:1 E5:1 r:4', str: SHRINE_STR, koto: 'r:12 A4:2 G4:2' } },
    { name: 'Strings take the theme', bars: 4, dyn: 66, parts: { viola: oct(SHRINE_T2, -1), koto: 'r:8 B4:4 A4:4', str: SHRINE_STR } },
    { name: 'Return', bars: 4, dyn: 58, parts: { koto: 'D4:2 E4:1 G4:1 A4:4 r:8', harp: 'r:8 G3:1 D4:1 A4:2 r:4', str: 'D3+A3:4 G2+D3:4 E3+B3:4 A2+E3:4' } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 56, parts: { str: 'D3+A3:8', harp: 'D3:1 A3:1 E4:6' } },
  mix: { music: 1.0, soma: 0, vox: 0.22, lufs: -16 }, // choir ~1.5 dB under the instruments: a bed, not the lead
  uses: ['VOX choir (offline stem: 8 low men, 6 women in the third phrase)', 'ARCO sul tasto strings + solo viola', 'TONOS koto', 'LYRA harp'],
};

/* ══ 3d-narration ═════════════════════════════════════════════════════════════════════════════
   D in-sen, 72 bpm, 16-bar loop = 53 s. A bed under a narrator: nothing in the voice's range
   (roughly 100–400 Hz fundamentals stay sparse), no attacks louder than the koto's muted pluck.
   Council: Brannoch Hale (one small motif, repeated), Iris Calder (end on an unresolved chord: each
   pass closes on C and G, so the loop's return to D is the resolution). The council's call for more
   contrast was declined: a narration bed must not draw the ear. */

const NAR_MOTIF = 'D4:1 Eb4:1 A3:2 r:4';
export const NARRATION: Score3dCue = {
  id: '3d-narration', title: 'The Falling Petal (narration)', bpm: 72, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'A very quiet bed under story narration: a muted koto motif of three notes and slow low strings.',
  drums: [],
  voices: {
    koto: tonos('tonos-koto-hirajoshi-muted', 'Koto (TONOS, muted)', -8, -0.2),
    bass: arco('arco-contrabass-dark', 'Double basses (ARCO)', -14, 0.05, { section: 2, params: { [AR.DYNAMICS]: 0.4 } }),
    str: arco('arco-sul-tasto-film', 'Sul tasto celli (ARCO)', -15, 0.1, { section: 3, params: { [AR.DYNAMICS]: 0.4 } }),
  },
  intro: { name: 'Intro', bars: 2, dyn: 50, parts: { bass: 'D2:8' } },
  body: [
    { name: 'Motif', bars: 4, dyn: 56, parts: { koto: x2(NAR_MOTIF), bass: 'D2:8 C2:8', str: 'A2+D3:8 G2+C3:8' } },
    { name: 'Motif · answer', bars: 4, dyn: 56, parts: { koto: 'G4:1 A4:1 Eb4:2 r:4 D4:1 Eb4:1 A3:2 r:4', bass: 'Eb2:8 D2:8', str: 'G2+Eb3:8 A2+D3:8' } },
    { name: 'Open', bars: 4, dyn: 52, parts: { koto: 'r:8 C4:1 D4:1 G3:2 r:4', bass: 'G2:8 A2:8', str: 'D3+G3:8 C3+A3:8' } },
    { name: 'Unresolved', bars: 4, dyn: 54, parts: { koto: 'D4:1 Eb4:1 A3:2 r:4 C4:2 G3:2 r:4', bass: 'D2:8 C2:8', str: 'A2+D3:8 G2+C3:8' } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 50, parts: { bass: 'D2:8', koto: 'D4:1 Eb4:1 A3:2' } },
  mix: { music: 1.0, soma: 0, lufs: -17.5 },
  uses: ['TONOS koto (muted)', 'ARCO double basses + sul tasto celli'],
};

export const SCORE_3D: Score3dCue[] = [EXPLORE, COMBAT, BOSS, SHRINE, NARRATION];
export const score3dCue = (id: string) => SCORE_3D.find((c) => c.id === id || `eraclash-${c.id}` === id);

/* ── Form ─────────────────────────────────────────────────────────────────────────────────── */

export interface FormSpan extends Span { def: SecDef; key: string }
/** intro · body · body · tail; `bar` is 0-based. */
export function score3dForm(c: Score3dCue): FormSpan[] {
  const out: FormSpan[] = [];
  let bar = 0;
  const add = (def: SecDef, key: string, name: string) => { out.push({ sec: 'intro', name, bar, bars: def.bars, def, key }); bar += def.bars; };
  add(c.intro, 'intro', c.intro.name);
  for (let pass = 0; pass < 2; pass++) c.body.forEach((d, i) => add(d, `b${i}`, pass ? `${d.name} (loop)` : d.name));
  add(c.tail, 'tail', c.tail.name);
  return out;
}
export const score3dBars = (c: Score3dCue) => ({
  intro: c.intro.bars, body: c.body.reduce((s, d) => s + d.bars, 0), tail: c.tail.bars,
});

/* ── The project ──────────────────────────────────────────────────────────────────────────── */

function taikoFor(c: Score3dCue, pads: SomaPad[], key: string, def: SecDef): Pattern {
  const id = `ec3s_${c.id}_pat_${key}`, name = `Taiko · ${def.name}`, len = def.bars * 16;
  const steps: Pattern['steps'] = {};
  const melo: NonNullable<Pattern['melo']> = {};
  const parts = def.taiko ?? {};
  for (const p of pads) {
    if (p.drum.hand) {
      if (!def.kotsu) continue;
      const perf = performHandDrum({ rhythm: kotsuIdea(key, def.kotsu.strokes, 'Kotsuzumi role'), persona: persona('amara', 'shaker'), mood: def.kotsu.mood, role: def.kotsu.role, bars: def.bars, seed: seedOf(`${c.id}:kotsu:${key}`) });
      const lane: Record<number, MeloNote[]> = {};
      for (const s of perf.strokes) {
        if (s.step >= len) continue;
        const n: MeloNote = { semi: clamp(strokeKey(s.stroke, s.hand) + 12 * s.drum, -24, 24), v: s.vel, len: 1 };
        if (s.micro) n.micro = s.micro;
        (lane[s.step] ??= []).push(n);
      }
      if (Object.keys(lane).length) melo[p.padIdx] = lane;
      continue;
    }
    const s = parts[p.drum.key];
    if (!s) continue;
    const row = stickRow(s.slice(0, len), parts.ramp);
    if (Object.keys(row).length) steps[p.padIdx] = row;
  }
  const felt = Object.keys(steps).length
    ? humanizeDrumPattern({ id, name, length: len, steps }, persona('marcus', 'thunder'), seedOf(`${c.id}:feel:${key}`), 1, false).steps
    : steps;
  return { id, name, length: len, steps: felt, melo, groupIdx: 1 };
}

function partNotes(c: Score3dCue, role: string, form: FormSpan[]): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const s of form) {
    const src = s.def.parts[role];
    if (!src) continue;
    const beats = s.bars * 4;
    for (const ph of phrase(src, beats, `${c.id} ${s.name} ${role}`)) {
      const at = s.bar * 4 + ph.beat;
      const sw = s.def.swell ? s.def.swell[0] + (s.def.swell[1] - s.def.swell[0]) * (ph.beat / beats) : 1;
      const accent = Math.abs(ph.beat % 4) < 1e-6 ? 8 : Math.abs(ph.beat % 1) < 1e-6 ? 3 : 0;
      for (const key of ph.keys) out.push({ id: '', startBeats: at, lengthBeats: ph.len, key, vel: Math.round(clamp(s.def.dyn * sw + accent, 28, 127)) });
    }
  }
  return out;
}

export function buildScore3dGrooveDoc(cueOrProjectId: string, ownerId = 'eraclash-showcase'): GrooveDoc {
  const c = score3dCue(cueOrProjectId);
  if (!c) throw new Error(`Unknown Era Clash 3D score cue: ${cueOrProjectId}`);
  const tag = `ec3s_${c.id.replace(/[^a-z0-9]/gi, '')}`;
  const form = score3dForm(c);
  const groupName = 'SOMA · Taiko ensemble';
  const kit = Array.from({ length: 32 }, (_, i) => emptyPad(i));
  const doc = shell(`eraclash_${c.id}`, `Era Clash 3D · ${c.title}`, ownerId, c.bpm, { tonic: c.tonicPc, scale: c.scale }, kit, groupName);
  const bars = score3dBars(c);
  doc.loop = { on: true, startBeats: bars.intro * 4, endBeats: (bars.intro + bars.body) * 4 };

  const pads = somaTracks(tag, c.drums, kit, doc.arrangement);
  const seen = new Set<string>();
  form.forEach((s, i) => {
    if (seen.has(s.key)) return;
    seen.add(s.key);
    const pb = taikoFor(c, pads, s.key, s.def);
    doc.patterns.push(pb);
    doc.scenes.push({ id: `${tag}_scene_${s.key}`, name: s.def.name, color: SCENE_COLORS[i % SCENE_COLORS.length], slots: { 1: pb.id } } satisfies Scene);
  });
  doc.sections = form.map((s): SongSection => ({ id: `${tag}_sec_${s.bar}`, sceneId: `${tag}_scene_${s.key}`, bars: s.bars, name: s.name }));

  for (const [role, d] of Object.entries(c.voices)) {
    const notes = partNotes(c, role, form);
    if (!notes.length) continue;
    const trackId = `${tag}_trk_${role}`;
    const color = (COLORS as Record<string, string>)[d.v.type] ?? '#E8B86D';
    const t: ArrangeTrack = {
      id: trackId, kind: 'instrument', name: `${d.v.label} · ${d.v.type.toUpperCase()}`, color, mute: false, solo: false,
      gainDb: d.v.gainDb, pan: d.v.pan, clips: clipsFor(trackId, notes, form, color), armed: false, position: [d.v.pan, 0.1, -0.9],
      instrument: { type: d.v.type, patch: patchOf(d), presetName: voiceName(d) },
    };
    if (d.tonos?.startsWith('tonos-koto')) t.instrument!.noteFx = [fx('humanize', `${tag}_nfx_${role}`, { timing: 0.012, vel: 10, len: 0.1 })];
    doc.arrangement.push(t);
  }
  finish(doc, tag, groupName);
  performDoc(doc, seedOf(`eraclash3d:${c.id}`), 'cinematic');
  return doc;
}

/** Lab catalogue rows (same shape the 3d-ch1 projects use). */
export function score3dProjects() {
  return SCORE_3D.map((c) => {
    const b = score3dBars(c);
    const total = b.intro + 2 * b.body + b.tail;
    return {
      id: `eraclash-${c.id}`, cueId: c.id, title: `Era Clash 3D — ${c.title}`, era: 'Sengoku · The Falling Petal I', blurb: c.blurb, bpm: c.bpm,
      key: c.key, bars: total, durationSec: Math.round(total * 4 * 60 / c.bpm),
      soma: c.drums.map((d) => d.label), instruments: c.uses,
    };
  });
}

/** Seconds from the bounce's beat 0 (render anchor excluded) of the cue's sections: for the VOX stem. */
export function score3dTimeline(c: Score3dCue) {
  const spb = 60 / c.bpm;
  return score3dForm(c).map((s) => ({ key: s.key, name: s.name, t0: s.bar * 4 * spb, t1: (s.bar + s.bars) * 4 * spb, bars: s.bars }));
}

export { VEL };
