// Preview a drum preset on the kit already loaded in MEKA: the hits go through MEKA's own engine
// to the Group's pads, so you hear your sounds, your pad levels and your inserts. Nothing is
// written to the doc. Scheduling looks only a moment ahead, so stopping or moving to the next
// preset cuts over at once instead of letting a whole phrase run on.

import type { GrooveDoc, Pattern } from '../grooveDoc';
import { performDrums } from './performer';
import { resolveRolePads } from './roles';
import type { DrummerPreset } from './library';
import type { Audition } from './audition';

/** One hit: `pos` in 16ths from the start of the phrase, `pad` a kit index, `vel` 1–127. */
export interface KitHit { pos: number; pad: number; vel: number; prob?: number }
export interface KitPhrase { hits: KitHit[]; steps: number }

/** A drummer's performance mapped to the Group's pads the same way applying it would. */
export function drummerKitPhrase(doc: GrooveDoc, preset: DrummerPreset, bank: number, bars: number, bpm: number, seed: number): KitPhrase {
  const pads = resolveRolePads(doc, bank);
  const perf = performDrums({ groove: preset.groove, drummer: preset.drummer, bars, bpm, seed });
  const hits: KitHit[] = [];
  for (const h of perf.hits) {
    const pad = pads[h.role];
    if (pad !== undefined) hits.push({ pos: Math.max(0, h.pos), pad, vel: h.vel });
  }
  return { hits, steps: bars * 16 };
}

/** A written pattern's steps as hits (probability and micro-timing kept). */
export function patternKitPhrase(p: Pattern): KitPhrase {
  const hits: KitHit[] = [];
  for (const [padKey, row] of Object.entries(p.steps)) {
    const pad = Number(padKey);
    for (const [stepKey, s] of Object.entries(row ?? {})) {
      if (!s || s.v <= 0) continue;
      hits.push({ pos: Math.max(0, Number(stepKey) + (s.micro ?? 0)), pad, vel: s.v, ...(s.p !== undefined && s.p < 1 ? { prob: s.p } : {}) });
    }
  }
  return { hits, steps: p.length };
}

export interface KitAuditionEngine {
  isInitialized(): boolean;
  init(): Promise<unknown>;
  audioNow(): number;
  trigger(padIdx: number, vel127: number, when?: number, gateSec?: number): void;
}

const LOOKAHEAD = 0.2;   // seconds scheduled ahead
const TICK_MS = 40;

/** Loop `next()` phrases on the engine at `bpm` until stopped. A new phrase is asked for each
 *  time round, so a drummer plays a fresh take every pass. */
export function startKitAudition(engine: KitAuditionEngine, next: () => KitPhrase, bpm: number): Audition {
  let playing = true;
  let timer = 0;
  const stepSec = 60 / bpm / 4;
  const run = () => {
    if (!playing) return;
    let phrase = next();
    let t0 = engine.audioNow() + 0.08;
    let cursor = 0; // index into phrase.hits (sorted)
    const sortHits = () => { phrase.hits.sort((a, b) => a.pos - b.pos); cursor = 0; };
    sortHits();
    const tick = () => {
      if (!playing) return;
      const horizon = engine.audioNow() + LOOKAHEAD;
      for (;;) {
        const phraseEnd = t0 + phrase.steps * stepSec;
        while (cursor < phrase.hits.length) {
          const h = phrase.hits[cursor];
          const at = t0 + h.pos * stepSec;
          if (at > horizon) break;
          cursor++;
          if (h.prob !== undefined && Math.random() > h.prob) continue;
          if (at >= engine.audioNow() - 0.01) {
            try { engine.trigger(h.pad, h.vel, Math.max(at, engine.audioNow()), stepSec * 2); } catch { /* one bad pad never stops the preview */ }
          }
        }
        if (cursor < phrase.hits.length || phraseEnd > horizon || phrase.steps <= 0) break;
        // Phrase done within the window: roll into the next take.
        t0 = phraseEnd;
        phrase = next();
        sortHits();
      }
      timer = window.setTimeout(tick, TICK_MS);
    };
    tick();
  };
  if (engine.isInitialized()) run();
  else void engine.init().then(run);
  return {
    get playing() { return playing; },
    stop() { playing = false; window.clearTimeout(timer); },
  };
}

// Preview mode is a setting, not a one-off: once it's on, every preset you move to plays, in any
// drum library, until you turn it off.
let previewOn = false;
export const previewModeOn = () => previewOn;
export const setPreviewMode = (on: boolean) => { previewOn = on; };
