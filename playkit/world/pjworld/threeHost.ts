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
import { packCloudShade, type CloudShadeState } from '../../render/cloudShade';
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
  /** since the start: views with depth first, lists made, batched cull submits */
  readonly stats = { views: 0, lists: 0, batches: 0 };
  private members: Member[] = [];
  private views = new WeakMap<object, { width: number; height: number; lists: LampLists }>();
  private done: { pass: GPURenderPassEncoder; culled: Set<Member>; depthHosts: Set<Member>; lamps?: GPUTexture; night?: GPUBuffer } | null = null;
  private readonly culledScratch = new Set<Member>();
  private readonly depthScratch = new Set<Member>();
  private readonly visibleScratch: Member[] = [];
  constructor(private device: GPUDevice) {}
  join(host: PJThreeHost): void { const m = memberOf.get(host); if (!m) throw new Error('PJLeanShading: not a host'); if (m.group === this) return; m.group = this; this.members.push(m); }

  /** called by each host as three reaches it. Batches all visible hosts' GPU culling (+ night lamp lists) into 1 command encoder & 1 queue.submit per pass. */
  begin(me: Member, pass: GPURenderPassEncoder, ctx: AnyObj, camera: THREE.Camera, scene: THREE.Object3D, target: PJTarget, shadow: boolean, height: number): PJLeanShading['done'] {
    if (this.done?.pass === pass) return this.done;
    const shown = (o: THREE.Object3D): boolean => {
      if (shadow && !o.castShadow) return false;
      if (!o.layers.test(camera.layers)) return false;
      let p: THREE.Object3D | null = o;
      for (; p; p = p.parent) { if (!p.visible) return false; if (p === scene) return true; }
      return false;
    };
    const all = this.visibleScratch; all.length = 0;
    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i];
      if (m === me || shown(m.host.object)) all.push(m);
    }
    const culled = this.culledScratch, depthHosts = this.depthScratch;
    culled.clear(); depthHosts.clear();

    // ctx.viewport is also true for any view that is not the window's size (a lowered drawing size), so look at the numbers themselves
    const box = ctx.viewport ? ctx.viewportValue as THREE.Vector4 : null, width = box ? box.width : ctx.width as number, viewH = box ? box.height : ctx.height as number, P = camera.projectionMatrix.elements;
    const bigPerspective = !shadow && width * viewH > 200_000 && P[15] === 0;
    let night: GPUBuffer | undefined;
    if (bigPerspective) {
      for (let i = 0; i < all.length; i++) if (all[i].host.nightLight) { night = all[i].host.nightLight; break; }
    }
    let lamps: GPUTexture | undefined;
    let enc: GPUCommandEncoder | null = null;
    if (bigPerspective && this.lists && night && (!box || (box.x === 0 && box.y === 0))) {
      let v = this.views.get(camera);
      if (!v || v.width !== width || v.height !== viewH) { v?.lists.dispose(); this.views.set(camera, v = { width, height: viewH, lists: new LampLists(this.device, width, viewH, 'directions') }); }
      enc = this.device.createCommandEncoder({ label: 'pjworld-pass-cull' });
      const e = camera.matrixWorld.elements;
      v.lists.run(enc, { axes: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], camera: [e[12], e[13], e[14]] }, null, night, P);
      lamps = v.lists.texture; this.stats.lists++;
    }
    let cpass: GPUComputePassEncoder | null = null;
    for (let i = 0; i < all.length; i++) {
      const m = all[i];
      if (m.world.activeArenas > 0) {
        if (!enc) enc = this.device.createCommandEncoder({ label: shadow ? 'pjworld-shadow-cull' : 'pjworld-pass-cull' });
        cpass = m.cullInto(enc, cpass, camera, height, shadow);
      }
      culled.add(m);
    }
    if (cpass) cpass.end();
    if (enc) { this.device.queue.submit([enc.finish()]); this.stats.batches++; }

    if (bigPerspective && this.depth) {
      for (let i = 0; i < all.length; i++) {
        const m = all[i];
        m.world.drawDepth(pass, camera, target.depthFormat, target.samples, false, target.colorFormats);
        depthHosts.add(m);
      }
      if (all.length) this.stats.views++;
    }
    return this.done = { pass, culled, depthHosts, lamps, night };
  }
}
interface Member { host: PJThreeHost; world: PJWorldRenderer; group: PJLeanShading | null; cullInto(enc: GPUCommandEncoder, pass: GPUComputePassEncoder | null, camera: THREE.Camera, height: number, shadow: boolean): GPUComputePassEncoder | null }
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
  const cloudPack = new Float32Array(8);   // clouds over the land: shadeSunWithClouds (render/cloudShadeTsl.ts) leaves its state on the sun
  const skies = new WeakMap<THREE.Texture, THREE.Texture>(), turn4 = new THREE.Matrix4(), turn3 = new Float32Array(9);
  // three's names for the pictures a frame's MRT asks for (playkit/render/unifiedPost.ts: output, normal, metalrough, velocity)
  const LAYER: Record<string, PJLayer> = { output: 'color', normal: 'normal', metalrough: 'metalRough', velocity: 'velocity' };
  // per camera: world to clip without the anti-aliasing jitter, this frame and the last (three's velocity uses the unjittered projection too)
  const motion = new WeakMap<object, { frame: number; now: Float32Array; prev: Float32Array }>(), steady = new THREE.Matrix4();
  const vp = new THREE.Matrix4(), eye = new THREE.Vector3(), dir = new THREE.Vector3(), a = new THREE.Vector3(), a2 = new THREE.Vector3(), size = new THREE.Vector2(), axes = new Float32Array(9);
  // reusable scratch containers to eliminate per-frame heap churn
  const camArr: [number, number, number] = [0, 0, 0], dirArr: [number, number, number] = [0, 0, 0], rangeEyeArr: [number, number, number] = [0, 0, 0];
  const rangeObj = { eye: rangeEyeArr, view: 0, shadow: 0 };
  const viewScratch: PJRenderView = { viewProj: vp.elements, camera: camArr, shadow: false, axes, pixelScale: 1, maxErrorPx: 1 };
  const sunDirArr: [number, number, number] = [0, 1, 0], sunColArr: [number, number, number] = [1, 1, 1];
  const skyArr: [number, number, number] = [0, 0, 0], groundArr: [number, number, number] = [0, 0, 0];
  const fogColArr: [number, number, number] = [0, 0, 0], breaksArr: [number, number, number, number] = [0, 0, 0, 0];
  const pointPool: { position: [number, number, number]; color: [number, number, number]; distance: number; decay: number }[] =
    Array.from({ length: MAX_POINTS }, () => ({ position: [0, 0, 0], color: [0, 0, 0], distance: 0, decay: 2 }));
  const pointsScratch: NonNullable<PJScene['points']> = [];
  const layersScratch: PJLayer[] = [];

  // three's materialEnvRotation: the turn's transpose
  const turnOf = (r: THREE.Euler): Float32Array => { const e = turn4.makeRotationFromEuler(r).transpose().elements; for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) turn3[c * 3 + i] = e[c * 4 + i]; return turn3; };
  // scene.environment when it is already a prefiltered map (PMREMGenerator's output); three converts other kinds itself, inside its own nodes
  const environmentOf = (scene: THREE.Scene): PJScene['environment'] => {
    const given = scene.environment as (THREE.Texture & { isPMREMTexture?: boolean }) | null, t = given && (skies.get(given) as typeof given ?? given), k = scene.environmentIntensity;
    if (!t || !t.isPMREMTexture || !(k > 0)) return undefined;
    const g = backend.get(t).texture as GPUTexture | undefined;
    return g && g.dimension === '2d' && g.height >= 64 ? { map: g, intensity: k, turn: turnOf(scene.environmentRotation) } : undefined;
  };
  /** pack PJRenderView for `camera` into reusable scratch state */
  const packView = (camera: THREE.Camera, height: number, shadow: boolean): PJRenderView => {
    const ortho = (camera as unknown as AnyObj).isOrthographicCamera === true;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = camera.matrixWorld.elements;
    axes[0] = e[0]; axes[1] = e[1]; axes[2] = e[2];
    axes[3] = e[4]; axes[4] = e[5]; axes[5] = e[6];
    axes[6] = e[8]; axes[7] = e[9]; axes[8] = e[10];
    eye.setFromMatrixPosition(camera.matrixWorld);
    camArr[0] = eye.x; camArr[1] = eye.y; camArr[2] = eye.z;
    if (ortho) { dir.set(-e[8], -e[9], -e[10]).normalize(); dirArr[0] = dir.x; dirArr[1] = dir.y; dirArr[2] = dir.z; }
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
    if (rg) { rangeEyeArr[0] = rg.eye.x; rangeEyeArr[1] = rg.eye.y; rangeEyeArr[2] = rg.eye.z; rangeObj.view = rg.view; rangeObj.shadow = rg.shadow; viewScratch.range = rangeObj; }
    else viewScratch.range = undefined;
    viewScratch.motion = mo;
    viewScratch.viewProj = vp.elements;
    viewScratch.direction = ortho ? dirArr : undefined;
    viewScratch.shadow = shadow;
    viewScratch.pixelScale = camera.projectionMatrix.elements[5] * height / 2;
    viewScratch.maxErrorPx = host.maxErrorPx;
    return viewScratch;
  };
  const cullInto = (enc: GPUCommandEncoder, pass: GPUComputePassEncoder | null, camera: THREE.Camera, height: number, shadow: boolean): GPUComputePassEncoder | null =>
    world.cullInto(enc, camera, packView(camera, height, shadow), pass);
  const member: Member = { host, world, group: null, cullInto }; memberOf.set(host, member);
  mesh.onAfterRender = (_r, scene, camera) => {
    const ctx = renderer._currentRenderContext as AnyObj | null, data = ctx && backend.get(ctx) as AnyObj, pass = data?.currentPass as GPURenderPassEncoder | undefined;
    if (!ctx || !data || !pass) return;
    const shadow = (scene as unknown as AnyObj).overrideMaterial?.isShadowPassMaterial === true;
    if (!shadow && (scene as unknown as AnyObj).overrideMaterial) return;          // depth / normal prepasses: not supported yet
    renderer.getDrawingBufferSize(size);
    const height = ctx.height || size.y;
    const u = backend.utils as AnyObj;
    let layers: PJLayer[] | undefined;
    if (!shadow) {
      const texs = (ctx.textures ?? []) as { name?: string }[];
      layersScratch.length = texs.length;
      for (let i = 0; i < texs.length; i++) layersScratch[i] = LAYER[texs[i]?.name ?? ''] ?? (i ? 'none' : 'color');
      layers = layersScratch;
    }
    const target: PJTarget = { colorFormats: u.getCurrentColorFormats(ctx) as GPUTextureFormat[], depthFormat: u.getCurrentDepthStencilFormat(ctx) as GPUTextureFormat, samples: u.getSampleCountRenderContext(ctx) as number, layers };
    const first = member.group?.begin(member, pass, ctx, camera, scene, target, shadow, height) ?? null;
    if (first?.depthHosts.has(member)) target.depthDone = true;
    if (!first?.culled.has(member)) world.cull(camera, packView(camera, height, shadow));
    if (!shadow) {
      const { sun, hemi } = lights, sh = sun.shadow as unknown as AnyObj;
      a.setFromMatrixPosition(sun.matrixWorld).sub(dir.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      sunDirArr[0] = a.x; sunDirArr[1] = a.y; sunDirArr[2] = a.z;
      const sunK = sun.visible ? sun.intensity : 0;
      sunColArr[0] = sun.color.r * sunK; sunColArr[1] = sun.color.g * sunK; sunColArr[2] = sun.color.b * sunK;
      const on = sun.castShadow && renderer.shadowMap.enabled, depthOf = (s: AnyObj | undefined): GPUTexture | undefined => (on && s?.map?.depthTexture ? backend.get(s.map.depthTexture).texture as GPUTexture | undefined : undefined);
      // the sun's shadow as cascades (three's CSMShadowNode, as playkit/render/csmShadows.ts sets it up): the first two cascade lights' maps. With
      // more than two, the rest are not read; with its cross-fade off, the blend between the two differs slightly from three's.
      const csm = sh.shadowNode as AnyObj | undefined, c0 = csm?.lights?.[0]?.shadow as AnyObj | undefined, c1 = csm?.lights?.[1]?.shadow as AnyObj | undefined;
      const m0 = depthOf(c0), m1 = depthOf(c1), cas = m0 && m1 && csm!.camera && csm!._cascades?.length >= 2 ? csm! : undefined;
      const map = cas ? m0 : depthOf(sh), near = cas ? c0! : sh, side = reversed ? -1 : 1, soft = renderer.shadowMap.type === THREE.PCFSoftShadowMap;   // reversed: three takes the bias away
      // an ambient light is the same light from above and below: three adds the two alike
      const am = host.ambient?.visible ? host.ambient : undefined, hemiK = hemi.visible ? hemi.intensity : 0;
      skyArr[0] = hemi.color.r * hemiK; skyArr[1] = hemi.color.g * hemiK; skyArr[2] = hemi.color.b * hemiK;
      groundArr[0] = hemi.groundColor.r * hemiK; groundArr[1] = hemi.groundColor.g * hemiK; groundArr[2] = hemi.groundColor.b * hemiK;
      if (am) {
        const ar = am.color.r * am.intensity, ag = am.color.g * am.intensity, ab = am.color.b * am.intensity;
        skyArr[0] += ar; skyArr[1] += ag; skyArr[2] += ab;
        groundArr[0] += ar; groundArr[1] += ag; groundArr[2] += ab;
      }
      pointsScratch.length = 0;
      const srcPoints = host.points;
      if (srcPoints) {
        for (let i = 0; i < srcPoints.length && pointsScratch.length < MAX_POINTS; i++) {
          const l = srcPoints[i];
          if (!l.visible || !(l.intensity > 0)) continue;
          const slot = pointPool[pointsScratch.length];
          a2.setFromMatrixPosition(l.matrixWorld);
          slot.position[0] = a2.x; slot.position[1] = a2.y; slot.position[2] = a2.z;
          slot.color[0] = l.color.r * l.intensity; slot.color[1] = l.color.g * l.intensity; slot.color[2] = l.color.b * l.intensity;
          slot.distance = l.distance; slot.decay = l.decay;
          pointsScratch.push(slot);
        }
      }
      const fog = !host.air && (scene.fog as THREE.Fog | null)?.isFog ? (scene.fog as THREE.Fog) : null;
      if (fog) { fogColArr[0] = fog.color.r; fogColArr[1] = fog.color.g; fogColArr[2] = fog.color.b; }
      if (cas) { breaksArr[0] = cas._cascades[0].x; breaksArr[1] = cas._cascades[0].y; breaksArr[2] = cas._cascades[1].x; breaksArr[3] = cas._cascades[1].y; }
      world.setScene({
        sunDirection: sunDirArr, sunColor: sunColArr, sky: skyArr, ground: groundArr, points: pointsScratch, air: host.air,
        clouds: sun.userData.cloudShade ? packCloudShade(sun.userData.cloudShade as CloudShadeState, cloudPack) : undefined,
        night: host.atmosphere.night, wet: host.atmosphere.wet, overcast: host.atmosphere.overcast, sunTint: host.atmosphere.sunTint,
        environment: environmentOf(scene), gi: host.gi, headlight: host.headlight, nightLight: host.nightLight, lampLists: first && first.night === host.nightLight ? first.lamps : undefined,
        fog: fog ? { color: fogColArr, near: fog.near, far: fog.far } : undefined,
        shadow: map && { map, matrix: near.matrix.elements, soft, bias: near.bias * side, normalBias: near.normalBias, radius: near.radius, intensity: near.intensity, sunWidth: cas?.sunWidth ? cas.sunWidth * side : 0,
          far: cas && { map: m1!, matrix: c1!.matrix.elements, bias: c1!.bias * side, normalBias: c1!.normalBias, radius: c1!.radius, cameraNear: cas.camera.near, depth: Math.min(cas.maxFar, cas.camera.far), breaks: breaksArr } },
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
