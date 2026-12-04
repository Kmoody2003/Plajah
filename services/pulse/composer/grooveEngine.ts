// Pulse 8.3 — Groove engine: genre drum loops, fills and build rolls (plan §3.3, §3.4).
//
// A dance record's drums are a loop that repeats, with fills that announce the next phrase. This
// plays the grammar's templates bar by bar, applies swing and per-voice pocket, scales velocity with
// the phrase's energy, and puts fills only where a producer would: the last bar of a phrase.

import { swungStepBeat, type PulseDrumHit } from '../algorithms';
import { BUILD_ROLL_SEMIS, type PulseDrumVoice } from '../pulseKit';
import {
  parseLane,
  VOICE_LAYER,
  type DrumLayer,
  type FillId,
  type GenreGrammar,
  type GrooveTemplate,
  type LayerMode,
} from './grammar';

export interface GrooveBarInput {
  grammar: GenreGrammar;
  bar: number;
  barInPhrase: number;
  phraseBars: number;
  layers: Partial<Record<DrumLayer, LayerMode>>;
  grooveId?: string;
  fill?: FillId;
  crash?: boolean;
  energy: number;
  rnd: () => number;
}

const parsedCache = new WeakMap<GrooveTemplate, Array<{ voice: PulseDrumVoice; hits: ReturnType<typeof parseLane>; len: number }>>();

function lanesOf(t: GrooveTemplate) {
  let p = parsedCache.get(t);
  if (!p) {
    p = Object.entries(t.lanes).map(([voice, lane]) => ({
      voice: voice as PulseDrumVoice,
      hits: parseLane(lane as string),
      len: (lane as string).length,
    }));
    parsedCache.set(t, p);
  }
  return p;
}

interface Hit { step: number; voice: PulseDrumVoice; vel: number; semis?: number; exact?: number; }

export function composeGrooveBar(inp: GrooveBarInput): { hits: PulseDrumHit[]; kicks: number[] } {
  const { grammar, bar, barInPhrase, phraseBars, layers, energy, rnd } = inp;
  const t = bar * 4;
  const lastBar = barInPhrase === phraseBars - 1;
  const mode = (l: DrumLayer): LayerMode => layers[l] ?? 'off';
  const allThin = (['kick', 'hats'] as DrumLayer[]).every((l) => mode(l) === 'thin' || mode(l) === 'off');
  const tplId = inp.grooveId ?? (allThin && grammar.thinGroove ? grammar.thinGroove : grammar.grooves[0].id);
  const tpl = grammar.grooves.find((g) => g.id === tplId) ?? grammar.grooves[0];

  let hits: Hit[] = [];
  for (const lane of lanesOf(tpl)) {
    const layer = VOICE_LAYER[lane.voice];
    const m = mode(layer);
    if (m === 'off' || (layer === 'backbeat' && m === 'roll')) continue;
    const half = lane.len > 16 ? (barInPhrase % 2) * 16 : 0;
    for (const h of lane.hits) {
      if (h.step < half || h.step >= half + 16) continue;
      const step = h.step - half;
      if (layer === 'kick' && m === 'thin' && step !== 0 && step !== 8) continue;
      if (layer === 'hats' && m === 'thin' && (lane.voice !== 'hatC' || step % 4 !== 2)) continue;
      hits.push({ step, voice: lane.voice, vel: h.vel * (m === 'thin' ? 0.8 : 1) });
    }
  }
  // Thin hats with no off-beat closed hats in the template: add them.
  if (mode('hats') === 'thin' && !hits.some((h) => h.voice === 'hatC')) {
    for (const s of [2, 6, 10, 14]) hits.push({ step: s, voice: 'hatC', vel: 0.5 });
  }

  // Build roll on the backbeat lane: quarters → 8ths → 16ths → 32nds, rising in pitch and level.
  if (mode('backbeat') === 'roll') {
    const p0 = barInPhrase / phraseBars;
    const stage = Math.min(3, Math.floor(p0 * 4));
    const perBeat = [1, 2, 4, 8][stage];
    const semis = BUILD_ROLL_SEMIS[stage];
    for (let k = 0; k < 4 * perBeat; k++) {
      const beatOff = k / perBeat;
      if (lastBar && beatOff >= 3.5) break; // a breath before the drop
      const prog = (barInPhrase + beatOff / 4) / phraseBars;
      hits.push({ step: Math.floor(beatOff * 4), exact: beatOff, voice: grammar.rollVoice, vel: 0.32 + 0.6 * prog, semis });
    }
  }

  // Fills: only in the last bar of a phrase.
  if (lastBar && inp.fill && inp.fill !== 'none') {
    const bb = grammar.backbeatVoice;
    const clear = (from: number, layersToClear: DrumLayer[]) => {
      hits = hits.filter((h) => h.step < from || !layersToClear.includes(VOICE_LAYER[h.voice]) || h.exact !== undefined && VOICE_LAYER[h.voice] === 'backbeat' && mode('backbeat') === 'roll');
    };
    switch (inp.fill) {
      case 'snare16':
        clear(8, ['backbeat', 'perc']);
        for (let s = 8; s < 16; s++) hits.push({ step: s, voice: bb, vel: 0.34 + ((s - 8) / 7) * 0.56 });
        break;
      case 'tom': {
        clear(10, ['backbeat', 'perc']);
        const semis = [7, 5, 3, 0, -3, -5];
        for (let i = 0; i < 6; i++) hits.push({ step: 10 + i, voice: 'tom', vel: 0.68 + i * 0.04, semis: semis[i] });
        break;
      }
      case 'kickDrop':
        hits = hits.filter((h) => h.step < 12 || (h.exact !== undefined && h.exact < 3.5));
        break;
      case 'openHat':
        hits = hits.filter((h) => !(h.voice === 'hatC' && h.step >= 14));
        hits.push({ step: 14, voice: 'hatO', vel: 0.8 });
        break;
      case 'ratchet':
        hits = hits.filter((h) => !(VOICE_LAYER[h.voice] === 'hats' && h.step >= 14));
        for (let k = 0; k < 4; k++) hits.push({ step: 14, exact: 3.5 + k * 0.125, voice: 'hatC', vel: 0.5 + k * 0.1, semis: k === 0 ? 1 : -2 * k });
        break;
      case 'snareFlam':
        clear(14, ['backbeat']);
        hits.push({ step: 14, voice: bb, vel: 0.62 }, { step: 15, voice: bb, vel: 0.86 });
        break;
    }
  }

  if (inp.crash && barInPhrase === 0) hits.push({ step: 0, voice: 'crash', vel: 0.78 });

  const energyGain = 0.8 + 0.2 * Math.max(0, Math.min(1, energy));
  const out: PulseDrumHit[] = [];
  const kicks: number[] = [];
  for (const h of hits) {
    const pocket = grammar.pocket[h.voice] ?? 0;
    const anchor = (h.voice === 'kick' || h.voice === 'subKick') && h.step % 4 === 0;
    const micro = anchor ? 0 : pocket + (rnd() - 0.5) * 0.006;
    const beat = h.exact !== undefined
      ? t + h.exact + (anchor ? 0 : (rnd() - 0.5) * 0.004)
      : t + swungStepBeat(h.step, h.voice === 'kick' || h.voice === 'subKick' ? 0 : grammar.swing, micro);
    const vel = Math.max(0.08, Math.min(1, h.vel * energyGain * (1 + (rnd() - 0.5) * 0.08)));
    out.push({ beat, drum: h.voice, vel, ...(h.semis !== undefined ? { semis: h.semis } : {}) });
    if (h.voice === 'kick') kicks.push(beat);
  }
  return { hits: out, kicks };
}
