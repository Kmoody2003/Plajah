/**
 * Sends what stands round the player to the graphics chip before they look at it.
 *
 * three.js sends an object the first time it is in view. On a screen the view turns slowly and that is a few objects a frame. In a headset one turn of the
 * head brings a whole street into view at once: at Ironport 185 buffers in one frame, 810 ms on a PC (2026-12-28), and the player sees black, then the city.
 * Here everything within reach that is out of view gets drawn once, a little each frame. Out of view, so nothing shows; it only has to have been sent.
 */
import * as THREE from 'three';

type Leaf = THREE.Mesh & { isInstancedMesh?: boolean; count?: number };
export interface FirstSightOptions {
  /** leave this object and everything under it out */
  skip?: (o: THREE.Object3D) => boolean;
  /** hidden only because it is out of view right now (a culler's own list), so worth sending */
  parked?: (o: THREE.Object3D) => boolean;
}

export class FirstSight {
  private readonly sent = new WeakSet<THREE.BufferGeometry>();
  private stack: THREE.Object3D[] = []; private found: { o: Leaf; d: number }[] = []; private queue: Leaf[] = [];
  private lent: { o: Leaf; visible: boolean; culled: boolean; casts: boolean }[] = [];
  private readonly planes = new THREE.Frustum(); private readonly m = new THREE.Matrix4(); private readonly ball = new THREE.Sphere();
  private restUntil = 0; private looks = 0;
  /** objects sent so far */
  count = 0;
  constructor(private readonly scene: THREE.Scene, private readonly o: FirstSightOptions = {}) {}

  /** the first full look round is over and all it found is sent */
  get done(): boolean { return this.looks > 0 && !this.queue.length; }
  /** a new place: everything has to be looked at again */
  again(): void { this.looks = 0; this.stack = []; this.found = []; this.queue = []; this.restUntil = 0; }

  private bytes(g: THREE.BufferGeometry): number { let n = (g.index?.array as { byteLength?: number } | undefined)?.byteLength ?? 0; for (const k in g.attributes) n += ((g.attributes[k] as THREE.BufferAttribute).array as { byteLength?: number } | undefined)?.byteLength ?? 0; return n; }
  private sphere(o: Leaf): THREE.Sphere | null { const own = (o as unknown as { boundingSphere?: THREE.Sphere | null }).boundingSphere, s = own ?? o.geometry.boundingSphere; return s && Number.isFinite(s.radius) ? this.ball.copy(s).applyMatrix4(o.matrixWorld) : null; }

  private look(at: THREE.Vector3, reach: number, nodes: number): void {
    if (!this.stack.length) this.stack.push(...this.scene.children);
    while (nodes-- > 0 && this.stack.length) {
      const o = this.stack.pop() as Leaf; if (this.o.skip?.(o)) continue;
      const leaf = !!o.isMesh && !!o.geometry && !this.sent.has(o.geometry);
      if (leaf && (o.visible || this.o.parked?.(o) || (o.isInstancedMesh && o.count === 0))) { const s = this.sphere(o); if (s) { const d = s.center.distanceTo(at) - s.radius; if (d < reach) this.found.push({ o, d }); } }
      if (o.visible) for (const c of o.children) this.stack.push(c);
    }
    if (!this.stack.length) { this.queue = this.found.sort((a, b) => a.d - b.d).map((f) => f.o); this.found = []; this.looks++; }
  }

  /** Right before the picture is drawn. `mb`: how much may be sent with this frame. */
  lend(camera: THREE.Camera, at: THREE.Vector3, reach: number, mb: number, nodes = 500, now = performance.now()): void {
    this.giveBack();
    if (!this.queue.length) { if (now < this.restUntil) return; this.look(at, reach, nodes); if (!this.stack.length && !this.queue.length) this.restUntil = now + 1200; }
    this.planes.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let left = mb * 1048576, tries = 60;
    while (this.queue.length && left > 0 && tries-- > 0) {
      const o = this.queue.shift()!, g = o.geometry; if (this.sent.has(g)) continue;
      this.sent.add(g); if (!o.parent) continue;
      const s = this.sphere(o); if (!s || this.planes.intersectsSphere(s)) continue;                  // in view: it is being drawn anyway, or is hidden on purpose
      left -= this.bytes(g); this.count++;
      this.lent.push({ o, visible: o.visible, culled: o.frustumCulled, casts: o.castShadow });
      o.visible = true; o.frustumCulled = false; o.castShadow = false;
    }
  }
  /** Right after it. */
  giveBack(): void { for (const l of this.lent) { l.o.visible = l.visible; l.o.frustumCulled = l.culled; l.o.castShadow = l.casts; } this.lent.length = 0; }
}
