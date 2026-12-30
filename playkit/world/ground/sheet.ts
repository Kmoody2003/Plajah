// playkit/world/ground/sheet.ts
//
// The marks on the card: one picture of 4 m squares holding metres pressed (red) and metres raised (green), and a small index that finds a square from a
// place on the map. Plain render targets and blending, which every device we support has. Used by our own renderer and, through threeGround.ts, by three.js.
import { BORDER, GroundMarks, RING, SLOTS_SIDE, SQUARE } from './marks';
import { STROKE_WGSL } from './shaders';

const STROKE_FLOATS = 16, MAX_STROKES = 4096;

export class MarkSheet {
  readonly sheet: GPUTexture; readonly index: GPUTexture;
  /** texels along the whole sheet */
  readonly side: number;
  readonly bytes: number;
  readonly stats = { squares: 0, strokes: 0 };
  private view: GPUTextureView; private strokePipe: GPURenderPipeline; private wipePipe: GPURenderPipeline; private group: GPUBindGroup;
  private strokes: GPUBuffer; private data = new Float32Array(STROKE_FLOATS * MAX_STROKES);

  /** `texels`: along one 4 m square */
  constructor(readonly device: GPUDevice, readonly marks: GroundMarks, readonly texels: number) {
    const d = device, T = GPUTextureUsage, side = this.side = (texels + BORDER * 2) * SLOTS_SIDE, usage = T.TEXTURE_BINDING | T.COPY_DST | T.COPY_SRC;
    this.sheet = d.createTexture({ label: 'ground-marks', size: [side, side], format: 'rg16float', usage: usage | T.RENDER_ATTACHMENT }); this.view = this.sheet.createView();
    this.index = d.createTexture({ label: 'ground-index', size: [RING, RING], format: 'rg8unorm', usage }); this.bytes = side * side * 4 + RING * RING * 2;
    const su = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(su, 0, new Float32Array([texels, BORDER, side, 0]));
    const module = d.createShaderModule({ label: 'ground-strokes', code: STROKE_WGSL }), bind = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] }), layout = d.createPipelineLayout({ bindGroupLayouts: [bind] });
    this.group = d.createBindGroup({ layout: bind, entries: [{ binding: 0, resource: { buffer: su } }] });
    const max: GPUBlendComponent = { operation: 'max', srcFactor: 'one', dstFactor: 'one' }, keep: GPUBlendComponent = { operation: 'add', srcFactor: 'zero', dstFactor: 'constant' };
    this.strokePipe = d.createRenderPipeline({ label: 'ground-strokes', layout, vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: STROKE_FLOATS * 4, stepMode: 'instance', attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: i, offset: i * 16, format: 'float32x4' as const })) }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rg16float', blend: { color: max, alpha: max } }] }, primitive: { topology: 'triangle-strip' } });
    this.wipePipe = d.createRenderPipeline({ label: 'ground-wipe', layout, vertex: { module, entryPoint: 'wipe' }, fragment: { module, entryPoint: 'none', targets: [{ format: 'rg16float', blend: { color: keep, alpha: keep } }] } });
    this.strokes = d.createBuffer({ size: this.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  }

  /** draw what was pressed since the last call. Returns false when there was nothing to do (no pass was opened). `now` is the marks' own clock, `real` seconds */
  draw(enc: GPUCommandEncoder, focus: readonly [number, number], now: number, real: number, budget?: number, timestampWrites?: GPURenderPassTimestampWrites): boolean {
    const jobs = this.marks.jobs(focus[0], focus[1], now, budget, undefined, MAX_STROKES, real), d = this.device;
    for (const c of this.marks.takeChanges()) d.queue.writeTexture({ texture: this.index, origin: [c.ix, c.iz] }, new Uint8Array([c.slot + 1, c.tag]), {}, [1, 1]);
    this.stats.squares = this.marks.stats.squares; this.stats.strokes = 0; if (!jobs.length) return false;
    const T = this.texels + BORDER * 2, A = this.data; let n = 0; const runs: [number, number][] = [];
    for (const j of jobs) {
      const first = n, sx = (j.slot % SLOTS_SIDE) * T, sy = Math.floor(j.slot / SLOTS_SIDE) * T, ox = j.cx * SQUARE, oz = j.cz * SQUARE;
      for (const { s, scale } of j.strokes) { A.set([s.ax - ox, s.az - oz, s.bx - ox, s.bz - oz, s.half, s.wall, s.depth * scale, s.rim * scale, sx, sy, ox, oz, s.kind, s.phase, Math.min(0.012, s.depth * 0.18) * scale, 0], n++ * STROKE_FLOATS); }
      runs.push([first, n - first]);
    }
    if (n) d.queue.writeBuffer(this.strokes, 0, A, 0, n * STROKE_FLOATS); this.stats.strokes = n;
    const p = enc.beginRenderPass({ label: 'ground-marks', colorAttachments: [{ view: this.view, loadOp: 'load', storeOp: 'store' }], timestampWrites }); p.setBindGroup(0, this.group); p.setVertexBuffer(0, this.strokes);
    jobs.forEach((j, i) => {
      p.setScissorRect((j.slot % SLOTS_SIDE) * T, Math.floor(j.slot / SLOTS_SIDE) * T, T, T);
      if (j.keep < 1) { p.setPipeline(this.wipePipe); p.setBlendConstant([j.keep, j.keep, j.keep, j.keep]); p.draw(3); }
      if (runs[i][1]) { p.setPipeline(this.strokePipe); p.draw(4, runs[i][1], 0, runs[i][0]); }
    });
    p.end(); return true;
  }

  /** the depth the card holds at the texel nearest each (x, z), read back: for checks only, a game asks its marks */
  async read(points: [number, number][]): Promise<(number | null)[]> {
    const T = this.texels, side = this.side, row = Math.ceil(side * 4 / 256) * 256, b = this.device.createBuffer({ size: row * side, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = this.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: this.sheet }, { buffer: b, bytesPerRow: row }, [side, side]); this.device.queue.submit([enc.finish()]); await b.mapAsync(GPUMapMode.READ); const h = new Uint16Array(b.getMappedRange());
    const out = points.map(([x, z]) => { const cx = Math.floor(x / SQUARE), cz = Math.floor(z / SQUARE), slot = this.marks.slotOf(cx, cz); if (slot < 0) return null;
      const u = (slot % SLOTS_SIDE) * (T + BORDER * 2) + BORDER + Math.floor((x / SQUARE - cx) * T), v = Math.floor(slot / SLOTS_SIDE) * (T + BORDER * 2) + BORDER + Math.floor((z / SQUARE - cz) * T), k = h[v * row / 2 + u * 2], e = (k >> 10) & 31; return e ? 2 ** (e - 15) * (1 + (k & 1023) / 1024) : 2 ** -14 * (k & 1023) / 1024; });
    b.destroy(); return out;
  }
  dispose(): void { this.sheet.destroy(); this.index.destroy(); this.strokes.destroy(); }
}
