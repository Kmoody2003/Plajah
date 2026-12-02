// The game side of Play-in-editor (docs/game-studio-unified-plan.md Phase 0). When the Game Studio opens
// the game (?studio=1 inside its iframe), the game reports its level defaults, waits briefly for the
// project's copy of the level, and applies it before anyone spawns. Outside the Studio it does nothing.
//
// main.ts calls applyStudioProject(levelId, arena) right after building the arena. Besides the look, it
// returns the project level itself (its rules and zones) and the names the Studio sent, for the rule player.
//
// Library pieces (props from the Studio's asset library) arrive as `asset` messages with their bytes, usually
// just after the level. The hook waits for the ones the level uses, then builds them into the arena's group
// before main.ts builds collision, so they are solid in Play just as the built-in pieces are.

import type { Level } from '../shrine';
import { applyProjectLevel, exportDefaults, moduleByParam } from './levelModules';
import { GAME_SOURCE, isStudioMessage } from '../../../../services/gamestudio/runtime';
import { isLibraryPrefab, libraryAssetId, libraryAssetsIn } from '../../../../services/gamestudio/libraryPieces';
import type { GameLevel } from '../../../../services/gamestudio/schema';
import { libraryTemplate, placeLibraryModel } from './libraryModels';
import { isPlayFrom, type PlayFrom } from '../../../../services/gamestudio/playFrom';
import * as THREE from 'three/webgpu';
import type { LevelPath } from '../../../../services/gamestudio/schema';
import { buildPathMesh, clearGrassAlong, type GroundAt } from './pathMeshes';

export interface StudioLevel { exposure: number; far: number; level: GameLevel; names: Record<string, string>; libraryPieces: number; missingPieces: string[]; playFrom: PlayFrom | null }

/** Build the project's paths into the arena once its collision exists (they are laid on that ground). */
export function addStudioPaths(group: THREE.Object3D, paths: LevelPath[], groundAt: GroundAt, profiles?: Map<string, { y: number[] }> | null): number {
  const root = new THREE.Group();
  root.name = 'studio-paths';
  root.userData.noCollide = true;
  for (const t of paths) { try { root.add(buildPathMesh(t, groundAt, profiles?.get(t.id)?.y)); } catch (err) { console.warn('[rift-studio] path', t.id, err); } }
  group.add(root);
  clearGrassAlong(group, paths); // grass doesn't grow through a road
  return root.children.length;
}

export async function applyStudioProject(levelParam: string, level: Level, timeoutMs = 2500, assetWaitMs = 15000): Promise<StudioLevel | null> {
  const inStudio = new URLSearchParams(location.search).get('studio') === '1' && window.parent !== window;
  if (!inStudio) return null;
  const mod = moduleByParam(levelParam);
  let names: Record<string, string> = {};
  let playFrom: PlayFrom | null = null;

  // models from the library, collected from the first moment (they may arrive before or after the level)
  const assets = new Map<string, ArrayBuffer>();
  let assetArrived: (() => void) | null = null;
  const onAsset = (e: MessageEvent) => {
    if (e.source !== window.parent || !isStudioMessage(e.data) || e.data.type !== 'asset') return;
    assets.set(e.data.assetId, e.data.glb);
    assetArrived?.();
  };
  window.addEventListener('message', onAsset);

  const project = await new Promise<GameLevel | null>((resolve) => {
    const timer = setTimeout(() => { window.removeEventListener('message', on); resolve(null); }, timeoutMs);
    function on(e: MessageEvent) {
      if (e.source !== window.parent || !isStudioMessage(e.data) || e.data.type !== 'level') return;
      clearTimeout(timer);
      window.removeEventListener('message', on);
      names = e.data.names ?? {};
      playFrom = isPlayFrom(e.data.playFrom) ? e.data.playFrom : null;
      resolve(e.data.level);
    }
    window.addEventListener('message', on);
    window.parent.postMessage({ source: GAME_SOURCE, type: 'ready', defaults: exportDefaults(mod, level) }, '*');
  });
  if (!project || project.module.id !== mod.id) { window.removeEventListener('message', onAsset); return null; }

  // wait (bounded) for every library model this level uses
  const needed = libraryAssetsIn(project.instances);
  const deadline = Date.now() + assetWaitMs;
  while (needed.some(id => !assets.has(id)) && Date.now() < deadline) {
    await new Promise<void>(r => { assetArrived = r; setTimeout(r, Math.max(0, deadline - Date.now())); });
    assetArrived = null;
  }
  window.removeEventListener('message', onAsset);

  const applied = applyProjectLevel(mod, level, project);
  // "Play from here": start (and respawn) at the spot picked in the World view, not the level's spawn
  const start = playFrom as PlayFrom | null; // set inside the message callback above
  if (start) level.spawns.a = { pos: new THREE.Vector3(...start.pos), yaw: start.yaw };
  let libraryPieces = 0;
  const missing = new Set<string>();
  await Promise.all(project.instances.filter(i => isLibraryPrefab(i.prefab)).map(async inst => {
    const id = libraryAssetId(inst.prefab)!;
    const glb = assets.get(id);
    if (!glb) { missing.add(id); return; }
    try { level.group.add(placeLibraryModel(await libraryTemplate(id, glb), inst)); libraryPieces++; }
    catch (err) { missing.add(id); console.warn('[rift-studio] library piece', id, err); }
  }));
  if (missing.size) console.warn(`[rift-studio] ${missing.size} library model(s) didn't arrive in time:`, [...missing]);
  return { ...applied, level: project, names, libraryPieces, missingPieces: [...missing], playFrom };
}
