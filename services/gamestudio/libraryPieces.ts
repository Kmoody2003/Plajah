// Library pieces in a level: a prop, character or tree from the Studio's asset library placed as an instance.
// The instance's prefab is `library:<assetId>`; the model itself comes from the library (the Studio fetches it
// with the sign-in token and hands the bytes to the game page, which builds it). Unlike the parametric prefabs
// (built in world space from their size settings), a library piece is a fixed model, so it can be scaled.

import type { Instance, Vec3 } from './schema';

export const LIBRARY_PREFIX = 'library:';
export const isLibraryPrefab = (prefab: string | null | undefined): prefab is string => !!prefab && prefab.startsWith(LIBRARY_PREFIX);
export const libraryPrefab = (assetId: string) => `${LIBRARY_PREFIX}${assetId}`;
export const libraryAssetId = (prefab: string) => (isLibraryPrefab(prefab) ? prefab.slice(LIBRARY_PREFIX.length) : null);

/** A new instance of a library asset, with an id not yet used in the level. */
export function libraryInstance(assetId: string, name: string, pos: Vec3, taken: string[]): Instance {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'piece';
  let n = 1;
  while (taken.includes(`${base}-${n}`)) n++;
  return { id: `${base}-${n}`, prefab: libraryPrefab(assetId), pos, rot: [0, 0, 0], scale: [1, 1, 1], params: { name } };
}

/** What a person calls an instance: the library name, else the prefab's. */
export const libraryName = (inst: Instance) => (isLibraryPrefab(inst.prefab) ? String(inst.params?.name ?? 'Library piece') : null);

/** Uniform scale, clamped to something a level can hold. */
export const clampScale = (s: number) => Math.round(Math.min(20, Math.max(0.05, s)) * 100) / 100;

/** The library assets a level uses (to send to the game page once each). */
export const libraryAssetsIn = (instances: Instance[]) => [...new Set(instances.map(i => libraryAssetId(i.prefab)).filter((x): x is string => !!x))];
