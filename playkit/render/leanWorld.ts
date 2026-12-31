/**
 * Two costs a big world puts on a slow processor, and neither shows in the picture (phones, Android XR, Meta Quest).
 *
 * - Things too small to make out are still a draw each: 75 stone trims of one tunnel mouth, 300 m off, were a tenth of a Quest 3S frame's draws.
 * - three.js walks every object for its matrix, hidden or not: 9,500 of Apex's 10,700 were hidden, the insides of cars, the map editor, labels.
 */
import * as THREE from 'three';

export interface LeanWorldOptions {
  scene: THREE.Scene;
  /** false: draw and update everything (a map seen from above, a photo mode) */
  on: () => boolean;
  /** leave out what is smaller than this: radius over distance. 0.003 is about 5 pixels across at 1,000 pixels wide */
  tiny?: number | (() => number);
  /** optional override for skipping matrix walks on hidden objects (defaults to `on`) */
  sleep?: () => boolean;
}
export interface LeanWorld { enabled: boolean; /** left out in the last render */ readonly small: number; /** objects the matrix walk passed over in the last render */ readonly asleep: number }

type Node3 = THREE.Object3D & { __pkSeen?: boolean; __pkStale?: boolean; boundingSphere?: THREE.Sphere | null; computeBoundingSphere?: () => void; geometry: THREE.BufferGeometry };

const sphere = new THREE.Sphere();
/** set while the scene of a lean world is being drawn */
let eye: THREE.Vector3 | null = null, limit = 0, small = 0;
let sleeping = false, asleep = 0, installed = false, ahead = false;

/** The scene's matrices for a picture that is about to be drawn, worked out before it is begun: hidden things sit this out too, as they do inside a render. */
export function placeForDrawing(scene: THREE.Object3D): void { ahead = true; try { scene.updateMatrixWorld(); } finally { ahead = false; } }

function install(): void {
  if (installed) return; installed = true;
  const proto = THREE.Frustum.prototype as unknown as { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean };
  const stock = proto.intersectsObject;
  proto.intersectsObject = function (this: THREE.Frustum, object: THREE.Object3D, camera?: THREE.Camera): boolean {
    if (!eye) return stock.call(this, object, camera);
    const o = object as Node3;
    if (o.boundingSphere !== undefined) { if (o.boundingSphere === null) o.computeBoundingSphere!(); sphere.copy(o.boundingSphere!); }
    else { if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere(); sphere.copy(o.geometry.boundingSphere!); }
    sphere.applyMatrix4(o.matrixWorld);
    const d = sphere.center.distanceTo(eye), cut = o.userData.farCut as number | undefined;
    if (sphere.radius < d * limit || (cut !== undefined && d - sphere.radius > cut)) { small++; return false; }
    if (!this.intersectsSphere(sphere)) return false;
    return stock.call(this, object, camera);
  };
  const walk = THREE.Object3D.prototype.updateMatrixWorld;
  THREE.Object3D.prototype.updateMatrixWorld = function (this: Node3, force?: boolean): void {
    // Never sleep on THREE.LOD children: LOD.update(camera) toggles level visibility mid-render AFTER scene.updateMatrixWorld,
    // so skipping a hidden LOD level leaves moving bodies (e.g. car shells) frozen behind their moving chassis!
    const isLodChild = Boolean((this.parent as THREE.LOD | null)?.isLOD);
    if (sleeping && !this.visible && this.__pkSeen && !isLodChild) {          // placed once already: rays and look-ups on hidden things keep working
      if (force || this.matrixWorldNeedsUpdate) this.__pkStale = true;
      asleep++; return;
    }
    this.__pkSeen = true;
    if (this.__pkStale) { this.__pkStale = false; force = true; }           // its parent moved while it was hidden
    walk.call(this, force);
  };
}

/** Call once, after the renderer and the scene exist. `userData.farCut` on a mesh: metres beyond which it is left out whatever its size. */
export function installLeanWorld(renderer: THREE.WebGLRenderer, { scene, on, tiny = 0.003, sleep }: LeanWorldOptions): LeanWorld {
  install();
  const state = { enabled: true, small: 0, asleep: 0 }, at = new THREE.Vector3(), draw = renderer.render, place = scene.updateMatrixWorld;
  const canSleep = sleep ?? on;
  let rendering = false;
  scene.updateMatrixWorld = function (force?: boolean): void {
    sleeping = !force && ((rendering || ahead) && state.enabled && canSleep()); asleep = 0;
    try { place.call(scene, force); } finally { if (sleeping) state.asleep = asleep; sleeping = false; }
  };
  renderer.render = function (this: THREE.WebGLRenderer, s: THREE.Object3D, camera: THREE.Camera): void {
    if (s !== scene || eye || !state.enabled || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) { draw.call(renderer, s, camera); return; }
    const cullTiny = on();
    if (cullTiny) { eye = at.setFromMatrixPosition(camera.matrixWorld); limit = typeof tiny === 'function' ? tiny() : tiny; }
    small = 0; rendering = true;
    try { draw.call(renderer, s, camera); } finally { eye = null; rendering = false; state.small = small; }
  };
  return state;
}
