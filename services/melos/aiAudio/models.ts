// Plajah AI audio — the model registry.
//
// Every model here is served same-origin from public/models/ai-audio/ (or, for Whisper, from the
// Hugging Face CDN like Ambo's ASR) and its licence allows hosting and redistribution. The same
// file runs on every device: the runner tries the NPU (WebNN), then WebGPU, then CPU (wasm).
//
// Licences checked 2026-12-11:
//   basic-pitch  nmp.onnx         Apache-2.0  (Spotify AB)           github.com/spotify/basic-pitch
//   gtcrn        gtcrn_simple.onnx MIT        (Rong Xiaobin, 2024)   github.com/Xiaobin-Rong/gtcrn
//   whisper      *_timestamped     MIT        (OpenAI; onnx-community exports)
// Rejected / not used yet:
//   CREPE (MIT) — pitch only, no onsets; Basic Pitch gives both in one pass.
//   DeepFilterNet3 (MIT/Apache) — the better 48 kHz denoiser, but its ONNX streaming export
//     needs three graphs + ERB/DF state; planned as the "pro" cleanup tier.
//   RNNoise (BSD) — C/wasm only, not an ONNX graph, so it can't ride the NPU/GPU path.
//   NVIDIA/Krisp/Adobe models — licences forbid redistribution.

import type { AiDevice } from './device';

export type AiModelId = 'notes' | 'clean' | 'lyrics';

export interface AiModelInfo {
  id: AiModelId;
  name: string;
  licence: string;
  source: string;
  /** Same-origin URL of the ONNX file (direct-ORT models). */
  url?: string;
  /** Hugging Face id (transformers.js models). */
  hf?: string;
  /** Sample rate the model expects. */
  rate: number;
  /** Symbolic dims to pin so WebNN (static graphs) can compile the model. */
  freeDims?: Record<string, number>;
  /** Devices Auto may pick, best first (a device the user forces is always tried). */
  devices: AiDevice[];
  /** Steady-state time one inference must beat on a device, or Auto moves on. */
  budgetMs?: number;
}

export const AI_MODELS: Record<AiModelId, AiModelInfo> = {
  notes: {
    id: 'notes',
    name: 'Basic Pitch (ICASSP 2022)',
    licence: 'Apache-2.0',
    source: 'https://github.com/spotify/basic-pitch',
    url: '/models/ai-audio/basic-pitch-nmp.onnx',
    rate: 22050,
    freeDims: { unk__749: 1, unk__750: 1, unk__751: 1, unk__752: 1 },
    // WebGPU fails on one of its Mul kernels (ORT web 1.27, Intel Xe, 2026-12-11) — Auto falls back.
    devices: ['webnn-npu', 'webgpu', 'wasm'],
    budgetMs: 400,
  },
  clean: {
    id: 'clean',
    name: 'GTCRN (streaming, DNS3)',
    licence: 'MIT',
    source: 'https://github.com/Xiaobin-Rong/gtcrn',
    url: '/models/ai-audio/gtcrn_simple.onnx',
    rate: 16000,
    // One tiny step every 16 ms: WebGPU's per-run dispatch + readback made it ~200 ms a step on the
    // Intel iGPU (2026-12-11), so Auto keeps it on the NPU or the CPU.
    devices: ['webnn-npu', 'wasm'],
    budgetMs: 8,
  },
  lyrics: {
    id: 'lyrics',
    name: 'Whisper tiny.en (word timestamps)',
    licence: 'MIT',
    source: 'https://huggingface.co/onnx-community/whisper-tiny.en_timestamped',
    hf: 'onnx-community/whisper-tiny.en_timestamped',
    rate: 16000,
    devices: ['webnn-npu', 'webgpu', 'wasm'],
  },
};

/** Basic Pitch graph constants. */
export const BP = {
  WINDOW: 43844,          // input samples at 22.05 kHz (≈1.99 s)
  FRAMES: 172,            // output frames per window
  HOP: 256,               // samples per frame → 86.13 frames/s
  MIDI0: 21,              // note bin 0 = A0
  INPUT: 'serving_default_input_2:0',
  NOTE: 'StatefulPartitionedCall:1',
  ONSET: 'StatefulPartitionedCall:2',
  CONTOUR: 'StatefulPartitionedCall:0',
  EDGE: 15,               // frames at each window edge the model can't see past (Basic Pitch drops them too)
} as const;
