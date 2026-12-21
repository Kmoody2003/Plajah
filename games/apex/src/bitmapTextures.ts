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

type Load = THREE.TextureLoader['load'];
const decoded = new Map<string, Promise<ImageBitmap>>();
let installed = false;
const stats = { bitmaps: 0, fallbacks: 0, shared: 0 };

export function bitmapTextureStats(): typeof stats & { installed: boolean } { return { ...stats, installed }; }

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
    let job = decoded.get(full);
    if (job) stats.shared++;
    else {
      job = fetch(full, { credentials, headers: this.requestHeader as HeadersInit })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status} for ${full}`); return r.blob(); })
        // colour conversion as an <img> gets it; alpha kept straight so cut-out foliage keeps its RGB under transparent texels
        .then((blob) => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' }));
      decoded.set(full, job);
      // a decoded bitmap is held only while loads are in flight: the GPU copy is what lives on
      job.then(() => setTimeout(() => decoded.delete(full), 0), () => decoded.delete(full));
    }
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
