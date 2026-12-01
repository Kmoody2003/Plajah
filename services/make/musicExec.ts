// services/make/musicExec.ts — Make's music steps on Chora's own music engines (services/melos/generation).
// Those engines are admin-only while in evaluation, so music is offered only to accounts that can run them.
// Like Chora itself, a failure never falls back to a synthesizer pretending to be generation.
import { getMusicEngines, runLocalMusicGeneration, type EngineStatus } from '../melos/generation/client';
import type { GenerationRequest } from '../melos/generation/types';
import type { MakeContext, MakeStep } from './types';
import type { StepOutput } from './runner';

/** Engines that return audio, best fit for short ideas first. */
const PREFERRED = ['magenta-rt2', 'ace-step-2.5', 'ace-step'] as const;

let cached: { at: number; engine: EngineStatus | null } | null = null;

export async function musicEngine(): Promise<EngineStatus | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.engine;
  let engine: EngineStatus | null = null;
  try {
    const list = await getMusicEngines();
    const ok = list.filter(e => e.runtimeConnected && e.access.allowed && (e.kinds.includes('audio') || e.kinds.includes('sample')));
    engine = PREFERRED.map(id => ok.find(e => e.id === id)).find(Boolean) ?? ok[0] ?? null;
  } catch { engine = null; } // signed out, not an admin, or the music lab isn't running
  cached = { at: Date.now(), engine };
  return engine;
}

export async function makeMusic(step: MakeStep, ctx: MakeContext, signal?: AbortSignal): Promise<StepOutput[]> {
  const engine = await musicEngine();
  if (!engine) throw new Error('Music generation is still in testing and is not available on this account yet.');
  const bpm = ctx.bpm ?? 92;
  const bars = ctx.bars ?? 8;
  const ac = new AbortController();
  signal?.addEventListener('abort', () => ac.abort(), { once: true });
  const outs: StepOutput[] = [];
  for (let i = 0; i < (step.count ?? 1); i++) {
    const req: GenerationRequest = {
      engine: engine.id, kind: engine.kinds.includes('audio') ? 'audio' : 'sample',
      prompt: step.prompt || step.label, lyrics: '', bpm, bars,
      seconds: Math.min(30, Math.round((bars * 4 * 60) / bpm)), key: ctx.key ?? '',
      seed: Math.floor(Math.random() * 2 ** 31),
    };
    const { result, audio } = await runLocalMusicGeneration(req, ac.signal);
    if (!audio) throw new Error(result.warning || 'The music engine returned no audio.');
    outs.push({ url: URL.createObjectURL(audio), mime: audio.type || result.mime || 'audio/wav' });
  }
  return outs;
}
