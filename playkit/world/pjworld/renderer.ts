// playkit/world/pjworld/renderer.ts
//
// The Plajah world renderer (stage 2 of docs/PLAJAH_RENDERER.md): draws PJWorld geometry into any open WebGPU render pass. No three.js here;
// threeHost.ts connects it to a three.js scene, and a native host can do the same.
//
// Geometry sits in arenas: fixed-size GPU buffers that each hold one surface class. A world is added as a page (addPage) and can be taken out
// again (removePage), so a streamed world (a city built around the player) and a fixed one (a district loaded whole) are drawn the same way.
// CPU work per view is constant whatever the arenas hold: one small buffer write, three compute dispatches and one indirect draw per arena.
import { NIGHT_BUFFER_FLOATS } from '../radiance/nightField';
import { texturePacker, PACKS_TO } from '../../render/gpuTexCompress';
import { CLUSTER_BYTES, CLUSTER_STRATA, NO_GROUP, MAX_CLUSTER_TRIANGLES, OBJECT_BYTES, SURFACE_CLASSES, VERTEX_BYTES, classSpan, packObjects, type PJMaterial, type PJWorld } from './format';
import { frustumPlanesInto, type PJView } from './cull';
import { Ranges } from './ranges';
import { CULL_WGSL, NO_AIR, SHADOW_WGSL, surfaceWgsl, type PJLayer } from './shaders';
export type { PJLayer } from './shaders';

export interface PJTextureSet { base: ImageBitmap; normal: ImageBitmap; rough: ImageBitmap }

/** the picture arrays a surface can read: the first three for every class, the rest for the mesh classes */
export type PJTexKind = 'base' | 'normal' | 'rough' | 'height' | 'wallA' | 'wallN' | 'ground' | 'groundN' | 'small' | 'smallN';
const TEX_KINDS: readonly PJTexKind[] = ['base', 'normal', 'rough', 'height', 'wallA', 'wallN', 'ground', 'groundN', 'small', 'smallN'];
const SRGB_KINDS: ReadonlySet<PJTexKind> = new Set(['base', 'wallA', 'ground', 'small']);

/** a picture for one layer: a decoded image (its mips are made here); ready-made levels in a GPU format (block-compressed or rgba8), every level
 *  supplied; or a square 2D texture already on this device, copied with all its levels */
export type PJPicture =
  | { image: ImageBitmap | HTMLImageElement; flipY?: boolean }
  | { format: GPUTextureFormat; mips: { data: ArrayBufferView; width: number; height: number }[] }
  | { texture: GPUTexture };

export interface PJScene {
  /** unit vector towards the sun */
  sunDirection: [number, number, number];
  /** linear colour times intensity, as are the hemisphere colours */
  sunColor: [number, number, number];
  /** the sun's colour without its strength: tints the light the street throws back at walls (left out: warm white) */
  sunTint?: [number, number, number];
  sky: [number, number, number];
  ground: [number, number, number];
  night: number; wet: number; overcast: number;
  shadow?: { map: GPUTexture; matrix: ArrayLike<number>; bias: number; normalBias: number; radius: number; intensity: number; /** the sun's width in radians, for shadows that soften with distance (render/softSun.ts), below 0 with reversed depth; two cascades only. Left out: one softness */ sunWidth?: number; /** three's PCFSoftShadowMap filter in place of PCFShadowMap's */ soft?: boolean;
    /** the sun's shadow as two cascades: the fields above are the near one, this is the far one. breaks = near from, to, far from, to, as fractions of `depth` metres */
    far?: { map: GPUTexture; matrix: ArrayLike<number>; bias: number; normalBias: number; radius: number; cameraNear: number; depth: number; breaks: [number, number, number, number] } };
  /** three's prefiltered environment map (PMREM in the packed CubeUV layout, a filterable float format) and its intensity */
  environment?: { map: GPUTexture; intensity: number; /** column-major 3x3 that turns a direction into the map's frame (left out: not turned) */ turn?: ArrayLike<number> };
  /** point lights as three has them: colour times intensity, cutoff distance (0 = none), decay. The first MAX_POINTS are used. */
  points?: { position: ArrayLike<number>; color: ArrayLike<number>; distance: number; decay: number }[];
  /** up to 64 numbers for the game's own haze (PJRendererOptions.air) */
  air?: ArrayLike<number>;
  /** clouds that shade the land: the eight numbers of render/cloudShade.ts packCloudShade */
  clouds?: ArrayLike<number>;
  /** bounce light for the mesh classes (playkit/render/liveLighting.ts): from above, from below, and optionally from the horizon */
  gi?: { upper: ArrayLike<number>; lower: ArrayLike<number>; interiorMix: number; horizon?: { color: ArrayLike<number>; direction: ArrayLike<number>; weight: number } };
  /** the player's headlights on the mesh classes */
  headlight?: { position: ArrayLike<number>; direction: ArrayLike<number>; power: number };
  /** street lamps, headlamps and their bounced light (radiance/nightField.ts packNight), in place of `headlight` */
  nightLight?: GPUBuffer;
  /** which of those lamps reach which part of the picture (lampLists.ts), for this view; left out: every pixel tries them all */
  lampLists?: GPUTexture;
  /** linear fog by view depth */
  fog?: { color: ArrayLike<number>; near: number; far: number };
}

/** a view of the world; axes = the camera's right, up and back in world space */
export interface PJRenderView extends PJView {
  axes: ArrayLike<number>;
  /** for the motion layer: world to clip without anti-aliasing jitter, this frame and the last (left out: no motion) */
  motion?: { now: ArrayLike<number>; prev: ArrayLike<number> };
}

export interface PJTarget {
  colorFormats: GPUTextureFormat[]; depthFormat: GPUTextureFormat; samples: number;
  /** what each colour target holds, in order (left out: the first is the colour, the rest are left alone) */
  layers?: readonly PJLayer[];
  /** the depth picture is already complete (drawDepth): only the surface in front is shaded, and depth is not written again */
  depthDone?: boolean;
  /** surfaceMemory.ts has drawn the `charted` surfaces it holds and set the stencil to 1 there: draw only what it left (the pass's stencil reference must be 1) */
  remembered?: boolean;
}

/** how much one arena holds. The defaults keep every buffer under WebGPU's guaranteed 128 MB per binding. */
export interface PJArenaSize { vertices: number; triangles: number; clusters: number }
export const DEFAULT_ARENA: PJArenaSize = { vertices: 3_000_000, triangles: 4_000_000, clusters: 48_000 };

export interface PJRendererOptions {
  /** side of the pictures made from images in the fixed-world constructor */
  textureSize: number;
  anisotropy: number;
  /** size of each arena made for pages (left out: DEFAULT_ARENA; a page larger than this gets an arena of its own size) */
  arena?: PJArenaSize;
  /** how many objects and materials all pages together may have */
  objects?: number;
  materials?: number;
  /** the depth buffer and the shadow maps run from 1 (near) to 0 (far) */
  reversedDepth?: boolean;
  /** bring every picture to this size (a power of two) on its way in, so pictures of any size and shape can share an array */
  fit?: number;
  /** the game's own haze: WGSL defining airColor() (shaders.ts NO_AIR), fed by PJScene.air */
  air?: string;
  /** initial layer count for 2D texture arrays (avoids 4->8->16->32->64 GPU copy reallocs when total sets are known) */
  initialLayers?: number;
}

/** a world that was added, and where it went */
export interface PJPage {
  name: string; triangles: number; clusters: number;
  /** data: the run's cluster records as they are on the GPU, kept so the run can be moved to another arena (compact) */
  runs: { arena: number; clusters: [number, number]; vertices: [number, number]; triangles: [number, number]; data: Uint8Array }[];
  objects: [number, number];
}

export const MAX_POINTS = 12;
const VIEW_BYTES = 400, MATERIAL_FLOATS = 44, SCENE_FLOATS = 284;
/** bytes per 4x4 block (or per pixel for rgba8) of the formats a ready-made picture may use */
const BLOCK: Record<string, [number, number]> = {
  'rgba8unorm': [1, 4], 'rgba8unorm-srgb': [1, 4],
  'bc1-rgba-unorm': [4, 8], 'bc1-rgba-unorm-srgb': [4, 8], 'bc3-rgba-unorm': [4, 16], 'bc3-rgba-unorm-srgb': [4, 16], 'bc4-r-unorm': [4, 8], 'bc5-rg-unorm': [4, 16],
  'bc7-rgba-unorm': [4, 16], 'bc7-rgba-unorm-srgb': [4, 16], 'etc2-rgb8unorm': [4, 8], 'etc2-rgb8unorm-srgb': [4, 8], 'etc2-rgba8unorm': [4, 16], 'etc2-rgba8unorm-srgb': [4, 16],
  'astc-4x4-unorm': [4, 16], 'astc-4x4-unorm-srgb': [4, 16],
};

interface ViewSlot { uniform: GPUBuffer; args: GPUBuffer; visible: GPUBuffer; masks: GPUBuffer; offsets: GPUBuffer; cull: GPUBindGroup; draw: GPUBindGroup }
interface Arena {
  cls: number; size: PJArenaSize; v: Ranges; t: Ranges; c: Ranges;
  vertices: GPUBuffer; triangles: GPUBuffer; clusters: GPUBuffer;
  /** cluster slots [0, high) may be in use */
  high: number; slots: Map<unknown, ViewSlot>;
}
interface TexArray { tex: GPUTexture; format: GPUTextureFormat; size: number; mips: number; names: string[] }

export class PJWorldRenderer {
  /** the fixed world this renderer was made for (empty for a streamed one) */
  world: PJWorld;
  private arenas: (Arena | null)[] = [];
  private pipelines = new Map<string, GPURenderPipeline>();
  private cullPipes: GPUComputePipeline[];
  private cullLayout: GPUBindGroupLayout;
  private viewLayout: GPUBindGroupLayout;
  private sceneLayout: GPUBindGroupLayout;
  private modules: { surface: Map<string, GPUShaderModule>; shadow: GPUShaderModule };
  private sceneBuffer: GPUBuffer;
  private objectBuffer: GPUBuffer;
  private objectRanges: Ranges;
  private materialBuffer: GPUBuffer;
  private materials: PJMaterial[] = [];
  private materialIndex = new Map<string, number>();
  private materialCap: number;
  private materialsDirty = false;
  private setLayers = new Map<string, [number, number, number]>();
  private arrays = new Map<PJTexKind, TexArray>();
  private texEpoch = 0;
  private noShadow: GPUTexture;
  private noEnv: GPUTexture;
  private noNight: GPUBuffer;
  private noArray: GPUTexture;
  private noLamps: GPUTexture;
  private sampler: GPUSampler;
  private compare: GPUSampler;
  private envSampler: GPUSampler;
  private sceneGroup: { map: GPUTexture; map2: GPUTexture; env: GPUTexture; night: GPUBuffer; lamps: GPUTexture; epoch: number; group: GPUBindGroup } | null = null;
  /** what each binding of the surface shader's scene group (@group(1)) holds since the last setScene, for passes that share its shader */
  sceneResources: GPUBindingResource[] = [];
  private viewData = new ArrayBuffer(VIEW_BYTES);
  private viewFloats = new Float32Array(this.viewData);
  private sceneData = new Float32Array(SCENE_FLOATS);
  private bundles = new Map<unknown, Map<string, { scene: GPUBindGroup | null; bundle: GPURenderBundle | null; count: number }>>();
  private arenaSize: PJArenaSize;
  private staticPage: PJPage | null = null;
  /** buffers and textures that were replaced or emptied: destroyed at the start of the next frame's culling, after the commands that used them were submitted */
  private dead: (GPUBuffer | GPUTexture)[] = [];
  private mipPipes = new Map<GPUTextureFormat, GPURenderPipeline>();
  /** pages now held, and how many were ever added and removed */
  readonly pages = { held: 0, added: 0, removed: 0, moved: 0, arenasFreed: 0 };
  private live = new Set<PJPage>();

  /**
   * `world` + `textures`: a fixed world, in arenas of exactly its size (the tower kit's classes, pictures from images).
   * `world` null: a streamed one; add pages, materials and pictures as they come.
   */
  constructor(private device: GPUDevice, world: PJWorld | null, textures: Map<string, PJTextureSet> | null, private opts: PJRendererOptions) {
    this.arenaSize = opts.arena ?? DEFAULT_ARENA;
    this.materialCap = opts.materials ?? Math.max(world?.materials.length ?? 0, world ? 1 : 256);
    const objects = opts.objects ?? Math.max(world?.objects.length ?? 0, world ? 1 : 8192);
    this.objectRanges = new Ranges(objects);
    const mk = (label: string, size: number, usage: number): GPUBuffer => device.createBuffer({ label: `pjworld-${label}`, size: Math.max(256, (size + 3) & ~3), usage: usage | GPUBufferUsage.COPY_DST });
    this.sceneBuffer = mk('scene', SCENE_FLOATS * 4, GPUBufferUsage.UNIFORM);
    this.objectBuffer = mk('objects', objects * OBJECT_BYTES, GPUBufferUsage.STORAGE);
    this.materialBuffer = mk('materials', this.materialCap * MATERIAL_FLOATS * 4, GPUBufferUsage.STORAGE);
    this.noShadow = device.createTexture({ label: 'pjworld-no-shadow', size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    this.noNight = device.createBuffer({ label: 'pjworld-no-night', size: NIGHT_BUFFER_FLOATS * 4, usage: GPUBufferUsage.STORAGE });
    this.noEnv = device.createTexture({ label: 'pjworld-no-env', size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.noArray = device.createTexture({ label: 'pjworld-no-pictures', size: [1, 1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.noArray }, new Uint8Array([128, 128, 255, 255]), {}, [1, 1, 1]);
    this.envSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: opts.anisotropy });
    this.noLamps = device.createTexture({ label: 'pjworld-no-lamps', size: [1, 1], format: 'r32uint', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.compare = device.createSampler({ compare: opts.reversedDepth ? 'greater-equal' : 'less-equal', magFilter: 'linear', minFilter: 'linear' });

    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, K = GPUShaderStage.COMPUTE;
    const b = (binding: number, visibility: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type } });
    this.cullLayout = device.createBindGroupLayout({ entries: [b(0, K, 'uniform'), b(1, K, 'read-only-storage'), b(2, K, 'read-only-storage'), b(3, K, 'storage'), b(4, K, 'storage'), b(5, K, 'storage'), b(6, K, 'storage')] });
    this.viewLayout = device.createBindGroupLayout({ entries: [b(0, V | F, 'uniform'), b(1, V, 'read-only-storage'), b(2, V, 'read-only-storage'), b(3, V, 'read-only-storage'), b(4, V, 'read-only-storage')] });
    const tex = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: F, texture: { viewDimension: '2d-array' } });
    this.sceneLayout = device.createBindGroupLayout({ entries: [b(0, F, 'uniform'), b(1, F, 'read-only-storage'), { binding: 2, visibility: F, sampler: {} }, tex(3), tex(4), tex(5), { binding: 6, visibility: F, sampler: { type: 'comparison' } }, { binding: 7, visibility: F, texture: { sampleType: 'depth' } }, { binding: 8, visibility: F, sampler: {} }, { binding: 9, visibility: F, texture: {} }, tex(10), tex(11), tex(12), { binding: 13, visibility: F, texture: { sampleType: 'depth' } }, tex(14), tex(15), tex(16), tex(17), b(18, F, 'read-only-storage'), { binding: 19, visibility: F, texture: { sampleType: 'uint' } }] });
    const cull = device.createShaderModule({ label: 'pjworld-cull', code: CULL_WGSL }), layout = device.createPipelineLayout({ bindGroupLayouts: [this.cullLayout] });
    this.cullPipes = ['mark', 'scan', 'scatter'].map((entryPoint) => device.createComputePipeline({ label: `pjworld-${entryPoint}`, layout, compute: { module: cull, entryPoint } }));
    this.modules = { surface: new Map(), shadow: device.createShaderModule({ label: 'pjworld-shadow', code: SHADOW_WGSL }) };

    this.world = world ?? { version: 0, name: 'streamed', materials: [], objects: [], classRanges: Object.fromEntries(SURFACE_CLASSES.map((c) => [c, [0, 0]])) as PJWorld['classRanges'], clusterCount: 0, vertexCount: 0, triangleCount: 0, vertices: new ArrayBuffer(0), triangles: new Uint32Array(0), clusters: new ArrayBuffer(0) };
    if (world) {
      const sets = [...new Set(world.materials.map((m) => m.textureSet))], names = new Map<ImageBitmap, string>();
      if (!opts.initialLayers && sets.length > 4) this.opts = { ...opts, initialLayers: sets.length };
      const layer = (kind: PJTexKind, image: ImageBitmap): number => {
        let n = names.get(image); if (!n) names.set(image, n = `#${names.size}`);
        if (this.layerOf(kind, n) < 0 && !this.setPicture(kind, n, { image })) throw new Error(`PJWorld: a ${kind} picture is ${image.width}x${image.height}, expected ${opts.textureSize}`);
        return this.layerOf(kind, n);
      };
      for (const s of sets) {
        const t = textures?.get(s); if (!t) throw new Error(`PJWorld: texture set ${s} was not loaded`);
        this.setLayers.set(s, [layer('base', t.base), layer('normal', t.normal), layer('rough', t.rough)]);
      }
      // one arena per class, exactly the world's size, in class order: an arena's slot numbers are then the world's cluster numbers less the class's first
      SURFACE_CLASSES.forEach((c, cls) => { const s = classSpan(world, c); if (s.clusters[1]) this.newArena(cls, { vertices: s.vertices[1], triangles: s.triangles[1], clusters: s.clusters[1] }); });
      this.staticPage = this.addPage(world);
      if (!this.staticPage) throw new Error('PJWorld: the world did not fit its own arenas');
    }
  }

  /**
   * Frame-sliced async constructor for fixed worlds: pre-allocates exact texture array layers and uploads/BC7-packs
   * `setsPerSlice` texture sets per frame before committing the page, eliminating multi-second main-thread upload freezes.
   */
  static async createAsync(device: GPUDevice, world: PJWorld, textures: Map<string, PJTextureSet>, opts: PJRendererOptions, setsPerSlice = 2): Promise<PJWorldRenderer> {
    const sets = [...new Set(world.materials.map((m) => m.textureSet))];
    const r = new PJWorldRenderer(device, null, null, {
      ...opts,
      materials: opts.materials ?? Math.max(world.materials.length, 1),
      objects: opts.objects ?? Math.max(world.objects.length, 1),
      initialLayers: Math.max(opts.initialLayers ?? 4, sets.length),
    });
    r.world = world;
    const names = new Map<ImageBitmap, string>();
    const layer = (kind: PJTexKind, image: ImageBitmap): number => {
      let n = names.get(image); if (!n) names.set(image, n = `#${names.size}`);
      if (r.layerOf(kind, n) < 0 && !r.setPicture(kind, n, { image })) throw new Error(`PJWorld: a ${kind} picture is ${image.width}x${image.height}, expected ${opts.textureSize}`);
      return r.layerOf(kind, n);
    };
    const yieldFrame = (): Promise<void> => new Promise((res) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => res());
      else setTimeout(res, 0);
    });
    for (let i = 0; i < sets.length; i++) {
      const s = sets[i], t = textures.get(s);
      if (!t) throw new Error(`PJWorld: texture set ${s} was not loaded`);
      r.setLayers.set(s, [layer('base', t.base), layer('normal', t.normal), layer('rough', t.rough)]);
      if ((i + 1) % setsPerSlice === 0 && i + 1 < sets.length) await yieldFrame();
    }
    SURFACE_CLASSES.forEach((c, cls) => { const s = classSpan(world, c); if (s.clusters[1]) r.newArena(cls, { vertices: s.vertices[1], triangles: s.triangles[1], clusters: s.clusters[1] }); });
    r.staticPage = r.addPage(world);
    if (!r.staticPage) throw new Error('PJWorld: the world did not fit its own arenas');
    return r;
  }

  get reversedDepth(): boolean { return !!this.opts.reversedDepth; }
  /** arenas currently holding at least one cluster slot */
  get activeArenas(): number { let n = 0; for (const a of this.arenas) if (a && a.high) n++; return n; }
  /** bytes of GPU memory held for the world itself (not the per-view lists) */
  get gpuBytes(): { geometry: number; textures: number } {
    let geometry = this.objectBuffer.size, textures = 0;
    for (const a of this.arenas) if (a) geometry += a.vertices.size + a.triangles.size + a.clusters.size;
    for (const t of this.arrays.values()) { const [block, bytes] = BLOCK[t.format] ?? [1, 4]; textures += Math.round(t.names.length * (t.size / block) ** 2 * bytes * (t.mips > 1 ? 4 / 3 : 1)); }
    return { geometry, textures };
  }
  /** what the arenas hold, for reports */
  get arenaStats(): { cls: string; clusters: number; vertices: number; triangles: number; of: PJArenaSize }[] {
    return this.arenas.flatMap((a) => (a ? [{ cls: SURFACE_CLASSES[a.cls], clusters: a.c.used, vertices: a.v.used, triangles: a.t.used, of: a.size }] : []));
  }

  // ---- pictures ----------------------------------------------------------------------------------------------------------------------------

  /** layer number of a named picture, or -1 */
  layerOf(kind: PJTexKind, name: string): number { return name ? this.arrays.get(kind)?.names.indexOf(name) ?? -1 : -1; }

  /**
   * Store (or replace) a named picture. The first picture of a kind fixes that kind's size and format; false when a later one differs (the caller
   * keeps such a material out of this renderer) or the format is unknown.
   */
  setPicture(kind: PJTexKind, name: string, given: PJPicture): boolean {
    const fitted = this.opts.fit ? this.fitPicture(kind, given, this.opts.fit) : null; if (this.opts.fit && !fitted) return false;
    if (fitted) this.dead.push(fitted);                                         // read by commands submitted below; destroyed next frame
    const pic: PJPicture = fitted ? { texture: fitted } : given, d = this.device, image = 'image' in pic ? pic.image : null, from = 'texture' in pic ? pic.texture : null;
    const plain: GPUTextureFormat = image ? (SRGB_KINDS.has(kind) ? 'rgba8unorm-srgb' : 'rgba8unorm') : from ? from.format : (pic as { format: GPUTextureFormat }).format;
    // plain pictures are packed into BC7 on the way in (a quarter of the memory), where the card can
    const packer = image || from ? texturePacker(d) : null, side = image ? image.width : from ? from.width : 0, packs = packer && side % 4 === 0 ? PACKS_TO[plain] : undefined, format = packs ?? plain;
    const levels = image || from ? null : (pic as { mips: { data: ArrayBufferView; width: number; height: number }[] }).mips;
    const size = image ? image.width : from ? from.width : levels![0].width, mips = image ? Math.floor(Math.log2(size)) + 1 : from ? from.mipLevelCount : levels!.length;
    if (!BLOCK[format] || (image ? image.height : from ? from.height : levels![0].height) !== size || !size || (from && (from.dimension !== '2d' || from.depthOrArrayLayers !== 1))) return false;
    let a = this.arrays.get(kind);
    if (a && (a.format !== format || a.size !== size || a.mips !== mips)) return false;
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | (BLOCK[format][0] === 1 ? GPUTextureUsage.RENDER_ATTACHMENT : 0);
    const make = (layers: number): GPUTexture => d.createTexture({ label: `pjworld-${kind}`, size: [size, size, layers], mipLevelCount: mips, format, usage });
    if (!a) { this.arrays.set(kind, a = { tex: make(Math.max(4, this.opts.initialLayers ?? 4)), format, size, mips, names: [] }); this.texEpoch++; }
    let at = a.names.indexOf(name);
    if (at < 0) {
      at = a.names.length;
      if (at >= a.tex.depthOrArrayLayers) {
        // full: a larger array, the old layers copied across on the GPU
        const bigger = make(a.tex.depthOrArrayLayers * 2), enc = d.createCommandEncoder();
        for (let l = 0; l < mips; l++) { const s = Math.max(BLOCK[format][0], size >> l); enc.copyTextureToTexture({ texture: a.tex, mipLevel: l }, { texture: bigger, mipLevel: l }, [s, s, a.tex.depthOrArrayLayers]); }
        d.queue.submit([enc.finish()]); this.dead.push(a.tex); a.tex = bigger; this.texEpoch++;
      }
      a.names.push(name); this.materialsDirty = true;
    }
    if (packs) {
      let src = from;
      if (!src) {
        const use = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT;
        src = packer!.scratch(size, size, mips, plain, use) ?? d.createTexture({ label: 'pjworld-packing', size: [size, size], mipLevelCount: mips, format: plain, usage: use });
        d.queue.copyExternalImageToTexture({ source: image!, flipY: !!(pic as { flipY?: boolean }).flipY }, { texture: src }, [size, size]); this.makeMips({ tex: src, format: plain, size, mips, names: [] }, 0);
      }
      packer!.pack(src, a.tex, at); if (!from) packer!.recycle(src);
    } else if (from) {
      const enc = d.createCommandEncoder();
      for (let l = 0; l < mips; l++) { const s = Math.max(BLOCK[format][0], size >> l); enc.copyTextureToTexture({ texture: from, mipLevel: l }, { texture: a.tex, mipLevel: l, origin: [0, 0, at] }, [s, s, 1]); }
      d.queue.submit([enc.finish()]);
    } else if (image) {
      d.queue.copyExternalImageToTexture({ source: image, flipY: !!(pic as { flipY?: boolean }).flipY }, { texture: a.tex, origin: [0, 0, at] }, [size, size]);
      this.makeMips(a, at);
    } else {
      const [block, bytes] = BLOCK[format];
      levels!.forEach((m, l) => {
        const w = Math.ceil(m.width / block) * block, h = Math.ceil(m.height / block) * block;
        d.queue.writeTexture({ texture: a!.tex, mipLevel: l, origin: [0, 0, at] }, m.data as unknown as BufferSource, { bytesPerRow: (w / block) * bytes, rowsPerImage: h / block }, [w, h, 1]);
      });
    }
    return true;
  }

  /** the picture drawn at size x size with all its mips, whatever it was; null when its format is unknown */
  private fitPicture(kind: PJTexKind, pic: PJPicture, size: number): GPUTexture | null {
    const d = this.device, format: GPUTextureFormat = SRGB_KINDS.has(kind) ? 'rgba8unorm-srgb' : 'rgba8unorm', use = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT;
    const mipsOf = (n: number): number => Math.floor(Math.log2(n)) + 1;
    let src: GPUTexture, mine = true;
    if ('texture' in pic) { src = pic.texture; mine = false; }
    else if ('image' in pic) {
      const w = pic.image.width, h = pic.image.height; if (!w || !h) return null;
      src = d.createTexture({ label: 'pjworld-fitting', size: [w, h], mipLevelCount: mipsOf(Math.max(w, h)), format, usage: use });
      d.queue.copyExternalImageToTexture({ source: pic.image, flipY: !!pic.flipY }, { texture: src }, [w, h]);
      this.makeMips({ tex: src, format, size: Math.max(w, h), mips: src.mipLevelCount, names: [] }, 0);
    } else {
      const b = BLOCK[pic.format], m0 = pic.mips[0]; if (!b || !m0 || m0.width % b[0] || m0.height % b[0]) return null;
      src = d.createTexture({ label: 'pjworld-fitting', size: [m0.width, m0.height], mipLevelCount: pic.mips.length, format: pic.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      pic.mips.forEach((m, mipLevel) => { const w = Math.ceil(m.width / b[0]) * b[0], h = Math.ceil(m.height / b[0]) * b[0]; d.queue.writeTexture({ texture: src, mipLevel }, m.data as unknown as BufferSource, { bytesPerRow: (w / b[0]) * b[1], rowsPerImage: h / b[0] }, [w, h]); });
    }
    const out = d.createTexture({ label: 'pjworld-fitted', size: [size, size], mipLevelCount: mipsOf(size), format, usage: use }), pipe = this.blitPipe(format), enc = d.createCommandEncoder();
    // read from the mip nearest the size wanted, never a much larger one: that would skip pixels
    const lod = Math.min(src.mipLevelCount - 1, Math.max(0, Math.floor(Math.log2(Math.max(src.width, src.height) / size))));
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: out.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipe); pass.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.envSampler }, { binding: 1, resource: src.createView({ dimension: '2d', baseMipLevel: lod, mipLevelCount: 1 }) }] })); pass.draw(3); pass.end();
    d.queue.submit([enc.finish()]); if (mine) this.dead.push(src);
    this.makeMips({ tex: out, format, size, mips: out.mipLevelCount, names: [] }, 0);
    return out;
  }

  private blitPipe(format: GPUTextureFormat): GPURenderPipeline {
    let pipe = this.mipPipes.get(format); if (pipe) return pipe;
    const module = this.device.createShaderModule({ code: `@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>;
        struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f };
        @vertex fn v(@builtin(vertex_index) i: u32) -> O { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: O; o.p = vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0); o.uv = q; return o; }
        @fragment fn f(i: O) -> @location(0) vec4f { return textureSample(t, s, i.uv); }` });
    this.mipPipes.set(format, pipe = this.device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format }] } }));
    return pipe;
  }

  private makeMips(a: TexArray, layer: number): void {
    const d = this.device, pipe = this.blitPipe(a.format);
    const sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear' }), enc = d.createCommandEncoder();
    const view = (baseMipLevel: number): GPUTextureView => a.tex.createView({ dimension: '2d', baseMipLevel, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 });
    for (let l = 1; l < a.mips; l++) {
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: view(l), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipe); pass.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: view(l - 1) }] })); pass.draw(3); pass.end();
    }
    d.queue.submit([enc.finish()]);
  }

  // ---- materials ---------------------------------------------------------------------------------------------------------------------------

  /** the material's number in this renderer: materials are shared by id across pages. -1 when the table is full. */
  addMaterial(m: PJMaterial): number {
    let i = this.materialIndex.get(m.id);
    if (i === undefined) { if (this.materials.length >= this.materialCap) return -1; i = this.materials.length; this.materialIndex.set(m.id, i); }
    this.materials[i] = m; this.materialsDirty = true; return i;
  }
  private writeMaterials(): void {
    const f = new Float32Array(this.materials.length * MATERIAL_FLOATS), b = (v: boolean): number => (v ? 1 : 0);
    this.materials.forEach((m, i) => {
      const k = m.mesh, set = this.setLayers.get(m.textureSet) ?? [0, 0, 0], g = m.surface === 'ground';
      // a 'ground' material's five pictures live in the ground arrays: base and normal the large pair, wallA, wallN and height the small ones
      const L = (kind: PJTexKind, name: string): number => this.layerOf(!g ? kind : kind === 'base' ? 'ground' : kind === 'normal' ? 'groundN' : kind === 'wallN' ? 'smallN' : 'small', name);
      f.set([...m.tint, m.normalScale, ...m.reflectTint, k ? 0 : set[2], ...m.emissive, 0, m.roughness, m.metalness, m.weather, b(m.patina), b(m.roofBallast), m.heritageLight, b(m.modernLight), 0,
        1 / m.tile[0], 1 / m.tile[1], k ? L('base', k.base) : set[0], k ? L('normal', k.normal) : set[1], ...(m.wall ? [m.wall.size, ...m.wall.units, m.wall.bond] : [0, 0, 0, 0]),
        ...(k ? [L('rough', k.orm), L('height', k.height), k.parallax, 0, ...k.uvScale, ...k.uvOffset, b(k.vertexColors), b(k.metalTrim), k.worldTile, b(k.lean), b(k.cityHeight), L('wallA', k.wallA), L('wallN', k.wallN), 0]
          : [-1, -1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0])], i * MATERIAL_FLOATS);
    });
    this.device.queue.writeBuffer(this.materialBuffer, 0, f); this.materialsDirty = false;
  }

  // ---- pages -------------------------------------------------------------------------------------------------------------------------------

  private newArena(cls: number, size: PJArenaSize): number {
    const d = this.device, mk = (label: string, bytes: number): GPUBuffer => d.createBuffer({ label: `pjworld-${label}-${SURFACE_CLASSES[cls]}`, size: Math.max(256, (bytes + 3) & ~3), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const a: Arena = { cls, size, v: new Ranges(size.vertices), t: new Ranges(size.triangles), c: new Ranges(size.clusters), vertices: mk('vertices', size.vertices * VERTEX_BYTES), triangles: mk('triangles', size.triangles * 4), clusters: mk('clusters', size.clusters * CLUSTER_BYTES), high: 0, slots: new Map() };
    let at = this.arenas.indexOf(null); if (at < 0) at = this.arenas.length;
    this.arenas[at] = a; this.bundles.clear(); return at;
  }

  /** Put a world's geometry on the GPU. Null when the object or material table is full (nothing is taken). */
  addPage(w: PJWorld): PJPage | null {
    const d = this.device, mats = w.materials.map((m) => this.addMaterial(m));
    const o0 = this.objectRanges.take(w.objects.length);
    if (mats.includes(-1) || o0 < 0) { if (o0 >= 0) this.objectRanges.give(o0, w.objects.length); return null; }
    if (w.objects.length) d.queue.writeBuffer(this.objectBuffer, o0 * OBJECT_BYTES, packObjects(w.objects));
    const page: PJPage = { name: w.name, triangles: w.triangleCount, clusters: w.clusterCount, runs: [], objects: [o0, w.objects.length] };
    SURFACE_CLASSES.forEach((c, cls) => {
      const s = classSpan(w, c), [cFirst, cN] = s.clusters, [vFirst, vN] = s.vertices, [tFirst, tN] = s.triangles;
      if (!cN) return;
      let at = -1, c0 = -1, v0 = -1, t0 = -1;
      const tryTake = (i: number): boolean => {
        const a = this.arenas[i]; if (!a || a.cls !== cls) return false;
        c0 = a.c.take(cN); v0 = a.v.take(vN); t0 = a.t.take(tN);
        if (c0 >= 0 && v0 >= 0 && t0 >= 0) return true;
        if (c0 >= 0) a.c.give(c0, cN); if (v0 >= 0) a.v.give(v0, vN); if (t0 >= 0) a.t.give(t0, tN);
        return false;
      };
      for (let i = 0; i < this.arenas.length && at < 0; i++) if (tryTake(i)) at = i;
      if (at < 0) { at = this.newArena(cls, { vertices: Math.max(this.arenaSize.vertices, vN), triangles: Math.max(this.arenaSize.triangles, tN), clusters: Math.max(this.arenaSize.clusters, cN) }); tryTake(at); }
      const a = this.arenas[at]!, bytes = new Uint8Array(w.clusters.slice(cFirst * CLUSTER_BYTES, (cFirst + cN) * CLUSTER_BYTES)), u = new Uint32Array(bytes.buffer);
      for (let i = 0; i < cN; i++) { const k = i * 16; u[k + 8] += v0 - vFirst; u[k + 9] += t0 - tFirst; u[k + 11] = mats[u[k + 11]]; u[k + 12] += o0; if ((u[k + 14] & CLUSTER_STRATA) && u[k + 13] !== NO_GROUP) u[k + 13] += o0; }
      d.queue.writeBuffer(a.vertices, v0 * VERTEX_BYTES, w.vertices, vFirst * VERTEX_BYTES, vN * VERTEX_BYTES);
      d.queue.writeBuffer(a.triangles, t0 * 4, w.triangles as unknown as BufferSource, tFirst, tN);
      d.queue.writeBuffer(a.clusters, c0 * CLUSTER_BYTES, bytes);
      const wasEmpty = a.high === 0;
      a.high = a.c.high;
      if (wasEmpty && a.high > 0) this.bundles.clear();
      page.runs.push({ arena: at, clusters: [c0, cN], vertices: [v0, vN], triangles: [t0, tN], data: bytes });
    });
    this.live.add(page); this.pages.held++; this.pages.added++;
    return page;
  }

  /** Take a page out: its clusters stop drawing at once and its space can be reused. An arena left empty is given back (one per class is kept). */
  removePage(p: PJPage): void {
    for (const r of p.runs) {
      const a = this.arenas[r.arena]; if (!a) continue;
      this.device.queue.writeBuffer(a.clusters, r.clusters[0] * CLUSTER_BYTES, new Uint8Array(r.clusters[1] * CLUSTER_BYTES));
      a.c.give(...r.clusters); a.v.give(...r.vertices); a.t.give(...r.triangles);
      const wasActive = a.high > 0;
      a.high = a.c.high;
      if (wasActive && a.high === 0) this.bundles.clear();
      this.emptied(r.arena);
    }
    p.runs = [];
    this.objectRanges.give(...p.objects); p.objects = [0, 0];
    if (this.live.delete(p)) { this.pages.held--; this.pages.removed++; }
  }
  /** an arena with nothing left in it is given back, unless it is the last of its class */
  private emptied(at: number): void {
    const a = this.arenas[at]; if (!a || a.c.used) return;
    a.high = 0;
    if (!this.arenas.some((o, i) => o && i !== at && o.cls === a.cls)) return;
    this.dead.push(a.vertices, a.triangles, a.clusters);
    for (const s of a.slots.values()) this.dead.push(s.uniform, s.args, s.visible, s.masks, s.offsets);
    this.arenas[at] = null; this.bundles.clear(); this.pages.arenasFreed++;
  }

  /**
   * Give memory back after the world has shrunk: where everything in a class's emptiest arena fits into the room left in the others (with a tenth of
   * an arena to spare, so the next page does not make a new one at once), its pages are copied across on the GPU and the arena is freed. At most
   * `maxBytes` are moved per call: call it now and then, not every frame. Returns the bytes moved.
   */
  compact(maxBytes = 48 << 20): number {
    const d = this.device; let moved = 0;
    for (let cls = 0; cls < SURFACE_CLASSES.length && moved < maxBytes; cls++) {
      const mine = this.arenas.map((a, i) => ({ a, i })).filter((x): x is { a: Arena; i: number } => !!x.a && x.a.cls === cls);
      if (mine.length < 2) continue;
      const src = mine.reduce((p, q) => (q.a.v.used < p.a.v.used ? q : p)), rest = mine.filter((x) => x !== src).sort((p, q) => q.a.v.used - p.a.v.used);
      const room = (k: 'v' | 't' | 'c', n: 'vertices' | 'triangles' | 'clusters'): boolean => rest.reduce((s, x) => s + x.a.size[n] - x.a[k].used, 0) >= src.a[k].used + src.a.size[n] * 0.1;
      if (!room('v', 'vertices') || !room('t', 'triangles') || !room('c', 'clusters')) continue;
      const pending: { r: PJPage['runs'][number]; to: { a: Arena; i: number }; c0: number; cN: number; v0: number; vN: number; t0: number; tN: number; nc: number; nv: number; nt: number }[] = [];
      let enc: GPUCommandEncoder | null = null;
      for (const page of this.live) {
        for (const r of page.runs) {
          if (r.arena !== src.i || moved >= maxBytes) continue;
          const [c0, cN] = r.clusters, [v0, vN] = r.vertices, [t0, tN] = r.triangles;
          let to: { a: Arena; i: number } | null = null, nc = -1, nv = -1, nt = -1;
          for (const x of rest) {
            nc = x.a.c.take(cN); nv = x.a.v.take(vN); nt = x.a.t.take(tN);
            if (nc >= 0 && nv >= 0 && nt >= 0) { to = x; break; }
            if (nc >= 0) x.a.c.give(nc, cN); if (nv >= 0) x.a.v.give(nv, vN); if (nt >= 0) x.a.t.give(nt, tN);
          }
          if (!to) continue;
          if (!enc) enc = d.createCommandEncoder({ label: 'pjworld-compact' });
          enc.copyBufferToBuffer(src.a.vertices, v0 * VERTEX_BYTES, to.a.vertices, nv * VERTEX_BYTES, vN * VERTEX_BYTES);
          enc.copyBufferToBuffer(src.a.triangles, t0 * 4, to.a.triangles, nt * 4, tN * 4);
          pending.push({ r, to, c0, cN, v0, vN, t0, tN, nc, nv, nt });
          moved += vN * VERTEX_BYTES + tN * 4; this.pages.moved++;
        }
      }
      if (enc) d.queue.submit([enc.finish()]);
      for (const m of pending) {
        const u = new Uint32Array(m.r.data.buffer, m.r.data.byteOffset, m.cN * 16);
        for (let i = 0; i < m.cN; i++) { u[i * 16 + 8] += m.nv - m.v0; u[i * 16 + 9] += m.nt - m.t0; }
        d.queue.writeBuffer(m.to.a.clusters, m.nc * CLUSTER_BYTES, m.r.data);
        d.queue.writeBuffer(src.a.clusters, m.c0 * CLUSTER_BYTES, new Uint8Array(m.cN * CLUSTER_BYTES));
        src.a.c.give(m.c0, m.cN); src.a.v.give(m.v0, m.vN); src.a.t.give(m.t0, m.tN);
        const wasToEmpty = m.to.a.high === 0;
        m.to.a.high = m.to.a.c.high;
        if (wasToEmpty && m.to.a.high > 0) this.bundles.clear();
        m.r.arena = m.to.i; m.r.clusters = [m.nc, m.cN]; m.r.vertices = [m.nv, m.vN]; m.r.triangles = [m.nt, m.tN];
      }
      if (pending.length) {
        const wasSrcActive = src.a.high > 0;
        src.a.high = src.a.c.high;
        if (wasSrcActive && src.a.high === 0) this.bundles.clear();
      }
      this.emptied(src.i);
    }
    return moved;
  }

  // ---- the frame ---------------------------------------------------------------------------------------------------------------------------

  private slot(a: Arena, key: unknown): ViewSlot {
    let s = a.slots.get(key); if (s) return s;
    const d = this.device, S = GPUBufferUsage.STORAGE, n = a.size.clusters, words = Math.ceil(n / 32) * 4;
    const mk = (label: string, size: number, usage: number): GPUBuffer => d.createBuffer({ label: `pjworld-view-${label}`, size: Math.max(size, 16), usage });
    const uniform = mk('uniform', VIEW_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST), args = mk('args', 16, S | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC), visible = mk('visible', n * 4, S | GPUBufferUsage.COPY_SRC);
    const masks = mk('masks', words, S), offsets = mk('offsets', words, S);
    d.queue.writeBuffer(args, 0, new Uint32Array([MAX_CLUSTER_TRIANGLES * 3, 0, 0, 0]));
    const group = (layout: GPUBindGroupLayout, list: GPUBuffer[]): GPUBindGroup => d.createBindGroup({ layout, entries: list.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    s = { uniform, args, visible, masks, offsets, cull: group(this.cullLayout, [uniform, a.clusters, this.objectBuffer, masks, offsets, visible, args]), draw: group(this.viewLayout, [uniform, a.clusters, a.vertices, a.triangles, visible]) };
    a.slots.set(key, s); return s;
  }

  setScene(s: PJScene): void {
    const f = this.sceneData, sh = s.shadow, env = s.environment && s.environment.intensity > 0 ? s.environment : undefined, gi = s.gi, hz = gi?.horizon, hl = s.headlight, fog = s.fog;
    if (sh) f.set(sh.matrix, 0);
    f[16] = s.sunDirection[0]; f[17] = s.sunDirection[1]; f[18] = s.sunDirection[2]; f[19] = sh?.intensity ?? 0;
    f[20] = s.sunColor[0]; f[21] = s.sunColor[1]; f[22] = s.sunColor[2]; f[23] = sh?.bias ?? 0;
    f[24] = s.sky[0]; f[25] = s.sky[1]; f[26] = s.sky[2]; f[27] = sh?.normalBias ?? 0;
    f[28] = s.ground[0]; f[29] = s.ground[1]; f[30] = s.ground[2]; f[31] = sh ? sh.radius / sh.map.width : 0;
    f[32] = s.night; f[33] = s.wet; f[34] = s.overcast; f[35] = 0;
    const st = s.sunTint;
    f[36] = st ? st[0] : 1.0; f[37] = st ? st[1] : 0.95; f[38] = st ? st[2] : 0.86; f[39] = 0;
    // PMREMNode._generateCubeUVSize: texel width, texel height, top mip, from the map's height
    if (env) { f[40] = env.intensity; f[41] = 1 / (3 * Math.max(env.map.height / 4, 112)); f[42] = 1 / env.map.height; f[43] = Math.log2(env.map.height) - 2; }
    else { f[40] = 0; f[41] = 1; f[42] = 1; f[43] = 0; }
    const up = gi?.upper, lo = gi?.lower, hc = hz?.color, hd = hz?.direction, hp = hl?.position, hdir = hl?.direction, fc = fog?.color;
    f[44] = up ? up[0] : 0; f[45] = up ? up[1] : 0; f[46] = up ? up[2] : 0; f[47] = gi?.interiorMix ?? 0;
    f[48] = lo ? lo[0] : 0; f[49] = lo ? lo[1] : 0; f[50] = lo ? lo[2] : 0; f[51] = hz?.weight ?? 1;
    f[52] = hc ? hc[0] : 0; f[53] = hc ? hc[1] : 0; f[54] = hc ? hc[2] : 0; f[55] = hz ? 1 : 0;
    f[56] = hd ? hd[0] : 0; f[57] = hd ? hd[1] : 0; f[58] = hd ? hd[2] : 0; f[59] = 0;
    f[60] = hp ? hp[0] : 0; f[61] = hp ? hp[1] : 0; f[62] = hp ? hp[2] : 0; f[63] = hl?.power ?? 0;
    f[64] = hdir ? hdir[0] : 0; f[65] = hdir ? hdir[1] : 0; f[66] = hdir ? hdir[2] : 0; f[67] = 0;
    f[68] = fc ? fc[0] : 0; f[69] = fc ? fc[1] : 0; f[70] = fc ? fc[2] : 0; f[71] = fog?.near ?? 0;
    f[72] = fog && fog.far > fog.near ? fog.far : 0; f[74] = 0; f[75] = 0;
    const far = sh?.far;
    if (far) {
      f.set(far.matrix, 76);
      f[92] = far.breaks[0]; f[93] = far.breaks[1]; f[94] = far.breaks[2]; f[95] = far.breaks[3];
      f[96] = 1; f[97] = far.cameraNear; f[98] = far.depth; f[99] = sh.soft ? 1 : 0;
      f[100] = far.bias; f[101] = far.normalBias; f[102] = far.radius / far.map.width; f[103] = sh.sunWidth ?? 0;
    } else { f[96] = 0; f[99] = sh?.soft ? 1 : 0; }
    const turn = env?.turn, pts = s.points, n = Math.min(pts?.length ?? 0, MAX_POINTS);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) f[104 + c * 4 + r] = turn ? turn[c * 3 + r] : c === r ? 1 : 0;
    f[73] = n;                                                                   // fog2.y
    for (let i = 0; i < n; i++) {
      const p = pts![i], o = 116 + i * 8;
      f[o] = p.position[0]; f[o + 1] = p.position[1]; f[o + 2] = p.position[2]; f[o + 3] = p.distance;
      f[o + 4] = p.color[0]; f[o + 5] = p.color[1]; f[o + 6] = p.color[2]; f[o + 7] = p.decay;
    }
    if (s.air) f.set(s.air, 212);
    if (s.clouds) f.set(s.clouds, 276); else f[279] = 0;
    this.device.queue.writeBuffer(this.sceneBuffer, 0, f);
    if (this.materialsDirty) this.writeMaterials();
    const map = sh?.map ?? this.noShadow, map2 = far?.map ?? this.noShadow, envMap = env?.map ?? this.noEnv, night = s.nightLight ?? this.noNight, lamps = s.lampLists ?? this.noLamps;
    if (this.sceneGroup?.map === map && this.sceneGroup.map2 === map2 && this.sceneGroup.env === envMap && this.sceneGroup.night === night && this.sceneGroup.lamps === lamps && this.sceneGroup.epoch === this.texEpoch) return;
    const t = TEX_KINDS.map((k) => (this.arrays.get(k)?.tex ?? this.noArray).createView({ dimension: '2d-array' }));
    const res: GPUBindingResource[] = [{ buffer: this.sceneBuffer }, { buffer: this.materialBuffer }, this.sampler, t[0], t[1], t[2], this.compare, map.createView(), this.envSampler, envMap.createView(), t[3], t[4], t[5], map2.createView(), t[6], t[7], t[8], t[9], { buffer: night }, lamps.createView()];
    this.sceneResources = res;
    this.sceneGroup = { map, map2, env: envMap, night, lamps, epoch: this.texEpoch, group: this.device.createBindGroup({ layout: this.sceneLayout, entries: res.map((resource, binding) => ({ binding, resource })) }) };
  }

  /** the uniform block (struct View) of a view culled this frame, for passes that share the surface shader */
  viewUniform(key: unknown): GPUBuffer | undefined { for (const a of this.arenas) { const s = a?.slots.get(key); if (a?.high && s) return s.uniform; } return undefined; }
  materialNumber(id: string): number { return this.materialIndex.get(id) ?? -1; }

  /** pack view uniforms and record culling compute dispatches into a shared encoder/pass so multiple hosts submit once per view */
  cullInto(enc: GPUCommandEncoder, key: unknown, v: PJRenderView, pass: GPUComputePassEncoder | null = null): GPUComputePassEncoder | null {
    for (const x of this.dead.splice(0)) x.destroy();
    let active = false;
    for (const a of this.arenas) if (a && a.high) { active = true; break; }
    if (!active) return pass;
    const f = this.viewFloats, eye = v.range?.eye ?? v.camera, ax = v.axes;
    f.set(v.viewProj, 0); frustumPlanesInto(v.viewProj, f, 16);
    f[40] = v.camera[0]; f[41] = v.camera[1]; f[42] = v.camera[2]; f[43] = v.direction ? 1 : 0;
    f[44] = v.pixelScale; f[45] = v.maxErrorPx; f[46] = v.shadow ? 1 : 0; f[47] = 0;
    f[48] = ax[0]; f[49] = ax[1]; f[50] = ax[2]; f[51] = 0;
    f[52] = ax[3]; f[53] = ax[4]; f[54] = ax[5]; f[55] = 0;
    f[56] = ax[6]; f[57] = ax[7]; f[58] = ax[8]; f[59] = 0;
    f[60] = eye[0]; f[61] = eye[1]; f[62] = eye[2]; f[63] = v.range?.view ?? 0;
    f.set(v.motion?.now ?? v.viewProj, 64); f.set(v.motion?.prev ?? v.viewProj, 80); f[96] = v.range?.shadow ?? 0;
    for (const a of this.arenas) {
      if (!a || !a.high) continue;
      const s = this.slot(a, key); f[47] = a.high;
      this.device.queue.writeBuffer(s.uniform, 0, this.viewData);
      if (!pass) pass = enc.beginComputePass({ label: 'pjworld-cull' });
      const groups = Math.ceil(a.high / 2048);
      pass.setBindGroup(0, s.cull);
      pass.setPipeline(this.cullPipes[0]); pass.dispatchWorkgroups(groups);
      pass.setPipeline(this.cullPipes[1]); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.cullPipes[2]); pass.dispatchWorkgroups(groups);
    }
    return pass;
  }

  /** pick what this view sees; submits its own small command buffer, so it may be called while another encoder is recording the pass that will use it */
  cull(key: unknown, v: PJRenderView): void {
    let active = false;
    for (const a of this.arenas) if (a && a.high) { active = true; break; }
    if (!active) { for (const x of this.dead.splice(0)) x.destroy(); return; }
    const enc = this.device.createCommandEncoder({ label: 'pjworld-cull' });
    const pass = this.cullInto(enc, key, v, null);
    if (pass) { pass.end(); this.device.queue.submit([enc.finish()]); }
  }

  /** record the draws for a view culled this frame; caches a GPURenderBundle per view/target so multi-arena passes execute in 1 call */
  draw(pass: GPURenderPassEncoder, key: unknown, target: PJTarget, shadow: boolean): number {
    const sceneGroup = shadow ? null : this.sceneGroup?.group ?? null;
    if (!shadow && !sceneGroup) {
      for (const a of this.arenas) if (a && a.high) throw new Error('PJWorld: draw() before setScene()');
      return 0;
    }
    const canBundle = !target.remembered && typeof this.device.createRenderBundleEncoder === 'function' && typeof pass.executeBundles === 'function';
    if (canBundle) {
      const layers = target.layers ? target.layers.join() : '';
      const bKey = `${shadow ? 1 : 0}|${target.colorFormats}|${target.depthFormat}|${target.samples}|${layers}|${target.depthDone ? 1 : 0}`;
      let byTarget = this.bundles.get(key);
      const hit = byTarget?.get(bKey);
      if (hit && hit.scene === sceneGroup) {
        if (hit.bundle) pass.executeBundles([hit.bundle]);
        return hit.count;
      }
      let active = 0;
      for (const a of this.arenas) if (a && a.high) active++;
      if (!active) {
        if (!byTarget) this.bundles.set(key, byTarget = new Map());
        byTarget.set(bKey, { scene: sceneGroup, bundle: null, count: 0 });
        return 0;
      }
      const enc = this.device.createRenderBundleEncoder({ colorFormats: target.colorFormats, depthStencilFormat: target.depthFormat, sampleCount: target.samples });
      let count = 0;
      for (const a of this.arenas) {
        if (!a || !a.high) continue;
        const s = a.slots.get(key); if (!s) throw new Error('PJWorld: draw() before cull() for this view');
        if (!count && !shadow) enc.setBindGroup(1, sceneGroup!);
        enc.setBindGroup(0, s.draw); enc.setPipeline(this.pipeline(a.cls, target, shadow)); enc.drawIndirect(s.args, 0); count++;
      }
      const bundle = enc.finish();
      if (!byTarget) this.bundles.set(key, byTarget = new Map());
      byTarget.set(bKey, { scene: sceneGroup, bundle, count });
      pass.executeBundles([bundle]);
      return count;
    }
    let n = 0;
    for (const a of this.arenas) {
      if (!a || !a.high) continue;
      const s = a.slots.get(key); if (!s) throw new Error('PJWorld: draw() before cull() for this view');
      if (!n && !shadow) pass.setBindGroup(1, sceneGroup!);
      pass.setBindGroup(0, s.draw); pass.setPipeline(this.pipeline(a.cls, target, shadow)); pass.drawIndirect(s.args, 0); n++;
    }
    return n;
  }

  /**
   * The depth of everything a culled view sees, before any surface is shaded. With `ids` (an r32uint colour target) it also writes, per pixel, the
   * vertex `aux` number of `charted` surfaces (their chart number, charts.ts) and 0 for every other class.
   * colorFormats: the colour targets of the pass when it has any (inside a game's open frame); they are left alone.
   */
  drawDepth(pass: GPURenderPassEncoder, key: unknown, depthFormat: GPUTextureFormat, samples = 1, ids = false, colorFormats: GPUTextureFormat[] = []): number {
    let n = 0;
    for (const a of this.arenas) {
      const kind = a && SURFACE_CLASSES[a.cls]; if (!a || !a.high || kind === 'paint' || kind === 'line') continue;   // these two write no depth or are drawn on top
      const s = a.slots.get(key); if (!s) throw new Error('PJWorld: drawDepth() before cull() for this view');
      const cull: GPUCullMode = kind === 'ground' || kind === 'mappedBoth' ? 'none' : 'back', id = ids && kind === 'charted' ? 1 : 0, k = `d|${cull}|${id}|${ids}|${depthFormat}|${samples}|${colorFormats}`; let p = this.pipelines.get(k);
      if (!p) this.pipelines.set(k, p = this.device.createRenderPipeline({
        label: 'pjworld-depth', layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.viewLayout] }), vertex: { module: this.modules.shadow, entryPoint: 'vs' },
        fragment: ids ? { module: this.modules.shadow, entryPoint: 'ids', constants: { IDS: id }, targets: [{ format: 'r32uint' }] } : colorFormats.length ? { module: this.modules.shadow, entryPoint: 'fs', targets: colorFormats.map((format) => ({ format, writeMask: 0 })) } : undefined,
        primitive: { topology: 'triangle-list', cullMode: cull }, depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: this.opts.reversedDepth ? 'greater-equal' : 'less-equal' }, multisample: { count: samples },
      }));
      pass.setPipeline(p); pass.setBindGroup(0, s.draw); pass.drawIndirect(s.args, 0); n++;
    }
    return n;
  }

  private pipeline(cls: number, t: PJTarget, shadow: boolean): GPURenderPipeline {
    const layers: readonly PJLayer[] = t.colorFormats.map((_, i) => t.layers?.[i] ?? (i ? 'none' : 'color')), lk = layers.join();
    const kind = SURFACE_CLASSES[cls], line = kind === 'line', paint = !shadow && kind === 'paint';
    const both = kind === 'mappedBoth', key = `${shadow ? (line ? 'sl' : both ? 'sb' : 's') : cls}|${t.colorFormats}|${t.depthFormat}|${t.samples}|${lk}|${t.depthDone ? 1 : 0}${t.remembered && kind === 'charted' ? 'r' : ''}`; let p = this.pipelines.get(key); if (p) return p;
    let surface = this.modules.surface.get(lk);
    if (!shadow && !surface) this.modules.surface.set(lk, surface = this.device.createShaderModule({ label: `pjworld-surface(${lk})`, code: surfaceWgsl(layers, this.opts.air ?? NO_AIR) }));
    const module = shadow ? this.modules.shadow : surface!, constants: Record<string, number> = shadow ? { PER: line ? 2 : 3 } : { CLASS: kind === 'charted' ? 0 : cls, PER: line ? 2 : 3 };
    p = this.device.createRenderPipeline({
      label: `pjworld-${shadow ? 'shadow' : SURFACE_CLASSES[cls]}`,
      layout: this.device.createPipelineLayout({ bindGroupLayouts: shadow ? [this.viewLayout] : [this.viewLayout, this.sceneLayout] }),
      vertex: { module, entryPoint: 'vs', constants },
      fragment: t.colorFormats.length ? { module, entryPoint: 'fs', constants, targets: t.colorFormats.map((format, i) => ({ format, writeMask: shadow || layers[i] === 'none' ? 0 : GPUColorWrite.ALL })) } : undefined,
      primitive: { topology: line ? 'line-list' : 'triangle-list', frontFace: 'ccw', cullMode: kind === 'ground' || line || both ? 'none' : shadow ? 'front' : 'back' },
      // paint lies in the ground's own plane: pulled towards the eye and left out of the depth picture, as three's polygonOffset (-4, -4) with depthWrite off
      depthStencil: { format: t.depthFormat, depthWriteEnabled: !paint && (!t.depthDone || line), depthCompare: this.opts.reversedDepth ? 'greater-equal' : 'less-equal', ...(t.remembered && kind === 'charted' ? { stencilFront: { compare: 'not-equal' }, stencilBack: { compare: 'not-equal' } } : {}), ...(paint ? { depthBias: this.opts.reversedDepth ? 4 : -4, depthBiasSlopeScale: this.opts.reversedDepth ? 4 : -4 } : {}) }, multisample: { count: t.samples },
    });
    this.pipelines.set(key, p); return p;
  }

  /** the GPU's own visible list of the fixed world, as its cluster numbers, for checking it against cull.ts (slow: waits for the GPU) */
  async readVisible(key: unknown): Promise<number[]> {
    const d = this.device, list: number[] = [];
    for (const r of this.staticPage?.runs ?? []) {
      const a = this.arenas[r.arena], s = a?.slots.get(key); if (!a || !s) continue;
      const out = d.createBuffer({ size: 16 + s.visible.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = d.createCommandEncoder();
      enc.copyBufferToBuffer(s.args, 0, out, 0, 16); enc.copyBufferToBuffer(s.visible, 0, out, 16, s.visible.size); d.queue.submit([enc.finish()]);
      await out.mapAsync(GPUMapMode.READ); const u = new Uint32Array(out.getMappedRange().slice(0)); out.destroy();
      const first = (this.world.classRanges[SURFACE_CLASSES[a.cls]]?.[0] ?? 0) - r.clusters[0];
      for (let i = 0; i < u[1]; i++) list.push(u[4 + i] + first);
    }
    return list;
  }

  dispose(): void {
    for (const a of this.arenas) if (a) { for (const s of a.slots.values()) for (const b of [s.uniform, s.args, s.visible, s.masks, s.offsets]) b.destroy(); a.vertices.destroy(); a.triangles.destroy(); a.clusters.destroy(); }
    for (const x of [...this.dead.splice(0), this.sceneBuffer, this.objectBuffer, this.materialBuffer, this.noShadow, this.noEnv, this.noNight, this.noArray, this.noLamps, ...[...this.arrays.values()].map((t) => t.tex)]) x.destroy();
    this.arenas = []; this.arrays.clear(); this.bundles.clear();
  }
}
