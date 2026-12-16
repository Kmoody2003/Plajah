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
  const tomRollSemis = [6, 2, -2, -6];
  for (const lane of lanesOf(tpl)) {
    const layer = VOICE_LAYER[lane.voice];
    const m = mode(layer);
    if (m === 'off' || (layer === 'backbeat' && m === 'roll')) continue;
    const half = lane.len > 16 ? (barInPhrase % 2) * 16 : 0;
    const panSeq = grammar.panBounce?.[lane.voice];
    let voiceIdx = 0;
    for (const h of lane.hits) {
      if (h.step < half || h.step >= half + 16) continue;
      let step = h.step - half;
      if (layer === 'kick' && m === 'thin' && step !== 0 && step !== 8) continue;
      if (layer === 'hats' && m === 'thin' && (lane.voice !== 'hatC' || step % 4 !== 2)) continue;
      // UK / NY Drill displacement: odd bars push Beat-3 snare (step 8) to Beat 4 (step 12).
      if (grammar.drillSnare && (lane.voice === 'snare' || lane.voice === 'clap') && barInPhrase % 2 === 1 && step === 8) {
        step = 12;
      }
      const pan = panSeq?.length ? panSeq[(bar * 3 + voiceIdx) % panSeq.length] : undefined;
      const semis = lane.voice === 'tom' && panSeq?.length ? tomRollSemis[voiceIdx % tomRollSemis.length] : undefined;
      voiceIdx++;
      hits.push({
        step,
        voice: lane.voice,
        vel: h.vel * (m === 'thin' ? 0.8 : 1),
        ...(pan !== undefined ? { pan } : {}),
        ...(semis !== undefined ? { semis } : {}),
      });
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
      case 'gospelChops': {
        // Linear Gospel Chops cascade (R-L-K-R-L-K-K across snare, toms and kick in 16th-triplets!)
        clear(8, ['backbeat', 'perc', 'hats']);
        const seq: Array<{ v: PulseDrumVoice; semis?: number; pan?: number; vel: number }> = [
          { v: 'snare', pan: -0.1, vel: 0.78 }, { v: 'tom', semis: 7, pan: -0.35, vel: 0.82 }, { v: 'kick', vel: 0.86 },
          { v: 'snare', pan: 0.1, vel: 0.82 }, { v: 'tom', semis: 3, pan: -0.1, vel: 0.85 }, { v: 'tom', semis: -1, pan: 0.2, vel: 0.88 },
          { v: 'kick', vel: 0.90 }, { v: 'snare', pan: -0.08, vel: 0.88 }, { v: 'tom', semis: -4, pan: 0.45, vel: 0.92 },
          { v: 'tom', semis: -7, pan: 0.55, vel: 0.94 }, { v: 'kick', vel: 0.96 }, { v: 'snare', pan: 0, vel: 0.98 },
        ];
        for (let i = 0; i < seq.length; i++) {
          const beatOff = 2.0 + (i / 6);
          if (beatOff >= 3.92) break;
          const x = seq[i];
          hits.push({ step: Math.floor(beatOff * 4), exact: beatOff, voice: x.v, vel: x.vel * (0.94 + rnd() * 0.1), semis: x.semis, pan: x.pan });
        }
        break;
      }
      case 'simmons80s': {
        // Classic 1984 Simmons hexagonal synth-tom stereo cascade sweeping L -> C -> R!
        clear(8, ['backbeat', 'perc']);
        const semis = [9, 7, 4, 1, -2, -5, -7, -10];
        for (let i = 0; i < 8; i++) {
          const st = stroke(i, 4, 0.7 + i * 0.04, rnd);
          hits.push({ step: 8 + i, voice: 'tom', vel: Math.max(0.62, st.vel), semis: semis[i], pan: -0.65 + (i / 7) * 1.3, human: st.human });
        }
        break;
      }
      case 'prydaSnare': {
        // Eric Prydz signature phrase-edge punch: clear beats 3.5..4, land one thunderous wide snare/clap on beat 4!
        clear(12, ['backbeat', 'perc', 'hats']);
        hits.push(
          { step: 12, voice: 'snare', vel: 0.96, semis: -2, pan: -0.12 },
          { step: 12, voice: 'clap', vel: 0.92, pan: 0.12 },
        );
        break;
      }
      case 'djentPoly': {
        // Asymmetric 3+3+2+3+2+3 polyrhythmic kick/perc syncopation under a steady 4/4 crash anchor!
        clear(0, ['kick', 'perc']);
        for (const s of [0, 3, 6, 8, 11, 13]) {
          hits.push({ step: s, voice: 'kick', vel: s === 0 || s === 8 ? 0.98 : 0.86 });
          hits.push({ step: s, voice: 'perc', vel: 0.65, semis: s === 11 ? 3 : 0 });
        }
        hits.push({ step: 0, voice: 'crash', vel: 0.72 }, { step: 8, voice: 'crash', vel: 0.76 });
        break;
      }
      case 'heckler': {
        // Mischievous heckler percussion fill: sharp rimshots, stereo-bouncing claps, rolling toms
        // and chopped 32nd breakbeat snare chatter, ending in a crisp ½-beat silence pocket (3.5..4.0)!
        clear(10, ['backbeat', 'perc', 'hats']);
        hits = hits.filter((h) => h.step < 14 && (h.exact === undefined || h.exact < 3.48));
        const heckle: Array<{ beat: number; v: PulseDrumVoice; vel: number; pan: number; semis?: number }> = [
          { beat: 2.25, v: 'rim', vel: 0.86, pan: 0.72, semis: 2 },
          { beat: 2.50, v: 'clap', vel: 0.90, pan: -0.78 },
          { beat: 2.625, v: 'ghostSnare', vel: 0.68, pan: 0.34 },
          { beat: 2.75, v: 'tom', vel: 0.88, pan: -0.60, semis: 6 },
          { beat: 2.875, v: 'ghostSnare', vel: 0.74, pan: -0.34 },
          { beat: 3.00, v: 'clap', vel: 0.96, pan: 0.80 },
          { beat: 3.125, v: 'tom', vel: 0.90, pan: 0.18, semis: 1 },
          { beat: 3.25, v: 'rim', vel: 0.92, pan: -0.70, semis: 4 },
          { beat: 3.375, v: 'tom', vel: 0.94, pan: 0.68, semis: -5 },
        ];
        for (const x of heckle) {
          hits.push({ step: Math.floor(x.beat * 4), exact: x.beat, voice: x.v, vel: x.vel * (0.94 + rnd() * 0.1), pan: x.pan, semis: x.semis });
        }
        break;
      }
      case 'footworkChaos': {
        // Frantic Chicago footwork cascade: triplet/32nd syncopated kicks, chopped breakbeat snares,
        // rolling toms sweeping L→R, sharp rims, and stereo-bouncing handclaps with a sharp breath at 3.75!
        clear(8, ['kick', 'backbeat', 'perc', 'hats']);
        const jukeFill: Array<{ beat: number; v: PulseDrumVoice; vel: number; pan?: number; semis?: number }> = [
          { beat: 2.00, v: 'kick', vel: 0.96 },
          { beat: 2.167, v: 'snare', vel: 0.84, pan: -0.28 },
          { beat: 2.333, v: 'clap', vel: 0.90, pan: -0.80 },
          { beat: 2.50, v: 'kick', vel: 0.94 },
          { beat: 2.625, v: 'ghostSnare', vel: 0.72, pan: 0.36 },
          { beat: 2.75, v: 'tom', vel: 0.88, pan: -0.62, semis: 7 },
          { beat: 2.875, v: 'rim', vel: 0.88, pan: 0.70, semis: 3 },
          { beat: 3.00, v: 'kick', vel: 0.98 },
          { beat: 3.125, v: 'clap', vel: 0.94, pan: 0.80 },
          { beat: 3.25, v: 'tom', vel: 0.92, pan: -0.10, semis: 1 },
          { beat: 3.375, v: 'snare', vel: 0.96, pan: 0.22 },
          { beat: 3.50, v: 'tom', vel: 0.96, pan: 0.66, semis: -6 },
          { beat: 3.625, v: 'rim', vel: 0.90, pan: -0.74 },
        ];
        for (const x of jukeFill) {
          hits.push({ step: Math.floor(x.beat * 4), exact: x.beat, voice: x.v, vel: x.vel * (0.94 + rnd() * 0.1), pan: x.pan, semis: x.semis });
        }
        break;
      }
    }
  }

  if (inp.crash && barInPhrase === 0) hits.push({ step: 0, voice: 'crash', vel: 0.78 });

  const energyGain = 0.8 + 0.2 * Math.max(0, Math.min(1, energy));
  const out: PulseDrumHit[] = [];
  const kicks: number[] = [];
  for (const h of hits) {
    let pocket = grammar.pocket[h.voice] ?? 0;
    // J Dilla / Soulquarian asymmetric human pocket: straight/slightly early hats rub against
    // a deep laid-back snare (+0.042 beats) and breathing off-beat kicks (never pulling beat 1 < 0).
    if (grammar.dillaPocket) {
      if (h.voice === 'snare' || h.voice === 'clap') pocket += 0.042 + (barInPhrase % 2 === 1 ? 0.012 : 0);
      else if (h.voice === 'hatC' || h.voice === 'shaker') pocket -= (h.step === 0 ? 0 : 0.010);
      else if (h.voice === 'kick' && h.step > 0) pocket += (h.step % 4 === 2 ? 0.024 : -0.010);
    }
    const anchor = (h.voice === 'kick' || h.voice === 'subKick') && h.step % 4 === 0 && !(grammar.dillaPocket && h.step > 0);
    const micro = anchor ? 0 : pocket + (rnd() - 0.5) * (grammar.dillaPocket ? 0.014 : 0.006);
    // Syncopated off-16th kicks catch the band's swing too (while quarter-note anchors stay locked).
    const voiceSwing16 = (h.voice === 'kick' || h.voice === 'subKick') ? (h.step % 2 === 1 ? grammar.swing * 0.72 : 0) : grammar.swing;
    const voiceSwing8 = (h.voice === 'kick' || h.voice === 'subKick') && h.step % 4 === 0 ? 0 : (grammar.swing8 ?? 0);
    // A stroke's slop never pulls the bar's first stroke into the previous phrase.
    const human = h.human === undefined ? 0 : (h.exact ?? h.step / 4) === 0 ? Math.abs(h.human) : h.human;
    const beat = h.exact !== undefined
      ? t + h.exact + (anchor ? 0 : (rnd() - 0.5) * 0.004) + human
      : t + swungStepBeat(h.step, voiceSwing16, micro) + human
        // Unified 8th-note groove bounce / triplet swing on off-beat 8ths (steps 2, 6, 10, 14).
        + (h.step % 4 === 2 && voiceSwing8 ? voiceSwing8 / 6 : 0);
    // Subtle 4-bar / 8-bar drummer breathing contour so loops have human dynamic swell instead of flat MIDI levels
    const barArc = 0.94 + 0.08 * Math.sin(((barInPhrase % 8) / 7) * Math.PI) + (lastBar ? 0.04 : 0);
    const vel = Math.max(0.08, Math.min(1, h.vel * energyGain * barArc * (1 + (rnd() - 0.5) * 0.09)));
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
