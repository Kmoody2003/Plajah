// playkit/world/ground/threeLayer.ts
//
// Playkit ground inside a three.js scene, over the terrain the scene already has. The marks, the tiles and the land window are ours and live on the renderer's
// own device; the surface is a node material, so the scene's sun, cascaded shadows, sky, fog and post effects apply to it like to anything else.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, dFdx, dFdy, float, Fn, positionWorld, sampler, texture, uniform, vec4, wgsl, wgslFn } from 'three/tsl';
import { mipsOf, TILE_TEXELS } from './bake';
import { loadTiles } from './tiles';
import { CUT, deepest, FADE, layerPixel, layerVertex, layerWgsl, SNOW_DEPTH, type LayerGround } from './layerShaders';
import { LandWindow, STEP, WINDOW, type GroundUnder } from './landWindow';
import { GroundMarks, MarkKind } from './marks';
import { MarkSheet } from './sheet';
import { DIRT, MUD, SNOW, type GroundRecipe, type GroundTier } from './recipes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SNAP = 0.48, REACH = 1.92, RINGS = 5;

/** rings of ever wider cells round the middle, each twice the last; every corner knows where it slides to meet the next ring */
export function ringGrid(cell: number): THREE.BufferGeometry {
  const half = Math.round(REACH / cell), corner: number[] = [], ring: number[] = [], index: number[] = [];
  for (let r = 0; r < RINGS; r++) {
    const s = cell * 2 ** r, first = corner.length / 4, side = half * 2 + 1, at = new Int32Array(side * side).fill(-1), last = r === RINGS - 1;
    const id = (i: number, j: number): number => { const k = j * side + i; if (at[k] < 0) { at[k] = first + (corner.length / 4 - first); const g = i - half, h = j - half, odd = last ? 0 : 1; corner.push(g * s, h * s, (Math.abs(g) % 2) * s * odd, (Math.abs(h) % 2) * s * odd); ring.push(half * s, s); } return at[k]; };
    for (let j = 0; j < side - 1; j++) for (let i = 0; i < side - 1; i++) {
      if (r && i >= half / 2 && i < half * 1.5 && j >= half / 2 && j < half * 1.5) continue;
      if (Math.hypot(i + 0.5 - half, j + 0.5 - half) * s > FADE[1] + 1.5) continue;
      const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1); if ((i + j) % 2) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b);
    }
  }
  const g = new THREE.BufferGeometry(), n = corner.length / 4, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = corner[i * 4]; pos[i * 3 + 2] = corner[i * 4 + 1]; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 4)); g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 2)); g.setIndex(index); return g;
}

export interface GroundWeather { wet: number; rain: number; snow: number; snowing: number }
export interface GroundLayerOptions {
  tier: GroundTier;
  under: GroundUnder;
  /** the grounds of this game; GroundUnder's last number picks one. Left out: one, dirt that rain turns to mud */
  grounds?: readonly LayerGround[];
  /** false: this game never has snow, and its tiles are not loaded */
  snow?: boolean;
  /** ask `under` only every n-th 25 cm (LandWindow) */
  every?: number;
  /** the folder the tiles are in (scripts/games/bakeGround.ts) */
  tiles: string;
  /** colour (linear) of bare earth, so near and far ground match; already darkened by rain. `own`: the seventh number of GroundUnder */
  earthColor: (own: N) => N;
  /** the host's own hook, e.g. for screen-space reflections or bounced light: how mirror-like, and roughness */
  finish?: (material: THREE.MeshStandardNodeMaterial, mirror: N, rough: N) => void;
}

export class GroundLayer {
  readonly mesh: THREE.Mesh; readonly marks = new GroundMarks(240); readonly sheet: MarkSheet; readonly land: LandWindow;
  /** the ways through: player x, z, seconds, how much shows; wet, snow cover, rain, - ; sun along the ground x, z, its climb, its strength */
  readonly focus = uniform(new THREE.Vector4(0, 0, 0, 0)); readonly sky = uniform(new THREE.Vector4()); readonly sun = uniform(new THREE.Vector4(1, 0, 1, 0));
  /** marks age by this clock: fast while snow falls, slowly on a still day */
  clock = 0;
  /** false: hidden */
  on = true;
  /** 0..1, climbing once the card has really drawn it: a host that builds shaders in the background shows its own ground until then, and only then may give way */
  settled = 0; private seen = false;
  readonly stats = { triangles: 0, bytes: 0, cpuMs: 0 };
  private middle = uniform(new THREE.Vector2()); private skin: GPUTexture; private filled = false; private device: GPUDevice; private seconds = 0;

  /** null when the renderer is not running on WebGPU */
  static async create(renderer: THREE.WebGPURenderer, o: GroundLayerOptions): Promise<GroundLayer | null> {
    const device = (renderer as N).backend?.device as GPUDevice | undefined; if (!device || !(renderer as N).backend.isWebGPUBackend) return null;
    const grounds = o.grounds ?? [{ dry: DIRT, wet: MUD }], kinds = [...new Set([...(o.snow === false ? [] : [SNOW]), ...grounds.flatMap((g) => [g.dry, g.wet ?? g.dry])])];
    return new GroundLayer(device, o, grounds, kinds, await loadTiles(o.tiles, kinds.map((k) => k.key)));
  }

  private constructor(device: GPUDevice, o: GroundLayerOptions, readonly grounds: readonly LayerGround[], KINDS: readonly GroundRecipe[], tiles: Awaited<ReturnType<typeof loadTiles>>) {
    const t = o.tier; this.device = device; this.sheet = new MarkSheet(device, this.marks, t.markTexels); this.land = new LandWindow(device, o.under, o.every);
    const levels = Math.log2(TILE_TEXELS) + 1;
    this.skin = device.createTexture({ label: 'ground-skin', size: [TILE_TEXELS, TILE_TEXELS, KINDS.length * 2], format: 'rgba8snorm', mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    void (async () => { for (let i = 0; i < KINDS.length; i++) for (const [j, s] of [tiles[i].large, tiles[i].small].entries()) {
      mipsOf(s).forEach((m, l) => device.queue.writeTexture({ texture: this.skin, mipLevel: l, origin: [0, 0, i * 2 + j] }, m.bytes, { bytesPerRow: m.size * 4 }, [m.size, m.size])); await new Promise((r) => setTimeout(r, 0)); } this.filled = true; })();
    const give = (g: GPUTexture, wrap: THREE.Wrapping, layers = 1): THREE.Texture => { const x = new THREE.ExternalTexture(g as N); x.image = { width: g.width, height: g.height, depth: layers } as N; if (layers > 1) (x as N).isArrayTexture = true;
      x.wrapS = x.wrapT = wrap; x.magFilter = THREE.LinearFilter; x.minFilter = layers > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; x.anisotropy = layers > 1 && t.key !== 'low' ? 4 : 1; x.generateMipmaps = false; return x; };
    const shape = give(this.land.shape, THREE.RepeatWrapping), cover = give(this.land.cover, THREE.RepeatWrapping), skin = give(this.skin, THREE.RepeatWrapping, KINDS.length * 2), index = give(this.sheet.index, THREE.ClampToEdgeWrapping), sheet = give(this.sheet.sheet, THREE.ClampToEdgeWrapping);
    const all = { shape: texture(shape), cover: texture(cover), coverS: sampler(cover), skin: texture(skin), skinS: sampler(skin), index: texture(index), sheet: texture(sheet), sheetS: sampler(sheet) };
    const shared = wgsl(layerWgsl(KINDS, tiles, t, grounds)), corner = wgslFn(layerVertex(t), [shared] as N), pixel = wgslFn(layerPixel(t), [shared] as N), own = wgslFn('fn groundOwn(at: vec3f, shape: texture_2d<f32>) -> f32 { return gOwn(at, shape); }', [shared] as N);
    const m = new THREE.MeshStandardNodeMaterial(); m.name = 'playkit-ground';
    m.positionNode = (corner as N)({ corner: attribute('corner', 'vec4'), ring: attribute('ring', 'vec2'), middle: this.middle, focus: this.focus, sky: this.sky, ...all });
    const at: N = positionWorld, out: N = (pixel as N)({ at, eye: cameraPosition, dx: dFdx(at.xz), dy: dFdy(at.xz), focus: this.focus, sky: this.sky, sun: this.sun, earthColor: o.earthColor((own as N)({ at, shape: all.shape })), ...all }).toVar();
    m.colorNode = vec4(out.element(0).xyz, out.element(3).x); m.alphaTest = 0.5; m.roughnessNode = out.element(0).w; m.metalnessNode = float(0);
    m.normalNode = cameraViewMatrix.mul(vec4(out.element(1).xyz, 0)).xyz.normalize(); m.aoNode = out.element(1).w;
    if (t.shadeSteps) (m as N).receivedShadowNode = Fn(([shadow]: N) => shadow.mul(out.element(2).x));
    o.finish?.(m, out.element(2).y.mul(0.92), m.roughnessNode);
    this.mesh = new THREE.Mesh(ringGrid(t.shape ? { high: 0.02, mid: 0.06, phone: 0.12, low: 0.24 }[t.key] : 0.24), m); this.mesh.name = 'playkit-ground'; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    let calls = 0; const drawn = (r: N): number => r.info?.render?.drawCalls ?? 0;   // counted up only by a real draw
    this.mesh.onBeforeRender = (r) => { calls = drawn(r); }; this.mesh.onAfterRender = (r) => { if (drawn(r) > calls) this.seen = true; };
    this.mesh.renderOrder = -1;                                                  // first, so the terrain hidden under it is never shaded
    this.stats.triangles = this.mesh.geometry.index!.count / 3; this.stats.bytes = this.sheet.bytes + 2 * 256 * 256 * 8 + KINDS.length * 2 * TILE_TEXELS * TILE_TEXELS * 4 * 4 / 3;
  }

  /** a foot, a hoof, a wheel or a fallen body, already as deep as it should be */
  press(kind: MarkKind, ax: number, az: number, bx: number, bz: number, half: number, depth: number, wall: number, rim: number, phase = 0): void {
    this.marks.stroke({ ax, az, bx, bz, half, depth, rim: depth * rim, wall: Math.min(wall, Math.max(0.012, depth * 0.5)), kind, phase, born: this.clock });
  }
  /** how deep a walking adult sinks here: snow over one of the grounds */
  softness(earth: number, open: number, w: GroundWeather, ground = 0): { depth: number; wall: number; rim: number } {
    const snow = w.snow * open, k = Math.min(1, Math.max(0, (w.wet - 0.3) / 0.45)), mud = k * k * (3 - 2 * k);
    if (snow > 0.12) return { depth: Math.min(SNOW.sink, 0.01 + snow * SNOW_DEPTH), wall: SNOW.wall, rim: SNOW.rim };
    const { dry, wet = dry } = this.grounds[ground] ?? this.grounds[0]; return { depth: earth * (dry.sink + (wet.sink - dry.sink) * mud), wall: dry.wall + (wet.wall - dry.wall) * mud, rim: dry.rim + (wet.rim - dry.rim) * mud };
  }

  /** once a frame before the scene is drawn. `sun`: towards it */
  update(dt: number, x: number, z: number, w: GroundWeather, sun: THREE.Vector3, sunShare = 1): void {
    const t0 = performance.now(); this.seconds += dt; this.clock += dt * (0.25 + w.snowing * 2 + w.rain * 0.9);
    this.land.update(x, z, dt); this.middle.value.set(Math.round(x / SNAP) * SNAP, Math.round(z / SNAP) * SNAP);
    this.focus.value.set(x, z, this.seconds % 1000, this.filled ? this.land.ready : 0); this.sky.value.set(w.wet, w.snow, w.rain, 0);
    // nothing soft within reach (a city street): nothing is drawn. Torn ground needs marks to show
    const c = this.land.count; let any = w.snow > 0.01 && c[8] > 0; for (let i = 0; i < this.grounds.length && !any; i++) any = c[i + 1] > 0 && (!this.grounds[i].torn || this.marks.near(x, z, 32)); this.mesh.visible = this.on && any && this.focus.value.w > 0;
    if (this.seen) this.settled = Math.min(1, this.settled + dt * 4);
    const l = Math.hypot(sun.x, sun.z) || 1; this.sun.value.set(sun.x / l, sun.z / l, Math.max(0.05, sun.y / l), sun.y > 0.02 ? sunShare : 0);
    const enc = this.device.createCommandEncoder(); if (this.sheet.draw(enc, [x, z], this.clock, this.seconds, 24)) this.device.queue.submit([enc.finish()]);
    this.stats.cpuMs += (performance.now() - t0 - this.stats.cpuMs) * 0.05;
  }
  dispose(): void { this.sheet.dispose(); this.land.dispose(); this.skin.destroy(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
export { CUT, deepest, FADE };
export type { LayerGround };
