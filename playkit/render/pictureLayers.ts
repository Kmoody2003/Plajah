// playkit/render/pictureLayers.ts
//
// Many pictures as the layers of one, so things that differ only in the picture they wear can share a draw (playkit/render/manyShapes.ts).
//
// The pictures are read where they are, on the graphics card: the page's copy is often given back by then, and packed (BC, ASTC) pictures cannot be
// copied into a plain one. Every size level is copied from the same level of its picture, texel for texel, so a layer looks as its picture did.
// A picture smaller than the layer sits in its first corner (`scale`), its edge carried on to the layer's.
import * as THREE from 'three/webgpu';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const levelsOf = (size: number): number => Math.floor(Math.log2(size)) + 1;
/** the smallest layer that holds all of them */
export const layerSize = (sizes: { width: number; height: number }[]): number => 2 ** Math.ceil(Math.log2(Math.max(4, ...sizes.map((s) => Math.max(s.width, s.height)))));

export interface PictureLayersOptions { size: number; srgb: boolean; wrap?: THREE.Wrapping; anisotropy?: number; label?: string }

export class PictureLayers {
  readonly texture: THREE.Texture; copies = 0;
  private readonly device: GPUDevice; private readonly gpu: GPUTexture; private readonly had: ({ of: GPUTexture; version: number } | null)[];
  private pipe: GPURenderPipeline | null = null; private smp!: GPUSampler;
  constructor(private readonly renderer: N, private readonly from: THREE.Texture[], private readonly o: PictureLayersOptions) {
    const d = this.device = renderer.backend.device as GPUDevice, { size } = o; this.had = from.map(() => null);
    this.gpu = d.createTexture({ label: o.label ?? 'picture-layers', size: [size, size, Math.max(2, from.length)], format: o.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', mipLevelCount: levelsOf(size), usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    const t = this.texture = new THREE.ExternalTexture(this.gpu as N); t.image = { width: size, height: size, depth: Math.max(2, from.length) } as N; (t as N).isArrayTexture = true;
    t.wrapS = t.wrapT = o.wrap ?? THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = o.anisotropy ?? 4; t.generateMipmaps = false; t.name = o.label ?? 'picture-layers';
  }
  /** every picture is in its layer */
  get ready(): boolean { return this.had.every((h) => h); }
  /** how much of the layer a picture fills */
  scale(i: number): [number, number] { const m = this.from[i].image as { width: number; height: number }; return [m.width / this.o.size, m.height / this.o.size]; }
  /** Copies what is new or has changed since the last call; true if anything was. Call it now and then: it only compares where nothing has. */
  step(): boolean {
    let any = false; this.from.forEach((t, i) => {
      const img = t.image as { width?: number; complete?: boolean } | null; if (!t.version || !img?.width || img.complete === false) return;
      const back = this.renderer.backend.get(t) as { texture?: GPUTexture }, held = this.had[i]; if (held && held.version === t.version && held.of === back.texture) return;
      this.renderer.initTexture(t); const of = (this.renderer.backend.get(t) as { texture?: GPUTexture }).texture; if (!of || of.width < 4 && img.width >= 4) return;
      this.copy(of, i); this.had[i] = { of, version: t.version }; any = true; this.copies++;
    });
    return any;
  }
  dispose(): void { this.gpu.destroy(); this.texture.dispose(); }
  private copy(of: GPUTexture, layer: number): void {
    const d = this.device, S = this.o.size;
    if (!this.pipe) {
      const module = d.createShaderModule({ code: `@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>; @group(0) @binding(2) var<uniform> u: vec4f;
@vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4. - 1., f32(i >> 1u) * 4. - 1., 0., 1.); }
@fragment fn f(@builtin(position) p: vec4f) -> @location(0) vec4f { return textureSampleLevel(t, s, p.xy * u.xy, u.z); }` });
      this.pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format: this.gpu.format }] }, primitive: { topology: 'triangle-list' } });
      this.smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    }
    const enc = d.createCommandEncoder({ label: 'picture-layers' }), view = of.createView({ dimension: '2d', arrayLayerCount: 1 }), spent: GPUBuffer[] = [];
    for (let l = 0; l < this.gpu.mipLevelCount; l++) {
      const texel = S / (S >> l), b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); spent.push(b);
      d.queue.writeBuffer(b, 0, new Float32Array([texel / of.width, texel / of.height, Math.min(l, of.mipLevelCount - 1), 0]));
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.gpu.createView({ dimension: '2d', baseMipLevel: l, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      pass.setPipeline(this.pipe); pass.setBindGroup(0, d.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.smp }, { binding: 1, resource: view }, { binding: 2, resource: { buffer: b } }] })); pass.draw(3); pass.end();
    }
    d.queue.submit([enc.finish()]); for (const b of spent) b.destroy();
  }
}
