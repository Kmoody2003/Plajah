/**
 * One copy of each picture on the graphics chip, at a size the device can afford.
 *
 * Every module of a big game loads its own steel, concrete and asphalt. The browser caches the FILE, but three.js uploads the
 * picture once per Texture: on a Quest 3S, Apex's menu held one steel panel set four times over (268 MB) and 580 MB of
 * uncompressed 2048 px pictures in all, on a chip that shares its memory with the page (measured 2026-12-27).
 *
 * `installLeanTextures` wraps TextureLoader for phones and headsets on WebGL2:
 *  - textures from the same address share one `Source`, which three.js uploads once per sampler setup;
 *  - pictures larger than `maxDim` are drawn down first, and the large original is let go.
 *
 * Only addresses that `applies` says yes to are touched. Data pictures (masks, height, land class, flow) must stay out of
 * it: code reads their pixels, and their size means something.
 */
import * as THREE from 'three';

export interface LeanTextureOptions {
  /** Longest side for ordinary surface pictures. */
  maxDim: number;
  /** Which addresses are ordinary surface pictures. */
  applies: (url: string) => boolean;
  /** Longest side for one address, when it deserves more or less than `maxDim` (the road under the camera). */
  dimFor?: (url: string) => number | undefined;
}

export interface LeanTextureStats { shared: number; reduced: number; savedMB: number }

type Img = { width: number; height: number };
type Shrink = (image: Img, w: number, h: number) => unknown;

const canvasShrink: Shrink = (image, w, h) => {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d');
  if (!cx) return image;
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(image as unknown as CanvasImageSource, 0, 0, w, h);
  return cv;
};

/** Size after the cap, with the shape kept. */
export function leanSize(w: number, h: number, maxDim: number): [number, number] {
  const k = Math.min(1, maxDim / Math.max(1, w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

const uploadMB = (i: Img): number => i.width * i.height * 4 * 1.33 / 1e6;

/** Wraps `TextureLoader.load`. Returns live counts and `remove` (tests). */
export function installLeanTextures(options: LeanTextureOptions, shrink: Shrink = canvasShrink): { stats: LeanTextureStats; remove(): void } {
  const proto = THREE.TextureLoader.prototype as unknown as { load: (this: THREE.TextureLoader, url: string, onLoad?: (t: THREE.Texture) => void, onProgress?: unknown, onError?: unknown) => THREE.Texture };
  const original = proto.load;
  const sources = new Map<string, { source: THREE.Texture['source']; mb: number }>();
  const stats: LeanTextureStats = { shared: 0, reduced: 0, savedMB: 0 };
  proto.load = function (url, onLoad, onProgress, onError) {
    const address = (this.path ?? '') + url;
    if (!options.applies(address)) return original.call(this, url, onLoad, onProgress, onError);
    return original.call(this, url, (t) => {
      try {
        const have = sources.get(address);
        const image = t.image as Img | undefined;
        if (have) {
          t.image = have.source.data as never;                     // clones made before the picture came in hold the old source: they get the small one too
          t.source = have.source; t.needsUpdate = true;
          stats.shared++; stats.savedMB += have.mb;
        } else if (image?.width) {
          const [w, h] = leanSize(image.width, image.height, options.dimFor?.(address) ?? options.maxDim);
          if (w < image.width || h < image.height) {
            const small = shrink(image, w, h);
            if (small !== image) { stats.reduced++; stats.savedMB += uploadMB(image) - uploadMB({ width: w, height: h }); t.image = small as never; t.needsUpdate = true; }
          }
          sources.set(address, { source: t.source, mb: uploadMB(image) });
        }
      } catch (e) { console.warn('[lean textures]', address, e); }
      onLoad?.(t);
    }, onProgress, onError);
  };
  return { stats, remove: () => { proto.load = original; sources.clear(); } };
}
