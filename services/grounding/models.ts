// The local answering lanes, built on what the app already has. No cloud lane yet (spec step 5).
import { createLocalLane, localStatus } from '../ai/localLane';
import { AriaLocalModel, ariaLocalModel } from '../aria/ariaLocalModel';
import type { GroundingModel } from './types';

/** The desktop app's model on this PC's graphics card, or null when this PC does not qualify. */
export async function desktopModel(signal?: AbortSignal): Promise<GroundingModel | null> {
  const s = await localStatus();
  if (!s.qualifies || !s.available) return null;
  return { lane: 'desktop', label: `${s.model ?? 'Local model'} on this PC`, call: createLocalLane({ signal }) };
}

/**
 * Aria's in-browser model. Call only after the person has turned it on: the first use downloads it.
 * Returns null where it cannot run.
 */
export async function browserModel(onStatus?: (s: string) => void): Promise<GroundingModel | null> {
  if (!AriaLocalModel.isSupported() || !(await ariaLocalModel.warm(onStatus))) return null;
  return {
    lane: 'browser',
    label: `${ariaLocalModel.modelId.split('/').pop()} in this browser`,
    call: (system, user, maxTokens = 700, opts) => ariaLocalModel.chat(
      [{ role: 'system', content: system }, { role: 'user', content: user }],
      { maxNewTokens: maxTokens, temperature: opts?.temperature ?? 0.2 },
    ),
  };
}

/** Free the chat model before the embedder loads (never both in one tab). */
export function releaseBrowserModel(): void {
  if (ariaLocalModel.status !== 'idle') ariaLocalModel.reset();
}
