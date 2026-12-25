// playkit/world/pjworld/threeHost.ts
//
// Puts a PJWorld inside a three.js WebGPU scene: same device, same depth buffer, same shadow map, same final image. This is the ONLY file of
// the Plajah world renderer that knows three.js.
//
// How: a one-triangle stand-in mesh sits in the scene. three calls its onAfterRender while its render pass is still open, in every pass that draws the
// scene (main view, shadows, reflections), and the world is drawn into that pass. It reads three r184 internals (_currentRenderContext and the
// backend's currentPass / currentSets); check them again when three is upgraded.
import * as THREE from 'three/webgpu';
import type { PJWorldRenderer, PJTarget, PJLayer, PJScene } from './renderer';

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
}

export function gpuDevice(renderer: THREE.WebGPURenderer): GPUDevice {
  const b = renderer.backend as unknown as AnyObj;
  if (!b.isWebGPUBackend || !b.device) throw new Error('PJWorld needs an initialised WebGPU backend');
  return b.device as GPUDevice;
}

export function hostPJWorld(rendererIn: THREE.WebGPURenderer, world: PJWorldRenderer, lights: { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight }): PJThreeHost {
  const renderer = rendererIn as unknown as AnyObj, backend = renderer.backend as AnyObj;
  if (renderer.reversedDepthBuffer || renderer.logarithmicDepthBuffer) throw new Error('PJWorld: reversed and logarithmic depth are not supported yet');
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial());
  mesh.name = 'pjworld'; mesh.frustumCulled = false; mesh.castShadow = true;
  mesh.renderOrder = 1e6;            // last of the opaque objects: three has rendered this frame's shadow map by then
  const host: PJThreeHost = { object: mesh, atmosphere: { night: 0, wet: 0, overcast: 0 }, maxErrorPx: 1, stats: { draws: 0, views: 0 }, range: null, gi: undefined, headlight: undefined };
  // three's names for the pictures a frame's MRT asks for (playkit/render/unifiedPost.ts: output, normal, metalrough, velocity)
  const LAYER: Record<string, PJLayer> = { output: 'color', normal: 'normal', metalrough: 'metalRough', velocity: 'velocity' };
  // per camera: world to clip without the anti-aliasing jitter, this frame and the last (three's velocity uses the unjittered projection too)
  const motion = new WeakMap<object, { frame: number; now: Float32Array; prev: Float32Array }>(), steady = new THREE.Matrix4();
  const vp = new THREE.Matrix4(), eye = new THREE.Vector3(), dir = new THREE.Vector3(), a = new THREE.Vector3(), size = new THREE.Vector2(), axes = new Float32Array(9);

  // scene.environment when it is already a prefiltered map (PMREMGenerator's output); three converts other kinds itself, inside its own nodes
  const environmentOf = (scene: THREE.Scene): { map: GPUTexture; intensity: number } | undefined => {
    const t = scene.environment as (THREE.Texture & { isPMREMTexture?: boolean }) | null, k = scene.environmentIntensity;
    if (!t || !t.isPMREMTexture || !(k > 0)) return undefined;
    const g = backend.get(t).texture as GPUTexture | undefined;
    return g && g.dimension === '2d' && g.height >= 64 ? { map: g, intensity: k } : undefined;
  };
  mesh.onAfterRender = (_r, scene, camera) => {
    const ctx = renderer._currentRenderContext as AnyObj | null, data = ctx && backend.get(ctx) as AnyObj, pass = data?.currentPass as GPURenderPassEncoder | undefined;
    if (!ctx || !data || !pass) return;
    const shadow = (scene as unknown as AnyObj).overrideMaterial?.isShadowPassMaterial === true, ortho = (camera as unknown as AnyObj).isOrthographicCamera === true;
    if (!shadow && (scene as unknown as AnyObj).overrideMaterial) return;          // depth / normal prepasses: not supported yet
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = camera.matrixWorld.elements; for (let i = 0; i < 9; i++) axes[i] = e[Math.floor(i / 3) * 4 + i % 3];
    eye.setFromMatrixPosition(camera.matrixWorld); dir.set(-e[8], -e[9], -e[10]).normalize();
    renderer.getDrawingBufferSize(size);
    const height = ctx.height || size.y;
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
    world.cull(camera, { range: rg ? { eye: [rg.eye.x, rg.eye.y, rg.eye.z], view: rg.view, shadow: rg.shadow } : undefined, motion: mo, viewProj: vp.elements, camera: [eye.x, eye.y, eye.z], direction: ortho ? [dir.x, dir.y, dir.z] : undefined, shadow, axes, pixelScale: camera.projectionMatrix.elements[5] * height / 2, maxErrorPx: host.maxErrorPx });
    if (!shadow) {
      const { sun, hemi } = lights, col = (c: THREE.Color, k: number): [number, number, number] => [c.r * k, c.g * k, c.b * k], sh = sun.shadow as unknown as AnyObj;
      a.setFromMatrixPosition(sun.matrixWorld).sub(dir.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      const on = sun.castShadow && renderer.shadowMap.enabled, depthOf = (s: AnyObj | undefined): GPUTexture | undefined => (on && s?.map?.depthTexture ? backend.get(s.map.depthTexture).texture as GPUTexture | undefined : undefined);
      // the sun's shadow as cascades (three's CSMShadowNode, as playkit/render/csmShadows.ts sets it up): the first two cascade lights' maps. With
      // more than two, the rest are not read; with its cross-fade off, the blend between the two differs slightly from three's.
      const csm = sh.shadowNode as AnyObj | undefined, c0 = csm?.lights?.[0]?.shadow as AnyObj | undefined, c1 = csm?.lights?.[1]?.shadow as AnyObj | undefined;
      const m0 = depthOf(c0), m1 = depthOf(c1), cas = m0 && m1 && csm!.camera && csm!._cascades?.length >= 2 ? csm! : undefined;
      const map = cas ? m0 : depthOf(sh), near = cas ? c0! : sh;
      world.setScene({
        sunDirection: [a.x, a.y, a.z], sunColor: col(sun.color, sun.visible ? sun.intensity : 0), sky: col(hemi.color, hemi.visible ? hemi.intensity : 0), ground: col(hemi.groundColor, hemi.visible ? hemi.intensity : 0), ...host.atmosphere,
        environment: environmentOf(scene), gi: host.gi, headlight: host.headlight, nightLight: host.nightLight,
        fog: (scene.fog as THREE.Fog | null)?.isFog ? { color: (scene.fog as THREE.Fog).color.toArray(), near: (scene.fog as THREE.Fog).near, far: (scene.fog as THREE.Fog).far } : undefined,
        shadow: map && { map, matrix: near.matrix.elements, bias: near.bias, normalBias: near.normalBias, radius: near.radius, intensity: near.intensity,
          far: cas && { map: m1!, matrix: c1!.matrix.elements, bias: c1!.bias, normalBias: c1!.normalBias, radius: c1!.radius, cameraNear: cas.camera.near, depth: Math.min(cas.maxFar, cas.camera.far),
            breaks: [cas._cascades[0].x, cas._cascades[0].y, cas._cascades[1].x, cas._cascades[1].y] } },
      });
    }
    const u = backend.utils as AnyObj, target: PJTarget = { colorFormats: u.getCurrentColorFormats(ctx) as GPUTextureFormat[], depthFormat: u.getCurrentDepthStencilFormat(ctx) as GPUTextureFormat, samples: u.getSampleCountRenderContext(ctx) as number,
      layers: shadow ? undefined : ((ctx.textures ?? []) as { name?: string }[]).map((t, i) => LAYER[t?.name ?? ''] ?? (i ? 'none' : 'color')) };
    host.stats.draws += world.draw(pass, camera, target, shadow); host.stats.views++;
    data.currentSets = { attributes: {}, bindingGroups: [], pipeline: null, index: null };   // three must bind its own state again
    // and set its pipeline again: it remembers the last one per pass, so the next object with the same pipeline (a second host's stand-in) would
    // otherwise be drawn with ours still set
    (backend.pipelineUtils as AnyObj | undefined)?._activePipelines?.delete(pass);
  };
  return host;
}
