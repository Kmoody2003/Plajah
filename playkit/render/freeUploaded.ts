// playkit/render/freeUploaded.ts
//
// Give back the memory copy of a fixed mesh's vertices once the graphics card has them. three.js keeps every geometry array for the life of the
// geometry; for a merged city that was 1.7 GB of the page's memory on top of the same bytes on the card (Apex, 2026-12-23, with free memory on the
// laptop down to 0.3 GB). The WebGPU backend never calls BufferAttribute.onUpload, so this waits for the mesh's first draw instead.
//
// Only for geometry that is never edited, raycast, cloned or disposed-and-reused afterwards: its arrays are gone. Bounds must be set beforehand.
import * as THREE from 'three/webgpu';

export const freeUploadedStats = { meshes: 0, bytes: 0 };
const plainAfter = THREE.Object3D.prototype.onAfterRender, noRaycast = (): void => { /* its vertices are on the graphics card only */ };

/** After this mesh's first draw, release its geometry arrays. Returns false (and does nothing) if the mesh already has an onAfterRender of its own. */
export function freeAfterUpload(mesh: THREE.Mesh): boolean {
  if (mesh.onAfterRender !== plainAfter) return false;
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  mesh.raycast = noRaycast;
  mesh.onAfterRender = (renderer) => {
    const backend = (renderer as unknown as { backend?: { get(o: object): { buffer?: unknown } } }).backend;
    if (!backend) { mesh.onAfterRender = plainAfter; return; }           // not the WebGPU renderer: keep the arrays
    const attrs = [...Object.values(g.attributes), g.index].filter((a): a is THREE.BufferAttribute => !!a && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute);
    for (const a of attrs) if (!backend.get(a).buffer) return;           // not uploaded yet (its shader may still be building): try again next draw
    for (const a of attrs) {
      const arr = a.array as unknown as { byteLength: number; constructor: new (n: number) => THREE.TypedArray };
      if (!arr.byteLength) continue;
      freeUploadedStats.bytes += arr.byteLength;
      a.array = new arr.constructor(0);                                  // same type (three reads it for the vertex format); `count` stays as it was
    }
    freeUploadedStats.meshes++;
    mesh.onAfterRender = plainAfter;
  };
  return true;
}

// ── textures ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A decoded picture stays in the page's memory after the graphics card has its copy: 16 MB for each 2048 px image, about 2 GB across Apex's world
// (2026-12-23, page at 8.8 GB). Once a texture has been on the card unchanged for two sweeps, its picture is closed and replaced by a note of its
// size. The texture on the card is untouched. A texture made later from the same picture (a clone) has nothing to upload and shows black; `late`
// counts those, so a game can see whether it is safe for it. Canvas, video and data textures are left alone; so is `userData.keepImage`.
export const freeTextureStats = { closed: 0, bytes: 0, late: 0 };
type TexData = { initialized?: boolean; version?: number; isDefaultTexture?: boolean };
const seenAt = new WeakMap<THREE.Texture, number>(), closedSources = new WeakSet<object>(), lateSeen = new WeakSet<THREE.Texture>();

/** One whole sweep over the scene's materials, in one go. In a running game use textureSweeper: over a large world this takes 100 ms or more. */
export function freeUploadedTextures(renderer: unknown, scene: THREE.Object3D): void { const w = sweep(renderer, scene); while (!w.next().done) { /* to the end */ } }

/**
 * The same sweep in slices: call the returned step often with a time budget in ms (say 1 ms, ten times a second). It returns true when a sweep has
 * just ended; the next one starts `restMs` later. One sweep in one go stalled Apex's game thread for 100-250 ms every five seconds (2026-12-24).
 */
export function textureSweeper(renderer: unknown, scene: THREE.Object3D, restMs = 5000): (budgetMs: number) => boolean {
  let work: Generator<void> | null = null, idleUntil = 0;
  return (budgetMs) => {
    const t0 = performance.now();
    if (!work) { if (t0 < idleUntil) return false; work = sweep(renderer, scene); }
    do { if (work.next().done) { work = null; idleUntil = performance.now() + restMs; return true; } } while (performance.now() - t0 < budgetMs);
    return false;
  };
}

function* sweep(renderer: unknown, scene: THREE.Object3D): Generator<void> {
  const textures = (renderer as { _textures?: { get(t: THREE.Texture): TexData } })._textures;
  if (!textures || typeof ImageBitmap === 'undefined') return;
  const done = new Set<THREE.Texture>(), ready = new Map<ImageBitmap, THREE.Texture[]>(), notYet = new Set<ImageBitmap>();
  const stack: THREE.Object3D[] = [scene], doneMats = new Set<THREE.Material>();
  for (let n = 0; stack.length; n++) {
    if ((n & 63) === 63) yield;
    const o = stack.pop()!;
    for (const c of o.children) stack.push(c);
    const mats = (o as THREE.Mesh).material; if (!mats) continue;
    for (const m of Array.isArray(mats) ? mats : [mats]) if (!doneMats.has(m)) { doneMats.add(m); for (const k in m) {
      const t = (m as unknown as Record<string, unknown>)[k] as THREE.Texture | null;
      if (!t || t.isTexture !== true || done.has(t)) continue;
      done.add(t);
      const src = t.source, d = textures.get(t), onCard = d.initialized === true && d.isDefaultTexture !== true && d.version === t.version && t.version > 0;
      if (closedSources.has(src)) { if (!onCard && !lateSeen.has(t)) { lateSeen.add(t); freeTextureStats.late++; } continue; }
      const img = src.data as ImageBitmap | null;
      if (!(img instanceof ImageBitmap)) continue;
      // every texture that shows this picture must be on the card, and have been at the last sweep too (it may still be being set up)
      const steady = onCard && seenAt.get(t) === t.version && t.userData.keepImage !== true;
      if (onCard) seenAt.set(t, t.version);
      if (steady) { let l = ready.get(img); if (!l) ready.set(img, l = []); l.push(t); } else notYet.add(img);
    } }
  }
  for (const [img, users] of ready) {
    if (notYet.has(img)) continue;
    const w = img.width, h = img.height, note = { width: w, height: h, closed: true };
    img.close();
    for (const t of users) {
      const src = t.source as unknown as { data: unknown; dataReady: boolean };
      if (closedSources.has(src)) continue;
      closedSources.add(src);
      src.dataReady = false;                                                                // a later user of this picture gets an empty texture, not an error
      // if a new picture is put in later (a preview swapped for its original), the source works as before
      Object.defineProperty(src, 'data', { configurable: true, enumerable: true, get: () => note, set(v: unknown) { Object.defineProperty(src, 'data', { configurable: true, enumerable: true, writable: true, value: v }); src.dataReady = true; closedSources.delete(src); } });
    }
    freeTextureStats.closed++; freeTextureStats.bytes += w * h * 4;
  }
}
