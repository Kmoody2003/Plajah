// Dedicated Web Worker for Endless Hour zero-dropout WASM score rendering.
//
// Runs ScoreRendererCore (plajah_audio.wasm + AetherHall) completely off the UI main thread and
// completely off the real-time AudioContext render thread. Rendered Float32 stereo chunks are
// transferred zero-copy back to ScoreStreamEngine for sample-exact AudioBufferSourceNode playback.

import { ScoreRendererCore, type SerializedEndlessScore, type StemBuffer } from './scoreRendererCore';
import type { SoundTuning } from './soundTuning';

export type ScoreWorkerIn =
  | {
      type: 'init';
      module: WebAssembly.Module;
      score: SerializedEndlessScore;
      sampleRate: number;
      startSec: number;
      tuning: SoundTuning;
    }
  | {
      type: 'render';
      seq: number;
      durationSec: number;
      tuning?: Partial<SoundTuning>;
    }
  | {
      type: 'tuning';
      tuning: Partial<SoundTuning>;
    }
  | {
      /** Decoded vocal stems (PCM transferred); kept across re-inits at a new sample rate. */
      type: 'stems';
      stems: StemBuffer[];
    }
  | {
      type: 'dispose';
    };

export type ScoreWorkerOut =
  | {
      type: 'ready';
      sampleRate: number;
    }
  | {
      type: 'chunk';
      seq: number;
      left: Float32Array;
      right: Float32Array;
      startSec: number;
      durationSec: number;
      frames: number;
      sampleRate: number;
      activeRigs: string[];
      movementLabel: string | null;
      renderMs: number;
      rtf: number;
      finished: boolean;
    }
  | {
      type: 'error';
      message: string;
    };

let core: ScoreRendererCore | null = null;
const stemBank: StemBuffer[] = [];

const post = (msg: ScoreWorkerOut, transfer?: Transferable[]) => {
  (self as unknown as { postMessage: (m: unknown, t?: Transferable[]) => void }).postMessage(msg, transfer);
};

self.onmessage = (ev: MessageEvent<ScoreWorkerIn>) => {
  const msg = ev.data;
  if (!msg) return;
  try {
    if (msg.type === 'init') {
      core?.dispose();
      core = new ScoreRendererCore(msg.module, msg.score, msg.sampleRate, msg.startSec, msg.tuning);
      if (stemBank.length) core.setStems(stemBank);
      post({ type: 'ready', sampleRate: msg.sampleRate });
    } else if (msg.type === 'stems') {
      stemBank.push(...msg.stems);
      core?.setStems(msg.stems);
    } else if (msg.type === 'tuning') {
      core?.updateTuning(msg.tuning);
    } else if (msg.type === 'render') {
      if (!core) {
        post({ type: 'error', message: 'Worker not initialized' });
        return;
      }
      const chunk = core.renderChunk(msg.durationSec, msg.tuning);
      post(
        {
          type: 'chunk',
          seq: msg.seq,
          left: chunk.left,
          right: chunk.right,
          startSec: chunk.startSec,
          durationSec: chunk.durationSec,
          frames: chunk.frames,
          sampleRate: chunk.sampleRate,
          activeRigs: chunk.activeRigs,
          movementLabel: chunk.movementLabel,
          renderMs: chunk.renderMs,
          rtf: chunk.rtf,
          finished: core.isFinished,
        },
        [chunk.left.buffer, chunk.right.buffer],
      );
    } else if (msg.type === 'dispose') {
      core?.dispose();
      core = null;
    }
  } catch (err) {
    post({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
};
