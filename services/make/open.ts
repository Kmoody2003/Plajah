// services/make/open.ts — open Plajah Make from any room. One dock lives in App; rooms call openMake().
import type { MakeContext, MakeOutput } from './types';

export interface MakeOpenRequest {
  context: MakeContext;
  /** thread = full conversation (Aria / menu); bar = Spark Bar over the room. */
  surface?: 'thread' | 'bar';
  /** Pre-filled request (e.g. from Aria). */
  text?: string;
  /** Called by "Use" / the place step. */
  onUse?: (outputs: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  useLabel?: string;
}

export const MAKE_OPEN_EVENT = 'plajah:make-open';

export function openMake(req: MakeOpenRequest) {
  window.dispatchEvent(new CustomEvent<MakeOpenRequest>(MAKE_OPEN_EVENT, { detail: req }));
}

export const MAKE_ROOM_EVENT = 'plajah:make-room';

/** A room says what it knows (on mount / selection change) so Alt+Space opens the Spark Bar with it. */
export function registerMakeRoom(req: MakeOpenRequest) {
  window.dispatchEvent(new CustomEvent<MakeOpenRequest>(MAKE_ROOM_EVENT, { detail: req }));
}
