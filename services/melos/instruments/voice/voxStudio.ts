// VOX in Chora Studio: the singer card, the phrase controls and the patch that a VOX track saves.
// Pure functions only (no DOM, no workers) so the tests can run them; voxPool.ts does the
// browser-side rendering and VoxPanel.tsx draws it.
//
// The card describes a PERSON (voice type, age, height, lungs, support, training) and singer.ts
// turns that into the engine's physiology, exactly as the set-4 presets do. The phrase controls are
// the performance layer: breath length, ornament, articulation, vibrato, vowel. Group size deals the
// same line to 1, 5, 24 or 48 singers, each with their own body (ensemble.ts).

import { accentNotes, ACCENT_BY_ID } from './accents';
import { ACCENT_LINES, LINE_IDIOMS, accentLineNotes, type AccentLine } from './accentLines';
import { VOICE_TYPES } from './voiceTypes';
import type { TimelineClip } from '../../beats/grooveDoc';
import { noteOccurrences } from '../../beats/clipContent';
import { DEFAULT_VOICE, VOWELS, VOWELS_F, type Ornament, type VNote, type Vowel, type VoiceParams } from './engine';
import { ensembleJobs, type Section, type VoiceJob } from './ensemble';
import { singer, FACH, type Fach, type SingerVoice } from './singer';
import { VOX_PRESETS, VOX_GROUPS, type VoxPreset } from './presets';
import { throat, areaTrack } from './physCore';

export type VoxGroup = 'solo' | 'small' | 'choir' | 'massive';
export type VoxOrnament = 'none' | 'scoop' | 'fall' | 'gamaka' | 'shake' | 'andolan';
export type VoxStyle = NonNullable<VNote['style']>;
export type VoxCore = 'formant' | 'physical';

export const GROUP_SIZE: Record<VoxGroup, number> = { solo: 1, small: 5, choir: 24, massive: 48 };
export const GROUP_LABEL: Record<VoxGroup, string> = { solo: 'Solo', small: 'Small group · 5', choir: 'Choir · 24', massive: 'Massive choir · 48' };
export const FEMALE_FACH: Fach[] = ['soprano', 'mezzo', 'contralto', 'treble'];
export const MALE_FACH: Fach[] = ['countertenor', 'tenor', 'baritone', 'bass'];
export const FACH_LABEL: Record<Fach, string> = {
  soprano: 'Soprano', mezzo: 'Mezzo', contralto: 'Contralto', treble: 'Treble (child)',
  countertenor: 'Countertenor', tenor: 'Tenor', baritone: 'Baritone', bass: 'Bass',
};
export const ORNAMENT_LABEL: Record<VoxOrnament, string> = {
  none: 'None', scoop: 'Scoop up', fall: 'Fall off', gamaka: 'Gamaka', shake: 'Shake', andolan: 'Andolan',
};
export const STYLE_LABEL: Record<VoxStyle, string> = {
  legato: 'Legato', staccato: 'Staccato', marcato: 'Marcato', tenuto: 'Tenuto', accent: 'Accent',
};
export const VOWEL_LABEL: Partial<Record<Vowel, string>> = { a: 'ah', e: 'eh', i: 'ee', o: 'oh', u: 'oo', y: 'ü', m: 'hum' };

export interface VoxCard {
  female: boolean;
  fach: Fach;
  age: number;          // years
  heightCm: number;
  lungsL: number;       // vital capacity; 0 = from height, age and sex
  support: number;      // 0..1
  training: number;     // 0..1
  group: VoxGroup;
  core: VoxCore;
}

export interface VoxPhrase {
  vowel: Vowel;
  breathS: number;      // how long one breath (one phrase or one held key) lasts
  ornament: VoxOrnament;
  style: VoxStyle;
  vibrato: number;      // 0..2 × the singer's own vibrato
  /** accents.ts id: the language's vowel colour and diphthongs (unset = neutral) */
  accent?: string;
  /** sing it the way the language's tradition sings (fado, cante, maqam…): that tradition's use of
   *  the folds, breath, vibrato and nasal colour, its glides and ornaments. The body stays the card's. */
  tradition?: boolean;
}

export interface VoxPatch {
  name: string;
  presetId?: string;
  card: VoxCard;
  phrase: VoxPhrase;
  version: 1;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Average adult height for the card's sex (the slider starts here). */
export const defaultHeight = (female: boolean, fach: Fach) => (fach === 'treble' ? 138 : female ? 163 : 177);

export function newVoxCard(female = true): VoxCard {
  const fach: Fach = female ? 'mezzo' : 'baritone';
  return { female, fach, age: 32, heightCm: defaultHeight(female, fach), lungsL: 0, support: 0.65, training: 0.7, group: 'solo', core: 'physical' };
}

export function newVoxPatch(): VoxPatch {
  return { name: 'VOX · Mezzo', card: newVoxCard(true), phrase: { vowel: 'a', breathS: 3, ornament: 'none', style: 'legato', vibrato: 1 }, version: 1 };
}

export function serializeVoxPatch(p: VoxPatch): Record<string, unknown> {
  return JSON.parse(JSON.stringify(p));
}

export function deserializeVoxPatch(raw: Record<string, unknown> | undefined): VoxPatch | null {
  if (!raw || typeof raw !== 'object' || (raw as { version?: number }).version !== 1 || !(raw as { card?: unknown }).card) return null;
  const base = newVoxPatch();
  const r = raw as unknown as Partial<VoxPatch>;
  const card = { ...base.card, ...(r.card ?? {}) };
  if (!(card.fach in FACH)) card.fach = base.card.fach;
  if (!(card.group in GROUP_SIZE)) card.group = 'solo';
  return { ...base, ...r, card, phrase: { ...base.phrase, ...(r.phrase ?? {}) }, version: 1 };
}

/** Switch the card between a woman's and a man's voice types, keeping the rest of the person. */
export function setCardSex(card: VoxCard, female: boolean): VoxCard {
  if (card.female === female) return card;
  const fach: Fach = female ? 'mezzo' : 'baritone';
  return { ...card, female, fach, heightCm: defaultHeight(female, fach) };
}

/** The card's singer, through singer.ts. */
export function cardVoice(card: VoxCard): SingerVoice {
  const treble = card.fach === 'treble';
  return singer({
    fach: card.fach,
    age: treble ? Math.min(card.age, 12) : card.age,
    heightCm: card.heightCm,
    training: card.training,
    support: card.support,
    vitalCapacityL: card.lungsL > 0 ? card.lungsL : undefined,
  });
}

function ornamentOf(o: VoxOrnament): Ornament[] | undefined {
  switch (o) {
    case 'scoop': return [{ k: 'scoop', c: 160, d: 0.14 }];
    case 'fall': return [{ k: 'fall', c: 320, d: 0.3 }];
    case 'gamaka': return [{ k: 'kampita', rate: 4.5, ext: 70, delay: 0.15 }];
    case 'shake': return [{ k: 'shake', rate: 7, ext: 35 }];
    case 'andolan': return [{ k: 'andolan', rate: 0.9, ext: 30 }];
    default: return undefined;
  }
}

export interface VoxRender { jobs: VoiceJob[]; seconds: number }

const LEAD = 0.3, TAIL = 1.1;

/** The tradition a phrase sings in, when it asks for one and its language has one. */
export function phraseTradition(phrase: VoxPhrase): { label: string; female: string; male: string } | undefined {
  return phrase.tradition && phrase.accent ? ACCENT_BY_ID[phrase.accent]?.tradition : undefined;
}

/** A tradition's way of singing, without its body: the voice type minus the tract length and the
 *  tract's sex (a language and its singing are learned; the throat is the singer's own). */
export function traditionStyle(phrase: VoxPhrase, female: boolean): Partial<VoiceParams> {
  const tr = phraseTradition(phrase);
  const type = tr ? VOICE_TYPES[female ? tr.female : tr.male] : undefined;
  if (!type) return {};
  const { sex: _sex, tract: _tract, ...style } = type;
  return style;
}

/** The voice a patch sings with: a gallery preset's own voice when one is picked, else the card's
 *  body; then the tradition's way of singing, if the phrase asks for it. */
export function patchVoice(patch: VoxPatch): Partial<VoiceParams> {
  const pre = patch.presetId ? VOX_GALLERY.find((p) => p.id === patch.presetId) : undefined;
  const base = pre ? { ...(pre.ensemble ? pre.ensemble()[0].params : pre.params) } : cardVoice(patch.card).params;
  const female = (base.sex ?? (patch.card.female ? 1 : 0)) > 0.5;
  return { ...base, ...traditionStyle(patch.phrase, female) };
}

function groupRender(patch: VoxPatch, notes: VNote[], params: Partial<VoiceParams>, seconds: number, seed: number): VoxRender {
  const n = GROUP_SIZE[patch.card.group];
  const section: Section = n === 1
    // a soloist tunes to the band: no choir detune (12 c sd put whole clips ~20 c sharp or flat);
    // the per-note intonation slip stays, and humanize corrects it through the note
    ? { notes, params, voices: 1, detune: 0, panPos: 0, breathStagger: false }
    : { notes, params, voices: n, detune: n > 5 ? 12 : 8, scatter: n > 5 ? 0.03 : 0.02, tractSpread: 0.045, pan: n > 5 ? 0.9 : 0.7, gain: n > 5 ? 1.6 : 1.2 };
  return { jobs: ensembleJobs([section], seed), seconds };
}

function singParams(patch: VoxPatch, tonicHz: number): Partial<VoiceParams> {
  const vp = patchVoice(patch);
  return {
    ...vp,
    tonicHz,
    vowel: patch.phrase.vowel,
    vibExt: (vp.vibExt ?? 20) * clamp(patch.phrase.vibrato, 0, 2),
    phys: patch.card.core === 'physical' ? 1 : 0,
  };
}

/** A run of MIDI notes sung on one breath (one note = a held key), dealt to the card's group. Sung
 *  in a tradition, the notes keep their pitches but take its glides, and its ornaments where the
 *  phrase has none of its own. */
export function phraseRender(patch: VoxPatch, run: number[], seed = 11): VoxRender {
  const { phrase } = patch;
  const breath = clamp(phrase.breathS, 0.3, 12);
  const step = run.length > 0 ? breath / run.length : breath;
  const notes = perform(phrase, run.map((m, i) => ({ t: LEAD + i * step, d: step, c: (m - 60) * 100, a: 0.8 })));
  return groupRender(patch, notes, singParams(patch, midiHz(60)), LEAD + breath + TAIL, seed);
}

/** Notes (seconds, cents above middle C) as the phrase sings them: its vowel, articulation and
 *  ornaments, legato glides between notes that touch, and the tradition and accent if set. A note
 *  more than a breath after the one before starts a new phrase (its own opening ornament). */
function perform(phrase: VoxPhrase, raw: { t: number; d: number; c: number; a: number }[]): VNote[] {
  const idiom = phraseTradition(phrase) && phrase.accent ? LINE_IDIOMS[phrase.accent] : undefined;
  const own = ornamentOf(phrase.ornament);
  const legato = phrase.style === 'legato';
  const notes: VNote[] = raw.map((x, i) => {
    const prev = raw[i - 1], next = raw[i + 1];
    const joinedPrev = !!prev && x.t - (prev.t + prev.d) < 0.06;
    const endsPhrase = !next || next.t - (x.t + x.d) >= 0.06;
    const last = endsPhrase && joinedPrev;
    const orn = own
      ? (!joinedPrev || !legato || phrase.ornament === 'gamaka' || phrase.ornament === 'shake' ? own : undefined)
      : idiom ? (last ? idiom.lastOrn ?? idiom.orn : idiom.orn) : undefined;
    const glide = legato && joinedPrev ? Math.min(idiom?.glide ?? 0.06, x.d * (idiom ? 0.4 : 0.25)) : undefined;
    return { t: x.t, d: x.d, c: x.c, v: phrase.vowel, a: x.a, style: phrase.style, orn, glide };
  });
  return accentNotes(notes, phrase.accent);
}

/** Where a clip's buffer starts before the clip: room for the breath and the onset. */
export const CLIP_PRE = LEAD;

/**
 * A VOX clip on the timeline, sung as one performance: every note the clip plays (slip offset and
 * loop included) in song seconds from the clip's start, sung legato where notes touch, as one
 * singer or the card's group. One voice sings one line: where notes overlap, the earlier one gives
 * way, and of notes struck together the highest is sung (the melody). The buffer starts CLIP_PRE
 * before the clip and rings TAIL past its end.
 * `secOf` maps a song beat to song seconds (the tempo map).
 */
export function clipRender(patch: VoxPatch, clip: TimelineClip, secOf: (beat: number) => number, seed = 11): VoxRender & { pre: number } {
  const t0 = secOf(clip.startBeats), clipSec = secOf(clip.startBeats + clip.lengthBeats) - t0;
  const occ = noteOccurrences(clip, clip.startBeats, clip.startBeats + clip.lengthBeats)
    .sort((x, y) => x.songBeat - y.songBeat || y.note.key - x.note.key);
  const raw: { t: number; d: number; c: number; a: number }[] = [];
  for (const o of occ) {
    const t = CLIP_PRE + secOf(o.songBeat) - t0;
    const prev = raw[raw.length - 1];
    if (prev && Math.abs(prev.t - t) < 0.02) continue;           // chord: keep the top note
    if (prev && prev.t + prev.d > t) prev.d = Math.max(0.05, t - prev.t); // overlap: hand over
    raw.push({ t, d: Math.max(0.06, secOf(o.songBeat + o.lengthBeats) - secOf(o.songBeat)), c: (o.note.key - 60) * 100, a: 0.4 + 0.5 * clamp(o.note.vel, 1, 127) / 127 });
  }
  const r = groupRender(patch, perform(patch.phrase, raw), singParams(patch, midiHz(60)), CLIP_PRE + clipSec + TAIL, seed);
  return { ...r, pre: CLIP_PRE };
}

/** The phrase's language line (the Sanctus in that language, accentLines.ts), sung by this singer
 *  in that language's idiom, a little below the middle of the singer's range. Null for Neutral. */
export function languageLine(patch: VoxPatch): AccentLine | undefined {
  return patch.phrase.accent ? ACCENT_LINES.find((l) => l.id === patch.phrase.accent) : undefined;
}
export function lineRender(patch: VoxPatch, seed = 11): VoxRender | null {
  const line = languageLine(patch);
  if (!line) return null;
  const vp = patchVoice(patch);
  const center = patch.presetId ? (vp.tonicHz ?? midiHz(57)) : cardVoice(patch.card).center;
  const { notes, end } = accentLineNotes(line, LEAD);
  // the line climbs about a sixth above its home note: home sits four semitones under the centre
  return groupRender(patch, notes, singParams(patch, center * Math.pow(2, -4 / 12)), end + TAIL, seed);
}

/** The live singers for a patch: the same people the phrase render uses (detune and body spread
 *  included), at most three of them, since live voices share one audio thread. Notes are sent as
 *  cents above middle C. */
export function liveSingers(patch: VoxPatch, max = 3): { params: Partial<VoiceParams>; seed: number; gl: number; gr: number }[] {
  return phraseRender(patch, [60]).jobs.slice(0, max).map((j) => ({ params: { ...j.params, phys: 1 }, seed: j.seed, gl: j.gl, gr: j.gr, accent: patch.phrase.accent }));
}

/** The gallery: the 8 single-voice presets, the five monks and the 48-voice choir. */
export const VOX_GALLERY: VoxPreset[] = [...VOX_PRESETS, ...VOX_GROUPS];

export function galleryVoices(p: VoxPreset): number {
  return p.ensemble ? p.ensemble().reduce((a, s) => a + s.voices, 0) : 1;
}

/** A preset's opening as render jobs (auditions play the first `maxSeconds`). */
export function presetRender(p: VoxPreset, core: VoxCore, maxSeconds = 10): VoxRender {
  const seconds = Math.min(p.seconds, maxSeconds);
  const phys = core === 'physical' ? 1 : 0;
  const jobs: VoiceJob[] = p.ensemble
    ? ensembleJobs(p.ensemble(), 11)
    : [{ notes: p.notes(), params: p.params, seed: 3, gl: Math.SQRT1_2, gr: Math.SQRT1_2 }];
  for (const j of jobs) j.params = { ...j.params, phys };
  return { jobs, seconds };
}

/** Overtone-singing marks: when the whistle (harmonic h of the fold rate) sounds, and at what pitch. */
export interface OvertoneMark { t0: number; t1: number; hz: number; h: number }
export function overtoneMarks(notes: VNote[], params: Partial<VoiceParams>): OvertoneMark[] {
  const tonic = params.tonicHz ?? DEFAULT_VOICE.tonicHz, fold = params.foldRatio ?? 1;
  return notes.filter((n) => (n.h ?? 0) > 0).map((n) => ({ t0: n.t, t1: n.t + n.d, h: n.h!, hz: n.h! * tonic * Math.pow(2, n.c / 1200) * fold }));
}

/** Where this body puts the vowel's first five resonances (Hz). */
export function formantTargets(vowel: Vowel, params: Partial<VoiceParams>): number[] {
  const sex = clamp(params.sex ?? 0, 0, 1), tract = params.tract ?? 1;
  return VOWELS[vowel].map((m, k) => (m + (VOWELS_F[vowel][k] - m) * sex) * tract);
}

/** The throat shaped for a vowel: area (cm²) per 4 mm section, glottis first, and its length. */
export function throatShape(vowel: Vowel, params: Partial<VoiceParams>, seed = 3): { areas: number[]; lengthCm: number; posture?: number[] } {
  const p: VoiceParams = { ...DEFAULT_VOICE, ...params };
  const th = throat(p, seed);
  const F = formantTargets(vowel, p).map((f) => new Float32Array(2).fill(f));
  const post = th.artic ? new Float32Array(10) : undefined;
  const track = areaTrack({ frames: 2, F } as unknown as Parameters<typeof areaTrack>[0], th, post);
  return { areas: Array.from(track.subarray(th.n, th.n + th.nDraw)), lengthCm: th.lengthCm, ...(post ? { posture: Array.from(post.subarray(5, 10)) } : {}) };
}
