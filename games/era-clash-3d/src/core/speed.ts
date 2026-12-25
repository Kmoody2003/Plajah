// speed.ts — what the campaign pays per frame on the main thread, cut without changing what is drawn.
// Measured 2026-12-22 (RTX 4070 laptop, Edge, 4K window, at sea): GPU 8-14 ms a frame, main thread 90-250 ms.
//   installSpeed         Playkit's shared instancing (one shader for all instanced meshes of a material, not one each)
//                        and uniform arena (a few large uploads a frame, not one per object)
//   installStillMatrices three recomposes every object's matrix every frame and then dirties everything below it; here an
//                        object that has not moved is left alone, so a still valley costs a comparison per object
//   installOneMatrixPass three walks the whole scene's matrices again for every shadow cascade; the view's own pass has just done it
//   StridedCSM           the far shadow cascade is redrawn when the view or the sun has moved, or every few frames
// Switches for an A/B: ?nospeed (all off), ?noshare, ?nosharemorphs, ?noarena, ?nostill, ?noonepass, ?noshadowkeys, ?noshadowstride.
import * as THREE from 'three/webgpu';
import { ShadowNode } from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { installSharedInstancing } from '../../../../playkit/render/sharedInstancing';
import { installSharedMorphs } from '../../../../playkit/render/sharedMorphs';
import { installUniformArena } from '../../../../playkit/render/uniformArena';
import { installSteadyShadowKeys } from '../../../../playkit/render/steadyShadowKeys';

const params = new URLSearchParams(location.search);
const off = (k: string) => params.has('nospeed') || params.has(k);

/** Once, after renderer.init() and before anything is drawn. */
export function installSpeed(renderer: THREE.WebGPURenderer) {
  const caps = (renderer.backend as unknown as { isWebGPUBackend?: boolean; capabilities?: { getUniformBufferLimit?: () => number } });
  if (!caps.isWebGPUBackend) return;
  if (!off('noshare') && caps.capabilities?.getUniformBufferLimit) {
    // instance matrices as vertex attributes: in a uniform buffer their id is written into the shader, one shader a mesh
    caps.capabilities.getUniformBufferLimit = () => 0;
    installSharedInstancing(renderer);
  }
  if (!off('nosharemorphs')) installSharedMorphs(renderer);   // one shader for every clone of a face, not one each
  if (!off('noarena')) installUniformArena(renderer);
  if (!off('noshadowkeys')) installSteadyShadowKeys();   // the shadow pass re-hashed every caster's material each frame
}

export const still = { on: true };
type Last = { p: THREE.Object3D | null; v: Float64Array };
export function installStillMatrices() {
  const proto = THREE.Object3D.prototype as THREE.Object3D & { __still?: boolean };
  if (proto.__still || off('nostill')) return;
  proto.__still = true;
  const compose = proto.updateMatrix;
  proto.updateMatrix = function (this: THREE.Object3D & { __last?: Last }) {
    const p = this.position, q = this.quaternion, s = this.scale;
    let l = this.__last;
    if (!l) l = this.__last = { p: null, v: new Float64Array(10).fill(NaN) };
    const v = l.v;
    if (still.on && l.p === this.parent && v[0] === p.x && v[1] === p.y && v[2] === p.z && v[3] === q.x && v[4] === q.y && v[5] === q.z && v[6] === q.w
      && v[7] === s.x && v[8] === s.y && v[9] === s.z) return;
    l.p = this.parent;
    v[0] = p.x; v[1] = p.y; v[2] = p.z; v[3] = q.x; v[4] = q.y; v[5] = q.z; v[6] = q.w; v[7] = s.x; v[8] = s.y; v[9] = s.z;
    compose.call(this);
  };
}

/** A cascade is drawn from inside the view's pass, right after that pass updated every matrix: don't walk the scene again.
 *  The cascades' own lights do move in between (CSM fits them to the view); StridedCSM updates those itself. */
export const onePass = { on: !off('noonepass') };
export function installOneMatrixPass() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const proto = ShadowNode.prototype as any;
  if (proto.__onePass) return;
  proto.__onePass = true;
  const draw = proto.renderShadow;
  proto.renderShadow = function (frame: { scene: THREE.Scene }) {
    const scene = frame.scene, was = scene.matrixWorldAutoUpdate;
    if (onePass.on) scene.matrixWorldAutoUpdate = false;
    try { return draw.call(this, frame); } finally { scene.matrixWorldAutoUpdate = was; }
  };
}

export const shadowStride = { frames: off('noshadowstride') ? 1 : 4 };
export class StridedCSM extends CSMShadowNode {
  private tick = 0;
  private seen: { p: THREE.Vector3; d: THREE.Vector3; s: THREE.Vector3 }[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateBefore(frame: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = (CSMShadowNode.prototype as any).updateBefore.call(this, frame);
    const me = this as unknown as { camera: THREE.Camera; light: THREE.DirectionalLight; lights: (THREE.Object3D & { shadow: THREE.LightShadow; target: THREE.Object3D })[] };
    if (onePass.on) for (const l of me.lights) { l.updateWorldMatrix(false, false); l.target.updateWorldMatrix(false, false); }
    this.tick++;
    const pos = _p.setFromMatrixPosition(me.camera.matrixWorld), dir = me.camera.getWorldDirection(_d), sun = _s.subVectors(me.light.position, me.light.target.position).normalize();
    for (let i = 1; i < me.lights.length; i++) {
      const sh = me.lights[i].shadow, was = this.seen[i];
      if (shadowStride.frames <= 1) { sh.autoUpdate = true; continue; }
      sh.autoUpdate = false;
      // the box is fitted to the view: a turn of 2 degrees or a step of 2 m would show its edge
      if (was && (this.tick + i) % shadowStride.frames !== 0 && was.p.distanceToSquared(pos) < 4 && was.d.dot(dir) > 0.9994 && was.s.dot(sun) > 0.99999) continue;
      sh.needsUpdate = true;
      const w = was ?? (this.seen[i] = { p: new THREE.Vector3(), d: new THREE.Vector3(), s: new THREE.Vector3() });
      w.p.copy(pos); w.d.copy(dir); w.s.copy(sun);
    }
    return r;
  }
}
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3();
