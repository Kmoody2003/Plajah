// services/make/partStore.ts — saving code-built parts to the user's account (feedback_sync_everywhere).
// Browser-only (Firebase). Two pieces, both in the cloud:
//   1. The part record — recipe + manifest — as a creative project of kind `game-part` through
//      scheduleCreativeSync: Firestore head + Storage versions, offline outbox, every signed-in device sees it.
//      The recipe is the source of truth: any device rebuilds the exact part from it (same hash).
//   2. The GLB and manifest files, content-addressed at users/{uid}/make/parts/{partId}.glb|.json, so the same
//      part is uploaded once however often it is saved, and game builds / the Studio library can fetch it.
// Signed out: nothing is saved and the caller is told so (the part still works in the page).
import { ref, uploadBytes, getDownloadURL, getMetadata } from 'firebase/storage';
import { auth, storage } from '../firebase';
import { scheduleCreativeSync, listCloudProjects, loadCloudProject } from '../creativeCloud/cloudStore';
import type { PartManifest } from '../../playkit/parts/export';
import type { PartRecipe } from '../../playkit/parts/types';
import type { MadePart } from './parts';
import { shelfItem, type ShelfSource } from './partShelf';

export const PART_KIND = 'game-part';

export interface SavedPart {
  id: string;
  name: string;
  recipe: PartRecipe;
  hash: string;
  glbUrl: string;
  manifestUrl: string;
  thumbUrl?: string;
  manifest: PartManifest;
  savedAt: number;
}

async function putOnce(path: string, bytes: Uint8Array, contentType = 'application/octet-stream'): Promise<string> {
  const r = ref(storage, path);
  try { await getMetadata(r); return await getDownloadURL(r); } catch { /* not there yet */ }
  // octet-stream: the owner path accepts it (storage.rules isOwnerPathType); model/gltf-binary isn't a listed media type
  await uploadBytes(r, bytes, { contentType, customMetadata: { kind: PART_KIND } });
  return getDownloadURL(r);
}

/** Save a made part to the signed-in user's account. Returns null (and saves nothing) when signed out. */
export async function savePart(made: MadePart): Promise<SavedPart | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const { manifest } = made;
  const base = `users/${uid}/make/parts/${manifest.id}`;
  // the shelf's cover picture; a failed render never blocks the save (the shelf renders one itself then)
  const thumb = import('../../playkit/parts/thumb').then(m => m.renderThumb(made.part)).then(async b => putOnce(`${base}.png`, new Uint8Array(await b.arrayBuffer()), 'image/png')).catch(() => undefined);
  const [glbUrl, manifestUrl, thumbUrl] = await Promise.all([
    putOnce(`${base}.glb`, made.glb),
    putOnce(`${base}.json`, new TextEncoder().encode(JSON.stringify(manifest, null, 1))),
    thumb,
  ]);
  const saved: SavedPart = { id: manifest.id, name: manifest.name, recipe: manifest.recipe, hash: manifest.hash, glbUrl, manifestUrl, thumbUrl, manifest, savedAt: Date.now() };
  scheduleCreativeSync({ kind: PART_KIND, localId: manifest.id, title: manifest.name, json: JSON.stringify(saved), ...(thumbUrl ? { coverUrl: thumbUrl } : {}) });
  return saved;
}

/** The user's saved parts, newest first (from the cloud, so every device lists the same ones). */
export async function listSavedParts(): Promise<{ id: string; title: string; updatedAt: number }[]> {
  const heads = await listCloudProjects(PART_KIND);
  return heads.map(h => ({ id: h.localId, title: h.title, updatedAt: h.updatedAt }));
}

export async function loadSavedPart(id: string): Promise<SavedPart | null> {
  const p = await loadCloudProject(PART_KIND, id);
  return p ? JSON.parse(p.json) as SavedPart : null;
}

/** The shelf over the user's cloud parts: one list query (names, covers, families from the ids), one load on open. */
export const cloudShelf: ShelfSource = {
  where: 'Your account · every device',
  async list() {
    const heads = await listCloudProjects(PART_KIND);
    return heads.map(h => shelfItem(h.localId, h.title, h.updatedAt, h.coverUrl ? { thumbUrl: h.coverUrl } : {})).filter((x): x is NonNullable<typeof x> => !!x);
  },
  async load(id) {
    const p = await loadSavedPart(id);
    return p ? { recipe: p.recipe, name: p.name, glbUrl: p.glbUrl, manifestUrl: p.manifestUrl } : null;
  },
};

/**
 * Admins: put the part on the Game Studio library shelf too (a prop, pipeline `make-code`, its recipe in the
 * settings so the Studio can rebuild or vary it). Uses the library's existing upload route.
 */
export async function addPartToStudioLibrary(made: MadePart, getToken: () => Promise<string | null>) {
  const { uploadAsset } = await import('../gamestudio/library/client');
  return uploadAsset(getToken, {
    kind: 'prop', name: made.manifest.name, glb: new Blob([made.glb as BlobPart], { type: 'model/gltf-binary' }), pipeline: 'make-code',
    tags: ['code-built', made.manifest.family.id, made.manifest.family.category], settings: { recipe: made.manifest.recipe, hash: made.manifest.hash, generator: made.manifest.generator },
  });
}
