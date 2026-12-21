// playkit/world/strata/atlasTextureAdapter.ts
//
// Three.js WebGPU/TSL + WebGL2 DataTexture adapter for `VirtualAtlasRuntime`.
// Kept separate from `playkit/world/strata/index.ts` so pure-TS workers never pull in Three.js.
//
// Portable encoding:
//   - Physical atlas texture: `RGBA8` (`LinearFilter`, `ClampToEdgeWrapping`, no mips).
//   - Page-table texture: `RGBA8` (`NearestFilter`, `ClampToEdgeWrapping`, no mips) with
//     `R = slotX`, `G = slotY`, `B = mipLevel`, `A = residentFlag ? 255 : 0` (supports up to
//     256x256 physical slots without requiring integer-texture sampler extensions on WebGL2/WebGPU).

import * as THREE from 'three';
import { clamp, floor, fract, min, texture, vec2, float } from 'three/tsl';
import {
  VirtualAtlasRuntime,
  type AtlasFetchFn,
  type AtlasUploadTarget,
  type TiledAtlasManifest,
} from './atlasPageCache';

export interface VirtualAtlasGpuOptions {
  /** Use `THREE.SRGBColorSpace` for albedo atlases; leave default `NoColorSpace` for linear/data maps. */
  readonly colorSpace?: THREE.ColorSpace;
}

/**
 * Wraps `VirtualAtlasRuntime` with live Three.js `DataTexture`s for both the physical
 * tile cache and the page-table indirection grid, plus a TSL lookup helper for WebGPU/WebGL2.
 */
export class VirtualAtlasGpuAdapter {
  readonly runtime: VirtualAtlasRuntime;
  readonly atlasTex: THREE.DataTexture;
  readonly pageTableTex: THREE.DataTexture;
  readonly atlasData: Uint8Array;
  readonly pageTableData: Uint8Array;
  private pageTableDirty = true;

  constructor(
    manifest: TiledAtlasManifest,
    fallbackRgba: Uint8Array,
    opts: VirtualAtlasGpuOptions = {},
  ) {
    if (manifest.slotsPerAxis > 256) {
      throw new RangeError(`slotsPerAxis ${manifest.slotsPerAxis} exceeds portable RGBA8 page-table limit (256)`);
    }
    const padded = manifest.tilePx + manifest.borderPx * 2;
    const atlasPx = manifest.slotsPerAxis * padded;
    this.atlasData = new Uint8Array(atlasPx * atlasPx * 4);
    this.pageTableData = new Uint8Array(manifest.virtualTilesX * manifest.virtualTilesY * 4);

    this.atlasTex = new THREE.DataTexture(this.atlasData, atlasPx, atlasPx, THREE.RGBAFormat);
    this.atlasTex.generateMipmaps = false;
    this.atlasTex.minFilter = THREE.LinearFilter;
    this.atlasTex.magFilter = THREE.LinearFilter;
    this.atlasTex.wrapS = THREE.ClampToEdgeWrapping;
    this.atlasTex.wrapT = THREE.ClampToEdgeWrapping;
    this.atlasTex.colorSpace = opts.colorSpace ?? THREE.NoColorSpace;
    this.atlasTex.flipY = false;

    this.pageTableTex = new THREE.DataTexture(
      this.pageTableData,
      manifest.virtualTilesX,
      manifest.virtualTilesY,
      THREE.RGBAFormat,
    );
    this.pageTableTex.generateMipmaps = false;
    this.pageTableTex.minFilter = THREE.NearestFilter;
    this.pageTableTex.magFilter = THREE.NearestFilter;
    this.pageTableTex.wrapS = THREE.ClampToEdgeWrapping;
    this.pageTableTex.wrapT = THREE.ClampToEdgeWrapping;
    this.pageTableTex.colorSpace = THREE.NoColorSpace;
    this.pageTableTex.flipY = false;

    const target: AtlasUploadTarget = {
      uploadSubRect: (slotX, slotY, width, height, rgba) => {
        const dstX0 = slotX * padded;
        const dstY0 = slotY * padded;
        const rowBytes = width * 4;
        for (let row = 0; row < height; row++) {
          const srcOff = row * rowBytes;
          const dstOff = ((dstY0 + row) * atlasPx + dstX0) * 4;
          this.atlasData.set(rgba.subarray(srcOff, srcOff + rowBytes), dstOff);
        }
        this.atlasTex.needsUpdate = true;
        this.pageTableDirty = true;
      },
    };

    this.runtime = new VirtualAtlasRuntime(manifest, target, fallbackRgba);
    this.syncPageTable();
  }

  /** Request a virtual tile and flush any updated page-table entries immediately. */
  async requestPage(
    key: string,
    visible: ReadonlySet<string>,
    fetcher: AtlasFetchFn,
  ): Promise<'uploaded' | 'already-resident' | 'deferred-fence' | 'rejected' | 'unknown'> {
    const res = await this.runtime.requestPage(key, visible, fetcher);
    if (res === 'uploaded') {
      this.pageTableDirty = true;
      this.syncPageTable();
    }
    return res;
  }

  /** Synchronize `runtime.pageTable` (`Uint16Array`) into the portable RGBA8 `pageTableTex`. */
  syncPageTable(): boolean {
    if (!this.pageTableDirty) return false;
    const src = this.runtime.pageTable;
    const dst = this.pageTableData;
    for (let i = 0; i < src.length; i += 4) {
      dst[i] = Math.min(255, src[i]);
      dst[i + 1] = Math.min(255, src[i + 1]);
      dst[i + 2] = Math.min(255, src[i + 2]);
      dst[i + 3] = src[i + 3] !== 0 ? 255 : 0;
    }
    this.pageTableTex.needsUpdate = true;
    this.pageTableDirty = false;
    return true;
  }

  /** Advance frame counter, retiring GPU slot fences up to `completedFence`. */
  advanceFrame(completedFence: number): void {
    this.runtime.advanceFrame(completedFence);
  }

  /** Build a `three/tsl` sampling node mapping virtual UV `[0..1]^2` through the page table with gutter clamp. */
  sampleNode(virtualUv: any) {
    const m = this.runtime.manifest;
    const vUv = clamp(virtualUv, vec2(float(0)), vec2(float(1)));
    const grid = vec2(float(m.virtualTilesX), float(m.virtualTilesY));
    const scaled = vUv.mul(grid);
    const tileIdx = min(floor(scaled), grid.sub(float(1)));
    const ptUv = tileIdx.add(float(0.5)).div(grid);
    const entry = texture(this.pageTableTex, ptUv);
    const isResident = entry.a.greaterThan(float(0.5));
    const slotX = isResident.select(floor(entry.r.mul(float(255)).add(float(0.5))), float(0));
    const slotY = isResident.select(floor(entry.g.mul(float(255)).add(float(0.5))), float(0));
    // When falling back to slot 0 (coarse full-coverage tile), map the whole virtual UV across slot 0.
    const rawLocal = fract(scaled);
    const atMaxEdge = vec2(
      vUv.x.greaterThanEqual(float(1)).select(float(1), float(0)),
      vUv.y.greaterThanEqual(float(1)).select(float(1), float(0)),
    );
    const tileUv = isResident.select(clamp(rawLocal.add(atMaxEdge), vec2(float(0)), vec2(float(1))), vUv);
    const padded = float(this.runtime.paddedTilePx);
    const atlasPx = float(this.runtime.atlasPx);
    const physUv = vec2(slotX, slotY)
      .mul(padded)
      .add(float(m.borderPx))
      .add(tileUv.mul(float(m.tilePx)))
      .div(atlasPx);
    return texture(this.atlasTex, physUv);
  }

  dispose(): void {
    this.atlasTex.dispose();
    this.pageTableTex.dispose();
  }
}
