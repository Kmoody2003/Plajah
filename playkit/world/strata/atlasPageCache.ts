// playkit/world/strata/atlasPageCache.ts
//
// Tiled virtual texture atlas manifest, fenced slot uploader, and shader page-table
// lookup built directly on top of `TexturePages` (playkit/world/renderBudget.ts).
//
// Guarantees:
//   - Physical slot 0 is permanently pinned as the resident coarse fallback mip.
//   - Evicted physical slots cannot be reused until the GPU completion fence for the
//     frame that last read them has retired (prevents mid-frame torn texels).
//   - Stale async completions or byte-truncated payloads roll back cleanly without
//     overwriting resident tiles or slot 0.
//   - O(1) page-table indirection buffer (`Uint16Array`, 4 channels per virtual page:
//     [slotX, slotY, mipLevel, residentFlag]) ready for WebGL2 DataTexture or WebGPU WGSL.

import { TexturePages } from '../renderBudget';

export const VIRTUAL_ATLAS_VERSION = 1 as const;

export interface AtlasPageRecord {
  readonly key: string;
  readonly level: number;
  readonly tx: number;
  readonly ty: number;
  readonly byteOffset: number;
  readonly byteLength: number;
}

export interface TiledAtlasManifest {
  readonly version: typeof VIRTUAL_ATLAS_VERSION;
  readonly tilePx: number;
  readonly borderPx: number;
  readonly slotsPerAxis: number;
  readonly virtualTilesX: number;
  readonly virtualTilesY: number;
  readonly channels: 4;
  readonly fallbackKey: string;
  readonly totalBytes: number;
  readonly pages: readonly AtlasPageRecord[];
}

export interface AtlasUploadTarget {
  /** Upload one raw RGBA tile of `(tilePx + 2*borderPx)^2 * 4` bytes into physical `(slotX, slotY)`. */
  uploadSubRect(slotX: number, slotY: number, width: number, height: number, rgba: Uint8Array): void;
}

export interface AtlasLookupResult {
  readonly slot: number;
  readonly slotX: number;
  readonly slotY: number;
  readonly isFallback: boolean;
  /** Physical atlas UV bounds `[uMin, vMin, uMax, vMax]` trimmed inside gutters. */
  readonly uvRect: readonly [number, number, number, number];
}

export interface AtlasFetchFn {
  (offset: number, length: number, page: AtlasPageRecord): Promise<Uint8Array>;
}

export class VirtualAtlasRuntime {
  readonly manifest: TiledAtlasManifest;
  readonly pages: TexturePages;
  readonly slotCount: number;
  readonly paddedTilePx: number;
  readonly atlasPx: number;
  /** Packed RGBA16U-style page table: 4 uint16 values per virtual tile `(tx, ty)`. */
  readonly pageTable: Uint16Array;

  private readonly byKey = new Map<string, AtlasPageRecord>();
  private readonly slotLastFrame: Float64Array;
  private readonly keyToSlot = new Map<string, number>();
  private readonly slotToKey = new Map<number, string>();
  private readonly pendingEvictFence = new Map<number, number>();
  private readonly inFlight = new Set<string>();
  private currentFrame = 0;
  private completedGpuFence = 0;
  private uploadCount = 0;
  private rejectedCount = 0;
  private fenceBlockedCount = 0;

  constructor(
    manifest: TiledAtlasManifest,
    private readonly target: AtlasUploadTarget,
    fallbackRgba: Uint8Array,
  ) {
    if (manifest.version !== VIRTUAL_ATLAS_VERSION) {
      throw new Error(`Unsupported virtual atlas version: ${String((manifest as { version?: unknown }).version)}`);
    }
    this.manifest = manifest;
    this.slotCount = manifest.slotsPerAxis * manifest.slotsPerAxis;
    this.paddedTilePx = manifest.tilePx + manifest.borderPx * 2;
    this.atlasPx = manifest.slotsPerAxis * this.paddedTilePx;
    const expectedTileBytes = this.paddedTilePx * this.paddedTilePx * manifest.channels;
    if (fallbackRgba.byteLength !== expectedTileBytes) {
      throw new RangeError(`Fallback tile byteLength ${fallbackRgba.byteLength} != expected ${expectedTileBytes}`);
    }

    this.pages = new TexturePages(this.slotCount);
    this.slotLastFrame = new Float64Array(this.slotCount);
    this.pageTable = new Uint16Array(manifest.virtualTilesX * manifest.virtualTilesY * 4);
    for (const p of manifest.pages) this.byKey.set(p.key, p);

    // Pin slot 0 permanently with the coarse fallback tile.
    this.target.uploadSubRect(0, 0, this.paddedTilePx, this.paddedTilePx, fallbackRgba);
    this.keyToSlot.set(manifest.fallbackKey, 0);
    this.slotToKey.set(0, manifest.fallbackKey);
    this.uploadCount = 1;
  }

  get stats() {
    return {
      slots: this.slotCount,
      residentPages: this.keyToSlot.size,
      uploadCount: this.uploadCount,
      rejectedCount: this.rejectedCount,
      fenceBlockedCount: this.fenceBlockedCount,
      currentFrame: this.currentFrame,
      completedGpuFence: this.completedGpuFence,
    };
  }

  /** Advance frame counter and mark GPU fence completed up to `completedFence`. */
  advanceFrame(completedFence: number): void {
    this.currentFrame++;
    if (completedFence > this.completedGpuFence) {
      this.completedGpuFence = completedFence;
      for (const [slot, reqFence] of this.pendingEvictFence) {
        if (this.completedGpuFence >= reqFence) this.pendingEvictFence.delete(slot);
      }
    }
  }

  /** Return `(slotX, slotY)` coordinates inside the physical atlas grid. */
  slotCoords(slot: number): [number, number] {
    return [slot % this.manifest.slotsPerAxis, Math.floor(slot / this.manifest.slotsPerAxis)];
  }

  /** Compute usable inner UV rectangle `[uMin, vMin, uMax, vMax]` excluding gutter border texels. */
  uvRectForSlot(slot: number): readonly [number, number, number, number] {
    const [sx, sy] = this.slotCoords(slot);
    const b = this.manifest.borderPx;
    const t = this.manifest.tilePx;
    const p = this.paddedTilePx;
    const inv = 1 / this.atlasPx;
    return [
      (sx * p + b) * inv,
      (sy * p + b) * inv,
      (sx * p + b + t) * inv,
      (sy * p + b + t) * inv,
    ];
  }

  /**
   * Request a page upload into a physical atlas slot.
   * Respects GPU slot fences: if the evicted slot was read on a frame newer than
   * `completedGpuFence`, defers reuse without corrupting live GPU reads.
   */
  async requestPage(
    key: string,
    visible: ReadonlySet<string>,
    fetcher: AtlasFetchFn,
  ): Promise<'uploaded' | 'already-resident' | 'deferred-fence' | 'rejected' | 'unknown'> {
    if (key === this.manifest.fallbackKey) return 'already-resident';
    const rec = this.byKey.get(key);
    if (!rec) return 'unknown';
    if (this.pages.lookup(key) !== 0) return 'already-resident';

    if (this.inFlight.has(key)) return 'deferred-fence';
    const expectedBytes = this.paddedTilePx * this.paddedTilePx * this.manifest.channels;
    this.inFlight.add(key);
    let data: Uint8Array;
    try {
      // Fetch & validate bytes BEFORE reserving/evicting any physical slot so a failed
      // or truncated download NEVER drops a valid resident tile!
      data = await fetcher(rec.byteOffset, rec.byteLength, rec);
      if (data.byteLength !== expectedBytes || rec.byteLength !== expectedBytes) {
        this.rejectedCount++;
        return 'rejected';
      }
    } catch {
      this.rejectedCount++;
      return 'rejected';
    } finally {
      this.inFlight.delete(key);
    }

    // Re-check post-await: if already resident or no free/fence-retired slot exists, keep existing tiles intact.
    if (this.pages.lookup(key) !== 0) return 'already-resident';
    let hasFreeOrRetiredSlot = this.keyToSlot.size < this.slotCount;
    if (!hasFreeOrRetiredSlot) {
      for (const [k, s] of this.keyToSlot) {
        if (s === 0 || visible.has(k)) continue;
        if (this.slotLastFrame[s] <= this.completedGpuFence) {
          hasFreeOrRetiredSlot = true;
          break;
        }
      }
    }
    if (!hasFreeOrRetiredSlot) {
      this.fenceBlockedCount++;
      return 'deferred-fence';
    }

    const reserved = this.pages.reserve(key, visible);
    if (!reserved) return 'deferred-fence';

    const lastUsed = this.slotLastFrame[reserved.slot];
    if (lastUsed > this.completedGpuFence) {
      this.pendingEvictFence.set(reserved.slot, lastUsed);
      this.pages.finish(key, reserved.epoch, false);
      this.fenceBlockedCount++;
      return 'deferred-fence';
    }

    const prevOwner = this.slotToKey.get(reserved.slot);
    if (prevOwner && prevOwner !== key) {
      this.keyToSlot.delete(prevOwner);
      const prevRec = this.byKey.get(prevOwner);
      if (prevRec) this.writePageTable(prevRec.tx, prevRec.ty, 0, 0, 0, 0);
    }

    const [sx, sy] = this.slotCoords(reserved.slot);
    this.target.uploadSubRect(sx, sy, this.paddedTilePx, this.paddedTilePx, data);
    this.pages.finish(key, reserved.epoch, true);
    if (this.pages.lookup(key) !== reserved.slot) {
      return 'rejected';
    }
    this.keyToSlot.set(key, reserved.slot);
    this.slotToKey.set(reserved.slot, key);
    this.slotLastFrame[reserved.slot] = this.currentFrame;
    this.writePageTable(rec.tx, rec.ty, sx, sy, rec.level, 1);
    this.uploadCount++;
    return 'uploaded';
  }

  /** Lookup a virtual page for shader rendering, recording GPU read frame fence. */
  lookup(key: string): AtlasLookupResult {
    const slot = this.pages.lookup(key);
    this.slotLastFrame[slot] = this.currentFrame;
    const [slotX, slotY] = this.slotCoords(slot);
    return {
      slot,
      slotX,
      slotY,
      isFallback: slot === 0,
      uvRect: this.uvRectForSlot(slot),
    };
  }

  private writePageTable(tx: number, ty: number, slotX: number, slotY: number, level: number, resident: number): void {
    if (tx < 0 || tx >= this.manifest.virtualTilesX || ty < 0 || ty >= this.manifest.virtualTilesY) return;
    const o = (ty * this.manifest.virtualTilesX + tx) * 4;
    this.pageTable[o] = slotX;
    this.pageTable[o + 1] = slotY;
    this.pageTable[o + 2] = level;
    this.pageTable[o + 3] = resident;
  }
}

/** WGSL snippet for O(1) virtual-to-physical atlas lookup with border gutter clamping. */
export const VIRTUAL_ATLAS_LOOKUP_WGSL = /* wgsl */ `
fn sampleVirtualAtlasUv(
  pageTable: vec4<u32>, // x = slotX, y = slotY, z = level, w = residentFlag (0 => slot 0 fallback)
  tileUv: vec2<f32>,    // [0..1] inside logical tile
  tilePx: f32,
  borderPx: f32,
  slotsPerAxis: f32,
) -> vec2<f32> {
  let padded = tilePx + borderPx * 2.0;
  let atlasPx = padded * slotsPerAxis;
  let slotCoord = select(vec2<f32>(0.0, 0.0), vec2<f32>(f32(pageTable.x), f32(pageTable.y)), pageTable.w != 0u);
  let clamped = clamp(tileUv, vec2<f32>(0.0), vec2<f32>(1.0));
  return (slotCoord * padded + borderPx + clamped * tilePx) / atlasPx;
}
`;

/** Build a deterministic test manifest for a `virtualX × virtualY` grid of RGBA pages. */
export function buildSyntheticAtlasManifest(
  virtualTilesX: number,
  virtualTilesY: number,
  slotsPerAxis: number,
  tilePx = 8,
  borderPx = 1,
): TiledAtlasManifest {
  const padded = tilePx + borderPx * 2;
  const pageBytes = padded * padded * 4;
  const pages: AtlasPageRecord[] = [];
  let offset = 0;
  for (let ty = 0; ty < virtualTilesY; ty++) {
    for (let tx = 0; tx < virtualTilesX; tx++) {
      pages.push({ key: `0:${tx}:${ty}`, level: 0, tx, ty, byteOffset: offset, byteLength: pageBytes });
      offset += pageBytes;
    }
  }
  return {
    version: VIRTUAL_ATLAS_VERSION,
    tilePx,
    borderPx,
    slotsPerAxis,
    virtualTilesX,
    virtualTilesY,
    channels: 4,
    fallbackKey: '__fallback__',
    totalBytes: offset,
    pages,
  };
}
