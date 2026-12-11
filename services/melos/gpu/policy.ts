// Where heavy audio DSP runs. Plajah is a whole platform in one tab (feeds, video, games, calls),
// so audio should leave CPU headroom when it can: long convolutions (reverbs, bodies, binaural)
// go to the GPU whenever it is healthy, and every GPU path falls back to the CPU on its own.
//
//   localStorage 'plajah.gpuAudio' = 'auto' (default) | 'gpu' | 'cpu'
//   localStorage 'plajah.gpuAudio.power' = 'low-power' (default; integrated GPUs answer sooner) | 'high-performance'

export type GpuAudioMode = 'auto' | 'gpu' | 'cpu';

export function gpuAudioMode(): GpuAudioMode {
  try {
    const v = globalThis.localStorage?.getItem('plajah.gpuAudio');
    return v === 'gpu' || v === 'cpu' ? v : 'auto';
  } catch {
    return 'auto';
  }
}
