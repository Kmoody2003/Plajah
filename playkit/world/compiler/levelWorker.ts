// playkit/world/compiler/levelWorker.ts: opens world blocks off the game thread (levelLoader.ts), places their copies and builds their meshes.
//
// A game with makers of its own (geometry built from a compiled table) has its own worker file: `import { provide } from '.../levelWorker'; provide('kerbs', makeKerbs);`
// and hands it to the loader ({ worker: () => new Worker(new URL('./apexLevelWorker.ts', import.meta.url), { type: 'module' }) }).
import { decodeBlock, type Block } from './blockCodec';
import { placeInstances, type Placed, type PlaceSpec } from './placeInstances';
import { makeMeshes } from './bakedMesh';

/** turns an opened block into what the game puts up. `hand`: the buffers in `made`, given over to the game thread without copying */
export type Maker = (block: Block, spec: unknown) => { made: unknown; hand: ArrayBuffer[] };
const makers = new Map<string, Maker>([['meshes', makeMeshes]]);
export const provide = (name: string, make: Maker): void => { makers.set(name, make); };

export interface OpenRequest { id: number; bytes: Uint8Array; place?: PlaceSpec; make?: { name: string; spec?: unknown } }
/** `block` is empty when a maker used it up */
export interface Opened { block: Block; placed: Placed[]; made?: unknown }
export type OpenReply = { id: number; opened?: Opened; error?: string };
export function openBlock(bytes: Uint8Array, place?: PlaceSpec, make?: OpenRequest['make'], here?: Maker): { opened: Opened; hand: ArrayBuffer[] } {
  const block = decodeBlock(bytes);
  if (make) { const m = here ?? makers.get(make.name); if (!m) throw new Error('no maker called ' + make.name); const { made, hand } = m(block, make.spec); return { opened: { block: {}, placed: [], made }, hand }; }
  const t = place && block[place.table], placed = t ? placeInstances(t, place) : [], hand = new Set<ArrayBuffer>();
  for (const b of Object.values(block)) for (const c of Object.values(b.columns)) hand.add(c.buffer as ArrayBuffer);
  for (const p of placed) hand.add(p.matrices.buffer as ArrayBuffer).add(p.tones.buffer as ArrayBuffer);
  return { opened: { block, placed }, hand: [...hand] };
}
const scope = globalThis as unknown as { WorkerGlobalScope?: unknown; onmessage: ((e: MessageEvent<OpenRequest>) => void) | null; postMessage: (m: OpenReply, t?: Transferable[]) => void };
if (scope.WorkerGlobalScope) scope.onmessage = (e) => {
  const { id, bytes, place, make } = e.data;
  try { const { opened, hand } = openBlock(bytes, place, make); scope.postMessage({ id, opened }, hand); } catch (err) { scope.postMessage({ id, error: String(err) }); }
};
