// playkit/render/gpuTexCompress.ts
//
// Pictures take a quarter of the graphics memory: once an 8-bit colour picture has reached the card, a compute shader packs it, mips and all, into
// BC7 blocks and the packed copy takes its place. Downloads stay small jpg/webp files, no extra asset is baked, and nothing about how a shader reads
// the picture changes (same size, same orientation, same colour space). Apex asked for 5.6 GB on an 8 GB card, 2.2 GB of it plain RGBA pictures
// (2026-12-24); over the limit Windows moves textures in and out of the card every frame, which plays as stutter and missing scenery.
//
// Blocks use BC7 mode 6: one colour line per 4x4 block, 7-bit RGBA ends plus a shared low bit, 16 steps along it. Every packed picture is read back
// against its original on the card; one that comes out below MIN_PSNR stays as it was. Cards without BC (phones) keep their pictures.
import * as THREE from 'three/webgpu';

const PACK = /* wgsl */`
struct U { offset: u32, rowWords: u32, srgb: u32, pad: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> outw: array<u32>;
@group(0) @binding(2) var<uniform> u: U;
const W = array<f32, 16>(0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-6)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
fn snap(e: vec4f, p: f32) -> vec4f { return clamp(round((e - p) * 0.5), vec4f(0.0), vec4f(127.0)) * 2.0 + p; }
// an end of the line in the format's steps: the shared low bit that lands closer
fn quant(e: vec4f, opaque: bool) -> vec4f {
  var b = snap(e, 1.0); if (opaque) { b.w = 255.0; return b; }
  let a = snap(e, 0.0); let da = a - e; let db = b - e; return select(b, a, dot(da, da) < dot(db, db));
}
@compute @workgroup_size(8, 8) fn pack(@builtin(global_invocation_id) id: vec3u) {
  let dim = textureDimensions(src); let blocks = (dim + 3u) / 4u; if (id.x >= blocks.x || id.y >= blocks.y) { return; }
  var px: array<vec4f, 16>; var mean = vec4f(0.0); var opaque = true;
  for (var i = 0u; i < 16u; i++) {
    var c = textureLoad(src, min(id.xy * 4u + vec2u(i & 3u, i >> 2u), dim - 1u), 0); if (u.srgb == 1u) { c = vec4f(toSrgb(c.rgb), c.a); }
    c = round(clamp(c, vec4f(0.0), vec4f(1.0)) * 255.0); px[i] = c; mean += c; opaque = opaque && c.a > 254.5;
  }
  mean /= 16.0;
  // the direction the block's colours spread along
  var m = mat4x4f(); for (var i = 0u; i < 16u; i++) { let d = px[i] - mean; m[0] += d * d.x; m[1] += d * d.y; m[2] += d * d.z; m[3] += d * d.w; }
  var axis = m[0]; var big = m[0].x; if (m[1].y > big) { big = m[1].y; axis = m[1]; } if (m[2].z > big) { big = m[2].z; axis = m[2]; } if (m[3].w > big) { big = m[3].w; axis = m[3]; }
  if (big > 0.01) { for (var k = 0; k < 6; k++) { axis = normalize(m * normalize(axis)); } } else { axis = vec4f(0.0); }
  var lo = 0.0; var hi = 0.0; for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - mean, axis); lo = min(lo, t); hi = max(hi, t); }
  var e0 = mean + axis * lo; var e1 = mean + axis * hi;
  var bestErr = 1e30; var b0 = vec4f(0.0); var b1 = vec4f(0.0); var best: array<u32, 16>;
  for (var pass_ = 0; pass_ < 3; pass_++) {
    let q0 = quant(clamp(e0, vec4f(0.0), vec4f(255.0)), opaque); let q1 = quant(clamp(e1, vec4f(0.0), vec4f(255.0)), opaque);
    let d = q1 - q0; let len = max(dot(d, d), 1e-6); var err = 0.0; var idx: array<u32, 16>;
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ax = vec4f(0.0); var bx = vec4f(0.0);
    for (var i = 0u; i < 16u; i++) {
      let k = u32(clamp(round(dot(px[i] - q0, d) / len * 15.0), 0.0, 15.0)); let w = W[k];
      let r = floor((q0 * (64.0 - w) + q1 * w + 32.0) / 64.0) - px[i]; err += dot(r, r); idx[i] = k;
      let b = w / 64.0; let a = 1.0 - b; aa += a * a; ab += a * b; bb += b * b; ax += px[i] * a; bx += px[i] * b;
    }
    if (err < bestErr) { bestErr = err; b0 = q0; b1 = q1; best = idx; }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-4 || err < 1.0) { break; }          // the ends that fit these steps best, and once more
    e0 = (ax * bb - bx * ab) / det; e1 = (bx * aa - ax * ab) / det;
  }
  if (best[0] > 7u) { let t = b0; b0 = b1; b1 = t; for (var i = 0u; i < 16u; i++) { best[i] = 15u - best[i]; } }   // the first pixel's step has 3 bits
  let v0 = vec4u(b0); let v1 = vec4u(b1); let a = v0 >> vec4u(1u); let b = v1 >> vec4u(1u);
  let at = u.offset + id.y * u.rowWords + id.x * 4u;
  outw[at] = 0x40u | (a.x << 7u) | (b.x << 14u) | (a.y << 21u) | (b.y << 28u);
  outw[at + 1u] = (b.y >> 4u) | (a.z << 3u) | (b.z << 10u) | (a.w << 17u) | (b.w << 24u) | ((v0.x & 1u) << 31u);
  var lowW = (v1.x & 1u) | (best[0] << 1u); for (var i = 1u; i < 8u; i++) { lowW |= best[i] << (4u * i); }
  var highW = 0u; for (var i = 0u; i < 8u; i++) { highW |= best[i + 8u] << (4u * i); }
  outw[at + 2u] = lowW; outw[at + 3u] = highW;
}`;
const CHECK = /* wgsl */`
@group(0) @binding(0) var a: texture_2d<f32>; @group(0) @binding(1) var b: texture_2d<f32>; @group(0) @binding(2) var<storage, read_write> total: atomic<u32>;
override SRGB: bool = false;
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-6)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
var<workgroup> part: atomic<u32>;
@compute @workgroup_size(8, 8) fn check(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) li: u32) {
  let dim = textureDimensions(a); var e = 0.0;
  if (id.x < dim.x && id.y < dim.y) { var x = textureLoad(a, id.xy, 0); var y = textureLoad(b, id.xy, 0); if (SRGB) { x = vec4f(toSrgb(x.rgb), x.a); y = vec4f(toSrgb(y.rgb), y.a); } let d = (x - y) * 255.0; e = dot(d, d); }
  atomicAdd(&part, u32(round(e))); workgroupBarrier();
  if (li == 0u) { atomicAdd(&total, min(atomicLoad(&part), 60000u)); }
}`;

/** RGBA8 formats this packs, and what each becomes */
export const PACKS_TO: Partial<Record<GPUTextureFormat, GPUTextureFormat>> = { 'rgba8unorm': 'bc7-rgba-unorm', 'rgba8unorm-srgb': 'bc7-rgba-unorm-srgb' };
/** pictures packed worse than this (dB, 8-bit steps, all four channels) are left as they were */
export const MIN_PSNR = 34;

const packers = new WeakMap<GPUDevice, TexturePacker>();
/** the device's packer, or null where the card has no BC7 */
export function texturePacker(device: GPUDevice | undefined): TexturePacker | null {
  if (!device?.features?.has('texture-compression-bc')) return null;
  let p = packers.get(device); if (!p) packers.set(device, p = new TexturePacker(device)); return p.broken ? null : p;
}

export class TexturePacker {
  private packPipe: GPUComputePipeline; private checkPipes: GPUComputePipeline[]; private blocks: GPUBuffer | null = null; private uniforms: GPUBuffer;
  /** the driver would not build the shaders: pictures stay plain */
  broken = false;
  /** the device is gone: nothing can be read back any more */
  lost = false;
  constructor(readonly device: GPUDevice) {
    void device.lost.then(() => { this.lost = true; });
    device.pushErrorScope('validation');
    const d = device, m = d.createShaderModule({ label: 'pk-bc7', code: PACK }), c = d.createShaderModule({ label: 'pk-bc7-check', code: CHECK });
    this.packPipe = d.createComputePipeline({ label: 'pk-bc7', layout: 'auto', compute: { module: m, entryPoint: 'pack' } });
    this.checkPipes = [0, 1].map((srgb) => d.createComputePipeline({ label: 'pk-bc7-check', layout: 'auto', compute: { module: c, entryPoint: 'check', constants: { SRGB: srgb } } }));
    this.uniforms = d.createBuffer({ label: 'pk-bc7-sizes', size: 256 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    void device.popErrorScope().then((e) => { if (e) { this.broken = true; console.warn('picture packing is off:', e.message); } }, () => { this.broken = true; });
  }

  // Plain textures only live until they are packed. The browser keeps the memory of a freed texture for itself, so they are handed round instead of
  // freed: a world of 200 pictures passes through a few of them. `scratch` gives one back whose old contents the caller overwrites, every mip.
  private spare = new Map<string, GPUTexture[]>();
  private key(size: number[], mips: number, format: string, usage: number): string { return `${size[0]}x${size[1]}|${mips}|${format}|${usage}`; }
  scratch(w: number, h: number, mips: number, format: GPUTextureFormat, usage: number): GPUTexture | undefined { return this.spare.get(this.key([w, h], mips, format, usage))?.pop(); }
  recycle(t: GPUTexture): void { const k = this.key([t.width, t.height], t.mipLevelCount, t.format, t.usage); let l = this.spare.get(k); if (!l) this.spare.set(k, l = []); if (l.length < 3) l.push(t); else t.destroy(); }

  /** can this texture be packed? one 2D picture, whole blocks at full size */
  fits(t: GPUTexture): boolean { return !!PACKS_TO[t.format] && t.dimension === '2d' && t.depthOrArrayLayers === 1 && t.sampleCount === 1 && t.width % 4 === 0 && t.height % 4 === 0 && t.mipLevelCount <= 16 && !!(t.usage & GPUTextureUsage.TEXTURE_BINDING); }

  /** pack every mip of `src` into layer `layer` of `dst` (same size and mip count, the matching BC7 format) */
  pack(src: GPUTexture, dst: GPUTexture, layer = 0): void {
    const d = this.device, srgb = src.format.endsWith('srgb') ? 1 : 0, sizes = new Uint32Array(64 * 16), at: { offset: number; row: number; w: number; h: number }[] = [];
    let bytes = 0;
    for (let l = 0; l < src.mipLevelCount; l++) {
      const w = Math.ceil(Math.max(1, src.width >> l) / 4), h = Math.ceil(Math.max(1, src.height >> l) / 4), row = Math.ceil(w * 16 / 256) * 256;
      at.push({ offset: bytes, row, w, h }); sizes.set([bytes / 4, row / 4, srgb, 0], l * 64); bytes += row * h;
    }
    if (!this.blocks || this.blocks.size < bytes) { this.blocks?.destroy(); this.blocks = d.createBuffer({ label: 'pk-bc7-blocks', size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }); }
    d.queue.writeBuffer(this.uniforms, 0, sizes);
    const enc = d.createCommandEncoder({ label: 'pk-bc7' }), pass = enc.beginComputePass(); pass.setPipeline(this.packPipe);
    at.forEach((a, l) => {
      pass.setBindGroup(0, d.createBindGroup({ layout: this.packPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: src.createView({ baseMipLevel: l, mipLevelCount: 1 }) },
        { binding: 1, resource: { buffer: this.blocks! } }, { binding: 2, resource: { buffer: this.uniforms, offset: l * 256, size: 16 } }] }));
      pass.dispatchWorkgroups(Math.ceil(a.w / 8), Math.ceil(a.h / 8));
    });
    pass.end();
    at.forEach((a, l) => enc.copyBufferToTexture({ buffer: this.blocks!, offset: a.offset, bytesPerRow: a.row, rowsPerImage: a.h }, { texture: dst, mipLevel: l, origin: [0, 0, layer] }, [a.w * 4, a.h * 4, 1]));
    d.queue.submit([enc.finish()]);
  }

  /** how close the packed picture is to its original at full size, in dB (99: the same) */
  async psnr(src: GPUTexture, packed: GPUTexture): Promise<number> {
    const d = this.device, pipe = this.checkPipes[src.format.endsWith('srgb') ? 1 : 0], sum = d.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }), out = d.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = d.createCommandEncoder({ label: 'pk-bc7-check' }), pass = enc.beginComputePass(); pass.setPipeline(pipe);
    pass.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: src.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, { binding: 1, resource: packed.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, { binding: 2, resource: { buffer: sum } }] }));
    pass.dispatchWorkgroups(Math.ceil(src.width / 8), Math.ceil(src.height / 8)); pass.end();
    enc.copyBufferToBuffer(sum, 0, out, 0, 4); d.queue.submit([enc.finish()]);
    try { await out.mapAsync(GPUMapMode.READ); const mse = new Uint32Array(out.getMappedRange())[0] / (src.width * src.height * 4); return mse < 1e-5 ? 99 : Math.min(99, 10 * Math.log10(65025 / mse)); }
    finally { sum.destroy(); out.destroy(); }
  }
}

// ── three.js ────────────────────────────────────────────────────────────────
type Rec = { initialized?: boolean; version?: number; generation?: number; isDefaultTexture?: boolean };
type GpuRec = { texture?: GPUTexture; textureDescriptorGPU?: { format: string; usage: number }; [view: string]: unknown };
type Textures = { get(t: THREE.Texture): Rec; updateTexture(t: THREE.Texture, o?: object): void };
type Backend = { device?: GPUDevice; get(t: THREE.Texture): GpuRec; destroyTexture(t: THREE.Texture): void };
/** worst: the poorest pictures that were still taken, with their score; kept: left alone because packing them lost too much */
export const texCompressStats = { installed: false, packed: 0, savedMB: 0, waiting: 0, undone: 0, kept: [] as string[], worst: [] as [number, string][] };

export interface CompressOptions { /** pictures narrower than this are not worth the trouble (default 512) */ minSize?: number }

/** Pack this renderer's pictures as they arrive, before the first draw that uses them. Only pictures from image files, with mips; one the game keeps
 *  changing goes back to a plain texture for good. `texture.userData.keepUncompressed` leaves one alone. Returns false, changing nothing, where it
 *  cannot work. Written against three r184. */
export function installTextureCompression(renderer: unknown, o: CompressOptions = {}): boolean {
  const textures = (renderer as { _textures?: Textures })._textures, backend = (renderer as { backend?: Backend }).backend, packer = texturePacker(backend?.device);
  if (!textures || !backend || !packer || THREE.REVISION !== '184' || typeof textures.updateTexture !== 'function') return false;
  const S = texCompressStats, minSize = o.minSize ?? 512, device = packer.device, packed = new WeakMap<THREE.Texture, number>(), changes = new WeakMap<THREE.Texture, number>();
  const original = textures.updateTexture.bind(textures), create = device.createTexture.bind(device), NEVER = 3;
  let reuse = false;
  device.createTexture = (d: GPUTextureDescriptor): GPUTexture => {
    const s = d.size as { width?: number; height?: number; depthOrArrayLayers?: number };
    if (reuse && s.width && PACKS_TO[d.format] && (s.depthOrArrayLayers ?? 1) === 1) { const t = packer.scratch(s.width, s.height ?? 1, d.mipLevelCount ?? 1, d.format, d.usage); if (t) return t; }
    return create(d);
  };
  const fromFile = (t: THREE.Texture): boolean => { const i = t.image as unknown; return (typeof ImageBitmap !== 'undefined' && i instanceof ImageBitmap) || (typeof HTMLImageElement !== 'undefined' && i instanceof HTMLImageElement); };
  /** put another GPU texture under a three texture: its views and format follow, and a new version makes every bind group that uses it again */
  const put = (t: THREE.Texture, rec: Rec, to: GPUTexture, bump: boolean): void => {
    const g = backend.get(t); g.texture = to; if (g.textureDescriptorGPU) { g.textureDescriptorGPU.format = to.format; g.textureDescriptorGPU.usage = to.usage; }
    for (const k of Object.keys(g)) if (k.startsWith('view-')) delete g[k];
    if (bump) t.version++; rec.version = rec.generation = t.version;
  };
  textures.updateTexture = (t: THREE.Texture, opts?: object): void => {
    const rec = textures.get(t); if (rec.initialized === true && rec.version === t.version) return;
    if (packed.has(t)) {
      if (t.source.dataReady === false) { rec.version = rec.generation = t.version; return; }   // its picture is gone from memory and cannot have changed
      packed.delete(t); changes.set(t, (changes.get(t) ?? 0) + 1); S.undone++; backend.destroyTexture(t); rec.isDefaultTexture = undefined;   // something new was put in: three makes a plain texture afresh
    }
    const x = t as unknown as { isRenderTargetTexture?: boolean; isCubeTexture?: boolean; isVideoTexture?: boolean; isDataTexture?: boolean; isCompressedTexture?: boolean };
    const wanted = !packer.broken && t.version > 0 && t.source.dataReady !== false && !x.isRenderTargetTexture && !x.isCubeTexture && !x.isVideoTexture && !x.isDataTexture && !x.isCompressedTexture && !t.userData?.keepUncompressed && (changes.get(t) ?? 0) < NEVER && fromFile(t);
    reuse = wanted; try { original(t, opts as object); } finally { reuse = false; }
    if (!wanted || rec.isDefaultTexture !== false) return;
    const src = backend.get(t).texture; if (!src || !packer.fits(src) || src.mipLevelCount < 2 || Math.max(src.width, src.height) < minSize) return;
    const dst = create({ label: src.label, size: [src.width, src.height], mipLevelCount: src.mipLevelCount, format: PACKS_TO[src.format]!, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    packer.pack(src, dst); put(t, rec, dst, false); packed.set(t, t.version); S.waiting++;
    const mb = src.width * src.height * 4 / 1048576, name = t.name || String((t.source as unknown as { data?: { currentSrc?: string } }).data?.currentSrc ?? '').split('/').pop() || `${src.width}x${src.height}`;
    void packer.psnr(src, dst).catch(() => 0).then((db) => {
      S.waiting--; const mine = backend.get(t).texture === dst && packed.has(t);
      if (mine && db < MIN_PSNR && !packer.lost) { packed.delete(t); changes.set(t, NEVER); S.kept.push(`${db.toFixed(1)} dB ${name}`); put(t, rec, src, true); setTimeout(() => dst.destroy(), 4000); return; }   // too much lost: the plain one after all
      packer.recycle(src); if (!mine) return;
      S.packed++; S.savedMB = Math.round((S.savedMB + mb) * 10) / 10; S.worst.push([Math.round(db * 10) / 10, name]); S.worst.sort((a, b) => a[0] - b[0]); S.worst.length = Math.min(S.worst.length, 12);
    });
  };
  S.installed = true; return true;
}
