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
  /** sends a picture now (`renderer.initTexture`): before the drawing starts, since a headset's chip must break off and take up its pass again for a picture that comes in the middle */
  picture?: (t: THREE.Texture) => void;
  /** false: this picture is not at hand yet (it is on its way); the object waits its turn */
  awake?: (t: THREE.Texture) => boolean;
  /** never send more than this in all, MB: a headset shares its memory with everything else */
  most?: number;
}

export class FirstSight {
  private readonly sent = new WeakSet<THREE.BufferGeometry>();
  private stack: THREE.Object3D[] = []; private found: { o: Leaf; d: number }[] = []; private queue: Leaf[] = [];
  private lent: { o: Leaf; visible: boolean; culled: boolean; casts: boolean }[] = [];
  private readonly planes = new THREE.Frustum(); private readonly m = new THREE.Matrix4(); private readonly ball = new THREE.Sphere();
  private restUntil = 0; private looks = 0; private readonly pics = new WeakSet<object>();
  /** MB sent so far */
  total = 0;
  /** objects sent so far */
  count = 0;
  constructor(private readonly scene: THREE.Scene, private readonly o: FirstSightOptions = {}) {}

  /** the first full look round is over and all it found is sent */
  get done(): boolean { return this.looks > 0 && !this.queue.length; }
  /** a new place: everything has to be looked at again */
  again(): void { this.looks = 0; this.stack = []; this.found = []; this.queue = []; this.restUntil = 0; }

  private bytes(g: THREE.BufferGeometry): number { let n = (g.index?.array as { byteLength?: number } | undefined)?.byteLength ?? 0; for (const k in g.attributes) n += ((g.attributes[k] as THREE.BufferAttribute).array as { byteLength?: number } | undefined)?.byteLength ?? 0; return n; }
  /** what this object's pictures weigh, and those pictures */
  private pictures(o: Leaf): { list: THREE.Texture[]; bytes: number } {
    const list: THREE.Texture[] = []; let bytes = 0;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const v of Object.values(m ?? {})) {
      const t = v as THREE.Texture | null; if (!t?.isTexture || !t.source?.data || (t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture || this.pics.has(t.source)) continue;
      const d = t.source.data as { width?: number; height?: number; complete?: boolean }; if (d.complete === false || !d.width) continue;
      this.pics.add(t.source); list.push(t); bytes += (t as unknown as { isCompressedTexture?: boolean }).isCompressedTexture ? d.width * (d.height ?? 1) * 1.33 : d.width * (d.height ?? 1) * 5.33;
    }
    return { list, bytes };
  }
  private sphere(o: Leaf): THREE.Sphere | null {
    const own = o as unknown as { boundingSphere?: THREE.Sphere | null; computeBoundingSphere?(): void }; let s: THREE.Sphere | null | undefined;
    if (o.isInstancedMesh) { s = own.boundingSphere; if (!s && o.count! > 0 && o.count! <= 2000) { own.computeBoundingSphere!(); s = own.boundingSphere; own.boundingSphere = null; } }     // not kept: its instances may still change
    else { s = own.boundingSphere ?? o.geometry.boundingSphere; if (!s && (o.geometry.attributes.position?.count ?? 1e9) < 60000) { o.geometry.computeBoundingSphere(); s = o.geometry.boundingSphere; } }
    return s && Number.isFinite(s.radius) ? this.ball.copy(s).applyMatrix4(o.matrixWorld) : null;
  }

  private look(at: THREE.Vector3, reach: number, nodes: number): void {
    if (!this.stack.length) this.stack.push(...this.scene.children);
    const until = performance.now() + (nodes > 1000 ? 8 : 1.2);
    while (nodes-- > 0 && this.stack.length && ((nodes & 31) !== 0 || performance.now() < until)) {
      const o = this.stack.pop() as Leaf; if (this.o.skip?.(o)) continue;
      const leaf = !!o.isMesh && !!o.geometry && !this.sent.has(o.geometry);
      // what is showing is sent as far out as it is big enough to notice (bridges and hills on the horizon, not a kerb in the next town: sending the whole region filled the headset's memory, 2026-12-28); what a culler holds back, only near
      if (leaf && (o.visible || this.o.parked?.(o))) { const s = this.sphere(o); if (s) { const d = s.center.distanceTo(at) - s.radius; if (d < (o.visible ? Math.max(reach, s.radius * 12) : reach)) this.found.push({ o, d }); } }
      if (o.visible) for (const c of o.children) this.stack.push(c);
    }
    if (!this.stack.length) { this.queue = this.found.sort((a, b) => a.d - b.d).map((f) => f.o); this.found = []; this.looks++; }
  }

  /** Right before the picture is drawn. `mb`: how much may be sent with this frame; `reach`: how far out what a culler holds back is sent too. */
  lend(camera: THREE.Camera, at: THREE.Vector3, reach: number, mb: number, nodes = 500, now = performance.now()): void {
    this.giveBack();
    if (!this.queue.length) { if (now < this.restUntil) return; this.look(at, reach, nodes); if (!this.stack.length && !this.queue.length) this.restUntil = now + 1200; }
    this.planes.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let left = mb * 1048576, tries = 60;
    while (this.queue.length && left > 0 && tries-- > 0) {
      if (this.total > (this.o.most ?? Infinity)) { this.queue.length = 0; break; }
      const o = this.queue.shift()!, g = o.geometry; if (this.sent.has(g)) continue;
      if (this.o.awake && !(Array.isArray(o.material) ? o.material : [o.material]).every((m) => Object.values(m ?? {}).every((v) => !(v as THREE.Texture | null)?.isTexture || this.o.awake!(v as THREE.Texture)))) { if (this.queue.length) this.queue.push(o); continue; }
      this.sent.add(g); if (!o.parent) continue;
      const s = this.sphere(o); if (!s || this.planes.intersectsSphere(s)) { if (s && o.visible) for (const t of this.pictures(o).list) this.o.picture?.(t); continue; }                  // in view: it is being drawn anyway (its pictures still go before the drawing, not in the middle of it), or is hidden on purpose
      const p = this.pictures(o), n = this.bytes(g) + p.bytes; for (const t of p.list) this.o.picture?.(t);
      left -= n; this.total += n / 1048576; this.count++;
      this.lent.push({ o, visible: o.visible, culled: o.frustumCulled, casts: o.castShadow });
      o.visible = true; o.frustumCulled = false; o.castShadow = false;
    }
  }
  /** Right after it. */
  giveBack(): void { for (const l of this.lent) { l.o.visible = l.visible; l.o.frustumCulled = l.culled; l.o.castShadow = l.casts; } this.lent.length = 0; }
}
