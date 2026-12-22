/**
 * WebGPU texture loads as ImageBitmaps.
 *
 * Measured in Chrome on WebGPU (December 21): copyExternalImageToTexture from an <img> costs ~14 ms per megapixel on the main thread even when the
 * image was decoded ahead (img.decode()), while an ImageBitmap uploads at ~1.7 ms per megapixel. Apex's 2048² material sets and 4k terrain/sky
 * maps cost 1.5–2.5 s of uploads inside the countdown's first frames. fetch → createImageBitmap(blob) also decodes off the main thread.
 *
 * Installed only on the WebGPU backend: three's WebGPU path flips through copyExternalImageToTexture's flipY for any source, while WebGL ignores
 * flipY for ImageBitmaps. Textures keep their usual shape: same Texture object returned synchronously, image set on load, needsUpdate raised.
 * Game code that reads texture.image only uses width/height and drawImage, which ImageBitmap supports.
 */
import * as THREE from 'three';
import { bootPreviews } from '../../../playkit/stream/bootPreviews';
import type { FrameUploads } from '../../../playkit/stream/frameUploads';

type Load = THREE.TextureLoader['load'];
const decoded = new Map<string, Promise<ImageBitmap>>();
let installed = false;
const stats = { bitmaps: 0, fallbacks: 0, shared: 0 };

export function bitmapTextureStats(): typeof stats & { installed: boolean } { return { ...stats, installed }; }

let uploadQueue: FrameUploads | null = null;
let initTexture: ((t: THREE.Texture) => void) | null = null;
/** Originals replacing previews go to the GPU through this queue, one a frame. */
export function setPreviewUploads(queue: FrameUploads, init: (t: THREE.Texture) => void): void { uploadQueue = queue; initTexture = init; }

/** Copies of a texture share its picture but are flagged and freed on their own, so the swap below has to reach each one. */
function trackClones(texture: THREE.Texture, family: Set<THREE.Texture>): void {
  family.add(texture);
  texture.clone = function (this: THREE.Texture) {
    const copy = THREE.Texture.prototype.clone.call(this) as THREE.Texture;
    trackClones(copy, family);
    return copy;
  } as typeof texture.clone;
}

/** originals already decoded for another texture of the same file */
const originals = new WeakMap<Blob, Promise<ImageBitmap>>();
const blobOf = (full: string, credentials: RequestCredentials, headers: HeadersInit): Promise<Blob> => fetch(full, { credentials, headers })
  .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status} for ${full}`); return r.blob(); });
const bitmapOf = (full: string, credentials: RequestCredentials, headers: HeadersInit): Promise<ImageBitmap> => {
  let job = decoded.get(full);
  if (job) { stats.shared++; return job; }
  job = blobOf(full, credentials, headers).then(toBitmap);
  decoded.set(full, job);
  // a decoded bitmap is held only while loads are in flight: the GPU copy is what lives on
  job.then(() => setTimeout(() => decoded.delete(full), 0), () => decoded.delete(full));
  return job;
};
// colour conversion as an <img> gets it; alpha kept straight so cut-out foliage keeps its RGB under transparent texels
const toBitmap = (blob: Blob): Promise<ImageBitmap> => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' });

// A caller with an onLoad may read the pixels, so it gets the original, except the city and library sets, whose onLoad only shares the texture.
const SHARES_ONLY = /\/ironport\/textures-v[34]\//;

/** Returns false (and changes nothing) where createImageBitmap or fetch is missing. */
export function installBitmapTextures(): boolean {
  if (installed) return true;
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') return false;
  const original = THREE.TextureLoader.prototype.load as Load;
  THREE.TextureLoader.prototype.load = function (this: THREE.TextureLoader, url, onLoad, onProgress, onError) {
    const full = this.manager.resolveURL((this.path ?? '') + url);
    if (/^blob:/.test(full)) return original.call(this, url, onLoad, onProgress, onError);   // object URLs may be revoked before a refetch
    const texture = new THREE.Texture() as THREE.Texture<HTMLImageElement>;   // typed as three types it; holds an ImageBitmap once loaded
    const manager = this.manager;
    const credentials: RequestCredentials = this.crossOrigin === 'use-credentials' ? 'include' : 'same-origin';
    const headers = this.requestHeader as HeadersInit;
    const original_ = (): Promise<ImageBitmap> => bitmapOf(full, credentials, headers);
    const previews = !onLoad || SHARES_ONLY.test(full) ? bootPreviews() : null;
    const family = new Set<THREE.Texture>();
    if (previews) trackClones(texture, family);
    const job = previews
      ? previews.preview(full).then((small) => small ? toBitmap(small).then((bitmap) => {
        void previews.upgrade(full, () => blobOf(full, credentials, headers), async (blob) => {
          let shared = originals.get(blob);
          if (!shared) { shared = toBitmap(blob); originals.set(blob, shared); }
          const big = await shared;
          for (const t of [...family]) {
            const swap = (): void => {
              // a new size needs a new GPU texture; the same Texture object keeps its materials, wrap, repeat and colour space
              t.dispose();
              t.source = texture.source;
              t.image = big as unknown as HTMLImageElement;
              t.needsUpdate = true;
              initTexture?.(t);
            };
            if (uploadQueue) await uploadQueue.enqueue(swap); else swap();
          }
          family.clear();
        });
        return bitmap;
      }, original_) : original_())
      : original_();
    manager.itemStart(full);
    job.then((bitmap) => {
      stats.bitmaps++;
      texture.image = bitmap as unknown as HTMLImageElement;
      texture.needsUpdate = true;
      onLoad?.(texture);
      manager.itemEnd(full);
    }, () => {
      // anything createImageBitmap can't take (an odd format, a CORS refusal) goes the ordinary <img> way
      stats.fallbacks++;
      manager.itemEnd(full);
      const plain = original.call(this, url, (t) => { texture.image = t.image; texture.needsUpdate = true; onLoad?.(texture); }, onProgress, onError);
      void plain;
    });
    return texture;
  } as Load;
  installed = true;
  return true;
}
