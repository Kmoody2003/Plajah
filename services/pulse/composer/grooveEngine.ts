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

interface Hit { step: number; voice: PulseDrumVoice; vel: number; semis?: number; exact?: number; pan?: number; human?: number; }

/**
 * One stroke of a played roll or fill. A real drummer's roll is not one velocity ramp:
 *   • strokes on the beat are accented, 8ths a little less, the 16ths/32nds between are ghosted;
 *   • hands alternate (right a touch stronger) and sit apart in the overheads (± pan);
 *   • every stroke differs a little in level, pitch and timing, more as the roll gets faster.
 * `k` is the stroke index, `perBeat` strokes per beat, `ramp` the crescendo level 0..1.
 */
function stroke(k: number, perBeat: number, ramp: number, rnd: () => number): { vel: number; pan: number; semis: number; human: number } {
  const pos = k % perBeat;
  const onBeat = pos === 0;
  const on8th = perBeat >= 2 && pos === perBeat / 2;
  const accent = onBeat ? 1 : on8th ? 0.86 : perBeat >= 8 ? 0.6 : 0.72;
  const right = k % 2 === 0;
  const hand = right ? 1 : 0.92;
  const vel = (0.3 + 0.62 * ramp) * accent * hand * (1 + (rnd() - 0.5) * 0.16);
  const pan = (right ? 0.09 : -0.09) + (rnd() - 0.5) * 0.04;
  const semis = (rnd() - 0.5) * (0.06 + 0.06 * Math.min(1, perBeat / 8));
  // Timing slop as a fraction of the stroke spacing.
  const human = (rnd() - 0.5) * 0.12 / perBeat;
  return { vel, pan, semis, human };
}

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
      // Crescendo eases in, then climbs hard into the drop (a drummer saves the push for the end).
      const s = stroke(k, perBeat, Math.pow(prog, 1.4), rnd);
      hits.push({ step: Math.floor(beatOff * 4), exact: beatOff, voice: grammar.rollVoice, vel: s.vel, semis: semis + s.semis, pan: s.pan, human: s.human });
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
        for (let s = 8; s < 16; s++) {
          const st = stroke(s, 4, (s - 8) / 7, rnd);
          hits.push({ step: s, voice: bb, vel: st.vel, pan: st.pan, semis: st.semis, human: st.human });
        }
        break;
      case 'tom': {
        clear(10, ['backbeat', 'perc']);
        const semis = [7, 5, 3, 0, -3, -5];
        for (let i = 0; i < 6; i++) {
          const st = stroke(i, 2, 0.62 + i * 0.07, rnd);
          hits.push({ step: 10 + i, voice: 'tom', vel: Math.max(0.5, st.vel), semis: semis[i] + st.semis, human: st.human });
        }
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
        // An even 32nd ratchet that rises into the downbeat (a falling pitch per stroke read as a glitch).
        for (let k = 0; k < 4; k++) hits.push({ step: 14, exact: 3.5 + k * 0.125, voice: 'hatC', vel: 0.48 + k * 0.1, semis: k * 0.5 });
        break;
      case 'snareFlam':
        clear(14, ['backbeat']);
        hits.push({ step: 14, voice: bb, vel: 0.62 * (1 + (rnd() - 0.5) * 0.1), pan: -0.08 }, { step: 15, voice: bb, vel: 0.86 * (1 + (rnd() - 0.5) * 0.1), pan: 0.08 });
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
    // A stroke's slop never pulls the bar's first stroke into the previous phrase.
    const human = h.human === undefined ? 0 : (h.exact ?? h.step / 4) === 0 ? Math.abs(h.human) : h.human;
    const beat = h.exact !== undefined
      ? t + h.exact + (anchor ? 0 : (rnd() - 0.5) * 0.004) + human
      : t + swungStepBeat(h.step, h.voice === 'kick' || h.voice === 'subKick' ? 0 : grammar.swing, micro) + human
        // Triplet swing on the off-beat 8th (jazz ride "ding-ding-a-ding", shuffles, lazy boom-bap).
        + (h.step % 4 === 2 && grammar.swing8 ? grammar.swing8 / 6 : 0);
    const vel = Math.max(0.08, Math.min(1, h.vel * energyGain * (1 + (rnd() - 0.5) * 0.08)));
    out.push({
      beat,
      drum: h.voice,
      vel,
      ...(h.semis !== undefined ? { semis: h.semis } : {}),
      ...(h.pan !== undefined ? { pan: h.pan } : {}),
    });
    if (h.voice === 'kick') kicks.push(beat);
  }
  return { hits: out, kicks };
}
