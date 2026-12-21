// games/apex/src/foliage/types.ts
//
// Shared runtime/offline contract for Neon foliage assets (version 1).
// World metres, Y up, linear RGB. No dependency on region.ts or ezforest.ts.

export const FOLIAGE_VERSION = 1 as const;

export type FoliageSpeciesKind = 'conifer' | 'deciduous';

export interface FoliageBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly sphere: readonly [number, number, number, number];
  readonly heightM: number;
  readonly crownRadiusM: number;
}

export interface FoliageMeshBufferRange {
  readonly byteOffset: number;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly triangleCount: number;
  /** Byte offsets relative to `byteOffset`. */
  readonly posOffset: number;
  readonly nrmOffset: number;
  readonly uvOffset: number;
  readonly aoOffset: number;
  readonly thickOffset: number;
  readonly pivotOffset: number;
  readonly windOffset: number;
  readonly idxOffset: number;
}

export interface FoliageLodManifest {
  readonly level: 0 | 1 | 2;
  readonly minDistanceM: number;
  readonly maxDistanceM: number;
  readonly bark: FoliageMeshBufferRange;
  readonly leaves: FoliageMeshBufferRange;
  readonly totalTriangles: number;
  readonly bounds: FoliageBounds;
}

export interface FoliageImpostorManifest {
  readonly level: 3;
  readonly minDistanceM: number;
  readonly frames: number;
  readonly atlasSize: number;
  readonly cellSize: number;
  readonly albedoFile: string;
  readonly normalFile: string;
  readonly radius: number;
  readonly centerY: number;
  readonly triangleCount: 2;
  readonly frameCoverages: readonly number[];
  readonly avgCoverage: number;
  readonly dilatedRgb: boolean;
}

export interface FoliageTextureSet {
  readonly albedo: string;
  readonly normal: string;
  readonly roughness: string;
  readonly thickness?: string;
  readonly width: number;
  readonly height: number;
  readonly alphaCutoff?: number;
}

export interface FoliageVariantManifest {
  readonly id: string;
  readonly species: FoliageSpeciesKind;
  readonly displayName: string;
  readonly seed: number;
  readonly isHero: boolean;
  readonly binaryFile: string;
  readonly totalBytes: number;
  readonly bounds: FoliageBounds;
  readonly lods: readonly [FoliageLodManifest, FoliageLodManifest, FoliageLodManifest];
  readonly impostor?: FoliageImpostorManifest;
  readonly textures: {
    readonly bark: FoliageTextureSet;
    readonly leaves: FoliageTextureSet;
  };
}

export interface FoliageMipCurvePoint {
  readonly level: number;
  readonly width: number;
  readonly height: number;
  readonly coverage: number;
  readonly alphaScale: number;
}

export interface FoliageSourceRightEntry {
  readonly asset: string;
  readonly origin: string;
  readonly license: string;
  readonly notes: string;
}

export interface FoliageManifest {
  readonly version: typeof FOLIAGE_VERSION;
  readonly units: 'meters';
  readonly upAxis: 'Y';
  readonly colorSpace: 'linear-srgb';
  readonly generatedAt: string;
  readonly sourceRights: readonly FoliageSourceRightEntry[];
  readonly mipCoverage: Record<string, readonly FoliageMipCurvePoint[]>;
  readonly variants: readonly FoliageVariantManifest[];
}

export interface FoliageWeatherState {
  /** 0 = dry sun, 1 = heavy rain. */
  readonly wetness: number;
  /** Wind strength 0..2 (default 0.35 calm, 0.95 gusty rain). */
  readonly windStrength: number;
  /** Direction TO the sun (world space, normalized). */
  readonly sunDirection: readonly [number, number, number];
  /** Linear sun radiance RGB. */
  readonly sunColor: readonly [number, number, number];
  /** Linear sky upper hemisphere radiance RGB. */
  readonly skyColor: readonly [number, number, number];
  /** Linear ground bounce radiance RGB. */
  readonly groundColor: readonly [number, number, number];
  /** Fog/mist linear tint RGB and density. */
  readonly fogColor?: readonly [number, number, number];
  readonly fogDensity?: number;
}
