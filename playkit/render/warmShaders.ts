/**
 * Builds a WebGL game's shaders before they are needed, a little at a time, behind a loading picture or a film.
 *
 * three.js builds a shader the first time something using it is drawn. On a Quest 3S one takes 0.03-0.3 s, and its browser cannot build
 * them in the background (no KHR_parallel_shader_compile, 2026-12-28), so the first lap of an Apex race froze about twenty times,
 * for up to 0.7 s. Call `step` once a frame while the picture is covered: each call builds one shader at most, nearest things first.
 *
 * The page never waits for the chip either: shaders are handed over, a fence is put behind them, and only when the fence is passed are they finished. Asking
 * a shader anything sooner stops the page until it is built (7 s in one frame at a race start on a PC, 2026-12-28).
 *
 * Shadow shaders are not covered (three keeps them to itself); there are few.
 */
import * as THREE from 'three';

type Drawn = THREE.Object3D & { material?: THREE.Material | THREE.Material[]; geometry?: THREE.BufferGeometry; instanceColor?: unknown; _colorsTexture?: unknown;
  isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean; isSkinnedMesh?: boolean };
interface Program { getUniforms(): unknown; /** three.js: true where the browser cannot tell */ isReady?(): boolean }

export interface ShaderWarmerOptions {
  /** leave this object and everything under it out (what the coming scene never shows) */
  skip?: (o: THREE.Object3D) => boolean;
  /** give the page a breath between two builds, ms */
  gap?: number;
}

export class ShaderWarmer {
  private readonly seen = new Set<string>();
  private queue: Drawn[] = [];
  private nextAt = 0;
  private scannedAt = -Infinity;
  private waiting: Program[] = []; private fence: WebGLSync | null = null; private fencedAt = 0;
  /** shaders built so far, and the time they took */
  built = 0;
  ms = 0;
  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly options: ShaderWarmerOptions = {}) {}

  /** nothing left to build at the last look */
  get done(): boolean { return this.scannedAt > -Infinity && !this.queue.length && !this.waiting.length; }

  /** what three.js chooses a shader by, beyond the material itself */
  private key(o: Drawn, m: THREE.Material): string {
    const a = o.geometry?.attributes ?? {};
    return m.uuid + (o.receiveShadow ? 'r' : '') + (o.isInstancedMesh ? 'i' : '') + (o.instanceColor ? 'c' : '') + (o.isBatchedMesh ? 'b' : '') + (o._colorsTexture ? 'C' : '')
      + (o.isSkinnedMesh ? 's' : '') + (a.color ? 'v' + (a.color as THREE.BufferAttribute).itemSize : '') + (a.tangent ? 't' : '') + (o.geometry?.morphAttributes?.position ? 'm' : '');
  }

  private scan(near: THREE.Vector3): void {
    const found: { o: Drawn; d: number }[] = [], c = new THREE.Vector3();
    const visit = (o: Drawn): void => {
      if (this.options.skip?.(o)) return;
      if (o.material && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) {
        let fresh = false;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) { const k = m && this.key(o, m); if (k && !this.seen.has(k)) { this.seen.add(k); fresh = true; } }
        if (fresh) {
          const s = o.geometry?.boundingSphere;
          if (s) c.copy(s.center).applyMatrix4(o.matrixWorld); else c.setFromMatrixPosition(o.matrixWorld);
          found.push({ o, d: c.distanceTo(near) - (s?.radius ?? 0) });
        }
      }
      for (const k of o.children) visit(k as Drawn);
    };
    visit(this.scene);
    this.queue = found.sort((a, b) => a.d - b.d).map((f) => f.o);
  }

  /** Builds one missing shader at most. Returns true while there may be more. */
  step(camera: THREE.Camera, near: THREE.Vector3, now = performance.now()): boolean {
    if (now < this.nextAt) return !this.done;
    const gl = (this.renderer as { getContext?(): WebGLRenderingContext | WebGL2RenderingContext }).getContext?.() as WebGL2RenderingContext | undefined, fenced = !!gl?.fenceSync;
    if (this.fence) {
      if ((gl!.getSyncParameter(this.fence, gl!.SYNC_STATUS) !== gl!.SIGNALED || !this.waiting.every((p) => p.isReady?.() ?? true)) && now - this.fencedAt < 6000) return true;
      gl!.deleteSync(this.fence); this.fence = null; const t = performance.now(); for (const p of this.waiting) { p.getUniforms(); this.built++; } this.waiting = []; this.ms += performance.now() - t;
    }
    if (!this.queue.length) {
      if (now - this.scannedAt < 1500) return false;                    // things are still being added while the scene loads: look again now and then
      this.scannedAt = now; this.scan(near);
      if (!this.queue.length) return false;
    }
    const programs = this.renderer.info.programs as unknown as Program[], before = programs.length, t = performance.now(), queue = this.queue;
    // renderer.compile() goes through its subject with traverse(): this one stops as soon as a shader had to be built
    const some = { traverse: (f: (o: Drawn) => void) => { let n = 0; while (queue.length && programs.length < before + (fenced ? 3 : 1) && n++ < 400) f(queue.shift()!); }, traverseVisible: () => undefined };
    this.renderer.compile(some as unknown as THREE.Object3D, camera, this.scene);
    if (fenced && programs.length > before) { this.waiting = programs.slice(before); this.fence = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0); gl!.flush(); this.fencedAt = now; this.ms += performance.now() - t; return true; }
    for (let i = before; i < programs.length; i++) { programs[i].getUniforms(); this.built++; }       // finish it now, behind the picture, not at its first draw
    const spent = performance.now() - t;
    this.ms += spent; this.nextAt = programs.length > before ? now + spent + (this.options.gap ?? 40) : 0;
    return true;
  }
}
