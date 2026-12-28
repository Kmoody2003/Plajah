// playkit/world/compiler/levelWorker.ts: opens world blocks and places their copies off the game thread (levelLoader.ts).
import { decodeBlock, type Block } from './blockCodec';
import { placeInstances, type Placed, type PlaceSpec } from './placeInstances';

export interface OpenRequest { id: number; bytes: Uint8Array; place?: PlaceSpec }
export interface Opened { block: Block; placed: Placed[] }
export type OpenReply = { id: number; opened?: Opened; error?: string };
export function openBlock(bytes: Uint8Array, place?: PlaceSpec): Opened {
  const block = decodeBlock(bytes), t = place && block[place.table];
  return { block, placed: t ? placeInstances(t, place) : [] };
}
const scope = globalThis as unknown as { document?: unknown; importScripts?: unknown; WorkerGlobalScope?: unknown; onmessage: ((e: MessageEvent<OpenRequest>) => void) | null; postMessage: (m: OpenReply, t?: Transferable[]) => void };
if (scope.WorkerGlobalScope) scope.onmessage = (e) => {
  const { id, bytes, place } = e.data;
  try {
    const opened = openBlock(bytes, place), hand = new Set<ArrayBuffer>();
    for (const t of Object.values(opened.block)) for (const c of Object.values(t.columns)) hand.add(c.buffer as ArrayBuffer);
    for (const p of opened.placed) hand.add(p.matrices.buffer as ArrayBuffer).add(p.tones.buffer as ArrayBuffer);
    scope.postMessage({ id, opened }, [...hand]);
  } catch (err) { scope.postMessage({ id, error: String(err) }); }
};
