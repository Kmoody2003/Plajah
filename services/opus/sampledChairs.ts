// Recorded samples for an Opus chair (first user: the 8.9 jazz kit, services/jazz/kitSamples.ts).
//
// A sampled chair keeps its physical engine and adds a second engine instance playing KERA
// sample voices. Notes listed in `pads` play a recorded take; every other note falls through to
// the physical engine (brush sweeps, press rolls and the like, which one-shots can't do).
// Decoding happens before the renderer is built, so `OpusRendererCore` stays synchronous and the
// whole set can be handed to its worker in one message.

import type { OpusRigId } from './types';

/** One decoded take: channel-major PCM at its own sample rate. */
export interface DecodedTake {
  channels: Float32Array[];
  sampleRate: number;
}

/** A pad: velocity layers soft → hard; each layer lists round-robin takes (indices into `takes`). */
export interface SampledPad {
  gainDb: number;
  layers: { maxVel: number; takes: number[] }[];
}

export interface SampledChair {
  /** MIDI note → pad. */
  pads: Record<number, SampledPad>;
  takes: DecodedTake[];
  /** Level of the sampled engine against the physical one, in dB (0 = as recorded). */
  gainDb?: number;
  /** Composer velocity (0..1) that should reach the hardest layer; quieter strokes scale down. */
  fullVelocity?: number;
  /** Cut a take's ring after this long (it fades over the release): rides struck every beat
   *  would otherwise stack a dozen 4-second washes. */
  maxRingSec?: number;
}

export type SampledChairs = Partial<Record<OpusRigId, SampledChair>>;

/** Engine slots per instance (rust/plajah-audio sample bank). */
export const MAX_SAMPLE_SLOTS = 128;

/** The stroke a chair plays for `velocity`: layer, take and the velocity to hand the engine. */
export function pickTake(
  chair: SampledChair,
  pad: SampledPad,
  velocity: number,
  rr: number,
): { take: number; engineVelocity: number } | null {
  const full = chair.fullVelocity ?? 0.6;
  const v = Math.max(0.02, Math.min(1, velocity / full));
  const vel127 = Math.round(v * 127);
  const layer = pad.layers.find((l) => vel127 <= l.maxVel) ?? pad.layers[pad.layers.length - 1];
  if (!layer || !layer.takes.length) return null;
  const take = layer.takes[rr % layer.takes.length];
  if (take < 0 || take >= chair.takes.length || take >= MAX_SAMPLE_SLOTS) return null;
  // The layers already carry the natural soft-to-hard difference; within a layer, follow the
  // stroke a little (the engine scales amplitude by 0.25 + 0.75·vel).
  const level = Math.min(1, Math.pow(10, pad.gainDb / 20));
  const within = 0.7 + 0.3 * v;
  return { take, engineVelocity: Math.max(0, ((0.25 + 0.75) * level * within - 0.25) / 0.75) };
}
