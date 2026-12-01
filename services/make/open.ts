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

// The dock is lazy-loaded; a request made before it mounts waits here instead of being lost.
let dockReady = false;
let pending: MakeOpenRequest | null = null;

export function openMake(req: MakeOpenRequest) {
  if (!dockReady) pending = req;
  window.dispatchEvent(new CustomEvent<MakeOpenRequest>(MAKE_OPEN_EVENT, { detail: req }));
}

/** MakeDock calls this once its listeners are attached; returns the request that arrived before it, if any. */
export function makeDockReady(): MakeOpenRequest | null {
  dockReady = true;
  const p = pending; pending = null;
  return p;
}

export const MAKE_ROOM_EVENT = 'plajah:make-room';

/** A room says what it knows (on mount / selection change) so Alt+Space opens the Spark Bar with it. */
let lastRoom: MakeOpenRequest | null = null;
/** The room that registered last (for a dock that mounts after it). */
export const currentMakeRoom = () => lastRoom;

export function registerMakeRoom(req: MakeOpenRequest) {
  lastRoom = req;
  window.dispatchEvent(new CustomEvent<MakeOpenRequest>(MAKE_ROOM_EVENT, { detail: req }));
}
