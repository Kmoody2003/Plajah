// Era Clash 3D, Chapter I "The Falling Petal": the adaptive score (Otsu-no-ura, 1570s; wakō raiders
// on the harbour road, a hidden shrine glade in the forest, the city, the castle). Five looping cues,
// each one a Chora Studio project the game plays a bounce of, like 3d-ch1 (eraClash3dChoraProjects.ts):
//
//   3d-explore    72 bpm, D in-sen   forest road and town: two kotos (ostinato + lead), harp, shamisen, cello, soft taiko
//   3d-combat    144 bpm, D in-sen   taiko ensemble, spiccato + marcato strings, tsugaru shamisen, koto
//   3d-boss      144 bpm, D in-sen   heavier: war taiko, biwa, double basses, 16th strings; the road theme returns
//   3d-shrine     64 bpm, D yo       the archangel Michael glade: VOX low choir, sul tasto strings, harp, koto
//   3d-narration  72 bpm, D in-sen   bed under story narration: muted koto, low strings
//
// Explore, combat and boss share the tonic, the scale and a 2:1 tempo (a 16th at 72 = an 8th at 144),
// so the game can crossfade them. Combat's theme opens with explore's rising fifth (D up to A).
//
// The instruments are the platform's physical models: TONOS koto / shamisen / biwa (real string
// physics, ABI 17+), ARCO strings (bowed, ABI 19), SOMA taiko, LYRA harp, and for the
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

import { emptyPad, type ArrangeTrack, type TrackAutomationLane, type AutomationPoint, type GrooveDoc, type MeloNote, type NoteEvent, type Pattern, type Scene, type SongSection } from './beats/grooveDoc';
import { SCENE_COLORS } from './beats/songSections';
import { humanizeDrumPattern } from './beats/patterns/humanizeDrums';
import { performHandDrum, type HandMood, type HandRole } from './beats/patterns/handDrumPerformer';
import { performDoc } from './beats/patterns/performNotes';
import { strokeKey } from './instruments/soma/handMap';
import { serializeTonosPatch, tonosPatchFor } from './instruments/tonos/patch';
import { newOrchestraPatch, serializeOrchestraPatch } from './instruments/orchestra/patch';
import { orchestraPresetById } from './instruments/orchestra/presets';
import { AR } from './instruments/orchestra/params';
import { newFulgurPatch, serializeFulgurPatch } from './instruments/fulgur/patch';
import { FG } from './instruments/fulgur/params';
import { newGravisPatch, serializeGravisPatch } from './instruments/gravis/patch';
import { COLORS, V, clamp, fx, patchFor, persona, presetName, rng, seedOf, type Voice } from './eraClashChoraProjects';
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
interface VoiceDef { v: Voice; tonos?: string; fulgur?: string; gravis?: string; arco?: { preset: string; section?: number; ensemble?: number; artic?: number; params?: Record<number, number> } }

export interface Score3dCue {
  id: string; title: string; bpm: number; tonicPc: number; scale: string; key: string; blurb: string;
  drums: Drum[];
  voices: Record<string, VoiceDef>;
  intro: SecDef; body: SecDef[]; tail: SecDef;
  /** stem levels and loudness for the build script */
  mix: { music: number; soma: number; vox?: number; lufs: number };
  /** instruments, for the doc and the lab */
  uses: string[];
  /** Adaptive layers (the game's live mix over the fixed cue): voice roles in the `lead` and `drive` layer
   *  stems; every other voice is the `bed`, and the SOMA stem is `drums`. The four sum to the fixed mix. */
  layers?: { lead: string[]; drive: string[] };
}
/** Layer stem names the lab bounces and the build script cuts (`drums` is the existing SOMA stem). */
export const SCORE_LAYERS = ['bed', 'lead', 'drive'] as const;
export type ScoreLayer = typeof SCORE_LAYERS[number];
/** Which layer a voice role belongs to. */
export function layerOf(c: Score3dCue, trackRole: string): ScoreLayer {
  const role = trackRole.replace(/-.*$/, ''); // a guitar take, "gtr-L-mute", is its part's role
  if (c.layers?.lead.includes(role)) return 'lead';
  if (c.layers?.drive.includes(role)) return 'drive';
  return 'bed';
}

/* ── Voices ───────────────────────────────────────────────────────────────────────────────── */

const tonos = (preset: string, label: string, gainDb: number, pan: number): VoiceDef => ({ v: V('tonos', preset, label, gainDb, pan), tonos: preset });
const arco = (preset: string, label: string, gainDb: number, pan: number, o: Omit<NonNullable<VoiceDef['arco']>, 'preset'> = {}): VoiceDef =>
  ({ v: V('arco', preset, label, gainDb, pan), arco: { preset, ...o } });
// The road theme's lead. It was the PNEUMA shakuhachi until 2026-12-10, when Kenne heard it as a "weird mosquito
// sound": solo bounces measured a 12–15 cent median pitch waver (plucked voices: 0.3–5.5), the strongest flutter
// of any voice and almost no fundamental (a thin whistle on the upper partials). The lines moved to a second
// koto, the heritage Fukuyama instrument (TONOS string physics, no sawari, no waver): two kotos, a melody and an
// accompaniment, is ordinary sōkyoku practice.
const lead = (gainDb: number, pan = -0.1): VoiceDef => tonos('tonos-fukuyama-kiri-koto', 'Lead koto (TONOS, Fukuyama)', gainDb, pan);
const harp = (gainDb: number, pan = 0.3): VoiceDef => ({ v: V('lyra', 'lyra-harp', 'Harp', gainDb, pan) });
/** FULGUR electric guitar (physical string, pickups, pedal, tube amps simulated from their schematics, miked cab;
 *  it replaced LYRA's electric on 2026-12-11), GRAVIS electric bass (physical string, pickups, amp, cab) and the
 *  AURA analog synth: the fights' edge, kept low. */
const gtr = (preset: string, label: string, gainDb: number, pan: number): VoiceDef => ({ v: V('fulgur' as Voice['type'], preset, label, gainDb, pan), fulgur: preset });
const ebass = (preset: string, label: string, gainDb: number, pan: number): VoiceDef => ({ v: V('gravis' as Voice['type'], preset, label, gainDb, pan), gravis: preset });
const synth = (preset: string, label: string, gainDb: number, pan: number): VoiceDef => ({ v: V('aura', preset, label, gainDb, pan) });

function patchOf(d: VoiceDef): Record<string, unknown> {
  if (d.fulgur) {
    const p = newFulgurPatch(d.fulgur);
    if (p.presetId !== d.fulgur) throw new Error(`eraClash3dScore: no FULGUR preset ${d.fulgur}`);
    return serializeFulgurPatch(p);
  }
  if (d.gravis) {
    const p = newGravisPatch(d.gravis);
    if (p.presetId !== d.gravis) throw new Error(`eraClash3dScore: no GRAVIS preset ${d.gravis}`);
    return serializeGravisPatch(p);
  }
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
   Tavi Rook (one protagonist source: the lead koto, once the shakuhachi), Iris Calder (keep it to four colours at a time),
   Severin Kade (an ostinato, then the same figure upside down), Aldric Vane (more contrast: one
   section drops to koto alone, one peaks with the lead koto + cello in octaves). */

const KOTO_UP = 'D3:0.5 A3:0.5 D4:0.5 A4:1 G4:0.5 A4:1  G3:0.5 C4:0.5 G4:0.5 C5:1 A4:0.5 G4:1  D3:0.5 G3:0.5 D4:0.5 G4:1 Eb4:0.5 D4:1  D3:0.5 A3:0.5 D4:0.5 Eb4:1 D4:0.5 A3:1';
const KOTO_DOWN = 'A4:0.5 Eb4:0.5 D4:0.5 A3:1 C4:0.5 D4:1  G4:0.5 D4:0.5 C4:0.5 G3:1 A3:0.5 C4:1  C5:0.5 G4:0.5 D4:0.5 C4:1 D4:0.5 G4:1  A4:0.5 Eb4:0.5 D4:0.5 A3:1 G3:0.5 A3:1';
export const ROAD_T1 = 'D4:1 A4:2 C5:1  D5:1.5 Eb5:0.5 D5:1 C5:1  A4:3 G4:1  A4:4';
export const ROAD_T2 = 'C5:1 D5:2 A4:1  G4:1.5 A4:0.5 G4:1 Eb4:1  D4:3 Eb4:1  D4:4';
const HARP_LOW = 'D2+A2:4 r:4 G2+D3:4 r:4';
const HARP_ARP = 'D3:1 A3:1 D4:1 A3:1  C3:1 G3:1 C4:1 G3:1  G2:1 D3:1 G3:1 D3:1  D3:1 A3:1 Eb4:1 A3:1';
const SHAMI_EX = 'D3:1 r:0.5 A3:0.5 G3:1 A3:1  D3:1 r:0.5 A3:0.5 C4:1 A3:1  D3:1 r:0.5 G3:0.5 Eb3:1 G3:1  C4:0.5 A3:0.5 G3:1 D3:2';
const EX_HEART = 'o---------------|----------------|o-------.-------|----------------';
const EX_KOTSU: Kotsu = { strokes: 'T.......S.......', role: 'adlib', mood: 'tender' };

export const EXPLORE: Score3dCue = {
  id: '3d-explore', title: 'The Harbour Road', bpm: 72, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'Travel through the forest road and the town: koto ostinato and its mirror, a lead-koto road theme hinted then stated, harp, a soft shamisen, a bowed cello line, a taiko heartbeat.',
  drums: [drum('o', -9), drum('chu', -13), drum('kotsu', -15)],
  voices: {
    koto: tonos('tonos-koto', 'Koto (TONOS)', -7, -0.25),
    lead: lead(-13, 0.3), // opposite the ostinato koto
    harp: harp(-13, 0.32),
    shami: tonos('tonos-shamisen-nagauta-clean', 'Shamisen (TONOS, nagauta)', -15, 0.22),
    cello: arco('arco-solo-cello-expressive', 'Cello (ARCO)', -12, 0.12),
    // Kenne 2026-12-11: "beautiful moments of strings getting lush, and it can pull back some". The full section
    // blooms under the theme, the koto theme and the peak, and is gone on the road and in the clearing.
    lush: arco('arco-full-strings', 'Lush strings (ARCO)', -15, -0.05, { section: 3, ensemble: 3 }),
  },
  intro: { name: 'Intro', bars: 2, dyn: 60, taiko: { o: tk('o---------------', 2) }, parts: { harp: 'D2+A2:4 r:4', koto: 'r:4 D4:1 A4:1 D5:2' } },
  body: [
    { name: 'Road · koto', bars: 4, dyn: 66, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_UP, harp: HARP_LOW, lead: 'r:8 D4:1 A4:2 r:5' } },
    { name: 'Road · mirror', bars: 4, dyn: 70, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_DOWN, cello: 'D3:4 C3:4 G2:4 A2:4', lead: 'r:4 D4:1 A4:2 C5:1 r:8', lush: 'r:8 D3+A3:8' } },
    { name: 'Theme', bars: 4, dyn: 76, taiko: { o: tk(EX_HEART, 4), chu: tk('----------------|------o-o-------|----------------|------o-o-------', 4) }, kotsu: EX_KOTSU, parts: { lead: ROAD_T1, koto: KOTO_UP, harp: HARP_LOW, shami: SHAMI_EX, lush: 'D3+A3+D4+A4:8 C3+G3+C4+G4:8' } },
    { name: 'Answer', bars: 4, dyn: 80, taiko: { o: tk(EX_HEART, 4), chu: tk('----------------|------o-o-------|----------------|------o-o-o-o---', 4) }, kotsu: EX_KOTSU, parts: { lead: ROAD_T2, koto: KOTO_DOWN, cello: 'A3:2 G3:2 Eb3:4 D3:2 C3:2 D3:4', shami: SHAMI_EX, lush: 'G2+D3+G3+C4:8 A2+D3+A3+C4:4 D3+A3+D4+A4:4' } },
    { name: 'Clearing · koto alone', bars: 4, dyn: 56, parts: { koto: 'D4:2 A4:2 r:4 G4:2 Eb4:2 D4:4', harp: 'r:12 D5+A5:4' } },
    { name: 'Koto theme', bars: 4, dyn: 72, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: ROAD_T1, harp: HARP_ARP, cello: 'D3:8 C3:4 D3:4', lush: 'D4+A4+D5:8 C4+G4+C5:4 D4+A4+D5:4' } },
    { name: 'Peak', bars: 4, dyn: 90, taiko: { o: tk('x---------------|o-------o-------|x---------------|o-------o---o---', 4), chu: tk(rep('------o-o-------'), 4) }, kotsu: { strokes: 'T.....S.....T...', role: 'groove', mood: 'steady' },
      parts: { lead: ROAD_T1, cello: 'D3:1 A3:2 C4:1  D4:1.5 Eb4:0.5 D4:1 C4:1  A3:3 G3:1  A3:4', koto: KOTO_UP, shami: SHAMI_EX, harp: HARP_LOW, lush: 'D3+A3+D4+A4+D5:4 C3+G3+C4+G4+C5:4 G2+D3+G3+D4+G4:4 A2+D3+A3+D4+A4:4' } },
    { name: 'Settle', bars: 4, dyn: 70, taiko: { o: tk(EX_HEART, 4) }, kotsu: EX_KOTSU, parts: { koto: KOTO_DOWN, cello: 'D3:4 C3:4 Eb3:4 D3:4', harp: 'D2+A2:4 r:12', lush: 'D3+A3+D4:6 r:10' } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 64, taiko: { o: tk('o---------------', 4) }, parts: { koto: 'D3+A3+D4:8', harp: 'D2+A2:8' } },
  mix: { music: 1.0, soma: 0.55, vox: 0.13, lufs: -16 }, // low men's chorus on the road theme (eraClash3dVoxCalls.ts)
  layers: { lead: ['lead'], drive: ['shami'] },
  uses: ['TONOS koto', 'TONOS shamisen (nagauta)', 'TONOS lead koto (Fukuyama)', 'LYRA harp', 'ARCO solo cello', 'ARCO full strings (lush, theme/peak only)', 'SOMA O-Daiko, Chu-Daiko, kotsuzumi role'],
};

/* ══ 3d-combat ════════════════════════════════════════════════════════════════════════════════
   D in-sen, 144 bpm (2× explore). Council: Tavi Rook (write the rhythm section first: the taiko
   are the 3d-ch1 ensemble's writing, then everything fits around them), Aldric Vane (theme opens
   with a rising fifth, answered stepwise), Brannoch Hale (one small motif, layered louder every
   pass: the string ostinato), Elsbeth Moor (a breakdown that really drops: the ma). */

export const CT1 = 'D4:1 A4:1.5 G4:0.5 A4:1  C5:1 A4:1 G4:1 Eb4:1  D4:1 A4:1.5 G4:0.5 A4:1  Eb5:1 D5:1 C5:1 A4:1';
export const CT2 = 'D5:1 C5:1.5 A4:0.5 G4:1  A4:1 G4:1 Eb4:1 D4:1  Eb4:1 G4:1.5 A4:0.5 C5:1  D5:2 D4:2';
const oct = (src: string, by: number) => src.replace(/([A-G](?:b|#)?)(\d)/g, (_, n: string, o: string) => `${n}${Number(o) + by}`);
const OST_BAR = 'D4:0.5 D4:0.5 Eb4:0.5 D4:0.5 D4:0.5 D4:0.5 C4:0.5 D4:0.5';
const OST = x4(OST_BAR);
const OST_RISE = `${x2(OST_BAR)} ${x2('D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 D4:0.25 D4:0.25 C4:0.25 D4:0.25 D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 G4:0.25 A4:0.25 C5:0.25 D5:0.25')}`;
const LOW_MARC = 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:2 A2:2';
const KOTO_8 = x4('D4:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5 G4:0.5 A4:0.5');
const SHAMI_PICK = 'r:12 D4:0.5 Eb4:0.5 G4:0.5 A4:0.5';
/* The fights' edge (Kenne 2026-12-11: "more cinematic orchestration, some synth, not too much but a little edge,
   a djent electric guitar phrase but more post-punk grunge, subtle hints"): a grunge-fuzz guitar that chugs in
   syncopated djent cells only in some sections, a post-punk chime guitar line in the rise, a gated analog pulse
   under the taiko (short notes: no pad, no held synth tone), and the string section widened into chords and basses.
   All of it sits under the taiko and the theme. */
const CHUG = 'D2+A2:0.75 D2+A2:0.75 r:0.5 C2+G2:0.75 D2+A2:0.75 r:0.5';
const CHUG4 = `${CHUG} ${CHUG} ${CHUG} G2+D3:2 r:2`;
const HINT = x4('r:2 D2+A2:0.5 r:0.25 D2+A2:0.25 D2+A2:0.5 r:0.5');
const WALL = 'D2+A2+D3:4 C2+G2+C3:4 G2+D3+G3:4 D2+A2+D3:4';
const PP_LINE = 'A4:0.5 D5:0.5 A4:0.5 G4:0.5 Eb4:1 D4:1  A4:0.5 D5:0.5 C5:0.5 A4:0.5 G4:2  A4:0.5 D5:0.5 A4:0.5 G4:0.5 Eb4:1 G4:1  A4:0.5 C5:0.5 D5:1 r:2';
const pulseBar = (n: string) => x4(`${n}2:0.25 ${n}3:0.25 ${n}2:0.25 ${n}3:0.25`);
const PULSE = `${pulseBar('D')} ${pulseBar('D')} ${pulseBar('C')} ${pulseBar('D')}`;
const CHORDS = 'D3+A3+D4:4 C3+G3+C4:4 Eb3+G3+C4:4 D3+A3+D4:4';
const BASS_LONG = 'D2:4 C2:4 Eb2:4 D2:2 A1:2';
/** GRAVIS under the long ARCO basses: picked 8ths on the same roots with a push into beat 3 (post-punk drive). */
const eb8 = (r: string, beats: 2 | 4) => beats === 4 ? `${r}:0.5 ${r}:0.5 ${r}:0.5 ${r}:0.25 ${r}:0.25 ${r}:0.5 ${r}:0.5 ${r}:0.5 ${r}:0.5` : `${r}:0.5 ${r}:0.5 ${r}:0.5 ${r}:0.5`;
const EB_LONG = `${eb8('D2', 4)} ${eb8('C2', 4)} ${eb8('Eb2', 4)} ${eb8('D2', 2)} ${eb8('A1', 2)}`;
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
    lead: lead(-9, -0.32),
    chord: arco('arco-full-strings', 'String chords (ARCO)', -16, -0.05, { section: 3, ensemble: 3 }),
    bass: arco('arco-contrabass-dark', 'Double basses (ARCO)', -11, 0, { section: 2 }),
    gtr: gtr('alt-fuzz-wall', 'Guitar (FULGUR, grunge fuzz wall)', -8, -0.38),
    ebass: ebass('rock-classic-tube-stack', 'Electric bass (GRAVIS, tube stack)', -15, 0.1),
    pp: gtr('classic-chime-jangle', 'Guitar (FULGUR, post-punk chime)', -11, 0.4),
    syn: synth('aura-phaedra-seq-74', 'Synth pulse (AURA)', -15, 0.18),
  },
  intro: { name: 'Intro', bars: 4, dyn: 84, taiko: TAIKO.intro, parts: { low: 'r:12 D3:1 D3:1 D3:1 D3:1', shami: SHAMI_PICK } },
  body: [
    { name: 'Call 1', bars: 4, dyn: 84, taiko: TAIKO.call1, kotsu: { strokes: 'T.....S.....T...', role: 'groove', mood: 'steady' }, parts: { ost: OST, shami: SHAMI_PICK, syn: PULSE } },
    { name: 'Call 2', bars: 4, dyn: 90, taiko: TAIKO.call2, kotsu: { strokes: 'T.....S.....T...', role: 'fills', mood: 'steady' }, parts: { ost: OST, low: LOW_MARC, shami: SHAMI_PICK, gtr: HINT, syn: PULSE } },
    { name: 'Theme', bars: 4, dyn: 100, taiko: TAIKO.bat1, kotsu: BAT_KOTSU, parts: { shami: CT1, ost: OST, low: LOW_MARC } },
    { name: 'Answer', bars: 4, dyn: 104, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT2, ost: OST, low: LOW_MARC, koto: KOTO_8, chord: CHORDS } },
    { name: 'Theme + strings', bars: 4, dyn: 108, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1, str: oct(CT1, 1), ost: OST, low: LOW_MARC, bass: BASS_LONG, gtr: CHUG4 } },
    { name: 'Answer + strings', bars: 4, dyn: 112, taiko: TAIKO.bat4, parts: { shami: CT2, str: oct(CT2, 1), low: 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:1', bass: BASS_LONG, chord: CHORDS } },
    { name: 'Ma · breakdown', bars: 4, dyn: 64, taiko: TAIKO.ma, kotsu: { strokes: 'T.......S...T.T.', role: 'break', mood: 'tender' }, parts: { koto: 'D4+A4:8 C4+G4:8', cello: 'D3:8 Eb3:4 D3:4', lead: 'r:4 A4:1.5 G4:0.5 Eb4:1 r:5 D4:2 r:2' } },
    { name: 'Oroshi · rise', bars: 4, dyn: 76, swell: [0.75, 1.35], taiko: TAIKO.rise, parts: { ost: OST_RISE, low: 'D3:4 D3:4 D3:2 D3:2 D3:1 D3:1 D3:1 D3:1', pp: PP_LINE, syn: PULSE } },
    { name: 'Theme (low)', bars: 4, dyn: 104, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT1, cello: oct(CT1, -1), ost: OST, koto: KOTO_8, low: LOW_MARC } },
    { name: 'Answer (low)', bars: 4, dyn: 106, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT2, cello: oct(CT2, -1), ost: OST, low: LOW_MARC, chord: CHORDS, gtr: HINT } },
    { name: 'Tutti', bars: 4, dyn: 114, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1, str: oct(CT1, 1), koto: CT1, ost: OST, low: LOW_MARC, bass: BASS_LONG, chord: CHORDS, gtr: WALL, syn: PULSE } },
    { name: 'Tutti · into the call', bars: 4, dyn: 116, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT2, str: oct(CT2, 1), ost: OST, low: LOW_MARC, bass: BASS_LONG, gtr: CHUG4 } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 100, taiko: TAIKO.tail, parts: { low: 'D3:4', shami: 'D4+A4:2', str: 'D5+A5:4' } },
  mix: { music: 0.8, soma: 1.0, vox: 1.9, lufs: -16 }, // low men's war chant
  layers: { lead: ['shami', 'lead', 'pp'], drive: ['ost', 'low', 'str', 'bass', 'ebass', 'chord', 'gtr', 'syn'] },
  uses: ['SOMA taiko ensemble (O-Daiko, Chu-Daiko, Shime, hira and kotsuzumi roles)', 'TONOS shamisen (tsugaru)', 'TONOS koto (square pick)', 'ARCO spiccato strings, marcato celli, string ensemble + chords, double basses, solo cello', 'TONOS lead koto (breakdown only)', 'FULGUR electric guitars (grunge fuzz chugs, post-punk chime line; low)', 'GRAVIS electric bass (picked 8ths on a tube stack under the long basses)', 'AURA gated analog pulse (low)'],
};

/* ══ 3d-boss ══════════════════════════════════════════════════════════════════════════════════
   Same key and tempo as combat, heavier. Council: Aldric Vane (the combat motif transformed:
   augmented on the biwa, then fragmented), Brannoch Hale (a 16th string ostinato against long low
   notes), Severin Kade (a koto cell that locks like a machine and breaks), Lio Marchetti (a gentle
   motif returning as the saddest moment: the road theme from 3d-explore, on the lead koto, in the
   breakdown). Iris Calder's drones were declined (no held drones, Kenne's rule). */

const OST16_BAR = 'D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 D4:0.25 D4:0.25 C4:0.25 D4:0.25 D4:0.25 D4:0.25 Eb4:0.25 D4:0.25 G4:0.25 Eb4:0.25 D4:0.25 C4:0.25';
const OST16 = x4(OST16_BAR);
const HAMMER = { o: rep('X---X---X---X---'), chu: rep('--X---X---X-X-X-'), shime: rep('X.x.X.x.X.x.X.x.'), hira: rep('X-------X-------') };
const BASS_PULSE = 'D2:1 D2:1 D2:1 D2:1  C2:1 C2:1 C2:1 C2:1  Eb2:1 Eb2:1 Eb2:1 Eb2:1  D2:1 D2:1 A1:1 A1:1';
/** GRAVIS under the boss's pulsing ARCO basses: a gallop that locks with the hammer taiko. */
const ebG = (r: string, beats: 2 | 4) => beats === 4 ? `${r}:0.75 ${r}:0.25 ${r}:0.5 ${r}:0.5 ${r}:0.75 ${r}:0.25 ${r}:1` : `${r}:0.75 ${r}:0.25 ${r}:1`;
const EB_PULSE = `${ebG('D2', 4)} ${ebG('C2', 4)} ${ebG('Eb2', 4)} ${ebG('D2', 2)} ${ebG('A1', 2)}`;
const CT1_FRAG = 'D4:1 A4:1.5 G4:0.5 r:1  D4:1 A4:1.5 G4:0.5 r:1  Eb5:1 D5:1 C5:1 A4:1  D4:1 A4:1.5 G4:0.5 r:1';
const KOTO_CELL = x4('D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5');

export const BOSS: Score3dCue = {
  id: '3d-boss', title: 'The Wakō Captain', bpm: 144, tonicPc: 2, scale: 'in-sen', key: 'D in-sen',
  blurb: 'The combat cue made heavier: the full taiko ensemble hammering, double basses, marcato celli, 16th spiccato strings, the combat motif augmented on a buzzing biwa then fragmented; the road theme returns on the lead koto in the breakdown.',
  drums: [drum('o', -2), drum('chu', -5), drum('shime', -10), drum('hira', -5), drum('kotsu', -13)],
  voices: {
    biwa: tonos('tonos-biwa-heike-buzz', 'Biwa (TONOS, heike)', -6, -0.18),
    shami: tonos('tonos-tsugaru-bachi-snap', 'Shamisen (TONOS, tsugaru)', -8, 0.2),
    ost: arco('arco-spiccato-strings', 'Spiccato strings (ARCO)', -12, 0.28, { section: 3 }),
    low: arco('arco-trailer-marcato', 'Marcato celli (ARCO)', -8, -0.1, { section: 3 }),
    bass: arco('arco-contrabass-dark', 'Double basses (ARCO)', -8, 0, { section: 2 }),
    str: arco('arco-full-strings', 'Strings (ARCO)', -11, 0.05, { section: 3, ensemble: 3 }),
    koto: tonos('tonos-koto-ikuta-tremolo', 'Koto (TONOS, square pick)', -13, 0.35),
    lead: lead(-6, -0.32),
    chord: arco('arco-full-strings', 'String chords (ARCO)', -15, -0.05, { section: 3, ensemble: 3 }),
    gtr: gtr('metal-modern-tight', 'Guitar (FULGUR, tight modern rhythm)', -8, -0.4),
    ebass: ebass('metal-drop-d-grind', 'Electric bass (GRAVIS, drop-D grind)', -14, 0.08),
    fuzz: gtr('alt-fuzz-wall', 'Guitar (FULGUR, grunge fuzz wall)', -7, 0.4),
    pp: gtr('classic-chime-jangle', 'Guitar (FULGUR, post-punk chime)', -10, 0.35),
    syn: synth('aura-phaedra-seq-74', 'Synth pulse (AURA)', -14, 0.15),
  },
  intro: { name: 'Intro', bars: 4, dyn: 96, taiko: { o: tk('X---------------|X---------------|X-------X-------|X---X---X-X-XXXX', 4), hira: tk('X---------------|X---------------|X-------X-------|X---X---X-X-XXXX', 4), shime: tk('----------------|----------------|----------------|x.x.x.x.xxxxXXXX', 4) }, parts: { bass: 'D2:4 D2:4 D2:4 D2:2 A1:2', biwa: 'D3:8 A3:8' } },
  body: [
    { name: 'Hammer · augmented', bars: 4, dyn: 104, taiko: HAMMER, parts: { biwa: 'D3:4 A3:4 G3:2 Eb3:2 D3:4', bass: BASS_PULSE, low: LOW_MARC, syn: PULSE } },
    { name: 'Hammer · 16ths', bars: 4, dyn: 108, taiko: HAMMER, kotsu: BAT_KOTSU, parts: { biwa: 'D3:4 A3:4 C4:2 A3:2 Eb4:4', bass: BASS_PULSE, low: LOW_MARC, ost: OST16, gtr: x4('D2+A2:0.5 D2+A2:0.25 r:0.25 D2+A2:0.5 r:0.5 D2+A2:0.25 D2+A2:0.25 r:0.5 D2+A2:0.75 r:0.25') } },
    { name: 'Theme', bars: 4, dyn: 110, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { biwa: oct(CT1, -1), shami: CT1, ost: OST16, bass: BASS_PULSE, chord: CHORDS, fuzz: 'D2+A2+D3:8 C2+G2+C3:8' } },
    { name: 'Answer', bars: 4, dyn: 112, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { biwa: oct(CT2, -1), shami: CT2, ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
    { name: 'Fragments', bars: 4, dyn: 116, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT1_FRAG, biwa: oct(CT1_FRAG, -1), str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE } },
    { name: 'Strike · silence', bars: 4, dyn: 118, taiko: TAIKO.bat4, parts: { shami: CT2, str: oct(CT2, 1), bass: 'D2:2 D2:1 D2:1  C2:2 C2:1 C2:1  Eb2:2 Eb2:1 Eb2:1  D2:1', low: 'D3:2 D3:1 D3:1  C3:2 C3:1 C3:1  Eb3:2 Eb3:1 Eb3:1  D3:1', fuzz: 'D2+A2+D3:1 r:1 C2+G2+C3:1 r:1 G2+D3+G3:1 r:1 D2+A2+D3:2 r:8' } },
    { name: 'Lament · road theme', bars: 4, dyn: 74, taiko: { o: tk('x---------------|----------------|o---------------|----------------', 4) }, parts: { lead: 'D4:2 A4:4 C5:2  D5:3 Eb5:1 D5:2 C5:2', bass: 'D2:8 C2:8', low: 'A2:8 G2:8' } },
    { name: 'Lament · cell', bars: 4, dyn: 70, taiko: { o: tk('x---------------|----------------|o-------o-------|----------------', 4) }, parts: { lead: 'A4:6 G4:2 A4:8', koto: KOTO_CELL, bass: 'Eb2:8 D2:8', low: 'G2:8 A2:8' } },
    { name: 'Rise · the cell breaks', bars: 4, dyn: 80, swell: [0.75, 1.35], taiko: TAIKO.rise, parts: { koto: `${x2('D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:0.5 A4:0.5 C5:0.5 A4:0.5')} D5:0.5 A4:0.5 Eb5:0.5 A4:0.5 D5:2 r:4`, pp: PP_LINE, syn: PULSE, ost: OST_RISE, bass: 'D2:2 D2:2 D2:2 D2:2 D2:1 D2:1 D2:1 D2:1 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5 D2:0.5' } },
    { name: 'Tutti theme', bars: 4, dyn: 116, taiko: { ...HAMMER, shime: rep('XxXxXxXxXxXxXxXx') }, kotsu: BAT_KOTSU, parts: { shami: CT1, biwa: oct(CT1, -1), str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC, chord: CHORDS, gtr: CHUG4 } },
    { name: 'Tutti answer', bars: 4, dyn: 118, taiko: TAIKO.bat3, kotsu: BAT_KOTSU, parts: { shami: CT2, biwa: oct(CT2, -1), str: oct(CT2, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC, fuzz: WALL, syn: PULSE } },
    { name: 'Into the hammer', bars: 4, dyn: 118, taiko: TAIKO.bat2, kotsu: BAT_KOTSU, parts: { shami: CT1_FRAG, str: oct(CT1, 1), ost: OST16, bass: BASS_PULSE, low: LOW_MARC } },
  ],
  tail: { name: 'Tail', bars: 4, dyn: 110, taiko: TAIKO.tail, parts: { bass: 'D2:4', low: 'D3:4', biwa: 'D3+A3:4', str: 'D5+A5:4' } },
  mix: { music: 0.85, soma: 1.0, vox: 2.0, lufs: -16 }, // low men's war chant, hushed in the lament
  layers: { lead: ['shami', 'biwa', 'lead', 'pp'], drive: ['ost', 'low', 'bass', 'ebass', 'str', 'chord', 'gtr', 'fuzz', 'syn'] },
  uses: ['SOMA taiko ensemble (all five roles, hammer patterns)', 'TONOS biwa (heike, sawari buzz)', 'TONOS shamisen (tsugaru)', 'TONOS koto (square pick)', 'ARCO double basses, marcato celli, 16th spiccato strings, string ensemble + chords', 'TONOS lead koto (lament only)', 'FULGUR electric guitars (tight modern chugs, grunge fuzz walls, post-punk chime line; low)', 'GRAVIS electric bass (drop-D gallop under the pulsing basses)', 'AURA gated analog pulse (low)'],
};

/** The electric bass doubles the ARCO basses' roots wherever they drive: picked 8ths in combat, a gallop in the boss. */
for (const [cue, from, line] of [[COMBAT, BASS_LONG, EB_LONG], [BOSS, BASS_PULSE, EB_PULSE]] as const) {
  for (const sec of cue.body) if (sec.parts.bass === from) sec.parts.ebass = line;
}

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
/** Body sections in loop order with a 0–1 energy (their melodic dynamic, scaled within the cue): the game's
 *  phrase director jumps between them by intensity. */
export function score3dSections(c: Score3dCue) {
  const dyn = c.body.map((d) => d.dyn * (d.swell ? (d.swell[0] + d.swell[1]) / 2 : 1));
  const lo = Math.min(...dyn), hi = Math.max(...dyn);
  let bar = 0;
  return c.body.map((d, i) => { const r = { name: d.name, bar, bars: d.bars, energy: hi > lo ? (dyn[i] - lo) / (hi - lo) : 0.5 }; bar += d.bars; return r; });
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

/* ══ Expression (Kenne 2026-12-11: "more diverse expression and emotions", "the traditional instruments more
   realistic") ═══════════════════════════════════════════════════════════════════════════════════════════════
   A player shapes every phrase; the grid alone reads as a machine. Three things are written here, each by the
   section's mood:
   · phrase dynamics: a breath arc across each 2-bar phrase, the melody's high notes leaning out, the last note
     of a phrase let go (applied to every pitched part of the adaptive cues);
   · left-hand pitch on the plucked lines (lead koto, shamisen, biwa) as a pitch-bend lane, the techniques the
     instruments really use: oshi-de (press behind the bridge, up a semitone or whole tone, and let go), yuri
     (the slow pressed vibrato on a long note), suri (the shamisen's slide into an accent), hiki-iro (the pull
     down at a phrase end); one lane per part, so only single-note lines get them;
   · bow dynamics on the string chords (CC11): a slow swell to full and a pull back, the "lush" moments. */
type Mood = 'tender' | 'yearning' | 'fierce' | 'grief';
function moodOf(c: Score3dCue, s: FormSpan): Mood {
  if (c.id === '3d-explore') return s.def.dyn >= 76 ? 'yearning' : 'tender';
  if (/lament|ma ·|oroshi/i.test(s.name)) return 'grief';
  return 'fierce';
}
const ARC: Record<Mood, number> = { tender: 9, yearning: 14, fierce: 7, grief: 16 };
/** bend range of the plucked voices, semitones (tonos presets BEND: koto 3, others 2) */
const BEND_SEMIS = (preset?: string) => (preset?.includes('koto') ? 3 : 2);
const BEND_ROLES = new Set(['lead', 'shami', 'biwa']);
const SWELL_ROLES = new Set(['lush', 'chord']);

function partNotes(c: Score3dCue, role: string, form: FormSpan[]): NoteEvent[] {
  const out: NoteEvent[] = [];
  const shaped = !!c.layers;
  for (const s of form) {
    const src = s.def.parts[role];
    if (!src) continue;
    const beats = s.bars * 4;
    const phs = phrase(src, beats, `${c.id} ${s.name} ${role}`);
    const mood = moodOf(c, s);
    const mean = phs.length ? phs.reduce((m, p) => m + p.keys[0], 0) / phs.length : 60;
    phs.forEach((ph, i) => {
      const at = s.bar * 4 + ph.beat;
      const sw = s.def.swell ? s.def.swell[0] + (s.def.swell[1] - s.def.swell[0]) * (ph.beat / beats) : 1;
      const accent = Math.abs(ph.beat % 4) < 1e-6 ? 8 : Math.abs(ph.beat % 1) < 1e-6 ? 3 : 0;
      let shape = 0;
      if (shaped) {
        const pos = (ph.beat % 8) / 8; // 2-bar phrase
        shape += ARC[mood] * (Math.sin(Math.PI * Math.min(1, pos * 1.15)) - 0.45);
        shape += clamp((ph.keys[0] - mean) * (mood === 'fierce' ? 0.4 : 0.7), -8, 8);
        const next = phs[i + 1];
        if (!next || next.beat - (ph.beat + ph.len) >= 1) shape -= mood === 'fierce' ? 4 : 9; // let the last note go
      }
      for (const key of ph.keys) out.push({ id: '', startBeats: at, lengthBeats: ph.len, key, vel: Math.round(clamp(s.def.dyn * sw + accent + shape, 24, 127)) });
    });
  }
  return out;
}

/* ══ The stage (Kenne 2026-12-11: "more immersive placement in the sound field, spatial") ══════════════════
   One room, every player seated in it: the soloists close and fairly dry, the koto and harp a step behind,
   the string section further back (violins left, celli and basses right, the chords spread across the back),
   the electric guitars out at the sides and the synth pulse at the very back. Each voice's position goes to the
   engine (azimuth + distance: pan and distance fall-off), its reverb send rises with depth, and every voice
   shares one hall size so it reads as one space. Gains are put back for the fall-off, less a little for depth. */
interface Seat { az: number; dist: number; wet: number }
const STAGE: Record<string, Seat> = {
  lead: { az: -12, dist: 1.0, wet: 0.15 }, shami: { az: 16, dist: 1.05, wet: 0.13 }, biwa: { az: -20, dist: 1.1, wet: 0.15 },
  koto: { az: -30, dist: 1.25, wet: 0.2 }, harp: { az: 30, dist: 1.35, wet: 0.24 },
  ost: { az: -26, dist: 1.6, wet: 0.26 }, str: { az: -16, dist: 1.7, wet: 0.28 }, chord: { az: 2, dist: 1.85, wet: 0.32 }, lush: { az: -4, dist: 1.8, wet: 0.34 },
  cello: { az: 20, dist: 1.45, wet: 0.24 }, low: { az: 26, dist: 1.7, wet: 0.26 }, bass: { az: 30, dist: 1.95, wet: 0.28 },
  gtr: { az: -40, dist: 1.35, wet: 0.14 }, fuzz: { az: 40, dist: 1.4, wet: 0.14 }, pp: { az: 28, dist: 1.5, wet: 0.22 }, ebass: { az: 8, dist: 1.6, wet: 0.12 }, syn: { az: 6, dist: 2.1, wet: 0.3 },
};
const HALL_SIZE = 0.78;
function seatTrack(t: ArrangeTrack, role: string): void {
  const st = STAGE[role];
  if (!st) return;
  const a = (st.az * Math.PI) / 180;
  t.position = [st.dist * Math.sin(a), 0.1, -st.dist * Math.cos(a)];
  t.pan = clamp(st.az / 45, -0.85, 0.85) * 0.7;
  const fall = 20 * Math.log10(1 / (1 + 0.6 * Math.max(0, st.dist - 1)));
  t.gainDb = Math.round((t.gainDb - fall - 1.6 * (st.dist - 1)) * 10) / 10;
  const params = (t.instrument?.patch as { params?: Record<string, number> } | undefined)?.params;
  if (params) { params['1207'] = st.wet; params['1200'] = HALL_SIZE; }
}

/* ══ The electric guitars as a player records them (Kenne 2026-12-11: "the guitar sounds very MIDI like") ══════
   LYRA's electric is a physical string into a modelled rig; what read as MIDI was the writing: one take, every
   chug the same strength, all strings of a chord at once, no palm-mute change, no left hand. So each rhythm part
   (gtr, fuzz) is now:
   · double-tracked: two takes hard left and right, each with its own timing and touch and a hair of tuning;
   · split by the picking hand: the short chugs on a palm-muted guitar, the held chords and accents let ring;
   · raked: chord strings struck low to high, alternate picking on the 16ths (down-strokes harder);
   · the left hand on the open guitar: a slide into some held chords, vibrato on the long walls, a dive off the
     end of a phrase. The chime line (pp) gets the plucked-line bends (bends, vibrato, falls). */
const GUITAR_ROLES = new Set(['gtr', 'fuzz']);
const MUTE_MAX_BEATS = 0.75;
function guitarLane(c: Score3dCue, notes: NoteEvent[], form: FormSpan[], base: number, id: string, open: boolean): TrackAutomationLane {
  const v = (st: number) => clamp(st / 2, -1, 1); // FULGUR bend range: 2 semitones
  const pts: AutomationPoint[] = [{ beat: 0, value: v(base) }];
  if (!open) return { id, target: { kind: 'pitch-bend' }, points: pts };
  const r = rng(seedOf(id));
  const starts = [...new Set(notes.map((n) => n.startBeats))].sort((a, b) => a - b);
  const spb = 60 / c.bpm;
  const end = form.map((s) => s.bar * 4 + s.bars * 4);
  starts.forEach((t, i) => {
    const L = Math.max(...notes.filter((n) => n.startBeats === t).map((n) => n.lengthBeats));
    const next = starts[i + 1];
    const last = next === undefined || next - (t + L) >= 1 || end.some((e) => Math.abs(e - (t + L)) < 0.01);
    const add = (b: number, st: number) => pts.push({ beat: t + b, value: v(base + st) });
    add(-0.01, pts[pts.length - 1].value * 2 - base);
    if (L >= 1 && r() < 0.4) { add(0, -2); add(0.12, 0); } else add(0, 0);
    if (L >= 2) {
      // vibrato on a held wall: ~5.5 Hz, growing in
      const step = 1 / (5.5 * spb) / 4;
      let k = 0;
      for (let b = L * 0.45; b < L * (last ? 0.7 : 0.95); b += step / 1, k++) add(b, 0.14 * Math.min(1, (b - L * 0.45) / (L * 0.2)) * [0, 1, 0, -1][k % 4]);
    }
    if (last && L >= 1 && r() < 0.55) { add(L * 0.72, 0); add(L * 0.98, -2); } // the dive off the phrase
    else add(L * 0.97, 0);
  });
  pts.sort((a, b) => a.beat - b.beat);
  return { id, target: { kind: 'pitch-bend' }, points: pts };
}
/** The takes of one rhythm-guitar part: [suffix, notes, open?, take side, tuning cents]. */
function guitarTakes(notes: NoteEvent[]): [string, NoteEvent[], boolean, -1 | 1, number][] {
  // the picking hand: down-strokes on the beat and the 8ths harder, up-strokes on the 16ths lighter
  const picked = notes.map((n) => {
    const sixteenth = Math.round(n.startBeats * 4) % 2 === 1;
    return { ...n, vel: Math.round(clamp(n.vel + (sixteenth ? -9 : 3), 24, 127)) };
  });
  const mute = picked.filter((n) => n.lengthBeats <= MUTE_MAX_BEATS);
  const open = picked.filter((n) => n.lengthBeats > MUTE_MAX_BEATS);
  const out: [string, NoteEvent[], boolean, -1 | 1, number][] = [];
  for (const [side, cents] of [[-1, 2.5], [1, -2]] as [-1 | 1, number][]) {
    const lr = side < 0 ? 'L' : 'R';
    if (mute.length) out.push([`${lr}-mute`, mute, false, side, cents]);
    if (open.length) out.push([`${lr}-open`, open, true, side, cents]);
  }
  return out;
}

/** Left-hand pitch for one plucked line (see the Expression note above). */
function bendLane(c: Score3dCue, role: string, form: FormSpan[], semis: number, id: string): TrackAutomationLane | null {
  const pts: AutomationPoint[] = [{ beat: 0, value: 0 }];
  const r = rng(seedOf(`${c.id}:bend:${role}`));
  const v = (st: number) => clamp(st / semis, -1, 1);
  const beatsPerSec = c.bpm / 60;
  for (const s of form) {
    const src = s.def.parts[role];
    if (!src) continue;
    const mood = moodOf(c, s);
    const phs = phrase(src, s.bars * 4, `${c.id} ${s.name} ${role}`);
    phs.forEach((ph, i) => {
      const t = s.bar * 4 + ph.beat, L = ph.len, sec = L / beatsPerSec;
      const next = phs[i + 1];
      const end = !next || next.beat - (ph.beat + L) >= 1;
      const add = (b: number, st: number) => pts.push({ beat: t + b, value: v(st) });
      // every note (chords too) starts at rest pitch: the reset lands under the new pluck
      add(-0.02, pts[pts.length - 1].value * semis);
      add(0, 0);
      if (ph.keys.length !== 1) return;
      if (mood === 'fierce') {
        // suri: slide up into a held accent; a hiki-iro drop off a phrase end
        if (L >= 0.75 && r() < 0.5) { add(0, -1); add(Math.min(0.2, L * 0.25), 0); }
        if (end && L >= 1 && r() < 0.6) { add(L * 0.55, 0); add(L * 0.95, -(1 + Math.round(r()))); }
        return;
      }
      if (sec < 0.9) {
        if (end && sec >= 0.5) { add(L * 0.5, 0); add(L * 0.95, -0.5); }
        return;
      }
      const press = mood === 'grief' ? 1 + Math.round(r()) : mood === 'yearning' ? (r() < 0.4 ? 2 : 1) : 1;
      const roll = r();
      if (roll < (mood === 'tender' ? 0.3 : 0.45)) {
        // oshi-de: press up after the pluck, hold, let go
        add(L * 0.3, 0); add(L * 0.45, press); add(L * 0.75, press); add(L * 0.92, mood === 'grief' ? press * 0.5 : 0);
      } else {
        // yuri: a slow pressed vibrato that grows into the note
        const rate = mood === 'grief' ? 2.6 : mood === 'yearning' ? 3.4 : 3.0; // Hz
        const depth = mood === 'grief' ? 0.4 : mood === 'yearning' ? 0.3 : 0.18;
        const start = L * 0.35, step = beatsPerSec / rate / 4;
        let k = 0;
        for (let b = start; b < L * 0.95; b += step, k++) add(b, depth * Math.min(1, (b - start) / (L * 0.3)) * [0, 1, 0, -0.35][k % 4]);
        add(L * 0.96, 0);
      }
      if (end && (mood === 'grief' || r() < 0.4)) add(L * 0.99, -0.6);
    });
  }
  pts.sort((a, b) => a.beat - b.beat);
  return pts.length > 1 ? { id, target: { kind: 'pitch-bend' }, points: pts } : null;
}

/** Bow dynamics (CC11) on the string chords: the swell into a held chord and the pull back. */
function swellLane(c: Score3dCue, role: string, form: FormSpan[], id: string): TrackAutomationLane | null {
  const pts: AutomationPoint[] = [{ beat: 0, value: 0.5 }];
  for (const s of form) {
    const src = s.def.parts[role];
    if (!src) continue;
    const mood = moodOf(c, s);
    for (const ph of phrase(src, s.bars * 4, `${c.id} ${s.name} ${role}`)) {
      const t = s.bar * 4 + ph.beat, L = ph.len;
      const lo = mood === 'fierce' ? 0.6 : 0.35, peak = mood === 'yearning' ? 1 : mood === 'fierce' ? 1 : 0.85;
      pts.push({ beat: t, value: lo }, { beat: t + L * 0.6, value: peak }, { beat: t + L * 0.97, value: lo + 0.1 });
    }
  }
  return pts.length > 1 ? { id, target: { kind: 'expression' }, points: pts } : null;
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
    if (c.layers && GUITAR_ROLES.has(role)) {
      const color = (COLORS as Record<string, string>)[d.v.type] ?? '#E8B86D';
      for (const [suffix, takeNotes, open, side, cents] of guitarTakes(notes)) {
        const trackId = `${tag}_trk_${role}-${suffix}`;
        const patch = patchOf(d) as { params?: Record<string, number> };
        const t: ArrangeTrack = {
          id: trackId, kind: 'instrument', name: `${d.v.label} · ${suffix}`, color, mute: false, solo: false,
          gainDb: d.v.gainDb - 3, pan: 0, clips: clipsFor(trackId, takeNotes, form, color), armed: false,
          instrument: { type: d.v.type, patch, presetName: voiceName(d) },
        };
        seatTrack(t, role);
        // the takes sit hard left and right
        const st = STAGE[role];
        const a = ((side * 44) * Math.PI) / 180;
        t.position = [st.dist * Math.sin(a), 0.1, -st.dist * Math.cos(a)];
        t.pan = side * 0.85;
        if (patch.params) {
          patch.params[String(FG.PALM)] = open ? 0 : 0.7;                // palm on the bridge for the chugs
          patch.params[String(FG.DOUBLE)] = 0;                            // the takes are played, not FULGUR's doubler
          if (side > 0) patch.params[String(FG.TONE)] = (patch.params[String(FG.TONE)] ?? 0.5) - 0.06; // the other guitar
        }
        t.instrument!.noteFx = [
          fx('strum', `${tag}_strum_${role}${suffix}`, { spread: side < 0 ? 0.021 : 0.027, dir: 'alt' }),
          fx('humanize', `${tag}_hum_${role}${suffix}`, { timing: side < 0 ? 0.016 : 0.02, vel: 11, len: 0.06 }),
        ];
        t.automationLanes = [guitarLane(c, takeNotes, form, cents / 100, `${tag}_pb_${role}${suffix}`, open)];
        doc.arrangement.push(t);
      }
      continue;
    }
    const trackId = `${tag}_trk_${role}`;
    const color = (COLORS as Record<string, string>)[d.v.type] ?? '#E8B86D';
    const t: ArrangeTrack = {
      id: trackId, kind: 'instrument', name: `${d.v.label} · ${d.v.type.toUpperCase()}`, color, mute: false, solo: false,
      gainDb: d.v.gainDb, pan: d.v.pan, clips: clipsFor(trackId, notes, form, color), armed: false, position: [d.v.pan, 0.1, -0.9],
      instrument: { type: d.v.type, patch: patchOf(d), presetName: voiceName(d) },
    };
    if (d.tonos?.startsWith('tonos-koto') || d.tonos === 'tonos-fukuyama-kiri-koto') t.instrument!.noteFx = [fx('humanize', `${tag}_nfx_${role}`, { timing: 0.012, vel: 10, len: 0.1 })];
    else if (d.tonos && c.layers) t.instrument!.noteFx = [fx('humanize', `${tag}_nfx_${role}`, { timing: 0.006, vel: 9, len: 0.08 })];
    if (c.layers) {
      seatTrack(t, role);
      const lanes: TrackAutomationLane[] = [];
      if (d.tonos && BEND_ROLES.has(role)) { const l = bendLane(c, role, form, BEND_SEMIS(d.tonos), `${tag}_pb_${role}`); if (l) lanes.push(l); }
      if (role === 'pp') { const l = bendLane(c, role, form, 2, `${tag}_pb_${role}`); if (l) lanes.push(l); t.instrument!.noteFx = [fx('humanize', `${tag}_nfx_${role}`, { timing: 0.012, vel: 10, len: 0.08 })]; }
      if (SWELL_ROLES.has(role)) { const l = swellLane(c, role, form, `${tag}_cc11_${role}`); if (l) lanes.push(l); }
      if (lanes.length) t.automationLanes = lanes;
    }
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
