// playkit/world/pjworld/buildWorker.ts
//
// Builds PJWorlds off the game thread: the clustering of a merged mesh costs about 1 ms per 800 vertices, too much for a frame.
// buildPool.ts starts this worker; the arrays travel both ways without being copied. No three.js here.
import { buildPJWorld, pjWorldReady, type PJMaterial, type PJWorld, type PJWorldPart } from './format';
import { buildStrataWorld, strataReady } from './strata';
import { mergePlacements, type PJMergeSpec, type PJSourceGeo } from './merge';

export interface PJBuildRequest { id: number; name: string; parts?: PJWorldPart[]; merge?: PJMergeSpec; geos?: PJSourceGeo[]; /** detail chosen per cluster (strata.ts) */ strata?: boolean; materials: PJMaterial[] }
export interface PJBuildReply { id: number; world?: PJWorld; error?: string; ms: number }

const sources = new Map<string, PJSourceGeo>();
const scope = self as unknown as { onmessage: ((e: MessageEvent<PJBuildRequest>) => void) | null; postMessage(m: PJBuildReply, transfer: Transferable[]): void };
scope.onmessage = (e) => {
  const { id, name, parts, merge, geos, strata, materials } = e.data, t0 = performance.now();
  for (const g of geos ?? []) sources.set(g.key, g);
  void (strata ? strataReady : pjWorldReady).then(() => {
    const world = (strata ? buildStrataWorld : buildPJWorld)(name, merge ? [mergePlacements(merge, (k) => sources.get(k))] : parts ?? [], materials);
    scope.postMessage({ id, world, ms: performance.now() - t0 }, [world.vertices, world.triangles.buffer, world.clusters]);
  }).catch((err: unknown) => scope.postMessage({ id, error: String(err), ms: performance.now() - t0 }, []));
};
