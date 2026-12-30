// playkit/world/ground/renderer.ts
//
// Draws the ground into any open WebGPU pass: a fixed set of rings of ever larger cells round the viewer, shaped by the terrain, a recipe's relief and the
// marks of feet and tyres. Work a frame does not grow with the world. No three.js here, and nothing about any one game.
//
//   marks()   the strokes made since the last frame go into the sheet (a small pass, skipped when nothing changed)
//   draw()    one indexed draw a ring
import { bakeGround, half, LARGE, mipsOf, sampleHeight, TILE_TEXELS, type BakedGround } from './bake';
import { BORDER, GroundMarks, SLOTS_SIDE, MarkKind, type Stroke } from './marks';
import { MarkSheet } from './sheet';
import type { GroundRecipe, GroundTier } from './recipes';
import { GROUND_WGSL } from './shaders';

/** the terrain under it all: heights on a square grid, and 0..1 how much of the second ground lies there */
export interface GroundLand { x: number; z: number; step: number; size: number; height: Float32Array; second: Float32Array }
export interface GroundView { viewProj: Float32Array; focus: [number, number]; wet: number; view?: number }
export interface GroundTouchdown { height: number; ground: GroundRecipe; press: number; water: number; grip: number }

export const FRAME_BYTES = (16 * 3 + 4 * 7 + 12 * 4) * 4;
/** a ring is cut into this many blocks a side; blocks out of view are not drawn */
const BLOCKS = 8;
const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** metres each ground lies above the terrain: snow lies on the earth */
const LIFT = [0.05, -0.03];

export class PlayGround {
  readonly marks: GroundMarks;
  readonly baked: [BakedGround, BakedGround];
  private pipe: GPURenderPipeline; private latePipe: GPURenderPipeline | null = null; private lateLayout: GPUBindGroupLayout | null = null; private lateGroup: GPUBindGroup | null = null; private group: GPUBindGroup;
  readonly sheet: MarkSheet;
  private grid: GPUBuffer; private spans: { first: number; count: number }[][] = []; private planes = new Float32Array(16); private seen: [number, number, number][] = [];
  private rings = new Float32Array(48); private wet = 1;
  readonly stats = { triangles: 0, squares: 0, strokes: 0, bytes: 0 };

  constructor(readonly device: GPUDevice, readonly tier: GroundTier, readonly recipes: [GroundRecipe, GroundRecipe], readonly land: GroundLand,
    readonly o: { frameLayout: GPUBindGroupLayout; color: GPUTextureFormat; depth: GPUTextureFormat; samples: number; life?: number }) {
    const d = device; this.marks = new GroundMarks(o.life); const first = bakeGround(recipes[0]); this.baked = [first, recipes[1] === recipes[0] ? first : bakeGround(recipes[1])];
    const T = GPUTextureUsage, tex = (label: string, size: GPUExtent3DStrict, format: GPUTextureFormat, mips = 1, usage = 0): GPUTexture => d.createTexture({ label, size, format, mipLevelCount: mips, usage: T.TEXTURE_BINDING | T.COPY_DST | usage });
    // the baked tiles
    const mips = Math.log2(TILE_TEXELS) + 1, relief = tex('ground-relief', [TILE_TEXELS, TILE_TEXELS, 2], 'r16float', mips), skin = tex('ground-skin', [TILE_TEXELS, TILE_TEXELS, 4], 'rgba8snorm', mips);
    this.baked.forEach((b, i) => [b.large, b.small].forEach((s, j) => mipsOf(s).forEach((m, level) => {
      d.queue.writeTexture({ texture: skin, mipLevel: level, origin: [0, 0, i * 2 + j] }, m.bytes as Int8Array<ArrayBuffer>, { bytesPerRow: m.size * 4 }, [m.size, m.size]);
      if (j === 0) { const h = new Uint16Array(m.size * m.size); for (let k = 0; k < h.length; k++) h[k] = half(m.height[k]); d.queue.writeTexture({ texture: relief, mipLevel: level, origin: [0, 0, i] }, h, { bytesPerRow: m.size * 2 }, [m.size, m.size]); }
    })));
    // the terrain
    const n = land.size, high = tex('ground-land', [n, n], 'r32float'), slope = tex('ground-slope', [n, n], 'rgba16float'), sl = new Uint16Array(n * n * 4);
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
      const xl = Math.max(0, x - 1), xr = Math.min(n - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(n - 1, y + 1);
      sl[i * 4] = half((land.height[y * n + xr] - land.height[y * n + xl]) / ((xr - xl) * land.step)); sl[i * 4 + 1] = half((land.height[yd * n + x] - land.height[yu * n + x]) / ((yd - yu) * land.step)); sl[i * 4 + 2] = half(land.second[i]);
    }
    d.queue.writeTexture({ texture: high }, land.height as Float32Array<ArrayBuffer>, { bytesPerRow: n * 4 }, [n, n]); d.queue.writeTexture({ texture: slope }, sl, { bytesPerRow: n * 8 }, [n, n]);
    this.sheet = new MarkSheet(d, this.marks, tier.markTexels); const index = this.sheet.index, sheet = this.sheet.sheet;
    this.stats.bytes = this.sheet.bytes + TILE_TEXELS ** 2 * (4 / 3) * (2 * 2 + 4 * 4) + n * n * 12;

    const recipe = new Float32Array(40);
    recipes.forEach((r, i) => { const b = this.baked[i]; recipe.set([...r.low, b.large.half, ...r.high, b.large.steep, ...r.pressed, b.small.steep, r.rough, r.roughPressed, r.sparkle, r.soft, r.water ?? 0, r.water === null ? 0 : 1, LIFT[i], b.small.half], i * 20); });
    const rb = d.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(rb, 0, recipe);
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, tx = (binding: number, sampleType: GPUTextureSampleType, viewDimension: GPUTextureViewDimension = '2d'): GPUBindGroupLayoutEntry => ({ binding, visibility: VF, texture: { sampleType, viewDimension } });
    const layout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: VF, sampler: {} }, { binding: 2, visibility: VF, sampler: {} }, tx(3, 'unfilterable-float'), tx(4, 'float'), tx(5, 'float', '2d-array'), tx(6, 'float', '2d-array'), tx(7, 'unfilterable-float'), tx(8, 'float')] });
    const line = { magFilter: 'linear', minFilter: 'linear' } as const;
    this.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: rb } }, { binding: 1, resource: d.createSampler({ ...line, mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: tier.key === 'high' ? 8 : tier.key === 'mid' ? 4 : 2 }) },
      { binding: 2, resource: d.createSampler(line) }, ...[high, slope, relief, skin, index, sheet].map((t, i) => ({ binding: 3 + i, resource: t.createView(i === 2 || i === 3 ? { dimension: '2d-array' } : {}) }))] });
    const module = d.createShaderModule({ label: 'ground', code: GROUND_WGSL });
    this.pipe = d.createRenderPipeline({ label: 'ground', layout: d.createPipelineLayout({ bindGroupLayouts: [o.frameLayout, layout] }), vertex: { module, entryPoint: 'vs' }, ...(tier.late ? {} : { fragment: { module, entryPoint: 'fs', targets: [{ format: o.color }] } }),
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' }, depthStencil: { format: o.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: o.samples } });

    if (tier.late) {
      this.lateLayout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }] });
      this.latePipe = d.createRenderPipeline({ label: 'ground-late', layout: d.createPipelineLayout({ bindGroupLayouts: [o.frameLayout, layout, this.lateLayout] }), vertex: { module, entryPoint: 'whole' }, fragment: { module, entryPoint: 'late', targets: [{ format: o.color }] }, multisample: { count: o.samples } });
    }

    // one grid: whole for the innermost ring, and with the hole the next ring in leaves, which can sit one cell over either way
    const N = tier.cells, out: number[] = [], add = (hx: number, hz: number, hole: boolean): void => {
      const q = N / 4, w = N + 1, size = N / BLOCKS, blocks: { first: number; count: number }[] = [];
      for (let b = 0; b < BLOCKS * BLOCKS; b++) { const first = out.length, bx = (b % BLOCKS) * size, bz = Math.floor(b / BLOCKS) * size; for (let z = bz; z < bz + size; z++) for (let x = bx; x < bx + size; x++) { if (hole && x >= q + hx && x < q + hx + N / 2 && z >= q + hz && z < q + hz + N / 2) continue; const a = z * w + x; out.push(a, a + w + 1, a + 1, a, a + w, a + w + 1); } blocks.push({ first, count: out.length - first }); }
      this.spans.push(blocks);
    };
    add(0, 0, false); for (let i = 0; i < 4; i++) add(i & 1, i >> 1, true);
    this.grid = d.createBuffer({ size: out.length * 2, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(this.grid, 0, new Uint16Array(out)); this.stats.bytes += out.length * 2;

  }

  // ---- for the game

  private landAt(a: Float32Array, x: number, z: number): number {
    const l = this.land, u = clamp((x - l.x) / l.step - 0.5, 0, l.size - 1.001), v = clamp((z - l.z) / l.step - 0.5, 0, l.size - 1.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, o = j * l.size + i;
    return (a[o] * (1 - s) + a[o + 1] * s) * (1 - t) + (a[o + l.size] * (1 - s) + a[o + l.size + 1] * s) * t;
  }
  private reliefAt(i: 0 | 1, x: number, z: number): number {
    const k = smooth(0.38, 0.62, 0.5 + 0.25 * (Math.sin(x * 0.57 + Math.sin(z * 0.33) * 1.7) + Math.sin(z * 0.61 + Math.sin(x * 0.29) * 2.1))), b = this.baked[i].large;
    return sampleHeight(b, x, z) * (1 - k) + sampleHeight(b, (0.8 * x - 0.6 * z) * 0.83, (0.6 * x + 0.8 * z) * 0.83) * k;
  }
  /** everything a foot or wheel needs to know about a place, from the same sums the picture is made of */
  at(x: number, z: number, now: number): GroundTouchdown {
    const a = this.reliefAt(0, x, z), b = this.reliefAt(1, x, z), H = this.baked, w = smooth(0.36, 0.64, this.landAt(this.land.second, x, z) + (b / H[1].large.half - a / H[0].large.half) * 0.16);
    const m = this.marks.at(x, z, now), lift = LIFT[0] * (1 - w) + LIFT[1] * w, g = (a * (1 - w) + b * w) * (1 - 0.8 * clamp(m.press / 0.03)) + lift + m.height, r = this.recipes, ground = w > 0.5 ? r[1] : r[0];
    const level = (r[0].water ?? 0) * (1 - w) + (r[1].water ?? 0) * w + lift + 0.02 * Math.sin(x * 0.41 + 1) * Math.sin(z * 0.37) - (1 - this.wet) * 0.2 - (1 - smooth(0.75, 1, w)) * 0.12;
    const water = r[1].water !== null && w > 0.05 ? Math.max(0, level - g) : 0;
    return { height: this.landAt(this.land.height, x, z) + g, ground, press: m.press, water, grip: ground.grip - (ground.grip - ground.gripWet) * (ground.water === null ? 0 : this.wet) };
  }
  /** what the card holds, read back: for checks only, a game asks at() */
  drawnAt(points: [number, number][]): Promise<(number | null)[]> { return this.sheet.read(points); }
  /** the height something settles at when it bears down on a place with `pressure`: smooth along a path, whatever was pressed before */
  rest(x: number, z: number, pressure: number): number {
    const w = smooth(0.4, 0.6, this.landAt(this.land.second, x, z)), [r0, r1] = this.recipes;
    return this.landAt(this.land.height, x, z) + LIFT[0] * (1 - w) + LIFT[1] * w + 0.2 * (this.reliefAt(0, x, z) * (1 - w) + this.reliefAt(1, x, z) * w) - (r0.sink * (1 - w) + r1.sink * w) * pressure;
  }
  /** something heavy came down from a to b. `pressure` 1 = a walking adult's foot. Ground pressed before gives less */
  press(kind: MarkKind, ax: number, az: number, bx: number, bz: number, halfWidth: number, pressure: number, now: number, phase = 0): number {
    const x = (ax + bx) / 2, z = (az + bz) / 2, w = smooth(0.4, 0.6, this.landAt(this.land.second, x, z)), [r0, r1] = this.recipes, of = (k: 'sink' | 'rim' | 'wall'): number => r0[k] * (1 - w) + r1[k] * w, depth = of('sink') * pressure;
    const s: Stroke = { ax, az, bx, bz, half: halfWidth, depth, rim: depth * of('rim'), wall: of('wall'), kind, phase, born: now }; this.marks.stroke(s); return depth;
  }

  // ---- for the picture

  /** the ground's part of the frame's uniforms: rings, tier and terrain. `at` = float offset of `focus` */
  frame(v: GroundView, out: Float32Array, at: number): void {
    const t = this.tier, l = this.land; this.wet = v.wet;
    out.set([v.focus[0], v.focus[1], t.cells / 2, t.cell, t.shadeSteps, t.shape ? 1 : 0, v.wet, v.view ?? 0, t.markTexels, t.markTexels + BORDER * 2, (t.markTexels + BORDER * 2) * SLOTS_SIDE, 0, l.x, l.z, l.step, l.size], at);
    for (let i = 0; i < t.rings; i++) { const s = t.cell * 2 ** i; this.rings.set([Math.floor(v.focus[0] / (2 * s)) * 2 * s, Math.floor(v.focus[1] / (2 * s)) * 2 * s, s, 0], i * 4); }
    out.set(this.rings, at + 16);
    // the four sides of the view, as planes
    const m = v.viewProj; for (let i = 0; i < 4; i++) { const a = i >> 1, s = i & 1 ? -1 : 1, x = m[3] + s * m[a], y = m[7] + s * m[4 + a], z = m[11] + s * m[8 + a], w = m[15] + s * m[12 + a], l = Math.hypot(x, y, z); this.planes.set([x / l, y / l, z / l, w / l], i * 4); }
    this.look();
  }

  /** draw what was pressed since the last call. Returns false when there was nothing to do (no pass was opened) */
  drawMarks(enc: GPUCommandEncoder, focus: [number, number], now: number, budget?: number, timestampWrites?: GPURenderPassTimestampWrites): boolean {
    const did = this.sheet.draw(enc, focus, now, now, budget, timestampWrites); this.stats.squares = this.sheet.stats.squares; this.stats.strokes = this.sheet.stats.strokes; return did;
  }

  /** which blocks of which rings can be seen; blocks that follow each other in the index become one draw */
  private look(): void {
    const R = this.rings, t = this.tier, P = this.planes, half = t.cells / 2, size = t.cells / BLOCKS; this.seen = []; let tri = 0;
    for (let i = 0; i < t.rings; i++) {
      const s = R[i * 4 + 2]; let span = this.spans[0];
      if (i) { const hx = Math.round((R[i * 4 - 4] - R[i * 4]) / s), hz = Math.round((R[i * 4 - 3] - R[i * 4 + 1]) / s); span = this.spans[1 + hx + hz * 2]; }
      let first = -1, count = 0; const rad = size * s * 0.5 + s;                    // a cell more: corners slide towards the next ring's
      for (let b = 0; b < BLOCKS * BLOCKS; b++) {
        const c = span[b]; let see = c.count > 0;
        if (see) {
          const x = R[i * 4] + ((b % BLOCKS + 0.5) * size - half) * s, z = R[i * 4 + 1] + ((Math.floor(b / BLOCKS) + 0.5) * size - half) * s, y = this.landAt(this.land.height, x, z), tall = 0.35 + rad * 0.6;
          for (let k = 0; k < 16 && see; k += 4) see = P[k] * x + P[k + 1] * y + P[k + 2] * z + P[k + 3] + Math.abs(P[k]) * rad + Math.abs(P[k + 1]) * tall + Math.abs(P[k + 2]) * rad > 0;
        }
        if (see) { if (count && first + count === c.first) count += c.count; else { if (count) this.seen.push([i, first, count]); first = c.first; count = c.count; } tri += c.count / 3; }
      }
      if (count) this.seen.push([i, first, count]);
    }
    this.stats.triangles = tri;
  }

  /** tier.late: shade what draw() laid down, in a pass without a depth attachment. `depth` is the (multisampled) depth it was laid in */
  shade(p: GPURenderPassEncoder, depth: GPUTextureView): void {
    if (!this.latePipe) return; if (depth !== this.lateOf) { this.lateOf = depth; this.lateGroup = this.device.createBindGroup({ layout: this.lateLayout!, entries: [{ binding: 0, resource: depth }] }); }
    p.setPipeline(this.latePipe); p.setBindGroup(1, this.group); p.setBindGroup(2, this.lateGroup); p.draw(3);
  }
  private lateOf: GPUTextureView | null = null;

  /** group 0 (the frame) is the caller's. With tier.late this pass needs depth only, and shade() follows */
  draw(p: GPURenderPassEncoder): void {
    p.setPipeline(this.pipe); p.setBindGroup(1, this.group); p.setIndexBuffer(this.grid, 'uint16');
    for (const [ring, first, count] of this.seen) p.drawIndexed(count, 1, first, 0, ring);
  }
}
export { LARGE, MarkKind };
