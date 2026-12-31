// playkit/render/unifiedPost.ts
//
// Unified Plajah WebGPU Post-Processing Stack (combining Era Clash 3D & Vesselbound):
//   Scene Pass (with minimal required MRT: normals / metalrough / velocity)
//   → Forest-Scale GTAO (aoRadius / aoScale / thickness + 4x4 noise blur)
//   → Optional SSR (Additive Screen-Space Reflections for rivers, puddles, wet stone & armor)
//   → Shadow-Map Godrays (canopy sun/moon shafts)
//   → Bloom (full UnrealBloom or lean iGPU Gaussian)
//   → Mild cool shadow lift + Level Look Contrast / Toe Curve + Vignette
//   → Optional TRAA (eliminates foliage/cable/rope shimmer) or FXAA
//   → Optional FSR1 + RCAS Upscaling (60 fps on iGPUs & mobile)
//   → Display-referred Tone Mapping (`renderOutput`) + 33^3 Filmic 3D LUT (`lut3D`)
//
// Creator-available across all 1st-party & 3rd-party Plajah games with automatic graceful
// fallback if any optional pass is unsupported on a specific GPU driver.

import * as THREE from 'three/webgpu';
import {
  colorToDirection, directionToColor, float, length, luminance, max, metalness, min, mix, mrt,
  normalView, output, pass, reference, renderGroup, renderOutput, roughness, rtt, sample, screenUV,
  smoothstep, texture3D, uniform, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { fsr1 } from 'three/addons/tsl/display/FSR1Node.js';
import { ownLayers } from './ownLayers';
import { gsrUpscale, type GsrUpscale } from './gsrUpscale';
import { temporalUpscale, type TemporalUpscaleNode } from './temporalUpscale';
import { lut3D } from 'three/addons/tsl/display/Lut3DNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { contactShadow, type ContactShadowOptions } from './contactShadow';
import { aerialPerspective, type AerialPerspectiveParams } from './aerialPerspective';
import type { AirVolume } from './airVolume';
import type { PlajahCameraEngine } from '../camera/cameraEngine';
import { applyCameraDisplayAndSensorTsl, applyCameraOpticsHdrTsl } from '../camera/cameraPostTsl';

export type PlaykitLutPreset = 'elderwood-still' | 'fable-warm' | 'era-clash-cinema' | 'cyber-neon' | 'neutral';

export interface PlaykitPostLook {
  aoRadius?: number;
  aoScale?: number;
  /** How much of the GTAO term reaches the final colour (default 0.85). It multiplies the whole lit image, direct sun included, so a game
   *  under dense alpha-tested foliage (many occluders at the ground and inside the crowns) may want it lower. */
  aoMix?: number;
  contrast?: number;
  toe?: number;
  warm?: number;
  rays?: number;
  lutPreset?: PlaykitLutPreset;
  lutStrength?: number;
  bloomStrength?: number;
  bloomRadius?: number;
  bloomThreshold?: number;
  /** the brightest a pixel may be for its glow (HDR, before tone mapping): the sun mirrored in a car's window holds hundreds, and lit a white ball round itself */
  bloomCeiling?: number;
  /** how much light the corners lose, 0..1 (default 0.35) */
  vignette?: number;
}

export interface PlaykitPostOptions {
  /** Enable GTAO ambient occlusion (default true). */
  ao?: boolean;
  /** GTAO render scale (default 0.5). 1 keeps the occlusion as sharp as the geometry: kerbs, sills, the gap under a car. */
  aoResolution?: number;
  /** Let GTAO darken the ambient-lit (darker) pixels more than the sunlit ones: occlusion belongs to the sky and bounce light, not the sun. */
  aoSunAware?: boolean;
  /** Screen-space contact shadows toward this world direction (unit, pointing at the sun; the caller keeps it current). */
  contactShadow?: ContactShadowOptions & { dir: THREE.Vector3 };
  /** Height fog + aerial perspective from the depth buffer (WebGPU); drive it each frame with handle.setAerial(). */
  aerial?: boolean;
  /** Shared 3D froxel air volume (Step 3: sun shafts, headlight beams, lamp halos, fog banks; 1 trilinear 3D tap, 0 new render passes). */
  airVolume?: AirVolume | null;
  /** Shared Plajah Camera & Lenses + Color Science Engine (Steps 7 & 8: lens flare/starburst, cos^4 vignette, sensor noise, wide-gamut picture render; 0 new render passes). */
  cameraEngine?: PlajahCameraEngine | null;
  /** Enable additive Screen-Space Reflections on rivers, puddles & wet stone (default false unless high/opt-in). */
  ssr?: boolean;
  ssrScale?: number;
  /** Enable Temporal Reprojection Anti-Aliasing for crisp foliage/cables (default false unless opted in). */
  traa?: boolean;
  /** Enable lightweight FXAA edge smoothing when TRAA is off (default true on high tier). */
  fxaa?: boolean;
  /** Enable FSR1 + RCAS upscaling pass (default false unless opted in or internalScale < 1). */
  fsr1?: boolean;
  /** Internal render scale relative to drawing buffer (e.g. 0.85 with fsr1=true). */
  internalScale?: number;
  /**
   * How the internal-resolution image reaches the output size when FSR 1 is off. 'gsr' (default): the single-pass edge-adaptive upscale
   * (gsrUpscale.ts), folded into the output draw, on whenever the chain ends in an internal-resolution texture or starts below scale 1;
   * a plain copy at scale 1. 'bilinear': the old filtered read. ?post=nogsr turns it off too.
   */
  upscaler?: 'gsr' | 'bilinear';
  /**
   * With TRAA on: resolve to the output size from a jitter that spans one internal pixel (temporalUpscale.ts) instead of anti-aliasing at
   * the internal size and stretching. Default: on when the pipeline starts below scale 1; ?post=tup forces it, ?post=notup turns it off.
   */
  temporalUpscale?: boolean;
  /** gsr sharpening, 0..1 (default 0.2: higher lifts film grain and noise along with detail) */
  upscaleSharpness?: number;
  /** Bloom quality: 'full' (5-mip UnrealBloom), 'lean' (quarter-res Gaussian), or false. */
  bloom?: 'full' | 'lean' | false;
  /** Enable display-referred 3D LUT filmic color grading (default true). */
  lut?: boolean;
  lutPreset?: PlaykitLutPreset;
  lutStrength?: number;
  /** Override query-string debug flags (e.g. 'noao,norays,ssr,traa,fsr,nolut,nograde,nostylize'). */
  debugFlags?: string;
  /**
   * Optional stylize stage, run on the graded colour before vignette/AA (e.g. playkit/render/manuscriptLook:
   * ink contour, paper, erasure field). Gets the colour, the depth texture, a normal sampler (when AO or SSR
   * made one) and the scene camera; returns the new colour node.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stylize?: (ctx: { color: any; depth: any; normal: any; camera: THREE.Camera; sourceTex?: any; internalRtt?: (node: any) => any }) => any;
  /** Hand the stylize stage an internal-resolution RTT helper: a stage that bakes its input with a bare rtt() then renders a full output-size
   *  intermediate (on a 0.55-scale iGPU frame, a 1430x1136 pass for a 786x624 image). Off by default: at internal scale < 1 it changes what
   *  a neighbour-tap sharpen sees, so callers opt in where the extra full-res pass costs more than it gives (lean / iGPU tiers). */
  stylizeInternalRtt?: boolean;
  /**
   * Optional finish after TRAA: sharpening and grain belong on the resolved image. Run before TRAA they sharpen the jitter itself and add
   * per-frame noise the history clamp reads as motion (crawling edges, shimmer). Gets the resolved texture node, returns the new colour.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  finish?: (resolved: any) => any;
}

export interface PlaykitPostHandle {
  render(): void;
  setBloom(strength: number): void;
  setLut(preset: PlaykitLutPreset, strength?: number): void;
  setInternalScale(scale: number): void;
  /** the camera cut or jumped: edge smoothing starts fresh instead of blending the last shot into this one (with the temporal upscaler) */
  cut(): void;
  /**
   * Build, in the background where the backend allows, the pipelines the scene pass needs to draw `scene` from `camera`. The scene pass draws into its own
   * target (its own format, samples and MRT), so pipelines compiled for the canvas do not serve it and its first real frame compiles everything again.
   * The renderer's target is restored before this returns (compileAsync gathers its render list synchronously), so frames drawn meanwhile are unaffected.
   */
  warm(scene: THREE.Object3D, camera: THREE.Camera): Promise<void>;
  readonly activePasses: ReadonlyArray<string>;
  /** Update the height fog (only when built with aerial: true). */
  setAerial(p: AerialPerspectiveParams): void;
}

const LUT_SIZE = 33;
const lutCache = new Map<PlaykitLutPreset, THREE.Data3DTexture>();

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Generate a smooth, artifact-free 33x33x33 3D LUT texture calibrated for Plajah biomes.
 * `'elderwood-still'` matches the concept stills: lush emerald-teal shadows, luminous
 * cyan bioluminescence, warm amber lantern highlights, and clean cool-neutral stone (no orange cast).
 */
export function buildPlaykitLutData(preset: PlaykitLutPreset, size = LUT_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * size * 4);
  const inv = 1 / Math.max(1, size - 1);

  for (let bi = 0; bi < size; bi++) {
    const b0 = bi * inv;
    for (let gi = 0; gi < size; gi++) {
      const g0 = gi * inv;
      for (let ri = 0; ri < size; ri++) {
        const r0 = ri * inv;
        let r = r0, g = g0, b = b0;

        if (preset !== 'neutral') {
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const shadowW = clamp01(1 - lum / 0.42);
          const midW = Math.sin(clamp01(lum) * Math.PI);
          const hiW = clamp01((lum - 0.52) / 0.48);

          if (preset === 'elderwood-still') {
            // Deep cool emerald-teal shadows + clean mossy mids + warm amber lantern highlights
            r = r * (1 - shadowW * 0.09) + hiW * 0.035;
            g = g * (1 + shadowW * 0.03 + midW * 0.035) + hiW * 0.015;
            b = b * (1 + shadowW * 0.11) - hiW * 0.018;
            // Gentle filmic S-curve without crushing deep canopy detail
            const sCurve = (x: number) => clamp01(x + 0.045 * Math.sin(Math.PI * (2 * x - 1)) * 0.5);
            r = sCurve(r); g = sCurve(g); b = sCurve(b);
          } else if (preset === 'fable-warm') {
            r = r * (1 + hiW * 0.07 + midW * 0.03) - shadowW * 0.02;
            g = g * (1 + midW * 0.04);
            b = b * (1 + shadowW * 0.08 - hiW * 0.04);
          } else if (preset === 'era-clash-cinema') {
            r = r * (1 - shadowW * 0.07 + hiW * 0.06);
            g = g * (1 + midW * 0.02);
            b = b * (1 + shadowW * 0.09 - hiW * 0.035);
          } else if (preset === 'cyber-neon') {
            r = r * (1 - shadowW * 0.05 + hiW * 0.04);
            g = g * (1 + midW * 0.05);
            b = b * (1 + shadowW * 0.14 + hiW * 0.03);
          }
        }

        const idx = ((bi * size + gi) * size + ri) * 4;
        data[idx] = Math.round(clamp01(r) * 255);
        data[idx + 1] = Math.round(clamp01(g) * 255);
        data[idx + 2] = Math.round(clamp01(b) * 255);
        data[idx + 3] = 255;
      }
    }
  }
  return data;
}

export function getPlaykitLutTexture(preset: PlaykitLutPreset): THREE.Data3DTexture {
  let tex = lutCache.get(preset);
  if (!tex) {
    const data = buildPlaykitLutData(preset, LUT_SIZE);
    tex = new THREE.Data3DTexture(data, LUT_SIZE, LUT_SIZE, LUT_SIZE);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    lutCache.set(preset, tex);
  }
  return tex;
}

/**
 * Create the unified Plajah WebGPU RenderPipeline for any live game scene.
 * Preserves `scene.userData.look` (forest-scale GTAO radius/scale & contrast/toe)
 * and `scene.userData.godrays`, while adding blurred GTAO, additive SSR, TRAA/FXAA,
 * FSR1 + RCAS, and display-referred 3D LUT grading!
 */
export function createPlaykitPostPipeline(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  opts: PlaykitPostOptions = {},
): PlaykitPostHandle | null {
  try {
    const dbg = opts.debugFlags
      ?? (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('post') ?? '' : '');

    const look = (scene.userData.look ?? {}) as PlaykitPostLook;
    const useAo = (opts.ao ?? true) && !dbg.includes('noao');
    const useSsr = (opts.ssr || dbg.includes('ssr')) && !dbg.includes('nossr');
    const useTraa = (opts.traa || dbg.includes('traa')) && !dbg.includes('notraa');
    const useFxaa = !useTraa && (opts.fxaa ?? true) && !dbg.includes('nofxaa');
    const useFsr = opts.fsr1 !== false && (opts.fsr1 || dbg.includes('fsr') || (opts.internalScale != null && opts.internalScale < 0.99)) && !dbg.includes('nofsr');
    const useLut = (opts.lut ?? true) && !dbg.includes('nolut') && !dbg.includes('nograde');
    const bloomMode = dbg.includes('nobloom') ? false : (opts.bloom ?? 'full');

    const activePasses: string[] = ['scene'];
    const pipeline = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    if (opts.internalScale != null && opts.internalScale > 0.3 && opts.internalScale <= 1) {
      scenePass.setResolutionScale(opts.internalScale);
    }

    // Build MRT targets strictly for enabled passes to keep GPU bandwidth lean
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mrtSpec: Record<string, any> = { output };
    if (useAo || useSsr) mrtSpec.normal = directionToColor(normalView);
    if (useSsr) mrtSpec.metalrough = vec2(metalness, roughness);
    if (useTraa) {
      // three keeps last frame's camera matrix in every object's own uniforms, so a moving camera changed (and re-uploaded) the data of every object
      // in the world, every frame. It is one value per camera: it goes with the other camera uniforms, as the previous projection already does.
      (velocity as unknown as { previousCameraViewMatrix?: { setGroup(g: unknown): unknown } }).previousCameraViewMatrix?.setGroup(renderGroup);
      mrtSpec.velocity = velocity;
    }
    if (Object.keys(mrtSpec).length > 1) {
      const sceneMrt = mrt(mrtSpec);
      // three blends only the colour target unless told otherwise: every other target was overwritten by whatever drew last, so a see-through card
      // (spray, mist, smoke) stamped its whole square into the normals, roughness and motion however clear it was. Each material's own blending now
      // goes for all of them (an opaque material still has none).
      for (const name of Object.keys(mrtSpec)) if (name !== 'output') sceneMrt.setBlendMode(name, new THREE.BlendMode(THREE.MaterialBlending));
      scenePass.setMRT(sceneMrt);
    }

    // Sprites (snow, embers, fireflies, dust) have no geometric normal: give them a flat MRT output
    if (Object.keys(mrtSpec).length > 1) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const flatSpec: Record<string, any> = { output };
      if (useAo || useSsr) flatSpec.normal = vec4(0.5, 0.5, 1.0, 1.0);
      if (useSsr) flatSpec.metalrough = vec2(0.0, 1.0);
      if (useTraa) flatSpec.velocity = vec2(0.0, 0.0);
      const flat = ownLayers(flatSpec);
      // transparent particles (tyre smoke, spray, dust): alpha 0 in every extra target, so blending leaves the normal, roughness and
      // velocity of what is behind them. A solid flat normal stamped each card's whole square into AO (a dark rectangle) and SSR (a light one).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const clearSpec: Record<string, any> = { output };
      if (useAo || useSsr) clearSpec.normal = vec4(0.0, 0.0, 0.0, 0.0);
      if (useSsr) clearSpec.metalrough = vec4(0.0, 0.0, 0.0, 0.0);
      if (useTraa) clearSpec.velocity = vec4(0.0, 0.0, 0.0, 0.0);
      const clear = ownLayers(clearSpec);
      const guard = (o: THREE.Object3D): void => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const m of [(o as THREE.Points).material].flat() as any[]) {
          if (!m || guarded.has(m)) continue; guarded.add(m);
          const seeThrough = m.transparent && !m.depthWrite, small = (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite;
          // rain streaks (lines), additive glows, and sheets laid over a surface (puddle waves, tyre marks, road paint: unlit, or pushed forward off
          // what they lie on) have no surface of their own: what is under them keeps its normal, roughness and motion. Glass does have one.
          const laid = m.isMeshBasicNodeMaterial || m.isMeshBasicMaterial || m.polygonOffset;
          if (!(small || (seeThrough && ((o as THREE.Line).isLine || m.blending === THREE.AdditiveBlending || laid)))) continue;
          const own = seeThrough ? clear : flat;
          Object.defineProperty(m, 'mrtNode', { configurable: true, enumerable: true, get: () => own, set: () => { /* the pipeline's */ } });      // (ownLayers.ts: why it is not asked when)
        }
      };
      const guarded = new WeakSet<object>(); scene.traverse(guard);
      // what is put into the scene later (sparks, a circuit's marks, crowds) gets the same, before its first shader is made
      scene.addEventListener('childadded', (e) => { (e as unknown as { child: THREE.Object3D }).child.traverse(guard); });
    }

    const colorTex = scenePass.getTextureNode('output');
    const depthTex = scenePass.getTextureNode('depth');
    const normalTex = (useAo || useSsr) ? scenePass.getTextureNode('normal') : null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sceneNormal = normalTex ? sample((u: any) => colorToDirection(normalTex.sample(u))) : null;

    // Helper: bake non-texture intermediate nodes into an internal-res RTT (required by FXAA/TRAA/FSR1)
    const sceneRT = scenePass.renderTarget;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const toInternalRtt = (node: any, scale = 1) => {
      const t = rtt(node as never);
      // Render once per frame (matching PassNode, GTAO, GaussianBlur, TemporalUpscale) instead of re-evaluating on every nested post render!
      t.updateBeforeType = THREE.NodeUpdateType.FRAME;
      const origUpdate = t.updateBefore.bind(t);
      t.updateBefore = (frame) => {
        const w = Math.max(1, Math.round(sceneRT.width * scale));
        const h = Math.max(1, Math.round(sceneRT.height * scale));
        if (t.width !== w || t.height !== h) t.setSize(w, h);
        return origUpdate(frame);
      };
      return t;
    };

    // 1. Forest-Scale GTAO + soft denoise blur (resolves 4x4 Bayer noise grid on stone & distant hills)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lit: any = colorTex.rgb;
    if (useAo && sceneNormal) {
      const aoPass = ao(depthTex, sceneNormal, camera);
      aoPass.resolutionScale = opts.aoResolution ?? 0.5;
      aoPass.radius.value = look.aoRadius ?? 1.25;
      aoPass.thickness.value = Math.max(1, (look.aoRadius ?? 1.25) * 2);
      aoPass.scale.value = look.aoScale ?? 1.2;
      aoPass.distanceFallOff.value = 0.6;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const occl = (gaussianBlur((aoPass as any).getTextureNode(), float(1) as never, 2) as any).r;
      // sun-aware: full strength in shade, a third of it where the pixel is bright (mostly direct sun), so AO stops greying sunlit walls
      const aoW = opts.aoSunAware ? float(1).sub(smoothstep(float(0.25), float(0.9), luminance(colorTex.rgb)).mul(0.65)) : float(1);
      lit = colorTex.rgb.mul(mix(float(1), occl, aoW.mul(look.aoMix ?? 0.85)));
      activePasses.push(opts.aoSunAware ? 'gtao:sun-aware' : 'gtao');
    }
    if (opts.contactShadow && !dbg.includes('nocontact')) {
      lit = lit.mul(contactShadow(depthTex, camera, opts.contactShadow.dir, opts.contactShadow));
      activePasses.push('contact-shadow');
    }
    const ap = opts.aerial && !dbg.includes('noaerial') ? aerialPerspective(depthTex, camera) : null;
    if (ap) {
      lit = ap.apply(lit);
      activePasses.push('aerial');
    }
    if (opts.airVolume && !dbg.includes('noair')) {
      lit = opts.airVolume.apply(lit, depthTex, camera);
      activePasses.push('air-volume');
    }

    // 2. Optional Additive Screen-Space Reflections (era-clash-3d rule: additive so reflections never punch dark blobs!)
    if (useSsr && sceneNormal) {
      try {
        const mrTex = scenePass.getTextureNode('metalrough');
        const ssrPass = ssr(colorTex, depthTex, sceneNormal, mrTex.r, mrTex.g, camera);
        ssrPass.resolutionScale = opts.ssrScale ?? 0.5;
        ssrPass.maxDistance.value = 96;
        ssrPass.thickness.value = 0.25;
        ssrPass.opacity.value = 0.65;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sr = ssrPass as any;
        lit = lit.add(sr.rgb.mul(sr.a).mul(0.68));
        activePasses.push('ssr');
      } catch (err) {
        console.warn('[playkit-post] SSR skipped:', err);
      }
    }

    // 3. Shadow-Map Canopy Godrays (honoring Claude's tuned density/cap, look.rays, and night godraysGain fade)
    const sun = scene.userData.godrays as THREE.DirectionalLight | undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rays: any = null;
    if (sun && sun.castShadow && !dbg.includes('norays')) {
      const g = godrays(depthTex, camera, sun);
      g.resolutionScale = 0.5;
      g.density.value = 0.4;
      g.maxDensity.value = 0.45;
      g.distanceAttenuation.value = 2.0;
      const k = reference('intensity', 'float', sun);
      // The raymarch is dithered (interleaved gradient noise) at half res; without TRAA that dither shows as a
      // checker/stripe pattern around the sun. Smooth it at the same half res, edge-aware so rays don't bleed over towers.
      const gb = bilateralBlur(g.getTextureNode(), float(1), 3, 0.25);
      (gb as unknown as { resolutionScale: number }).resolutionScale = 0.5;
      rays = gb.r.mul(uniform(sun.color)).mul(k.mul(1.2 / 5.2).min(1.0)).mul(look.rays ?? 1);
      const gain = scene.userData.godraysGain as { value: number } | undefined;
      if (gain) rays = rays.mul(reference('value', 'float', gain));
      activePasses.push('godrays');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let c: any = rays ? lit.add(rays) : lit;

    // 4. Bloom (Full 5-mip UnrealBloom or Lean quarter-res iGPU Gaussian)
    let bloomStrengthControl: { value: number } | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const glowIn: any = look.bloomCeiling ? vec4(c.rgb.mul((min as any)(float(1), float(look.bloomCeiling).div((max as any)(luminance(c.rgb), float(1e-3))))), 1) : c;
    if (bloomMode === 'full') {
      const glow = bloom(glowIn, look.bloomStrength ?? 0.45, look.bloomRadius ?? 0.5, look.bloomThreshold ?? 0.82);
      bloomStrengthControl = glow.strength;
      c = c.add(glow.rgb);
      activePasses.push('bloom:full');
    } else if (bloomMode === 'lean') {
      const uLean = uniform(look.bloomStrength ?? 0.36);
      bloomStrengthControl = uLean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bright = vec4((max as any)(glowIn.rgb.sub(float(look.bloomThreshold ?? 0.9)), float(0)), 1);
      // Step 1 texel, not 2: GaussianBlurNode taps at uv ± dir·i texels, so a 2-texel stride only ever lands on texel centres of one parity. A glint
      // one quarter-res texel wide then lit every other column/row: the vertical bars / checker around sun glints (period 8 internal px).
      // sigma 9 at stride 1 keeps the old reach (sd ~7 texels, 20-texel extent); 41 taps a pass at quarter res instead of 21.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const blurred = gaussianBlur(toInternalRtt(bright, 0.25) as never, float(1.0) as never, 9) as any;
      c = c.add(blurred.rgb.mul(uLean));
      activePasses.push('bloom:lean');
    }

    // 5. Mild cool shadow lift + level contrast/toe/warm curve (exact parity with Vesselbound Wilds light pass 1)
    const l = luminance(c);
    if (!dbg.includes('nograde')) {
      c = mix(c.mul(vec3(0.94, 0.98, 1.05)), c, smoothstep(float(0.05), float(0.5), l));
      if (look.contrast || look.toe || look.warm) {
        const k = float(look.contrast ?? 1), mid = float(0.18);
        c = c.max(1e-4).div(mid).pow(k).mul(mid);
        if (look.toe) c = c.mul(smoothstep(float(0), float(look.toe), luminance(c)).mul(0.35).add(0.65));
        if (look.warm) c = mix(c, c.mul(vec3(1.07, 1.0, 0.84)), smoothstep(float(0.08), float(0.6), luminance(c)).mul(look.warm));
      }
      activePasses.push('grade');
    }

    // 5b. Optional stylize stage (drawn looks: ink, paper, erasure fields, or Apex direct-texture CAS/haze/rain!)
    if (opts.stylize && !dbg.includes('nostylize')) {
      try {
        const directTex = (!useAo && !useSsr && !rays && !bloomMode && !opts.airVolume) ? colorTex : undefined;
        c = opts.stylize({ color: c, depth: depthTex, normal: sceneNormal, camera, sourceTex: directTex, internalRtt: opts.stylizeInternalRtt ? (n: unknown) => toInternalRtt(n) : undefined }).rgb;
        activePasses.push(directTex ? 'stylize:direct' : 'stylize');
      } catch (err) {
        console.warn('[playkit-post] stylize skipped:', err);
      }
    }

    // 5c. Plajah Camera Engine Stage A — Scene-Linear HDR Optics (depth-occluded lens flare ghosts, starburst, anamorphic streaks, halation; 0 extra render passes!)
    const camEngine = opts.cameraEngine && !dbg.includes('nocamera') ? opts.cameraEngine : null;
    if (camEngine) {
      c = applyCameraOpticsHdrTsl(c, depthTex, screenUV, camEngine.uniforms);
      activePasses.push('camera-optics');
    }

    // 6. Gentle optical vignette (yields to physical cos^4(theta) lens falloff when Plajah Camera Engine is enabled so corners never double-darken)
    const vigRaw = smoothstep(float(0.95), float(0.35), length(screenUV.sub(vec2(0.5, 0.5))).mul(1.25)).mul(look.vignette ?? 0.35).add(1 - (look.vignette ?? 0.35));
    const vig = camEngine ? mix(vigRaw, float(1.0), camEngine.uniforms.uEnabled) : vigRaw;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let composed: any = vec4(c.rgb.mul(vig), float(1.0));

    // 7. Optional TRAA (shimmer-free foliage/cables) or FXAA + Optional FSR1/RCAS upscale
    let tup: TemporalUpscaleNode | null = null;
    if (useTraa) {
      try {
        const wantTup = !dbg.includes('notup') && (dbg.includes('tup') || (opts.temporalUpscale ?? ((opts.internalScale ?? 1) < 0.99)));
        if (wantTup) { tup = temporalUpscale(toInternalRtt(composed), depthTex, scenePass.getTextureNode('velocity'), camera); tup.scale = opts.internalScale ?? 1; }
        const t = tup ?? traa(toInternalRtt(composed) as never, depthTex, scenePass.getTextureNode('velocity'), camera);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        composed = (t as any).getTextureNode();
        activePasses.push(tup ? 'temporal-upscale' : 'traa');
        if (opts.finish) { composed = opts.finish(composed); activePasses.push('finish'); }
      } catch (err) {
        console.warn('[playkit-post] TRAA skipped:', err);
      }
    } else if (useFxaa) {
      try {
        composed = toInternalRtt(fxaa(toInternalRtt(composed) as never));
        activePasses.push('fxaa');
      } catch (err) {
        console.warn('[playkit-post] FXAA skipped:', err);
      }
    }

    let gsr: GsrUpscale | null = null;
    if (useFsr) {
      try {
        composed = fsr1(toInternalRtt(composed) as never, 0.35, true);
        activePasses.push('fsr1');
      } catch (err) {
        console.warn('[playkit-post] FSR1 skipped:', err);
      }
    } else if (!tup && (opts.upscaler ?? 'gsr') === 'gsr' && !dbg.includes('nogsr')) {
      // free when the chain already ends in an internal-size texture (FXAA, TRAA without a finish stage); otherwise one internal-size
      // bake, taken only when the game starts below scale 1 (a 1:1 game keeps its direct output)
      const startScale = opts.internalScale ?? 1;
      const isTex = Boolean(composed?.isTextureNode);
      if (isTex || startScale < 0.99) {
        try {
          gsr = gsrUpscale(isTex ? composed : toInternalRtt(composed), startScale, opts.upscaleSharpness ?? 0.2);
          composed = gsr.node;
          activePasses.push('gsr');
        } catch (err) {
          console.warn('[playkit-post] GSR upscale skipped:', err);
          gsr = null;
        }
      }
    }

    // 8. Display-referred Tone Mapping + 33^3 Filmic 3D LUT + Plajah Camera Color Science & Sensor Finish (0 extra render passes!)
    const initialPreset = look.lutPreset ?? opts.lutPreset ?? 'elderwood-still';
    const lutTexNode = texture3D(getPlaykitLutTexture(initialPreset));
    const lutAmount = uniform(useLut ? (look.lutStrength ?? opts.lutStrength ?? 0.52) : 0);
    if (useLut || camEngine) {
      pipeline.outputColorTransform = false;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const resolvedHdr: any = composed.rgb;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let legacyDisplay: any = renderOutput(composed);
      if (useLut) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        legacyDisplay = lut3D(legacyDisplay as any, lutTexNode as any, LUT_SIZE, lutAmount as any);
        activePasses.push(`lut:${initialPreset}`);
      }
      if (camEngine) {
        composed = vec4(
          applyCameraDisplayAndSensorTsl(resolvedHdr, legacyDisplay.rgb, screenUV, camEngine.uniforms),
          float(1.0),
        );
        activePasses.push('camera-color');
      } else {
        composed = legacyDisplay;
      }
    }

    pipeline.outputNode = composed;
    return {
      render: () => pipeline.render(),
      setAerial: (p: AerialPerspectiveParams) => { ap?.set(p); },
      cut: () => { tup?.cut(); },
      setBloom: (s: number) => {
        if (bloomStrengthControl) bloomStrengthControl.value = s;
      },
      setLut: (preset: PlaykitLutPreset, strength = 0.52) => {
        lutTexNode.value = getPlaykitLutTexture(preset);
        lutAmount.value = preset === 'neutral' ? 0 : strength;
      },
      setInternalScale: (scale: number) => {
        const s = Math.max(0.4, Math.min(1, scale));
        scenePass.setResolutionScale(s);
        gsr?.setScale(s);
        if (tup) tup.scale = s;
      },
      warm: (sc: THREE.Object3D, cam: THREE.Camera): Promise<void> => {
        // the target format PassNode.setup() gives it on the pass's first render: the pipeline is keyed on it, and the pass may not have rendered yet
        const rt = scenePass.renderTarget;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const passOpts = (scenePass as any).options as { samples?: number } | undefined;
        rt.samples = passOpts?.samples === undefined ? renderer.samples : passOpts.samples;
        rt.texture.type = renderer.getOutputBufferType();
        const prevTarget = renderer.getRenderTarget(), prevMrt = renderer.getMRT();
        renderer.setRenderTarget(rt);
        renderer.setMRT(scenePass.getMRT());
        // three keys every shader on its render context's id, and contexts are per call depth: the scene pass draws nested inside pipeline.render() (depth 1),
        // while compileAsync always takes the depth-0 context. Shaders built at depth 0 are never reused by the pass, so point compileAsync at depth 1.
        // (three r184 internals: Renderer._renderContexts.get(renderTarget, mrt, callDepth))
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const contexts = (renderer as any)._renderContexts as { get: (rt: unknown, mrt: unknown, depth?: number) => unknown } | undefined;
        const ownGet = contexts && Object.prototype.hasOwnProperty.call(contexts, 'get') ? contexts.get : null;
        const baseGet = contexts?.get;
        if (contexts && baseGet) contexts.get = function (this: unknown, target: unknown, mrtNode: unknown, depth = 0) { return baseGet.call(this, target, mrtNode, depth === 0 ? 1 : depth); };
        try {
          return renderer.compileAsync(sc, cam, sc as THREE.Scene);
        } finally {
          if (contexts) { if (ownGet) contexts.get = ownGet; else delete (contexts as { get?: unknown }).get; }
          renderer.setRenderTarget(prevTarget);
          renderer.setMRT(prevMrt);
        }
      },
      activePasses,
    };
  } catch (err) {
    console.warn('[playkit-post] pipeline unavailable, rendering direct:', err);
    return null;
  }
}
