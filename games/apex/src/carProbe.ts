// The hero car's own reflections. A car's paint, glass and chrome are mostly reflection: lit only by the fixed sky, the car looked pasted onto the world. This captures the world around the car
// into a small cube map, one face per step (so the cost is spread, never a spike), turns it into a blurred-by-roughness environment every full turn, and gives it to the car's materials only.
// The road and puddles keep the stable sky environment (a moving probe on the ground made the wet road reflections jump).
// Works on WebGL and on WebGPU: the caller passes the WebGPU cube target and PMREM generator classes (three/webgpu) when the renderer is WebGPU,
// so this file never pulls three/webgpu into the WebGL bundle.
import * as THREE from 'three';

type AnyRenderer = THREE.WebGLRenderer;
/** WebGPU variants of the two renderer-specific pieces (three/webgpu's CubeRenderTarget and PMREMGenerator) */
export interface CarProbeGpuKit {
  CubeRenderTarget: new (size: number, opts: THREE.RenderTargetOptions) => THREE.WebGLCubeRenderTarget;
  PMREMGenerator: new (renderer: AnyRenderer) => THREE.PMREMGenerator;
}

export class CarProbe {
  private rt: THREE.WebGLCubeRenderTarget;
  private cube: THREE.CubeCamera;
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private face = 0;
  private readonly captureOrigin = new THREE.Vector3();
  private readonly previousSample = new THREE.Vector3();
  private published = false;
  private applied = new WeakSet<THREE.Material>();
  /** false: apply() hands out nothing (WebGPU runs the probe only while a replay plays) */
  private enabled = true;
  get active() { return this.enabled; }
  set active(value: boolean) {
    if (!value) { this.face = 0; this.published = false; }
    this.enabled = value;
  }
  /** the environment texture the car should use, or null until the first full capture */
  get texture(): THREE.Texture | null { return this.active && this.published && this.env ? this.env.texture : null; }

  constructor(renderer: AnyRenderer, size = 128, gpuKit?: CarProbeGpuKit, far = 380) {
    // Use HalfFloatType on WebGL2 when half-float render targets are supported so dry-sun & skyline highlights keep HDR gleam,
    // falling back cleanly to UnsignedByteType otherwise. WebGPU always has half-float targets.
    const canHalfFloat = !!gpuKit || Boolean(renderer.capabilities?.isWebGL2 && (renderer.extensions?.has?.('EXT_color_buffer_float') || renderer.extensions?.has?.('EXT_color_buffer_half_float')));
    const opts: THREE.RenderTargetOptions = { type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType, generateMipmaps: false };
    this.rt = gpuKit ? new gpuKit.CubeRenderTarget(size, opts) : new THREE.WebGLCubeRenderTarget(size, opts);
    this.cube = new THREE.CubeCamera(0.5, far, this.rt);
    this.pmrem = gpuKit ? new gpuKit.PMREMGenerator(renderer) : new THREE.PMREMGenerator(renderer);
  }

  /** true once the scene's materials have been compiled for the probe's target (warm); WebGL needs no warm-up */
  ready = false;
  private warming = false;
  /**
   * WebGPU: compile the scene's pipelines for the probe's half-float cube target in the background (renderer.compileAsync against the
   * target), so the first capture in a replay does not stall on a shader-compile storm (16 s of hitches on an iGPU in the city).
   * Call while driving; `again` re-warms (new districts stream in). A no-op where the renderer has no compileAsync.
   */
  warm(renderer: AnyRenderer, scene: THREE.Scene, pos: THREE.Vector3, again = false): void {
    if (this.warming || (this.ready && !again)) return;
    const r = renderer as unknown as { compileAsync?: (o: THREE.Object3D, c: THREE.Camera) => Promise<unknown> };
    if (!r.compileAsync) { this.ready = true; return; }
    this.cube.position.copy(pos);
    this.cube.updateMatrixWorld(true);
    this.syncCoordinateSystem(renderer);
    const cams = this.cube.children as THREE.PerspectiveCamera[];
    const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    this.warming = true;
    // all six faces (each sees other objects): compileAsync reads the current target synchronously, so each call is started with its face bound
    const jobs: Promise<unknown>[] = [];
    for (let f = 0; f < 6; f++) {
      try { renderer.setRenderTarget(this.rt, f); jobs.push(r.compileAsync(scene, cams[f])); } catch (e) { jobs.push(Promise.reject(e)); }
    }
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    const p = Promise.allSettled(jobs);
    // a compile that never settles must not keep the probe off for good: ready after two minutes whatever happened (it takes only a few ms of each
    // frame now, playkit backgroundCompile, so a whole scene is slow; a capture before it is done compiles the rest in one frame)
    const giveUp = setTimeout(() => { this.ready = true; this.warming = false; }, 120000);
    p.then(() => { this.ready = true; }, () => { this.ready = true; }).finally(() => { clearTimeout(giveUp); this.warming = false; });
  }

  private syncCoordinateSystem(renderer: AnyRenderer): void {
    // the cube's cameras follow the renderer's clip-space convention (WebGPU's differs from WebGL's); CubeCamera.update sets it, a face-at-a-time capture must too
    const cs = (renderer as unknown as { coordinateSystem?: number }).coordinateSystem;
    const cc = this.cube as unknown as { coordinateSystem?: number; updateCoordinateSystem?: () => void };
    if (cs !== undefined && cc.coordinateSystem !== cs && cc.updateCoordinateSystem) { cc.coordinateSystem = cs; cc.updateCoordinateSystem(); }
  }

  /** capture `faces` faces around `pos` (1 = a sixth of the cube); `hide` is drawn out of the capture (the car itself, grass, spray). Returns true when a new environment is ready. */
  step(renderer: AnyRenderer, scene: THREE.Scene, pos: THREE.Vector3, hide: THREE.Object3D[], faces = 1): boolean {
    if (!this.active || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return false;
    // All six directions share an optical centre, even if warm() repositions
    // the camera mid-cycle. Drop partial captures after a cut or teleport.
    if (this.face && pos.distanceToSquared(this.previousSample) > 48 * 48) this.face = 0;
    this.previousSample.copy(pos);
    if (!this.face) this.captureOrigin.copy(pos);
    this.cube.position.copy(this.captureOrigin);
    this.cube.updateMatrixWorld(true);
    const cams = this.cube.children as THREE.PerspectiveCamera[];
    if (cams.length < 6) { this.cube.update(renderer, scene); return false; }
    this.syncCoordinateSystem(renderer);
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    const xr = (renderer as unknown as { xr?: { enabled: boolean } }).xr;
    const prevXr = xr?.enabled ?? false; if (xr) xr.enabled = false;
    const prevShadowAuto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    try {
      for (let f = 0; f < Math.max(1, Math.min(6, faces)); f++) {
        renderer.setRenderTarget(this.rt, this.face);
        renderer.render(scene, cams[this.face]);
        this.face = (this.face + 1) % 6;
        if (!this.face) break;
      }
      if (this.face) return false;
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
      this.env = this.pmrem.fromCubemap(this.rt.texture, this.env ?? undefined);
      this.published = true;
      return true;
    } catch (error) {
      this.face = 0;
      throw error;
    } finally {
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      if (xr) xr.enabled = prevXr;
      hide.forEach((o, i) => { o.visible = was[i]; });
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    }
  }

  /** point every lit material in `root` at the probe (materials that already have their own envMap are left alone) */
  apply(root: THREE.Object3D, intensityScale = 1): void {
    const tex = this.texture; if (!tex) return;
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material; if (!m) return;
      for (const mat of (Array.isArray(m) ? m : [m]) as THREE.MeshStandardMaterial[]) {
        const node = (mat as unknown as { isMeshStandardNodeMaterial?: boolean }).isMeshStandardNodeMaterial === true;
        if (!mat.isMeshStandardMaterial && !node) continue;
        if (mat.envMap === tex) continue;
        // custom-shader materials opt in via userData.allowCarProbe (our Class-A smoothed hero paint, the TSL car paint)
        if (!node && mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && !mat.userData?.allowCarProbe) continue;
        if (mat.envMap && !this.applied.has(mat)) continue;
        mat.envMap = tex;
        if (!this.applied.has(mat)) {
          mat.envMapIntensity *= intensityScale; mat.needsUpdate = true; this.applied.add(mat);
          // a paint that is only safe at full gloss under a local probe (userData.probeLook, e.g. the textured hero shell): against the fixed sky
          // a full clearcoat whitewashed the grazing haunches; with the probe the lower half of the reflection is the real road
          const look = mat.userData?.probeLook as { clearcoat: number; clearcoatRoughness: number } | null | undefined;
          const pm = mat as unknown as THREE.MeshPhysicalMaterial;
          if (look && pm.isMeshPhysicalMaterial) {
            mat.userData.probeLookWas = { clearcoat: pm.clearcoat, clearcoatRoughness: pm.clearcoatRoughness };
            pm.clearcoat = look.clearcoat; pm.clearcoatRoughness = look.clearcoatRoughness;
          }
        }
      }
    });
  }

  /** hand the materials back to the scene environment (they read scene.environment again once envMap is null) */
  release(root: THREE.Object3D, intensityScale = 1): void {
    const tex = this.env?.texture; if (!tex) return;
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material; if (!m) return;
      for (const mat of (Array.isArray(m) ? m : [m]) as THREE.MeshStandardMaterial[]) {
        if (mat.envMap !== tex || !this.applied.has(mat)) continue;
        mat.envMap = null;
        mat.envMapIntensity /= intensityScale || 1;
        mat.needsUpdate = true;
        this.applied.delete(mat);
        const was = mat.userData?.probeLookWas as { clearcoat: number; clearcoatRoughness: number } | undefined;
        const look = mat.userData?.probeLook as { clearcoat: number; clearcoatRoughness: number } | null | undefined;
        const pm = mat as unknown as THREE.MeshPhysicalMaterial;
        // put the sky-safe coat back, unless the finish was changed while the probe was on (then the new finish's values stand)
        if (was && look && pm.clearcoat === look.clearcoat && pm.clearcoatRoughness === look.clearcoatRoughness) { pm.clearcoat = was.clearcoat; pm.clearcoatRoughness = was.clearcoatRoughness; }
        delete mat.userData.probeLookWas;
      }
    });
  }

  dispose(): void { this.rt.dispose(); this.env?.dispose(); this.pmrem.dispose(); }
}
