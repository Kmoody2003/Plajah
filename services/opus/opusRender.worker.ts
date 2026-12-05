// Dedicated Web Worker for Opus 8.4 Zero-Gap Acoustic Orchestra & 3D Concert Hall Rendering.
//
// Runs `OpusRendererCore` (`plajah_audio.wasm` + 16-channel `ChamberAcousticsEngine`) completely
// off the UI main thread and completely off the real-time AudioContext render thread.
// Stereo Float32 chunks are transferred zero-copy back to `OpusStreamEngine`.

import { OpusRendererCore, type AudioStem, type SerializedOpusScore } from './opusRendererCore';
import type { SampledChairs } from './sampledChairs';
import type { AcousticVenueId, OpusRigId } from './types';

export type OpusWorkerIn =
  | {
      type: 'init';
      module: WebAssembly.Module;
      score: SerializedOpusScore;
      sampleRate: number;
      startSec: number;
      venue: AcousticVenueId;
      hallMix?: number;
      roomAir?: boolean;
      /** Recorded takes behind some chairs (decoded on the main thread). */
      samples?: SampledChairs;
      /** Pre-rendered audio on the score clock (the 8.9 singer). */
      stems?: AudioStem[];
    }
  | {
      type: 'render';
      seq: number;
      durationSec: number;
    }
  | {
      type: 'venue';
      venue: AcousticVenueId;
    }
  | {
      type: 'acoustics';
      hallMix?: number;
      roomAir?: boolean;
    }
  | {
      type: 'dispose';
    };

export type OpusWorkerOut =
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
      activeRigs: OpusRigId[];
      chairLevels: Partial<Record<OpusRigId, number>>;
      movementIndex: number;
      dynamicEnergy: number;
      renderMs: number;
      rtf: number;
      finished: boolean;
    }
  | {
      type: 'error';
      message: string;
    };

let core: OpusRendererCore | null = null;

const post = (msg: OpusWorkerOut, transfer?: Transferable[]) => {
  (self as unknown as { postMessage: (m: unknown, t?: Transferable[]) => void }).postMessage(msg, transfer);
};

self.onmessage = (ev: MessageEvent<OpusWorkerIn>) => {
  const msg = ev.data;
  if (!msg) return;
  try {
    if (msg.type === 'init') {
      core?.dispose();
      core = new OpusRendererCore(msg.module, msg.score, msg.sampleRate, msg.startSec, {
        venue: msg.venue,
        hallMix: msg.hallMix,
        roomAir: msg.roomAir,
        samples: msg.samples,
        stems: msg.stems,
      });
      post({ type: 'ready', sampleRate: msg.sampleRate });
    } else if (msg.type === 'venue') {
      core?.setVenue(msg.venue);
    } else if (msg.type === 'acoustics') {
      core?.setAcousticOptions({ hallMix: msg.hallMix, roomAir: msg.roomAir });
    } else if (msg.type === 'render') {
      if (!core) {
        post({ type: 'error', message: 'Opus worker not initialized' });
        return;
      }
      const chunk = core.renderChunk(msg.durationSec);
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
          chairLevels: chunk.chairLevels,
          movementIndex: chunk.movementIndex,
          dynamicEnergy: chunk.dynamicEnergy,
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
