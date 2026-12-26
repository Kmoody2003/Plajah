// playkit/world/pjworld/threeHost.ts
//
// Puts a PJWorld inside a three.js WebGPU scene: same device, same depth buffer, same shadow map, same final image. This is the ONLY file of
// the Plajah world renderer that knows three.js.
//
// How: a one-triangle stand-in mesh sits in the scene. three calls its onAfterRender while its render pass is still open, in every pass that draws the
// scene (main view, shadows, reflections), and the world is drawn into that pass. It reads three r184 internals (_currentRenderContext and the
// backend's currentPass / currentSets); check them again when three is upgraded.
import * as THREE from 'three/webgpu';
import { bakeSkyReflections } from '../../render/skyReflections';
import { LampLists } from './lampLists';
import { MAX_POINTS, type PJRenderView, type PJWorldRenderer, type PJTarget, type PJLayer, type PJScene } from './renderer';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface PJThreeHost {
  object: THREE.Object3D;
  /** 0 by day, 1 at night; wet and overcast 0..1 */
  atmosphere: { night: number; wet: number; overcast: number; sunTint?: [number, number, number] };
  /** a level of detail is good enough when its error is under this many pixels */
  maxErrorPx: number;
  /** draws issued since the last reset */
  stats: { draws: number; views: number };
  /** distance limits from the player's eye (not the pass's own camera): how far the world is drawn and how far it casts shadows; 0 = any distance */
  range: { eye: { x: number; y: number; z: number }; view: number; shadow: number } | null;
  /** bounce light and the player's headlights for the mesh surfaces; the game refreshes the numbers it put here */
  gi: PJScene['gi'];
  headlight: PJScene['headlight'];
  nightLight?: PJScene['nightLight'];
  /** the game's other lights: an ambient light, and point lights without shadows (read each frame; the first 12 that are lit) */
  ambient?: THREE.AmbientLight;
  points?: THREE.PointLight[];
  /** numbers for the game's own haze (PJRendererOptions.air), which then stands in for scene.fog */
  air?: ArrayLike<number>;
  /** scene.environment prepared for this renderer when the game gives three a plain sky photo: call `prepareEnvironment` outside a frame */
  prepareEnvironment(sky: THREE.Texture): void;
}

/**
 * Two ways to shade less for the same picture, for every host that joins.
 *   lists  at night each 16-pixel square of the picture gets its own short list of lamps (lampLists.ts, from viewing directions: no geometry drawn)
 *   depth  the depth of all hosts goes into three's open pass before any of their surfaces, so only what is in front is shaded. It draws the geometry
 *          twice: worth it for few triangles and dear surfaces, a loss in a dense city (docs/PLAJAH_RENDERER.md), so off unless asked for
 * The lists are made in a command buffer submitted while three is still recording its frame: the card runs it before three's.
 */
export class PJLeanShading {
  lists = true; depth = false;
  /** since the start: views with depth first, lists made */
  readonly stats = { views: 0, lists: 0 };
  private members: Member[] = [];
  private views = new WeakMap<object, { width: number; height: number; lists: LampLists }>();
  private done: { pass: GPURenderPassEncoder; hosts: Set<Member>; lamps?: GPUTexture; night?: GPUBuffer } | null = null;
  constructor(private device: GPUDevice) {}
  join(host: PJThreeHost): void { const m = memberOf.get(host); if (!m) throw new Error('PJLeanShading: not a host'); if (m.group === this) return; m.group = this; this.members.push(m); }

  /** called by each host as three reaches it. hosts: those whose culling and depth are done for this view; lamps: the lists, for hosts lit by `night` */
  begin(me: Member, pass: GPURenderPassEncoder, ctx: AnyObj, camera: THREE.Camera, scene: THREE.Object3D, target: PJTarget): PJLeanShading['done'] {
    if (!this.lists && !this.depth) return null;
    if (this.done?.pass === pass) return this.done;
    // ctx.viewport is also true for any view that is not the window's size (a lowered drawing size), so look at the numbers themselves
    const box = ctx.viewport ? ctx.viewportValue as THREE.Vector4 : null, width = box ? box.width : ctx.width as number, height = box ? box.height : ctx.height as number, P = camera.projectionMatrix.elements;
    if (!(width * height > 200_000) || P[15] !== 0) return null;                   // small views (probes, thumbnails) and flat cameras: not worth it
    const shown = (o: THREE.Object3D): boolean => { if (!o.layers.test(camera.layers)) return false; let p: THREE.Object3D | null = o; for (; p; p = p.parent) { if (!p.visible) return false; if (p === scene) return true; } return false; };
    const all = this.members.filter((m) => m === me || shown(m.host.object)), hosts = this.depth ? all : [], night = all.find((m) => m.host.nightLight)?.host.nightLight;
    let lamps: GPUTexture | undefined;
    if (this.lists && night && (!box || (box.x === 0 && box.y === 0))) {
      let v = this.views.get(camera);
      if (!v || v.width !== width || v.height !== height) { v?.lists.dispose(); this.views.set(camera, v = { width, height, lists: new LampLists(this.device, width, height, 'directions') }); }
      const enc = this.device.createCommandEncoder({ label: 'pjworld-lamps' }), e = camera.matrixWorld.elements;
      v.lists.run(enc, { axes: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], camera: [e[12], e[13], e[14]] }, null, night, P); this.device.queue.submit([enc.finish()]);
      lamps = v.lists.texture; this.stats.lists++;
    }
    for (const m of hosts) m.cull(camera, ctx.height as number);
    for (const m of hosts) m.world.drawDepth(pass, camera, target.depthFormat, target.samples, false, target.colorFormats);
    if (hosts.length) this.stats.views++;
    return this.done = { pass, hosts: new Set(hosts), lamps, night };
  }
}
interface Member { host: PJThreeHost; world: PJWorldRenderer; group: PJLeanShading | null; cull(camera: THREE.Camera, height: number): PJRenderView }
const memberOf = new WeakMap<PJThreeHost, Member>();

export function gpuDevice(renderer: THREE.WebGPURenderer): GPUDevice {
  const b = renderer.backend as unknown as AnyObj;
  if (!b.isWebGPUBackend || !b.device) throw new Error('PJWorld needs an initialised WebGPU backend');
  return b.device as GPUDevice;
}

export function hostPJWorld(rendererIn: THREE.WebGPURenderer, world: PJWorldRenderer, lights: { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight }): PJThreeHost {
  const renderer = rendererIn as unknown as AnyObj, backend = renderer.backend as AnyObj;
  if (renderer.logarithmicDepthBuffer) throw new Error('PJWorld: logarithmic depth is not supported');
  const reversed = !!renderer.reversedDepthBuffer;
  if (reversed !== world.reversedDepth) throw new Error(`PJWorld: the game's depth is ${reversed ? '' : 'not '}reversed; make the PJWorldRenderer with reversedDepth: ${reversed}`);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial());
  mesh.name = 'pjworld'; mesh.frustumCulled = false; mesh.castShadow = true;
  mesh.renderOrder = 1e6;            // last of the opaque objects: three has rendered this frame's shadow map by then
  const host: PJThreeHost = { object: mesh, atmosphere: { night: 0, wet: 0, overcast: 0 }, maxErrorPx: 1, stats: { draws: 0, views: 0 }, range: null, gi: undefined, headlight: undefined,
    prepareEnvironment(sky) {
      if (skies.has(sky) || (sky as AnyObj).isPMREMTexture) return;
      skies.set(sky, bakeSkyReflections(rendererIn, sky));
    } };
  const skies = new WeakMap<THREE.Texture, THREE.Texture>(), turn4 = new THREE.Matrix4(), turn3 = new Float32Array(9);
  // three's names for the pictures a frame's MRT asks for (playkit/render/unifiedPost.ts: output, normal, metalrough, velocity)
  const LAYER: Record<string, PJLayer> = { output: 'color', normal: 'normal', metalrough: 'metalRough', velocity: 'velocity' };
  // per camera: world to clip without the anti-aliasing jitter, this frame and the last (three's velocity uses the unjittered projection too)
  const motion = new WeakMap<object, { frame: number; now: Float32Array; prev: Float32Array }>(), steady = new THREE.Matrix4();
  const vp = new THREE.Matrix4(), eye = new THREE.Vector3(), dir = new THREE.Vector3(), a = new THREE.Vector3(), a2 = new THREE.Vector3(), size = new THREE.Vector2(), axes = new Float32Array(9);

  // three's materialEnvRotation: the turn's transpose
  const turnOf = (r: THREE.Euler): Float32Array => { const e = turn4.makeRotationFromEuler(r).transpose().elements; for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) turn3[c * 3 + i] = e[c * 4 + i]; return turn3; };
  // scene.environment when it is already a prefiltered map (PMREMGenerator's output); three converts other kinds itself, inside its own nodes
  const environmentOf = (scene: THREE.Scene): PJScene['environment'] => {
    const given = scene.environment as (THREE.Texture & { isPMREMTexture?: boolean }) | null, t = given && (skies.get(given) as typeof given ?? given), k = scene.environmentIntensity;
    if (!t || !t.isPMREMTexture || !(k > 0)) return undefined;
    const g = backend.get(t).texture as GPUTexture | undefined;
    return g && g.dimension === '2d' && g.height >= 64 ? { map: g, intensity: k, turn: turnOf(scene.environmentRotation) } : undefined;
  };
  /** everything the renderer needs to know about a view, and the culling for it */
  const cullFor = (camera: THREE.Camera, height: number, shadow: boolean): PJRenderView => {
    const ortho = (camera as unknown as AnyObj).isOrthographicCamera === true;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = camera.matrixWorld.elements; for (let i = 0; i < 9; i++) axes[i] = e[Math.floor(i / 3) * 4 + i % 3];
    eye.setFromMatrixPosition(camera.matrixWorld); dir.set(-e[8], -e[9], -e[10]).normalize();
    let mo: { now: Float32Array; prev: Float32Array } | undefined;
    if (!shadow) {
      // a jittered projection differs from the camera's own only in its off-centre terms (elements 8 and 9 for a perspective camera, 12 and 13 for an
      // orthographic one): take them out. A camera that is off-centre by design keeps a constant offset in both frames, which cancels in the difference.
      steady.copy(camera.projectionMatrix); const pe = steady.elements; if (ortho) { pe[12] = 0; pe[13] = 0; } else { pe[8] = 0; pe[9] = 0; }
      steady.multiply(camera.matrixWorldInverse);
      const frame = (renderer.info?.frame ?? 0) as number; let m = motion.get(camera);
      if (!m) motion.set(camera, m = { frame, now: new Float32Array(steady.elements), prev: new Float32Array(steady.elements) });
      else if (m.frame !== frame) { m.prev.set(m.now); m.now.set(steady.elements); m.frame = frame; }
      else m.now.set(steady.elements);
      mo = m;
    }
    const rg = host.range;
    const v: PJRenderView = { range: rg ? { eye: [rg.eye.x, rg.eye.y, rg.eye.z], view: rg.view, shadow: rg.shadow } : undefined, motion: mo, viewProj: vp.elements, camera: [eye.x, eye.y, eye.z], direction: ortho ? [dir.x, dir.y, dir.z] : undefined, shadow, axes, pixelScale: camera.projectionMatrix.elements[5] * height / 2, maxErrorPx: host.maxErrorPx };
    world.cull(camera, v); return v;
  };
  const member: Member = { host, world, group: null, cull: (camera, height) => cullFor(camera, height, false) }; memberOf.set(host, member);
  mesh.onAfterRender = (_r, scene, camera) => {
    const ctx = renderer._currentRenderContext as AnyObj | null, data = ctx && backend.get(ctx) as AnyObj, pass = data?.currentPass as GPURenderPassEncoder | undefined;
    if (!ctx || !data || !pass) return;
    const shadow = (scene as unknown as AnyObj).overrideMaterial?.isShadowPassMaterial === true;
    if (!shadow && (scene as unknown as AnyObj).overrideMaterial) return;          // depth / normal prepasses: not supported yet
    renderer.getDrawingBufferSize(size);
    const height = ctx.height || size.y;
    const u = backend.utils as AnyObj, target: PJTarget = { colorFormats: u.getCurrentColorFormats(ctx) as GPUTextureFormat[], depthFormat: u.getCurrentDepthStencilFormat(ctx) as GPUTextureFormat, samples: u.getSampleCountRenderContext(ctx) as number,
      layers: shadow ? undefined : ((ctx.textures ?? []) as { name?: string }[]).map((t, i) => LAYER[t?.name ?? ''] ?? (i ? 'none' : 'color')) };
    // with depth first this view is already culled, with the other hosts, and only what is in front is shaded
    const first = shadow ? null : member.group?.begin(member, pass, ctx, camera, scene, target) ?? null;
    if (first?.hosts.has(member)) target.depthDone = true; else cullFor(camera, height, shadow);
    if (!shadow) {
      const { sun, hemi } = lights, col = (c: THREE.Color, k: number): [number, number, number] => [c.r * k, c.g * k, c.b * k], sh = sun.shadow as unknown as AnyObj;
      a.setFromMatrixPosition(sun.matrixWorld).sub(dir.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      const on = sun.castShadow && renderer.shadowMap.enabled, depthOf = (s: AnyObj | undefined): GPUTexture | undefined => (on && s?.map?.depthTexture ? backend.get(s.map.depthTexture).texture as GPUTexture | undefined : undefined);
      // the sun's shadow as cascades (three's CSMShadowNode, as playkit/render/csmShadows.ts sets it up): the first two cascade lights' maps. With
      // more than two, the rest are not read; with its cross-fade off, the blend between the two differs slightly from three's.
      const csm = sh.shadowNode as AnyObj | undefined, c0 = csm?.lights?.[0]?.shadow as AnyObj | undefined, c1 = csm?.lights?.[1]?.shadow as AnyObj | undefined;
      const m0 = depthOf(c0), m1 = depthOf(c1), cas = m0 && m1 && csm!.camera && csm!._cascades?.length >= 2 ? csm! : undefined;
      const map = cas ? m0 : depthOf(sh), near = cas ? c0! : sh, side = reversed ? -1 : 1, soft = renderer.shadowMap.type === THREE.PCFSoftShadowMap;   // reversed: three takes the bias away
      // an ambient light is the same light from above and below: three adds the two alike
      const am = host.ambient?.visible ? host.ambient : undefined, sky = col(hemi.color, hemi.visible ? hemi.intensity : 0), ground = col(hemi.groundColor, hemi.visible ? hemi.intensity : 0);
      if (am) for (const c of [sky, ground]) { c[0] += am.color.r * am.intensity; c[1] += am.color.g * am.intensity; c[2] += am.color.b * am.intensity; }
      const points: NonNullable<PJScene['points']> = [];
      for (const l of host.points ?? []) if (l.visible && l.intensity > 0 && points.length < MAX_POINTS) points.push({ position: a2.setFromMatrixPosition(l.matrixWorld).toArray(), color: col(l.color, l.intensity), distance: l.distance, decay: l.decay });
      world.setScene({
        sunDirection: [a.x, a.y, a.z], sunColor: col(sun.color, sun.visible ? sun.intensity : 0), sky, ground, points, air: host.air, ...host.atmosphere,
        environment: environmentOf(scene), gi: host.gi, headlight: host.headlight, nightLight: host.nightLight, lampLists: first && first.night === host.nightLight ? first.lamps : undefined,
        fog: !host.air && (scene.fog as THREE.Fog | null)?.isFog ? { color: (scene.fog as THREE.Fog).color.toArray(), near: (scene.fog as THREE.Fog).near, far: (scene.fog as THREE.Fog).far } : undefined,
        shadow: map && { map, matrix: near.matrix.elements, soft, bias: near.bias * side, normalBias: near.normalBias, radius: near.radius, intensity: near.intensity,
          far: cas && { map: m1!, matrix: c1!.matrix.elements, bias: c1!.bias * side, normalBias: c1!.normalBias, radius: c1!.radius, cameraNear: cas.camera.near, depth: Math.min(cas.maxFar, cas.camera.far),
            breaks: [cas._cascades[0].x, cas._cascades[0].y, cas._cascades[1].x, cas._cascades[1].y] } },
      });
    }
    host.stats.draws += world.draw(pass, camera, target, shadow); host.stats.views++;
    data.currentSets = { attributes: {}, bindingGroups: [], pipeline: null, index: null };   // three must bind its own state again
    // and set its pipeline again: it remembers the last one per pass, so the next object with the same pipeline (a second host's stand-in) would
    // otherwise be drawn with ours still set
    (backend.pipelineUtils as AnyObj | undefined)?._activePipelines?.delete(pass);
  };
  return host;
}
