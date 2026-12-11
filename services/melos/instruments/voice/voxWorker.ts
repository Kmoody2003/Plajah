/// <reference lib="webworker" />
// Renders one VOX singer off the main thread. The engine is pure TypeScript and offline, so the
// Chora panel sends whole phrases (or one choir member at a time) and plays the result.

import { renderVoice, voiceMotion, type VNote, type VoiceParams } from './engine';

interface Req { id: number; notes: VNote[]; params: Partial<VoiceParams>; seconds: number; seed: number; motion?: boolean }

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, notes, params, seconds, seed, motion } = e.data;
  try {
    if (motion) {
      const m = voiceMotion(notes, params, seconds, seed);
      (self as unknown as Worker).postMessage({ id, motion: m }, [m.areas.buffer]);
      return;
    }
    const pcm = renderVoice(notes, params, seconds, seed);
    (self as unknown as Worker).postMessage({ id, pcm }, [pcm.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
